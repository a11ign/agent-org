// @ts-check
import { pullNumberOf, stepNamed, type StepBase } from "./plan-steps.ts";
import type { ViewEntry } from "./view-types-and-filters.ts";

/** The name a step base goes by where a stack's base is named by a key: the ticket `ticket`'s, and the step `base` finished (`A11-557-step-1`), which is no ticket on the board. PURE. */
export const stepBaseKey = (ticket: string, base: StepBase): string => `${ticket}-step-${base.step}`;

/**
 * Whether the run `entry` is stacked on a step whose pull request has neither merged nor closed (A11-557). The board queues the next plan step as soon as the step before it has its pull request open with green checks, instead of waiting for the merge,
 * and builds it on that pull request's branch (`Entry.stepBase`). A STACK IS AT MOST TWO DEEP: a run stacked on an open step queues no further step until that step ends. PURE. Like the rest of `board-view/`, this is sent to the browser as one script.
 */
export const isStackedOnOpenStep = (entry: Pick<ViewEntry, "stepBase">): boolean => entry.stepBase !== undefined && entry.stepBase.ended === undefined;

/** Whether the finished run `entry` waits for the step it is stacked on to end, before its own next step may be queued. */
const isWaitingOnStep = (entry: Pick<ViewEntry, "phase" | "stepBase" | "trackerState">): boolean =>
  entry.phase === "finished" && entry.trackerState !== "completed" && isStackedOnOpenStep(entry);

/**
 * What the card says of the finished run `entry` when it is stacked on an open step and has a step after it, which waits: `Step 3 waits for step 1 (#12) to merge: a stack is at most 2 deep`. Null for any other run, or once the step it is stacked on ended. PURE.
 */
export function stackDepthLine(entry: Pick<ViewEntry, "phase" | "partial" | "stepBase" | "trackerState">): string | null {
  const { partial, stepBase } = entry;
  const named = partial === undefined ? null : stepNamed(partial);
  if (named === null || stepBase === undefined || !isWaitingOnStep(entry)) return null;
  return named.step >= named.of ? null : `Step ${named.step + 1} waits for step ${stepBase.step} (${pullNumberOf(stepBase.url)}) to merge: a stack is at most 2 deep`;
}

/**
 * Whether the run `entry` is paused by the step it is stacked on (A11-557): that step's pull request reads changes requested at its head, so the run starts no round and no worker until the head no longer reads so. A worker already running is not stopped: the board
 * stops no running worker for a hold, so the pause is on the start of the next one. A run whose base ended is held by nothing. PURE.
 */
export const stepPaused = (entry: Pick<ViewEntry, "stepBase">): boolean => isStackedOnOpenStep(entry) && entry.stepBase?.changesRequested !== undefined;

/** Whether the tracker finished the ticket of `entry`: no round or worker comes for it, so nothing is paused. */
const isSettledInTracker = (entry: Pick<ViewEntry, "trackerState">): boolean => entry.trackerState === "completed" || entry.trackerState === "canceled" || entry.trackerState === "duplicate";

/**
 * What the card says of the run `entry` when it is paused by the step below it, `Paused: step 1 (#811) has changes requested`, or null for a run that is not (see {@link stepPaused}). Said of a queued run, which waits to start, and of a finished one, whose next round waits; a run that is
 * running is not paused, so its card says nothing of it. PURE.
 */
export function stepPausedLine(entry: Pick<ViewEntry, "phase" | "stepBase" | "trackerState">): string | null {
  const { stepBase } = entry;
  const isLive = entry.phase === "queued" || (entry.phase === "finished" && !isSettledInTracker(entry));
  if (stepBase === undefined || !isLive || !stepPaused(entry)) return null;
  return `Paused: step ${stepBase.step} (${pullNumberOf(stepBase.url)}) has changes requested`;
}
