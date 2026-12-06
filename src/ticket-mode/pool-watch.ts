// @ts-check
// module: watching the runs -- each run's status from herdr, what its outcome settles, and the tick that drives a pass

import { readAgentsAsync } from "../herdr-agents.ts";
import { herdrRefusal } from "./pool-herdr.ts";
import { log, messageOf, missedAgain, publishPlace, runMembers, runPlace, sameRun, update, updateEach, writerPlace } from "./pool-state.ts";
import { close, end, headCommitsOf, pullFilesOf, pullHeadsOf, recordWrittenStep, resettleRefusedPlans, settle } from "./pool-settle.ts";
import { worktreesIn } from "./pool-paths.ts";
import { checkRound, conflictRound, feedbackRound, markResumed, observe, observePublish, recordCheckHeads, recordPullFiles, recordRepos, recordStackBase, roundsLeft, unpark, watchWorking } from "./queue/queue-transitions.ts";
import { conflictRoundLeft, type ConflictOn } from "./queue/queue-conflict-rounds.ts";
import { answerStartDialog, fill } from "./pool-start.ts";
import { closeWorkspaceLater } from "./pool-close.ts";
import { refreshStartReads } from "./pool-start-reads.ts";
import { declineSafetyPrompt, readPrompt, retellDeclined, untoldDecline } from "./pool-decline.ts";
import { trustDefectLine } from "./trust-defect.ts";
import { dialogGone, restartOnDialog } from "./pool-dialog-restart.ts";
import { join } from "node:path";
import { OUTCOME_FILE, STOP_COUNT_FILE, WAITING_FILE } from "./worker-files.ts";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { mergeBaseInto } from "./pool-base-merge.ts";
import { rerunCancelledGate } from "./pool-cancelled-gate.ts";
import { conflictLines, feedbackSince, markOutcomeStale, outcomeWritten, parseOutcome, publishResult, QUESTION_CHARS } from "./pool-outcome.ts";
import { isParked, isWatched, mergesBase, resumesOnConflict } from "./board-view/pull-status-and-notes.ts";
import { type Background, BACKGROUND_GONE, BACKGROUND_GONE_MS, type Entry, proposedEdit, type Queue, replace, SETTLED, type WorkingNote, type WriterRun, type WrittenOutcome } from "./queue/queue-entries-and-outcomes.ts";
import { deadlineOf, wakeRefused } from "./wait-on/wait-note.ts";
import { wakePrompt } from "./wait-on/wait-prompt.ts";
import { reseatMoved, resumeAfterRestart, sendToAgentAsync, watchIdle } from "./pool-resume.ts";
import { sessionResultsFrom } from "./session-answers.ts";
import { fleetJobStatusVia, type WaitSeams } from "./wait-on/wait-read.ts";
import { judgedWait, pollWhenDue } from "./wait-on/wait-watch.ts";
import type { Judged } from "./wait-on/wait-verdict.ts";
import type { Woke } from "./wait-on/wait-types.ts";
import { paneBackgroundWork } from "./background-work.ts";
import { holdAllowance, holdChanges, readAllowance, releaseAllowance, resumeAfterReset } from "./allowance.ts";
import { endPublish, endWriter, finishWriter } from "./pool-board-runs.ts";
import { finishCheckRun } from "./pool-check-runs.ts";
import { isCheckRun, MIGRATION_LIMIT_MS, VERIFIER_LIMIT_MS } from "./after-merge/verify.ts";
import { afterConflictCleared, stackBaseIn } from "./stack-rebase.ts";
import { moveOutcomeHeads, recordBlockAsked, recordOutcomeHeads, recordPullHeads, recordStaleBlock } from "./queue/queue-pull-heads.ts";
import { blockRoundLine, blocksToAnswer, isStaleBlockNote, type StaleBlock, staleBlockNote, stampedBlocks } from "./board-view/stale-block.ts";
import { isReviewerDialogNote, reviewerDialogNote } from "./board-view/reviewer-dialog-note.ts";
import { recordReviewerDialog } from "./queue/queue-reviewer-dialog.ts";
import { holdStarts, observeWriter, releaseStarts, writerResumed, writerWaiting } from "./queue.ts";
import { openPulls, type PullHead } from "./board-view/view-types-and-filters.ts";
import type { PullFeedback } from "../plugins/contracts/code-host.ts";
import { reviewerLines } from "./pool-reviewers.ts";
import { prepareStandoff } from "./pool-deciding.ts";
import { startStandoffRound } from "./pool-standoff.ts";
import { type PoolContext } from "./pool-context.ts";
import { readFeedbackOf } from "./read-feedback.ts";
import { forceDrain } from "./pool-drain.ts";
import { releaseTicketWaits } from "./pool-ticket-wait.ts";
import { settleQueuedRounds } from "./pool-round-pulls.ts";
import { recordWaits } from "./queue/queue-long-waits.ts";
import { recordReservations } from "./queue/queue-reserve.ts";
import { ageHolds } from "./ci-spend/hold.ts";
import { watchCiSpend } from "./ci-spend/watch.ts";
import { joinRunning, readEach } from "./pool-reads.ts";
import { readoptCrashed } from "./pool-readopt.ts";
import { answerChecks, type CheckAnswer } from "./pool-checks.ts";
import type { RoundOptions } from "./queue/queue-cap.ts";
import { answerQueue, type QueueAnswer } from "./pool-merge-queue.ts";
import { recordQueueHeads } from "./queue/queue-merge-queue.ts";
import { foreignRedsOf } from "./pool-foreign-checks.ts";
import { reseatRuns } from "./pool-reseat.ts";
import { reconcileExposure } from "./pool-exposure.ts";
import { refreshHostAlerts } from "./host-alerts.ts";
import { markedHeads, mergeNote } from "./board-view/not-merging.ts";
import { recordMergeNote } from "./queue/queue-merge-note.ts";
import type { MergeFlow } from "../plugins/contracts/code-host.ts";
import { sweepRunTmp } from "./run-isolation.ts";
import { retryCrashed } from "./pool-crash-retry.ts";
import { recoverCrashed } from "./pool-crash-recovery.ts";
import { recordOpenedPulls, watchWaitedPulls } from "./pool-wait-pulls.ts";
import { noteUnreadPulls, syncUnreadPulls } from "./pool-unread-pulls.ts";
import { freshAgentOnce } from "./pool-fresh-agent.ts";

/** The longest a publish run may take. Posting a few messages takes a minute or two. */
const PUBLISH_LIMIT_MS = 30 * 60_000;

const HOUR_MS = 60 * 60_000;
/** The longest a quick new-ticket run may take, from its start. */
const WRITER_LIMIT_MS = 30 * 60_000;
/**
 * The longest a grill new-ticket run may work, from its start or from the person's last answer: it waits on the person between its questions, so it
 * has longer. The person can stop it.
 */
const WRITER_GRILL_LIMIT_MS = 4 * 60 * 60_000;
/**
 * The longest a grill new-ticket run waits for the person to answer its question, from when its agent ended its turn with it. A run nobody answers
 * is failed, saying so (A11-129).
 */
const WRITER_ANSWER_WAIT_MS = 4 * 60 * 60_000;
/** What a grill run's card says its agent waits on, when no question can be read from the stop hook's file. */
const WAITING_LINE = "Its agent is waiting for you in its terminal.";

/** What the board tells a worker whose run is idle with no background work to wake it, once (A11-85). */
const BACKGROUND_GONE_PROMPT = "your background work is gone; check it and carry on";

/** How long a pass waits for one of herdr's listings, in ms: the cut a synchronous `herdr` call has always had. The wait holds no loop (A11-282). */
const HERDR_READ_MS = 30_000;

/** What herdr answers for a seat or pane that has ended, which every caller reads as gone and which the journal does not need on every pass. */
const GONE_ANSWERS = ["agent_not_found", "pane_not_found"];

/**
 * A call to herdr that holds no loop (A11-282), saying herdr's own refusal on stderr when it fails, as the synchronous `herdrRun` did: a herdr that is down left its error in the journal on every pass, and the watch that
 * stops on it must not do so in silence. The refusal is still thrown, for the caller that reads it.
 */
const listingRun = (ctx: PoolContext) => (args: string[]): Promise<string> => ctx.herdrAsync(args, HERDR_READ_MS).catch((err: unknown) => {
  const said = String((err as Error)?.message ?? err).split("\n").slice(1).join(" ").trim() || String((err as Error)?.message ?? err).split("\n")[0];
  if (!GONE_ANSWERS.some((answer) => said.includes(answer))) process.stderr.write(`${said}\n`);
  throw err;
});

/** Whether the run of `key` is still running in the queue as it is now: its pane was read, or its worker prompted, without holding the loop (A11-282). */
const stillRunning = (ctx: PoolContext, key: string): boolean => ctx.store.get().entries.find((e) => e.ticket.key === key)?.phase === "running";

/** A finished run that is not parked, whose outcome file the pool could not read (A11-118). */
const isUnreadable = (entry: Entry): boolean => entry.phase === "finished" && !isParked(entry) && entry.outcome?.kind === "needs-human" && entry.outcome.unreadable === true;

/**
 * Each finished run whose outcome file was unreadable is checked again on every pass (A11-118). A file written after the run ended is read: a
 * corrected one ends the run on its real outcome, so the board moves it off Needs you without a Dismiss. A file that is still wrong changes nothing.
 */
/** Whether a fresh outcome of an unreadable finished run ends it: a valid one other than `working`, which takes no note once a run has ended (A11-118). PURE. */
const endsUnreadable = (fresh: WrittenOutcome | null): fresh is WrittenOutcome =>
  fresh !== null && fresh.kind !== "working" && !(fresh.kind === "needs-human" && fresh.unreadable === true);

/** The log line of a worker the board prompted for its wait, once (A11-245). PURE. */
const wakeLine = (who: string, woke: Woke): string =>
  `${who} was prompted once ${woke.why === "late" ? "because its wait passed its deadline" : `because what it waited on ${woke.why === "failed" ? "failed" : "finished"}`}`;

/**
 * How a publish run ended, as the publisher plugin reads its outcome (A11-161). A run that was started before the publisher was switched off still ends, and is read by core's own protocol,
 * which every publisher shares: nothing of a chat service is in it.
 */
const readPublishResult = ({ publisher }: PoolContext, outcomeText: string, dir: string) => (publisher === undefined ? publishResult(outcomeText, dir) : publisher.result(outcomeText, dir));

/** The run `entry` is, as the queue holds it now, or undefined when it is no longer a finished run. */
const finishedNow = (ctx: PoolContext, entry: Entry): Entry | undefined => {
  const current = ctx.store.get().entries.find((each) => each.ticket.key === entry.ticket.key);
  return current?.phase === "finished" ? current : undefined;
};

/**
 * Read the open pull requests of each finished run, and queue a review round for each run whose pull requests got new feedback since its last
 * round ended: a review, a comment or an inline comment by anyone but the workers' account, or a pull request that conflicts with its base; or a check that is
 * red at a head the board has not answered, once for each head, with the failing checks and their log lines (A11-154, {@link answerChecks}). A watched run gets all of
 * that. Any other run {@link resumesOnConflict} names, such as one parked on a question, one that ended needs-human, and one that crashed, gets its conflict and its red
 * checks alone (A11-89): its workspace is closed, then a round is queued, so a question it parked on is not answered by a new comment. A check that failed for an
 * infrastructure reason is rerun first, and named, and no worker gets it. An approved, armed pull request that is BLOCKED behind a cancelled run of its required check has the cancelled run rerun, once for the head ({@link rerunCancelledGate}, A11-342). Every finished run's read records the files its open pull requests change, which is its
 * footprint while it is held (a draft too). A run whose pull request could not be read is asked again next time, and one merged or closed since is left alone.
 */
export function watchFeedback(ctx: PoolContext): Promise<void> {
  return joinRunning(WATCHING, ctx, () => watchEach(ctx));
}

const WATCHING = new WeakMap<object, Promise<void>>();

/** {@link watchFeedback}, one pass. */
async function watchEach(ctx: PoolContext): Promise<void> {
  const { codeHost, now, store } = ctx;
  // What each ticket's pushes cost in CI is read on the same cadence, whether or not a pull request is finished: a live worker's pushes are the ones that cost (A11-261). It never throws and the watch does not wait for it.
  void watchCiSpend(ctx);
  clearOverStaleBlocks(ctx);
  // A queued round holds the files of the pull requests it names until one is read merged or closed, and no sweep of a finished run reads a queued one (A11-298): before the finished runs, which may return early.
  await settleQueuedRounds(ctx);
  const finished = store.get().entries.filter((entry) => entry.phase === "finished" && openPulls(entry).length > 0);
  syncUnreadPulls(ctx);
  if (finished.length === 0) return;
  const self = ctx.ownLogin.value ?? await ctx.ownLogin.readOnce(codeHost);
  if (self === null) return log("the GitHub account the workers use could not be read, so no pull request's feedback was read");
  // Every finished run's pull requests are read before any is answered: a red check that another run's pull request fails too is not this run's (A11-179), and that is known only once they are all read.
  const reads = await readFeedback(ctx, finished, self);
  const foreign = foreignRedsOf(ctx, reads.map(({ entry, reads: pulls }) => ({ entry, open: pulls.filter((pull): pull is { url: string; read: PullFeedback } => pull.read?.state === "open") })));
  let queued = false;
  const recorded: string[] = [];
  for (const { entry: read, reads: pulls } of reads) {
    // Each run is looked at as the queue holds it when its turn comes, and again after the reads that take time below: a run that was stopped, dismissed or handed a round meanwhile is not acted on from the copy this watch began with (A11-356).
    const first = finishedNow(ctx, read);
    if (first === undefined) continue;
    let entry: Entry = first;
    const unread = pulls.filter(({ read }) => read === null).map(({ url }) => url);
    noteUnreadPulls(ctx, entry, unread);
    if (unread.length > 0) {
      log(`${entry.ticket.key}: the feedback on ${unread.join(", ")} could not be read, so it was not checked; the next watch asks again`);
      continue;
    }
    const readable = pulls.filter((pull): pull is { url: string; read: PullFeedback } => pull.read !== null);
    const open = readable.filter(({ read }) => read.state === "open");
    const afterHeads = await recordRead(ctx, entry, readable);
    if (afterHeads === undefined) continue;
    entry = afterHeads;
    recorded.push(entry.ticket.key);
    const afterGate = await answerReadPulls(ctx, entry, open);
    if (afterGate === undefined) continue;
    entry = afterGate;
    if (!resumesOnConflict(entry)) {
      // A run no worker is woken for, such as one handed to a person, still has the base merged into its pull requests (A11-293): the free update, and the record of a real conflict for its card and its Respond.
      if (mergesBase(entry)) await mergeBaseOf(ctx, entry, open);
      continue;
    }
    const checks = await answerChecks(ctx, entry, open, foreign);
    const afterChecks = finishedNow(ctx, entry);
    if (afterChecks === undefined) continue;
    entry = afterChecks;
    const removals = await answerQueue(ctx, entry, open);
    // A reviewer's verdict is read by `reviewerLines`, which asks for a round only on requested changes; its reviews are not feedback here.
    const reviewer = isWatched(entry) ? await reviewerLines(ctx, entry, openPulls(entry).map((pr) => pr.url)) : [];
    const afterReviewer = finishedNow(ctx, entry);
    if (afterReviewer === undefined) continue;
    entry = afterReviewer;
    // A review that has requested changes for longer than the stale-block limit with no push and no round is answered by a round of the board's own (A11-352), as Respond would: no person has to press it.
    const blocks = blocksToAskNow(ctx, entry.ticket.key, reviewer);
    const unanswered = blocks.map(blockRoundLine);
    // A pull request that conflicts or is behind has the base merged into it before a worker is asked (A11-286), unless a round starts in this pass for something else: its worker then finds the branch where it left it, and is told of the conflict.
    if (!startsAnotherRound(entry, readable, [checks.feedback, removals.feedback, removals.conflict, ...reviewer, ...unanswered])) {
      const afterMerge = await mergeBaseOf(ctx, entry, open);
      if (afterMerge === undefined) continue;
      entry = afterMerge;
    }
    if (isWatched(entry)) {
      await prepareStandoff(ctx, entry);
      const lines = [feedbackSince(readable, entry.finishedAt ?? 0, ctx.baseMerges), checks.feedback, removals.feedback, removals.conflict, ...reviewer, ...unanswered]
        .filter((line): line is string => line !== null);
      // A re-review that stayed not convinced at an unchanged head is routed to the planner or the worker, once for each head (A11-290), when no other round is due: feedback of another kind is answered first, and the stand-off is still open when that round ends.
      if (lines.length === 0 && routeStandoff(ctx, entry.ticket.key)) queued = true;
      else if (lines.length === 0) recordWithoutRound(ctx, entry, checks, removals);
      else {
        recordQueueAnswer(ctx, entry, removals.heads);
        if (blocks.length > 0) update(ctx, (queue) => recordBlockAsked(queue, entry.ticket.key, Object.fromEntries(blocks.map(({ url, head }) => [url, head]))));
        // A round that answers only checks which count toward no cap (A11-343) is not one of the board's own rounds, and a run that has used them goes to the planner and not to a person.
        update(ctx, (queue) => feedbackRound(queue, entry.ticket.key, lines.join("\n"), now(), checks.heads, conflictAware(ctx, checksRoundOptions(checks, lines), { readable, lines })));
        queued = true;
      }
      continue;
    }
    if (await resumeUnwatched(ctx, entry, readable, checks, removals)) queued = true;
  }
  flagRecorded(ctx, recorded);
  if (queued) void tick(ctx);
}

/**
 * The feedback on every open pull request of the `finished` runs, read a few at a time (A11-356). The reads take time, and a run that stopped, was dismissed or was handed a round meanwhile is not acted on with what was read before it: it is left
 * out, and the others are returned as the queue holds them now.
 */
async function readFeedback(ctx: PoolContext, finished: readonly Entry[], self: string): Promise<{ entry: Entry; reads: { url: string; read: PullFeedback | null }[] }[]> {
  const pulls = finished.flatMap((entry) => openPulls(entry).map(({ url }) => ({ entry, url })));
  const answers = await readEach(pulls, ({ url }) => readFeedbackOf(ctx, url, self));
  return finished.flatMap((entry) => {
    const current = finishedNow(ctx, entry);
    return current === undefined ? [] : [{ entry: current, reads: pulls.flatMap(({ entry: owner, url }, at) => (owner === entry ? [{ url, read: answers[at] }] : [])) }];
  });
}

/** One pass: watch the live runs, then fill free slots. Passes never overlap; a call during a pass runs one more pass after it. */
export async function tick(ctx: PoolContext): Promise<void> {
  const pass = ctx.tickState;
  if (pass.busy) {
    pass.again = true;
    return;
  }
  pass.busy = true;
  try {
    do {
      pass.again = false;
      await watch(ctx);
      // A run whose restored pane lost its environment is started again with it, before it is resumed (A11-279).
      const reseating = reseatRuns(ctx);
      if (reseating !== null) await reseating;
      // The board's and the terminal's serves are checked and put back, at the instance's first pass and as it runs (A11-279).
      const checking = reconcileExposure(ctx);
      if (checking !== null) await checking;
      // What is wrong with the host is put on the board's banner after the serves, so a serve that came back clears its alert in this pass; the slow reads of the host run beside the pass, not in it (A11-279).
      refreshHostAlerts(ctx);
      // The private temp directories of runs that hold no workspace any more are removed, within a budget of entries a pass (A11-279).
      const sweeping = sweepRunTmp(ctx);
      if (sweeping !== undefined) await sweeping;
      // A draining update's deadline (A11-169): the runs still live are stopped and queued again before the pass fills slots, which a drain starts nothing in.
      const draining = forceDrain(ctx);
      if (draining !== null) await draining;
      // A run whose worker waits on a ticket not done lets go of its slot and its files, and is queued behind it, before the pass fills slots (A11-272).
      const releasing = releaseTicketWaits(ctx);
      if (releasing !== null) await releasing;
      // A run held for its ticket's CI spend has seen one more pass; after two it is released, and this pass's fill may start it (A11-261).
      ageCiHolds(ctx);
      // A run that crashed on a transient network error is queued again once its back-off has passed, so this pass's fill may start it (A11-345).
      retryCrashed(ctx);
      // One that used its retries is queued again once its back-off has passed and the board's own network calls succeed (A11-399).
      recoverCrashed(ctx);
      // What a start is decided on is read beside the pass, and a read that ends wakes it (A11-364): the fill below awaits none, and decides from what was last recorded.
      refreshStartReads(ctx, () => tick(ctx));
      await fill(ctx);
      // After the fill, which decides who starts: what each queued run waits on, and since when, so a wait on the same ticket for hours is listed (A11-298). Written only when a wait began, changed or ended.
      noteWaits(ctx);
    } while (pass.again);
  } finally {
    pass.busy = false;
  }
}

/**
 * Record on each queued run which ticket it waits on and since when (`recordWaits`), and which has waited on files long enough to hold a reservation (`recordReservations`, A11-556, after `tickets.overlapReserveMinutes` of `ctx.settings`).
 * The queue of `ctx.store` is written only when a wait began, changed or ended.
 */
function noteWaits(ctx: PoolContext): void {
  const queue = ctx.store.get();
  const at = ctx.now();
  const next = recordReservations(recordWaits(queue, at), at, ctx.settings.overlapReserveMinutes * 60_000);
  if (next !== queue) ctx.store.set(next);
}

/** Read each live and parked run's status once: record any live run that has ended, and resume any parked one a person has answered. */
async function watch(ctx: PoolContext): Promise<void> {
  const { claudeSessions, session } = ctx;
  // The two listings are asked of herdr without holding the loop (A11-282): a synchronous call held every write and every card for as long as herdr took, on every pass.
  const agents = await readAgentsAsync(listingRun(ctx), session);
  if (agents === null) return;
  const status = new Map(agents.map((agent) => [agent.label, agent.status]));
  for (const [workspace, id] of await readSessionIds(ctx)) claudeSessions.set(workspace, id);
  readoptCrashed(ctx, agents);
  // A run whose workspace a restart brought back under a new id is reached there; then a run left at a prompt is resumed in this pass, before the watch below could end it for having no outcome (A11-279).
  reseatMoved(ctx, agents);
  // Each step that may ask herdr is awaited only when it has something to ask, so a quiet pass takes no turn of the event loop that no test waits for (A11-282).
  const resumed = resumeAfterRestart(ctx, status);
  await watchRunning(ctx, status, resumed instanceof Promise ? await resumed : resumed);
  watchParked(ctx, status);
  rereadUnreadable(ctx);
  // A card parked on a plan refusal is checked again with this release's checks, before the unrouted-human-wait signal counts it (A11-487); awaited only when one is due.
  const resettling = resettleRefusedPlans(ctx);
  if (resettling !== null) await resettling;
  if (ctx.store.get().publish?.phase === "running") await watchPublish(ctx, status);
  if ((ctx.store.get().writers ?? []).some((run) => run.phase === "running")) await watchWriters(ctx, status);
}

/**
 * Claude session ids by workspace id. Keyed by WORKSPACE, not by agent name as `readAgentSessions` is: herdr names an agent only when its
 * `agent start` completes, and a start that a dialog held up past its wait never does (measured 2026-10-13, `name: null` on a running worker).
 */
async function readSessionIds(ctx: PoolContext): Promise<Map<string, string>> {
  const { settings } = ctx;
  try {
    const agents = JSON.parse(await listingRun(ctx)(["--session", settings.herdrSession, "agent", "list"]))?.result?.agents;
    if (!Array.isArray(agents)) return new Map();
    return new Map(agents.filter((a) => a?.workspace_id && a?.agent_session?.value).map((a) => [String(a.workspace_id), String(a.agent_session.value)]));
  } catch {
    return new Map();
  }
}

/**
 * Each running run's status, from one listing (label -> status): record its repositories, answer a start dialog, or end it. A batch's run is
 * watched once, through its first ticket: the others have no agent of their own. A run `resumed` this pass is not ended for having no outcome, nor woken for its wait or told of a decline: the status read
 * before its resume prompt is not its answer to it, and the resume already says to re-check its waits. Every run still running is watched for sitting idle at a prompt ({@link watchIdle}, A11-279).
 */
async function watchRunning(ctx: PoolContext, status: ReadonlyMap<string, string>, resumed: ReadonlySet<string>): Promise<void> {
  const { misses, startedHere, store } = ctx;
  const watched = new Set<string>();
  for (const listed of store.get().entries.filter((e) => e.phase === "running")) {
    // The panes are read without holding the loop (A11-282), so the queue moves while a run is watched: each run is taken as the queue holds it now, and one that ended meanwhile is left.
    const entry = store.get().entries.find((e) => e.ticket.key === listed.ticket.key);
    if (entry?.phase !== "running") continue;
    const key = entry.ticket.key;
    const { name, dir, folder } = runPlace(ctx, entry);
    if (watched.has(name)) continue;
    watched.add(name);
    const seen = status.get(name);
    if (seen === undefined || seen === "unknown") {
      if (missedAgain(ctx, name)) end(ctx, entry, { kind: "crashed", reason: seen === undefined ? "its herdr workspace is gone" : "herdr finds no agent in its workspace" });
      continue;
    }
    misses.delete(name);
    if (["working", "idle", "done"].includes(seen)) startedHere.delete(name);
    const repos = worktreesIn(folder);
    if (repos.join("\n") !== entry.repos.join("\n")) update(ctx, (queue) => recordRepos(queue, key, repos));
    // The pull requests the worker opened so far are the run's, whatever its outcome will list (A11-358).
    await recordOpenedPulls(ctx, { ...entry, repos });
    const sitting = !["working", "idle", "done"].includes(seen);
    // A worker out of Claude allowance waits for the reset (A11-434): its limit menu is no dialog for a person, and its idle agent has not stopped.
    const outOfAllowance = await watchAllowance(ctx, entry, seen);
    if (!stillRunning(ctx, key) || (outOfAllowance && sitting)) continue;
    if (sitting && await answerStartDialog(ctx, runPlace(ctx, entry))) {
      dialogGone(ctx, entry);
      continue;
    }
    // A dialog that is not a start dialog (A11-174): a Claude Code safety prompt is answered No and the agent told why, any other is left for a person, with its first line.
    const prompt = sitting ? await readPrompt(ctx, runPlace(ctx, entry)) : null;
    if (prompt !== null && await declineSafetyPrompt(ctx, entry, runPlace(ctx, entry), prompt)) {
      dialogGone(ctx, entry);
      continue;
    }
    // The pane was read without holding the loop: a run stopped or ended meanwhile is not observed, nor ended for having no outcome.
    if (!stillRunning(ctx, key)) continue;
    if (restartOnDialog(ctx, entry, prompt)) continue;
    const promptLine = trustDefectLine(ctx, entry, prompt);
    updateEach(ctx, runMembers(ctx, entry), (queue, member) => observe(queue, member, seen, promptLine, ctx.now()));
    const latest = () => store.get().entries.find((e) => e.ticket.key === key) ?? entry;
    const current = latest();
    const outcomePath = join(dir, OUTCOME_FILE);
    // The step the worker says it is on is read while it works, so the page shows it as the worker moves on (A11-219).
    recordWrittenStep(ctx, current);
    if ((seen === "idle" || seen === "done") && outcomeWritten(dir)) {
      settle(ctx, current, parseOutcome(readFileSync(outcomePath, "utf8"), { talk: current.talk === true }));
      // A run still running after its outcome was read wrote `working`: its idle clock runs, and may mark it stalled. A decline it was not yet told of is told now, not to a run that just ended.
      if (sameRun(ctx, current)) {
        // A run resumed this pass already has the one prompt it needs: its wake and its decline wait for a status read after it (A11-279). One out of allowance is not stalled, nor idle at a prompt (A11-434).
        if (resumed.has(name) || outOfAllowance) continue;
        // A plan attach or a result write being tried again keeps its retry note on the card for minutes: the stall watch must not read that as an agent gone quiet, nor prompt the agent (A11-216, A11-304).
        if (!ctx.attachRetries.has(name) && !ctx.writeRetries.has(name)) await watchStall(ctx, current, seen);
        // The pull requests it waits on or opened are read like the run's own: a review asking for changes on one is told to it at once, not at its `until` (A11-358).
        watchWaitedPulls(ctx, latest(), seen);
        await retellDeclined(ctx, latest(), runPlace(ctx, entry), seen);
        await watchIdle(ctx, latest(), seen);
      }
      continue;
    }
    // An idle run out of allowance has not stopped without an outcome, and is not resumed: the allowance is what it waits for (A11-434).
    if (outOfAllowance) continue;
    // The message a refused one waits for, before an idle run with no outcome is called over: the status read before it is not the agent's answer to it (A11-174).
    const justTold = await retellDeclined(ctx, current, runPlace(ctx, entry), seen);
    if (!stillRunning(ctx, key)) continue;
    if (seen === "working") await watchStall(ctx, latest(), seen);
    else if (!justTold && !resumed.has(name) && stoppedWithNoOutcome(ctx, latest(), seen)) endWithNoOutcome(ctx, latest());
    await watchIdle(ctx, latest(), seen);
  }
  // What was read of a wait belongs to a run that is still running: a run that ended or was stopped leaves nothing behind.
  for (const name of ctx.waitPolls.keys()) if (!watched.has(name)) ctx.waitPolls.delete(name);
  for (const name of ctx.pullReadAt.keys()) if (!watched.has(name)) ctx.pullReadAt.delete(name);
}

/**
 * Read whether a running run's worker is out of Claude allowance, on the status this pass read, and hold or release it as Waiting: allowance on every member of the run (A11-434). Each change is logged once.
 * A run held holds every start until its reset, and is resumed once the reset has passed (`resumeAfterReset`). True while it is held: the caller neither ends it nor treats its limit menu as a dialog.
 */
async function watchAllowance(ctx: PoolContext, entry: Entry, seen: string): Promise<boolean> {
  const read = await readAllowance(ctx, entry, runPlace(ctx, entry), seen);
  const current = ctx.store.get().entries.find((e) => e.ticket.key === entry.ticket.key);
  if (current?.phase !== "running") return false;
  const who = entry.batch ?? entry.ticket.key;
  // What cannot be read now keeps the hold the run has: only a read that says the allowance is not spent drops it.
  if (read.state === "unknown") {
    if (current.allowance !== undefined) await resumeAfterReset(ctx, current, runPlace(ctx, current), seen);
    return current.allowance !== undefined;
  }
  if (read.state === "clear") {
    if (current.allowance === undefined) return false;
    updateEach(ctx, runMembers(ctx, current), releaseAllowance);
    // The allowance is the account's: a run that answered again says it is back for every run, so the hold on starts goes with it.
    update(ctx, releaseStarts);
    log(`${who} is no longer out of Claude allowance: its hold and the hold on starts are dropped`);
    return false;
  }
  const { spent } = read;
  if (current.allowance === undefined) log(`${who} is out of Claude allowance until ${new Date(spent.until).toISOString()}: held as Waiting: allowance, not ended ("${spent.text}")`);
  const at = ctx.now();
  if (holdChanges(current, spent)) updateEach(ctx, runMembers(ctx, current), (queue, member) => holdAllowance(queue, member, spent, at));
  // The allowance is the account's, not the run's: no other run starts until the reset, and the run is resumed once it has passed.
  const queue = ctx.store.get();
  if (holdStarts(queue, spent) !== queue) update(ctx, (latest) => holdStarts(latest, spent));
  const held = ctx.store.get().entries.find((e) => e.ticket.key === entry.ticket.key);
  if (held?.allowance !== undefined) await resumeAfterReset(ctx, held, runPlace(ctx, held), seen);
  return true;
}

/** The run `entry`, whose agent stopped with no outcome file, gets one fresh agent on its own branch (A11-490); the second time, it ends `no-outcome`, as it did. `ctx` is the pool's. */
function endWithNoOutcome(ctx: PoolContext, entry: Entry): void {
  if (!freshAgentOnce(ctx, entry, { site: "no-outcome", why: "it stopped without writing an outcome" })) end(ctx, entry, { kind: "no-outcome" });
}

/**
 * Whether a running agent with no outcome file has stopped: it is done, or it went idle after it was seen working. An idle agent whose decline of a safety prompt it has not
 * been told of is not over: the message is what it waits for (A11-174). PURE.
 */
function stoppedWithNoOutcome(ctx: PoolContext, entry: Entry, seen: string): boolean {
  if (seen === "done") return true;
  if (seen !== "idle" || entry.seenWorking !== true) return false;
  return !untoldDecline(ctx, entry);
}

/**
 * Move a working run's idle clock on `seen`, and log once when the run is first marked stalled. A run that declared the events it waits on has them read, off the tick, while it is idle (A11-245); when the board first
 * judges the wait over, or past its deadline, the note's `woke` says so, and the worker is prompted once. Nothing is ended and no key is sent.
 */
async function watchStall(ctx: PoolContext, entry: Entry, seen: string): Promise<void> {
  const { now, settings, stallMs, store, waitPolls } = ctx;
  const { name } = runPlace(ctx, entry);
  const find = () => store.get().entries.find((e) => e.ticket.key === entry.ticket.key)?.working;
  const before = find();
  const wasResumed = before?.resumed === true;
  const background = seen === "working" ? null : await paneBackground(ctx, entry);
  if (before !== undefined && (seen === "idle" || seen === "done")) pollWhenDue(waitPolls, name, before, now, waitSeamsOf(ctx, entry, before));
  const judged = before === undefined ? null : judgedWait(waitPolls, name, before);
  // One time for every ticket of a batch, so a wake they share carries the same `at` on each.
  const at = now();
  updateEach(ctx, runMembers(ctx, entry), (queue, member) => watchWorking(queue, member, seen, at, stallMs, background, judged));
  const note = find();
  if (before?.stalled !== true && note?.stalled === true) log(stallLine(entry.batch ?? entry.ticket.key, note, settings.stallMinutes));
  if (!wasResumed && note?.resumed === true) await promptBackgroundGone(ctx, entry);
  if (before?.woke === undefined && note?.woke !== undefined) await wakeWorker(ctx, entry, note, note.woke, judged);
}

/** The log line of a run first marked stalled on its `working` note: which of the reasons stalled it (A11-85, A11-236, A11-245). PURE. */
function stallLine(who: string, note: WorkingNote, stallMinutes: number): string {
  if (note.stallReason === BACKGROUND_GONE) return `${who} wrote working with no background work running for ${BACKGROUND_GONE_MS / 60_000} minutes, so nothing will wake it: marked stalled, and told once to check its background work: ${note.reason}`;
  if (note.waits !== undefined && note.stallReason !== undefined) return `${who} is stalled on its declared wait (${note.stallReason}): ${note.reason}`;
  // The only other reason a note carries is the one that names what it waited on past the end of its wait.
  if (note.stallReason !== undefined) return `${who} was waiting on background work and has been idle past the end of its wait, with no newer outcome (${note.stallReason}): ${note.reason}`;
  return `${who} has been idle for ${stallMinutes} minutes or more since it wrote working, with no newer outcome: ${note.reason}`;
}

/**
 * What the board reads a run's declared wait with: the code host, the tracker, the `fleet` program and the session's answers, or the seams a test gave. The answers are those given for THIS declaration (the note's `at`) to any
 * ticket of the run, so an answer given for an earlier declaration never finishes a later one (A11-275).
 */
function waitSeamsOf(ctx: PoolContext, entry: Entry, note: WorkingNote): WaitSeams {
  const { codeHost, source, deps, settings } = ctx;
  const keys = runMembers(ctx, entry).map((member) => member.ticket.key);
  return {
    codeHost, source, fleetJobStatus: deps.waitSeams?.fleetJobStatus ?? fleetJobStatusVia(), sessionResult: sessionResultsFrom(settings.stateDir, keys, note.at),
    ...(deps.waitSeams?.readTimeoutMs === undefined ? {} : { readTimeoutMs: deps.waitSeams.readTimeoutMs }),
  };
}

/**
 * Prompt a run's worker, once, for the wait the note's `woke` says ended or passed its deadline (A11-245). `woke` was written to the note before this is called, so a restart or a repeated tick never sends it twice. A prompt herdr
 * refuses is counted and the wake is offered again on the next pass, up to {@link MAX_WAKE_TRIES}, after which the run is marked stalled with the refusal.
 */
async function wakeWorker(ctx: PoolContext, entry: Entry, note: WorkingNote, woke: Woke, judged: Judged | null): Promise<void> {
  const who = entry.batch ?? entry.ticket.key;
  const text = wakePrompt(woke, note.waits === undefined ? null : judged?.verdict ?? null, deadlineOf(note));
  const refusal = await sendToAgentAsync(ctx, runPlace(ctx, entry), text);
  if (refusal === null) return log(wakeLine(who, woke));
  updateEach(ctx, runMembers(ctx, entry), (queue, member) => replace(queue, member, (held) => (held.working === undefined ? held : { ...held, working: wakeRefused(held.working, refusal, woke) })));
  log(`${who} could not be prompted for its wait: ${refusal}`);
}

/**
 * The background work a run's pane shows, as the board's {@link Background}: `live` when its status line counts a shell or a Monitor, `none` when
 * it counts neither, and null when herdr cannot read the pane, so the thirty-minute rule decides alone.
 */
async function paneBackground(ctx: PoolContext, entry: Entry): Promise<Background> {
  const { herdrCall, settings } = ctx;
  if (entry.pane === undefined) return null;
  try {
    const counts = paneBackgroundWork(await herdrCall(["--session", settings.herdrSession, "pane", "read", entry.pane, "--source", "visible", "--lines", "6"], HERDR_READ_MS));
    return counts.shells + counts.monitors > 0 ? "live" : "none";
  } catch {
    return null;
  }
}

/** Tell a run's worker, once, that its background work is gone: it checks it and carries on. A refusal is said, and nothing else is sent. */
async function promptBackgroundGone(ctx: PoolContext, entry: Entry): Promise<void> {
  const refusal = await sendToAgentAsync(ctx, runPlace(ctx, entry), BACKGROUND_GONE_PROMPT);
  if (refusal !== null) log(`${entry.batch ?? entry.ticket.key} could not be told its background work is gone: ${refusal}`);
}

/**
 * Each parked run's status, from the same listing: one whose agent works again resumes, one that wrote a new outcome has ended again, and one
 * whose workspace is gone is unparked.
 */
function watchParked(ctx: PoolContext, status: ReadonlyMap<string, string>): void {
  const { misses, store } = ctx;
  const watched = new Set<string>();
  for (const entry of store.get().entries.filter(isParked)) {
    const { name } = runPlace(ctx, entry);
    if (watched.has(name)) continue;
    watched.add(name);
    const seen = status.get(name);
    if (seen === undefined) {
      if (missedAgain(ctx, name)) {
        misses.delete(name);
        closeLeftWorkspace(ctx, entry);
        updateEach(ctx, runMembers(ctx, entry), unpark);
      }
      continue;
    }
    misses.delete(name);
    const fresh = newOutcome(ctx, entry);
    if (seen === "working") {
      if (fresh === null) resume(ctx, entry);
      else markLive(ctx, entry);
    }
    else if (fresh !== null && (seen === "idle" || seen === "done")) {
      markLive(ctx, entry);
      settle(ctx, store.get().entries.find((e) => e.ticket.key === entry.ticket.key) ?? entry, fresh);
    }
  }
}

/**
 * Close the workspace of a parked run herdr no longer lists an agent for, by its id, as it is unparked (A11-154): left open, it would keep the run's herdr name and Claude session,
 * and the round that starts next would open beside it. A workspace that is gone already is no refusal worth saying; any other is logged, and the run is unparked as it was.
 */
function closeLeftWorkspace(ctx: PoolContext, entry: Entry): void {
  const { workspace } = entry;
  if (workspace === undefined) return;
  // Asked beside the pass (A11-282): the pass's fill waits for it, so the round that starts next never opens beside it.
  closeWorkspaceLater(ctx, workspace, (err) => {
    if (!herdrRefusal(err).includes("workspace_not_found")) log(`${entry.ticket.key}: its workspace ${workspace} could not be closed as the run was unparked (${herdrRefusal(err)})`);
  });
}

/** Mark a parked run live again with a fresh stop count. An outcome file written since it parked stays: it is the run's new outcome. */
function markLive(ctx: PoolContext, entry: Entry): void {
  rmSync(join(runPlace(ctx, entry).dir, STOP_COUNT_FILE), { force: true });
  updateEach(ctx, runMembers(ctx, entry), markResumed);
}

/**
 * A person answered a parked run: its outcome is marked stale, so the stop hook asks for a new one, and the run is live again. The mark is when the run
 * parked. A file the worker wrote after that is its new outcome, and the hook judges it as written; the file it parked on stays where it is (A11-152).
 */
function resume(ctx: PoolContext, entry: Entry): void {
  const { dir } = runPlace(ctx, entry);
  markOutcomeStale(dir, entry.finishedAt ?? ctx.now());
  markLive(ctx, entry);
}

/**
 * The outcome a parked run's worker wrote after the run parked, or null. A file written before then, or one that says what the run parked on,
 * is the old outcome: the run parked on it. The board's `refused` mark on a kind it refused is never stored, so it is set aside for the comparison too (A11-489).
 */
function newOutcome(ctx: PoolContext, entry: Entry): WrittenOutcome | null {
  const path = join(runPlace(ctx, entry).dir, OUTCOME_FILE);
  if (!existsSync(path) || statSync(path).mtimeMs <= (entry.finishedAt ?? 0)) return null;
  const outcome = parseOutcome(readFileSync(path, "utf8"), { talk: entry.talk === true });
  // A proposed edit is stored with the ticket's text the board read: the file never holds that, so it is set aside for the comparison (A11-91).
  const edit = proposedEdit(entry);
  const stored = edit === undefined ? entry.outcome : { ...entry.outcome, edit: { ...edit, base: undefined } };
  return JSON.stringify({ ...outcome, refused: undefined }) === JSON.stringify(stored) ? null : outcome;
}

function rereadUnreadable(ctx: PoolContext): void {
  const { store } = ctx;
  const watched = new Set<string>();
  for (const entry of store.get().entries.filter(isUnreadable)) {
    // A batch's run is read once, through its first ticket, as watchParked reads it.
    const { name } = runPlace(ctx, entry);
    if (watched.has(name)) continue;
    watched.add(name);
    const fresh = newOutcome(ctx, entry);
    if (!endsUnreadable(fresh)) continue;
    settle(ctx, store.get().entries.find((e) => e.ticket.key === entry.ticket.key) ?? entry, fresh);
  }
}

/**
 * Each new-ticket run's status, from the same listing as the ticket runs'. A running one ends once its outcome file is there and its agent is idle or
 * done, when its outcome is read and the tickets it filed are checked (`finishWriter`). A quick run ends failed when its agent stops without one. A grill run is
 * different: when its agent ends its turn with no outcome, the run is Waiting for the person, who answers in its terminal. It keeps its workspace, its
 * pane and its slot, and resumes when its agent works again. It fails only when its agent exits, or when nobody answers for too long (A11-129).
 */
async function watchWriters(ctx: PoolContext, status: ReadonlyMap<string, string>): Promise<void> {
  const { finishing, misses, now, startedHere, store } = ctx;
  for (const listed of store.get().writers ?? []) {
    // A start dialog is answered without holding the loop (A11-282): each run is taken as the queue holds it now.
    const run = store.get().writers?.find((w) => w.id === listed.id);
    if (run?.phase !== "running") continue;
    const place = writerPlace(ctx, run);
    const overdue = writerOverdue(run, now());
    if (overdue !== null) {
      endWriter(ctx, run, overdue);
      continue;
    }
    const seen = status.get(place.name);
    if (seen === undefined || seen === "unknown") {
      if (missedAgain(ctx, place.name)) endWriter(ctx, run, `its agent exited: ${seen === undefined ? "its herdr workspace is gone" : "herdr finds no agent in its workspace"}`);
      continue;
    }
    misses.delete(place.name);
    if (["working", "idle", "done"].includes(seen)) startedHere.delete(place.name);
    if (!["working", "idle", "done"].includes(seen) && await answerStartDialog(ctx, place)) continue;
    if (seen === "working") {
      update(ctx, (queue) => writerResumed(observeWriter(queue, run.id), run.id, now()));
      continue;
    }
    const outcomePath = join(place.dir, OUTCOME_FILE);
    if ((seen === "idle" || seen === "done") && existsSync(outcomePath)) {
      if (!finishing.has(run.id)) void (isCheckRun(run.mode) ? finishCheckRun(ctx, run, readFileSync(outcomePath, "utf8")) : finishWriter(ctx, run, place, readFileSync(outcomePath, "utf8")));
    } else if (run.mode === "grill" && (seen === "idle" || seen === "done")) {
      update(ctx, (queue) => writerWaiting(queue, run.id, questionOnFile(place.dir), now()));
    } else if (stoppedWithoutOutcome(run, seen)) endWriter(ctx, run, "it stopped without writing an outcome");
  }
}

/**
 * Why a new-ticket run is over its time, or null while it may run on. A quick run has {@link WRITER_LIMIT_MS} from its start. A grill run waiting for
 * the person has {@link WRITER_ANSWER_WAIT_MS} from when it began to wait; a grill run working has {@link WRITER_GRILL_LIMIT_MS} from its start or its
 * last answer. PURE.
 */
function writerOverdue(run: WriterRun, now: number): string | null {
  if (isCheckRun(run.mode)) {
    const limit = run.mode === "verify" ? VERIFIER_LIMIT_MS : MIGRATION_LIMIT_MS;
    return now - (run.startedAt ?? now) > limit ? `it did not finish within ${limit / 60_000} minutes` : null;
  }
  if (run.mode === "quick") {
    return now - (run.startedAt ?? now) > WRITER_LIMIT_MS ? `it did not finish within ${WRITER_LIMIT_MS / 60_000} minutes` : null;
  }
  if (run.waiting !== undefined) {
    return now - run.waiting.since > WRITER_ANSWER_WAIT_MS ? `nobody answered its question for ${WRITER_ANSWER_WAIT_MS / HOUR_MS} hours` : null;
  }
  return now - (run.startedAt ?? now) > WRITER_GRILL_LIMIT_MS ? `it did not finish within ${WRITER_GRILL_LIMIT_MS / 60_000} minutes` : null;
}

/**
 * The question a grill run's agent asked, from the file the stop hook writes beside its outcome, or the fixed line when the file says none it can read
 * (A11-129). Cut to the length a needs-human reason is, so the card shows what the agent wrote and no more.
 */
function questionOnFile(dir: string): string {
  try {
    const { question } = JSON.parse(readFileSync(join(dir, WAITING_FILE), "utf8")) as { question?: unknown };
    return typeof question === "string" && question.trim() !== "" ? question.trim().slice(0, QUESTION_CHARS) : WAITING_LINE;
  } catch {
    return WAITING_LINE;
  }
}

/**
 * Whether a quick run's agent has stopped with no outcome: it is done, or it went idle after it was seen working. A grill run never stops this way:
 * its agent ending its turn with no outcome is a question it waits on (A11-129).
 */
function stoppedWithoutOutcome(run: WriterRun, seen: string): boolean {
  if (run.mode === "grill") return false;
  return seen === "done" || (seen === "idle" && run.seenWorking === true);
}

/** The publish run's status, from the same listing as the ticket runs': it ends once its outcome file is there and its agent is idle or done. */
async function watchPublish(ctx: PoolContext, status: ReadonlyMap<string, string>): Promise<void> {
  const { misses, now, startedHere, store } = ctx;
  const publish = store.get().publish;
  if (publish?.phase !== "running") return;
  const place = publishPlace(ctx, publish);
  // A publish run holds a slot, and no other can start while it is under way, so one that never ends must not hold them for ever.
  if (now() - (publish.startedAt ?? now()) > PUBLISH_LIMIT_MS) return endPublish(ctx, publish, { failure: `it did not finish within ${PUBLISH_LIMIT_MS / 60_000} minutes` });
  const seen = status.get(place.name);
  if (seen === undefined || seen === "unknown") {
    if (missedAgain(ctx, place.name)) endPublish(ctx, publish, { failure: seen === undefined ? "its herdr workspace is gone" : "herdr finds no agent in its workspace" });
    return;
  }
  misses.delete(place.name);
  if (["working", "idle", "done"].includes(seen)) startedHere.delete(place.name);
  if (!["working", "idle", "done"].includes(seen) && await answerStartDialog(ctx, place)) return;
  // The dialog was answered without holding the loop (A11-282): the publish run may have ended meanwhile.
  if (store.get().publish?.phase !== "running") return;
  update(ctx, (queue) => observePublish(queue, seen));
  const outcomePath = join(place.dir, OUTCOME_FILE);
  if ((seen === "idle" || seen === "done") && existsSync(outcomePath)) endPublish(ctx, publish, readPublishResult(ctx, readFileSync(outcomePath, "utf8"), place.dir));
  else if (seen === "done" || (seen === "idle" && store.get().publish?.seenWorking === true)) endPublish(ctx, publish, { failure: "it stopped without writing an outcome" });
}

/** One pass of the board has gone by for the runs held for their CI spend (A11-261). Written only when a hold changed. */
function ageCiHolds(ctx: PoolContext): void {
  const before = ctx.store.get();
  const after = ageHolds(before);
  if (after !== before) ctx.store.set(after);
}

/** After every run's round was decided: a run that was handed a round has left `finished`, and a note does not change what the watch decided for the run. */
function flagRecorded(ctx: PoolContext, keys: readonly string[]): void {
  for (const key of keys) {
    flagStaleBlock(ctx, key);
    flagMerge(ctx, key);
    flagReviewerDialog(ctx, key);
  }
}

/**
 * What the watch does about a finished run's open pull requests once it has recorded what it read: a conflict that was resolved is forgotten, and the rerun of a cancelled gate is asked for.
 */
async function answerReadPulls(ctx: PoolContext, entry: Entry, open: readonly { url: string; read: PullFeedback }[]): Promise<Entry | undefined> {
  clearResolvedConflict(ctx, entry, open);
  // An approved, armed pull request that sits BLOCKED behind a cancelled duplicate run of its required check has the run rerun, once for the head (A11-342): no worker is asked, and the run's log says so. A run a person stopped, one the tracker settled and one that
  // ended with nothing more to do are left alone, as the base merge leaves them (`mergesBase`).
  if (mergesBase(entry)) {
    for (const pull of open) {
      if (finishedNow(ctx, entry) === undefined) return undefined;
      await rerunCancelledGate(ctx, entry, pull);
    }
  }
  return finishedNow(ctx, entry);
}

/**
 * Record what a watch read of a finished run's pull requests: the files they change, said where the list is cut short, and the heads (`recordHeads`). Returns the run as the queue holds it once the merge flows are read from the code host, or
 * undefined when it is no longer finished (a person's Respond, Retry or Remove landed meanwhile), as after the other reads of the watch.
 */
async function recordRead(ctx: PoolContext, entry: Entry, readable: readonly { url: string; read: PullFeedback }[]): Promise<Entry | undefined> {
  const open = readable.filter(({ read }) => read.state === "open");
  sayPartialFiles(entry, open);
  const files = pullFilesOf(open);
  // Written only when a file changed, so a watch that finds the same files does not rewrite the queue.
  if (JSON.stringify(files) !== JSON.stringify(entry.pullFiles ?? {})) update(ctx, (queue) => recordPullFiles(queue, entry.ticket.key, files));
  await recordHeads(ctx, entry, readable);
  return finishedNow(ctx, entry);
}

/** Says which of the open pull requests change more files than were read. */
function sayPartialFiles(entry: Entry, open: readonly { url: string; read: PullFeedback }[]): void {
  const partial = open.filter(({ read }) => !read.filesComplete).map(({ url }) => url);
  if (partial.length > 0) log(`${entry.ticket.key}: ${partial.join(", ")} changes more than the 100 files read, so the files past those read are unknown and hold nothing`);
}

/**
 * The stale blocks of run `key` that the board starts a round for in this watch (A11-352, {@link blocksToAnswer}), read from the heads this watch has just recorded. A pull request the reviewer's own line in `asked` already names is answered
 * by that round, and one whose head a re-review is under way for is left to the reviewer, whose verdict may lift the block or open a stand-off. PURE apart from the read of the queue.
 */
function blocksToAskNow(ctx: PoolContext, key: string, asked: readonly string[]): readonly StaleBlock[] {
  const current = ctx.store.get().entries.find((each) => each.ticket.key === key);
  if (current === undefined) return [];
  const rereviewing = ({ url, head }: StaleBlock): boolean => ctx.pullReads.get(url)?.rereview === true && ctx.pullReads.get(url)?.head === head;
  return blocksToAnswer(current, ctx.now()).filter((block) => !asked.some((line) => line.includes(block.url)) && !rereviewing(block));
}

/** Whether the round's only feedback is the red checks that count toward no cap (A11-343): nothing else (a review, a conflict, a removal) asks for it. PURE. */
const answersOnlyUncounted = (checks: CheckAnswer, lines: readonly string[]): boolean => checks.uncounted && lines.length === 1 && lines[0] === checks.feedback;

/** How a round for a pass whose only feedback is `checks`' red checks that count toward no cap is answered (A11-343): the round is the worker's and counts toward nothing. */
const checksRoundOptions = (checks: CheckAnswer, lines: readonly string[]): RoundOptions => ({ uncounted: answersOnlyUncounted(checks, lines) });

/** `options` with the conflicts the round answers when they are all it answers, so it is not one of the board's own rounds (A11-374): the run has one line of feedback, the conflict lines of its pull requests. PURE apart from the read of the base merges. */
function conflictAware(ctx: PoolContext, options: RoundOptions, { readable, lines }: { readable: readonly { url: string; read: PullFeedback }[]; lines: readonly string[] }): RoundOptions {
  const conflictOnly = lines.length === 1 ? conflictOnlyOf(ctx, readable, lines[0]) : undefined;
  return conflictOnly === undefined ? options : { ...options, conflictOnly };
}

/**
 * The conflicts a round answers when they are all it answers (A11-374), by pull request, with the commit each one's base was at when the board listed its files: `feedback` is the run's whole feedback in one line, and it names conflicts alone when it
 * is the conflict lines of `readable` and no review feedback beside them. Undefined when it is anything else, or no pull request conflicts. PURE apart from the read of the base merges.
 */
function conflictOnlyOf(ctx: PoolContext, readable: readonly { url: string; read: PullFeedback }[], feedback: string): ConflictOn | undefined {
  if (feedback !== conflictLines(readable, ctx.baseMerges)) return undefined;
  const conflicting = readable.filter(({ read }) => read.state === "open" && read.conflicting);
  if (conflicting.length === 0) return undefined;
  return Object.fromEntries(conflicting.map(({ url }) => [url, { base: ctx.baseMerges.get(url)?.baseSha ?? null, files: ctx.baseMerges.get(url)?.files }]));
}

/** Route the stand-off the run holds now (A11-290), read afresh: the reviewer lines above may have just recorded it. Returns whether a round was queued. */
function routeStandoff(ctx: PoolContext, key: string): boolean {
  const current = ctx.store.get().entries.find((each) => each.ticket.key === key);
  return current !== undefined && current.phase === "finished" && startStandoffRound(ctx, current);
}

/**
 * Merge the base into the open pull requests of a finished run that conflict or are behind (A11-286, {@link mergeBaseInto}), whatever the run's status ({@link mergesBase}, A11-293). A conflict the host reports as real is decided again, by a second watch, once its files are listed; a second watch that
 * throws is said, as the sweep's own failure is, and not left to be an unhandled rejection of the process. Answers the run as the queue holds it afterwards, or undefined when it is no longer finished.
 */
async function mergeBaseOf(ctx: PoolContext, entry: Entry, open: readonly { url: string; read: PullFeedback }[]): Promise<Entry | undefined> {
  for (const pull of open) {
    // The run is looked at as the queue holds it for each pull request: a Stop or a Remove that landed while the last update was asked is not brought up to date.
    const current = finishedNow(ctx, entry);
    if (current === undefined) return undefined;
    // The update is asked, and its outcome recorded, before the pass goes on: the pass reads the record. Only the listing of a real conflict's files is left running.
    (await mergeBaseInto(ctx, current, pull))?.settled.then(() => watchFeedback(ctx)).catch((err: unknown) => log(`${entry.ticket.key}: ${pull.url} could not be answered once its conflict was listed: ${messageOf(err).split("\n")[0]}`));
  }
  return finishedNow(ctx, entry);
}

/** Whether this pass starts a round of the run's worker for something other than a conflict: new review feedback on a watched run, or any of `lines` (red checks, the merge queue's removals, a reviewer's request). PURE. */
function startsAnotherRound(entry: Entry, readable: readonly { url: string; read: PullFeedback }[], lines: readonly (string | null)[]): boolean {
  const since = entry.finishedAt ?? 0;
  const newFeedback = isWatched(entry) && readable.some(({ read }) => read.state === "open" && read.feedbackAt !== null && read.feedbackAt > since);
  return newFeedback || lines.some((line) => line !== null);
}

/** Record what the board did about a run's merge queue removals (`heads`, {@link QueueAnswer.heads}) before the round that answers them is queued. Written only when it changed. */
function recordQueueAnswer(ctx: PoolContext, entry: Entry, heads: QueueAnswer["heads"]): void {
  if (JSON.stringify(heads) !== JSON.stringify(entry.queueHeads ?? {})) update(ctx, (queue) => recordQueueHeads(queue, entry.ticket.key, heads));
}

/**
 * Record the reruns and the names the pass over a run's red checks made when it queued no round ({@link CheckAnswer.withoutRound}), and the removals from the merge queue it named or held ({@link QueueAnswer.withoutRound}). Written only when
 * they changed.
 */
function recordWithoutRound(ctx: PoolContext, entry: Entry, checks: CheckAnswer, removals: QueueAnswer): void {
  if (JSON.stringify(checks.withoutRound) !== JSON.stringify(entry.checkHeads ?? {})) update(ctx, (queue) => recordCheckHeads(queue, entry.ticket.key, checks.withoutRound));
  recordQueueAnswer(ctx, entry, removals.withoutRound);
}

/**
 * Record the head each pull request the watch read is at, and whether it is approved there (`pullHeads`, A11-153) with what the read said of its readiness to merge (A11-179): written only when it
 * changes, as the files are. A pull request that merged or closed since the board last asked the tracker keeps its record, so the run does not read "not read yet" for the minutes before the tracker says so.
 * A pull request the run has no outcome head for takes this head as its outcome head: the end of the run could not read it, or the run was stored before heads were recorded, and the first watch is the nearest
 * read to the end.
 */
async function recordHeads(ctx: PoolContext, entry: Entry, readable: readonly { url: string; read: PullFeedback }[]): Promise<void> {
  const key = entry.ticket.key;
  followUpdatesFromMain(ctx, entry, readable);
  const reads = Object.fromEntries(readable.map(({ url, read }) => [url, read]));
  const marked = await markedHeads(pullHeadsOf(readable, (url, head) => ctx.reviewerMemory.carried.has(`${url}@${head}`)), reads, entry.pullHeads, ctx.now(), (repository) => mergeFlowOf(ctx, repository));
  const heads = stampedBlocks(withMergeableForBlocked(marked, entry), entry.pullHeads, ctx.now());
  if (JSON.stringify(heads) !== JSON.stringify(entry.pullHeads ?? {})) update(ctx, (queue) => recordPullHeads(queue, key, heads, ctx.now()));
  const open = readable.filter(({ read }) => read.state === "open");
  const unrecorded = Object.fromEntries(Object.entries(headCommitsOf(open)).filter(([url]) => entry.outcomeHeads?.[url] === undefined));
  if (Object.keys(unrecorded).length > 0) update(ctx, (queue) => recordOutcomeHeads(queue, key, unrecorded));
}

/** How long what the board read of a repository's merge flow is believed (A11-291): the flow changes by a pull request and a setting, both slow, and the card needs the reason once a pull request has sat for a quarter of an hour. */
const MERGE_FLOW_TTL_MS = 10 * 60_000;

/** Whether `repository` can merge a pull request by itself, as the code host last said within {@link MERGE_FLOW_TTL_MS}, read now when it did not (A11-291). Undefined for a host that cannot be asked, and null for a repository it could not read: neither is "no flow". */
async function mergeFlowOf(ctx: PoolContext, repository: string): Promise<MergeFlow | null | undefined> {
  const { codeHost, mergeFlows, now } = ctx;
  if (codeHost.readMergeFlow === undefined) return undefined;
  const known = mergeFlows.get(repository);
  if (known !== undefined && now() - known.at < MERGE_FLOW_TTL_MS) return known.flow;
  // A read that fails keeps what was last known, so a reason that depends on it does not flip, and rewrite the queue, with the host's weather; and a host that throws is no reading either (the contract says it does not).
  const flow = (await readFlowOrNull(codeHost, repository)) ?? known?.flow ?? null;
  mergeFlows.set(repository, { at: now(), flow });
  return flow;
}

/** What the code host says of a repository's merge flow, or null when it could not say or threw. */
async function readFlowOrNull(codeHost: PoolContext["codeHost"], repository: string): Promise<MergeFlow | null> {
  try {
    return (await codeHost.readMergeFlow?.(repository)) ?? null;
  } catch {
    return null;
  }
}

/**
 * The heads as the watch records them (A11-258): `mergeable` is kept only for a run that ended `needs-human` on a requested change (`outcomeBlocks`), the one run that reads it. GitHub recomputes it for every open pull request
 * whenever its base moves, so recording it for the rest would rewrite the queue for a field nothing reads. PURE.
 */
function withMergeableForBlocked(heads: Readonly<Record<string, PullHead>>, entry: Entry): Readonly<Record<string, PullHead>> {
  if (entry.outcomeBlocks !== undefined) return heads;
  return Object.fromEntries(Object.entries(heads).map(([url, { mergeable: _unread, ...rest }]) => [url, rest]));
}

/** Whether an open pull request is read at a head other than `head`. PURE. */
const movedFrom = (head: string, read: PullFeedback): boolean => read.state === "open" && read.head !== null && read.head !== head;

/**
 * The board brought a pull request up to date with main (A11-215, the `updated` check record; A11-286, its merge of the base into a conflicting or behind one), and the watch now reads it at the head that push made: the run's outcome head moves with it, as it does for agent-org's own merge of a blocker's
 * branch (A11-153), because that push is no person's answer to a run that ended `needs-human`. An outcome head at another commit was moved by someone else, and stays.
 */
function followUpdatesFromMain(ctx: PoolContext, entry: Entry, readable: readonly { url: string; read: PullFeedback }[]): void {
  for (const { url, read } of readable) {
    const from = headUpdatedFromMain(ctx, entry, url);
    if (from === undefined || !movedFrom(from, read) || entry.outcomeHeads?.[url] !== from) continue;
    const to = read.head!;
    update(ctx, (queue) => moveOutcomeHeads(queue, entry.ticket.key, from, to));
  }
}

/** The head the board merged the base into a pull request from: the one the `updated` check record names (A11-215), or the one the board's merge of the base recorded (`merging` or `behind`, A11-286, kept in memory). Undefined when it did neither. */
function headUpdatedFromMain(ctx: PoolContext, entry: Entry, url: string): string | undefined {
  const updated = entry.checkHeads?.[url];
  const merged = ctx.baseMerges.get(url);
  const heads = [updated?.step === "updated" ? updated.head : undefined, merged?.step === "merging" || merged?.step === "behind" ? merged.head : undefined];
  // Either record may be the earlier one: the head the run's outcome still holds is the one the next push moves it from.
  return heads.find((head) => head !== undefined && head === entry.outcomeHeads?.[url]) ?? heads.find((head) => head !== undefined);
}

/**
 * Clear the stale-block note (A11-213), the merge note (A11-291) and the reviewer-dialog note (A11-221) of a finished run that has no pull request left open, or whose ticket the tracker settled: the watch below reads only runs with an open pull request, so a pull
 * request merged or closed since the note was set would leave it on the card. The status is already Completed or Cancelled; this keeps the card from quoting a block that is gone.
 */
function clearOverStaleBlocks(ctx: PoolContext): void {
  for (const entry of ctx.store.get().entries) {
    const over = entry.phase === "finished" && (openPulls(entry).length === 0 || SETTLED.has(entry.trackerState ?? ""));
    if (over && isStaleBlockNote(entry.handedBack)) update(ctx, (queue) => recordStaleBlock(queue, entry.ticket.key, null, ctx.now()));
    if (over && entry.mergeNote !== undefined) update(ctx, (queue) => recordMergeNote(queue, entry.ticket.key, null, ctx.now()));
    if (over && isReviewerDialogNote(entry.handedBack)) update(ctx, (queue) => recordReviewerDialog(queue, entry.ticket.key, null, ctx.now()));
  }
}

/**
 * Flag a finished run whose pull request has sat changes requested for more than the stale-block limit minutes with no new push and no run (A11-213): the note becomes its `handedBack`, so the board reads Needs you, and
 * it goes again once a push, an approval or a round ends the block. Written only when it changes, as the heads are. A run's heads are those the watch has just recorded.
 */
function flagStaleBlock(ctx: PoolContext, key: string): void {
  flagHandedBack(ctx, key, (queue, entry, at) => recordStaleBlock(queue, key, staleBlockNote(entry, at), at));
}

/**
 * Flag a finished run whose open pull request is approved and green and that nothing merges (A11-291, {@link mergeNote}): a pull request that adds the repository's first merge flow reads Needs you the day it is approved, since no bot can merge it, and any
 * other once it has sat for an hour. The note becomes the run's `mergeNote`, which `runStatus` reads as Needs you while the board goes on watching the run, and goes again at the first watch that finds the pull request merging or merged. Written only when it changes.
 */
function flagMerge(ctx: PoolContext, key: string): void {
  const { now, store } = ctx;
  const entry = store.get().entries.find((e) => e.ticket.key === key);
  if (entry === undefined) return;
  const next = recordMergeNote(store.get(), key, mergeNote(entry, now()), now());
  if (next !== store.get()) update(ctx, () => next);
}

/** Write what `record` makes of the queue for the run `key` when it changes the run's `handedBack`, and nothing otherwise. */
function flagHandedBack(ctx: PoolContext, key: string, record: (queue: Queue, entry: Entry, at: number) => Queue): void {
  const { now, store } = ctx;
  const entry = store.get().entries.find((e) => e.ticket.key === key);
  if (entry === undefined) return;
  const next = record(store.get(), entry, now());
  if (next.entries.find((e) => e.ticket.key === key)?.handedBack !== entry.handedBack) update(ctx, () => next);
}

/**
 * Flag a finished run whose open pull request has a reviewer stopped on a dialog the board cannot answer (A11-221): the note becomes its `handedBack`, so the board reads Needs you and quotes the dialog's first line, and it goes
 * again at the first look that finds no dialog on any of the run's open pull requests, or when the pool has no reviewer. A pull request the pool has not read yet (a restart) leaves the note as it is. Written only when it changes.
 */
function flagReviewerDialog(ctx: PoolContext, key: string): void {
  const { pullReads, store } = ctx;
  const entry = store.get().entries.find((e) => e.ticket.key === key);
  if (entry === undefined) return;
  const note = reviewerDialogNote(entry, pullReads);
  // With no reviewer there is nothing to wait on and no look to come: the note goes. Otherwise a pull request not read yet keeps it.
  if (note === null && ctx.reviewer !== undefined && openPulls(entry).some(({ url }) => !pullReads.has(url))) return;
  const next = recordReviewerDialog(store.get(), key, note, ctx.now());
  if (next.entries.find((e) => e.ticket.key === key)?.handedBack !== entry.handedBack) update(ctx, () => next);
}

/**
 * Clear the conflict a stacked run records with its blocker's branch (A11-116, A11-150) once the branch no longer conflicts with its base: every open pull
 * request of the run in the stacked repository reads mergeable. A person's own merge, or a worker's round that has since ended, resolves it without agent-org's
 * merge ever being made, and the board would say "Resolving a conflict" for ever. A pull request GitHub is still computing (`UNKNOWN`) is not mergeable yet. The
 * record keeps the run branched from the head that conflicted, as a merge by a worker does (`afterConflictCleared`), so that head is not merged again.
 */
function clearResolvedConflict(ctx: PoolContext, entry: Entry, open: readonly { url: string; read: PullFeedback }[]): void {
  const record = entry.stackBase;
  if (record?.conflict === undefined) return;
  const stacked = openPulls(entry).filter((pr) => pr.repo === record.repo);
  const mergeable = stacked.length > 0 && stacked.every(({ url }) => open.find((pull) => pull.url === url)?.read.mergeable === true);
  if (mergeable) update(ctx, (queue) => recordStackBase(queue, entry.ticket.key, afterConflictCleared(stackBaseIn(queue, entry.ticket.key, record))));
}

/**
 * Resume a run the board does not watch, one `watchFeedback` found a conflict or red checks on (A11-89, A11-154): only those wake it. A conflict needs a round left, and queues
 * nothing at the cap; red checks at the cap hand the run to a person, whatever it ended on, and close nothing. Its workspace is closed first, because a second workspace would take
 * the same herdr name (`queue.ts` `retry`). Refused, the run stays parked and the next watch asks again. Returns whether a round was queued.
 */
async function resumeUnwatched(ctx: PoolContext, entry: Entry, readable: readonly { url: string; read: PullFeedback }[], checks: CheckAnswer, removals: QueueAnswer): Promise<boolean> {
  const { now } = ctx;
  const key = entry.ticket.key;
  const red = [checks.feedback, removals.feedback].filter((line): line is string => line !== null);
  const lines = [conflictLines(readable, ctx.baseMerges), removals.conflict, ...red].filter((line): line is string => line !== null);
  const feedback = lines.join("\n");
  if (lines.length === 0) {
    recordWithoutRound(ctx, entry, checks, removals);
    return false;
  }
  // A round that answers only a conflict answers no review, so it is not one of the board's own rounds (A11-374).
  const conflictOnly = red.length === 0 && removals.conflict === null ? conflictOnlyOf(ctx, readable, feedback) : undefined;
  if (!(conflictOnly === undefined ? roundsLeft(entry) : conflictRoundLeft(entry, conflictOnly))) {
    if (red.length > 0) {
      recordQueueAnswer(ctx, entry, removals.heads);
      update(ctx, (queue) => checkRound(queue, key, feedback, now(), checks.heads));
    } else recordWithoutRound(ctx, entry, checks, removals);
    return false;
  }
  try {
    await close(ctx, key);
    // The run is read again once herdr has closed the workspace: it may have been dismissed or retried meanwhile, and then there is no round to start.
    if (ctx.store.get().entries.find((e) => e.ticket.key === key)?.phase !== "finished") return false;
  } catch (err) {
    log(`${key}: its workspace could not be closed, so the ${red.length === 0 ? "conflict" : "red checks"} round was not started (${err instanceof Error ? err.message : String(err)})`);
    recordWithoutRound(ctx, entry, checks, removals);
    return false;
  }
  recordQueueAnswer(ctx, entry, removals.heads);
  update(ctx, (queue) => checkRound(queue, key, feedback, now(), checks.heads, { ...checksRoundOptions(checks, lines), ...(conflictOnly === undefined ? {} : { conflictOnly }) }));
  return true;
}

/**
 * Start the round that merges a stacked branch's conflicting base in, for a finished run the sweep found conflicting with its blocker's moved branch (A11-150).
 * A run the board watches takes it as {@link feedbackRound} does, so at the round cap (reached only by a conflict at a base that did not move, A11-374) the run goes to the cap round's deciding agent with the conflict named (A11-495). Any other run the board
 * resumes on a conflict takes it as {@link conflictRound} does, which queues nothing at the cap. `on` is what each pull request conflicts with.
 */
export function startStackConflictRound(ctx: PoolContext, key: string, feedback: string, on: ConflictOn): void {
  const { now } = ctx;
  const entry = ctx.store.get().entries.find((e) => e.ticket.key === key);
  if (entry === undefined) return;
  update(ctx, (queue) => (isWatched(entry) ? feedbackRound(queue, key, feedback, now(), undefined, { conflictOnly: on }) : conflictRound(queue, key, feedback, now(), on)));
}
