// @ts-check
// module: what the pool remembers of its `fill()` passes, and the figures it gives `/api/health` (A11-363)
//
// A PASS THAT RETURNS EARLY IS NOT A COMPLETED PASS. `fill` says why it gave up (`noteFillEarly`) and when it ran to its end (`noteFillCompleted`), so "no pass has completed for five minutes" is a pass that is hung, or one that
// gives up at every try, and the reason is on the board. A pass the board ends on purpose (an update draining, a failing preflight), or one that holds every queued run (the queue paused, the host loaded past its cores, the Claude allowance spent, A11-472), says so in `holding`: nothing a restart would mend, so no start is waited for.
import { availableParallelism, loadavg } from "node:os";
import { fillFiguresOf, type HeldRun, runFiguresOf, type PoolFigures } from "./health-figures.ts";
import type { PoolContext } from "./pool-context.ts";
import { nextStarts } from "./queue.ts";
import type { Queue } from "./queue/queue-entries-and-outcomes.ts";
import { startReadHold } from "./queue/start-reads.ts";
import { reviewerRestartFigures } from "./reviewer-restarts.ts";

/** A pass ran to its end. */
export function noteFillCompleted({ fillState, now }: Pick<PoolContext, "fillState" | "now">): void {
  fillState.completedAt = now();
  fillState.early = null;
}

/** A pass gave up before its end, for `reason`. */
export function noteFillEarly({ fillState, now }: Pick<PoolContext, "fillState" | "now">, reason: string): void {
  fillState.early = { reason, at: now() };
}

/** The pass is not starting anything on purpose, for `reason`, or is again (null). A hold keeps when it began while one reason follows another, so its age is the whole hold's (A11-473). */
export function noteFillHolding({ fillState, now }: Pick<PoolContext, "fillState" | "now">, reason: string | null): void {
  if (reason === null) fillState.holdingSince = null;
  else if (fillState.holding === null) fillState.holdingSince = now();
  fillState.holding = reason;
}

/** The queued runs the latest pass held for what is known of their blockers or plan, and why (A11-364). */
export function noteFillHeld({ fillState }: Pick<PoolContext, "fillState">, held: readonly HeldRun[]): void {
  fillState.held = held;
}

/** The queued runs whose blockers or plan are unread, or whose blockers are too old to start on at `now`, each with the reason its card shows. PURE. */
export function heldRuns(queue: Queue, now: number): HeldRun[] {
  return queue.entries.flatMap((entry) => {
    const reason = startReadHold(entry, now);
    return reason === null ? [] : [{ key: entry.ticket.key, reason }];
  });
}

/** The instance is stopping: the pool starts nothing from now on. */
export function noteStopping({ fillState }: Pick<PoolContext, "fillState">): void {
  fillState.stopping = true;
}

/** A run was recorded as starting just now. */
export function noteRunStarted({ fillState, now }: Pick<PoolContext, "fillState" | "now">): void {
  fillState.lastStartAt = now();
}

/** The figures the pool gives `/api/health`: the runs (the latest start, who could start, the free slots, and how long a hold has stood), the passes, and, where the pool has a reviewer, its starts and restarts of the last hour (A11-519). */
export function poolFigures(ctx: Pick<PoolContext, "store" | "deps" | "fillState" | "now" | "reviewerOn" | "reviewerMemory">): PoolFigures {
  const now = ctx.now();
  const { holding, holdingSince, lastStartAt } = ctx.fillState;
  const holdingForMs = holdingSince === null ? null : Math.max(0, now - holdingSince);
  const reviewers = ctx.reviewerOn ? { reviewers: reviewerRestartFigures(ctx.reviewerMemory.starts, now) } : {};
  return { runs: { ...runFiguresOf(ctx.store.get(), startableNow(ctx), holding, lastStartAt, now), holdingForMs }, fill: fillFiguresOf(ctx.fillState, now), ...reviewers };
}

/** The queued entries a pass would start now: the ones `nextStarts` lets start, whose blockers and plan paths are known and not too old (A11-364). */
export function startableNow(ctx: Pick<PoolContext, "store" | "deps" | "now">): number {
  const { load, cores } = (ctx.deps.load ?? (() => ({ load: loadavg()[0], cores: availableParallelism() })))();
  return nextStarts(ctx.store.get(), load, cores, ctx.now()).length;
}
