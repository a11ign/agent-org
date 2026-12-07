// no-token: gh -- no `gh`, `herdr` or `git` is run; the rows, pull requests, listing and clock are fixtures, and the only file written is the failure ledger of a temporary directory (a11ign/agent-org#458)
// #458: a claimed worker that STOPPED mid-task (idle or done, a claim naming a branch, no open pull request, no pending check, no declared wait) is woken with
// "continue" after M minutes, measured on the row; the 45-minute clock stays for everything else. Each nudge appends one `claimed-worker-stalled` event.
//
// EVERY "NOT NUDGED" ASSERTION HAS A TWIN: the same fixture with ONE thing changed that IS nudged (`fixture` below, and each case names its twin), so a decider that
// never fires turns the twins red and one that always fires turns the controls red. The mutations, both directions, are in the pull request.
// agent-org#1389 (the 18:08Z ref worker-agent-org-1354/#1354/1791914892290): a claimed holder that is idle while the machinery canary is still WATCHING a flag its
// row names is WAITING on the canary's hour (`canary-hour`), not stopped, so it is not nudged; the same holder once the hour is decided is nudged at M.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claimStallTick } from "./work-gate/claim-stall-tick.ts";
import { claimRecordComment } from "./row-claim.ts";
import { CLAIMED_WORKER_STALLED, recordStalledNudges, stalledNudgeEvents } from "./claim-stall.ts";
import { STALL_INTERVAL_MS, STALL_UNTOLD_RELEASE_MS } from "./claim-stall/stall-causes-and-claim-readings.ts";
import { FAILURE_LEDGER_FILE, parseFailureLedger, repeatsIn } from "./failure-ledger.ts";
import { WORKER_STATE_DIR, writeDeclaration, type Declaration } from "./worker-state.ts";
import { IDLE_CLAIMANT_MINUTES, STOPPED_CLAIMANT_MINUTES, WAIT_FIELDS, idleClaimantReading, isStoppedHolder, stoppedNudgePrompt } from "./idle-claimant.ts";
import { FLAG_REGISTRY } from "./machinery-flag.ts";
import { CANARY_STATE_FILE } from "./org-health/claim-and-tick-readings.ts";
import { StallMemory } from "./claim-stall/stall-memory.test.support.ts";

const MIN = 60_000;
const T0 = Date.parse("2026-10-10T09:00:00Z");
const STOPPED_MINUTES = STOPPED_CLAIMANT_MINUTES;
const STANDING = [{ label: "ceo", status: "done" }, { label: "orchestrator", status: "done" }];
const listing = (workers: Record<string, string>) => [...STANDING, ...Object.entries(workers).map(([label, status]) => ({ label, status }))];

const noGit = { git: () => ({ status: 0, out: "" }), exists: () => false, mtime: () => null };
/** The claim record exactly as `row-claim.ts` writes it, made `minutesBefore` T0; young (20 minutes) so the 45-minute no-progress clock is never the cause of a nudge. */
const claimed = (row: number, session: string, { minutesBefore = 20, nothing = null as string | null } = {}) => ({ number: row, comments: [{
  body: claimRecordComment({ session, ...(nothing === null ? { branch: `agent/x-${row}`, worktree: `../wt-${row}` } : { nothing }) }),
  createdAt: new Date(T0 - minutesBefore * MIN).toISOString(), author: { login: "a11ign-ai-workers" } }] });
const rowOf = (number: number, session: string, { body = "", labels = [] as string[] } = {}) => ({ number, title: `row ${number}`, body, blockedBy: { nodes: [] },
  labels: ["in-progress", `session:${session}`, ...labels].map((name) => ({ name })) });
/** An open pull request of the claim's branch. `pending` is a check run still in progress, which the gate reads from the rollup (it recomputes `checksPending` itself). */
const prOf = (row: number, { pending = false } = {}) => ({ number: 9000 + row, headRefName: `agent/x-${row}`, reviewDecision: "REVIEW_REQUIRED", labels: [],
  statusCheckRollup: [pending
    ? { name: "gate", status: "IN_PROGRESS", startedAt: "2026-10-10T08:50:00Z", completedAt: "0001-01-01T00:00:00Z" }
    : { name: "gate", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-10-10T08:50:00Z", completedAt: "2026-10-10T08:55:00Z" }] });

type Order = { session: string; cause: string; causeKey: string; prompt: string; release?: { why: string } };
type Fixture = { rows?: ReturnType<typeof rowOf>[]; comments?: ReturnType<typeof claimed>[]; prs?: object[]; workers?: Record<string, string>; stateDir?: string;
  record?: Parameters<typeof claimStallTick>[0]["record"]; log?: string[] };

/** One worker (`worker-9`, row 4001) idle at every tick, a claim with a branch, no pull request, no wait: the case the row names. */
const fixture = (over: Fixture = {}): Required<Pick<Fixture, "rows" | "comments" | "prs" | "workers" | "stateDir">> & Fixture => ({
  rows: [rowOf(4001, "worker-9")], comments: [claimed(4001, "worker-9")], prs: [], workers: { "worker-9": "idle" }, stateDir: "/state", ...over });

/** {@link rawTickAt} without the release orders: the nudges, which is what the cases about WHEN a holder is nudged count. */
const tickAt = (minutes: number, f: ReturnType<typeof fixture>, memory: StallMemory): Order[] => rawTickAt(minutes, f, memory).filter((o) => o.release === undefined);
/** A tick at `minutes` after T0 over the fixture, with the nudge memory in `memory`, which survives between calls as the state file does: EVERY order, a release's too. */
function rawTickAt(minutes: number, scene: ReturnType<typeof fixture>, memory: StallMemory): Order[] {
  return claimStallTick({ rows: scene.rows, claimedComments: scene.comments, openPrs: scene.prs, mergedPrs: null, io: noGit, repo: "/repo",
    now: T0 + minutes * MIN, restartAt: null, agents: listing(scene.workers), stateDir: scene.stateDir, ledger: () => "", log: (line: string) => scene.log?.push(line),
    read: () => memory.read(), write: (_path: string, state: object) => memory.write(state),
    ...(scene.record === undefined ? {} : { record: scene.record }) } as never) as unknown as Order[];
}
/** The minutes, one per tick a minute apart from 0 to `until`, at which this fixture nudges. */
function nudgedAt(scene: ReturnType<typeof fixture>, until = 60): number[] {
  const memory = new StallMemory();
  const at: number[] = [];
  for (let m = 0; m <= until; m++) if (tickAt(m, scene, memory).length > 0) at.push(m);
  return at;
}

test("the figure is the row's: measured, at most 10 minutes, below the 30-minute idle clock, which stays beside the 120-minute no-progress clock", () => {
  assert.equal(STOPPED_MINUTES, 10);
  assert.ok(STOPPED_MINUTES <= 10 && STOPPED_MINUTES < IDLE_CLAIMANT_MINUTES);
  assert.equal(IDLE_CLAIMANT_MINUTES, 30, "N is the chairman's 30 (a11ign#4957 cause 3, agent-org#860)");
  assert.equal(STALL_INTERVAL_MS, 120 * MIN, "and so is the no-progress clock");
});

test("a claimed worker idle for two ticks with no PR and no wait field is nudged AT the figure and not before", () => {
  const memory = new StallMemory();
  const scene = fixture();
  assert.deepEqual(tickAt(0, scene, memory), [], "the first idle tick only starts the clock");
  assert.deepEqual(memory.read()[4001], { session: "worker-9", idleSince: T0 }, "and remembers it, which is the second tick's evidence");
  for (let m = 1; m < STOPPED_MINUTES; m++) assert.deepEqual(tickAt(m, scene, memory), [], `${m} minutes idle: not yet`);
  const [order] = tickAt(STOPPED_MINUTES, scene, memory);
  assert.equal(order.cause, "claim-stalled");
  assert.equal(order.session, "worker-9");
  assert.match(order.prompt, /CONTINUE NOW/);
  assert.match(order.prompt, /YOU STOPPED MID-TASK/);
});

test("twin of the above: nothing before two ticks -- an idle worker seen ONCE, long after its claim, is not nudged", () => {
  assert.deepEqual(tickAt(STOPPED_MINUTES + 30, fixture(), new StallMemory()), [], "no idle run behind this reading: it starts the clock");
  assert.equal(nudgedAt(fixture(), STOPPED_MINUTES + 5)[0], STOPPED_MINUTES, "the control: the same worker ticked every minute is nudged at M");
});

test("`done` is as stopped as `idle`; `blocked`, `unknown` and a partial listing are not read as stopped (twin: idle)", () => {
  assert.equal(nudgedAt(fixture({ workers: { "worker-9": "done" } }), STOPPED_MINUTES + 5)[0], STOPPED_MINUTES);
  assert.deepEqual(nudgedAt(fixture({ workers: { "worker-9": "blocked" } }), STOPPED_MINUTES + 5), []);
  assert.deepEqual(nudgedAt(fixture({ workers: { "worker-9": "unknown" } }), STOPPED_MINUTES + 5), []);
  const partial = fixture();
  const orders = claimStallTick({ rows: partial.rows, claimedComments: partial.comments, openPrs: [], mergedPrs: null, io: noGit, repo: "/repo", now: T0 + STOPPED_MINUTES * MIN,
    restartAt: null, agents: [{ label: "worker-9", status: "idle" }], stateDir: "/state", ledger: () => "", log: () => undefined,
    read: () => ({ 4001: { session: "worker-9", idleSince: T0 } }), write: () => undefined } as never) as unknown as Order[];
  assert.deepEqual(orders.filter((o) => o.release === undefined), [], "a listing that lacks the standing panes is not the whole org");
});

/** A state directory holding `worker-9`'s declaration, made `minutesBefore` T0 (the claim is 20 minutes old, so 5 is a declaration made after it). */
function declaredIn(declaration: Omit<Declaration, "session" | "at">, { minutesBefore = 5 } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "idle-claimant-stopped-declared-"));
  writeDeclaration(`${dir}/${WORKER_STATE_DIR}`, { session: "worker-9", at: T0 - minutesBefore * MIN, ...declaration });
  return dir;
}

test("NEGATIVE CONTROL (#460, withdrawn for an open PR by agent-org#805): an open PR of the holder's is never nudged, pending or declared; its no-PR twin is nudged at M", () => {
  const pr = prOf(4001, { pending: true });
  const waiting = declaredIn({ state: "waiting-ci", pr: { number: pr.number } });
  const declaredNothing = fixture({ prs: [pr] });
  try {
    assert.deepEqual(nudgedAt(fixture({ prs: [pr], stateDir: waiting }), 60), [], "declared, still pending: the wait the worker named");
    assert.deepEqual(nudgedAt(declaredNothing, 60), [], "agent-org#805: the same pending PR with nothing declared is not nudged either -- the row's invariant is the open pull request");
    assert.deepEqual(nudgedAt(fixture({ prs: [prOf(4001)], stateDir: waiting }), 60), [], "agent-org#805: the declaration outliving its condition does not change that an open pull request is never nudged");
  } finally {
    rmSync(waiting, { recursive: true, force: true });
  }
  assert.deepEqual(nudgedAt(fixture(), 60).slice(0, 1), [STOPPED_MINUTES], "and the no-PR twin of all of them is nudged at M");
});

/** A state directory holding the canary's file, with `flag` switched `on` and its hour starting at `onAt` (ten minutes before T0 by default), its verdict as given. */
function canaryIn(flag: string, { on = true, onAt = T0 - 10 * MIN, verdict = "watching" as string | null, raw = null as string | null } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "idle-claimant-stopped-canary-"));
  const state = { flags: { [flag]: { on, signals: [], onAt, verdict, decidedAt: null, readings: [], incident: null } }, samples: [], memo: {} };
  writeFileSync(`${dir}/${CANARY_STATE_FILE}`, raw ?? JSON.stringify(state));
  return dir;
}

test("CANARY HOUR (agent-org#1389): a claimed holder idle while the canary is still watching the flag its row names is WAITING and not nudged; its twins -- the hour decided, the hour over, the flag off, the row silent, an unreadable file -- are nudged at M", () => {
  const FLAG = FLAG_REGISTRY[0];
  const named = [rowOf(4001, "worker-9", { body: `Flips \`${FLAG}\` on for the canary.` })];
  const dirs: string[] = [];
  const canary = (over?: Parameters<typeof canaryIn>[1]) => { const dir = canaryIn(FLAG, over); dirs.push(dir); return dir; };
  try {
    const watched = fixture({ rows: named, stateDir: canary() });
    const memory = new StallMemory();
    const orders: Order[] = [];
    // the hour opens at `onAt` (T0 - 10 min) and closes an hour later, at T0 + 50 min: the holder is WATCHED on ticks 0 to 49
    for (let m = 0; m < 50; m++) orders.push(...rawTickAt(m, watched, memory));
    assert.deepEqual(orders, [], "the canary is inside its hour: the holder waits on it, so no nudge and no release, at any tick of the hour");
    assert.deepEqual(nudgedAt(fixture({ rows: named, stateDir: canary({ verdict: "passed" }) }), 60)[0], STOPPED_MINUTES, "the control: the hour is decided (`passed`), so the holder is nudged at M");
    assert.deepEqual(nudgedAt(fixture({ rows: named, stateDir: canary({ onAt: T0 - 61 * MIN }) }), 60)[0], STOPPED_MINUTES, "the hour is over: the window is one hour from `onAt`");
    assert.deepEqual(nudgedAt(fixture({ rows: named, stateDir: canary({ on: false }) }), 60)[0], STOPPED_MINUTES, "the flag is OFF, so the canary watches nothing");
    assert.deepEqual(nudgedAt(fixture({ rows: [rowOf(4001, "worker-9", { body: "Nothing about the canary." })], stateDir: canary() }), 60)[0], STOPPED_MINUTES, "the row names no flag");
    assert.deepEqual(nudgedAt(fixture({ rows: named, stateDir: canary({ raw: "not json" }) }), 60)[0], STOPPED_MINUTES, "a canary file that cannot be read never excuses a quiet holder");
  } finally {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  }
});

test("`canary-hour` is a field the idle reading names: a holder whose wait kind is the canary's reads waiting with that field", () => {
  assert.deepEqual(idleClaimantReading({ session: "worker-9", built: true, waitKinds: ["canary-hour"] }, { now: T0, agents: listing({ "worker-9": "idle" }) }),
    { kind: "waiting", fields: ["canary-hour"] });
});

test("REGIME OFF: a state directory that cannot be READ (not merely empty) leaves the 45-minute rules in force, because absence is not proof", () => {
  const unreadable = mkdtempSync(join(tmpdir(), "idle-claimant-stopped-unreadable-"));
  writeFileSync(`${unreadable}/${WORKER_STATE_DIR}`, "a file where the directory should be");
  try {
    assert.deepEqual(nudgedAt(fixture({ prs: [prOf(4001, { pending: true })], stateDir: unreadable }), 60), [], "could not ask: a pending check is a wait, as before");
    assert.deepEqual(nudgedAt(fixture({ prs: [prOf(4001)], stateDir: unreadable }), 60), [], "and an open PR is never nudged (agent-org#805), whichever rules apply");
  } finally {
    rmSync(unreadable, { recursive: true, force: true });
  }
});

test("a `working` worker is NOT nudged, however long; the twin is the same worker idle", () => {
  assert.deepEqual(nudgedAt(fixture({ workers: { "worker-9": "working" } }), 60), []);
  assert.equal(nudgedAt(fixture(), 60)[0], STOPPED_MINUTES);
});

test("a declared wait field clears it: every row field in idle-claimant's own table (twin: no field)", () => {
  const rowKinds = Object.entries(WAIT_FIELDS).filter(([, field]) => field.on === "row").map(([kind]) => kind);
  assert.ok(rowKinds.length >= 5, "the table has its row kinds, so this is not an empty loop");
  const waiting = [
    fixture({ rows: [rowOf(4001, "worker-9", { body: "Not-before: 2099-01-01" })] }),
    fixture({ rows: [rowOf(4001, "worker-9", { labels: ["needs:chairman"] })] }),
    fixture({ rows: [rowOf(4001, "worker-9", { labels: ["answer:product-manager"] })] }),
  ];
  for (const f of waiting) assert.deepEqual(nudgedAt(f, 60), [], JSON.stringify(f.rows[0].labels));
  assert.equal(nudgedAt(fixture(), 60)[0], STOPPED_MINUTES, "the control: the same row with none");
});

test("a `Claimed-nothing:` claim is not on the stopped clock (it is idle at its prompt by design); the twin names a branch", () => {
  const nothing = fixture({ comments: [claimed(4001, "worker-9", { nothing: "reading, no git object" })] });
  assert.deepEqual(nudgedAt(nothing, STOPPED_MINUTES + 5), []);
  assert.equal(nudgedAt(fixture(), STOPPED_MINUTES + 5)[0], STOPPED_MINUTES);
});

test("the no-progress clock stays: a `working` holder whose claim moved nothing for 120 minutes is nudged by it, in its own words; at 100 it is not (twin)", () => {
  const stale = (minutesBefore: number) => fixture({ comments: [claimed(4001, "worker-9", { minutesBefore })], workers: { "worker-9": "working" } });
  const orders = tickAt(0, stale(STALL_INTERVAL_MS / MIN + 10), new StallMemory());
  assert.equal(orders.length, 1, "nothing moved for longer than the interval: nudged by the clock, not by the stopped figure");
  assert.doesNotMatch(orders[0].prompt, /YOU STOPPED MID-TASK/);
  assert.deepEqual(tickAt(0, stale(100), new StallMemory()), [], "the control: the same holder inside the interval");
});

test("the order is told apart by its facts: isStoppedHolder is the one definition the reading and the text both ask", () => {
  assert.equal(isStoppedHolder({ built: true, prs: [] }), true);
  assert.equal(isStoppedHolder({ built: true }), true);
  assert.equal(isStoppedHolder({ built: true, prs: [{ number: 1 }] as never }), false);
  assert.equal(isStoppedHolder({ built: false, prs: [] }), false);
  assert.equal(isStoppedHolder({ prs: [] }), false, "a caller that does not say is N's, as it was");
  const text = stoppedNudgePrompt({ row: 4001, branch: "agent/x-4001", idleMinutes: 10, releaseMinutes: 45, canRelease: true });
  for (const field of Object.values(WAIT_FIELDS).filter((w) => w.on === "row")) assert.ok(text.includes(field.spelling), `spells ${field.spelling}`);
  assert.match(text, /RELEASED/);
  assert.doesNotMatch(stoppedNudgePrompt({ row: 4001, branch: null, idleMinutes: 10, releaseMinutes: 45, canRelease: false }), /RELEASED/);
});

// --- the failure ledger: ONE `claimed-worker-stalled` line per UNANSWERED nudge (#4826)
// The line is written by the RELEASE that follows a nudge nothing answered, never by the nudge: a nudge that brought the holder back is the guard working.
// The ledger's own twin of every case below is `claimed-worker-stalled-ledger.test.ts`, which runs the same writer over answered and unanswered nudges.

/** The minutes after a nudge at which an UNDELIVERED one (the `ledger: () => ""` of this fixture) releases its claim, which is the unanswered nudge's event. */
const UNTOLD_RELEASE_MINUTES = STALL_UNTOLD_RELEASE_MS / MIN;

function withDir<T>(body: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "idle-claimant-stopped-"));
  try { return body(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const ledgerOf = (dir: string) => parseFailureLedger(readFileSync(join(dir, FAILURE_LEDGER_FILE), "utf8"));
const noLedger = (dir: string) => assert.throws(() => readFileSync(join(dir, FAILURE_LEDGER_FILE), "utf8"), /ENOENT/);

test("a fresh nudge appends NOTHING; the release after it appends one `claimed-worker-stalled` line, ref `<session>/#<row>/<nudge time>`, and the ticks after it none", () => withDir((dir) => {
  const scene = fixture({ stateDir: dir });
  const memory = new StallMemory();
  for (let m = 0; m < STOPPED_MINUTES; m++) tickAt(m, scene, memory);
  assert.equal(tickAt(STOPPED_MINUTES, scene, memory).length, 1, "the nudge is sent");
  noLedger(dir);
  tickAt(STOPPED_MINUTES + 1, scene, memory);
  tickAt(STOPPED_MINUTES + UNTOLD_RELEASE_MINUTES - 1, scene, memory);
  noLedger(dir);
  assert.equal(rawTickAt(STOPPED_MINUTES + UNTOLD_RELEASE_MINUTES, scene, memory).filter((o) => o.release !== undefined).length, 1, "the claim is released: nothing moved after the nudge");
  assert.deepEqual(ledgerOf(dir), [{ classKey: CLAIMED_WORKER_STALLED, at: T0 + (STOPPED_MINUTES + UNTOLD_RELEASE_MINUTES) * MIN, ref: `worker-9/#4001/${T0 + STOPPED_MINUTES * MIN}` }],
    "the ref names the NUDGE's time, which is the wake ledger's key, and not the tick the release was read on");
  tickAt(STOPPED_MINUTES + UNTOLD_RELEASE_MINUTES + 1, scene, memory);
  assert.equal(ledgerOf(dir).length, 1, "the following ticks are not a second event");
}));

test("two unanswered nudges for different rows read back as ONE repeat of the class through `repeatsIn`; one alone is not (twin)", () => withDir((dir) => {
  const two = fixture({ stateDir: dir, rows: [rowOf(4001, "worker-9"), rowOf(4002, "worker-10")], comments: [claimed(4001, "worker-9"), claimed(4002, "worker-10")],
    workers: { "worker-9": "idle", "worker-10": "idle" } });
  const memory = new StallMemory();
  for (let m = 0; m <= STOPPED_MINUTES + UNTOLD_RELEASE_MINUTES; m++) tickAt(m, two, memory);
  const entries = ledgerOf(dir);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => e.ref).sort(), [`worker-10/#4002/${T0 + STOPPED_MINUTES * MIN}`, `worker-9/#4001/${T0 + STOPPED_MINUTES * MIN}`]);
  assert.deepEqual(repeatsIn(entries, { windowMs: 24 * 60 * MIN }).map((r) => [r.classKey, r.refs.length]), [[CLAIMED_WORKER_STALLED, 2]]);
  assert.deepEqual(repeatsIn(entries.slice(0, 1), { windowMs: 24 * 60 * MIN }), [], "the control: one unanswered nudge is an event and not a repeat");
}));

test("a holder with an open pull request is never nudged or released (agent-org#805, #2999), and its no-PR twin is nudged by the idle clock; a `working` worker is not nudged at all", () => withDir((dir) => {
  const memory = new StallMemory();
  const pr = fixture({ stateDir: dir, prs: [prOf(4001)] });
  const nudges = new Set<string>(); // one episode is one `causeKey`, offered again on every tick of its window
  for (let m = 0; m <= IDLE_CLAIMANT_MINUTES + UNTOLD_RELEASE_MINUTES; m++) tickAt(m, pr, memory).forEach((o) => nudges.add(o.causeKey));
  assert.equal(nudges.size, 0, "an open pull request of the holder's types no order at all, nudge or release");
  noLedger(dir);
  withDir((twinDir) => {
    const twinMemory = new StallMemory();
    const twin = fixture({ stateDir: twinDir });
    const twinNudges = new Set<string>();
    for (let m = 0; m <= IDLE_CLAIMANT_MINUTES + UNTOLD_RELEASE_MINUTES; m++) tickAt(m, twin, twinMemory).forEach((o) => twinNudges.add(o.causeKey));
    assert.equal(twinNudges.size, 1, "the control: the same holder with NO pull request IS nudged, so the empty result above is not a holder nobody nudged");
  });
  withDir((other) => {
    const working = fixture({ stateDir: other, workers: { "worker-9": "working" } });
    const mem = new StallMemory();
    for (let m = 0; m <= STOPPED_MINUTES + 5; m++) tickAt(m, working, mem);
    noLedger(other);
  });
}));

// --- a recorder never throws into the tick, and a refused append is reported

test("a refused append is REPORTED and does not throw out of the tick: the release is still ordered", () => withDir((dir) => {
  mkdirSync(join(dir, FAILURE_LEDGER_FILE)); // a directory where the file should be: the append (and the read of what is logged) is refused
  const reported: string[] = [];
  const scene = fixture({ stateDir: dir, log: [], record: (tick) => recordStalledNudges({ ...tick, report: (line) => reported.push(line) }) });
  const memory = new StallMemory();
  for (let m = 0; m <= STOPPED_MINUTES; m++) tickAt(m, scene, memory);
  const orders = rawTickAt(STOPPED_MINUTES + UNTOLD_RELEASE_MINUTES, scene, memory);
  assert.equal(orders.filter((o) => o.release !== undefined).length, 1, "the order the tick exists to send is not lost to the recorder");
  assert.ok(reported.some((line) => line.includes("NOT RECORDED") && line.includes(`worker-9/#4001/${T0 + STOPPED_MINUTES * MIN}`)), `the refusal is said: ${JSON.stringify(reported)}`);
}));

const UNANSWERED = { kind: "release", why: "stalled", nudgedAt: T0 - 30 * MIN };

test("a recorder that itself throws is caught by recordStalledNudges and said (the twin is the same call with a working recorder)", () => {
  const readings = [{ facts: { session: "worker-9", row: 4001 }, reading: UNANSWERED }] as never;
  const said: string[] = [];
  const result = recordStalledNudges({ readings, now: T0, logPath: "/nowhere/x", report: (line) => said.push(line), record: () => { throw new Error("disk is on fire\nsecond line"); } });
  assert.deepEqual({ appended: result.appended, refused: result.refused }, { appended: 0, refused: "disk is on fire" });
  assert.equal(said.length, 1);
  assert.match(said[0], /NOT RECORDED: disk is on fire/);
  const appended: string[] = [];
  const fine = recordStalledNudges({ readings, now: T0, logPath: "/nowhere/x", report: () => undefined,
    record: ({ events }) => { appended.push(...events.map((e) => e.ref)); return { appended: events.length, skipped: 0, refused: null }; } });
  assert.equal(fine.appended, 1);
  assert.deepEqual(appended, [`worker-9/#4001/${T0 - 30 * MIN}`]);
});

test("only an UNANSWERED nudge is an event: a stalled release that names its nudge; `nudge`, `nudged`, `moving`, `idle-watch`, another release and a nudge-less one make none", () => {
  const facts = { session: "worker-9", row: 4001 };
  const kinds = [{ kind: "nudge" }, { kind: "nudged", nudgedAt: T0 - 30 * MIN }, { kind: "release", why: "merged", nudgedAt: null }, { kind: "release", why: "stalled", nudgedAt: null },
    { kind: "moving" }, { kind: "idle-watch" }, { kind: "pr-owned" }, { kind: "waiting" }];
  assert.deepEqual(stalledNudgeEvents(kinds.map((reading) => ({ facts, reading })) as never, T0), [], "the control's twin is the line below: the same fixture, one more reading");
  const events = stalledNudgeEvents([...kinds, UNANSWERED].map((reading) => ({ facts, reading })) as never, T0);
  assert.deepEqual(events, [{ classKey: CLAIMED_WORKER_STALLED, ref: `worker-9/#4001/${T0 - 30 * MIN}`, at: T0 }]);
  assert.deepEqual(stalledNudgeEvents(undefined, T0), []);
});
