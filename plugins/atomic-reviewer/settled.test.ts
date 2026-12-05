// no-token: none -- herdr and the clock are injected; nothing is spawned
/**
 * A11-519: A REVIEWER HAS ENDED ONLY WHEN IT HAS REALLY EXITED. herdr shows `unknown` for a pane with no agent detected (a seat still starting, say) and `idle` between the steps of a turn (a long test command), and the port
 * read either as ended at once: the pool then prompted the reviewer and started a fresh one minutes into a review that was about to land. Now a pane herdr has shown gone (`paneless`) ends it at once, `idle` or `done` end it
 * only once they have held, with no other read between, for `REVIEWER_ENDED_CONFIRM_MS`, and `unknown` alone never ends it (the plan's decision: it is not known to be anything).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeCodeHost } from "../../src/plugins/fakes/code-host.ts";
import { reviewingHelpers } from "../../src/plugins/reviewing-helpers.ts";
import { REPO } from "../../src/project-identity.ts";
import { loadReviewerGate } from "../../src/ticket-mode/reviewer-port.ts";
import { atomicReviewerPort, REVIEWER_ENDED_CONFIRM_MS } from "./port.ts";
import { answeredReviewDiff } from "./review-diff.test.support.ts";

const PR = `https://github.com/${REPO}/pull/7`;
const LABEL = "reviewer-7";
const HEAD = "h1";
const REF = { pr: PR, head: HEAD };

/**
 * A port over a herdr that lists `seat.status` for the reviewer's workspace `w7`, whose pane `w7:p1` is gone while `seat.paneGone` is set, and a clock the test moves (`clock.at`). The pull request is seeded open, so a
 * reprompt can read it, unless `seeded` is false. Each herdr call is recorded. The test changes `seat` as it goes.
 */
function portFor(seat: { status: string | null; paneGone?: boolean }, { seeded = true } = {}) {
  const clock = { at: 1_000_000 };
  const calls: string[][] = [];
  const run = async (args: string[]): Promise<string> => {
    calls.push(args);
    if (args.includes("workspace") && args.includes("list")) {
      const workspaces = seat.status === null ? [] : [{ label: LABEL, workspace_id: "w7", agent_status: seat.status }];
      return JSON.stringify({ result: { workspaces } });
    }
    if (args.includes("pane") && args.includes("read") && seat.paneGone === true) throw Object.assign(new Error("pane_not_found"), { stderr: "pane_not_found" });
    return JSON.stringify({ type: "ok" });
  };
  const codeHost = createFakeCodeHost("worker-bot");
  if (seeded) codeHost.seedPull(REPO, 7, { head: HEAD, state: "open", trust: "inside", settled: true, reviews: [] });
  const helpers = reviewingHelpers({ session: "tickets", run: () => { throw new Error("no synchronous herdr call is expected"); }, runAsync: run, codeHost: () => codeHost, clones: {}, instance: "work", heads: new Map([[LABEL, HEAD]]) });
  const port = atomicReviewerPort(helpers, { now: () => clock.at, reviewDiff: answeredReviewDiff().reviewDiff });
  return { port, clock, calls };
}

test("an `unknown` reviewer whose pane herdr can still read is working, however long it stays so: `unknown` alone is never ended", async () => {
  await loadReviewerGate();
  const { port, clock } = portFor({ status: "unknown" });
  assert.equal(await port.settled(REF), "working");
  clock.at += REVIEWER_ENDED_CONFIRM_MS;
  assert.equal(await port.settled(REF), "working", "the confirm time has passed");
  clock.at += 10 * REVIEWER_ENDED_CONFIRM_MS;
  assert.equal(await port.settled(REF), "working", "long past it");
});

test("an `unknown` reviewer whose pane herdr has shown gone has exited: ended at once", async () => {
  await loadReviewerGate();
  const { port } = portFor({ status: "unknown", paneGone: true });
  assert.equal(await port.settled(REF), "ended");
});

test("one `idle` read is a pause in a turn, not its end: working until idle has held for the confirm time", async () => {
  await loadReviewerGate();
  const { port, clock } = portFor({ status: "idle" });
  assert.equal(await port.settled(REF), "working", "the first idle read");
  clock.at += REVIEWER_ENDED_CONFIRM_MS - 1;
  assert.equal(await port.settled(REF), "working", "just short of the confirm time");
  clock.at += 1;
  assert.equal(await port.settled(REF), "ended", "idle at its prompt for the confirm time: its turn is over");
});

test("`done` is between turns as `idle` is: ended once it has held for the confirm time", async () => {
  await loadReviewerGate();
  const { port, clock } = portFor({ status: "done" });
  assert.equal(await port.settled(REF), "working");
  clock.at += REVIEWER_ENDED_CONFIRM_MS;
  assert.equal(await port.settled(REF), "ended");
});

test("a working read between two idle reads starts the confirm time again", async () => {
  await loadReviewerGate();
  const seat = { status: "idle" as string | null };
  const { port, clock } = portFor(seat);
  assert.equal(await port.settled(REF), "working");
  clock.at += 60_000;
  seat.status = "working";
  assert.equal(await port.settled(REF), "working");
  clock.at += 60_000;
  seat.status = "idle";
  assert.equal(await port.settled(REF), "working", "idle again");
  clock.at += REVIEWER_ENDED_CONFIRM_MS - 120_000;
  assert.equal(await port.settled(REF), "working", "the confirm time since the FIRST idle read has passed, but a working read came between");
  clock.at += 120_000;
  assert.equal(await port.settled(REF), "ended", "the confirm time since the second idle read");
});

test("an `unknown` read between two idle reads starts the confirm time again, as a working read does", async () => {
  await loadReviewerGate();
  const seat = { status: "idle" as string | null };
  const { port, clock } = portFor(seat);
  assert.equal(await port.settled(REF), "working");
  seat.status = "unknown";
  clock.at += REVIEWER_ENDED_CONFIRM_MS / 2;
  assert.equal(await port.settled(REF), "working");
  seat.status = "idle";
  clock.at += REVIEWER_ENDED_CONFIRM_MS / 2;
  assert.equal(await port.settled(REF), "working", "idle since the unknown read only");
  clock.at += REVIEWER_ENDED_CONFIRM_MS;
  assert.equal(await port.settled(REF), "ended", "idle for the confirm time since the unknown read");
});

test("a reprompt that could not be sent began no turn: the idle time read before it stands", async () => {
  await loadReviewerGate();
  const { port, clock } = portFor({ status: "idle" }, { seeded: false });
  assert.equal(await port.settled(REF), "working");
  clock.at += REVIEWER_ENDED_CONFIRM_MS;
  assert.ok("refusal" in await port.reprompt(REF), "the pull request cannot be read, so no prompt is sent");
  assert.equal(await port.settled(REF), "ended");
});

test("a reprompt begins a new turn: the idle time read before it is forgotten", async () => {
  await loadReviewerGate();
  const { port, clock, calls } = portFor({ status: "idle" });
  assert.equal(await port.settled(REF), "working");
  clock.at += REVIEWER_ENDED_CONFIRM_MS;
  assert.deepEqual(await port.reprompt(REF), { prompted: true });
  assert.ok(calls.some((args) => args.includes("prompt")), "the prompt was sent");
  assert.equal(await port.settled(REF), "working", "idle since the prompt only, so not yet ended");
  clock.at += REVIEWER_ENDED_CONFIRM_MS;
  assert.equal(await port.settled(REF), "ended");
});

test("a seat herdr lists no agent for is gone, and so is a head the seat was not started for", async () => {
  await loadReviewerGate();
  const { port } = portFor({ status: null });
  assert.equal(await port.settled(REF), "gone");
  const other = portFor({ status: "idle" });
  assert.equal(await other.port.settled({ pr: PR, head: "h2" }), "gone");
});
