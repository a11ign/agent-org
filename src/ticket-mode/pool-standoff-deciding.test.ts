import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { runStatus } from "./board-view/pull-status-and-notes.ts";
import { reasonOf } from "./board-view/run-reason.ts";
import type { ViewEntry } from "./board-view/view-types-and-filters.ts";
import { contestedRun } from "./pool-contested-fixture.ts";
import { herdrName } from "./pool-herdr.ts";
import { clock, HEAD, MINUTE, PLANNER, settled, trackerWith } from "./pool-standoff-fixture.ts";
import { logOf } from "./queue/run-log.ts";

const OLD_PLAN = "# Plan\n\n## Key decisions\n\n- Step 1 listens for `types: [completed]`.\n\n## Ticket decisions\n\n- Follows: the bundle stays small.\n";
const NEW_PLAN = "# Plan\n\n## Key decisions\n\n- Step 1 listens for `types: [submitted]`: the ruleset keeps approvals on push.\n\n## Ticket decisions\n\n- Follows: the bundle stays small.\n\n## Decisions made without a person\n\n- Technical: Step 1 listens for `submitted`. Reason: `dismiss_stale_reviews_on_push` is false.\n";
const DISPUTE = "Disputes a decision: Step 1's `types: [completed]` cannot work, the ruleset has `dismiss_stale_reviews_on_push: false`, so a push does not dismiss the approval.";
/** The ticket holds a person's Decisions already, so a look of the reviewer keeps them and a Decision added later is a change the re-review is briefed with. */
const TICKET = "Make the pages draw their last data at once.\n\n## Decisions (the chairman, 2026-12-05)\n\n* **Decision:** the bundle stays small.\n";
/** The reviewer's block of #5755: it cites files that are not in the diff. */
const DEFECT = "Changes requested: `README.md` and `packages/cli/src/cli.ts` do not document the new flag.";
const DIFF = ["src/pages/draw.ts"];

/** A run of the fixture with NO `tickets.planner`, in which the worker answered a stale block with `text` and no push: the plan pattern is set (the reviewer reads the plan's decisions) and the ticket holds a person's Decisions, in the tracker and in the run's own copy; `over` changes its options. */
const contested = (text: string, over: Parameters<typeof contestedRun>[1] = {}) =>
  contestedRun(text, { tickets: { plan: PLANNER.plan }, descriptions: { "NBF-1": TICKET }, plan: OLD_PLAN, files: DIFF, ...over });

/** The ticket's description as the fake `tracker` holds it now. */
const descriptionOf = async (tracker: ReturnType<typeof trackerWith>): Promise<string> => (await tracker.read("NBF-1"))?.description ?? "";

test("A11-553: a dispute with checkable evidence is decided and recorded: the contested block opens a stand-off for the deciding agent, not Needs you, and its amendment is written into the ticket's Decisions", async () => {
  const tracker = trackerWith(TICKET);
  const run = await contested(DISPUTE, { tracker });
  const { entry, fixture, pool, reviewer } = run;
  fixture.store.set({ ...fixture.store.get(), paused: true });
  await pool.watchFeedback();
  assert.equal(entry().standoff?.stage, "planner", "the board opened the stand-off and routed it to the deciding agent, on a machine with no planner");
  assert.equal(entry().standoff?.contested, true);
  assert.equal(entry().phase, "queued");
  assert.equal(entry().handedBack, undefined, "no person was asked");
  assert.notEqual(runStatus(entry() as ViewEntry), "needs-you");
  assert.match(entry().feedback ?? "", /the worker replied and pushed nothing/);
  assert.ok((entry().feedback ?? "").includes("dismiss_stale_reviews_on_push: false"), "the worker's evidence is carried to the deciding agent");
  assert.ok((entry().feedback ?? "").includes("The bundle is over the plan's 200 KB limit."), "and the review it answers");
  fixture.store.set({ ...fixture.store.get(), paused: false });
  await run.start();
  const started = reviewer.started.length;
  await run.end("amended", "The ruleset reads `dismiss_stale_reviews_on_push: false`, so `completed` never fires after a push; Step 1 listens for `submitted`.", NEW_PLAN);
  assert.equal(entry().phase, "finished");
  assert.equal(entry().standoff?.planner?.decision, "amended");
  assert.equal(entry().standoff?.recorded, undefined, "the ticket holds the decision");
  const held = await descriptionOf(tracker);
  assert.equal(held.match(/## Decisions \(the deciding agent, \d{4}-\d{2}-\d{2}\)/g)?.length, 1, "under the deciding agent's own heading");
  assert.equal(held.match(/\* \*\*Decision:\*\* For a11ign\/nbl-ui-netbox #1 at `h1` .*, the deciding agent amended the plan's disputed decision/g)?.length, 1, "one Decision bullet");
  assert.ok(held.includes("`dismiss_stale_reviews_on_push: false`"), "with the evidence it read");
  assert.ok(held.includes("## Decisions (the chairman, 2026-12-05)"), "and a person's Decisions are left as they were");
  assert.equal(logOf(fixture.store.get(), "NBF-1").filter((event) => event.kind === "standoff" && event.step === "contested").length, 1);
  clock.ms += MINUTE;
  await pool.reviewNewHeads();
  assert.ok(reviewer.started.length > started, "the reviewer re-reviews the head");
  assert.ok(reviewer.briefs.at(-1)?.planDecisions?.includes("submitted"), "bound by the amended plan");
  await settled();
});

test("A11-553: a reviewer citing paths outside the diff is overridden with a recorded reason: the Decision is written, no worker round starts, and the re-review is briefed with it", async () => {
  const tracker = trackerWith(TICKET);
  const run = await contested("Those files are not in this pull request: its diff is `src/pages/draw.ts` alone, and the flag has no docs to change.", { tracker, block: DEFECT });
  const { entry, fixture, pool, reviewer } = run;
  await run.start();
  assert.equal(entry().standoff?.stage, "planner");
  assert.ok((entry().feedback ?? "").includes("README.md"), "the deciding agent is given the block's own text");
  const reason = "The review cites README.md and packages/cli/src/cli.ts; `gh pr diff --name-only` lists src/pages/draw.ts only, and the checks are green.";
  const started = reviewer.started.length;
  await run.end("overridden", reason);
  assert.equal(entry().standoff?.planner?.decision, "overridden", "the override stands: no security finding, checks green");
  assert.equal(entry().standoff?.planner?.reason, reason);
  const held = await descriptionOf(tracker);
  assert.match(held, /\* \*\*Decision:\*\* For a11ign\/nbl-ui-netbox #1 at `h1` .*, the deciding agent overrode the review's block as a reviewer defect/);
  assert.ok(held.includes("`gh pr diff --name-only` lists src/pages/draw.ts only"), "the reason is in the ticket");
  clock.ms += MINUTE;
  await pool.watchFeedback();
  assert.equal(entry().phase, "finished", "no worker round is queued: the block was a defect");
  assert.equal(entry().standoff?.stage, "planned");
  await pool.reviewNewHeads();
  assert.ok(reviewer.started.length > started, "the changed Decisions summon the reviewer, which is the round that follows");
  assert.ok(reviewer.briefs.at(-1)?.rereview?.decisions?.some(({ text }) => text.includes("the deciding agent overrode the review's block")), "and it is briefed with the deciding agent's Decision");
  assert.deepEqual(logOf(fixture.store.get(), "NBF-1").flatMap((event) => (event.kind === "round" ? [event.cause] : [])).filter((cause) => cause === "standoff-worker"), [], "no standoff-worker round was ever queued");
  await settled();
});

/** An override of a review the board must refuse, in a run set up with `options` and then changed by `arrange`: the decision is recorded as upheld, with the guard's words, and the worker's round follows. Answers the reason recorded. */
async function refusedOverride(options: Parameters<typeof contestedRun>[1], arrange: (run: Awaited<ReturnType<typeof contestedRun>>) => void = () => undefined) {
  const tracker = trackerWith(TICKET);
  const run = await contested("The review is wrong: that is not a leak.", { tracker, ...options });
  arrange(run);
  await run.start();
  await run.end("overridden", "The review is mistaken.");
  const { entry, pool } = run;
  assert.equal(entry().standoff?.planner?.decision, "upheld", "the board recorded the refused override as upheld");
  const held = await descriptionOf(tracker);
  assert.match(held, /the deciding agent upheld the disputed decision and the review's reasons/, "the refusal is written into the ticket like any decision");
  assert.ok(held.includes("The deciding agent's own reason was: The review is mistaken."), "with the agent's own reason beside the guard's");
  clock.ms += MINUTE;
  run.fixture.store.set({ ...run.fixture.store.get(), paused: true });
  await pool.watchFeedback();
  assert.equal(entry().standoff?.stage, "worker", "the worker answers the review");
  assert.equal(entry().phase, "queued");
  assert.match(entry().feedback ?? "", /The override was refused by the board: /);
  assert.equal(entry().handedBack, undefined, "and no person is asked");
  await settled();
  return entry().standoff?.planner?.reason ?? "";
}

test("A11-553: a security finding is never overridden: the decision is recorded as upheld with the guard's words, and the worker's round is queued", async () => {
  const reason = await refusedOverride({ block: "Changes requested: the new workflow prints the deploy token to the log." });
  assert.match(reason, /names "token", a security finding, which is never overridden/);
});

test("A11-553: a red required check at the head is never overridden either, whatever the review says", async () => {
  const reason = await refusedOverride({ block: DEFECT }, ({ pull }) => {
    Object.assign(pull, { settled: false, feedback: { failing: ["gate"] } });
  });
  assert.match(reason, /a test failure is never overridden/);
});

test("A11-553: an escalation-list item still reaches the chairman: a deciding agent that stops on `access` reads Needs you, under money, access or security", async () => {
  const run = await contested("Disputes a decision: the plan says to add the publish token to the ruleset's bypass list.", { tracker: trackerWith(TICKET) });
  const { entry } = run;
  await run.start();
  assert.equal(entry().standoff?.stage, "planner");
  clock.ms = Date.now() + MINUTE;
  writeFileSync(join(run.dir, "outcome.json"), JSON.stringify({ kind: "needs-human", reason: "The decision adds a credential to a ruleset's bypass list: that is a security setting.", escalation: "access" }));
  run.fixture.status.set(herdrName("NBF-1"), "idle");
  await run.pool.tick();
  await settled();
  assert.equal(entry().outcome?.kind, "needs-human");
  assert.equal(runStatus(entry() as ViewEntry), "needs-you");
  assert.match(reasonOf(entry() as ViewEntry).line ?? "", /^money, access or security/);
  assert.equal(entry().standoff?.planner, undefined, "no decision was taken for it");
});

test("A11-553: the bound holds: after the deciding agent decided at a head, the block still standing there reads Needs you with its decision quoted, and no second deciding round starts", async () => {
  const run = await contested(DISPUTE, { tracker: trackerWith(TICKET) });
  const { entry, fixture, pool } = run;
  await run.start();
  await run.end("upheld", "The ruleset does not forbid `completed`: the entry point can be split.");
  clock.ms += MINUTE;
  fixture.store.set({ ...fixture.store.get(), paused: true });
  await pool.watchFeedback();
  assert.equal(entry().standoff?.stage, "worker");
  fixture.store.set({ ...fixture.store.get(), paused: false, entries: [{ ...entry(), phase: "finished", finishedAt: clock.ms, outcome: { kind: "reviewed", prs: entry().review ?? [] }, standoff: { ...entry().standoff!, stage: "done" } }] });
  await pool.watchFeedback();
  assert.equal(entry().handedBack, undefined, "the block has not stood the limit yet");
  clock.ms += 45 * MINUTE;
  await pool.watchFeedback();
  assert.equal(entry().standoff?.stage, "done", "not routed again");
  assert.equal(runStatus(entry() as ViewEntry), "needs-you");
  assert.match(entry().handedBack ?? "", /for more than 30 minutes, with no new push and no run: a person decides/);
  assert.match(entry().handedBack ?? "", /the deciding agent upheld: The ruleset does not forbid `completed`/);
  const steps = logOf(fixture.store.get(), "NBF-1").flatMap((event) => (event.kind === "standoff" ? [event.step] : []));
  assert.equal(steps.filter((step) => step === "planner").length, 1, "one deciding round at this head");
  assert.equal(steps.filter((step) => step === "contested").length, 1, "and the head was contested once");
  assert.equal(entry().standoff?.head, HEAD);
  await settled();
});

test("A11-553: a reply that cannot be read, and a block nobody replied to, leave the run to the note it always had: no stand-off is opened", async () => {
  const none = await contested(DISPUTE, { tracker: trackerWith(TICKET) });
  none.pull.replies = [];
  await none.pool.watchFeedback();
  assert.equal(none.entry().standoff, undefined, "no reply, no stand-off");
  assert.match(none.entry().handedBack ?? "", /the board already asked the worker to answer it at this head, which has not moved: a person decides/);
  const unread = await contested(DISPUTE, { tracker: trackerWith(TICKET) });
  unread.host.readReplies = async () => null;
  await unread.pool.watchFeedback();
  assert.equal(unread.entry().standoff, undefined, "replies that cannot be read are not a dispute");
  assert.match(unread.entry().handedBack ?? "", /a person decides/);
  await settled();
});

test("A11-553: a decision the tracker would not take is kept on the run and written again on the next watch; an override waits for it", async () => {
  const tracker = trackerWith(TICKET);
  const update = tracker.updateTicketText!.bind(tracker);
  let refuse = true;
  tracker.updateTicketText = async (key, text) => {
    if (refuse) throw new Error("the tracker is down");
    return update(key, text);
  };
  const run = await contested("Those files are not in this pull request.", { tracker, block: DEFECT });
  const { entry, pool, reviewer } = run;
  await run.start();
  const started = reviewer.started.length;
  await run.end("overridden", "The review cites README.md; the diff lists src/pages/draw.ts only.");
  assert.equal(entry().standoff?.planner?.decision, "overridden");
  assert.equal(entry().standoff?.recorded, false, "the decision stands on the run, unwritten");
  assert.ok(!(await descriptionOf(tracker)).includes("the deciding agent"));
  clock.ms += MINUTE;
  await pool.reviewNewHeads();
  assert.equal(reviewer.started.length, started, "the reviewer is bound only by what the ticket says, so no re-review starts yet");
  refuse = false;
  await pool.watchFeedback();
  assert.equal(entry().standoff?.recorded, undefined, "written on the next watch");
  assert.match(await descriptionOf(tracker), /the deciding agent overrode the review's block/);
  await pool.reviewNewHeads();
  assert.ok(reviewer.started.length > started, "and the re-review follows");
  await settled();
});

test("A11-553: a block whose text the board could not read as the reviewer's (a person's block, or a host that gave none) is not contested: the run reads Needs you, as it did", async () => {
  const run = await contested(DISPUTE, { tracker: trackerWith(TICKET), block: "" });
  run.pull.view = { reviews: [{ author: { login: "a-person" }, state: "CHANGES_REQUESTED", body: "Please rename this." }] };
  await run.pool.watchFeedback();
  assert.equal(run.entry().standoff, undefined, "no stand-off is opened for a review nobody could read");
  assert.match(run.entry().handedBack ?? "", /a person decides/);
  await settled();
});

test("A11-553: an upheld decision summons no re-review: the worker answers the review, and the reviewer waits for its push", async () => {
  const run = await contested(DISPUTE, { tracker: trackerWith(TICKET) });
  await run.start();
  const started = run.reviewer.started.length;
  await run.end("upheld", "The ruleset does not forbid `completed`: the entry point can be split.");
  clock.ms += MINUTE;
  await run.pool.reviewNewHeads();
  assert.equal(run.reviewer.started.length, started, "no re-review of the same head starts beside the worker's round");
  await settled();
});
