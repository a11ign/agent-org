import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeTracker, fakeTicket } from "../../plugins/fakes/tracker.ts";
import type { BoardSignal } from "../board-signals/store.ts";
import { emptyQueue } from "../queue.ts";
import { enqueue, remove, type Queue, type RunChoice } from "../queue/queue-entries-and-outcomes.ts";
import { recordReservations } from "../queue/queue-reserve.ts";
import { logOf, markQueuedBy } from "../queue/run-log.ts";
import { finish, markRunning, markStarting, recordPaths, recordPathsFailure, resumeQueue } from "../queue/queue-transitions.ts";
import type { Ticket } from "../source.ts";
import type { IdleFillLedger } from "./ledger.ts";
import { idleFillSweep, IDLE_FILL_ORIGIN, type IdleFillDeps } from "./sweep.ts";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 11, 6, 10, 0);
const SAVED: RunChoice = { model: "sonnet", effort: "high" };
const LABEL = "Ticket mode";
const TEXT = (region: string): string => `## Region\n\n\`agent-org:${region}\`\n\n## Acceptance\n\nA test.\n\n## Done-when\n\nIt holds.\n`;

/**
 * A ticket the fill may queue: the label, Todo, both sections, and the Region `region` names.
 * @param key the ticket's key
 * @param over the fields that differ from a ready ticket's
 * @param region the file the ticket's Region names
 */
const ready = (key: string, over: Partial<Ticket> = {}, region = `src/${key.toLowerCase()}.ts`): Ticket =>
  fakeTicket(key, { description: TEXT(region), labels: [{ name: LABEL, group: null }], status: "Todo", statusType: "unstarted", priority: 3, createdAt: "2026-12-01T00:00:00.000Z", ...over });

const running = (queue: Queue, key: string, paths: string[]): Queue => markRunning(markStarting(recordPaths(queue, new Map([[key, paths]])), key, T0), key, "w1", "w1:p1");

/** What a test sets of its board: the queue, the tracker's tickets, the setting, the ticket label and the host's load. */
type WorldOptions = { queue?: Queue; tickets?: readonly Ticket[]; enabled?: boolean; perDay?: number; label?: string | null; load?: number };

/**
 * A board whose queue starts as `options.queue`, with a fake tracker holding `options.tickets`, a clock the test moves, and an in-memory ledger and signals file.
 * @param options the queue, the tickets, the settings, the ticket label and the host's load
 */
function world(options: WorldOptions = {}) {
  const tracker = createFakeTracker(options.tickets ?? []);
  const state = { queue: options.queue ?? resumeQueue(emptyQueue(5)), at: T0, ledger: { day: "", keys: [] } as IdleFillLedger, signals: [] as readonly BoardSignal[], written: 0, enabled: options.enabled ?? true, held: false, failWrite: false };
  const logs: string[] = [];
  const queued: string[][] = [];
  const deps: IdleFillDeps = {
    source: tracker, store: { get: () => state.queue },
    queueTickets: (tickets, choice, { plan, origin }) => {
      queued.push(tickets.map(({ key }) => key));
      assert.equal(plan, true, "the page's Queue plans first, and so does the fill");
      state.queue = markQueuedBy(enqueue(state.queue, tickets, choice, state.at), tickets.map(({ key }) => key), origin);
    },
    runChoice: () => SAVED, settings: () => ({ enabled: state.enabled, perDay: options.perDay ?? 10 }), ticketLabel: () => (options.label === undefined ? LABEL : options.label), clones: () => ["agent-org"],
    takenStates: ["In Progress"], claimant: () => "me", host: () => ({ load: options.load ?? 0, cores: 8 }), held: () => state.held, now: () => state.at,
    ledger: { read: () => state.ledger, write: (ledger) => { if (state.failWrite) throw new Error("the disk is full"); state.ledger = ledger; } }, signals: (signals) => { state.signals = signals; state.written += 1; }, log: (line) => logs.push(line),
  };
  const sweep = idleFillSweep(deps);
  const at = async (minutes: number): Promise<void> => { state.at = T0 + minutes * MINUTE; await sweep(); };
  return { tracker, state, logs, queued, at, sweep, deps };
}

/** `queue` with its queued runs' blockers read just now, as the pool leaves them, so a run can start. */
const startable = (queue: Queue): Queue => ({ ...queue, entries: queue.entries.map((entry) => ({ ...entry, blockers: [], blockersReadAt: T0 })) });

const keysOf = (queue: Queue): string[] => queue.entries.map((entry) => entry.ticket.key);

test("A11-559: with 3 free slots idle for 16 minutes and 2 ready tickets whose Regions are disjoint, both are queued on the saved choice, each queued event says the board queued it, and the log says why", async () => {
  const busy = running(running(resumeQueue(enqueue(enqueue(emptyQueue(5), [ready("A11-90")], SAVED, 1), [ready("A11-91")], SAVED, 2)), "A11-90", ["agent-org:src/busy-a.ts"]), "A11-91", ["agent-org:src/busy-b.ts"]);
  const scene = world({ queue: busy, tickets: [ready("A11-1"), ready("A11-2")] });
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(keysOf(scene.state.queue).slice(2), ["A11-1", "A11-2"]);
  const [first, second] = scene.state.queue.entries.slice(2);
  assert.deepEqual([first.model, first.effort, second.model, second.effort], ["sonnet", "high", "sonnet", "high"]);
  assert.deepEqual(logOf(scene.state.queue, "A11-1").find((event) => event.kind === "queued"), { at: T0 + 16 * MINUTE, kind: "queued", model: "sonnet", effort: "high", planFirst: false, ...IDLE_FILL_ORIGIN });
  assert.deepEqual(scene.logs, ["A11-1: queued by=board reason=idle-fill on sonnet at high (priority 3, 1 of 10 today)", "A11-2: queued by=board reason=idle-fill on sonnet at high (priority 3, 2 of 10 today)"]);
  assert.equal(scene.state.ledger.keys.length, 2, "and both count toward today's cap");
});

test("A11-559: free slots idle for only 10 minutes queue nothing, and the 15 minutes are counted from when they were first seen idle", async () => {
  const scene = world({ tickets: [ready("A11-1")] });
  await scene.at(0);
  await scene.at(10);
  assert.deepEqual(scene.queued, []);
  await scene.at(15);
  assert.deepEqual(scene.queued, [], "exactly 15 minutes is not more than 15");
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-1"]]);
});

test("A11-559: slots that are full, a queue that is paused, or a host loaded past its cores are not idle, and the idle time starts again when they free", async () => {
  const scene = world({ tickets: [ready("A11-1")], queue: running(running(running(running(running(resumeQueue(["A11-91", "A11-92", "A11-93", "A11-94", "A11-95"].reduce((queue, key, at) => enqueue(queue, [ready(key)], SAVED, at), emptyQueue(5))), "A11-91", ["agent-org:src/a1.ts"]), "A11-92", ["agent-org:src/a2.ts"]), "A11-93", ["agent-org:src/a3.ts"]), "A11-94", ["agent-org:src/a4.ts"]), "A11-95", ["agent-org:src/a5.ts"]) });
  await scene.at(0);
  await scene.at(30);
  assert.deepEqual(scene.queued, [], "every slot is held");
  scene.state.queue = finish(scene.state.queue, "A11-95", { kind: "checked", reason: "nothing to change" }, T0 + 31 * MINUTE);
  await scene.at(31);
  await scene.at(40);
  assert.deepEqual(scene.queued, [], "the slot has been free for 9 minutes");
  await scene.at(47);
  assert.deepEqual(scene.queued, [["A11-1"]]);
  const paused = world({ tickets: [ready("A11-1")], queue: { ...resumeQueue(emptyQueue(5)), paused: true } });
  await paused.at(0);
  await paused.at(60);
  assert.deepEqual(paused.queued, [], "a paused queue starts nothing, so queuing fills no slot");
  const loaded = world({ tickets: [ready("A11-1")], load: 9 });
  await loaded.at(0);
  await loaded.at(60);
  assert.deepEqual(loaded.queued, [], "a host loaded past its cores starts nothing");
});

test("A11-559: a queued run that can start keeps the slots from being idle", async () => {
  const scene = world({ tickets: [ready("A11-1")], queue: startable(recordPaths(resumeQueue(enqueue(emptyQueue(5), [ready("A11-50")], SAVED, 1)), new Map([["A11-50", ["agent-org:src/elsewhere.ts"]]]))) });
  await scene.at(0);
  await scene.at(60);
  assert.deepEqual(scene.queued, []);
});

test("A11-559: a ticket labelled Do not queue, in any case, is not queued", async () => {
  const scene = world({ tickets: [ready("A11-1", { labels: [{ name: LABEL, group: null }, { name: "Do not queue", group: null }] }), ready("A11-2")] });
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-2"]]);
});

test("A11-559: a ticket with an open blocker is not queued, and one whose blocker is done is", async () => {
  const scene = world({ tickets: [ready("A11-1"), ready("A11-2"), fakeTicket("A11-80", { status: "In Progress", statusType: "started" }), fakeTicket("A11-81", { status: "Done", statusType: "completed" })] });
  await scene.tracker.link!("A11-80", "A11-1", "blocks");
  await scene.tracker.link!("A11-81", "A11-2", "blocks");
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-2"]]);
});

test("A11-559: the 11th ticket of the UTC day is held and listed in one idle-fill-cap signal, which the next day clears", async () => {
  const scene = world({ tickets: [ready("A11-11")] });
  scene.state.ledger = { day: "2026-12-06", keys: Array.from({ length: 10 }, (_, at) => `A11-${at + 100}`) };
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [], "the 11th is not queued");
  assert.equal(scene.state.signals.length, 1);
  const [signal] = scene.state.signals;
  assert.deepEqual([signal.kind, signal.key, signal.since], ["idle-fill-cap", null, T0 + 16 * MINUTE]);
  assert.equal(signal.reason, "Idle fill reached its cap of 10 runs today (UTC); 1 ready ticket waits: A11-11");
  assert.equal(signal.act, "queue(keys: [A11-11]) to queue them yourself, or raise tickets.idleFill.perDay");
  await scene.at(20);
  assert.equal(scene.state.written, 1, "the same signal is not written again");
  await scene.at(24 * 60);
  assert.deepEqual(scene.state.signals, [], "the next UTC day starts at 0 and the signal is gone");
  assert.deepEqual(scene.queued, [["A11-11"]], "and the held ticket is queued once the slots have been idle again");
});

test("A11-559: the cap holds the tickets past it within one fill: with room for two of three ready tickets, two are queued and the third is listed", async () => {
  const scene = world({ tickets: [ready("A11-1", { priority: 1 }), ready("A11-2", { priority: 2 }), ready("A11-3", { priority: 4 })], perDay: 2 });
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-1", "A11-2"]]);
  assert.equal(scene.state.signals[0]?.reason, "Idle fill reached its cap of 2 runs today (UTC); 1 ready ticket waits: A11-3");
});

test("A11-559: with the setting off the board queues nothing, however long the slots have been idle", async () => {
  const scene = world({ tickets: [ready("A11-1")], enabled: false });
  await scene.at(0);
  await scene.at(120);
  assert.deepEqual(scene.queued, []);
  assert.deepEqual(scene.tracker.calls, [], "and does not read the tracker either");
});

test("A11-559: of two ready tickets of priority 3 and one of priority 1, a single free slot goes to the priority 1 ticket, and the oldest of equal priority comes first", async () => {
  const scene = world({ tickets: [ready("A11-1", { createdAt: "2026-12-02T00:00:00.000Z" }), ready("A11-2", { createdAt: "2026-12-01T00:00:00.000Z" }), ready("A11-3", { priority: 1, createdAt: "2026-12-05T00:00:00.000Z" })], queue: undefined });
  scene.state.queue = { ...scene.state.queue, max: 1 };
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-3"]]);
  const older = world({ tickets: [ready("A11-1", { createdAt: "2026-12-02T00:00:00.000Z" }), ready("A11-2", { createdAt: "2026-12-01T00:00:00.000Z" })] });
  older.state.queue = { ...older.state.queue, max: 1 };
  await older.at(0);
  await older.at(16);
  assert.deepEqual(older.queued, [["A11-2"]]);
});

test("A11-559: a slot with a queued run held only by a reservation is idle, and a ready ticket that overlaps the reserving run's files is placed after a disjoint one", async () => {
  const FILE_A = "agent-org:src/a.ts";
  const FILE_B = "agent-org:src/b.ts";
  const base = running(resumeQueue([["R", [FILE_A]], ["T1", [FILE_A, FILE_B]], ["T2", [FILE_B]]].reduce((queue, [key, paths]) => recordPaths(enqueue(queue, [ready(key as string)], SAVED, 10), new Map([[key as string, paths as string[]]])), emptyQueue(5))), "R", [FILE_A]);
  const reserved = [0, 40].reduce((queue, minutes) => recordReservations(queue, T0 + minutes * MINUTE, 30 * MINUTE), base);
  assert.ok(reserved.entries.find((entry) => entry.ticket.key === "T1")?.reservedSince !== undefined, "T1 holds a reservation");
  const scene = world({ queue: reserved, tickets: [ready("A11-1", { createdAt: "2026-12-01T00:00:00.000Z" }, "src/b.ts"), ready("A11-2", { createdAt: "2026-12-02T00:00:00.000Z" }, "src/c.ts")] });
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-2", "A11-1"]], "the older ticket overlaps what the reservation holds, so the disjoint one comes first");
});

test("A11-559: a ready ticket already on the board keeps its own choice: the fill never queues it again", async () => {
  const held = recordPathsFailure(enqueue(resumeQueue(emptyQueue(5)), [ready("A11-4")], { model: "opus", effort: "medium" }, 1), new Map([["A11-4", "the plan could not be read"]]));
  const scene = world({ queue: held, tickets: [ready("A11-4"), ready("A11-5")] });
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-5"]]);
  const entry = scene.state.queue.entries.find(({ ticket }) => ticket.key === "A11-4");
  assert.deepEqual([entry?.model, entry?.effort], ["opus", "medium"]);
  assert.deepEqual(logOf(scene.state.queue, "A11-4").map(({ kind }) => kind), ["queued"], "and nothing more is logged for it");
});

test("A11-559: a ticket whose last run on this board ended needs-human is left to the person", async () => {
  const handed = finish(markRunning(markStarting(resumeQueue(enqueue(emptyQueue(5), [ready("A11-6")], SAVED, 1)), "A11-6", 2), "A11-6", "w1", "w1:p1"), "A11-6", { kind: "needs-human", reason: "a message to a customer", escalation: "outward" }, 3);
  const gone = { ...handed, entries: [] };
  const scene = world({ queue: gone, tickets: [ready("A11-6"), ready("A11-7")] });
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-7"]]);
});

test("A11-559: a ticket another instance holds, a parent, and a ticket without both sections are not queued", async () => {
  const scene = world({ tickets: [ready("A11-1", { status: "In Progress", statusType: "started" }), ready("A11-2", { children: ["A11-20"] }), ready("A11-3", { description: "## Acceptance\n\nA test.\n" }), ready("A11-4")] });
  scene.tracker.setClaimant("A11-1", "another");
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-4"]]);
});

test("A11-559: a tracker read that fails queues nothing, is said once, does not count toward the cap, and is tried again at the next sweep", async () => {
  const scene = world({ tickets: [ready("A11-1")] });
  const read = scene.deps.source.labelled!.bind(scene.deps.source);
  let fail = true;
  (scene.deps.source as { labelled?: typeof read }).labelled = async (label) => { if (fail) throw new Error("the tracker is down"); return read(label); };
  await scene.at(0);
  await scene.at(16);
  await scene.at(17);
  assert.deepEqual(scene.queued, []);
  assert.deepEqual(scene.logs, ["idle fill: it could not run (the tracker is down); it tries again at the next sweep"], "said once");
  assert.equal(scene.state.ledger.keys.length, 0);
  fail = false;
  await scene.at(18);
  assert.deepEqual(scene.queued, [["A11-1"]]);
  assert.equal(scene.state.ledger.keys.length, 1);
});

test("A11-559: a tracker that cannot list by label, and a board with no ticket label, each say so once and queue nothing", async () => {
  const bare = world({ tickets: [ready("A11-1")] });
  (bare.deps.source as { labelled?: unknown }).labelled = undefined;
  await bare.at(0);
  await bare.at(16);
  await bare.at(17);
  assert.deepEqual(bare.queued, []);
  assert.equal(bare.logs.length, 1);
  assert.match(bare.logs[0], /cannot list the tickets that carry a label \(tracker contract 1\.13\)/);
  const unlabelled = world({ tickets: [ready("A11-1")], label: null });
  await unlabelled.at(0);
  await unlabelled.at(16);
  await unlabelled.at(17);
  assert.deepEqual(unlabelled.queued, []);
  assert.deepEqual(unlabelled.logs, ["idle fill: tickets.providers.tracker.ticketLabel is not set, so the board has no label to fill from"]);
});

test("A11-559: when nothing was ready the tracker is asked again after 5 minutes, not at every sweep, and a ticket that becomes ready is then queued", async () => {
  const scene = world({ tickets: [] });
  await scene.at(0);
  await scene.at(16);
  await scene.at(17);
  assert.equal(scene.tracker.calls.filter((call) => call.startsWith("labelled")).length, 1);
  scene.tracker.seed(ready("A11-1"));
  await scene.at(18);
  assert.deepEqual(scene.queued, []);
  await scene.at(22);
  assert.deepEqual(scene.queued, [["A11-1"]]);
});

test("A11-559: a ledger that cannot be written queues nothing, so the next pass cannot queue past the cap, and it is said once", async () => {
  const scene = world({ tickets: [ready("A11-1")] });
  scene.state.failWrite = true;
  await scene.at(0);
  await scene.at(16);
  await scene.at(22);
  assert.deepEqual(scene.queued, []);
  assert.deepEqual(scene.logs, ["idle fill: it could not run (the disk is full); it tries again at the next sweep"]);
  scene.state.failWrite = false;
  await scene.at(28);
  assert.deepEqual(scene.queued, [["A11-1"]]);
});

test("A11-559: a ticket a person took off the board is not queued again, and the next ready ticket is", async () => {
  const removed = remove(enqueue(resumeQueue(emptyQueue(5)), [ready("A11-8")], SAVED, 1), "A11-8", 2);
  const scene = world({ queue: removed, tickets: [ready("A11-8"), ready("A11-9")] });
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-9"]]);
});

test("A11-559: a ticket a person queues while the tracker is read is neither queued again, counted, nor logged as the board's", async () => {
  const scene = world({ tickets: [ready("A11-1"), ready("A11-2")] });
  const read = scene.deps.source.labelled!.bind(scene.deps.source);
  (scene.deps.source as { labelled?: typeof read }).labelled = async (label) => {
    const found = await read(label);
    scene.state.queue = enqueue(scene.state.queue, [ready("A11-1")], SAVED, 1);
    return found;
  };
  await scene.at(0);
  await scene.at(16);
  assert.deepEqual(scene.queued, [["A11-2"]]);
  assert.deepEqual(scene.state.ledger.keys, ["A11-2"]);
  assert.equal(scene.logs.some((line) => line.startsWith("A11-1:")), false);
});

test("A11-559: while the pool holds every run back on purpose, no slot is idle, and the time starts again when the hold ends", async () => {
  const scene = world({ tickets: [ready("A11-1")] });
  scene.state.held = true;
  await scene.at(0);
  await scene.at(30);
  assert.deepEqual(scene.queued, []);
  scene.state.held = false;
  await scene.at(31);
  await scene.at(40);
  assert.deepEqual(scene.queued, []);
  await scene.at(47);
  assert.deepEqual(scene.queued, [["A11-1"]]);
});
