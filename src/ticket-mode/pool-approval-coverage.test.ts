import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { attentionItems } from "../mcp/needs-attention.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { createFakeReviewer } from "../plugins/fakes/reviewer.ts";
import type { ReviewState } from "../plugins/contracts/code-host.ts";
import { loadSignals, setSignals } from "./board-signals/store.ts";
import { syncBoardSignals } from "./board-signals/sweep.ts";
import { approvalCoverageSignal, MAX_RERUN_REFUSALS, onlyApprovalRed, refusalReasonsOf, rerunCoveredRefusal, syncApprovalCoverage } from "./pool-approval-coverage.ts";
import type { PoolContext } from "./pool-context.ts";
import { poolFixture } from "./pool-fixture.ts";
import { loadReviewerGate, REVIEWER_LOGIN } from "./reviewer-port.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";

const REPO = "a11ign/nbl-ui-netbox";
const FIRST = "a1a1a1a1a1a1";
const SECOND = "b2b2b2b2b2b2";
const MIN = 60_000;
const NOW = Date.parse("2026-12-06T12:00:00Z");
const REFUSAL_JOB = `https://github.com/${REPO}/actions/runs/500/job/51`;
const stamped = (lines: string[]): string => lines.map((line, at) => `2026-12-06T10:00:0${at}.1234567Z ${line}`).join("\n");

/** The refusal `merge-guard --ci-gate` prints for a head its approval does not cover, as a job log holds it: runner timestamps, a reason over three lines, and the step's failure. */
const APPROVAL_REASON = [
  `- APPROVAL DOES NOT COVER THE HEAD: approved by ${REVIEWER_LOGIN} at ${FIRST.slice(0, 10)}; the head is ${SECOND.slice(0, 10)}.`,
  "  A commit after the approval is not a merge from main, so a reviewer has not read it.",
  "  Merges from main do not count against an approval; any other commit does. Ask the reviewer to re-review the new commits.",
];
const HOLD_REASON = ["- HELD: hold:chairman is on this pull request."];
const refusalLog = (...reasons: string[][]): string => stamped(["REFUSING to auto-arm #5756:", ...reasons.flat(), "##[error]Process completed with exit code 2."]);

const check = (name: string, conclusion: string, over: Record<string, unknown> = {}) => ({ name, status: "COMPLETED", conclusion, startedAt: "2026-12-06T10:00:00Z", completedAt: "2026-12-06T10:05:00Z", ...over });
const APPROVAL_RED = [check("deliberateRefusals", "FAILURE", { detailsUrl: REFUSAL_JOB }), check("gate", "FAILURE"), check("ts", "SUCCESS"), check("suite", "SUCCESS")];
const REFUSAL_AND_GATE = APPROVAL_RED.slice(0, 2);
const approved = (commit: string, at = 1) => ({ author: REVIEWER_LOGIN, state: "APPROVED", commit, at });
const APPROVED_AT_BOTH = [approved(FIRST), approved(SECOND, 2)];

type World = Readonly<{ rollup?: unknown[]; log?: string | null; unrequiredRed?: string[] }>;

/** The reviewers the early pass and the full sweep start over a `world` of `options`. */
async function startedOver(options: World) {
  const run = await world(options);
  await run.pool.startGreenReviewers();
  await run.pool.reviewNewHeads();
  return run.reviewer.started;
}

/** The reruns asked for over a `world` of `options` once the reviewer's approval is posted at its head, after one look. */
async function rerunsOver(options: World) {
  const run = await world(options);
  run.pull.reviews = APPROVED_AT_BOTH;
  await run.pool.reviewNewHeads();
  return run.reruns();
}

/**
 * The pool over pull request #1 of `REPO`, approved at {@link FIRST}, whose head is {@link SECOND}, with the checks `rollup` (red only for approval by default), the job log `log` (none: it cannot be read), and the checks `unrequiredRed` names, which the
 * branch does not require.
 */
async function world({ rollup = APPROVAL_RED, log = refusalLog(APPROVAL_REASON), unrequiredRed }: World = {}) {
  await loadReviewerGate();
  const clock = { ms: NOW };
  const fixture = poolFixture({ keys: ["NBF-1"], tickets: { reviewer: "atomic", drafts: false }, now: () => clock.ms });
  const host = createFakeCodeHost("worker-bot");
  if (log !== null) host.checksAndClaims.logs.set(REFUSAL_JOB, log);
  const { url } = host.seedPull(REPO, 1, { head: SECOND, settled: false, trust: "inside", reviews: [approved(FIRST)], view: { statusCheckRollup: rollup }, ...(unrequiredRed === undefined ? {} : { unrequiredRed }) });
  const reviewer = createFakeReviewer();
  await reviewer.load();
  const pool = fixture.restart({ codeHost: host, reviewer });
  const logReads = (): number => host.calls.filter((call) => call === `readCheckLog ${REFUSAL_JOB}`).length;
  return { host, reviewer, pool, clock, pull: host.pullAt(url)!, url, logReads, reruns: () => host.checksAndClaims.reruns };
}

/** What the board wrote to its log while `act` ran. */
async function captured(act: () => Promise<void>): Promise<string> {
  const written: string[] = [];
  await runThenRestore(act, collectLog(written));
  return written.join("");
}

/** Runs `act` and then `restore`, whatever `act` does. */
async function runThenRestore(act: () => Promise<void>, restore: () => void): Promise<void> {
  try {
    await act();
  } finally {
    restore();
  }
}

/** Points `write` of the board's log at `written`, and returns what puts it back. */
function collectLog(written: string[]): () => void {
  const write = process.stderr.write;
  process.stderr.write = ((chunk: string) => { written.push(String(chunk)); return true; }) as typeof process.stderr.write;
  return () => { process.stderr.write = write; };
}

const NOT_APPROVAL_ONLY: readonly (readonly [string, World])[] = [
  ["a failing test", { rollup: [...REFUSAL_AND_GATE, check("ts", "FAILURE"), check("suite", "SUCCESS")] }],
  ["a check still running", { rollup: [...REFUSAL_AND_GATE, check("ts", "", { status: "IN_PROGRESS", conclusion: undefined })] }],
  ["a timed out check", { rollup: [...REFUSAL_AND_GATE, check("ts", "TIMED_OUT")] }],
  ["a cancelled check", { rollup: [...REFUSAL_AND_GATE, check("ts", "CANCELLED")] }],
  ["no deliberateRefusals among the reds", { rollup: [check("gate", "FAILURE"), check("ts", "SUCCESS")] }],
  ["no checks at all", { rollup: [] }],
  ["a hold", { log: refusalLog(HOLD_REASON) }],
  ["a hold and an approval reason", { log: refusalLog(APPROVAL_REASON, HOLD_REASON) }],
  ["an approval reason and a hold", { log: refusalLog(HOLD_REASON, APPROVAL_REASON) }],
  ["a reason reasonKind does not know", { log: refusalLog(["- SOMETHING NEW THE GUARD LEARNED."]) }],
  ["a head that is not the branch tip", { log: refusalLog(["- GITHUB'S HEAD IS NOT THE BRANCH TIP: recorded b2b2, real tip c3c3."]) }],
  ["a log with no refusal block", { log: stamped(["Run agent-org merge-guard --ci-gate 5756", "##[error]Process completed with exit code 1."]) }],
  ["a refusal block with no reason", { log: refusalLog() }],
  ["a log that cannot be read", { log: null }],
];

test("A11-549: a pull request approved at A, head B, red only for deliberateRefusals (one approval reason) and its gate, gets a reviewer for B from the early pass and from the full sweep", async () => {
  const early = await world();
  const said = await captured(async () => { await early.pool.startGreenReviewers(); });
  assert.deepEqual(early.reviewer.started, [{ pr: early.url, head: SECOND }], "the early pass starts the reviewer for B");
  assert.ok(said.includes(`${early.url}: the reviewer started for ${SECOND.slice(0, 8)}, whose only red is deliberateRefusals refusing for approval coverage`), said);
  await early.pool.reviewNewHeads();
  assert.equal(early.reviewer.started.length, 1, "and the sweep starts no second one");
  const sweep = await world();
  await sweep.pool.reviewNewHeads();
  assert.deepEqual(sweep.reviewer.started, [{ pr: sweep.url, head: SECOND }], "the full sweep starts it too");
});

test("A11-549: the same pull request with a real test failing at B, a check still running, or a refusal that is not for approval coverage gets no reviewer for B", async () => {
  for (const [why, options] of NOT_APPROVAL_ONLY) assert.deepEqual(await startedOver(options), [], `${why}: no reviewer for B`);
});

test("A11-549: a red check the branch does not require holds nothing, so the head red only for approval plus an unrequired check still gets its reviewer", async () => {
  const run = await world({ rollup: [...REFUSAL_AND_GATE, check("lint", "FAILURE")], unrequiredRed: ["lint"] });
  await run.pool.startGreenReviewers();
  assert.deepEqual(run.reviewer.started, [{ pr: run.url, head: SECOND }]);
});

test("A11-549: the job's log is read once for a head however many looks follow", async () => {
  const run = await world();
  await run.pool.startGreenReviewers();
  await run.pool.reviewNewHeads();
  await run.pool.reviewNewHeads();
  assert.equal(run.logReads(), 1, "one read for three looks");
});

test("A11-549: a log that could not be read is asked for again after 5 minutes, and once it is readable the reviewer starts", async () => {
  const run = await world({ log: null });
  await run.pool.reviewNewHeads();
  await run.pool.reviewNewHeads();
  assert.equal(run.logReads(), 1, "an unreadable log is asked for again only after a while, not at every look");
  run.host.checksAndClaims.logs.set(REFUSAL_JOB, refusalLog(APPROVAL_REASON));
  run.clock.ms += 6 * MIN;
  await run.pool.reviewNewHeads();
  assert.equal(run.logReads(), 2, "and it is asked for again once that while has passed");
  assert.deepEqual(run.reviewer.started, [{ pr: run.url, head: SECOND }], "an unreadable log is not remembered as not-approval");
});

test("A11-549: once the reviewer's approval is posted at B, the refusal's job is rerun once, and not again at the next look", async () => {
  const run = await world();
  await run.pool.reviewNewHeads();
  assert.deepEqual(run.reruns(), [], "nothing is rerun before B is approved: the refusal is right");
  run.pull.reviews = APPROVED_AT_BOTH;
  const said = await captured(async () => { await run.pool.reviewNewHeads(); });
  assert.deepEqual(run.reruns(), [[REFUSAL_JOB]], "rerunFailedChecks is asked once, with the refusal's address");
  assert.ok(said.includes(`${run.url}: the head ${SECOND.slice(0, 8)} is approved, so deliberateRefusals and the checks that need it were rerun`), said);
  await run.pool.reviewNewHeads();
  await run.pool.startGreenReviewers();
  assert.equal(run.reruns().length, 1, "and not again");
});

test("A11-549: no rerun is asked for before B is approved, or when B is approved but refused for a hold, red for a failing test, or blocked", async () => {
  const stale = await world();
  await stale.pool.reviewNewHeads();
  assert.deepEqual(stale.reruns(), [], "approved at A only");
  assert.deepEqual(await rerunsOver({ log: refusalLog(HOLD_REASON) }), [], "refused for a hold: a rerun would refuse again");
  assert.deepEqual(await rerunsOver({ rollup: [...REFUSAL_AND_GATE, check("ts", "FAILURE")] }), [], "a failing test: the rerun is the check flow's");
  const blocked = await world();
  blocked.pull.reviews = [approved(FIRST), { author: REVIEWER_LOGIN, state: "CHANGES_REQUESTED", commit: SECOND, at: 2 }];
  await blocked.pool.reviewNewHeads();
  assert.deepEqual(blocked.reruns(), [], "changes requested at B: not an approval");
});

test("A11-549: a rerun the host refuses is asked again at the next look, at most MAX_RERUN_REFUSALS times for a head, and the board says when it stops", async () => {
  const run = await world();
  run.host.checksAndClaims.rerunRefusal = "the run is too old to rerun";
  run.pull.reviews = APPROVED_AT_BOTH;
  const said = await captured(async () => { for (let look = 0; look < MAX_RERUN_REFUSALS + 2; look += 1) await run.pool.reviewNewHeads(); });
  assert.equal(run.host.calls.filter((call) => call === "rerunFailedChecks").length, MAX_RERUN_REFUSALS, "asked three times and no more");
  assert.equal(said.split("was refused (the run is too old to rerun)").length - 1, MAX_RERUN_REFUSALS, "each refusal is logged with its reason");
  assert.ok(said.includes(`the board stops asking for this head after ${MAX_RERUN_REFUSALS} refusals`), "and the stop is said");
});

test("A11-549: the reviewer is started with a brief that says its head is red only for approval coverage, and a settled head's brief says nothing of it", async () => {
  const run = await world();
  await run.pool.startGreenReviewers();
  assert.equal(run.reviewer.briefs[0]?.approvalOnlyRed, true);
  const green = await world({ rollup: APPROVAL_RED.map((each) => ({ ...each, conclusion: "SUCCESS" })) });
  green.pull.settled = true;
  await green.pool.startGreenReviewers();
  assert.equal("approvalOnlyRed" in (green.reviewer.briefs[0] ?? {}), false);
});

test("A11-549: a rollup as long as a page of the host's may be cut, so a head whose visible checks are red only for approval is not approval-only", async () => {
  const filler = Array.from({ length: 98 }, (_, at) => check(`job-${at}`, "SUCCESS"));
  assert.deepEqual(await startedOver({ rollup: [...REFUSAL_AND_GATE, ...filler] }), [], "100 checks");
  assert.deepEqual(await startedOver({ rollup: [...REFUSAL_AND_GATE, ...filler.slice(1)] }), [{ pr: `https://github.com/${REPO}/pull/1`, head: SECOND }], "99 checks");
});

test("A11-549: no rerun is asked while a run of the workflow is still going at the head, nor when the host cannot tell, and it is asked at the next look once the head is quiet", async () => {
  const run = await world();
  run.pull.reviews = APPROVED_AT_BOTH;
  run.host.checksAndClaims.runsInProgress = true;
  await run.pool.reviewNewHeads();
  run.host.checksAndClaims.runsInProgress = null;
  await run.pool.reviewNewHeads();
  assert.deepEqual(run.host.checksAndClaims.reruns, [], "a run in progress, or one the host cannot read, is waited for");
  run.host.checksAndClaims.runsInProgress = false;
  await run.pool.reviewNewHeads();
  assert.equal(run.host.checksAndClaims.reruns.length, 1, "a quiet head is rerun");
});

test("A11-549: no rerun is asked for a pull request the host does not show open", async () => {
  const closed = async () => "CLOSED";
  const ctx = { now: () => NOW, codeHost: { readPullState: closed, readCheckLog: async () => refusalLog(APPROVAL_REASON), rerunFailedChecks: async () => assert.fail("a closed pull request is not rerun") } } as unknown as PoolContext;
  const state = { head: SECOND, trust: "inside", settled: false, reviews: APPROVED_AT_BOTH, view: { statusCheckRollup: APPROVAL_RED } } as unknown as ReviewState;
  await rerunCoveredRefusal(ctx, `https://github.com/${REPO}/pull/1`, state);
});

test("A11-549: a rerun that throws instead of answering is a refusal, and a log read that throws is a log that could not be read", async () => {
  const run = await world();
  run.pull.reviews = APPROVED_AT_BOTH;
  (run.host as { rerunFailedChecks: unknown }).rerunFailedChecks = () => { throw new Error("gh exploded"); };
  const said = await captured(async () => { await run.pool.reviewNewHeads(); });
  assert.ok(said.includes("was refused (gh exploded)"), said);
  const unreadable = await world();
  (unreadable.host as { readCheckLog: unknown }).readCheckLog = () => { throw new Error("no log for you"); };
  const readSaid = await captured(async () => { await unreadable.pool.reviewNewHeads(); });
  assert.ok(readSaid.includes("could not be read: no log for you"), readSaid);
  assert.deepEqual(unreadable.reviewer.started, []);
});

test("A11-549: onlyApprovalRed is false for a settled head without reading its log", async () => {
  const settled = { head: SECOND, trust: "inside", reviews: [], settled: true, view: { statusCheckRollup: APPROVAL_RED } } as ReviewState;
  const ctx = { codeHost: { readCheckLog: async () => assert.fail("a head that is green needs no reading") } } as unknown as PoolContext;
  assert.equal(await onlyApprovalRed(ctx, settled), false);
});

test("A11-549: refusalReasonsOf reads one reason a line however many lines it runs over, from the last refusal block, without colour or timestamps", () => {
  const names = (jobLog: string) => refusalReasonsOf(jobLog).map((reason) => reason.split(":")[0]);
  assert.deepEqual(names(refusalLog(APPROVAL_REASON, HOLD_REASON)), ["APPROVAL DOES NOT COVER THE HEAD", "HELD"]);
  assert.deepEqual(names(`${refusalLog(HOLD_REASON)}\n\u001b[31m${refusalLog(APPROVAL_REASON)}\u001b[0m`), ["APPROVAL DOES NOT COVER THE HEAD"], "the last block is the job's last attempt");
  assert.deepEqual(names("nothing refused here"), []);
});

const REPOSITORY = "a11ign/a11ign";
const STUCK = "https://github.com/a11ign/a11ign/pull/5756";
const HELD = "https://github.com/a11ign/a11ign/pull/5760";
const OUTSIDER = "https://github.com/a11ign/a11ign/pull/5761";
const DRAFT = "https://github.com/a11ign/a11ign/pull/5762";
const HEAD = "bbbbbbbbbbbbbbbb";
const APPROVED_AT = "aaaaaaaaaaaaaaaa";
const reviewed = (commit: string, state = "APPROVED", author = REVIEWER_LOGIN) => ({ author, state, commit, at: NOW - 600 * MIN });

/** The review state of a pull request approved at {@link APPROVED_AT}, whose head is {@link HEAD}, whose first check run started `minutes` before {@link NOW}. `over` changes it. */
const stale = (minutes: number, over: Partial<ReviewState> = {}): ReviewState => ({
  head: HEAD, trust: "inside", settled: false, reviews: [reviewed(APPROVED_AT)],
  view: { statusCheckRollup: [{ name: "ts", startedAt: new Date(NOW - minutes * MIN).toISOString() }, { name: "gate", startedAt: new Date(NOW - (minutes - 3) * MIN).toISOString() }] }, ...over,
});

type Board = { urls: string[] | null; states: Record<string, ReviewState | null>; started: string[]; carried: string[]; entries: Entry[]; reviewerOn: boolean };
const board = (over: Partial<Board> = {}): Board => ({ urls: [STUCK], states: { [STUCK]: stale(21) }, started: [], carried: [], entries: [], reviewerOn: true, ...over });

const sync = (ctx: PoolContext): Promise<void> => syncApprovalCoverage(ctx, async () => [REPOSITORY]);

/** The signals a sweep writes over `data`. */
async function signalsOver(data: Board) {
  const { ctx, stateDir } = boardOf(data);
  await sync(ctx);
  return loadSignals(stateDir);
}

/** A board over `data`, with a state directory of its own. */
function boardOf(data: Board): { ctx: PoolContext; stateDir: string } {
  const stateDir = tmpDir("approval-coverage-");
  const codeHost = { openPullUrlsOf: async (repository: string) => (repository === REPOSITORY ? data.urls : []), readReviewState: async (url: string) => data.states[url] ?? null };
  const ctx = {
    settings: { stateDir }, get reviewer() { return data.reviewerOn ? {} : undefined; }, codeHost, store: { get: () => ({ entries: data.entries }) }, now: () => NOW,
    reviewerStarted: new Set(data.started), reviewerMemory: { carried: new Set(data.carried) },
  } as unknown as PoolContext;
  return { ctx, stateDir };
}

const NOT_LISTED: readonly (readonly [string, Partial<Board>])[] = [
  ["a reviewer started for the head", { started: [`${STUCK}@${HEAD}`] }],
  ["an approval carried to the head", { carried: [`${STUCK}@${HEAD}`] }],
  ["a review posted at the head", { states: { [STUCK]: stale(30, { reviews: [reviewed(APPROVED_AT), reviewed(HEAD, "CHANGES_REQUESTED")] }) } }],
  ["an approval at the head", { states: { [STUCK]: stale(30, { reviews: [reviewed(HEAD)] }) } }],
  ["no approval at all", { states: { [STUCK]: stale(30, { reviews: [] }) } }],
  ["an approval by someone other than the reviewer", { states: { [STUCK]: stale(30, { reviews: [reviewed(APPROVED_AT, "APPROVED", "someone")] }) } }],
  ["an author outside the org", { states: { [STUCK]: stale(30, { trust: "outside" }) } }],
  ["a draft", { states: { [STUCK]: stale(30, { view: { isDraft: true } }) } }],
];

test("A11-549: a pull request approved at A, head B, with no reviewer for B and B's checks started 21 minutes ago is an approval-not-covering-head item of needs_attention", async () => {
  const signals = await signalsOver(board());
  assert.deepEqual(signals.map(({ kind, key, since }) => [kind, key, since]), [["approval-not-covering-head", null, NOW - 21 * MIN]]);
  const items = attentionItems({ asks: [], queue: { entries: [], paused: false, max: 3 }, health: null, signals }, NOW);
  assert.deepEqual(items.map(({ kind, reason, act }) => [kind, reason, act]), [[
    "approval-not-covering-head",
    "a11ign/a11ign #5756 was approved at aaaaaaaa, its head is bbbbbbbb, and no reviewer has started for the head",
    "no board action: a reviewer starts for a head whose checks are green or red only for approval coverage; if the head is red for another reason, fix that, and if it is not, approve the head and rerun its failed checks",
  ]]);
});

test("A11-549: at 19 minutes, and at exactly 20, the pull request is not yet listed", async () => {
  assert.deepEqual(await signalsOver(board({ states: { [STUCK]: stale(19) } })), []);
  assert.deepEqual(await signalsOver(board({ states: { [STUCK]: stale(20) } })), [], "exactly 20 minutes is not more than 20");
});

test("A11-549: a reviewer started for the head, an approval carried to it, a review at it, an approval at it, no approval, someone else's approval, an outside author and a draft are not listed", async () => {
  for (const [why, over] of NOT_LISTED) assert.deepEqual(await signalsOver(board(over)), [], why);
});

test("A11-549: a pull request a ticket's run holds is listed under the ticket's key, and an outside author's and a draft beside it are not", async () => {
  const holding = { ticket: { key: "A11-537" }, phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "a11ign", url: HELD }] } } as unknown as Entry;
  const states = { [HELD]: stale(600), [OUTSIDER]: stale(600, { trust: "outside" }), [DRAFT]: stale(600, { view: { isDraft: true } }) };
  const signals = await signalsOver(board({ urls: [HELD, OUTSIDER, DRAFT], states, entries: [holding] }));
  assert.deepEqual(signals.map(({ key, reason }) => [key, reason.split(" was")[0]]), [["A11-537", "a11ign/a11ign #5760"]]);
});

test("A11-549: a head with no check run that has started is counted from the newest approval, and a started reviewer clears the item", () => {
  const looked = { url: STUCK, state: stale(0, { view: { statusCheckRollup: [] } }), started: false, key: null };
  assert.equal(approvalCoverageSignal(looked, NOW)?.since, NOW - 600 * MIN, "no check run at all: the approval's time");
  assert.equal(approvalCoverageSignal(looked, NOW - 590 * MIN), null, "an approval 5 minutes old is not stale");
  const queued = stale(0, { view: { statusCheckRollup: [{ name: "ts", startedAt: "0001-01-01T00:00:00Z" }, { name: "gate" }] } });
  assert.equal(approvalCoverageSignal({ ...looked, state: queued }, NOW)?.since, NOW - 600 * MIN, "runs all queued: the approval's time too");
  assert.equal(approvalCoverageSignal({ ...looked, state: stale(40), started: true }, NOW), null, "a started reviewer clears it");
});

test("A11-549: the item clears once the reviewer starts, is listed again if it is not working, and goes with a pull request that is no longer open", async () => {
  const data = board();
  const { ctx, stateDir } = boardOf(data);
  await sync(ctx);
  assert.equal(loadSignals(stateDir).length, 1);
  (ctx.reviewerStarted as Set<string>).add(`${STUCK}@${HEAD}`);
  await sync(ctx);
  assert.deepEqual(loadSignals(stateDir), [], "the reviewer started for the head");
  (ctx.reviewerStarted as Set<string>).clear();
  await sync(ctx);
  assert.equal(loadSignals(stateDir).length, 1, "and it is listed again if it is not working");
  data.urls = [];
  await sync(ctx);
  assert.deepEqual(loadSignals(stateDir), [], "a closed pull request is not listed");
});

const UNKNOWN_READS: readonly (readonly [string, Partial<Board>])[] = [
  ["the list of the repository's open pull requests", { urls: null }],
  ["the pull request's review state", { states: {} }],
];

/** The number of signals that stay once a sweep over a board that wrote one reads `unread` of it. */
async function keptAfter(unread: Partial<Board>): Promise<number> {
  const data = board();
  const { ctx, stateDir } = boardOf(data);
  await sync(ctx);
  Object.assign(data, unread);
  await sync(ctx);
  return loadSignals(stateDir).length;
}

test("A11-549: a read that fails keeps the signal the last sweep wrote", async () => {
  for (const [what, unread] of UNKNOWN_READS) assert.equal(await keptAfter(unread), 1, `${what} could not be read: the last signal stays`);
});

test("A11-549: a read that says the pull request is fine clears the signal the last sweep wrote", async () => {
  const data = board();
  const { ctx, stateDir } = boardOf(data);
  await sync(ctx);
  data.states = { [STUCK]: stale(21, { reviews: [] }) };
  await sync(ctx);
  assert.deepEqual(loadSignals(stateDir), []);
});

test("A11-549: a board with no reviewer reads nothing and clears what an earlier one wrote, and a board that never had one writes no signal", async () => {
  const data = board();
  const { ctx, stateDir } = boardOf(data);
  await sync(ctx);
  data.reviewerOn = false;
  await sync(ctx);
  assert.deepEqual(loadSignals(stateDir), []);
  assert.deepEqual(await signalsOver(board({ reviewerOn: false })), []);
});

test("A11-549: the board-signals sweep runs the approval-coverage source, and its signals sit beside the other sources'", async () => {
  const { ctx, stateDir } = boardOf(board());
  setSignals(stateDir, "tracker-upkeep", [{ kind: "tracker-full", key: null, reason: "full", since: null, act: "act" }]);
  await syncBoardSignals(ctx, [{ name: "approval coverage", sync }]);
  assert.deepEqual(loadSignals(stateDir).map(({ kind }) => kind), ["tracker-full", "approval-not-covering-head"]);
});
