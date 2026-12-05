// no-token: gh -- herdr, the tracker, the answerer and the clock are all injected; nothing is spawned
/**
 * A11-489 (F1 of docs/human-waits.md): an outcome the board cannot end a run on parked the run for a person at once, Off the escalation list. It now goes back to the live worker once, with the kinds the run can end
 * on; the run's second refused outcome parks it with the reason the board always gave.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { outcomeExamples, type OutcomeKind } from "./outcome.ts";
import { herdrName } from "./pool.ts";
import { poolFixture } from "./pool-fixture.ts";
import { clearRunDir } from "./pool-prepare.ts";
import { OUTCOME_SENT_BACK_FILE, outcomeKindsOf, refusedOutcomePrompt } from "./pool-outcome-send-back.ts";
import type { PoolDeps } from "./pool-context.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";
import { ticketDir } from "./ticket-paths.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import type { TicketSource } from "./source.ts";
import { STALE_OUTCOME_FILE } from "./worker-files.ts";

const KEY = "NBF-1";
const HOUR = 3_600_000;
const MS_PER_SECOND = 1000;
/** The pool's clock starts ahead of the real one, so an outcome file the test writes now is older than a run that ends on it, as a worker's is on a real clock. */
const START = Date.now() + HOUR;
const PLANNER = { plan: "-plan-[^/]*\\.md$", planner: { run: "Run the planner with: unattended: plan {key} into {dir}", state: "Planned" } };
const PR = { repo: "agent-org", url: "https://github.com/a11ign/agent-org/pull/1804" };
const WORK_KINDS: readonly OutcomeKind[] = ["draft-pr", "wrong-repo", "done", "checked", "needs-human", "working"];
const PLANNING_KINDS: readonly OutcomeKind[] = ["planned", "needs-human"];
const REVIEW_KINDS: readonly OutcomeKind[] = ["reviewed", "needs-human"];
const SENT_BACK = /^The board cannot end this run on the outcome you wrote: /;
const DONE = { kind: "done", reason: "all verified", evidence: ["npm test: 12 pass"] };
const EDITED = { kind: "checked", reason: "the toast already shows", edit: { title: "t", why: "w" } };
const WITHOUT_EDIT = "Write it again without \"edit\": propose a change to the ticket's text in your pull request body instead.";

/** What a live run is started as: a planning run, the machine's settings, its tracker, the board's other fakes, and what the run is made after it starts (a review round, a step, sub-issues). */
type RunShape = Readonly<{ planning?: boolean; tickets?: Record<string, unknown>; source?: TicketSource; over?: (made: ReturnType<typeof poolFixture>) => Partial<PoolDeps>; as?: (entry: Entry) => Entry }>;

/** One site's case: the outcome the worker writes twice, the reason the board parks it with today, and the kinds the run is told it can end on. */
type Case = Readonly<{ outcome: Record<string, unknown>; reason: RegExp; kinds: readonly OutcomeKind[] }>;

type Run = Awaited<ReturnType<typeof liveRun>>;

for (const kind of ["published", "drafted"]) {
  test(`A11-489 site 1: ${kind} on a work run is sent back once, never to the answerer, then parks`, async () => {
    const answerer = countingAnswerer();
    const run = await onceThenParks({ outcome: { kind }, reason: new RegExp(`the worker wrote ${kind}, which this run cannot end on`), kinds: WORK_KINDS }, { tickets: { autoAnswer: true }, over: answerer.over });
    assert.deepEqual([answerer.asked, run.prompts().length], [[], 1], "a refusal the board made is no question for the answerer");
  });
}

test("A11-489 site 2: reviewed on a run that was not a review run is sent back once, then parks", async () => {
  const run = await onceThenParks({ outcome: { kind: "reviewed" }, reason: /the worker wrote a reviewed outcome, but its run was not a review run/, kinds: WORK_KINDS });
  assert.equal(run.entry(KEY).outcome?.kind, "needs-human");
});

test("A11-489 site 3: planned on a run that was not a planning run is sent back once, then parks", async () => {
  const run = await onceThenParks({ outcome: { kind: "planned" }, reason: /the worker wrote a planned outcome, but its run was not a planning run/, kinds: WORK_KINDS });
  assert.equal(run.entry(KEY).outcome?.kind, "needs-human");
});

test("A11-489 site 4: done on a planning run is sent back once with the planning kinds, then parks", async () => {
  const run = await onceThenParks({ outcome: DONE, reason: /the worker wrote done in a planning run, which completes no ticket: all verified/, kinds: PLANNING_KINDS }, { planning: true });
  assert.equal(run.entry(KEY).outcome?.kind, "needs-human");
});

test("A11-489 site 4: done in a review round of step 1 of 2 is sent back once with the review kinds, then parks", async () => {
  const as = (entry: Entry): Entry => ({ ...entry, review: [PR], partial: "step 1 of 2: the rest" });
  const run = await onceThenParks({ outcome: DONE, reason: /done in a review round of step 1 of 2, which leaves the steps after it to do: all verified/, kinds: REVIEW_KINDS }, { as });
  assert.equal(run.entry(KEY).partial, "step 1 of 2: the rest");
});

test("A11-489 site 4: done on a ticket with open sub-issues is sent back once, then parks", async () => {
  const as = (entry: Entry): Entry => ({ ...entry, ticket: { ...entry.ticket, children: ["NBF-2"] } });
  const run = await onceThenParks({ outcome: DONE, reason: /NBF-1 has open sub-issues \(NBF-2\), which complete it, not its own done: all verified/, kinds: WORK_KINDS }, { as });
  assert.equal(run.entry(KEY).outcome?.kind, "needs-human");
});

test("A11-489 site 5: an edit from a planning run is sent back once, telling the worker to drop it, then parks", async () => {
  const reason = /the toast already shows \(the worker proposed an edit to NBF-1's text from a planning run, which the board does not take\)/;
  const run = await onceThenParks({ outcome: EDITED, reason, kinds: PLANNING_KINDS }, { planning: true });
  assert.ok(run.prompts()[0].endsWith(WITHOUT_EDIT));
});

test("A11-489 site 5: an edit from a review round is sent back once, then parks", async () => {
  const as = (entry: Entry): Entry => ({ ...entry, review: [PR] });
  const run = await onceThenParks({ outcome: EDITED, reason: /from a review run, which the board does not take/, kinds: REVIEW_KINDS }, { as });
  assert.ok(run.prompts()[0].endsWith(WITHOUT_EDIT));
});

test("A11-489 site 6: an edit for a ticket the tracker does not have is sent back once, then parks", async () => {
  const tracker = createFakeTracker([fakeTicket(KEY)]);
  const gone = { on: false };
  const source: TicketSource = { ...tracker, read: async (key) => (gone.on ? null : tracker.read(key)) };
  const run = await onceThenParks({ outcome: EDITED, reason: /could not be recorded: the tracker has no ticket NBF-1/, kinds: WORK_KINDS }, { source, as: (entry) => { gone.on = true; return entry; } });
  assert.ok(run.prompts()[0].endsWith(WITHOUT_EDIT));
});

test("A11-489: a prompt herdr refuses parks the run at once with today's reason", async () => {
  const run = await liveRun({ kind: "reviewed" }, { over: refusingPrompts });
  assert.deepEqual(run.entry(KEY).outcome, { kind: "needs-human", reason: "the worker wrote a reviewed outcome, but its run was not a review run" });
});

test("A11-489: a pass that reads the same outcome while its send-back is in flight leaves the run running, not parked", async () => {
  const held = heldPrompts();
  const run = await liveRun({ kind: "reviewed" }, { over: held.over });
  await run.write({ kind: "reviewed" });
  held.release();
  await settled();
  assert.deepEqual([run.entry(KEY).phase, run.entry(KEY).outcome, run.prompts().length], ["running", undefined, 1]);
});

test("A11-489: a sent-back run whose pane is still idle on the next pass is not ended as one that stopped with no outcome", async () => {
  const run = await liveRun({ kind: "reviewed" });
  await run.tick();
  assert.deepEqual([run.entry(KEY).phase, run.entry(KEY).outcome], ["running", undefined]);
});

test("A11-489: a parked run whose worker writes the same refused published file again is not settled again", async () => {
  const run = await onceThenParks({ outcome: { kind: "published" }, reason: /the worker wrote published, which this run cannot end on/, kinds: WORK_KINDS });
  const parkedAt = run.entry(KEY).finishedAt;
  await run.write({ kind: "published" });
  assert.equal(run.entry(KEY).finishedAt, parkedAt);
});

test("A11-489: a finished run whose unreadable outcome file is corrected to a refused kind ends on that refusal, as before", async () => {
  const run = await liveRun({ kind: "bogus" });
  run.store.set({ ...run.store.get(), entries: run.store.get().entries.map((entry) => ({ ...entry, workspace: undefined })) });
  await run.write({ kind: "reviewed" });
  assert.deepEqual(run.entry(KEY).outcome, { kind: "needs-human", reason: "the worker wrote a reviewed outcome, but its run was not a review run" });
});

test("A11-489: a talk session gets no send-back and parks at once", async () => {
  const run = await liveRun({ kind: "reviewed" }, { as: (entry) => ({ ...entry, talk: true }) });
  assert.deepEqual([run.prompts().length, run.entry(KEY).outcome?.kind], [0, "needs-human"]);
});

test("A11-489: a run's start removes the send-back an earlier run of the ticket spent", () => {
  const made = poolFixture({ keys: [KEY] });
  const dir = ticketDir(made.settings, KEY);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, OUTCOME_SENT_BACK_FILE), "{}\n");
  clearRunDir({ deps: { pluginRecord: join(made.root, "none.json") }, settings: made.settings } as Parameters<typeof clearRunDir>[0], made.root, dir);
  assert.equal(existsSync(join(dir, OUTCOME_SENT_BACK_FILE)), false);
});

test("A11-489: the kinds a work run, on a machine that keeps drafts and one that does not, and a planning run are told are the kinds their briefs offer", async () => {
  const shapes: readonly RunShape[] = [{}, { tickets: { drafts: false } }, { planning: true }];
  const offered = await Promise.all(shapes.map(briefOffersItsKinds));
  assert.deepEqual(offered, [true, true, true]);
});

test("A11-489: the kinds a review round, a round-cap or stand-off planner and a wait-cycle planner are told are the kinds their briefs offer", () => {
  const made = poolFixture({ keys: [KEY] });
  const ctx = { settings: made.settings } as Parameters<typeof outcomeKindsOf>[0];
  const review = { ...made.entry(KEY), review: [PR] };
  const cases: readonly (readonly [string, Entry])[] = [["worker-files.ts", review], ["cap-brief.ts", review], ["standoff-brief.ts", review], ["cycle-brief.ts", { ...made.entry(KEY), cycleRound: {} as Entry["cycleRound"] }]];
  const offered = cases.map(([file, shaped]) => readFileSync(new URL(`./${file}`, import.meta.url), "utf8").includes(listedIn(outcomeKindsOf(ctx, shaped) ?? [])));
  assert.deepEqual(offered, [true, true, true, true]);
});

test("A11-489: the prompt is one line naming the refusal and the kinds", () => {
  assert.equal(refusedOutcomePrompt({ refusal: "the worker wrote published,\nwhich this run cannot end on" }, ["reviewed", "needs-human"]),
    "The board cannot end this run on the outcome you wrote: the worker wrote published, which this run cannot end on. This run can end on: reviewed, needs-human. Decide which fits, write the outcome file again in the shape your brief shows, as the last thing you do.");
});

/** The answerer, counting the questions it is `asked`, as the deps `over` a pool takes. */
function countingAnswerer() {
  const asked: string[] = [];
  return { asked, over: (): Partial<PoolDeps> => ({ answerer: async (prompt: string) => { asked.push(prompt); return "{}"; } }) };
}

/** One site's case `site`: the outcome sent back once, then parked on the second, for a run of `shape`. */
async function onceThenParks(site: Case, shape: RunShape = {}): Promise<Run> {
  const run = await liveRun(site.outcome, shape);
  sentBackOnce(run, site);
  await parksOnSecond(run, site);
  return run;
}

/** NBF-1's run, live, of the given `shape`, with its worker writing `outcome` and going idle: the first tick after settles it. */
async function liveRun(outcome: Record<string, unknown>, shape: RunShape = {}) {
  const clock = { now: START };
  const made = poolFixture({ keys: [KEY], max: 1, now: () => clock.now, planFirst: shape.planning === true ? [KEY] : [], tickets: { ...(shape.planning === true ? PLANNER : {}), ...shape.tickets }, ...(shape.source === undefined ? {} : { source: shape.source }) });
  const pool = made.restart(shape.over?.(made) ?? {});
  const dir = ticketDir(made.settings, KEY);
  await pool.tick();
  made.status.set(herdrName(KEY), "working");
  await pool.tick();
  made.store.set({ ...made.store.get(), entries: made.store.get().entries.map((entry) => (entry.ticket.key === KEY ? (shape.as ?? ((same) => same))(entry) : entry)) });
  const write = async (written: Record<string, unknown>) => { clock.now += MS_PER_SECOND; writeOutcome(dir, written, clock.now); made.status.set(herdrName(KEY), "idle"); await pool.tick(); await settled(); };
  const tick = async () => { clock.now += MS_PER_SECOND; await pool.tick(); await settled(); };
  await write(outcome);
  return { ...made, dir, write, tick, prompts: () => made.herdr.calls.filter((args) => args.includes("prompt")).map((args) => String(args.at(-1))).filter((text) => SENT_BACK.test(text)) };
}

/** The first refused outcome of `run` went back to the worker once, naming the refusal and the kinds of `site`, and the run is still running with its outcome marked stale. */
function sentBackOnce(run: Run, site: Case): void {
  assert.equal(run.prompts().length, 1, "one prompt");
  assert.match(run.prompts()[0], site.reason);
  assert.ok(run.prompts()[0].includes(`This run can end on: ${site.kinds.join(", ")}.`), run.prompts()[0]);
  assert.deepEqual([run.entry(KEY).phase, run.entry(KEY).outcome], ["running", undefined], "not parked");
  assert.ok(existsSync(join(run.dir, STALE_OUTCOME_FILE)), "its outcome is marked stale");
  assert.ok(existsSync(join(run.dir, OUTCOME_SENT_BACK_FILE)), "the send-back is recorded");
}

/** The worker of `run` wrote the same refused outcome of `site` again: the run parks with today's reason, and no second prompt goes. */
async function parksOnSecond(run: Run, site: Case): Promise<void> {
  await run.write(site.outcome);
  const ended = run.entry(KEY).outcome;
  assert.equal(ended?.kind, "needs-human");
  assert.match(ended?.kind === "needs-human" ? ended.reason : "", site.reason);
  assert.equal(ended !== undefined && "refused" in ended, false, "the board's mark is not recorded");
  assert.equal(run.prompts().length, 1, "no second prompt");
}

/** The deps `over` the pool `made` makes: a herdr that refuses every prompt and answers everything else as the fixture's does. */
function refusingPrompts(made: ReturnType<typeof poolFixture>): Partial<PoolDeps> {
  return { herdr: (args: string[]) => {
    if (args.includes("prompt")) throw Object.assign(new Error("herdr exited 1"), { stderr: "agent_not_found\n" });
    return made.herdr.run(args);
  } };
}

/** A herdr whose prompts herdr holds unanswered until `release`, as the deps `over` a pool takes, answering everything else as the fixture's does. */
function heldPrompts() {
  const gate = { release: () => {} };
  const waiting = new Promise<void>((resolve) => { gate.release = resolve; });
  const over = (made: ReturnType<typeof poolFixture>): Partial<PoolDeps> => ({ herdrAsync: async (args: string[]) => {
    const answer = made.herdr.run(args);
    if (args.includes("prompt")) await waiting;
    return answer;
  } });
  return { over, release: () => gate.release() };
}

/** Whether the brief a run of `shape` was started with offers exactly the kinds {@link outcomeKindsOf} names for it. */
async function briefOffersItsKinds(shape: RunShape): Promise<boolean> {
  const run = await liveRun({ kind: "working", reason: "still building" }, shape);
  const kinds = outcomeKindsOf({ settings: run.settings } as Parameters<typeof outcomeKindsOf>[0], run.entry(KEY));
  return kinds !== null && readFileSync(join(run.dir, "brief.md"), "utf8").includes(outcomeExamples(kinds));
}

/** The call a brief module makes to list `kinds` as its outcome examples, as its source spells it. PURE. */
const listedIn = (kinds: readonly OutcomeKind[]): string => `outcomeExamples([${kinds.map((kind) => JSON.stringify(kind)).join(", ")}])`;

/** The outcome file in `dir`, holding `outcome`, written at the pool's clock `now`, so it is newer than any stale mark the board made before. */
function writeOutcome(dir: string, outcome: Record<string, unknown>, now: number): void {
  const path = join(dir, "outcome.json");
  writeFileSync(path, JSON.stringify(outcome));
  utimesSync(path, now / MS_PER_SECOND, now / MS_PER_SECOND);
}

/** Let the pool's settle, which a tick starts and does not wait for, finish. */
async function settled(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}
