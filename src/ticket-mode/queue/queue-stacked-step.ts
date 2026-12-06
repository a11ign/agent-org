// @ts-check
import { isParked, repoOf, repoOfPull } from "../board-view/pull-status-and-notes.ts";
import { afterPartialMerge, stepNamed, type MergedStep, type PlanStep, type StepBase } from "../board-view/plan-steps.ts";
import { isStackedOnOpenStep, stepPaused } from "../board-view/step-stack.ts";
import { openPulls, pullsOf, type PullHead, type ViewBlocker, type ViewEntry } from "../board-view/view-types-and-filters.ts";
import { stackBlockersOf, waitEndsIn } from "../board-view/waits-on.ts";
import { withoutKeys } from "../../lib/without-keys.ts";
import { find, replace, reviewRound, SETTLED, type Entry, type Queue } from "./queue-entries-and-outcomes.ts";
import { roundsLeft } from "./queue-round-cap.ts";
import { logEvent, shortReason } from "./run-log.ts";

export { stepPaused };

/** A finished run's next step, stacked on the run's open pull request: the run, the step it finished (with `open`), and the base the next step is built on. */
export type StackedStep = Readonly<{ entry: Entry; step: MergedStep; base: StepBase }>;

/** What a stackable run's pull request gives the step above it: its address, its repository and the commit it is at. */
type GreenPull = Readonly<{ url: string; repo: string; head: string }>;

/**
 * The finished runs whose next plan step the board queues on their open pull request (A11-557), instead of waiting for it to merge (`queue-next-step.ts`): declared partial with a named step below the plan's last (`step N of M`, the outcome's own
 * words, since the pull request has not merged to read its body), not parked, with the tracker not done with the ticket, and one pull request, open in the repository the run is planned for, green at the head the board read and not waiting on
 * changes it asked for. A STACK IS AT MOST TWO DEEP, to bound the rework when the pull request below changes: a run that is itself stacked on an open step is not selected until that step ends ({@link recordStepEnded}), and neither is one whose own
 * pull request is built on a blocker's open pull request. Each is paired with the step it finished, `open`, and the base the next step is built on, over `queue`. PURE.
 */
export function stackedStepRuns(queue: Queue): StackedStep[] {
  return queue.entries.flatMap((entry) => {
    const found = isStackedOnBlocker(entry, queue.entries) ? null : stackableStep(entry);
    return found === null ? [] : [{ entry, ...found }];
  });
}

/** What {@link stackedStepRuns} makes of the run `entry`, or null when it is not stackable. PURE. */
function stackableStep(entry: Entry): Pick<StackedStep, "step" | "base"> | null {
  const named = finishedStepOf(entry);
  const pull = named === null ? null : greenPullOf(entry);
  if (named === null || pull === null || entry.ticket.branch === undefined) return null;
  const { url, repo, head } = pull;
  return { step: { step: named.step, of: named.of, prs: [url], open: true }, base: { step: named.step, repo, url, branch: entry.ticket.branch, head } };
}

/** Whether the run `entry` is a finished run that may still queue a step above it: not parked, not done in the tracker, and not itself stacked on an open step. */
const canQueueAbove = (entry: Entry): boolean => entry.phase === "finished" && !isStackedOnOpenStep(entry) && !isSettled(entry);

/** Whether a person or the tracker has the run `entry` already: it is parked on a question, or its ticket is completed or canceled. */
const isSettled = (entry: Entry): boolean => isParked(entry) || SETTLED.has(entry.trackerState ?? "");

/**
 * The step the finished run `entry` declared, when the board queues the step after it: the run declared `step N of M` with N below M, and the board's own count agrees that N + 1 is next. Null for any other. PURE.
 */
function finishedStepOf(entry: Entry): PlanStep | null {
  const { partial = "" } = entry;
  const named = stepNamed(partial);
  if (named === null || named.step >= named.of || !canQueueAbove(entry)) return null;
  const after = afterPartialMerge(partial, entry.steps ?? [], entry.planSteps);
  return "next" in after && after.next.counted !== true && after.next.step === named.step + 1 ? named : null;
}

/** The pull request of the run `entry` that the next step is built on, or null: its one pull request, open in the repository the plan names, green at the head the board read. PURE. */
function greenPullOf(entry: Entry): GreenPull | null {
  const [only] = openPulls(entry);
  if (only === undefined || !isOnlyPullInRepo(entry, only.url)) return null;
  const head = entry.pullHeads?.[only.url];
  return isGreen(head) ? { url: only.url, repo: only.repo, head: head.head } : null;
}

/** Whether `url` is the one pull request the run `entry` has, and it is in the repository the run is planned for. */
const isOnlyPullInRepo = (entry: Entry, url: string): boolean => pullsOf(entry).length === 1 && repoOf(entry) !== null && repoOfPull(url) === repoOf(entry);

/** Whether no check is named in `checks`, the checks of one kind a pull request's head was read with. */
const isNone = (checks: readonly string[] | undefined): boolean => (checks ?? []).length === 0;

/** Whether a pull request is green at the head the board read, `head`: its required checks have none red and none pending, and no review asks for changes. A head not read yet is not green, so nothing starts on it. */
const isGreen = (head: PullHead | undefined): head is PullHead => head !== undefined && isNone(head.red) && isNone(head.pending) && head.review !== "changes-requested";

/**
 * Whether the run `entry`'s own pull request is built on a blocker's or an overlapping run's branch whose pull request is still open, over `entries`: a step stacked on it too would make a stack three deep, which the board does not build. A base the run
 * recorded that is no longer on the queue holds nothing. PURE.
 */
function isStackedOnBlocker(entry: ViewEntry, entries: readonly ViewEntry[]): boolean {
  return stackBlockersOf(entry, entries).some((blocker) => holdsOpenPull(blocker) && isBaseOnQueue(blocker.key, entry, entries));
}

/** Whether the blocker `blocker` has a branch to build on and a pull request that is still open. */
const holdsOpenPull = (blocker: ViewBlocker): boolean => blocker.branch !== undefined && !waitEndsIn(blocker.state) && Object.values(blocker.pulls ?? {}).includes("open");

/** Whether the base `key` of the run `entry` can still hold it: it is a listed blocker, or the run it overlaps, which is still on `entries`. */
const isBaseOnQueue = (key: string, entry: ViewEntry, entries: readonly ViewEntry[]): boolean => key !== entry.overlapStack?.key || entries.some((other) => other.ticket.key === key);

/**
 * Record that the pull request `key`'s run is stacked on ended, `merged` or `closed`: the run's `stepBase` keeps its branch, which the run's own pull request is moved off, and no longer counts toward the stack's depth; the step it finished
 * is not open any more once it merged. A QUEUED run whose base merged before it started (one a retry queued again has started: its worktree is on its own branch) is no stacked run any more: it is the next step queued after a merge, which works on the earlier step's branch as `queue-next-step.ts` made it. A run with no
 * step base, or one that ended already, is left as it is. Returns `queue` with the change, for the run `key` and the way the base `ended`. PURE.
 */
export const recordStepEnded = (queue: Queue, key: string, ended: "merged" | "closed"): Queue =>
  replace(queue, key, (entry) => (entry.stepBase === undefined || entry.stepBase.ended !== undefined ? entry : stepEnded(entry, entry.stepBase, ended)));

/** The run `entry` once its base `base` ended, `ended`: unwound to the sequential next step when it is queued and the base merged, else keeping the base marked ended. PURE. */
function stepEnded(entry: Entry, base: StepBase, ended: "merged" | "closed"): Entry {
  const closing = withSteps(entry, ended === "merged" ? entry.steps?.map((step) => (step.prs.includes(base.url) ? withoutKeys(step, "open") : step)) : entry.steps);
  return entry.phase === "queued" && ended === "merged" && base.started !== true
    ? { ...withoutKeys(closing, "stepBase"), ticket: { ...entry.ticket, branch: base.branch } }
    : { ...closing, stepBase: { ...base, ended } };
}

/** The run `entry` with its record of `steps`, when it has one. */
const withSteps = (entry: Entry, steps: readonly MergedStep[] | undefined): Entry => (steps === undefined ? entry : { ...entry, steps });

/**
 * Record what the sweep read of the review of the pull request the run `key` is stacked on (A11-557): `head`, the commit it has changes requested at, or null when it has none there. The run is paused while one is recorded ({@link stepPaused}). A head read again keeps what
 * the board did about it (`answered`), so one head is answered once; a new head is a new review. A run with no step base, or one whose base ended, is left as it is. Returns `queue` with the change, and the same `queue` when nothing changed. PURE.
 */
export function recordStepReview(queue: Queue, key: string, head: string | null): Queue {
  const base = find(queue, key)?.stepBase;
  if (base === undefined || base.ended !== undefined || (base.changesRequested?.head ?? null) === head) return queue;
  return replace(queue, key, (entry) => ({ ...entry, stepBase: head === null ? withoutKeys(base, "changesRequested") : { ...base, changesRequested: { head } } }));
}

/**
 * The round that answers the review of the step below the queued step `key` at `now` (A11-557), ahead of the step: its entry in `queue` is replaced by a review round over the lower pull request, on the lower step's branch, and the step it was queued for waits in `afterRound` until the
 * round has pushed (`restoreAfterRound`), marked as answered at that head. The round counts as one of the board's own, and logs a `round` of cause `feedback`. A step that has started, or that holds a worker, is not given one: its worktree is on its own branch, which the round
 * would have to leave. It waits, paused. The queue as it was for a run that may not take one. PURE.
 */
export function answerStepReview(queue: Queue, key: string, now: number): Queue {
  const entry = find(queue, key);
  const below = entry === undefined ? null : unansweredBelow(entry);
  if (entry === undefined || below === null) return queue;
  const { base, head } = below;
  const feedback = `Changes were requested on step ${base.step}'s pull request ${base.url} at ${head}. Answer them on step ${base.step}'s branch ${base.branch}, and push there; step ${base.step + 1} waits until you have.`;
  const held: Entry = { ...entry, stepBase: { ...base, changesRequested: { head, answered: true } } };
  const round: Entry = { ...onStepBelow(reviewRound(entry, [{ repo: base.repo, url: base.url }], now), base), feedback, rounds: (entry.rounds ?? 0) + 1, afterRound: held };
  return logEvent({ ...queue, entries: [...queue.entries.filter((other) => other.ticket.key !== key), round] }, key, now, { kind: "round", cause: "feedback", reason: shortReason(feedback) });
}

/** The review of the step below that the board may start a round for on the run `entry`, with the step base it is on: it is not answered at its head, and the run is a step queued and not started, with no worker, and a round of the board's own left. Null for any other. PURE. */
function unansweredBelow(entry: Entry): Readonly<{ base: StepBase; head: string }> | null {
  const { stepBase: base } = entry;
  const review = base?.changesRequested;
  if (base === undefined || review === undefined || review.answered === true) return null;
  return stepPaused(entry) && isQueuedUnstarted(entry, base) && roundsLeft(entry) ? { base, head: review.head } : null;
}

/** Whether the run `entry`, stacked on `base`, is a step that is queued and not started: no round, talk session or held round, no worker, and its ticket not finished by the tracker. */
const isQueuedUnstarted = (entry: Entry, base: StepBase): boolean =>
  entry.phase === "queued" && base.started !== true && !SETTLED.has(entry.trackerState ?? "") && isOnNoRound(entry);

/** Whether the run `entry` is in no round: it answers no review, is no talk session, holds no round back and has no workspace. */
const isOnNoRound = (entry: Entry): boolean => entry.review === undefined && entry.talk !== true && entry.afterRound === undefined && entry.workspace === undefined;

/**
 * The review round `round` of a step stacked on the step before it, `base`, moved onto that step: it works on step N's branch and is stacked on nothing, since the pull request it answers is the one below. The worktree it finds there is the lower step's, which no step
 * above it has made a branch in (a step that has started is not moved, {@link unansweredBelow}). PURE.
 */
export const onStepBelow = (round: Entry, base: StepBase): Entry => ({ ...withoutKeys(round, "stepBase"), ticket: { ...round.ticket, branch: base.branch } });

/** Whether `round` is a round of the step stacked on `stashed`'s base: it worked on that step's branch, and `stashed`, the step it held back, is still stacked on it. PURE. */
export const isRoundBelow = (round: Entry, stashed: Entry): boolean => stashed.stepBase !== undefined && round.ticket.branch === stashed.stepBase.branch && round.stepBase === undefined;
