// @ts-check
import { attemptAsync, messageOf } from "../lib/attempt.ts";
import { pullLabel } from "./board-view/pull-label.ts";
import type { MergedStep, StepBase } from "./board-view/plan-steps.ts";
import type { PoolContext } from "./pool-context.ts";
import { log, update } from "./pool-state.ts";
import { nextStepRuns, queueNextStep } from "./queue/queue-next-step.ts";
import { recordStepBranches } from "./queue/queue-step-branches.ts";
import { answerStepReview, recordStepEnded, recordStepReview, stackedStepRuns, type StackedStep } from "./queue/queue-stacked-step.ts";
import { pullHeadsOf } from "./pool-settle.ts";
import { readFeedbackOf } from "./read-feedback.ts";

/** A run's ticket key, and the open pull request of the step before it that the run is stacked on. */
type StackedOn = Readonly<{ key: string; base: StepBase }>;

/** What a read of a pull request's state ends a stack with: `MERGED` or `CLOSED`, as the code host names them. */
const ENDS: Readonly<Record<string, "merged" | "closed">> = { MERGED: "merged", CLOSED: "closed" };

/**
 * Queue the next plan step of each run, when its partial pull requests merged (A11-168) or, while they are still in review, when they are open with green checks and the step stacks on them (A11-557). First the runs stacked on the open pull request of the step
 * before them are told when it ended, so a step that is not started yet and a stack that is two deep read what is true now. Last, the blockers of each queued run are put on the branch of the step their run is on now, which a step queued above moves
 * (`recordStepBranches`, A11-557). Run on every sweep of the pool `ctx`.
 */
export async function queueSteps(ctx: PoolContext): Promise<void> {
  await settleStepBases(ctx);
  answerStepReviews(ctx);
  queueNextSteps(ctx);
  queueStackedSteps(ctx);
  const queue = ctx.store.get();
  const recorded = recordStepBranches(queue);
  if (recorded !== queue) ctx.store.set(recorded);
}

/**
 * Queue the next plan step of each run whose partial pull requests merged (A11-168): the finished entry is replaced by a queued one on the same plan, which starts like any
 * queued run, with the slot cap, its blockers and the overlap wait applying. Run on every sweep of the pool `ctx`, ahead of `completeMerged`, which leaves a partial run's ticket open
 * and so would have left the run on the board as finished. A run with no next step to queue is left finished, and the board says why on its card.
 */
function queueNextSteps(ctx: PoolContext): void {
  for (const { entry, step } of nextStepRuns(ctx.store.get())) queueMergedStep(ctx, entry.ticket.key, step);
}

/** Queue the step after `step`, which merged, for the run `key` in the pool `ctx`, and say so in the log. */
function queueMergedStep(ctx: PoolContext, key: string, step: MergedStep): void {
  update(ctx, (queue) => queueNextStep(queue, key, step, ctx.now()));
  const counted = step.counted ? `the Partial line named no step; counted as step ${step.step} of ${step.of}; ` : `step ${step.step} of ${step.of} merged; `;
  log(`${key}: ${counted}step ${step.step + 1} queued`);
}

/**
 * STACK INSTEAD OF WAIT (A11-557): queue the next plan step of each finished run whose pull request is open with green checks, without waiting for it to merge. The step is queued on that pull request, as a run stacked on a blocker's branch is, and its own
 * pull request is moved to the default branch when the one below merges (`retargetStacked`). A step stacked on an open step queues none, so a stack is at most two deep. Run on every sweep of `ctx`, beside `nextStepRuns`.
 */
function queueStackedSteps(ctx: PoolContext): void {
  for (const stacked of stackedStepRuns(ctx.store.get())) queueStackedStep(ctx, stacked);
}

/** Queue the step after the one the finished run `entry` finished, `step`, on its open pull request `base`, in the pool `ctx`, and say so in the log. */
function queueStackedStep(ctx: PoolContext, { entry, step, base }: StackedStep): void {
  update(ctx, (queue) => queueNextStep(queue, entry.ticket.key, step, ctx.now(), base));
  log(`${entry.ticket.key}: step ${step.step} of ${step.of} is open at ${pullLabel(base.url)} with green checks; step ${step.step + 1} queued on its branch ${base.branch}`);
}

/**
 * Tell each run stacked on the open pull request of the step before it when that pull request merged or closed, which the run's own entry cannot read: the earlier step's finished run was replaced by this one. While it is open, read its review, which pauses the run
 * when it asks for changes (A11-557). A pull request the code host does not answer for stays as it is, and the next sweep of `ctx` asks again. Read one at a time, since a run has one base and a ticket's stack is two deep.
 */
async function settleStepBases(ctx: PoolContext): Promise<void> {
  for (const { ticket, stepBase } of ctx.store.get().entries) {
    if (stepBase?.ended === undefined && stepBase !== undefined) await settleStepBase(ctx, { key: ticket.key, base: stepBase });
  }
}

/** Read the state of the pull request `stacked` is built on, in the pool `ctx`, and record that it ended when it did. */
async function settleStepBase(ctx: PoolContext, stacked: StackedOn): Promise<void> {
  const read = await attemptAsync(() => ctx.codeHost.readPullState(stacked.base.url));
  if (!read.ok) return sayUnread(ctx, stacked, read.error);
  const ended = ENDS[read.value ?? ""];
  if (ended !== undefined) endStep(ctx, stacked, ended);
  else if (read.value !== null) await settleStepReview(ctx, stacked);
}

/**
 * Read the review of the open pull request `stacked` is built on, and record the head it has changes requested at, or that it has none (A11-557). A feedback the code host does not answer for, or an account of the workers' that cannot be read, leaves the record as it is, and the next sweep of `ctx` asks again:
 * a step is paused only by a review the board read. A host that says nothing of the review (no verdict, no decision) leaves the record as it is: it neither lifts the pause nor forgets which head was answered.
 */
async function settleStepReview(ctx: PoolContext, stacked: StackedOn): Promise<void> {
  const self = ctx.ownLogin.value ?? await ctx.ownLogin.readOnce(ctx.codeHost);
  if (self === null) return;
  const read = await attemptAsync(() => readFeedbackOf(ctx, stacked.base.url, self));
  if (!read.ok || read.value === null) return;
  const { review, head } = pullHeadsOf([{ url: stacked.base.url, read: read.value }])[stacked.base.url] ?? {};
  if (review === undefined || head === undefined) return;
  const queue = ctx.store.get();
  const recorded = recordStepReview(queue, stacked.key, review === "changes-requested" ? head : null);
  if (recorded !== queue) ctx.store.set(recorded);
}

/**
 * Start the round that answers the review of the step below each queued step that is paused by it (A11-557), ahead of the step: a lower pull request that asks for changes is answered by a round on its own branch, which is not the step above's to answer. Run on every sweep of `ctx`.
 * A pass of the pool that is filling slots holds the queue's entries from before, so nothing is replaced under it: the next sweep decides again.
 */
function answerStepReviews(ctx: PoolContext): void {
  if (ctx.tickState.busy) return;
  for (const { ticket, stepBase } of ctx.store.get().entries) {
    if (stepBase?.changesRequested !== undefined) answerReviewBelow(ctx, { key: ticket.key, base: stepBase });
  }
}

/** Start the round that answers the review of the pull request `stacked` is built on, in the pool `ctx`, when the run may take one, and say so in the log. */
function answerReviewBelow(ctx: PoolContext, stacked: StackedOn): void {
  const queue = ctx.store.get();
  const answered = answerStepReview(queue, stacked.key, ctx.now());
  if (answered === queue) return;
  ctx.store.set(answered);
  log(`${stacked.key}: ${pullLabel(stacked.base.url)}, which step ${stacked.base.step + 1} is stacked on, has changes requested; a round answers them on ${stacked.base.branch} before step ${stacked.base.step + 1} starts`);
}

/** Say in the log of `ctx`, once for each run and reason, that the pull request `stacked` is built on could not be read, with `error`. */
function sayUnread(ctx: PoolContext, stacked: StackedOn, error: unknown): void {
  const said = `${stacked.key}: the state of ${pullLabel(stacked.base.url)}, which step ${stacked.base.step + 1} is stacked on, could not be read: ${messageOf(error)}`;
  if (ctx.recordSaid.has(said)) return;
  ctx.recordSaid.add(said);
  log(`${said}; the next sweep asks again`);
}

/** Record in the pool `ctx` that the pull request `stacked` is built on `ended`, and say so in the log. */
function endStep(ctx: PoolContext, stacked: StackedOn, ended: "merged" | "closed"): void {
  update(ctx, (queue) => recordStepEnded(queue, stacked.key, ended));
  log(`${stacked.key}: ${pullLabel(stacked.base.url)}, which step ${stacked.base.step + 1} is stacked on, ${ended === "merged" ? "merged" : "was closed without merging"}`);
}
