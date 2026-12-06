import { test } from "node:test";
import assert from "node:assert/strict";
import type { BoardSignal } from "../board-signals/store.ts";
import type { RunEvent } from "../queue/run-log.ts";
import { explainedBy, pullLastEvent, pullStall, runLastEvent, runStall, type PullEvents, type StallReads, type StallTimeouts } from "./detect.ts";
import { HOUR, hostTime, MINUTE, NOW, queueOf, queuedEvent, queueWith, roundEvent, run } from "./stall-cases.test.support.ts";

const TIMEOUTS = { run: 3, pull: 3 };
const NO_PULLS: PullEvents = new Map();
const LIMIT = { now: NOW, hours: 3 };

/**
 * What the reads of `queue` come to at {@link NOW}.
 * @param queue the runs and their logs
 * @param over the last events of the pull requests, and the limits, where they are not none and 3 hours
 */
const readsOf = (queue: ReturnType<typeof queueOf>, over: Partial<Pick<StallReads, "pulls" | "timeouts">> = {}): StallReads => ({ queue, pulls: NO_PULLS, now: NOW, timeouts: TIMEOUTS, ...over });

/**
 * The signal a reading of the run `key` of `queue` comes to at {@link NOW}, or "unknown" when it is.
 * @param queue the runs and their logs
 * @param key the run's ticket
 * @param over the last events of the pull requests, and the limits, where they are not none and 3 hours
 * @param over.pulls the last event of each pull request
 * @param over.timeouts the hours of each kind
 */
const signalOf = (queue: ReturnType<typeof queueOf>, key: string, over: { pulls?: PullEvents; timeouts?: StallTimeouts } = {}): BoardSignal | null | "unknown" => {
  const reading = runStall(queue.entries.find(({ ticket }) => ticket.key === key)!, readsOf(queue, over));
  return reading === "unknown" ? reading : reading.signal;
};

test("A11-552: a queued run whose last event is 4 h old is listed, with its last event, its age, and the tool to act with", () => {
  const queue = queueOf([run("A11-1", "queued", { queuedAt: NOW - 4 * HOUR })], { "A11-1": [queuedEvent(4 * HOUR)] });
  assert.deepEqual(signalOf(queue, "A11-1"), {
    kind: "stalled", key: "A11-1", target: "A11-1", since: NOW - 4 * HOUR,
    reason: "A11-1 has had no new event for 4 h 0 min (stall timeout 3 h): last queued at 08:00Z",
    act: "board_status(detail: true) names what holds it; retry(key: \"A11-1\") once it is free, or remove it",
  });
});

test("A11-552: a run whose last event is 2 h old is not listed, and one exactly at the timeout is not either", () => {
  const queue = queueOf([run("A11-2", "queued", { queuedAt: NOW - 2 * HOUR }), run("A11-3", "queued", { queuedAt: NOW - 3 * HOUR })], { "A11-2": [queuedEvent(2 * HOUR)] });
  assert.equal(signalOf(queue, "A11-2"), null);
  assert.equal(signalOf(queue, "A11-3"), null, "longer than the timeout, not as long");
  assert.notEqual(signalOf(queueOf([run("A11-3", "queued", { queuedAt: NOW - 3 * HOUR - MINUTE })]), "A11-3"), null);
});

test("A11-552: the stall is counted from the newest event, whatever the log says: a started run, a working note and a resume prompt each move it", () => {
  const stale = { queuedAt: NOW - 9 * HOUR };
  assert.notEqual(signalOf(queueOf([run("A11-4", "running", { ...stale, idleSince: NOW - 9 * HOUR })], { "A11-4": [roundEvent(8 * HOUR)] }), "A11-4"), null);
  for (const [what, fields] of [["startedAt", { startedAt: NOW - HOUR }], ["working.at", { working: { reason: "x", at: NOW - HOUR } }], ["resume.at", { resume: { at: NOW - HOUR, after: "idle" } }]] as const) {
    assert.equal(signalOf(queueOf([run("A11-4", "running", { ...stale, idleSince: NOW - 9 * HOUR, ...fields })], { "A11-4": [roundEvent(8 * HOUR)] }), "A11-4"), null, what);
  }
  assert.equal(signalOf(queueOf([run("A11-4", "running", { ...stale, idleSince: NOW - 9 * HOUR })], { "A11-4": [roundEvent(8 * HOUR), roundEvent(HOUR)] }), "A11-4"), null, "the log's last event is its newest");
});

test("A11-552: a running run with no idleSince is busy, and is not listed whatever its log; with idleSince 4 h ago it is listed from then", () => {
  const log = { "A11-5": [roundEvent(5 * HOUR)] };
  const busy = queueOf([run("A11-5", "running", { startedAt: NOW - 6 * HOUR })], log);
  assert.equal(signalOf(busy, "A11-5"), null);
  assert.equal(runLastEvent(busy.entries[0], readsOf(busy))?.what, "pane active");
  assert.deepEqual(signalOf(queueOf([run("A11-5", "running", { startedAt: NOW - 6 * HOUR, idleSince: NOW - 4 * HOUR })], log), "A11-5"), {
    kind: "stalled", key: "A11-5", target: "A11-5", since: NOW - 4 * HOUR, reason: "A11-5 has had no new event for 4 h 0 min (stall timeout 3 h): last pane active at 08:00Z",
    act: "pane(key: \"A11-5\") shows where it sits; respond(key: \"A11-5\") to nudge it, or stop it",
  });
});

test("A11-552: a run with a declared wait whose until is 1 h ahead is not listed however old its last event; once until has passed it is", () => {
  const waiting = (until: number) => queueOf([run("A11-6", "running", { idleSince: NOW - 6 * HOUR, working: { reason: "ci", at: NOW - 6 * HOUR, until } })], { "A11-6": [roundEvent(6 * HOUR)] });
  assert.equal(signalOf(waiting(NOW + HOUR), "A11-6"), null);
  assert.notEqual(signalOf(waiting(NOW - MINUTE), "A11-6"), null);
});

const BLOCKER = { key: "A11-B", state: "In Progress", status: "running" };

test("A11-552: a queued run waiting on a blocker on the board that moved 10 min ago is not listed", () => {
  const queue = queueOf([run("A11-W", "queued", { queuedAt: NOW - 5 * HOUR, blockers: [BLOCKER] }), run("A11-B", "running", { startedAt: NOW - 6 * HOUR })], { "A11-B": [roundEvent(10 * MINUTE)], "A11-W": [queuedEvent(5 * HOUR)] });
  assert.equal(signalOf(queue, "A11-W"), null);
});

test("A11-552: a queued run is listed when its blocker is stalled too, or is not on the board to be seen moving", () => {
  const stalledBlocker = queueOf([run("A11-W", "queued", { queuedAt: NOW - 5 * HOUR, blockers: [BLOCKER] }), run("A11-B", "running", { startedAt: NOW - 6 * HOUR, idleSince: NOW - 5 * HOUR })]);
  assert.notEqual(signalOf(stalledBlocker, "A11-W"), null);
  assert.notEqual(signalOf(stalledBlocker, "A11-B"), null);
  const absent = queueOf([run("A11-W", "queued", { queuedAt: NOW - 5 * HOUR, blockers: [BLOCKER] })]);
  assert.notEqual(signalOf(absent, "A11-W"), null);
});

test("A11-552: a queued run held by the overlap with a run that moved 10 min ago is not listed", () => {
  const files = { paths: ["src/a.ts"], repos: ["a11ign/agent-org"] };
  const queue = queueOf([run("A11-W", "queued", { queuedAt: NOW - 5 * HOUR, ...files }), run("A11-H", "running", { startedAt: NOW - 6 * HOUR, ...files })], { "A11-H": [roundEvent(10 * MINUTE)] });
  assert.equal(signalOf(queue, "A11-W"), null);
});

test("A11-556: a queued run held by the reservation of an older queued run is owned when that run moved 10 min ago or waits behind a run that moves, and listed when neither does", () => {
  const files = { paths: ["src/a.ts"], repos: ["a11ign/agent-org"], plannedRepo: "a11ign/agent-org" };
  const waiting = run("A11-W", "queued", { queuedAt: NOW - 5 * HOUR, ...files });
  const reserving = run("A11-H", "queued", { queuedAt: NOW - 6 * HOUR, reservedSince: NOW - 4 * HOUR, ...files });
  assert.equal(signalOf(queueOf([waiting, reserving], { "A11-H": [roundEvent(10 * MINUTE)] }), "A11-W"), null, "the reserving run moved");
  const live = run("A11-L", "running", { startedAt: NOW - 6 * HOUR, ...files });
  const behindLive = queueOf([waiting, reserving, live], { "A11-H": [queuedEvent(6 * HOUR)], "A11-L": [roundEvent(10 * MINUTE)] });
  assert.equal(signalOf(behindLive, "A11-W"), null, "the reserving run waits behind a run that moves");
  assert.notEqual(signalOf(queueOf([waiting, reserving], { "A11-H": [queuedEvent(6 * HOUR)] }), "A11-W"), null, "nothing moves");
});

test("A11-552: a run's open pull request that updated 1 h ago keeps the run from being listed; one that cannot be read leaves the run unknown", () => {
  const url = "https://github.com/a11ign/agent-org/pull/12";
  const queue = queueOf([run("A11-7", "queued", { queuedAt: NOW - 6 * HOUR, outcome: { kind: "ready-pr", prs: [{ repo: "a11ign/agent-org", url }] } })]);
  assert.equal(signalOf(queue, "A11-7", { pulls: new Map([[url, { at: NOW - HOUR, what: "pull request updated" }]]) }), null);
  assert.equal(signalOf(queue, "A11-7", { pulls: new Map([[url, null]]) }), "unknown");
  assert.notEqual(signalOf(queue, "A11-7", { pulls: new Map([[url, { at: NOW - 5 * HOUR, what: "pull request updated" }]]) }), null);
});

test("A11-552: a queued run the board holds on purpose, paused or with every slot taken, is not listed; with a free slot and no pause it is", () => {
  const waiting = run("A11-Q", "queued", { queuedAt: NOW - 5 * HOUR });
  const busy = [run("A11-R1", "running"), run("A11-R2", "running")];
  const free = queueOf([waiting, ...busy]);
  assert.notEqual(signalOf(free, "A11-Q"), null, "one slot of 3 is free");
  assert.equal(signalOf(queueWith(free, { max: 2 }), "A11-Q"), null, "both slots are taken");
  assert.equal(signalOf(queueWith(queueOf([waiting]), { paused: true }), "A11-Q"), null, "the board is paused");
  assert.notEqual(signalOf(queueWith(queueOf([waiting, run("A11-F", "finished")]), { max: 1 }), "A11-Q"), null, "a finished run holds no slot");
});

test("A11-552: a run that is finished is no target, and the timeout of each kind is its own", () => {
  assert.equal(signalOf(queueOf([run("A11-8", "finished", { queuedAt: NOW - 9 * HOUR })]), "A11-8"), null);
  const queue = queueOf([run("A11-9", "queued", { queuedAt: NOW - 4 * HOUR })]);
  assert.equal(signalOf(queue, "A11-9", { timeouts: { run: 5, pull: 1 } }), null, "the pull timeout does not move a run");
  assert.notEqual(signalOf(queue, "A11-9", { timeouts: { run: 1.5, pull: 9 } }), null);
  assert.match((signalOf(queue, "A11-9", { timeouts: { run: 1.5, pull: 9 } }) as unknown as BoardSignal).reason, /\(stall timeout 1\.5 h\)/);
});

test("A11-552: the last event of a run is named by its log event's kind and its cause or pull request", () => {
  const url = "https://github.com/a11ign/agent-org/pull/12";
  const words = (event: RunEvent) => {
    const queue = queueOf([run("A11-10", "queued")], { "A11-10": [event] });
    return runLastEvent(queue.entries[0], readsOf(queue))?.what;
  };
  assert.equal(words(roundEvent(HOUR)), "round (feedback)");
  assert.equal(words({ kind: "pr-opened", url, at: NOW - HOUR }), "pr-opened a11ign/agent-org #12");
  assert.equal(words({ kind: "requeued", why: "retry", at: NOW - HOUR }), "requeued (retry)");
  assert.equal(words({ kind: "finished", outcome: "ready-pr", at: NOW - HOUR }), "finished (ready-pr)");
  assert.equal(words({ kind: "dismissed", at: NOW - HOUR }), "dismissed");
});

const URL5 = "https://github.com/a11ign/a11ign/pull/5755";

test("A11-552: a pull request's last event is the newest of its updatedAt and each check's start and end", () => {
  assert.deepEqual(pullLastEvent({ updatedAt: hostTime(5 * HOUR) }), { at: NOW - 5 * HOUR, what: "pull request updated" });
  const checkEvents = [{ name: "gate", event: "started", at: NOW - 2 * HOUR }, { name: "gate", event: "completed", at: NOW - HOUR }, { name: "suite", event: "started", at: NOW - 4 * HOUR }];
  assert.deepEqual(pullLastEvent({ updatedAt: hostTime(5 * HOUR), checkEvents }), { at: NOW - HOUR, what: "check gate completed" });
  assert.equal(pullLastEvent({ checkEvents }), null, "no updatedAt says nothing of it");
  assert.equal(pullLastEvent({ updatedAt: "yesterday" }), null);
});

test("A11-552: a pull request no ticket holds, 5 h without an event, is listed with no board action; one held by a ticket names it and respond", () => {
  const last = { at: NOW - 5 * HOUR, what: "pull request updated" };
  const free = pullStall({ url: URL5, key: null, last }, LIMIT);
  assert.deepEqual(free, { kind: "stalled", key: null, target: URL5, since: NOW - 5 * HOUR,
    reason: "a11ign/a11ign #5755 has had no new event for 5 h 0 min (stall timeout 3 h): last pull request updated at 07:00Z",
    act: `no board action: comment on it, close it with close_pr(url: "${URL5}"), or file a ticket for it with file_ticket` });
  assert.equal(pullStall({ url: URL5, key: "A11-9", last }, LIMIT)?.act, "respond(key: \"A11-9\") to start a round on it");
  assert.equal(pullStall({ url: URL5, key: null, last: { at: NOW - 2 * HOUR, what: "x" } }, LIMIT), null);
});

test("A11-552: another item explains a stall of its target: a pull request by its target or its label, a run by its key, and a stall never explains a stall", () => {
  const other = (over: Record<string, unknown>) => ({ kind: "ticketless-pull", key: null, reason: "x", ...over });
  assert.equal(explainedBy(URL5, [other({ target: URL5 })]), true);
  assert.equal(explainedBy(URL5, [other({ kind: "approval-not-covering-head", reason: "a11ign/a11ign #5755 approved at abc" })]), true);
  assert.equal(explainedBy(URL5, [other({ reason: "a11ign/a11ign #57551 is red" })]), false, "#57551 is another pull request");
  assert.equal(explainedBy(URL5, [other({ reason: "other/repo #5755 is red" })]), false);
  assert.equal(explainedBy("A11-1", [other({ kind: "needs-you", key: "A11-1" })]), true);
  assert.equal(explainedBy("A11-1", [other({ kind: "needs-you", key: "A11-2" })]), false);
  assert.equal(explainedBy("A11-1", [other({ kind: "stalled", key: "A11-1" })]), false);
  assert.equal(explainedBy(URL5, []), false);
});
