// @ts-check
import { stepBaseKey } from "./board-view/step-stack.ts";
import type { StackBaseRecord } from "./board-view/view-types-and-filters.ts";
import { stackBlockersOf } from "./board-view/waits-on.ts";
import type { PoolContext } from "./pool-context.ts";
import { pullsOf } from "./board-view/view-types-and-filters.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";
import { readStackBase, stackBaseFile } from "./stack-rebase.ts";

/**
 * The branch the run `entry` was branched from, as the pool `ctx` keeps it: the one it recorded, or the one `ticket:worktree --from` wrote, matched to its blocker or, for a plan step stacked on the open pull request of the step before it (A11-557),
 * to that step's branch, which is named by {@link stepBaseKey}, since it is no ticket on the board.
 */
export function stackBaseOf(ctx: PoolContext, entry: Entry): StackBaseRecord | undefined {
  if (entry.stackBase !== undefined) return entry.stackBase;
  const file = readStackBase(stackBaseFile(ctx.settings, entry.ticket.key));
  if (file === null) return undefined;
  const key = baseKeyOf(entry, file.branch);
  return key === undefined ? undefined : { key, repo: file.repo, branch: file.branch, sha: file.sha };
}

/** The key the base `branch` of the run `entry` goes by: its blocker's ticket, or the step before it, or undefined when it is neither. PURE. */
function baseKeyOf(entry: Entry, branch: string): string | undefined {
  const blocker = stackBlockersOf(entry).find((candidate) => candidate.branch === branch);
  if (blocker !== undefined) return blocker.key;
  return entry.stepBase?.branch === branch ? stepBaseKey(entry.ticket.key, entry.stepBase) : undefined;
}

/**
 * Whether the base of the run `entry`'s pull request may be moved now: it is finished, or it is a plan step stacked on the step before it (A11-557), whose pull request is open while the step still runs and whose base the board moves
 * the moment the step below merges. Only the base is moved for a run that is not finished: its notes, restack and stack merge wait for it to finish. PURE.
 */
export const mayMoveBase = (entry: Entry): boolean => entry.phase === "finished" || entry.stepBase !== undefined;

/**
 * The pull requests of the run `entry`'s stack below it, in the stack's repository, which `stack` names: those of its blocker `blocker`, or, for a plan step stacked on the open pull request of the step before it (A11-557), that one pull request, which no ticket on the board owns. PURE.
 */
export function basePullsOf(entry: Entry, stack: StackBaseRecord, blocker: Entry | undefined): readonly string[] {
  if (entry.stepBase !== undefined && stack.key === stepBaseKey(entry.ticket.key, entry.stepBase)) return [entry.stepBase.url];
  return blocker === undefined ? [] : pullsOf(blocker).filter((pr) => pr.repo === stack.repo).map((pr) => pr.url);
}
