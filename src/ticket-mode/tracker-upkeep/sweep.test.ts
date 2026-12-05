// no-token: none -- the tracker is the fake in memory, and the state is a temporary directory; nothing is spawned and no network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { createFakeTracker, fakeTicket } from "../../plugins/fakes/tracker.ts";
import type { CheckRecord } from "../after-merge/checks.ts";
import { afterMergeChecksPath, saveChecks } from "../after-merge/store.ts";
import { boardSignalsPath, loadSignals } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import { emptyQueue } from "../queue.ts";
import { enqueue, type Queue } from "../queue/queue-entries-and-outcomes.ts";
import type { TicketSource } from "../source.ts";
import { ARCHIVE_EVERY_MS, COUNT_EVERY_MS, noteFiled, noteRefused, syncTrackerUpkeep } from "./sweep.ts";
import { loadUpkeep } from "./state.ts";
import { reliabilityWatchesPath, saveWatches } from "../reliability/store.ts";
import { newWatch } from "../reliability/watch.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-05T12:00:00.000Z");
const check = (key: string, state: CheckRecord["state"]): CheckRecord => ({ id: `${key}#1`, key, url: null, line: "a line", owner: null, runner: "agent", listedAt: 1, state });

/** A board over `source` with its state in a fresh directory, on a clock a test moves, and `queue` on it; every line the upkeep says is kept. */
function boardOver(source: TicketSource, queue: Queue = emptyQueue(3)) {
  const dir = tmpDir("tracker-upkeep-");
  const clock = { ms: NOW };
  const said: string[] = [];
  const ctx = { source, settings: { stateDir: dir }, now: () => clock.ms, store: { get: () => queue, set: () => undefined } } as unknown as PoolContext;
  return { dir, clock, said, sweep: () => syncTrackerUpkeep(ctx, (line) => { said.push(line); }) };
}

test("A11-535: a ticket completed 8 days ago, with no open sub-issue or pull request and its After-merge checks passed, is archived, and the log says so", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-1")]);
  tracker.closeAt("A11-1", "completed", NOW - 8 * DAY);
  tracker.linkPull("A11-1", "https://github.com/a11ign/agent-org/pull/1", "merged");
  const board = boardOver(tracker);
  saveChecks(afterMergeChecksPath(board.dir), { checks: { "A11-1#1": check("A11-1", "passed") } });
  await board.sweep();
  assert.equal(tracker.isArchived("A11-1"), true);
  assert.deepEqual(board.said, ["archived A11-1: closed 2026-11-27, its After-merge checks passed"]);
  assert.equal((await tracker.read("A11-1"))?.key, "A11-1", "an archived ticket is still read by key");
});

test("A11-535: an open ticket, and closed ones with an open sub-issue, an open pull request, an open After-merge check or a run on the board, or closed 3 days ago, are not archived", async () => {
  const tracker = createFakeTracker(["A11-1", "A11-2", "A11-3", "A11-4", "A11-5", "A11-6", "A11-7"].map((key) => fakeTicket(key)));
  tracker.seed(fakeTicket("A11-8", { parent: "A11-2" }));
  for (const key of ["A11-2", "A11-3", "A11-4", "A11-6"]) tracker.closeAt(key, "completed", NOW - 8 * DAY);
  tracker.closeAt("A11-5", "canceled", NOW - 3 * DAY);
  tracker.closeAt("A11-7", "completed", NOW - 9 * DAY);
  tracker.linkPull("A11-3", "https://github.com/a11ign/agent-org/pull/3", "open");
  const queued = enqueue(emptyQueue(3), [fakeTicket("A11-6")], { model: "opus", effort: "high" }, NOW);
  const board = boardOver(tracker, queued);
  saveChecks(afterMergeChecksPath(board.dir), { checks: { "A11-4#1": check("A11-4", "open") } });
  await board.sweep();
  assert.deepEqual(["A11-1", "A11-2", "A11-3", "A11-4", "A11-5", "A11-6"].filter((key) => tracker.isArchived(key)), [], "none of them is archived");
  assert.equal(tracker.isArchived("A11-7"), true, "while a ticket with nothing left open is, in the same pass");
});

test("A11-535: 230 active tickets of a limit of 250 is one tracker-full signal in board-signals.json naming 230 and 250", async () => {
  const tracker = createFakeTracker(Array.from({ length: 230 }, (_, i) => fakeTicket(`A11-${i + 1}`)));
  tracker.setLimit(250);
  const board = boardOver(tracker);
  await board.sweep();
  const signals = loadSignals(board.dir);
  assert.equal(signals.length, 1);
  assert.deepEqual([signals[0].kind, signals[0].since], ["tracker-full", NOW]);
  assert.match(signals[0].reason, /\b230 of its 250\b/);
  assert.deepEqual([loadUpkeep(board.dir).active, loadUpkeep(board.dir).limit], [230, 250]);
});

test("A11-535: a signal from a refused create is gone once a later count reads 200 of 250, and a refusal at the limit stays", async () => {
  const tracker = createFakeTracker(Array.from({ length: 250 }, (_, i) => fakeTicket(`A11-${i + 1}`)));
  tracker.setLimit(250);
  const board = boardOver(tracker);
  noteRefused(board.dir, "Linear answered 400: usage limit exceeded", NOW);
  assert.match(loadSignals(board.dir)[0].reason, /^the tracker refused a new ticket: Linear answered 400: usage limit exceeded/, "the refusal is written at once");
  await board.sweep();
  assert.match(loadSignals(board.dir)[0]?.reason ?? "", /^the tracker refused a new ticket/, "250 of 250 has no room, so the refusal stands");
  for (let i = 201; i <= 250; i += 1) await tracker.archive!(`A11-${i}`);
  board.clock.ms += COUNT_EVERY_MS;
  await board.sweep();
  assert.deepEqual(loadSignals(board.dir), [], "200 of 250 is below the limit and below 90% of it");
  assert.equal(loadUpkeep(board.dir).refused, undefined);
});

test("A11-535: a ticket filed after a refusal ends the signal at once; with no refusal it writes nothing", () => {
  const board = boardOver(createFakeTracker());
  noteFiled(board.dir);
  assert.equal(existsSync(boardSignalsPath(board.dir)), false, "nothing to clear, nothing written");
  noteRefused(board.dir, "usage limit exceeded", NOW);
  noteFiled(board.dir);
  assert.deepEqual(loadSignals(board.dir), []);
});

test("A11-535: the count is made every 15 minutes and the archive pass every 6 hours, not at every refresh", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-1")]);
  const counts: number[] = [];
  const closedReads: number[] = [];
  const source: TicketSource = { ...tracker,
    activeTicketCount: () => { counts.push(1); return tracker.activeTicketCount!(); },
    closedTickets: (before) => { closedReads.push(before); return tracker.closedTickets!(before); } };
  const board = boardOver(source);
  await board.sweep();
  board.clock.ms += COUNT_EVERY_MS - 1;
  await board.sweep();
  assert.deepEqual([counts.length, closedReads.length], [1, 1]);
  board.clock.ms += 1;
  await board.sweep();
  assert.deepEqual([counts.length, closedReads.length], [2, 1]);
  board.clock.ms = NOW + ARCHIVE_EVERY_MS;
  await board.sweep();
  assert.equal(closedReads.length, 2);
  assert.equal(closedReads[1], NOW + ARCHIVE_EVERY_MS - 7 * DAY, "closed tickets are asked for up to 7 days ago");
});

test("A11-535: a refused archive is said and stops the pass; the next pass tries it again", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-1"), fakeTicket("A11-2")]);
  tracker.closeAt("A11-1", "completed", NOW - 9 * DAY);
  tracker.closeAt("A11-2", "completed", NOW - 8 * DAY);
  const refusing = { on: true };
  const source: TicketSource = { ...tracker, archive: async (key) => {
    if (refusing.on) throw new Error(`Linear did not archive ${key}`);
    await tracker.archive!(key);
  } };
  const board = boardOver(source);
  await board.sweep();
  assert.deepEqual(board.said, ["tracker upkeep: the tracker did not archive A11-1, so this pass stops: Linear did not archive A11-1"]);
  assert.deepEqual([tracker.isArchived("A11-1"), tracker.isArchived("A11-2")], [false, false], "A11-2 was not tried after the refusal");
  refusing.on = false;
  board.clock.ms += ARCHIVE_EVERY_MS;
  await board.sweep();
  assert.deepEqual([tracker.isArchived("A11-1"), tracker.isArchived("A11-2")], [true, true]);
});

test("A11-535: a count the tracker cannot answer is said, and the signals are still written from the record", async () => {
  const tracker = createFakeTracker();
  const board = boardOver({ ...tracker, activeTicketCount: () => Promise.reject(new Error("fetch failed")) });
  noteRefused(board.dir, "usage limit exceeded", NOW);
  await board.sweep();
  assert.ok(board.said.includes("tracker upkeep: could not count the tracker's tickets: fetch failed"));
  assert.equal(loadSignals(board.dir).length, 1, "the refusal still stands");
});

test("A11-535: a tracker with none of the upkeep is left alone: no call, no record and no signal", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-1")]);
  const board = boardOver({ assigned: tracker.assigned, read: tracker.read, download: tracker.download });
  await board.sweep();
  assert.equal(existsSync(boardSignalsPath(board.dir)), false);
  assert.deepEqual(board.said, []);
});

test("A11-535: a tracker that cannot say whether pull requests are open archives nothing, and says so", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-1")]);
  tracker.closeAt("A11-1", "completed", NOW - 8 * DAY);
  const board = boardOver({ ...tracker, pullStates: undefined });
  await board.sweep();
  assert.equal(tracker.isArchived("A11-1"), false);
  assert.deepEqual(board.said, ["tracker upkeep: 1 closed tickets were not archived: the tracker cannot say whether their pull requests are open"]);
});

test("A11-535: a refusal recorded while a count is being read is kept, though that count reads below the limit", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-1")]);
  tracker.setLimit(250);
  const holder: { dir: string; clock: { ms: number } } = { dir: "", clock: { ms: NOW } };
  const board = boardOver({ ...tracker, activeTicketCount: async () => {
    holder.clock.ms += 1;
    noteRefused(holder.dir, "usage limit exceeded", holder.clock.ms);
    return tracker.activeTicketCount!();
  } });
  Object.assign(holder, { dir: board.dir, clock: board.clock });
  await board.sweep();
  assert.equal(loadUpkeep(board.dir).refused?.message, "usage limit exceeded");
  assert.equal(loadSignals(board.dir).length, 1);
});

test("A11-535: a board-reliability ticket whose watch has not held is not archived, since the watch may still reopen it; once it held, it is", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-1")]);
  tracker.closeAt("A11-1", "completed", NOW - 10 * DAY);
  const board = boardOver(tracker);
  const watch = { ...newWatch({ key: "A11-1", title: "Holds", url: null, origin: "ticket" }, null), state: "watching" as const };
  saveWatches(reliabilityWatchesPath(board.dir), { watches: { "A11-1": watch } });
  await board.sweep();
  assert.equal(tracker.isArchived("A11-1"), false);
  saveWatches(reliabilityWatchesPath(board.dir), { watches: { "A11-1": { ...watch, state: "held" } } });
  board.clock.ms += ARCHIVE_EVERY_MS;
  await board.sweep();
  assert.equal(tracker.isArchived("A11-1"), true);
});

test("A11-535: a refresh that starts while the board's upkeep is still running leaves it to finish, and asks the tracker nothing", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-1")]);
  const counts: number[] = [];
  const answer: { done: () => void } = { done: () => undefined };
  const held = new Promise<void>((done) => { answer.done = done; });
  const board = boardOver({ ...tracker, activeTicketCount: async () => {
    counts.push(1);
    await held;
    return tracker.activeTicketCount!();
  } });
  const first = board.sweep();
  await board.sweep();
  answer.done();
  await first;
  assert.equal(counts.length, 1);
});
