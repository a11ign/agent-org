// @ts-check
// module: ending a run -- how it ended and what that does to its ticket, its plan, its proposed edit, and its ticket's state

import { readEach } from "./pool-reads.ts";
import { clearMove, type Entry, replace, retry, type Outcome, type ProposedEdit, type Queue, type WorkingOutcome, type WrittenOutcome } from "./queue/queue-entries-and-outcomes.ts";
import { type PlannedAgainst, recordStampedPlan } from "./queue/queue-ticket-text.ts";
import { join } from "node:path";
import { forgetRun, isPlanning, log, messageOf, runMembers, runPlace, sameRun, update, updateEach } from "./pool-state.ts";
import { FINDINGS_RETRIED_FILE, ORDER_FILE, OUTCOME_FILE, PLAN_DIR, QUESTION_FILE } from "./worker-files.ts";
import { ATTACH_TRIES, ATTACH_WAITS_MS, isTransient, MS_PER_SECOND } from "./attach-retry.ts";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { findingsMiss, findingsRefusal, retriedUrls } from "./blocker-findings-check.ts";
import { accountRefusal, closedWorkOf, type KeptClosedWork } from "./closed-work-account.ts";
import { CLAIMS_GIVEN_FILE, CLAIMS_RETRIED_FILE, folderClaimMisses, folderClaimRefusal, folderClaimRetriedRefusal, type HeldClaim, parseClaimsGiven, planClaimPaths } from "./path-claims.ts";
import { type PlanStamp, stampedPlan, urlsNamedIn } from "./plan-stamp.ts";
import { descriptionHash, ticketReadOf, type TicketRead } from "./ticket-read.ts";
import { type Move, plannedMoves, withMoves } from "./after-merge-move.ts";
import { afterMergeChecksRefusal } from "./after-merge/plan-section.ts";
import { type FormatRefusal, formatRefusalOf, ofAfterMerge, pastSendBacks, sendBack, sendBacksLeft, toSendBack } from "./pool-plan-send-back.ts";
import { dateOf } from "./pool-answer.ts";
import { recordAnswer } from "./queue/queue-answer.ts";
import { blockersOfPlan, writePlanBlockers } from "./pool-plan-blockers.ts";
import { recordPlanBlockers } from "./queue/queue-plan-blockers.ts";
import { batchPlanDone, finish, noteWorking, park, planDone, recordPullFiles, recordPullStates, unpark } from "./queue/queue-transitions.ts";
import { doneComment, outcomeWritten, resultComment, parseOutcome, PLAN_FILE_BYTES, QUESTION_CHARS } from "./pool-outcome.ts";
import { toolPinOf } from "./pool-pin.ts";
import { writtenStep } from "./outcome.ts";
import { escalationItem, escalationReason, questionEscalation, questionText } from "./escalation.ts";
import { mayAnswer } from "./auto-answer.ts";
import { answerBeforeParking } from "./pool-auto-answer.ts";
import { type RefusedOutcome, sendBackBeforeParking } from "./pool-outcome-send-back.ts";
import { isRetryableWrite, WRITE_GIVE_UP_MS, WRITE_RETRY_NOTE, writeWait } from "./result-write-retry.ts";
import { logEvent, logHas, shortReason, type TrackerWriteStep } from "./queue/run-log.ts";
import { recordCurrentStep } from "./queue/queue-run-detail.ts";
import { recordOutcomeBlocks, recordOutcomeHeads } from "./queue/queue-pull-heads.ts";
import { clearPartial } from "./queue/queue-next-step.ts";
import { type Ticket } from "./source.ts";
import { ticketDir } from "./ticket-paths.ts";
import { missingBehaviour } from "./open-decisions.ts";
import { statesConflict, ticketDecisionsDefect } from "./plan-ticket-decisions.ts";
import { closeWorkspaceLater } from "./pool-close.ts";
import { freshAgentOnce } from "./pool-fresh-agent.ts";
import { copyRefusedPlan, freshPlannerLeft, replanOnce, requeueFreshPlanner } from "./pool-replan-once.ts";
import { cloneRefusal, mergeWaits, type Order, parseOrder, unknownRepos } from "./batch-order.ts";
import { CONCLUDED, HANDED_BACK, RESULT_KINDS, pullsOf, type PullHead } from "./board-view/view-types-and-filters.ts";
import { findTranscript } from "./pool-transcripts.ts";
import { readTurns } from "./outcomes/round-tokens.ts";
import { type RoundEnd, roundEndsOf } from "./outcomes/round-end.ts";
import type { OutcomeRun } from "./outcomes/outcome-record.ts";
import { appendOutcomeSaying } from "./outcomes/append-record.ts";
import { isParked } from "./board-view/pull-status-and-notes.ts";
import { stepNamed } from "./board-view/plan-steps.ts";
import { HERDR_CALL_MS, herdrRefusal } from "./pool-herdr.ts";
import { reroute } from "./queue/queue-reroute.ts";
import { cloneOnDemand, cloneOrNull, movable, organisationOf, wrongRepoTarget } from "./pool-org-repos.ts";
import { namedIn } from "./org-repos.ts";
import { checkoutsOf, checkPush, claimsLostPush, isWorkersOwnRun, reasonWithGitError, wakeWorker } from "./pool-push-check.ts";
import { type PoolContext } from "./pool-context.ts";
import { readFeedbackOf } from "./read-feedback.ts";
import { recordPlannerDecision, recordWorkerRoundEnded, settlePlannerRound } from "./pool-standoff.ts";
import { recordCapDecision, settleCapRound } from "./pool-cap.ts";
import { isCapPlanner } from "./queue/queue-cap.ts";
import { recordCycleDecision, settleCycleRound } from "./pool-cycle.ts";
import { planFiles as downloadPlanFiles } from "./pool-ticket-text.ts";
import type { PullFeedback } from "../plugins/contracts/code-host.ts";
import type { PullState } from "./source.ts";
import { reviewAtHead, settleStep } from "./pr-state-machine.ts";
import { attemptAsync } from "../lib/attempt.ts";

export { reviewAtHead } from "./pr-state-machine.ts";

/**
 * A run wrote its outcome: `working` is recorded as its note and the run carries on, a planning run's plan is attached, a `done` completes its ticket,
 * a proposed edit is recorded with the ticket's text, and any other outcome ends the run. An outcome the board cannot end the run on goes back to its worker once ({@link refuseOnce}, A11-489): a kind it refused as it
 * read the file is routed there before the answerer, since the board's refusal is no question of the worker's.
 */
export function settle(ctx: PoolContext, entry: Entry, outcome: WrittenOutcome): void {
  recordWrittenStep(ctx, entry);
  if (outcome.kind === "working") return noteStillWorking(ctx, entry, outcome);
  if (outcome.kind === "needs-human" && outcome.refused !== undefined) return refuseOnce(ctx, entry, { refusal: outcome.refused });
  if (outcome.kind === "reviewed") {
    if (entry.review === undefined) return refuseOnce(ctx, entry, { refusal: "the worker wrote a reviewed outcome, but its run was not a review run" });
    // The planner's round for a run at the board's round cap decides what happens to the run, and attaches an amended plan, before it ends (A11-343).
    if (isCapPlanner(entry)) return void settleCapPlanner(ctx, entry).catch(settleFailed(entry));
    // The planner's round for a stand-off decides it, and attaches an amended plan, before it ends (A11-290); the worker's ends the stand-off's second route.
    if (entry.standoff?.stage === "planner") return void settleStandoffPlanner(ctx, entry).catch(settleFailed(entry));
    end(ctx, entry, { kind: "reviewed", prs: entry.review });
    if (entry.standoff?.stage === "worker") recordWorkerRoundEnded(ctx, entry.ticket.key);
    return;
  }
  // The planner's round for a wait cycle puts back the run it replaced, with the blocker relation it broke, rather than attaching a plan (A11-497).
  if (outcome.kind === "planned" && entry.cycleRound !== undefined) return settleCyclePlanner(ctx, entry);
  // An edit is recorded with the ticket's text before the run ends, so a proposal without that text is read first; with it, the run settles.
  if ("edit" in outcome && outcome.edit !== undefined && outcome.edit.base === undefined) return void proposeEdit(ctx, entry, outcome, outcome.edit).catch(settleFailed(entry));
  const checkouts = claimsLostPush(outcome) && isWorkersOwnRun(ctx, entry) ? checkoutsOf(ctx, entry) : [];
  if (claimsLostPush(outcome) && checkouts.length > 0) return void settleLostPush(ctx, entry, outcome, checkouts).catch(settleFailed(entry));
  if (outcome.kind === "done") return void completeDone(ctx, entry, outcome).catch(settleFailed(entry));
  if (outcome.kind === "wrong-repo") return settleWrongRepo(ctx, entry, outcome);
  // A question already written down is answered before the run is parked for a person (A11-438); with the switch off, or a question it may not take, the run ends as it always has.
  if (mayAnswer(ctx.settings.autoAnswer, entry, outcome)) return void answerBeforeParking(ctx, entry, outcome, (current) => end(ctx, current, outcome)).catch(settleFailed(entry));
  if (outcome.kind !== "planned") return end(ctx, entry, outcome);
  if (!isPlanning(ctx, entry)) return refuseOnce(ctx, entry, { refusal: "the worker wrote a planned outcome, but its run was not a planning run" });
  // Nothing waits on the attach, so its own failure is caught here rather than left to stop the board.
  const attach = entry.batch === undefined ? attachPlan(ctx, entry) : attachBatch(ctx, entry);
  attach.catch((err) => log(`${entry.batch ?? entry.ticket.key}'s plan: ${messageOf(err)}`));
}

/**
 * A run's agent wrote `working`: its reason, and the job or declared events and time it waits on, become the run's latest note, for every ticket in the run, and the run carries on. The file's own
 * time says whether it is newer than the note recorded, so reading the same file on every tick changes nothing.
 */
function noteStillWorking(ctx: PoolContext, entry: Entry, { reason, waitingOn, waits, until }: WorkingOutcome): void {
  const { attachRetries, now, writeRetries } = ctx;
  // The agent is working again, so a plan attach or a result write waiting to be tried again belongs to an outcome it has replaced: its next outcome is written afresh, and the stall watch reads the run as it does any other.
  attachRetries.delete(runPlace(ctx, entry).name);
  writeRetries.delete(runPlace(ctx, entry).name);
  const path = join(runPlace(ctx, entry).dir, OUTCOME_FILE);
  const at = existsSync(path) ? statSync(path).mtimeMs : now();
  updateEach(ctx, runMembers(ctx, entry), (queue, member) => noteWorking(queue, member, reason, at, now(), { waitingOn, waits, until }));
}

/**
 * Record the plan step a live run's worker wrote as `currentStep` in its outcome file (A11-219), as written, without settling anything: it is read while the agent works and again when its outcome is settled. A file
 * the run was marked stale on is an earlier run's and says nothing of this one. Reading the same file again changes nothing.
 */
export function recordWrittenStep(ctx: PoolContext, entry: Entry): void {
  const { dir } = runPlace(ctx, entry);
  const path = join(dir, OUTCOME_FILE);
  try {
    if (!outcomeWritten(dir)) return;
    const step = writtenStep(readFileSync(path, "utf8"));
    if (step !== null) update(ctx, (queue) => recordCurrentStep(queue, entry.ticket.key, step));
  } catch {
    // A file that cannot be read says no step; the watch reads it for the run's end as it always did, and must not stop the pass for a step.
  }
}

/**
 * A run ended `wrong-repo` (A11-355). When it names a repository of the organisation, the board clones it if this machine has no clone, moves the run there and queues it again, with no person asked; any other `wrong-repo` ends as it
 * always did, handed to a person, in the same pass. Whatever goes wrong while the repository is cloned, the worker's own outcome is what the run ends on: it is never lost to a failure here. The run is held in `attaching` meanwhile, so a
 * tick that sees the same outcome file does not decide twice.
 */
function settleWrongRepo(ctx: PoolContext, entry: Entry, outcome: Extract<Outcome, { kind: "wrong-repo" }>): void {
  // A clone under way holds the run: a tick that sees the same outcome file meanwhile asks nothing of the code host again.
  if (ctx.attaching.has(runPlace(ctx, entry).name)) return;
  // A run the board may not move ends in this pass, as any other outcome does; the code host is asked, without holding the loop, only for one it may (A11-282).
  if (!movable(ctx, entry)) return end(ctx, entry, outcome);
  void whileHolding(ctx, entry, async () => {
    const target = await wrongRepoTarget(ctx, entry, outcome.where);
    // Stopped, or stopped and started again, while the code host listed or the clone ran: the person's last word stands, and a newer run is not touched.
    if (!sameRun(ctx, entry)) return;
    if (target === null) return end(ctx, entry, outcome);
    const repo = await cloneOrNull(ctx, target);
    if (!sameRun(ctx, entry)) return;
    if (repo === null) end(ctx, entry, outcome);
    else finishRun(ctx, entry, { outcome, movedTo: repo });
  }).catch(settleFailed(entry));
}

/** Runs `work` while the run holds its place in `attaching`, so a tick that sees the same outcome file meanwhile does not start it twice. Does nothing when the run is held already. */
async function whileHolding(ctx: PoolContext, entry: Entry, work: () => Promise<void>): Promise<void> {
  const { attaching } = ctx;
  const { name } = runPlace(ctx, entry);
  if (attaching.has(name)) return;
  attaching.add(name);
  try {
    await work();
  } finally {
    attaching.delete(name);
  }
}

/** The planner's round for a stand-off ended `reviewed` (A11-290): its decision is read, an amended plan is attached to the ticket first, and the decision is recorded on the run. */
const settleStandoffPlanner = (ctx: PoolContext, entry: Entry): Promise<void> =>
  settlePlannerOf(ctx, entry, { what: "the planner's round for a stand-off", decide: () => settlePlannerRound(ctx, entry, () => attachAmendedPlan(ctx, entry)), record: (key, decided) => recordPlannerDecision(ctx, key, decided) });

/**
 * A planner's round ended `reviewed`: `decide` reads its decision and attaches an amended plan first; the round then ends as any review round does, and `record` writes the decision on the run. A decision that cannot be taken (none written, or an amended plan
 * the board refuses or cannot attach) starts the same planner's round once more with a fresh agent (A11-490), and the second time ends the round for a person with `what` and the reason.
 */
async function settlePlannerOf<Decided>(ctx: PoolContext, entry: Entry, { what, decide, record }: Readonly<{
  what: string; decide: () => Promise<Readonly<{ decided: Decided } | { refused: string }>>; record: (key: string, decided: Decided) => void;
}>): Promise<void> {
  return whileHolding(ctx, entry, async () => {
    const settled = await decide();
    if (!sameRun(ctx, entry)) return;
    if ("refused" in settled) return endUndecided(ctx, entry, { what, refused: settled.refused });
    end(ctx, entry, { kind: "reviewed", prs: entry.review ?? [] });
    record(entry.ticket.key, settled.decided);
  });
}

/**
 * The planner's round `entry` (`what` names it) left no decision the board can take, for the reason `refused`: the same round starts once more with a fresh agent, told why (A11-490), and the second time it ends for a
 * person with `what` and the reason. `ctx` is the pool's.
 */
function endUndecided(ctx: PoolContext, entry: Entry, { what, refused }: Readonly<{ what: string; refused: string }>): void {
  if (!freshAgentOnce(ctx, entry, { site: "planner-no-decision", why: `${what} left no usable decision (${refused})` })) end(ctx, entry, { kind: "needs-human", reason: `${what}: ${refused}` });
}

/**
 * The planner's round for a run at the board's round cap ended `reviewed` (A11-343): its decision is read, an amended plan is attached first, and the decision is recorded on the run: one more round of the worker with the Decision, or a wait on a ticket. A
 * decision that cannot be taken ends the round with the reason: the board shows it as a failure, not as a question.
 */
const settleCapPlanner = (ctx: PoolContext, entry: Entry): Promise<void> =>
  settlePlannerOf(ctx, entry, { what: "the planner's round at the round cap", decide: () => settleCapRound(ctx, entry, () => attachAmendedPlan(ctx, entry)), record: (key, decided) => recordCapDecision(ctx, key, decided) });

/**
 * The planner's round for a wait cycle ended `planned` (A11-497): its decision is read, and its round ends as a planning run's does, with its workspace closed and its record written; the run it replaced goes back on the queue with the
 * blocker relation the planner broke. A decision that cannot be taken ends the round with the reason: the board shows it as a failure, as it does the round cap's, and a Retry puts back the run it replaced.
 */
function settleCyclePlanner(ctx: PoolContext, entry: Entry): void {
  const settled = settleCycleRound(ctx, entry);
  if ("refused" in settled) return end(ctx, entry, { kind: "needs-human", reason: `the planner's round for a wait cycle: ${settled.refused}` });
  const ends = roundEndsAt(ctx, entry, [entry], () => "planned");
  if (entry.workspace) closeWorkspaceLater(ctx, entry.workspace);
  forgetRun(ctx, runPlace(ctx, entry).name);
  appendOutcomes(ctx, ends);
  recordCycleDecision(ctx, entry.ticket.key, settled.decided).catch(settleFailed(entry));
}

/**
 * Attach the amended plan a stand-off's planner wrote in its plan folder (A11-290), through the checks and the stamp a planning run's plan gets, and read the plan back so the reviewer's next brief holds the amended decisions. Null once it is attached, else
 * the words that refuse it.
 */
async function attachAmendedPlan(ctx: PoolContext, entry: Entry): Promise<string | null> {
  const key = entry.ticket.key;
  const planDir = join(ticketDir(ctx.settings, key), PLAN_DIR);
  try {
    const refused = await attachFiles(ctx, key, planDir);
    if (refused !== null) return refused.outcome.reason;
  } catch (err) {
    return `the amended plan could not be attached (${messageOf(err)})`;
  }
  await readPlanBack(ctx, entry, planDir);
  return null;
}

/** The plan as the tracker holds it, downloaded again into the folder the reviewer's brief reads it from. A download that fails leaves the planner's own files there instead, which are what was attached. */
async function readPlanBack(ctx: PoolContext, entry: Entry, planDir: string): Promise<void> {
  const key = entry.ticket.key;
  try {
    const fresh = await ctx.source.read(key);
    await downloadPlanFiles(ctx, fresh ?? entry.ticket);
  } catch (err) {
    log(`${key}: the amended plan could not be downloaded again (${messageOf(err)}); the reviewer reads the files the planner wrote`);
    const pathsDir = join(ticketDir(ctx.settings, key), "paths");
    mkdirSync(pathsDir, { recursive: true });
    for (const name of readdirSync(planDir)) copyFileSync(join(planDir, name), join(pathsDir, name));
  }
}

/**
 * A worker handed back on lost push access (A11-346): the board pushes the run's branch itself before a person is asked. A push that works is logged and the worker is woken with "access is fine", so no card is raised; one that fails twice keeps the
 * card, with git's error after the worker's reason and in the log. A worker that herdr cannot reach is not told, and the card stands. Nothing is done while the run's last check is still under way.
 */
async function settleLostPush(ctx: PoolContext, entry: Entry, outcome: Extract<Outcome, { kind: "needs-human" }>, checkouts: readonly string[]): Promise<void> {
  const { attaching, now } = ctx;
  const key = entry.ticket.key;
  const { name } = runPlace(ctx, entry);
  if (attaching.has(name)) return;
  // A worker told once that access is fine and still handing back on it has more than a push to say: its card stands, so the board does not wake it again and again.
  if (logHas(ctx.store.get(), key, (event) => event.kind === "push-check" && event.step === "passed")) return end(ctx, entry, outcome);
  attaching.add(name);
  try {
    const checked = await checkPush(ctx, entry, checkouts);
    if (!sameRun(ctx, entry)) return;
    if ("unchecked" in checked) return end(ctx, entry, outcome);
    const woken = checked.ok && await wakeWorker(ctx, entry, checked.repos);
    if (!sameRun(ctx, entry)) return;
    const logged = checked.ok
      ? { kind: "push-check" as const, step: woken ? "passed" as const : "failed" as const, detail: woken ? checked.repos.join(", ") : `the push of ${checked.repos.join(", ")} worked, but herdr would not take the worker the message` }
      : { kind: "push-check" as const, step: "failed" as const, detail: checked.error };
    update(ctx, (queue) => logEvent(queue, key, now(), logged));
    if (woken) return log(`${key}: the board's push worked, so the worker is told access is fine and no card is raised`);
    end(ctx, entry, checked.ok ? outcome : { ...outcome, reason: reasonWithGitError(outcome.reason, checked.error) });
  } finally {
    attaching.delete(name);
  }
}

/**
 * The board's completion of a worker's `done` (A11-91): the ticket moves to its team's completed state and the reason and evidence are posted on it,
 * through the tracker's own `complete`. The ticket's record of its move is cleared once it is complete, so nothing puts it back. A refusal, by the
 * board's rules or by the tracker, ends the run for a person, and the ticket is left where it is. A write that fails on the network or on the tracker's side is tried again on later ticks, and the
 * run's outcome stays as the worker wrote it ({@link resultWriteFailed}, A11-304). A review round's `done` is judged by its pull requests first (A11-173). A tracker with no `complete` gets the result as a comment, and the run ends
 * `done` in the board's record ({@link recordDoneWithoutCompletion}, A11-491).
 */
async function completeDone(ctx: PoolContext, entry: Entry, outcome: Extract<Outcome, { kind: "done" }>): Promise<void> {
  const { attaching, source } = ctx;
  const key = entry.ticket.key;
  const { name } = runPlace(ctx, entry);
  const refusal = doneRefusal(ctx, entry);
  if (refusal !== null) return refuseOnce(ctx, entry, { refusal: `${refusal}: ${outcome.reason}` });
  if (attaching.has(name) || waitingToRetryWrite(ctx, name)) return;
  attaching.add(name);
  try {
    const mergedStates = entry.review === undefined ? {} : await settleReviewDone(ctx, entry, outcome);
    if (mergedStates === null) return;
    const endedDone = source.complete === undefined ? await recordDoneWithoutCompletion(ctx, entry, outcome) : await completeInTracker(ctx, entry, outcome);
    if (!endedDone) return;
    // Recorded once the run is finished, which is when the card reads them: it says what completed the ticket without waiting for the next refresh.
    if (Object.keys(mergedStates).length > 0) update(ctx, (queue) => recordPullStates(queue, new Map([[key, mergedStates]]), ctx.now()));
  } catch (err) {
    const failed = source.complete === undefined ? `the result of ${key} could not be posted on it` : `${key} could not be completed`;
    resultWriteFailed(ctx, entry, { err, reasonFor: (error) => `${failed} (${error}): ${outcome.reason}`, handBack: handedBackForWrite });
  } finally {
    attaching.delete(name);
  }
}

/**
 * The ticket completed through the tracker's own `complete`, its record of its move cleared so nothing puts it back, and the run ended on the worker's `done`. The tracker's note, when it will not complete the ticket, hands the run to a
 * person under the access item. A run stopped meanwhile is left as it is. Whether the run ended `done` here.
 */
async function completeInTracker(ctx: PoolContext, entry: Entry, outcome: Extract<Outcome, { kind: "done" }>): Promise<boolean> {
  const key = entry.ticket.key;
  const note = await completeOrComment(ctx, entry, outcome);
  // Stopped, or stopped and started again, while the tracker was asked: the person's last word stands, and a newer run is not touched.
  if (!sameRun(ctx, entry)) return false;
  if (note !== null) {
    end(ctx, entry, handedBackForWrite(`${key} was not completed (${note.trim()}): ${outcome.reason}`));
    return false;
  }
  update(ctx, (queue) => clearMove(queue, key));
  end(ctx, entry, outcome);
  return true;
}

/** The sign-off of the worker's result when the board records a `done` that its tracker cannot complete (A11-491), in place of the completion's. */
export const NOT_COMPLETED_NOTE = "Recorded as done by the ticket board on the worker's verified outcome. This tracker cannot move a ticket to its completed state, so the ticket's state is unchanged.";

/**
 * A worker's `done` on a tracker with no `complete` (A11-491, F3 of `docs/human-waits.md`): the work is finished and verified, and nothing is left for a person to decide. The worker's reason and evidence are posted on the ticket as a comment,
 * and the run ends on the worker's own `done` once the comment is posted, so the card reads Completed in the board's record. The ticket's state is not moved and its recorded move is not cleared, since the board did not complete it. A tracker
 * with no `comment` either has nothing to post to: the run ends `done` all the same, and the log says no comment was posted. A comment that throws is the caller's, as a failed completion is. A run stopped meanwhile is left as it is. Whether the run ended `done` here.
 */
async function recordDoneWithoutCompletion(ctx: PoolContext, entry: Entry, outcome: Extract<Outcome, { kind: "done" }>): Promise<boolean> {
  const { source } = ctx;
  const key = entry.ticket.key;
  if (source.comment === undefined) log(`${key}: this tracker can neither complete a ticket nor comment on one, so the worker's done is recorded in the board's record only, and no comment was posted`);
  else await commentOnce(ctx, entry, resultComment(outcome, NOT_COMPLETED_NOTE));
  // Stopped, or stopped and started again, while the tracker was asked: the person's last word stands, and a newer run is not touched.
  if (!sameRun(ctx, entry)) return false;
  end(ctx, entry, outcome);
  return true;
}

/**
 * Post `text` on the run's ticket. After a try that failed, the comment may already be there (a response lost after the tracker took it): on a retry it is posted only when the ticket's comments, read in full, do not hold it, so it is never
 * posted twice. A tracker that cannot read comments, or reads only some, gets it again rather than lose it.
 */
async function commentOnce(ctx: PoolContext, entry: Entry, text: string): Promise<void> {
  const { source, writeRetries } = ctx;
  const key = entry.ticket.key;
  if (writeRetries.has(runPlace(ctx, entry).name) && source.readComments !== undefined) {
    const read = await source.readComments(key);
    if (read.complete && read.comments.some(({ body }) => body === text)) return;
  }
  await source.comment!(key, text);
}

/**
 * The tracker's completion of the ticket with the worker's reason and evidence. After a try that failed, the ticket may already have moved (the tracker moves it first and then comments, and a response may be lost after either), and `complete`
 * leaves a finished ticket and its comment alone: so the evidence is posted as a comment here, and never lost. Null once the ticket is completed, else the tracker's note (A11-304).
 */
async function completeOrComment(ctx: PoolContext, entry: Entry, outcome: Extract<Outcome, { kind: "done" }>): Promise<string | null> {
  const { source, writeRetries } = ctx;
  const key = entry.ticket.key;
  const comment = doneComment(outcome);
  const retrying = writeRetries.has(runPlace(ctx, entry).name);
  if (retrying && source.comment !== undefined && (await source.read(key))?.statusType === "completed") {
    await source.comment(key, comment);
    return null;
  }
  return source.complete!(key, comment);
}

/** Whether the result write of the run `name` is waiting out the backoff after a failure worth trying again (A11-304): no call to the tracker is made before the time it names. */
const waitingToRetryWrite = (ctx: PoolContext, name: string): boolean => (ctx.writeRetries.get(name)?.nextAt ?? 0) > ctx.now();

/** The outcome that hands a run to a person because the tracker cannot take its result: under the escalation list's access item, with the tracker's own words in `reason`. PURE. */
const handedBackForWrite = (reason: string): Outcome => ({ kind: "needs-human", reason: escalationReason("access", reason), escalation: "access" });

/**
 * A write of a run's result to the tracker that failed: the error it threw, how the run's end words it (`reasonFor` puts the error's message in the sentence a person reads), and the outcome that hands the run to a person
 * when the write cannot succeed (`handBack` takes that sentence).
 */
type ResultWriteFailure = Readonly<{ err: unknown; reasonFor: (error: string) => string; handBack: (reason: string) => Outcome }>;

/**
 * A write of the result of the run `entry` (the completion of its ticket, the recording of its proposed edit) threw `err`. The run's outcome is the worker's and is not rewritten for a tracker that is down: a failure on the network, a 5xx or a 429
 * ({@link isRetryableWrite}) is logged as an event of its own, the card says {@link WRITE_RETRY_NOTE}, the run stays running, and the board tries again on later ticks, after a wait that grows ({@link writeWait}). Only a request the tracker refuses
 * (anything else it answers or throws), or a write that kept failing for {@link WRITE_GIVE_UP_MS}, ends the run for a person, under the access item, with the tracker's words. A run stopped meanwhile is left as it is.
 */
function resultWriteFailed(ctx: PoolContext, entry: Entry, { err, reasonFor, handBack }: ResultWriteFailure): void {
  if (!sameRun(ctx, entry)) return;
  const { now, writeRetries } = ctx;
  const { name } = runPlace(ctx, entry);
  const at = now();
  const failures = (writeRetries.get(name)?.failures ?? 0) + 1;
  const firstAt = writeRetries.get(name)?.firstAt ?? at;
  const logged = (step: TrackerWriteStep) => update(ctx, (queue) => logEvent(queue, entry.ticket.key, at, { kind: "tracker-write", step, failures, error: shortReason(messageOf(err)) ?? "no message" }));
  if (!isRetryableWrite(err)) {
    logged("refused");
    return end(ctx, entry, handBack(reasonFor(messageOf(err))));
  }
  if (at - firstAt >= WRITE_GIVE_UP_MS) {
    logged("gave-up");
    return end(ctx, entry, handBack(reasonFor(`${messageOf(err)}; it has failed since ${new Date(firstAt).toISOString()}, more than an hour`)));
  }
  logged("retrying");
  writeRetries.set(name, { failures, firstAt, nextAt: at + writeWait(failures) });
  updateEach(ctx, runMembers(ctx, entry), (queue, member) => noteWorking(queue, member, WRITE_RETRY_NOTE, at, at));
  log(`${entry.ticket.key}'s result could not be recorded in the tracker (${messageOf(err)}): trying again in ${writeWait(failures) / MS_PER_SECOND} seconds, failure ${failures}`);
}

/**
 * Settle a review round's `done` by its pull requests as the tracker reads them (A11-173). With every one merged or closed and one merged, the ticket is completed now: the pull requests'
 * states are returned, to be recorded once the run ends. With one still open the round ends as its ordinary `reviewed` result and the ticket completes when they merge, and the run's
 * declaration goes, since the worker has said nothing remains to build. With all closed unmerged nothing was built, and a person is asked. Returns null, the run ended, when it does not
 * complete, and also when the run was stopped meanwhile.
 */
async function settleReviewDone(ctx: PoolContext, entry: Entry, outcome: Extract<Outcome, { kind: "done" }>): Promise<Readonly<Record<string, PullState>> | null> {
  const key = entry.ticket.key;
  const states = (await ctx.source.pullStates?.([key]))?.get(key) ?? {};
  if (!sameRun(ctx, entry)) return null;
  const step = settleStep(entry, states);
  if (step.do === "complete") return states;
  if (step.do === "ask") end(ctx, entry, { kind: "needs-human", reason: `the worker wrote done in a review round, but ${step.reason}: ${outcome.reason}` });
  else {
    end(ctx, entry, { kind: "reviewed", prs: entry.review ?? [] });
    update(ctx, (queue) => clearPartial(queue, key));
  }
  return null;
}

/**
 * Record a worker's proposed edit to its ticket's text with the text the tracker holds now, which Apply checks the ticket still holds (A11-91), then
 * record the outcome it came with. The ticket is not changed. A planning or review run proposes none, and one whose ticket cannot be read is handed
 * to a person.
 */
async function proposeEdit(ctx: PoolContext, entry: Entry, outcome: Extract<Outcome, { kind: "checked" | "done" | "needs-human" }>, edit: ProposedEdit): Promise<void> {
  const { attaching, source } = ctx;
  const key = entry.ticket.key;
  const { name } = runPlace(ctx, entry);
  if (isPlanning(ctx, entry) || entry.review !== undefined) {
    return refuseOnce(ctx, entry, { refusal: `${outcome.reason} (the worker proposed an edit to ${key}'s text from a ${isPlanning(ctx, entry) ? "planning" : "review"} run, which the board does not take)`, edit: true });
  }
  if (attaching.has(name) || waitingToRetryWrite(ctx, name)) return;
  attaching.add(name);
  let base: Ticket | null = null;
  let failure: { err: unknown } | null = null;
  try {
    base = await source.read(key);
  } catch (err) {
    failure = { err };
  } finally {
    attaching.delete(name);
  }
  if (!sameRun(ctx, entry)) return;
  const unrecorded = (error: string) => `${outcome.reason} (the worker's proposed edit to ${key}'s text could not be recorded: ${error})`;
  if (base === null && failure !== null) return resultWriteFailed(ctx, entry, { err: failure.err, reasonFor: unrecorded, handBack: handBackOfEdit(outcome) });
  if (base === null) return refuseOnce(ctx, entry, { refusal: unrecorded(`the tracker has no ticket ${key}`), edit: true });
  // The guard is released above, and nothing awaits between here and settle's own checks: the completion or end it starts takes `attaching` itself,
  // before its first await, so a tick that sees this outcome again meanwhile finds the run already held.
  settle(ctx, entry, { ...outcome, edit: { ...edit, base: { title: base.title, description: base.description } } });
}

/**
 * The outcome that hands a run whose proposed edit could not be recorded to a person: a worker's own stop keeps the item it named (its reason already starts with that item's label), and any other outcome is the tracker's, under the access item. PURE.
 */
function handBackOfEdit(outcome: Extract<Outcome, { kind: "checked" | "done" | "needs-human" }>): (reason: string) => Outcome {
  if (outcome.kind !== "needs-human") return handedBackForWrite;
  return (reason) => ({ kind: "needs-human", reason, ...(outcome.escalation === undefined ? {} : { escalation: outcome.escalation }) });
}

/** Why the board does not complete a ticket on its worker's `done`, or null when it may (A11-91): not a planning run, not a review round of a plan step with steps after it (A11-173), and no open sub-issues. A review round's `done` is judged by its pull requests ({@link settleReviewDone}). */
function doneRefusal(ctx: PoolContext, entry: Entry): string | null {
  if (isPlanning(ctx, entry)) return `the worker wrote done in a planning run, which completes no ticket`;
  const unfinished = entry.review !== undefined && entry.partial !== undefined ? stepNamed(entry.partial) : null;
  if (unfinished !== null && unfinished.step < unfinished.of) return `the worker wrote done in a review round of step ${unfinished.step} of ${unfinished.of}, which leaves the steps after it to do`;
  const children = entry.ticket.children ?? [];
  return children.length === 0 ? null : `${entry.ticket.key} has open sub-issues (${children.join(", ")}), which complete it, not its own done`;
}

/**
 * An outcome the board cannot end `entry`'s run on, the board's words in `refused`, read by the pool in `ctx`: sent back to its live worker once, and on the run's second refused outcome (or a send-back that cannot
 * be made) the run ends `needs-human` with the refusal's words, as it always did (A11-489). The `refused` mark of a kind `parseOutcome` refused is not recorded.
 */
function refuseOnce(ctx: PoolContext, entry: Entry, refused: RefusedOutcome): void {
  void sendBackBeforeParking(ctx, entry, { ...refused, park: (current) => end(ctx, current, { kind: "needs-human", reason: refused.refusal }) }).catch(settleFailed(entry));
}

/** The handler for a settle step that failed outside its own checks: said on the board's log, and the next pass finds the run as it was. */
const settleFailed = (entry: Entry) => (err: unknown): void => log(`${entry.batch ?? entry.ticket.key}: ${messageOf(err)}`);

/**
 * What a plan is checked against besides its files being plain markdown: the pull requests its brief listed and the addresses the stop hook's one automatic retry named for them (A11-207), and the paths other
 * tickets held when the brief was written and whether the retry for a folder claim was made (A11-212), and the description the planner read, which the plan is held to follow the Decisions of (A11-250).
 */
type PlanChecks = Readonly<{ given?: readonly string[]; retried?: readonly string[]; claims?: readonly HeldClaim[]; claimsProblem?: string; claimsRetried?: boolean; description?: string; screen?: Pick<Ticket, "description" | "labels">; closed?: readonly KeptClosedWork[] }>;

/**
 * A refused plan: the board's words, and `planner` when its planner can fix it, with the plan's moves when the refusal is of its `## After-merge checks` section (A11-288). `contradicts` marks a plan that states a conflict
 * with a person's decision, which ends naming that item of the escalation list (A11-492).
 */
type Refused = Readonly<{ refusal: string; planner?: Readonly<{ moves?: readonly Move[] }>; contradicts?: true }>;

/** The refusal of a plan that does not follow the ticket's Decisions, `defect` saying how. PURE. */
const decisionsRefusal = (defect: string): string => `the plan does not follow the ticket's Decisions: ${defect}`;

/** A refusal the planner can fix, which goes back to it (A11-484). PURE. */
const fixableByPlanner = (refusal: string): Refused => ({ refusal, planner: {} });

/** A refusal of ticket `entry`'s plan as the send-back carries it, or null when its planner cannot fix it. PURE. */
const sentBackRefusal = (entry: Entry, { refusal, planner }: Refused): FormatRefusal | null => (planner === undefined ? null : formatRefusalOf(entry, refusal, planner.moves));

/** What a plan moves to After merge: ticket `key`, the moves its plan names, and the text the planner read (`briefed`), when the run recorded one. */
type Moving = Readonly<{ key: string; moves: readonly Move[]; briefed: TicketRead | undefined }>;

/**
 * The run's copy of ticket `key` moved on to `stamped`, the text its plan was stamped with, when that is the board's own rewrite and not the text the run was briefed with (`briefed`). What the run was briefed
 * against stays the planner's read: a batch's attach tried again checks each plan against the text its planner read, and the board's own Decisions entry must not make it ask for a `## Ticket decisions` section. PURE.
 */
const movedOn = (queue: Queue, { key, briefed }: Pick<Moving, "key" | "briefed">, stamped: TicketRead | undefined): Queue =>
  (stamped === undefined || stamped === briefed ? queue : recordAnswer(queue, key, stamped));

/** What the plan of the ticket `key`, written by the run whose files are in `runDir`, is checked against; `given` are the pull requests its entry was briefed with. */
const checksFor = (runDir: string, key: string, given: readonly string[] | undefined, read: TicketRead | undefined, ticket: Ticket, closed: readonly KeptClosedWork[]): PlanChecks =>
  ({ closed, ...(given === undefined ? {} : { given }), retried: retriedFor(runDir, key), ...claimsFor(runDir), claimsRetried: existsSync(join(runDir, CLAIMS_RETRIED_FILE)), ...(read === undefined ? {} : { description: read.description }),
    screen: { description: read?.description ?? ticket.description, labels: ticket.labels } });

/**
 * The paths other tickets held when the run's brief was written (A11-212), from the list beside its outcome file in `runDir`. None when the file is missing: a run briefed before it, or one that was not a planning
 * run, is not checked. A file that is there but cannot be read, or is not a list, is a problem the plan is refused for, since the board wrote it and the folder claims cannot be checked without it.
 */
function claimsFor(runDir: string): Pick<PlanChecks, "claims" | "claimsProblem"> {
  const path = join(runDir, CLAIMS_GIVEN_FILE);
  if (!existsSync(path)) return {};
  try {
    const claims = parseClaimsGiven(readFileSync(path, "utf8"));
    return claims === null ? { claimsProblem: `the list of paths other tickets held (${path}) is not a list, so the plan's folder claims cannot be checked` } : { claims };
  } catch (err) {
    return { claimsProblem: `the list of paths other tickets held (${path}) cannot be read (${messageOf(err)}), so the plan's folder claims cannot be checked` };
  }
}

/**
 * The addresses the stop hook's one automatic retry named for the ticket `key` (A11-207), from the mark it left beside the run's outcome file in `runDir`. None when it made no retry, or the mark cannot be read:
 * the refusal is then the plain one.
 */
function retriedFor(runDir: string, key: string): readonly string[] {
  const path = join(runDir, FINDINGS_RETRIED_FILE);
  try {
    return existsSync(path) ? retriedUrls(readFileSync(path, "utf8"))[key] ?? [] : [];
  } catch {
    return [];
  }
}

/** The entry of the ticket `key`, as the queue has it now: the planning run's own, which holds the text it was briefed with. */
const entryOf = (ctx: PoolContext, key: string): Entry | undefined => ctx.store.get().entries.find((e) => e.ticket.key === key);

/** Whether the plan attach of the run `name` is waiting out the backoff after a failure worth trying again (A11-216): no call to the tracker is made before the time it names. */
const waitingToRetry = (ctx: PoolContext, name: string): boolean => (ctx.attachRetries.get(name)?.nextAt ?? 0) > ctx.now();

/** A plan attach that failed: the error it threw, how the failure is worded for a person, where the run's files are, and what is done when the board gives the attach up. */
type AttachFailure = Readonly<{ err: unknown; failed: string; files: string; giveUp: (given: GivenUp) => void }>;

/** Why the board gave up on a plan attach: the `reason` a parked card shows, and `why` in the tracker's words, for the brief of a fresh planner (A11-492). */
type GivenUp = Readonly<{ reason: string; why: string }>;

/**
 * Attach a planning run's files to its ticket, close its workspace, and queue the ticket again to be worked. A plan that cannot be attached ends
 * the run for a person, with its files kept in the ticket's `plan` folder, unless the failure was the network's or the tracker's own (a 5xx): then the board tries again later ({@link attachFailed}).
 */
async function attachPlan(ctx: PoolContext, entry: Entry): Promise<void> {
  const { attaching, settings, source } = ctx;
  const key = entry.ticket.key;
  const { name } = runPlace(ctx, entry);
  if (attaching.has(name) || waitingToRetry(ctx, name)) return;
  attaching.add(name);
  const planDir = join(ticketDir(settings, key), PLAN_DIR);
  try {
    // Not through `attachFiles`: its extra step would queue the ticket again only after this pass has filled its slots.
    const found = planFiles(planDir, checksFor(runPlace(ctx, entry).dir, key, entry.findingsGiven, entry.briefedAgainst, entry.ticket, closedWorkOf(ticketDir(settings, key))));
    // `await`, not a bare return: the run stays in `attaching` until the send-back's herdr prompt is answered, so no pass settles the same `planned` meanwhile (A11-433).
    if ("refusal" in found) return await settleRefusedPlan(ctx, entry, found);
    if (source.attachPlan === undefined) return end(ctx, entry, { kind: "needs-human", reason: `${NO_PLANS}: attach the files in ${planDir} by hand` });
    // Stopped, or stopped and started again, while its plan was attached: the person's last word stands, and a newer run is not touched.
    // The planning run is a run of its own: its record is written as it ends, and the ticket is queued again without it, to be worked by a fresh worker.
    await attachTaken(ctx, entry, found, { current: () => sameRun(ctx, entry), ends: () => roundEndsAt(ctx, entry, [entry], () => "planned") });
  } catch (err) {
    attachFailed(ctx, entry, { err, failed: ATTACH_FAILED, files: `its files are in ${planDir}`, giveUp: (given) => parkOrReplan(ctx, entry, given) });
  } finally {
    attaching.delete(name);
  }
}

/**
 * A plan attach of the run `entry` is in threw `err`. A refusal (a 4xx, a validation error, anything {@link isTransient} does not call a network or server failure) gives the attach up at once, naming it.
 * A network or 5xx failure is tried again by the board, from the files still on disk and without waking the planner: the wait before the next try (A11-216) and the retry number are put on the
 * card of every ticket in the run, and the run stays running. The {@link ATTACH_TRIES}th failure gives it up. A run stopped meanwhile is left as it is. `giveUp` is told why when the attach is given up: it queues a fresh
 * planner or ends the run for a person (A11-492).
 */
function attachFailed(ctx: PoolContext, entry: Entry, { err, failed, files, giveUp }: AttachFailure): void {
  if (!sameRun(ctx, entry)) return;
  const { attachRetries, now } = ctx;
  const { name } = runPlace(ctx, entry);
  const failures = (attachRetries.get(name)?.failures ?? 0) + 1;
  if (!isTransient(err)) return giveUp({ reason: `${failed} (${messageOf(err)}): ${files}`, why: `the tracker refused to attach the plan (${messageOf(err)})` });
  if (failures >= ATTACH_TRIES) return giveUp({ reason: `${failed} after ${ATTACH_TRIES} tries (${messageOf(err)}): ${files}`, why: `the tracker failed to attach the plan ${ATTACH_TRIES} times (${messageOf(err)})` });
  const wait = ATTACH_WAITS_MS[failures - 1];
  const at = now();
  attachRetries.set(name, { failures, nextAt: at + wait });
  updateEach(ctx, runMembers(ctx, entry), (queue, member) => noteWorking(queue, member, `attaching the plan (retry ${failures})`, at, at));
  log(`${entry.batch ?? entry.ticket.key}'s plan could not be attached (${messageOf(err)}): trying again in ${wait / MS_PER_SECOND} seconds, retry ${failures} of ${ATTACH_TRIES - 1}`);
}

/**
 * The files a planning run left in `planDir` to attach, and the Before-merge lines the plan moves to After merge (A11-275), or why they cannot be. Only plain markdown files are taken: a planning run is
 * unattended, so a link in its folder could point the board at a secret it would then upload. A plan that claims a folder another queued or running ticket writes into is refused, naming the narrower paths (A11-212),
 * and so is a move the board cannot write: a line the ticket does not hold under `### Before merge`, a reason that is not one of the three, or a missing or over-long `who`. So is a plan that leaves an After-merge line
 * naming nobody out of its `## After-merge checks` section, or names a runner there the board cannot record (A11-277). A refusal the planner can fix carries `planner`: it is sent back to the planner (A11-288, A11-484),
 * not ended on, and the After-merge checks one carries the plan's moves too. A plan folder the board cannot read, a claims file it cannot read and a plan that says it conflicts with a person's decision are not the planner's.
 */
function planFiles(planDir: string, { given = [], retried = [], claims = [], claimsProblem, claimsRetried = false, description, screen, closed = [] }: PlanChecks = {}): { files: string[]; moves: Move[] } | Refused {
  const names = existsSync(planDir) ? readdirSync(planDir).sort() : [];
  if (names.length === 0) return { refusal: `the planning run wrote no plan in ${planDir}` };
  const odd = names.find((name) => {
    const info = lstatSync(join(planDir, name));
    return !info.isFile() || !name.endsWith(".md") || info.size > PLAN_FILE_BYTES;
  });
  if (odd !== undefined) return { refusal: `the plan folder ${planDir} holds ${odd}, which is not a markdown file of 1 MB or less, so nothing was attached` };
  const texts = names.map((name) => readFileSync(join(planDir, name), "utf8"));
  // A screen's behaviour is settled by the planner, in the plan, when the ticket's own Grill did not (A11-257): a plan that does not say so is not attached.
  const behaviour = screen === undefined ? null : missingBehaviour(texts, screen);
  if (behaviour !== null) return fixableByPlanner(behaviour);
  const miss = findingsMiss(texts, given);
  if (miss !== null) return fixableByPlanner(findingsRefusal(miss, given, retried));
  // The work a closed pull request of this ticket held is carried over or dropped, item by item, in the plan (A11-249).
  const account = accountRefusal(texts, closed);
  if (account !== null) return fixableByPlanner(account);
  // A decision a person made overrides the plan: a plan that says it conflicts with one, or that does not say whether it follows them, is not attached (A11-250).
  const defect = description === undefined ? null : ticketDecisionsDefect(texts, description);
  // A plan that says it conflicts with a person's decision is the person's; one that leaves out the section is the planner's to add.
  if (defect !== null) return statesConflict(defect) ? { refusal: decisionsRefusal(defect), contradicts: true } : fixableByPlanner(decisionsRefusal(defect));
  // With no text of the ticket to check them against (a batch member no longer on the board), no line is moved: the reviewer's rule still keeps such a line from blocking.
  const planned = description ?? screen?.description;
  const moved = planned === undefined ? { moves: [] } : plannedMoves(texts, planned);
  if ("refusal" in moved) return fixableByPlanner(moved.refusal);
  // Each After-merge line that names nobody to run it is given a runner by the plan, and every runner the plan names is one the board can send a check to (A11-277).
  const checks = planned === undefined ? null : afterMergeChecksRefusal(texts, planned, moved.moves);
  if (checks !== null) return { refusal: checks, planner: { moves: moved.moves } };
  // A claims file that is there and cannot be read is no list of nothing: the plan is not attached unchecked.
  if (claimsProblem !== undefined) return { refusal: claimsProblem };
  const folders = folderClaimMisses(texts.flatMap(planClaimPaths), claims);
  if (folders.length > 0) return fixableByPlanner(claimsRetried ? folderClaimRetriedRefusal(folders) : folderClaimRefusal(folders));
  return { files: names.map((name) => join(planDir, name)), moves: moved.moves };
}

/** What {@link attachTaken} asks of its caller: whether the run is still the one whose plan is attached, and the record of the round that ends with it. */
type Taking = Readonly<{ current: () => boolean; ends: () => Map<string, RoundEnd> }>;

/**
 * Attach the plan `found` the board takes for the single-ticket planning run `entry`, close its workspace, and queue the ticket again to be worked: the Before-merge lines it moves are written into the ticket first, and the
 * tickets its work waits on are the tracker's blockers before the ticket is queued again, so no run of it starts before they are there to be read (A11-272). Nothing more is done once `current` says the run is no longer
 * the one whose plan this is. A plan that moves nothing awaits nothing before its attach, so the slot it frees is filled in this same pass.
 */
async function attachTaken(ctx: PoolContext, entry: Entry, found: Readonly<{ files: string[]; moves: Move[] }>, { current, ends: endsOf }: Taking): Promise<void> {
  const { settings, source } = ctx;
  const key = entry.ticket.key;
  if (!current()) return;
  const moving = { key, moves: found.moves, briefed: entry.briefedAgainst };
  const stamped = found.moves.length === 0 ? moving.briefed : await writeMoves(ctx, moving);
  const stamp = stampPlan(ctx, found.files, stamped);
  const note = await source.attachPlan!(key, found.files, settings.planner?.state ?? null);
  if (note !== null) log(note);
  if (!current()) return;
  const named = blockersOfPlan(found.files, key);
  const blockers = named.length === 0 ? named : await writePlanBlockers(ctx, key, named);
  if (!current()) return;
  const ends = endsOf();
  if (entry.workspace) closeWorkspaceLater(ctx, entry.workspace);
  forgetRun(ctx, runPlace(ctx, entry).name);
  update(ctx, (queue) => recordPlanBlockers(planDone(reportedUnread(recordedOf(moving, stamped, stamp)?.(queue) ?? queue, ends, key, ctx.now()), key, { now: ctx.now() }), key, blockers));
  appendOutcomes(ctx, ends);
  // The ticket is queued again after the pass that saw the outcome decided, so a pass is asked for: the run starts at once, not at the next interval (A11-364).
  ctx.wake.run();
}

/** What the queue records of an attached plan: its stamp, and the run's copy of the ticket moved on to the board's rewrite (`stamped`), or null when there is neither. PURE. */
function recordedOf(moving: Moving, stamped: TicketRead | undefined, stamp: PlannedAgainst | null): ((queue: Queue) => Queue) | null {
  if (stamp === null && stamped === moving.briefed) return null;
  return (queue) => {
    const moved = movedOn(queue, moving, stamped);
    return stamp === null ? moved : recordStampedPlan(moved, moving.key, stamp);
  };
}

/**
 * Write the Before-merge lines a plan moves to After merge into ticket `key` (A11-275), read fresh, before the plan is stamped and attached, so a worker is never briefed with a line no branch can meet. Returns the read the plan
 * is stamped with: the rewritten text when the ticket held what the planner read (`briefed`), so the plan is not read as stale for the board's own write (A11-167), and else `briefed` as it was, so a person's edit meanwhile
 * still marks it stale. The Decisions entry is dated by the planner's read, so a retried attach rewrites the ticket to the same text and writes nothing twice. A tracker that cannot edit a ticket's text, a ticket it no longer has
 * and a write it refuses leave the ticket as it is, logged, and the plan is attached all the same: the reviewer's rule still keeps such a line from blocking. A network or server failure is thrown on, for the attach to be tried again.
 */
async function writeMoves(ctx: PoolContext, { key, moves, briefed }: Moving): Promise<TicketRead | undefined> {
  const { now, source } = ctx;
  if (moves.length === 0) return briefed;
  const unwritten = (why: string): TicketRead | undefined => {
    log(`${key}: ${why}, so the lines its plan moves to After merge stay under Before merge in the ticket`);
    return briefed;
  };
  if (source.updateTicketText === undefined) return unwritten("this tracker cannot edit a ticket's text");
  const date = dateOf(briefed?.readAt ?? now());
  let fresh: Ticket | null;
  let rewritten: string;
  try {
    fresh = await source.read(key);
    if (fresh === null) return unwritten(`the tracker has no ticket ${key}`);
    rewritten = withMoves(fresh.description, moves, date);
    if (rewritten !== fresh.description) await source.updateTicketText(key, { description: rewritten });
  } catch (err) {
    if (isTransient(err)) throw err;
    return unwritten(`the tracker refused to read or write the ticket (${messageOf(err)})`);
  }
  const planned = briefed === undefined ? null : withMoves(briefed.description, moves, date);
  return planned !== null && descriptionHash(planned) === descriptionHash(rewritten) ? ticketReadOf({ description: rewritten, updatedAt: fresh.updatedAt }, now()) : briefed;
}

/**
 * Stamp the plan a planning run wrote with the text of the ticket it was briefed with (A11-167, ADR 0005): the file that matches the host file's `tickets.plan` gets a `## Planned against` section before its
 * `## Paths`. The board writes it, so the hash is the planning run's own read and not an agent's copy. Returns the stamp, for the run to keep. A run with no recorded read (one started before this) or a
 * machine with no plan pattern stamps nothing, and such a plan is never read as stale.
 */
function stampPlan(ctx: PoolContext, files: readonly string[], read: TicketRead | undefined): PlannedAgainst | null {
  const { settings } = ctx;
  if (settings.plan === null || read === undefined) return null;
  const pattern = new RegExp(settings.plan);
  const plan = files.find((file) => pattern.test(basename(file)));
  if (plan === undefined) return null;
  const stamp: PlanStamp = { updatedAt: read.updatedAt, hash: read.hash, files: files.map((file) => basename(file)), description: read.description };
  const text = stampedPlan(readFileSync(plan, "utf8"), stamp);
  // A plan the stamp would push past the size every reader skips beyond stays as it is, unstamped: it is never read as stale, rather than unreadable for its paths.
  if (Buffer.byteLength(text) > PLAN_FILE_BYTES) return null;
  writeFileSync(plan, text);
  return { ...stamp, named: urlsNamedIn(text) };
}

/**
 * Settle the refused plan of the single-ticket planning run `entry`: a refusal its planner can fix goes back to the planner's pane while the run is running and has send-backs left (A11-288, A11-484); any other
 * refusal, one past the cap, or one whose planner could not be prompted, gets one fresh planning run briefed with it, and the second time ends the run for a person as before, saying when the cap or the prompt was why
 * (A11-492). A plan that states a conflict with a person's decision ends naming the `contradicts` item of the escalation list: only the person can change their decision.
 */
async function settleRefusedPlan(ctx: PoolContext, entry: Entry, found: Refused): Promise<void> {
  if (found.contradicts === true) return end(ctx, entry, contradictsOutcome(found.refusal));
  const own = canSendBack(entry) ? sentBackRefusal(entry, found) : null;
  const back = own === null ? [] : toSendBack(ctx, entry, [own]);
  if (back.length === 0) return parkOrReplan(ctx, entry, refusedFor(own === null ? found.refusal : pastSendBacks(found.refusal)));
  const unsent = await sendBack(ctx, entry, back);
  if (unsent === null || !endsWhenUnsent(back) || !sameRun(ctx, entry)) return;
  parkOrReplan(ctx, entry, refusedFor(`${found.refusal} (it could not be sent back to its planner: ${unsent})`));
}

/**
 * The single-ticket planning run `entry` of the pool `ctx`, whose plan could not be attached as `given` says, gets one fresh planning run briefed with its `why` ({@link replanOnce}, A11-492); once its ticket has used that,
 * or for a run the board may not replace, it ends for a person on its `reason`, as before.
 */
function parkOrReplan(ctx: PoolContext, entry: Entry, given: GivenUp): void {
  if (!replanOnce(ctx, entry, given.why)) end(ctx, entry, { kind: "needs-human", reason: given.reason });
}

/** A plan the board refused, given up on with `refusal` as both the card's words and the fresh planner's. PURE. */
const refusedFor = (refusal: string): GivenUp => ({ reason: refusal, why: refusal });

/** How a planning run ends whose plan states a conflict with a person's decision (`refusal`, A11-492): naming the `contradicts` item of the escalation list, so the card says which item it waits on. PURE. */
const contradictsOutcome = (refusal: string): HandedBackOutcome => ({ kind: "needs-human", reason: escalationReason("contradicts", refusal), escalation: "contradicts" });

/**
 * Whether a send-back herdr could not prompt ends the run: an After-merge checks refusal waits for the next pass to prompt again (A11-288); any other refusal ended the run before it went back to the planner, and
 * still does when it cannot, so a pane that is gone never leaves the run retrying for ever (A11-484). PURE.
 */
const endsWhenUnsent = (back: readonly FormatRefusal[]): boolean => !ofAfterMerge(back);

/**
 * A PLAN REFUSAL PARKED BEFORE THE BOARD COULD ROUTE IT IS SETTLED AGAIN (A11-487). {@link settleRefusedPlan} decides once, as the plan is settled, so a card it parked on older code (A11-473's, before A11-484 sent a fixable
 * refusal back to the planner) waited on a person for ever, naming no item of the escalation list. Each pass reads the finished single-ticket planning runs whose `needs-human` names no item, whose outcome file still says the
 * planner wrote `planned` (so the board, not the planner, ended the run) and whose plan folder still holds files, and checks the plan again with this release's checks, once per release ({@link releaseOf}): a plan the board
 * now takes is attached and the ticket queued to be worked; one refused for a reason the planner can fix, with send-backs left, queues a fresh planning run with the refusal in its brief ({@link replanRefused}); any other stays as
 * it is. Returns null when no card is due, so a quiet pass takes no turn of the event loop (A11-282).
 */
export function resettleRefusedPlans(ctx: PoolContext): Promise<void> | null {
  const release = releaseOf(ctx);
  const due = ctx.store.get().entries.filter((entry) => entry.resettledOn !== release && isParkedRefusal(ctx, entry, release));
  if (due.length === 0) return null;
  return Promise.all(due.map((entry) => resettle(ctx, entry, release).catch(settleFailed(entry)))).then(() => undefined);
}

/** The board release this instance runs: its version folder's name, else the folder itself, as a run's pin names the release it started on. */
const releaseOf = (ctx: PoolContext): string => {
  const pin = toolPinOf(ctx);
  return pin.toolVersion ?? pin.toolRoot;
};

/** The plan folder of ticket `key`. */
const planDirOf = (ctx: PoolContext, key: string): string => join(ticketDir(ctx.settings, key), PLAN_DIR);

/** How a single-ticket planning run ends when the tracker refused or failed the attach of its plan ({@link attachFailed}). */
const ATTACH_FAILED = "the plan could not be attached";
/** How a planning run ends on a tracker that takes no plans. */
const NO_PLANS = "this tracker takes no plans";

/** Whether `entry` is a finished planning run of one ticket, neither a batch's nor a talk session a person holds. */
const isSingleFinishedPlanning = (ctx: PoolContext, entry: Entry): boolean => entry.phase === "finished" && entry.batch === undefined && entry.talk !== true && isPlanning(ctx, entry);

/** The words of the two ends of a planning run that are not a refusal of its plan: the tracker refused or failed the attach ({@link attachFailed}), or takes no plans. Neither is checked again. */
const NOT_A_REFUSAL = [ATTACH_FAILED, NO_PLANS];

/**
 * Whether `entry` is a single-ticket planning run the board ended on a refusal of its plan, as a Needs-you card naming no item of the escalation list, with its plan files still there, and not being settled now. A card
 * that still holds its workspace is left to whoever may be answering it there, unless an older release parked it (A11-473's); a talk session is a person's.
 */
function isParkedRefusal(ctx: PoolContext, entry: Entry, release: string): boolean {
  const { outcome } = entry;
  if (!isSingleFinishedPlanning(ctx, entry)) return false;
  if (outcome?.kind !== "needs-human" || outcome.unreadable === true || escalationItem(outcome.escalation) !== undefined) return false;
  if (NOT_A_REFUSAL.some((words) => outcome.reason.startsWith(words))) return false;
  if (entry.workspace !== undefined && (entry.toolVersion ?? entry.toolRoot) === release) return false;
  const { name, dir } = runPlace(ctx, entry);
  const planDir = planDirOf(ctx, entry.ticket.key);
  return !ctx.attaching.has(name) && wrotePlanned(dir) && existsSync(planDir) && readdirSync(planDir).length > 0;
}

/** Whether the outcome file in `dir` says `planned`: the planner's own last word, which the board then ended the run over. */
function wrotePlanned(dir: string): boolean {
  const path = join(dir, OUTCOME_FILE);
  return existsSync(path) && parseOutcome(readFileSync(path, "utf8")).kind === "planned";
}

/** Whether the card `entry` is still the one parked: nobody retried, dismissed or answered it meanwhile. */
const stillParked = (ctx: PoolContext, entry: Entry): boolean => {
  const now = entryOf(ctx, entry.ticket.key);
  return now?.phase === "finished" && now.finishedAt === entry.finishedAt;
};

/** Check the parked card `entry`'s plan again on `release`, recorded first, so the card is checked once per release whatever the check finds. */
async function resettle(ctx: PoolContext, entry: Entry, release: string): Promise<void> {
  const key = entry.ticket.key;
  update(ctx, (queue) => replace(queue, key, (each) => ({ ...each, resettledOn: release })));
  await whileHolding(ctx, entry, async () => {
    const found = planFiles(planDirOf(ctx, key), checksFor(runPlace(ctx, entry).dir, key, entry.findingsGiven, entry.briefedAgainst, entry.ticket, closedWorkOf(ticketDir(ctx.settings, key))));
    if (!("refusal" in found)) return attachParked(ctx, entry, found);
    if (sentBackRefusal(entry, found) === null || !sendBacksLeft(ctx, entry)) return log(`${key}'s parked plan is still refused on ${release} (${found.refusal}), so its card stays as it is`);
    replanRefused(ctx, entry, found.refusal, release);
  });
}

/** Attach the parked card `entry`'s plan, which the board takes now. A tracker that fails the attach leaves the card as it is until the next release: it is never asked again on every pass. */
async function attachParked(ctx: PoolContext, entry: Entry, found: Readonly<{ files: string[]; moves: Move[] }>): Promise<void> {
  const key = entry.ticket.key;
  if (ctx.source.attachPlan === undefined) return log(`${key}'s parked plan passes the board's checks, but this tracker takes no plans: its card stays as it is`);
  const attached = await attemptAsync(async () => {
    await attachTaken(ctx, entry, found, { current: () => stillParked(ctx, entry), ends: () => new Map() });
    log(`${key}'s parked plan passes this release's checks: it is attached and the ticket queued to be worked`);
  });
  if (!attached.ok) log(`${key}'s parked plan could not be attached (${messageOf(attached.error)}), so its card stays as it is until the next release`);
}

/**
 * Queue a fresh planning run of the parked card `entry`'s ticket, whose plan the board refuses for a reason the planner can fix (A11-487): its plan files are copied for the planner, who is briefed with `refusal`, and a
 * workspace the card still holds is closed, since its planner finished long ago and a fresh one reads the same plan and the same words. The fresh run carries `release`, so a card it parks on again in this release stays as
 * it is: a pane that never takes a prompt gets one fresh planner per release, never one per pass.
 */
function replanRefused(ctx: PoolContext, entry: Entry, refusal: string, release: string): void {
  const key = entry.ticket.key;
  const copies = copyRefusedPlan(ctx, key);
  if (entry.workspace !== undefined) closeWorkspaceLater(ctx, entry.workspace);
  forgetRun(ctx, runPlace(ctx, entry).name);
  update(ctx, (queue) => replace(retry(unpark(queue, key), key, ctx.now(), "replan"), key, (each) => ({ ...each, previousPlan: copies, planRefused: refusal, resettledOn: release })));
  log(`${key}'s parked plan is refused for a reason its planner can fix (${refusal}), so a fresh planning run is queued with the refusal in its brief`);
  ctx.wake.run();
}

/**
 * How a batch member whose plan was not attached is handed back: the `outcome` its card ends on, and `replan` when the board gives its ticket a fresh planning run of its own first, briefed with that outcome's reason (A11-492):
 * a member that wrote nothing, left a folder or file that is not plain, or whose plan the board or the tracker refused. A question, a stated conflict with a person's decision and a tracker that takes no plans are a person's.
 */
type HandBack = Readonly<{ outcome: HandedBackOutcome; replan?: true }>;

/** The outcome a planning run's ticket is handed back to a person on. */
type HandedBackOutcome = Extract<Outcome, { kind: "needs-human" }>;

/** A batch member handed back with `reason`, after one fresh planning run of its own (A11-492). PURE. */
const replanThen = (reason: string): HandBack => ({ outcome: { kind: "needs-human", reason }, replan: true });

/**
 * Attach the plan files in `dir` to the ticket `key`. Null once they are attached, or else how the ticket is handed back. A network or server failure is thrown on, for the batch to try again as a
 * whole ({@link attachFailed}); any other failure hands this one ticket back.
 */
async function attachFiles(ctx: PoolContext, key: string, dir: string): Promise<HandBack | null> {
  const { source } = ctx;
  const member = entryOf(ctx, key);
  const found = planFiles(dir, member === undefined ? {} : checksFor(runPlace(ctx, member).dir, key, member.findingsGiven, member.briefedAgainst, member.ticket, closedWorkOf(ticketDir(ctx.settings, key))));
  if ("refusal" in found) return found.contradicts === true ? { outcome: contradictsOutcome(found.refusal) } : replanThen(found.refusal);
  if (source.attachPlan === undefined) return { outcome: { kind: "needs-human", reason: `${NO_PLANS}: attach the files in ${dir} by hand` } };
  try {
    const recorded = await attachMoved(ctx, found.files, { key, moves: found.moves, briefed: member?.briefedAgainst });
    if (recorded !== null) update(ctx, recorded);
    return null;
  } catch (err) {
    if (isTransient(err)) throw err;
    return replanThen(`${ATTACH_FAILED} (${messageOf(err)}): its files are in ${dir}`);
  }
}

/**
 * Write the lines the plan moves into its ticket ({@link writeMoves}), stamp the plan with the text the ticket then holds, and attach `files` to the ticket, on a tracker that takes plans. Returns what the queue records of it: the
 * stamp, and the run's copy of the ticket moved on to the board's rewrite, or null when there is neither. Throws what the tracker throws, for the caller to retry or hand back.
 */
async function attachMoved(ctx: PoolContext, files: readonly string[], moving: Moving): Promise<((queue: Queue) => Queue) | null> {
  const { settings, source } = ctx;
  const stamped = await writeMoves(ctx, moving);
  const stamp = stampPlan(ctx, files, stamped);
  const note = await source.attachPlan!(moving.key, files, settings.planner?.state ?? null);
  if (note !== null) log(note);
  return recordedOf(moving, stamped, stamp);
}

/**
 * Attach each plan a batch's run left to its own ticket, and queue that ticket again to be worked. A ticket the run asked a question about is handed back to a person and parked (A11-171): the run keeps its workspace and
 * pane, which the person answers it in, and the tickets that were planned leave the batch. A ticket it wrote nothing for, or whose plan was refused, gets one fresh planning run of its own first (A11-492), and is handed back
 * only once its ticket has used that. The workspace is closed only when no ticket was handed back. The batch's order is recorded in the tracker first, so no ticket of the batch starts before its blockers are there to be
 * read. A person's answer settles the tickets still in the batch the same way, when the run writes `planned` again.
 */
async function attachBatch(ctx: PoolContext, entry: Entry): Promise<void> {
  const { attaching, now } = ctx;
  const { name, dir } = runPlace(ctx, entry);
  if (attaching.has(name) || waitingToRetry(ctx, name)) return;
  attaching.add(name);
  const members = runMembers(ctx, entry);
  const planDir = join(dir, PLAN_DIR);
  const handedBack = new Map<string, HandBack>();
  const attached = new Set<string>();
  try {
    // A member whose plan the board refuses for a reason the planner can fix sends the whole run back before any member is attached, so the planner's next `planned` does not attach a plan twice (A11-288, A11-484).
    const back = canSendBack(entry) ? toSendBack(ctx, entry, members.flatMap((member) => formatRefusalIn(ctx, member, join(planDir, member.ticket.key)) ?? [])) : [];
    // Awaited inside the `attaching` hold, as in `attachPlan`. A send herdr refused that ends the run goes on to the attach below, which hands each refused member to a person as before.
    if (back.length > 0 && ((await sendBack(ctx, entry, back)) === null || !endsWhenUnsent(back))) return;
    for (const { ticket: { key } } of members) {
      const handBack = await planOneOfBatch(ctx, key, join(planDir, key));
      if (handBack === null) attached.add(key);
      else handedBack.set(key, handBack);
    }
    const order = await recordOrder(ctx, planDir, members.map(({ ticket }) => ticket.key));
    // A repository of the organisation that this machine has not cloned is cloned now (A11-355). One that is no clone of this machine and not the organisation's is never stored: the ticket is planned with none and handed to a person, saying why.
    const { refused: misplaced, placed } = await placeUncloned(ctx, order);
    // Stopped, or stopped and started again, while its plans were attached: the person's last word stands, and a newer run is not touched.
    const still = members.filter((member) => sameRun(ctx, member));
    if (still.length === 0) return;
    const fresh = freshPlanners(ctx, { still, planDir, replans: (key) => handedBack.get(key)?.replan === true });
    // A run that asked a person something stays open for the answer: its agent was told a person may answer it there. A ticket given a fresh planner asks nobody.
    const parks = entry.workspace !== undefined && still.some(({ ticket: { key } }) => handedBack.has(key) && !fresh.has(key));
    if (entry.workspace && !parks) closeWorkspaceLater(ctx, entry.workspace);
    forgetRun(ctx, name);
    const id = entry.workspace === undefined ? undefined : ctx.claudeSessions.get(entry.workspace);
    // The run's tokens are split across every ticket it planned or asked about, so the shares add up to what it spent (A11-430).
    const ends = roundEndsAt(ctx, entry, members, (key) => (fresh.has(key) ? "replaced" : handedBack.get(key)?.outcome.kind ?? (misplaced.has(key) ? "needs-human" : "planned")));
    updateEach(ctx, still, (queue, key) => {
      const handBack = handedBack.get(key);
      const refused = misplaced.get(key);
      const reported = reportedUnread(queue, ends, key, now());
      if (handBack !== undefined) return handBackMember(reported, key, { outcome: handBack.outcome, fresh: fresh.get(key), parks, at: now(), record: memberRecord(id, ends, key) });
      if (refused !== undefined) return finish(batchPlanDone(reported, key, null, [], now()), key, { kind: "needs-human", reason: refused }, now(), recordedRound(ends, key));
      const place = order.get(key);
      return batchPlanDone(reported, key, placed.get(key) ?? place?.repo ?? null, mergeWaits(place), now());
    });
    appendOutcomes(ctx, new Map([...ends].filter(([key]) => still.some((member) => member.ticket.key === key))));
    // Only a ticket queued again is a start to decide: the ones handed to a person wait for them.
    if (still.some(({ ticket: { key } }) => (!handedBack.has(key) && !misplaced.has(key)) || fresh.has(key))) ctx.wake.run();
  } catch (err) {
    batchAttachFailed(ctx, entry, { err, members, handedBack, attached });
  } finally {
    attaching.delete(name);
  }
}

/** What a batch's attach that threw `err` leaves: the run's `members`, and those `handedBack` or `attached` in the pass that threw. */
type BatchFailure = Readonly<{ err: unknown; members: readonly Entry[]; handedBack: ReadonlyMap<string, HandBack>; attached: ReadonlySet<string> }>;

/**
 * The attach of the batch run `entry` of the pool `ctx` threw as `failure` says: tried again later, as {@link attachFailed} decides, or given up ({@link giveUpBatch}). A member that is a person's gets no fresh planner: one
 * handed back for a person's reason in the pass that threw, such as its question, and one the pass never reached whose folder holds a question or a plan that states a conflict with a person's decision. A run stopped
 * meanwhile is left as it is.
 */
function batchAttachFailed(ctx: PoolContext, entry: Entry, failure: BatchFailure): void {
  const still = failure.members.filter((member) => sameRun(ctx, member));
  if (still.length === 0) return;
  const planDir = join(runPlace(ctx, entry).dir, PLAN_DIR);
  const unread = (member: Entry): boolean => !failure.handedBack.has(member.ticket.key) && !failure.attached.has(member.ticket.key);
  const people = new Set(still.filter((member) => unread(member) && asksPerson(ctx, member, join(planDir, member.ticket.key))).map(({ ticket }) => ticket.key));
  const ofPerson = (key: string): boolean => people.has(key) || (failure.handedBack.has(key) && failure.handedBack.get(key)?.replan !== true);
  const giveUp = (given: GivenUp): void => giveUpBatch(ctx, entry, { still, attached: failure.attached, ofPerson, given });
  attachFailed(ctx, still[0], { err: failure.err, failed: "the plans could not be attached", files: `their files are in ${join(runPlace(ctx, entry).dir, PLAN_DIR)}`, giveUp });
}

/**
 * Whether batch member `member`'s folder `dir`, read by the pool `ctx`, is a person's: it holds a question, or a plan that states a conflict with a person's decision (A11-492). A folder the board cannot read says
 * neither: its member gets a fresh planner, whose brief names the failure.
 */
function asksPerson(ctx: PoolContext, member: Entry, dir: string): boolean {
  try {
    return holdsPersonsWord(ctx, member, dir);
  } catch {
    return false;
  }
}

/** {@link asksPerson}, throwing what reading the folder `dir` of `member` throws in the pool `ctx`. */
function holdsPersonsWord(ctx: PoolContext, member: Entry, dir: string): boolean {
  if (existsSync(join(dir, QUESTION_FILE))) return true;
  if (!holdsPlan(dir)) return false;
  const { key } = member.ticket;
  const found = planFiles(dir, checksFor(runPlace(ctx, member).dir, key, member.findingsGiven, member.briefedAgainst, member.ticket, closedWorkOf(ticketDir(ctx.settings, key))));
  return "refusal" in found && found.contradicts === true;
}

/** Which batch members get a fresh planning run: those of `still` that `replans` names, whose folders are under `planDir`. */
type FreshChoice = Readonly<{ still: readonly Entry[]; planDir: string; replans: (key: string) => boolean }>;

/** The fresh planning runs the pool `ctx` gives the members `choice` names (A11-492), each that has its fresh planner left: the copies of its plan, from its own folder, by its ticket's key. */
function freshPlanners(ctx: PoolContext, choice: FreshChoice): Map<string, string[]> {
  const fresh = new Map<string, string[]>();
  const chosen = (member: Entry): boolean => choice.replans(member.ticket.key) && freshPlannerLeft(entryOf(ctx, member.ticket.key) ?? member);
  for (const member of choice.still.filter(chosen)) {
    fresh.set(member.ticket.key, copyRefusedPlan(ctx, member.ticket.key, join(choice.planDir, member.ticket.key)));
    log(`${member.ticket.key}: its batch's planning run left no plan the board could attach, so a fresh planning run of its own is queued, once, instead of parking it for a person`);
  }
  return fresh;
}

/**
 * How a batch member is handed back: on its `outcome`, at `at`, with the run's `record`, parked when the run `parks`; with `fresh`, the copies of its plan, it is queued again at once as a fresh planning run of its own,
 * briefed with the outcome's reason and keeping the round's record, with no hand-back logged (A11-492).
 */
type MemberHandBack = Readonly<{ outcome: HandedBackOutcome; fresh?: readonly string[]; parks: boolean; at: number; record: Parameters<typeof finish>[4] }>;

/** What a batch member handed back records of the run's round: the run's Claude session `id`, when herdr reported one, and its share of the round's `ends` for ticket `key`. PURE. */
const memberRecord = (id: string | undefined, ends: ReadonlyMap<string, RoundEnd>, key: string): MemberHandBack["record"] => ({ ...(id === undefined ? {} : { session: id }), ...recordedRound(ends, key) });

/** `queue` with batch member `key` handed back as `handBack` says. PURE. */
function handBackMember(queue: Queue, key: string, handBack: MemberHandBack): Queue {
  const { outcome, fresh, parks, at, record } = handBack;
  if (fresh === undefined) return (parks ? park : finish)(queue, key, outcome, at, record);
  return requeueFreshPlanner(replace(queue, key, (each) => (record?.outcomeRun === undefined ? each : { ...each, outcomeRun: record.outcomeRun })), key, { copies: fresh, refusal: outcome.reason, at });
}

/** What a batch's given-up attach settles: the members `still` in the run, those `attached` in the pass that failed, which of them were handed back for a person's reason (`ofPerson`), and why it was `given` up. */
type BatchGivenUp = Readonly<{ still: readonly Entry[]; attached: ReadonlySet<string>; ofPerson: (key: string) => boolean; given: GivenUp }>;

/**
 * The attach of the batch run `entry` of the pool `ctx` was given up as `givenUp` says (A11-492): each member not attached in the pass that failed gets one fresh planning run of its own, briefed with why, unless its ticket
 * has used that or it is a person's; the rest are handed to a person, as the whole batch was before. A member attached in that pass is handed back too: the batch's order was never recorded, so it may not start.
 */
function giveUpBatch(ctx: PoolContext, entry: Entry, givenUp: BatchGivenUp): void {
  const { still, attached, ofPerson, given } = givenUp;
  const fresh = freshPlanners(ctx, { still, planDir: join(runPlace(ctx, entry).dir, PLAN_DIR), replans: (key) => !attached.has(key) && !ofPerson(key) });
  if (fresh.size === 0) return end(ctx, entry, { kind: "needs-human", reason: given.reason });
  const parks = entry.workspace !== undefined && still.some(({ ticket: { key } }) => !fresh.has(key));
  if (entry.workspace && !parks) closeWorkspaceLater(ctx, entry.workspace);
  settleGivenUp(ctx, entry, { ...givenUp, fresh, parks });
}

/** The members of a batch whose attach was given up, settled as {@link giveUpBatch} decided: `fresh` are the members given a fresh planner, and the run `parks` when any member is left to a person. */
type GivenUpSettling = BatchGivenUp & Readonly<{ fresh: ReadonlyMap<string, readonly string[]>; parks: boolean }>;

/** Record in the pool `ctx` how each member of the batch run `entry` ends, as `settling` says, with the round each ends, and ask for a pass: a member given a fresh planner is a start to decide. */
function settleGivenUp(ctx: PoolContext, entry: Entry, settling: GivenUpSettling): void {
  const id = entry.workspace === undefined ? undefined : ctx.claudeSessions.get(entry.workspace);
  const ends = roundEndsAt(ctx, entry, settling.still, (key) => (settling.fresh.has(key) ? "replaced" : "needs-human"));
  forgetRun(ctx, runPlace(ctx, entry).name);
  const at = ctx.now();
  updateEach(ctx, settling.still, (queue, key) => givenUpMember(reportedUnread(queue, ends, key, at), key, { ...settling, at, record: memberRecord(id, ends, key) }));
  appendOutcomes(ctx, ends);
  ctx.wake.run();
}

/** How one batch member ends once its batch's attach was given up, at `at` and with the run's `record` for it. */
type GivenUpMember = GivenUpSettling & Readonly<{ at: number; record: MemberHandBack["record"] }>;

/** `queue` with batch member `key` settled as `member` says: handed back, with a fresh planner when it has one ({@link giveUpBatch}). PURE. */
function givenUpMember(queue: Queue, key: string, member: GivenUpMember): Queue {
  const { given, fresh, parks, at, record } = member;
  const outcome: HandedBackOutcome = { kind: "needs-human", reason: fresh.has(key) ? given.why : given.reason };
  return handBackMember(queue, key, { outcome, fresh: fresh.get(key), parks, at, record });
}

/** What the board did with the repositories a batch's planner named that this machine holds no clone of (A11-355): the tickets it gave none, with why, and the key the host file holds the clone of each other under. */
type Placing = Readonly<{ refused: ReadonlyMap<string, string>; placed: ReadonlyMap<string, string> }>;

/**
 * The repositories of `order` that are no clone of this machine, cloned when they are the organisation's (`cloneOnDemand`) and so no longer unknown: the plan keeps the repository, under the key the host file holds the clone by (a repository
 * the host holds under another name, such as `main-app` for `web`, is stored under that). A repository that is not the organisation's, or that could not be cloned, is refused by `unknownRepos` and `cloneRefusal`.
 */
async function placeUncloned(ctx: PoolContext, order: Order): Promise<Placing> {
  const unknown = unknownRepos(order, Object.keys(ctx.settings.clones));
  const organisation = unknown.size === 0 ? null : await organisationOf(ctx);
  if (organisation === null || "unreadable" in organisation) return { refused: unknown, placed: new Map() };
  const refused = new Map(unknown);
  const placed = new Map<string, string>();
  for (const key of unknown.keys()) {
    const named = namedIn(order.get(key)?.repo ?? "", organisation.repositories, ctx.settings.clones, ctx.codeHost);
    if (named === null) continue;
    refused.delete(key);
    try {
      placed.set(key, await cloneOnDemand(ctx, named));
    } catch (err) {
      refused.set(key, cloneRefusal(key, named.fullName, messageOf(err).split("\n")[0]));
    }
  }
  return { refused, placed };
}

/** Whether a refused plan can go back to its planner: the run is still running. A finished run whose unreadable outcome was corrected to `planned` (`rereadUnreadable`) has no planner to prompt, so its refusal ends it as before. */
const canSendBack = (entry: Entry): boolean => entry.phase === "running";

/** Whether a batch member's folder `dir` holds plan files and no question: what {@link planOneOfBatch} hands to {@link attachFiles}. */
const holdsPlan = (dir: string): boolean => existsSync(dir) && lstatSync(dir).isDirectory() && !existsSync(join(dir, QUESTION_FILE)) && readdirSync(dir).length > 0;

/**
 * The refusal of batch member `member`'s plan in its plan folder `dir` that its planner can fix (A11-288, A11-484), or null when the folder holds a question, nothing, a plan the board takes, or one refused for a
 * reason that is not the planner's. Only a folder {@link planOneOfBatch} would hand to {@link attachFiles} is read.
 */
function formatRefusalIn(ctx: PoolContext, member: Entry, dir: string): FormatRefusal | null {
  if (!holdsPlan(dir)) return null;
  const { key } = member.ticket;
  const found = planFiles(dir, checksFor(runPlace(ctx, member).dir, key, member.findingsGiven, member.briefedAgainst, member.ticket, closedWorkOf(ticketDir(ctx.settings, key))));
  return "refusal" in found ? sentBackRefusal(member, found) : null;
}

/**
 * Attach one batch ticket's plan from its folder, `dir`. Null once it is attached, or else how the ticket is handed back. The
 * unattended run made the folder and everything in it, so a link is never followed: it could point the board at a secret, which the board
 * would then upload or show.
 */
async function planOneOfBatch(ctx: PoolContext, key: string, dir: string): Promise<HandBack | null> {
  const nothing = replanThen(`the planning run wrote nothing for ${key}: no plan and no ${QUESTION_FILE} in ${dir}`);
  if (!existsSync(dir)) return nothing;
  if (!lstatSync(dir).isDirectory()) return replanThen(`the planner left ${dir}, which is not a plain folder`);
  const question = join(dir, QUESTION_FILE);
  if (existsSync(question)) {
    if (!lstatSync(question).isFile()) return replanThen(`the planner left ${question}, which is not a plain file`);
    // The question names the item of the escalation list it is for, and the card says which; one that names none got past the stop hook's bound and is marked, so it is seen and counted (A11-257).
    const asked = readFileSync(question, "utf8");
    const item = escalationItem(questionEscalation(asked));
    return { outcome: { kind: "needs-human", reason: escalationReason(item?.id, `the planner needs a person: ${questionText(asked).slice(0, QUESTION_CHARS)}`), ...(item === undefined ? {} : { escalation: item.id }) } };
  }
  return readdirSync(dir).length === 0 ? nothing : attachFiles(ctx, key, dir);
}

/**
 * The tickets the batch's run has a folder for under `planDir` that are on the board: those it was planned with, including the ones planned and gone from the batch since.
 * A folder that is no ticket of the board's is nothing the order may name.
 */
const plannedTickets = (ctx: PoolContext, planDir: string): string[] => (existsSync(planDir)
  ? readdirSync(planDir, { withFileTypes: true }).filter((item) => item.isDirectory() && entryOf(ctx, item.name) !== undefined).map((item) => item.name) : []);

/**
 * Read a batch's order from its plan folder and record it in the tracker: each of `keys`, the tickets settled now, blocked by the tickets of the batch it waits on. The order
 * names every ticket the batch was planned with, so it is read against those folders as well as `keys`: a run answered by a person settles only the tickets still in
 * the batch, and the tickets planned before it are not given their relations again (A11-171). An order that fails its checks records nothing and is logged, and so is a
 * relation the tracker refuses: the plans stand without them. Returns the order, empty when there is none to use.
 */
async function recordOrder(ctx: PoolContext, planDir: string, keys: readonly string[]): Promise<Order> {
  const { source } = ctx;
  const path = join(planDir, ORDER_FILE);
  if (!existsSync(path) || !lstatSync(path).isFile()) {
    log(`the planning run of ${keys.join(", ")} wrote no ${ORDER_FILE} as a plain file, so their order was not recorded`);
    return new Map();
  }
  const read = parseOrder(readFileSync(path, "utf8"), [...new Set([...keys, ...plannedTickets(ctx, planDir)])]);
  if ("refusal" in read) {
    log(`${path} was not used, so no order was recorded: ${read.refusal}`);
    return new Map();
  }
  const add = source.addBlockers?.bind(source);
  for (const [key, { after }] of read.order) {
    if (add === undefined || after.length === 0 || !keys.includes(key)) continue;
    await recordBlocking(add, key, after);
  }
  return read.order;
}

/** Record the tickets `after` as blocking `key` with `add`, the tracker's own call: a refusal is logged, and the plans stand without the relation. */
async function recordBlocking(add: (key: string, after: readonly string[]) => Promise<unknown>, key: string, after: readonly string[]): Promise<void> {
  const recorded = await attemptAsync(() => add(key, after));
  if (!recorded.ok) log(`${after.join(", ")} could not be recorded as blocking ${key}: ${messageOf(recorded.error)}`);
}

/**
 * Record how a run ended, for every ticket in it. One that hands its tickets back keeps its workspace (parked); any other has its workspace
 * closed, a `checked` or `done` one included ({@link CONCLUDED}): nobody answers a run that found nothing to do, so its finished agent is not left open.
 */
export const end = (ctx: PoolContext, entry: Entry, outcome: Outcome): void => finishRun(ctx, entry, { outcome });

/** How a run ended, and, for a `wrong-repo` the board acts on, the repository it moves the run to (A11-355). */
type Ending = Readonly<{ outcome: Outcome; movedTo?: string }>;

/** {@link end}, or the end of a run the board moves to the repository its worker named, which is queued again at once and so parks nowhere. */
function finishRun(ctx: PoolContext, entry: Entry, { outcome, movedTo }: Ending): void {
  const { claudeSessions, now } = ctx;
  // A concluded run never parks, whatever else a later change hands back: nobody would answer its agent.
  const parks = movedTo === undefined && entry.workspace !== undefined && HANDED_BACK.has(outcome.kind) && !CONCLUDED.has(outcome.kind);
  if (entry.workspace && !parks) closeWorkspaceLater(ctx, entry.workspace);
  const id = entry.workspace === undefined ? undefined : claudeSessions.get(entry.workspace);
  const { name } = runPlace(ctx, entry);
  const record = id === undefined ? {} : { session: id };
  const members = runMembers(ctx, entry);
  const ends = roundEndsAt(ctx, entry, members, () => outcome.kind, "prs" in outcome ? (outcome.prs ?? []).map(({ url }) => url) : []);
  // A batch's run spent its tokens once: each ticket carries its share of them (`batchShare`), so they add up to the run's and none is counted twice.
  updateEach(ctx, members, (queue, key) => {
    const recorded = { ...record, ...recordedRound(ends, key) };
    // Reported before the run's end is logged, so the end stays the newest event its Timeline words (a canceled ticket's, a hand-back's).
    const reported = reportedUnread(queue, ends, key, now());
    return movedTo === undefined ? (parks ? park : finish)(reported, key, outcome, now(), recorded) : reroute(reported, key, { outcome, repo: movedTo }, now(), recorded);
  });
  appendOutcomes(ctx, ends);
  if (movedTo !== undefined) ctx.wake.run();
  // Not waited for (A11-356): the code host answers a promise. Until it has, the run is finished with its files unrecorded, which is the state a read that failed leaves, and `overlapWait` holds its repository in it.
  void recordPullsAtEnd(ctx, entry, outcome).catch((err: unknown) => log(`${entry.ticket.key}: the files and heads of its pull requests could not be read (${messageOf(err)}), so its repository is held until the next watch reads them`));
  // A run that is not handed back gives its ticket back now. A parked one keeps it In Progress while a person may answer it.
  if (!HANDED_BACK.has(outcome.kind)) for (const member of runMembers(ctx, entry)) void restoreAndLog(ctx, member.ticket.key);
  forgetRun(ctx, name);
}

/**
 * What the end of this round records for each ticket of the run (A11-430): its transcript is read once, by the session herdr reported for its workspace. A run that never had an agent has no round to
 * record, and none is.
 */
function roundEndsAt(ctx: PoolContext, entry: Entry, members: readonly Entry[], outcomeOf: (key: string) => string, pulls: readonly string[] = []): Map<string, RoundEnd> {
  if (entry.workspace === undefined) return new Map();
  const id = ctx.claudeSessions.get(entry.workspace);
  const read = id === undefined ? { unreadable: `herdr reported no Claude session for its workspace ${entry.workspace}` } : readTurns(findTranscript(ctx.transcripts, id));
  return roundEndsOf({ members, watched: entry, read, outcomeOf, pulls, ...(id === undefined ? {} : { session: id }), now: ctx.now() });
}

/**
 * Record the round of the running `entry`, whose agent the board is replacing with a fresh one (A11-490), as any round's end is recorded: its turns go in the outcome log, and the run carries the round, so the fresh
 * agent's round counts only its own turns. `ctx` is the pool's. Called before the run is queued again, while herdr's session of its workspace is still known.
 */
export function recordReplacedRound(ctx: PoolContext, entry: Entry): void {
  const key = entry.ticket.key;
  const ends = roundEndsAt(ctx, entry, [entry], () => "replaced");
  update(ctx, (queue) => replace(reportedUnread(queue, ends, key, ctx.now()), key, (each) => ({ ...each, ...recordedRound(ends, key) })));
  appendOutcomes(ctx, ends);
}

/** The run of `key` with this round added, for the queue: its tokens and its outcome record so far (A11-430). Nothing when the round recorded nothing. PURE. */
const recordedRound = (ends: ReadonlyMap<string, RoundEnd>, key: string): Readonly<{ outcomeRun?: OutcomeRun; tokens?: Entry["tokens"] }> => {
  const roundEnd = ends.get(key);
  return roundEnd === undefined ? {} : { outcomeRun: roundEnd.outcomeRun, ...(roundEnd.tokens === undefined ? {} : { tokens: roundEnd.tokens }) };
};

/** `queue` with the board's report on `key`'s run when its round's transcript could not be read, so no outcome record was written (A11-430). PURE. */
function reportedUnread(queue: Queue, ends: ReadonlyMap<string, RoundEnd>, key: string, at: number): Queue {
  const roundEnd = ends.get(key);
  return roundEnd !== undefined && "unread" in roundEnd ? logEvent(queue, key, at, { kind: "outcome-unread", reason: shortReason(roundEnd.unread) ?? roundEnd.unread }) : queue;
}

/**
 * Append each record the round's end made to the outcome log, and say on the board's log each round that made none, because its transcript could not be read. A log that cannot be written is said
 * there too: the run's end, which the queue already holds, is not undone for it.
 */
function appendOutcomes(ctx: PoolContext, ends: ReadonlyMap<string, RoundEnd>): void {
  for (const [key, roundEnd] of ends) {
    if ("unread" in roundEnd) log(`${key}: no outcome record was written for this round, because its tokens could not be read: ${roundEnd.unread}`);
    else appendOutcomeSaying(ctx.settings.stateDir, roundEnd.record);
  }
}

/**
 * Whether a head the reviewer's approval was carried to (A11-482, `reviewerMemory.carried`) reads as approved: it has no verdict of its own, and GitHub's review decision still counts the approval (approved, or none required). A decision that
 * asks for a review again (a ruleset that dismisses stale approvals) or for changes is GitHub's, and the head is not approved whatever the board recorded. PURE.
 */
const keepsCarriedApproval = (read: PullFeedback): boolean => read.verdictAtHead === null && (read.reviewDecision === "approved" || read.reviewDecision === null);

/**
 * A run that ends with a pull request open is footprinted at once (A11-125): the files of its open pull requests are read as the watch reads them and
 * recorded, so a queued run that shares one with it waits from now, not from the next watch. The reads answer a promise (A11-356), so a start pass can fall between the run ending and its files being recorded: that is the state of a read that
 * failed, in which nothing is recorded and the run holds its repository until a watch records the files (`overlapWait`), so the pass starts nothing that shares one with it. The same read records the head each open pull request is at as the run ends (`outcomeHeads`), which is what a
 * later push answers (A11-153), and, for a run that ends `needs-human`, which of them were changes requested (`outcomeBlocks`, A11-258). That is for a draft or ready pull request, and for a run that ends `needs-human`, which has no result: its pull requests are the
 * round's it continued. Only a draft or ready pull request's files are recorded, as before.
 */
async function recordPullsAtEnd(ctx: PoolContext, entry: Entry, outcome: Outcome): Promise<void> {
  const { codeHost, ownLogin } = ctx;
  const key = entry.ticket.key;
  const isDraftOrReady = outcome.kind === "draft-pr" || outcome.kind === "ready-pr";
  // Only a run that is asking (`needs-human`) is answered by a push, so no other kind pays for a read of its pull requests.
  const pulls = isDraftOrReady || outcome.kind === "needs-human" ? pullsOf({ outcome, review: entry.review, opened: entry.opened }) : [];
  if (pulls.length === 0) return;
  ownLogin.value ??= await codeHost.readOwnLogin();
  const self = ownLogin.value;
  if (self === null) return;
  // What is recorded is the head and files the run ended with, compared with the pull request later: read afresh, not as the sweep read them (A11-365).
  for (const { url } of pulls) codeHost.refreshPull?.(url);
  const reads = await readEach(pulls, async ({ url }) => ({ url, read: await readFeedbackOf(ctx, url, self) }));
  const readable = reads.filter((pull): pull is { url: string; read: PullFeedback } => pull.read !== null);
  if (readable.length < reads.length) {
    log(`${key}: the files and heads of its pull requests could not be read, so its repository is held until the next watch reads them`);
    return;
  }
  // The reads took time: a run that was dismissed, or handed another round, meanwhile is not recorded over from what was read before.
  const latest = ctx.store.get().entries.find((each) => each.ticket.key === key);
  if (latest?.phase !== "finished") return;
  const open = readable.filter(({ read }) => read.state === "open");
  const blocked = outcome.kind === "needs-human" ? blockedPullsOf(open) : {};
  update(ctx, (queue) => recordOutcomeBlocks(recordOutcomeHeads(isDraftOrReady ? recordPullFiles(queue, key, pullFilesOf(open)) : queue, key, headCommitsOf(open)), key, blocked));
}

/** The commit each open pull request is at, by URL, from the reads of them (A11-153): {@link pullHeadsOf} without the approval. */
export function headCommitsOf(open: readonly { url: string; read: PullFeedback }[]): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(pullHeadsOf(open)).map(([url, { head }]) => [url, head]));
}

/**
 * The head of each open pull request that has one, with whether a reviewer approved it there, by URL, from the reads of them (A11-153), and what the read said of its readiness to merge at that head
 * (A11-179: its review, its red required checks and its required checks still running, each left out when the code host did not say), and the branch it conflicts with while it conflicts (A11-293). One that GitHub gave no head for is left out: nothing can be
 * compared with it. A head `carried` names, whose approval the board carried from an equal patch (A11-482), reads approved while GitHub's decision still counts it.
 */
export function pullHeadsOf(open: readonly { url: string; read: PullFeedback }[], carried: (url: string, head: string) => boolean = () => false): Readonly<Record<string, PullHead>> {
  return Object.fromEntries(open.flatMap(({ url, read }) => {
    if (read.head === null) return [];
    const carries = carried(url, read.head) && keepsCarriedApproval(read);
    const review = carries ? "approved" : reviewAtHead(read);
    const comment = read.commentReviewAtHead;
    return [[url, { head: read.head, approved: read.approvedAtHead || carries, ...(review === undefined ? {} : { review }), ...(comment === null || comment === undefined ? {} : { commentReview: { author: comment.author, at: comment.at } }), red: read.failing,
      ...(read.pendingRequired === undefined ? {} : { pending: read.pendingRequired }), mergeable: read.mergeable, ...(read.state === "open" && read.conflicting ? { conflict: { base: read.base } } : {}) }]];
  }));
}

/** The open pull requests that read `changes-requested` at their head, by URL with that head, from the reads of them (A11-258): what a `needs-human` run ended on, for {@link pullHeadsOf}'s `review`. */
export function blockedPullsOf(open: readonly { url: string; read: PullFeedback }[]): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(pullHeadsOf(open)).filter(([, { review }]) => review === "changes-requested").map(([url, { head }]) => [url, head]));
}

/**
 * The files each open pull request changes, by URL, from the reads of them: a list GitHub cut short ends with an empty name, so only the files listed
 * hold (`footprintOf`). The watch and the end of a run both record it this way, so a run holds the same files either way (A11-125).
 */
export function pullFilesOf(open: readonly { url: string; read: PullFeedback }[]): Readonly<Record<string, readonly string[]>> {
  return Object.fromEntries(open.map(({ url, read }) => [url, read.filesComplete ? read.files : [...read.files, ""]]));
}

/**
 * Put back the tickets of finished runs that ended without a pull request and still hold the record of a move: a restore the tracker refused, or a
 * run a restart crashed. A handed-back run keeps its ticket In Progress while a person may still answer its agent, so it is left alone here, and
 * Dismiss or a later retry settles it.
 */
export async function restoreStranded(ctx: PoolContext): Promise<void> {
  const { store } = ctx;
  const stranded = store.get().entries.filter((e) => e.phase === "finished" && e.movedFrom !== undefined && !isParked(e) && !HANDED_BACK.has(e.outcome?.kind ?? "") && e.outcome?.kind !== "done");
  for (const { ticket } of stranded) await restoreAndLog(ctx, ticket.key);
}

/** {@link restoreWorkingState}, with a refusal written to the board's log: a caller that nothing waits on, and the next pass tries again. */
const restoreAndLog = (ctx: PoolContext, key: string): Promise<void> => restoreWorkingState(ctx, key).catch((err) => log(messageOf(err)));

/**
 * Put a ticket the board moved back in the state it came from, for a run that ended without a pull request. Only while the ticket is still in
 * the state the board moved it to: a person who has moved it since is left to it. Either way the record goes, once the tracker has answered.
 * Waits for the move that recorded it, which may still be on its way to the tracker. Throws, with the tracker's reason, when the tracker refuses,
 * and keeps the record, so the next pass tries again.
 */
export async function restoreWorkingState(ctx: PoolContext, key: string): Promise<void> {
  const { pendingMoves, source, store } = ctx;
  await pendingMoves.get(key);
  const entry = store.get().entries.find((e) => e.ticket.key === key);
  // A run that opened a pull request is never put back: the tracker's own integration takes its ticket from there. Nor is a review round, nor a
  // `done` run, whose ticket the board completed.
  const needsNoRecord = entry?.movedFrom === undefined || entry.review !== undefined || RESULT_KINDS.has(entry.outcome?.kind ?? "") || entry.outcome?.kind === "done";
  if (needsNoRecord) return;
  const restore = source.restoreState?.bind(source);
  if (restore !== undefined) {
    let note: string | null;
    try { note = await restore(key, entry.movedFrom); }
    catch (err) { throw new Error(`${key} could not be put back to ${entry.movedFrom.from}: ${messageOf(err)}`); }
    if (note !== null) log(note);
  }
  update(ctx, (queue) => clearMove(queue, key));
}

/** Close a parked run's workspace. Its outcome and its worktrees stay. Throws with herdr's reason when herdr refuses, so the run stays parked. */
export async function close(ctx: PoolContext, key: string): Promise<void> {
  const { herdrCall, misses, settings, store } = ctx;
  const entry = store.get().entries.find((e) => e.ticket.key === key && isParked(e));
  if (entry?.workspace === undefined) return;
  try {
    // Asked without holding the loop (A11-282): a close takes 250 ms to 1 s, and the board thread answers every write meanwhile.
    await herdrCall(["--session", settings.herdrSession, "workspace", "close", entry.workspace], HERDR_CALL_MS);
  } catch (err) {
    // A close asked beside this one (a double click, the watch unparking a run whose agent is gone) may have closed the workspace and unparked the run while herdr answered: there is nothing left to refuse.
    if (!store.get().entries.some((e) => e.ticket.key === key && isParked(e))) return;
    throw new Error(`herdr could not close ${key}'s workspace (${herdrRefusal(err)})`);
  }
  // The run is read again once herdr has closed the workspace: a person may have dismissed or retried it meanwhile.
  const parked = store.get().entries.find((e) => e.ticket.key === key && isParked(e));
  if (parked === undefined) return;
  misses.delete(runPlace(ctx, parked).name);
  updateEach(ctx, runMembers(ctx, parked), unpark);
}

