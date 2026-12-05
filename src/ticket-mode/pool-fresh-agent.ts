// @ts-check
/**
 * One fresh agent on a run's own branch before the board parks it for a person (A11-490, F2 of `docs/human-waits.md`).
 *
 * AN IDLE OR STUCK RUN PARKED FOR A PERSON ALTHOUGH NOTHING ON THE ESCALATION LIST WAS INVOLVED: idle at a prompt after the board's one resume, a changes-requested review standing an hour with the worker idle, a
 * planner's round that left no usable decision, or an agent that stopped with no outcome file. a11ign#5751 (A11-457) sat at changes requested for 11 hours on 2026-12-05. Each of those sites now asks here first: the
 * run's agent is closed and the run is queued again as the same kind of run, in the same ticket folder, so on the same worktree and branch, with no session to resume. Its brief says why the agent before it was
 * replaced. Each site does this once per ticket (`fallback-once.ts`); the second time, the caller parks the run as it always did. Every start waits for the closes that are out (`closesSettled`), so the fresh agent never
 * opens beside the one it replaces.
 */
import { closeWorkspaceLater } from "./pool-close.ts";
import { type PoolContext } from "./pool-context.ts";
import { forgetRun, log, runPlace, update } from "./pool-state.ts";
import { fallbackLeft, type FallbackSite, requeueFresh } from "./fallback-once.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";

/** Where a fresh agent is the fallback of (`site`), and `why` the board replaced the agent before it, as its brief says. */
type Replacement = Readonly<{ site: FallbackSite; why: string }>;

/**
 * Replace the agent of the running `entry` with a fresh one, once for the site the replacement `run` names (A11-490): its workspace is closed, and it is queued again at the back of the queue as the same run, with no session to resume and a brief
 * that says `run.why`. `ctx` is the pool's. True when it was; false when the site's fallback is spent or the run is not one the board may replace, and the caller parks it as it did.
 */
export function freshAgentOnce(ctx: PoolContext, entry: Entry, run: Replacement): boolean {
  if (!replaceable(entry) || !fallbackLeft(entry, run.site)) return false;
  const key = entry.ticket.key;
  if (entry.workspace !== undefined) closeWorkspaceLater(ctx, entry.workspace);
  forgetRun(ctx, runPlace(ctx, entry).name);
  update(ctx, (queue) => requeueFresh(queue, key, { ...run, at: ctx.now() }));
  log(`${key}: ${run.why}, so its agent was closed and the run queued again with a fresh agent on the same branch, once, instead of parking it for a person`);
  ctx.wake.run();
  return true;
}

/**
 * Whether the board may replace the agent of the run `entry` with a fresh one: a live run of one ticket. A batch's planning run is shared by its tickets, a talk session is a person's, and the planner's round for a wait
 * cycle stands in for a run it gives back when it ends: each of those parks as it did.
 */
const replaceable = (entry: Entry): boolean => entry.phase === "running" && entry.batch === undefined && entry.talk !== true && entry.cycleRound === undefined;
