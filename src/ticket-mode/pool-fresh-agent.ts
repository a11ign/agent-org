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
import { herdrRefusal } from "./pool-herdr.ts";
import { recordReplacedRound } from "./pool-settle.ts";
import { type PoolContext } from "./pool-context.ts";
import { forgetRun, log, runPlace, update } from "./pool-state.ts";
import { fallbackLeft, type FallbackSite, requeueFresh } from "./fallback-once.ts";
import { find, type Entry } from "./queue/queue-entries-and-outcomes.ts";

/** Where a fresh agent is the fallback of (`site`), and `why` the board replaced the agent before it, as its brief says. */
type Replacement = Readonly<{ site: FallbackSite; why: string }>;

/**
 * Replace the agent of the running `entry` with a fresh one, once for the site the replacement `run` names (A11-490): its workspace is closed, and it is queued again at the back of the queue as the same run, with no session to resume and a brief
 * that says `run.why`. `ctx` is the pool's; the run is judged as the store holds it now, since a caller may hold a copy read before an await. True when it was; false when the site's fallback is spent or the run is not one the board may replace, and the caller parks it as it did.
 */
export function freshAgentOnce(ctx: PoolContext, entry: Entry, run: Replacement): boolean {
  const key = entry.ticket.key;
  const live = find(ctx.store.get(), key);
  if (live === undefined || !replaceable(live) || !fallbackLeft(live, run.site)) return false;
  recordReplacedRound(ctx, live);
  closeReplaced(ctx, live);
  forgetRun(ctx, runPlace(ctx, live).name);
  update(ctx, (queue) => requeueFresh(queue, key, { ...run, at: ctx.now() }));
  log(`${key}: ${run.why}, so its agent was closed and the run queued again with a fresh agent on the same branch, once, instead of parking it for a person`);
  ctx.wake.run();
  return true;
}

/** Close the workspace of the replaced agent `entry`, beside the pass that `ctx` runs; a refusal is said, since the fresh agent then opens while the old one may still be there. */
export function closeReplaced(ctx: PoolContext, entry: Entry): void {
  const { workspace } = entry;
  if (workspace === undefined) return;
  closeWorkspaceLater(ctx, workspace, (err) => {
    if (!herdrRefusal(err).includes("workspace_not_found")) log(`${entry.ticket.key}: its workspace ${workspace} could not be closed as its agent was replaced (${herdrRefusal(err)}); close it by hand if the old agent is still there`);
  });
}

/**
 * Whether the board may replace the agent of the run `entry` with a fresh one: a live run of one ticket that the board started. A batch's planning run is shared by its tickets, a talk session is a person's, a parked run a
 * person answered is their conversation, and the planner's round for a wait cycle stands in for a run it gives back when it ends: each of those parks as it did. A fresh planner (A11-492) is held to the same rule.
 */
export const replaceable = (entry: Entry): boolean => entry.phase === "running" && boardsOwnRun(entry) && !answeredByPerson(entry);

/** Whether `entry` is a run of one ticket that the board started and owns: not a batch's run, a talk session or the planner's round for a wait cycle. PURE. */
export const boardsOwnRun = (entry: Entry): boolean => entry.batch === undefined && entry.talk !== true && entry.cycleRound === undefined;

/** Whether the live run is a parked one a person answered: its agent went on in the round the run parked on, so its last recorded round (`outcomeRun`) ended after the run started (`startedAt`). PURE. */
export const answeredByPerson = ({ startedAt, outcomeRun }: Entry): boolean => {
  const lastEnd = outcomeRun?.rounds.at(-1)?.endedAt;
  return startedAt !== undefined && lastEnd !== undefined && startedAt <= lastEnd;
};
