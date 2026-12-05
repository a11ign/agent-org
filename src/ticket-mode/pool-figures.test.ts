// no-token: gh -- herdr, the tracker and the clock are injected; the pool is driven over fakes
// A11-363: what the pool gives `/api/health` -- the latest run start, the startable entries and free slots, when a fill() pass last completed and why the last one returned early
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeTracker } from "../plugins/fakes/tracker.ts";
import { fillFiguresOf, newFillState, runFiguresOf } from "./health-figures.ts";
import { memoryDrain, poolFixture } from "./pool-fixture.ts";
import { deliberateHold } from "./pool-start.ts";
// eslint-disable-next-line clean-code/no-duplication -- import list: the rule matches statement shape, and imports are not duplicated logic
import { replace } from "./queue/queue-entries-and-outcomes.ts";
import { ALLOWANCE_GRACE_MS, queueWriter, writerOf } from "./queue.ts";
import { recordBlockers, recordPaths } from "./queue/queue-transitions.ts";
import type { TicketSource } from "./source.ts";

const ticket = (key: string) => ({ key, title: key, description: "", url: `https://linear.app/x/${key}`, branch: key.toLowerCase(), status: "Backlog", statusOrder: 0, team: "NBF", project: null, priority: 0 });

/** A tracker whose blockers read throws while `down.on` is set. */
function trackerWithBlockers(down: { on: boolean }): TicketSource {
  const fake = createFakeTracker([ticket("NBF-1"), ticket("NBF-2")] as never);
  return { ...fake, blockers: async () => { if (down.on) throw new Error("fetch failed\n    at somewhere"); return new Map(); } };
}

test("a pass that runs to its end is a completed pass, a run it starts is the latest start, and nothing is startable once everything has started", async () => {
  let clock = 1_000;
  const made = poolFixture({ keys: ["NBF-1", "NBF-2"], max: 3, now: () => clock });
  assert.deepEqual(made.pool.figures().fill, { sinceLastCompletedMs: null, lastEarlyReturn: null, held: [] }, "no pass yet");
  await made.pool.tick();
  clock = 31_000;
  const figures = made.pool.figures();
  assert.deepEqual(figures.fill, { sinceLastCompletedMs: 30_000, lastEarlyReturn: null, held: [] });
  assert.deepEqual([figures.runs.sinceLastStartMs, figures.runs.startable, figures.runs.freeSlots, figures.runs.starting], [30_000, 0, 1, 0], "both runs started at 1000; one slot of three is free");
});

test("a pass whose reads of the tracker fail is a completed pass that starts nothing unread and says which runs it held and why (A11-364); the next pass that has the read starts them", async () => {
  const down = { on: true };
  let clock = 5_000;
  const made = poolFixture({ keys: ["NBF-1", "NBF-2"], source: trackerWithBlockers(down), now: () => clock });
  await made.pool.tick();
  clock = 9_000;
  const { fill } = made.pool.figures();
  assert.deepEqual([fill.sinceLastCompletedMs, fill.lastEarlyReturn], [4_000, null], "the failed read does not end the pass: it completed");
  assert.deepEqual(["NBF-1", "NBF-2"].map((key) => made.entry(key).phase), ["queued", "queued"], "the runs whose blockers are unread wait");
  assert.deepEqual(fill.held.map(({ key, reason }) => [key, reason.replace(/\d\d:\d\dZ/, "HH:MMZ")]), [["NBF-1", "blockers unread: fetch failed, retrying at HH:MMZ"], ["NBF-2", "blockers unread: fetch failed, retrying at HH:MMZ"]], "and the figures say why, first line only");
  assert.deepEqual([made.pool.figures().runs.startable, made.pool.figures().runs.sinceLastStartMs], [0, null], "entries whose blockers are unread are not startable");
  down.on = false;
  clock = 40_000;
  await made.pool.tick();
  assert.deepEqual(made.pool.figures().fill.held, [], "read again, nothing is held");
  assert.deepEqual(["NBF-1", "NBF-2"].map((key) => made.entry(key).phase), ["running", "running"]);
});

test("queued entries whose blockers and paths are read are startable, and the free slots are the slots no live run holds", () => {
  const made = poolFixture({ keys: ["NBF-1", "NBF-2", "NBF-3"], max: 3, now: () => 100 });
  const read = recordPaths(recordBlockers(made.store.get(), new Map([["NBF-1", []], ["NBF-2", []], ["NBF-3", []]]), 100), new Map([["NBF-1", []], ["NBF-2", []], ["NBF-3", []]]));
  made.store.set(replace(read, "NBF-3", (entry) => ({ ...entry, phase: "running", workspace: "w9", pane: "w9:p1", startedAt: 40 })));
  const { runs } = made.pool.figures();
  assert.deepEqual([runs.startable, runs.freeSlots, runs.sinceLastStartMs, runs.starting], [2, 2, 60, 0]);
});

test("while an update drains the pass completes having started nothing on purpose: it says so, and nothing is startable, so a restart is not asked for", async () => {
  const drain = memoryDrain();
  const made = poolFixture({ keys: ["NBF-1"], drain, now: () => 100 });
  drain.current = { kind: "draining", record: { target: "v0.280.0", since: new Date(0).toISOString(), deadline: new Date(1e12).toISOString(), stopped: [] } };
  await made.pool.tick();
  const figures = made.pool.figures();
  assert.equal(figures.fill.sinceLastCompletedMs, 0, "a draining board's pass is a completed one");
  assert.match(figures.fill.lastEarlyReturn?.reason ?? "", /an update is draining/);
  assert.deepEqual([figures.runs.startable, figures.runs.holding], [0, "an update is draining, so no run starts until it has applied"]);
  drain.current = { kind: "none" };
  await made.pool.tick();
  assert.deepEqual([made.pool.figures().runs.holding, made.pool.figures().fill.lastEarlyReturn], [null, null], "gone with the record");
});

test("a run still starting is counted with how long it has been starting, and a batch is one run", () => {
  const made = poolFixture({ keys: ["NBF-1", "NBF-2"], now: () => 100 });
  made.store.set(replace(replace(made.store.get(), "NBF-1", (entry) => ({ ...entry, phase: "starting", startedAt: 70, batch: "b1" })), "NBF-2", (entry) => ({ ...entry, phase: "starting", startedAt: 60, batch: "b1" })));
  const { runs } = made.pool.figures();
  assert.deepEqual([runs.starting, runs.oldestStartingMs], [1, 40]);
});

test("the pure figures: the latest start is the later of the queue's and the one this instance made, and a held board reports nothing startable", () => {
  const queue = { ...poolFixture({ keys: ["NBF-1"] }).store.get() };
  const started = { ...queue, entries: queue.entries.map((entry) => ({ ...entry, startedAt: 200 })) };
  assert.equal(runFiguresOf(started, 1, null, 500, 900).sinceLastStartMs, 400, "the start this instance made after the queue dropped its record");
  assert.equal(runFiguresOf(started, 1, null, null, 900).sinceLastStartMs, 700);
  assert.equal(runFiguresOf(queue, 1, null, null, 900).sinceLastStartMs, null, "none ever");
  assert.equal(runFiguresOf(started, 3, "a command of tickets.preflight fails, so no run starts", null, 900).startable, 0);
  assert.deepEqual(fillFiguresOf({ ...newFillState(), completedAt: 100, early: { reason: "r", at: 150 } }, 400), { sinceLastCompletedMs: 300, lastEarlyReturn: { reason: "r", agoMs: 250 }, held: [] });
});

test("only a run that is recorded as starting is a start: a pass that starts nothing leaves the last start where it was, even when the queue has dropped its record", async () => {
  let clock = 1_000;
  const made = poolFixture({ keys: ["NBF-1"], now: () => clock });
  await made.pool.tick();
  made.store.set(replace(made.store.get(), "NBF-1", (entry) => ({ ...entry, startedAt: undefined })));
  clock = 61_000;
  assert.equal(made.pool.figures().runs.sinceLastStartMs, 60_000, "the start this instance made is remembered");
  clock = 121_000;
  await made.pool.tick();
  assert.equal(made.pool.figures().runs.sinceLastStartMs, 120_000, "a pass that started nothing did not move it");
});

test("a stopping instance starts nothing, completes its passes, and says why", async () => {
  const made = poolFixture({ keys: ["NBF-1", "NBF-2"], now: () => 100 });
  made.pool.endStarts();
  await made.pool.tick();
  assert.deepEqual(["NBF-1", "NBF-2"].map((key) => made.entry(key).phase), ["queued", "queued"]);
  const figures = made.pool.figures();
  assert.deepEqual([figures.runs.holding, figures.runs.startable, figures.fill.sinceLastCompletedMs], ["the instance is stopping, so no run starts", 0, 0]);
});

/** A pool with NBF-1 queued and a new-ticket run queued, whose instance is told to stop at `stopAt`: while the pass samples the load (after its waits, before it chooses), or while NBF-1 opens (its tracker read). */
function stoppedDuringPass(stopAt: "choosing" | "opening") {
  let stop = (): void => {};
  const source: TicketSource = { ...createFakeTracker([ticket("NBF-1")] as never), read: async (key) => { if (stopAt === "opening") stop(); return { ...ticket(key), description: "" } as never; } };
  const made = poolFixture({ keys: ["NBF-1"], source, now: () => 100, tickets: { writer: { run: "Run the a11ign:create-ticket skill for this request: {request}, in {dir}." } } });
  // NBF-1's blockers and paths are read already, so it starts in the first pass, before the new-ticket run.
  made.store.set(recordPaths(recordBlockers(made.store.get(), new Map([["NBF-1", []]]), 100), new Map([["NBF-1", []]])));
  made.store.set(queueWriter(made.store.get(), { id: "w1", request: "Show the requests a person made", mode: "quick", placement: "manual", form: { repo: "nbl-ui-netbox" } }, 0));
  const pool = made.restart({ load: () => { if (stopAt === "choosing") stop(); return { load: 1, cores: 14 }; } });
  stop = () => pool.endStarts();
  return { ...made, pool, writer: () => writerOf(made.store.get(), "w1")?.phase };
}

test("A11-504: an instance told to stop while a pass waits, before it chooses, starts nothing that pass: a restart never cuts off a run recorded after the stop counted the starting runs", async () => {
  const { pool, entry, writer } = stoppedDuringPass("choosing");
  await pool.tick();
  assert.deepEqual([entry("NBF-1").phase, writer()], ["queued", "queued"]);
  assert.equal(pool.figures().runs.holding, "the instance is stopping, so no run starts");
});

test("A11-504: an instance told to stop while a pass opens its ticket runs starts no new-ticket run after them", async () => {
  const { pool, entry, writer } = stoppedDuringPass("opening");
  await pool.tick();
  assert.notEqual(entry("NBF-1").phase, "queued", "the run recorded before the stop goes on: the stop waits for it");
  assert.equal(writer(), "queued");
});

/** The clock the hold tests run at, and an hour after it: the Claude allowance's reset while it is spent. */
const AT = Date.parse("2026-12-04T21:00:00Z");
const HOUR_MS = 3_600_000;
const RESET = AT + HOUR_MS;
/** The agents host's cores, a load past them (20:59Z on 2026-12-04), a load just past them, and a load under them. */
const CORES = 16;
const OVERLOADED = 37.5;
const JUST_PAST = CORES + 0.5;
const UNDER = 12;

test("a pass held because the queue is paused says so in holding, and nothing is startable, so the watchdog does not restart it (A11-472)", async () => {
  const made = poolFixture({ keys: ["NBF-1", "NBF-2"], now: () => AT });
  made.store.set({ ...made.store.get(), paused: true });
  await made.pool.tick();
  assert.deepEqual(["NBF-1", "NBF-2"].map((key) => made.entry(key).phase), ["queued", "queued"]);
  const { runs } = made.pool.figures();
  assert.deepEqual([runs.holding, runs.startable], ["2 queued, and the queue is paused", 0]);
});

/** A pool of two queued runs over `host`, the load stand-in, after one pass. */
async function passedUnder(host: { load: number; cores: number }) {
  const made = poolFixture({ keys: ["NBF-1", "NBF-2"], now: () => AT });
  const pool = made.restart({ load: () => host });
  await pool.tick();
  return { made, pool };
}

test("a pass held for the host's load says so in holding, and the figures follow that pass when the load dips before the next one (A11-472)", async () => {
  const host = { load: OVERLOADED, cores: CORES };
  const { made, pool } = await passedUnder(host);
  host.load = UNDER;
  assert.deepEqual(["NBF-1", "NBF-2"].map((key) => made.entry(key).phase), ["queued", "queued"]);
  assert.deepEqual([pool.figures().runs.holding, pool.figures().runs.startable], ["2 queued, and the host's load is past its 16 cores", 0], "a dip between passes is not a pass that would start them");
});

test("the next pass that is not held starts the runs and clears holding (A11-472)", async () => {
  const host = { load: OVERLOADED, cores: CORES };
  const { made, pool } = await passedUnder(host);
  host.load = UNDER;
  await pool.tick();
  assert.deepEqual(["NBF-1", "NBF-2"].map((key) => made.entry(key).phase), ["running", "running"]);
  assert.equal(pool.figures().runs.holding, null);
});

test("a pass held because the Claude allowance is spent says so in holding, with its reset (A11-472)", async () => {
  const made = poolFixture({ keys: ["NBF-1"], now: () => AT });
  made.store.set({ ...made.store.get(), allowance: { text: "You've hit your limit", until: RESET } });
  await made.pool.tick();
  assert.equal(made.entry("NBF-1").phase, "queued");
  const { runs } = made.pool.figures();
  assert.deepEqual([runs.holding, runs.startable], ["1 queued, and the Claude allowance is spent until 2026-12-04T22:00:00.000Z", 0]);
});

test("deliberateHold names the paused queue, the host's load and the spent allowance, in that order, and nothing else; none when nothing is queued or no slot is free (A11-472)", () => {
  const queue = poolFixture({ keys: ["NBF-1", "NBF-2"], max: 2 }).store.get();
  assert.equal(deliberateHold(queue, UNDER, CORES, AT), null, "queued runs with free slots and no hold: whatever keeps them is not a hold on purpose");
  assert.equal(deliberateHold({ ...queue, paused: true }, OVERLOADED, CORES, AT), "2 queued, and the queue is paused");
  assert.equal(deliberateHold(queue, JUST_PAST, CORES, AT), "2 queued, and the host's load is past its 16 cores");
  assert.equal(deliberateHold(queue, CORES, CORES, AT), null, "a load of exactly the cores is not past them");
  const spent = { ...queue, allowance: { text: "limit", until: RESET } };
  assert.equal(deliberateHold(spent, UNDER, CORES, AT), "2 queued, and the Claude allowance is spent until 2026-12-04T22:00:00.000Z");
  assert.equal(deliberateHold(spent, UNDER, CORES, RESET + ALLOWANCE_GRACE_MS), null, "an allowance whose reset and its grace have passed holds nothing");
  const empty = { ...queue, paused: true, entries: [] };
  assert.equal(deliberateHold(empty, OVERLOADED, CORES, AT), null, "nothing queued");
  const full = { ...queue, paused: true, entries: queue.entries.map((entry, i) => ({ ...entry, phase: "running" as const, workspace: `w${i}`, pane: `w${i}:p1` })) };
  assert.equal(deliberateHold(full, OVERLOADED, CORES, AT), null, "no slot is free");
});
