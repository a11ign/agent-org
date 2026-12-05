// no-token: gh -- pure queue transitions; nothing is read or spawned
// module: the planner's round for a wait cycle replaces a queued run and gives it back with the relation it broke (A11-497)
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeTicket } from "../../plugins/fakes/tracker.ts";
import { emptyQueue } from "../queue.ts";
import { enqueue, find, talkRound, type Entry, type Queue } from "./queue-entries-and-outcomes.ts";
import { isPlanning } from "../pool-state.ts";
import type { PoolContext } from "../pool-context.ts";
import { cycleDecided, cycleRoundStarted } from "./queue-cycle.ts";

const EDGES = [{ from: "NBF-1", to: "NBF-2" }, { from: "NBF-2", to: "NBF-1" }];
const CYCLE = { id: "NBF-1,NBF-2", sentence: "Wait cycle NBF-1 → NBF-2 → NBF-1.", edges: EDGES };

/** NBF-1 and NBF-2 queued, NBF-1 on its own planning choice. */
const queued = (): Queue => {
  const queue = enqueue(emptyQueue(3), [fakeTicket("NBF-1"), fakeTicket("NBF-2")], { model: "sonnet", effort: "high" }, 10);
  return { ...queue, entries: queue.entries.map((entry) => (entry.ticket.key === "NBF-1" ? { ...entry, plannedWith: { model: "opus", effort: "max" }, paths: ["lab:a.ts"] } : entry)) };
};

test("A11-497: the round replaces the seat's queued run on its planning choice, once, and keeps the run it replaced", () => {
  const started = cycleRoundStarted(queued(), "NBF-1", CYCLE, 50);
  const round = find(started, "NBF-1")!;
  assert.deepEqual([round.model, round.effort, round.phase, round.paths, round.cycleRound?.before.paths], ["opus", "max", "queued", undefined, ["lab:a.ts"]]);
  assert.equal(cycleRoundStarted(started, "NBF-1", CYCLE, 60), started, "a round already under way is not started again");
  const running = { ...queued(), entries: queued().entries.map((entry) => ({ ...entry, phase: "running" as const })) };
  assert.equal(cycleRoundStarted(running, "NBF-1", CYCLE, 50), running, "a run that is not queued is left alone");
});

test("A11-497: the decision puts the seat back as it was and records the break on the run that waited; one outside the cycle changes nothing", () => {
  const started = cycleRoundStarted(queued(), "NBF-1", CYCLE, 50);
  assert.equal(cycleDecided(started, "NBF-1", { from: "NBF-2", blocker: "NBF-9", reason: "x" }, 70), started);
  const decided = cycleDecided(started, "NBF-1", { from: "NBF-1", blocker: "NBF-2", reason: "NBF-1 goes first" }, 70);
  const seat = find(decided, "NBF-1")!;
  assert.deepEqual([seat.cycleRound, seat.paths, seat.model, seat.queuedAt], [undefined, ["lab:a.ts"], "sonnet", 10], "the run it was, at the place it held");
  assert.deepEqual(seat.brokenBlockers, [{ key: "NBF-2", reason: "NBF-1 goes first", since: 70 }]);
  assert.equal(find(decided, "NBF-2")!.brokenBlockers, undefined);
});

test("A11-497: the round is a planning run on a machine with a planner, so it moves no ticket, holds no files and may not complete, reroute or push", () => {
  const round = find(cycleRoundStarted(queued(), "NBF-1", CYCLE, 50), "NBF-1")!;
  const withPlanner = { settings: { planner: { run: "plan {key} into {dir}", state: null } } } as unknown as PoolContext;
  assert.equal(isPlanning(withPlanner, round), true);
});

test("A11-497: a talk session with the round is still the round, so the run it replaced is not lost", () => {
  const round = find(cycleRoundStarted(queued(), "NBF-1", CYCLE, 50), "NBF-1")!;
  const finished: Entry = { ...round, phase: "finished", session: "s-1", outcome: { kind: "needs-human", reason: "r", escalation: "contradicts" } };
  assert.equal(talkRound(finished, 60).cycleRound?.before.ticket.key, "NBF-1");
});
