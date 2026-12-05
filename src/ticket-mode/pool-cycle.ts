// @ts-check
// module: the pool's side of a wait cycle of blockers alone (A11-497) -- starting the planner's round that breaks it, and settling its decision
//
// A WAIT CYCLE IS NOT ON THE ESCALATION LIST, so a cycle the board has nothing live to release in goes to the planner (`queue/queue-cycle.ts`). `askPlanner` starts its round on the cycle's smallest key; `settleCycleRound` reads the
// relation it broke, and `recordCycleDecision` puts the seat back on the queue, records the break on the run that waited, and says so on the tracker beside the cycle's first comment.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { WaitCycle } from "./board-view/wait-cycles.ts";
import { parseCycleDecision } from "./cycle-decision.ts";
import { CYCLE_DECISION_FILE } from "./cycle-files.ts";
import { type PoolContext } from "./pool-context.ts";
import { log, messageOf, runPlace, update } from "./pool-state.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";
import { cycleDecided, cycleRoundStarted, type CycleDecision, type CycleEdge } from "./queue/queue-cycle.ts";
import { attemptAsync } from "../lib/attempt.ts";

/** What settling the planner's round for a wait cycle decided: the relation it broke, or the words that say why none can be taken. */
export type CycleSettled = Readonly<{ decided: CycleDecision } | { refused: string }>;

/** The blocker relations of a cycle, as its round records them: every `blocked-by` edge between its tickets. PURE. */
export const blockerEdgesOf = (cycle: WaitCycle): CycleEdge[] => cycle.edges.filter(({ kind }) => kind === "blocked-by").map(({ from, to }) => ({ from, to }));

/** Whether this machine can ask its planner about a wait cycle: it has one. A machine without one keeps the notice that a person must break the cycle, which is F7's (A11-495) to change. */
export const canAskPlanner = (ctx: PoolContext): boolean => ctx.settings.planner !== null;

/**
 * The ticket the planner's round for `cycle` is seated on: the cycle's smallest key, as the plan decides (A11-497), which is also the ticket the cycle's comment is posted on. A smallest key whose run is not queued (one in the cycle only through a
 * files edge the overlap exemption lifts, whose run is live) cannot be seated: {@link askPlanner} then starts no round, and the comment says a person must break the cycle. PURE.
 */
export const seatOf = (cycle: WaitCycle): string => cycle.keys[0];

/**
 * Ask the planner to break `cycle` (A11-497): its round replaces the queued run of {@link seatOf}, and the pass that follows starts it. `sentence` is what the board says of the cycle. Answers the seat when the round was started, or null
 * when it could not be (the seat is not queued, or is already the round for another cycle), so the comment does not say a round is under way when none is.
 */
export function askPlanner(ctx: PoolContext, cycle: WaitCycle, sentence: string): string | null {
  const seat = seatOf(cycle);
  update(ctx, (queue) => cycleRoundStarted(queue, seat, { id: cycle.id, sentence, edges: blockerEdgesOf(cycle) }, ctx.now()));
  if (ctx.store.get().entries.find(({ ticket }) => ticket.key === seat)?.cycleRound?.id !== cycle.id) return null;
  log(`${seat}: the board asked the planner to break the wait cycle ${cycle.id}, in a round on ${seat}`);
  ctx.wake.run();
  return seat;
}

/** The planner's round for a wait cycle ended `planned`: its decision is read from the run's folder and checked against the cycle's blocker relations, which the board recorded when it started the round. */
export function settleCycleRound(ctx: PoolContext, entry: Entry): CycleSettled {
  const round = entry.cycleRound;
  if (round === undefined) return { refused: "the run is not the planner's round for a wait cycle" };
  const path = join(runPlace(ctx, entry).dir, CYCLE_DECISION_FILE);
  if (!existsSync(path)) return { refused: `the planner's round wrote no ${CYCLE_DECISION_FILE}` };
  const read = parseCycleDecision(readFileSync(path, "utf8"), path, round.edges);
  return typeof read === "string" ? { refused: read } : { decided: read };
}

/**
 * The planner's round on `seat` decided (A11-497): the seat goes back on the queue as the run it was, the run that waited no longer waits on the blocker it named, and a short comment on the seat says which relation the board stopped
 * waiting on and why, so the tracker shows why the run started. A comment the tracker refuses is said on the log: the break holds without it.
 */
export async function recordCycleDecision(ctx: PoolContext, seat: string, decided: CycleDecision): Promise<void> {
  update(ctx, (queue) => cycleDecided(queue, seat, decided, ctx.now()));
  const body = `The planner broke this wait cycle: the board no longer waits on ${decided.blocker} for ${decided.from} (${decided.reason}). The tracker still lists ${decided.blocker} as blocking ${decided.from}.`;
  log(`${seat}: ${body}`);
  ctx.wake.run();
  const commented = await attemptAsync(() => ctx.source.comment?.(seat, body));
  if (!commented.ok) log(`${seat}: the tracker refused the comment on the planner's break of the wait cycle (${messageOf(commented.error)}); the break holds without it`);
}
