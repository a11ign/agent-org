// @ts-check
import { currentStepOf } from "./plan-steps.ts";
import { parsePull } from "./pull-url.ts";
import { isStackedOnOpenStep } from "./step-stack.ts";
import { openPulls, type ViewBlocker, type ViewEntry } from "./view-types-and-filters.ts";
import { stackBlockersOf, waitEndsIn } from "./waits-on.ts";

/**
 * What the card says of a queued run held back by its blocker `blocker` that has a pull request or a pushed branch to build on, over the runs `entries` (A11-557), or null when the depth of the stack is not what holds it. A TICKET CHAINED ON A BLOCKER BETWEEN PLAN
 * STEPS does not wait for the blocker to be done: it stacks on the branch of the step the blocker is on, as on any blocker with a branch to build on. A blocker that is itself stacked on an unmerged pull request would make the stack three deep:
 * `Waits for A11-523's stack to shorten: a stack is at most 2 deep`. Like the rest of `board-view/`, this is sent to the browser as one script. PURE.
 */
export const stackDepthWait = (blocker: ViewBlocker, entries: readonly ViewEntry[]): string | null =>
  isStackFullAt(blocker, entries) ? `Waits for ${blocker.key}'s stack to shorten: a stack is at most 2 deep` : null;

/**
 * What the card says of a queued run held back by its blocker `blocker` that has no pull request or pushed branch to build on, over the runs `entries` (A11-557), or null when the blocker is not between plan steps: `Waits for A11-523 to push step 12's branch`, in place of
 * the `(queued)` that says nothing of what ends the wait. PURE.
 */
export function pushStepWait(blocker: ViewBlocker, entries: readonly ViewEntry[]): string | null {
  const step = blockerStepOf(blocker, entries);
  return step !== null && blocker.branch !== undefined ? `Waits for ${blocker.key} to push step ${step}'s branch` : null;
}

/** The open pull request of `blocker` in the repository `repo`, or null when it has none there. PURE. */
export const openPullIn = (blocker: ViewBlocker, repo: string): string | null =>
  Object.entries(blocker.pulls ?? {}).find(([pull, state]) => state === "open" && parsePull(pull)?.repo === repo)?.[0] ?? null;

/** The plan step the run of the blocker `blocker` is between steps for, over the runs `entries` (see {@link stepBetweenOf}), or null when the blocker has no run on the queue or it is not between steps. PURE. */
export function blockerStepOf(blocker: ViewBlocker, entries: readonly ViewEntry[]): number | null {
  const run = runOfBlocker(blocker, entries);
  return run === undefined ? null : stepBetweenOf(run);
}

/** The run of the ticket `blocker` names, over the runs `entries`, or undefined when the ticket has none on the queue. PURE. */
export const runOfBlocker = <Run extends ViewEntry>(blocker: ViewBlocker, entries: readonly Run[]): Run | undefined => entries.find((entry) => entry.ticket.key === blocker.key);

/**
 * The plan step the run `run` is between steps for, or null when it is not between steps: earlier steps of its plan are recorded (`steps`), and the step it is on is not past the plan's last. A finished run is on its step only while its own pull request is
 * open: one whose pull requests merged is replaced by the run of the next step in the same sweep. PURE.
 */
export function stepBetweenOf(run: ViewEntry): number | null {
  const { steps = [] } = run;
  const last = steps.at(-1);
  const step = last === undefined ? null : currentStepOf(run);
  if (last === undefined || step === null || step > last.of) return null;
  return run.phase === "finished" && openPulls(run).length === 0 ? null : step;
}

/** Whether a stack on the blocker `blocker` would be three deep, over the runs `entries`: its run on the queue is stacked on an unmerged pull request ({@link isStacked}). A blocker with no run on the queue is not stacked. PURE. */
export function isStackFullAt(blocker: ViewBlocker, entries: readonly ViewEntry[]): boolean {
  const run = runOfBlocker(blocker, entries);
  return run !== undefined && isStacked(run, entries);
}

/** Whether the run `run` is stacked on an unmerged pull request, over the runs `entries`: on the open step before it, or on a blocker's open pull request. PURE. */
const isStacked = (run: ViewEntry, entries: readonly ViewEntry[]): boolean => isStackedOnOpenStep(run) || isStackedOnBlocker(run, entries);

/**
 * Whether the run `entry`'s own pull request is built on a blocker's or an overlapping run's branch whose pull request is still open, over the runs `entries`: a run stacked on it too would make a stack three deep, which the board does not build. A base the run
 * recorded that is no longer on the queue holds nothing. PURE.
 */
export const isStackedOnBlocker = (entry: ViewEntry, entries: readonly ViewEntry[]): boolean =>
  stackBlockersOf(entry, entries).some((blocker) => holdsOpenPull(blocker) && isBaseOnQueue(blocker.key, entry, entries));

/** Whether the blocker `blocker` has a pull request that is still open and a branch to build on. */
const holdsOpenPull = (blocker: ViewBlocker): boolean => blocker.branch !== undefined && !waitEndsIn(blocker.state) && Object.values(blocker.pulls ?? {}).includes("open");

/** Whether the base `key` of the run `entry` can still hold it: it is a listed blocker, or the run it overlaps, which is still on `entries`. */
const isBaseOnQueue = (key: string, entry: ViewEntry, entries: readonly ViewEntry[]): boolean => key !== entry.overlapStack?.key || entries.some((other) => other.ticket.key === key);
