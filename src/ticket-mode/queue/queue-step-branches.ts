// @ts-check
import { runOfBlocker, stepBetweenOf } from "../board-view/chained-step.ts";
import { withoutKeys } from "../../lib/without-keys.ts";
import type { Blocker } from "../source.ts";
import type { Entry, Queue } from "./queue-entries-and-outcomes.ts";

/**
 * Keep the blockers of each queued run on the branch of the plan step their run is on now (A11-557): the tracker names one branch for a ticket, the branch of its first step, and a blocker whose later steps work on branches of their own is stacked on at the
 * branch of the step it is on, so the heads the board reads, the stack a run is started on and the base the board moves a stacked pull request off all read that name. A blocker whose run moved to its next step works on a new branch, and the head last
 * read is of the old one. A run that has started keeps what it started with. The same `queue` when nothing moved. PURE.
 */
export function recordStepBranches(queue: Queue): Queue {
  const entries = queue.entries.map((entry) => {
    const { blockers } = entry;
    const moved = entry.phase === "queued" && blockers !== undefined ? onStepBranches(blockers, queue.entries) : blockers;
    return moved === blockers ? entry : { ...entry, blockers: moved };
  });
  return entries.some((entry, at) => entry !== queue.entries[at]) ? { ...queue, entries } : queue;
}

/** The blockers `blockers`, each on the branch of the step its run is on ({@link onStepBranch}), over the runs `entries`. The same list when none changed. PURE. */
export function onStepBranches(blockers: readonly Blocker[], entries: readonly Entry[]): readonly Blocker[] {
  const moved = blockers.map((blocker) => onStepBranch(blocker, entries));
  return moved.some((blocker, at) => blocker !== blockers[at]) ? moved : blockers;
}

/**
 * The blocker `blocker` as the board stacks on it, over the runs `entries`: when its run is between plan steps, the branch that run works on now, with no head, since the head the board read is the earlier branch's. Any other blocker as it is. PURE.
 */
function onStepBranch(blocker: Blocker, entries: readonly Entry[]): Blocker {
  const run = runOfBlocker(blocker, entries);
  const branch = run === undefined || stepBetweenOf(run) === null ? undefined : run.ticket.branch;
  return branch === undefined || branch === blocker.branch ? blocker : { ...withoutKeys(blocker, "head"), branch };
}
