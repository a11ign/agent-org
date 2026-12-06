// @ts-check
// module: the reviewers the pool starts for its pull requests -- started once per head, their verdicts posted and closed, and retired with their pull requests
//
// EVERY NEW HEAD OF AN OPEN PULL REQUEST GETS A REVIEWER, WHATEVER RUN IT HAS (A11-119). `reviewNewHeads` looks at every open pull request of the repositories
// the org holds on the server's sweep, so a run still running, one that ended `needs-human`, one with no run, and a pull request a person opened are all
// reviewed. `reviewerLines` does the same for the pull requests of a watched run, on `watchFeedback`, and adds the round a requested change asks for. Both go
// through `reviewPull`, so there is one start rule: a head is started once (`reviewerStarted`, recorded before the start), and never when a review is already
// posted on it.
//
// A REPLY TO A BLOCK GETS ONE RE-REVIEW OF THE SAME HEAD (A11-156). A head with the reviewer's `not convinced` review and no new commit stays blocked, and a worker that answers the review in a comment
// (correctly, "not a defect in this diff") had nobody reading it. When the worker's own account, or a person the org declares, replies after the block, `rereviewFor` starts the reviewer once more for that head
// with the replies in its brief, and records it (`reviewerRereviewed`, before the start). No commit is needed to get a review.
//
// A FINDING ANSWERED WITHOUT A COMMIT IS RE-REVIEWED WHEN SOMETHING NEW ANSWERS IT (A11-235). A description edit is not a new head, and a worker that fixes a finding by editing the description (and replies, or not) left the head blocked. Each start of the
// reviewer for a head records a LOOK (`reviewerMemory.looks`): the time and the pull request body it started with. A blocked head is re-reviewed when its body now differs from the last look's, or a trusted reply came after both the block and the last
// look, and the brief carries the changed lines and the replies. That takes something new each time, and for a pull request a run holds, each re-review is one of the run's rounds (`countRereview`), started only once its worker has
// stopped working, in whatever state the run is (`mayRereview`, A11-274), and while a round is left: a dispute ends at the cap, with the cap round's deciding agent (A11-495), or handed to a person when the board does not watch the run.

import { earlierReviewWord, type Look, readReviewerMemory, replyAuthorsOf, type Repost, REVIEWER_LOGIN, reviewedRepositoriesOf, type ReviewerPort, type ReviewState, newestReviewOn, reviewPostedAt, reviewVerdict, splitHeadKey, reviewWordAt, standingBlock, warmOrigins, writeReviewerMemory } from "./reviewer-port.ts";
import { log, messageOf, update } from "./pool-state.ts";
import { onlyApprovalRed, rerunCoveredRefusal, startedOnApprovalRedWords } from "./pool-approval-coverage.ts";
import { recordStart } from "./reviewer-restarts.ts";
import { REVIEW_LEASE_MS } from "../ticket-port/review-claim.ts";
import { type Entry } from "./queue/queue-entries-and-outcomes.ts";
import { recordVerdictNotPosted, roundsLeft } from "./queue/queue-transitions.ts";
import { holdsReview, recordOutcomeRun, reviewEndOf, reviewTurnsAfter, type SeenReview } from "./outcomes/review-end.ts";
import { reviewerTurns } from "./outcomes/reviewer-tokens.ts";
import { appendOutcomeSaying } from "./outcomes/append-record.ts";
import { recordReviewerRefusal } from "./queue/queue-reviewer-refusal.ts";
import { bodyAnswersBlock, countRereview, rereviewAtCap, mayRereview } from "./queue/queue-rereview.ts";
import { diffLines } from "./board-view/ticket-change.ts";
import { type PoolContext } from "./pool-context.ts";
import { AWAITING_PERSON_LINE, claimWarning, NOT_READ_LINE, type PullRead, pullReviewText, REVIEWER_OFF_LINE } from "./board-view/pull-review-state.ts";
import { boardPullsOf } from "./kept-pulls.ts";
import { pullsOf } from "./board-view/view-types-and-filters.ts";
import { pullLabel } from "./board-view/pull-label.ts";
import { herdrStartRefusalReason } from "../herdr-agents.ts";
import { redactForLog } from "./pane-redact.ts";
import { closedWorkLines, closedWorkOf } from "./closed-work-account.ts";
import { ticketDir } from "./ticket-paths.ts";
import { doneWhenOf } from "./done-when.ts";
import { partialStepOf, type PlanStep } from "./board-view/plan-steps.ts";
import { closingWordOf, type Sibling } from "./closing-word.ts";
import { decisionsOf, hasDecisionsSection, unsupportedClaims } from "./ticket-decisions.ts";
import { isPlanUnreadable, planDecisions, planStepSection } from "./pool-ticket-text.ts";
import { escalationList } from "./escalation.ts";
import { heldBy, recordRefusedRereview } from "./pool-standoff.ts";
import { isRereviewComment, asksNothingOfReviewer } from "./standoff-words.ts";
import { carryEqualPatchApproval } from "./pool-equal-patch.ts";
import type { Reply } from "../plugins/contracts/code-host.ts";
import type { ReviewBodyLine, ReviewBrief, ReviewClosing, ReviewerDialog, ReviewerRef, ReviewerReply } from "../plugins/contracts/reviewer.ts";
import type { PullState } from "./source.ts";
import { attempt } from "../lib/attempt.ts";

/**
 * The attempts the pool makes to post a reviewer's verdict that is not on its pull request, per head (A11-83): a re-post of the verdict file, or the
 * one prompt to a reviewer that ended without a file. Past them the failure is said on the run, and nothing is posted again: a review cannot be taken back.
 */
export const MAX_REPOST_ATTEMPTS = 3;

/** What a run says when its reviewer ended without writing a verdict file for its head (A11-83). */
const NO_VERDICT_FILE = "the reviewer ended without writing a verdict file";

/** What a run says of a head the pool gave up on with no reason recorded. */
const NOT_ON_PULL = "the verdict is not on the pull request";

/** Writes what the reviewers remember. A file that cannot be written is said, and the reviewers carry on for this run. */
const rememberReviewers = (ctx: PoolContext): void => {
  const { reviewerFile, reviewerMemory, reviewerOn } = ctx;
  if (!reviewerOn) return;
  // Taken in before the write, since `ticket:review` may have recorded a start since this pool last read the file: a write of the pool's copy alone would
  // drop it, and the pool would then start a second reviewer on that head.
  adoptRememberedReviewers(ctx);
  const written = attempt(() => writeReviewerMemory(reviewerFile, reviewerMemory));
  if (!written.ok) log(`${reviewerFile} cannot be written, so a restart may start a reviewer again: ${messageOf(written.error)}`);
};

/**
 * How long after the pool gives up on a head's verdict it starts the cycle again with a fresh reviewer (A11-485): the arm bot's re-ask interval, and well inside the thirty minutes after which an unmoved wait
 * fires `unrouted-human-wait`. A missing review is no item of the escalation list, so no person is waited on for it: the pool retries for as long as the head is the pull request's and the pull request is open.
 */
export const VERDICT_RETRY_MS = 15 * 60_000;

/** The line a run says for a head whose verdict is not posted, with the time the pool next starts a fresh reviewer for it (UTC), when one is scheduled. PURE. */
const unpostedLine = (reason: string, retryAt?: number): string =>
  `verdict not posted: ${reason}${retryAt === undefined ? "" : `; the pool starts a fresh reviewer for it at ${new Date(retryAt).toISOString().slice(11, 16)} UTC`}`;

/** The most replies a re-review's prompt quotes, the newest: the prompt is one argument of one herdr call, and a head with a long thread must still be asked. */
const MAX_REPLIES_QUOTED = 10;

/** The key under which a dropped re-review is kept in `reviewerDropped`, which keys a first start by `url@head` alone: the two are dropped apart. */
const rereviewKey = (key: string): string => `${key}#rereview`;

/**
 * What a start of a reviewer answered: the refusal that started none (null when there is none), the expired claim it took over (null when it took none), and why the head's claim could not be written
 * (A11-172; absent when it could): with a refusal the claim is why nothing started, and without one the reviewer started with no claim, because no other instance is seen.
 */
type StartAnswer = Readonly<{ refusal: string | null; tookOver: string | null; unclaimed?: string; skipped?: NoRestart }>;

/**
 * Why a fresh reviewer was not started after all (A11-519), read again right before the start: its reviewer is `working` again, the pull request could not be read afresh (`unread`), its head `moved`, a review at the head
 * was `posted` meanwhile, or, for a caller that asks, the reviewer's verdict `file` is there now. Nothing is owed a fresh reviewer in any of them, now.
 */
type NoRestart = "working" | "unread" | "moved" | "posted" | "file";

/** A dialog a reviewer is stopped on (A11-496): its first line, and whether one fresh reviewer may be tried in its place. */
type StuckDialog = Readonly<{ first: string; restart: boolean }>;

/** The pull request body a reviewer reads, as the host gave it; empty when the host gave none. */
const bodyOf = (state: ReviewState): string => String(state.view.body ?? "");

/** How many refusals in a row, for the same reason, ask a person (A11-241): the first is said on the pull request's own line, the second is Needs you. */
const REFUSED_TWICE = 2;

/** How a start is recorded: the set that holds its `url@head` before the start, the key `reviewerDropped` keeps it under when it is un-recorded, what it is called in a log line, the pull request body it starts with (its look, A11-235), and whether a refusal of herdr's is counted toward asking a person: the sweep that only starts first reviews early (A11-306) does not count, so the count stays the one per full sweep it was (A11-241). */
type StartKind = Readonly<{ recorded: Set<string>; droppedKey: (key: string) => string; says: string; brief: ReviewBrief; adopts: boolean; body: string; counts: boolean; restarts?: true }>;

const withUnclaimed = (reason: string | undefined): { unclaimed?: string } => (reason === undefined ? {} : { unclaimed: reason });

/** How soon after the required checks go green a head with no review is to have its reviewer started (A11-306): the idle gaps of 9 to 22 minutes between a green head and a review were measured on 2026-10-26. */
export const REVIEW_START_LIMIT_MS = 2 * 60_000;

/** The first review of a head (A11-119): recorded in `reviewerStarted`, under the key `reviewerDropped` has always held it by. */
const firstReviewKind = async (ctx: PoolContext, url: string, state: ReviewState): Promise<Omit<StartKind, "counts">> =>
  ({ recorded: ctx.reviewerStarted, droppedKey: (key) => key, says: "for", brief: await briefOf(ctx, url, state), adopts: true, body: bodyOf(state) });

/**
 * What the pool tells a reviewer of the ticket behind `url` (A11-156): the Done-when of the run that holds the pull request, since the reviewer cannot read the tracker, and the ticket's explicit decisions (A11-213), which bind the reviewer ahead of its general rules. Null when no run holds
 * it (one a person opened, or a run since removed) or its ticket has no such section: the reviewer is then told the pull request is the only copy of the contract it has.
 * A pull request whose body says `Partial: step N of M` also carries the step (A11-175), with the plan's section for it when the run that holds the pull request has a plan file with one, else null.
 * It carries the word it names its ticket with (`closing`, A11-274) when its run holds other pull requests or its body names a step.
 */
export async function briefOf(ctx: PoolContext, url: string, state: ReviewState): Promise<ReviewBrief> {
  const held = heldBy(ctx, url);
  const step = partialStepOf(bodyOf(state));
  const decisions = decisionsOf(held?.ticket.description);
  // The plan's decisions bind the reviewer beside the ticket's (A11-257, contract 1.8), with the escalation list that is the one thing they cannot override.
  const planned = held === undefined ? null : planDecisions(ctx, held.ticket.key);
  // What the ticket's earlier pull requests held when they were closed unmerged: the reviewer cannot read the ticket's folder, so it is handed the list (A11-249).
  const closedWork = held === undefined ? null : closedWorkLines(closedWorkOf(ticketDir(ctx.settings, held.ticket.key)));
  const closing = held === undefined ? null : await closingOf(ctx, url, held, step);
  const approvalOnlyRed = await onlyApprovalRed(ctx, state);
  return {
    doneWhen: doneWhenOf(held?.ticket.description),
    ...(approvalOnlyRed ? { approvalOnlyRed } : {}),
    ...(decisions === null ? {} : { decisions }),
    ...(planned === null ? {} : { planDecisions: planned, escalation: escalationList() }),
    ...(closedWork === null ? {} : { closedWork }),
    ...(step === null ? {} : { step: { ...step, section: held === undefined ? null : planStepSection(ctx, held.ticket.key, step.step) } }),
    ...(closing === null ? {} : { closing }),
  };
}

/**
 * The word the pull request at `url` names its ticket with (A11-274), from its step and the run's other pull requests: one the run last read merged (`pullStates`) is merged, since that is final, and any other is read from the host now,
 * since an open one may have merged and a closed one reopened since the run's read. Null when the run holds no other and the body names no step, so the reviewer judges the word as before, and when a sibling's state cannot be read:
 * a word worked out from a guess would be told to the reviewer as a fact.
 */
async function closingOf(ctx: PoolContext, url: string, held: Entry, step: PlanStep | null): Promise<ReviewClosing | null> {
  const others = pullsOf(held).filter((pull) => pull.url !== url);
  if (others.length === 0 && step === null) return null;
  const siblings = await Promise.all(others.map(async (pull) => ({ url: pull.url, state: held.pullStates?.[pull.url] === "merged" ? "merged" as const : await hostStateOf(ctx, pull.url) })));
  const known = siblings.filter((sibling): sibling is Sibling => sibling.state !== null);
  return known.length < siblings.length ? null : closingWordOf({ key: held.ticket.key, step, siblings: known });
}

/** A pull request's state as the host says it now, in the run's words, or null when the host does not say. */
async function hostStateOf(ctx: PoolContext, url: string): Promise<PullState | null> {
  const state = (await ctx.codeHost.readPullState(url))?.toLowerCase();
  return state === "open" || state === "merged" || state === "closed" ? state : null;
}

/** The lines that differ between the text `before` and the text `after`, trimmed, with the blank lines left out. */
const changedLines = (before: string, after: string): ReviewBodyLine[] =>
  diffLines(before.trim(), after.trim()).flatMap(({ kind, text }): ReviewBodyLine[] => (kind === "same" || text.trim() === "" ? [] : [{ kind, text }]));

/** Whether a look's plan decisions are known: it recorded some, and they were read (a look taken when the plan had none, or could not be read, has nothing to compare). */
const knowsPlan = (recorded: string): boolean => recorded !== "" && !isPlanUnreadable(recorded);

/** What answered a block, in the words a hand-back and a round's log use: the description edited, the ticket's Decisions changed, or neither (a reply). */
const answeredHow = ({ edited, decided, amended }: { edited: boolean; decided: boolean; amended: boolean }): string =>
  [...(edited ? ["by editing the description"] : []), ...(decided ? ["by a change to the ticket's Decisions"] : []), ...(amended ? ["by the planner's amendment of a decision"] : [])].join(" and ") || "in a reply";

/** How the run's hand-back names the block it did not re-review: which head, and how it was answered (`how` is "by editing the description" or "in a reply"). */
const answeredWords = (url: string, head: string, how: string): string => `${REVIEWER_LOGIN}'s block on ${url} at ${head.slice(0, 8)} was answered ${how}, and the board does not review it again`;

/** What answered a block, as a re-review's brief carries it: the replies quoted, and the lines of the description and of the ticket's Decisions that changed. */
type Answers = Readonly<{ replies: readonly ReviewerReply[]; changed: readonly ReviewBodyLine[]; decided: readonly ReviewBodyLine[]; amended: readonly ReviewBodyLine[] }>;

/** The reviews whose sessions are being read, by pool: a look that comes meanwhile does not read them again. */
const recordingReviews = new WeakMap<PoolContext, Set<string>>();

/** The prefix of the `refusedHeads` key under which a claim problem is said, by its reason (A11-172). A reason is not a `url@head`, so no head's key can clash with it. */
const CLAIM_PROBLEM = "claim:";

/** Whether a reviewer was started for the head of `state`, has stopped working, and `state` shows no review on the head. */
const endedWithoutReview = async (ctx: PoolContext, reviewer: ReviewerPort, url: string, state: ReviewState): Promise<boolean> =>
  ctx.reviewerStarted.has(`${url}@${state.head}`) && await reviewer.settled({ pr: url, head: state.head }) !== "working" && !reviewPostedAt(state.reviews, state.head);

/** The looks under way, by pull request: a pull request is looked at by one sweep at a time (A11-356). */
const LOOKING = new WeakMap<PoolContext, Map<string, Promise<unknown>>>();

/**
 * The reviewer for each open pull request of a watched run, when the machine starts one (`reviewPull`): the first `not-convinced` verdict on each head asks
 * the worker to answer it (`reviewerResumed`). Returns the lines a round's brief says it answers, and none for `convinced` or a head with no verdict yet.
 * A reviewer that ended without its verdict on the pull request is looked at first (`unpostedVerdict`), so a reviewer started in this watch is not judged
 * before it has begun. The run records what is still not posted (`verdictNotPosted`), and that is cleared once every pull request has its verdict.
 */
export async function reviewerLines(ctx: PoolContext, entry: Entry, urls: readonly string[]): Promise<string[]> {
  const { reviewer, reviewerResumed } = ctx;
  if (reviewer === undefined) return [];
  const lines: string[] = [];
  const unposted: { said: string; retryAt?: number }[] = [];
  for (const url of urls) {
    const pulled = await reviewPull(ctx, reviewer, url);
    if (pulled === null) {
      log(`${url}: its reviewer could not be checked, the next watch asks again`);
      continue;
    }
    const { state, unposted: said } = pulled;
    const key = `${url}@${state.head}`;
    if (said !== null) unposted.push({ said, retryAt: ctx.reviewerReposts.get(key)?.retryAt });
    if (reviewVerdict(state.reviews, state.head) === "not-convinced" && !reviewerResumed.has(key)) {
      reviewerResumed.add(key);
      rememberReviewers(ctx);
      lines.push(`${REVIEWER_LOGIN} requested changes on ${url} at ${state.head}: fix what its review found, then push.`);
    }
  }
  // Said on the run when it changes, so the board shows what is not posted and the log says it once. The retry is the run's only when every head it says has one (A11-485): a head with none is waiting on nothing the pool does.
  const said = unposted.length > 0 ? unposted.map((each) => each.said).join("; ") : undefined;
  const retries = unposted.flatMap((each) => (each.retryAt === undefined ? [] : [each.retryAt]));
  const retryAt = said !== undefined && retries.length === unposted.length ? Math.min(...retries) : undefined;
  if (said !== entry.verdictNotPosted || retryAt !== entry.verdictRetryAt) {
    if (said !== undefined && said !== entry.verdictNotPosted) log(`${entry.ticket.key}: ${said}`);
    update(ctx, (queue) => recordVerdictNotPosted(queue, entry.ticket.key, said, retryAt));
  }
  return lines;
}

/**
 * One open pull request at its current head, as the pool looks at it (A11-119): a posted verdict is remembered, a reviewer that ended without one is looked
 * at (`unpostedVerdict`), a head whose checks have settled green gets its reviewer once (`startFor`), and a posted verdict closes its reviewer. What it
 * read is kept for the board (`pullReads`). Returns the state read and the verdict not posted, or null when GitHub did not say, which the caller says.
 */
function reviewPull(ctx: PoolContext, reviewer: ReviewerPort, url: string, given: Readonly<{ state?: ReviewState; early?: boolean }> = {}): Promise<Readonly<{ state: ReviewState; unposted: string | null }> | null> {
  return oneLookAtATime(ctx, url, (waited) => lookAt(ctx, reviewer, url, waited ? { ...given, state: undefined } : given));
}

/** {@link reviewPull}, with no other look at the pull request under way. */
async function lookAt(ctx: PoolContext, reviewer: ReviewerPort, url: string, given: Readonly<{ state?: ReviewState; early?: boolean }>): Promise<Readonly<{ state: ReviewState; unposted: string | null }> | null> {
  const { codeHost, pullReads, reviewerReposts, reviewerRereviewed, reviewerStarted } = ctx;
  const state = await readForLook(ctx, reviewer, url, given.state);
  if (state === null) return null;
  const { head } = state;
  const key = `${url}@${head}`;
  const ref = { pr: url, head };
  // An approval that stands at an equal patch of this head (a rebase onto main after the pull request below merged) is the head's verdict (A11-482): it is posted for every rule below, so no reviewer starts and none is owed a verdict.
  const carried = await carryEqualPatchApproval(ctx, url, state, () => rememberReviewers(ctx));
  const posted = carried || reviewPostedAt(state.reviews, head);
  // A refusal of an earlier head is over (A11-241), and so is one of a head whose review is posted, unless the reviewer blocked it: a re-review may yet be asked for, and its refusals count.
  const needsNoStart = posted && reviewVerdict(state.reviews, head) !== "not-convinced";
  if (forgetRefusalsExcept(ctx, url, needsNoStart ? null : key)) rememberReviewers(ctx);
  let unposted: string | null = null;
  if (posted) {
    if (reviewerReposts.delete(key)) rememberReviewers(ctx);
  } else if (reviewerStarted.has(key)) {
    unposted = await unpostedVerdict(ctx, reviewer, state, url, key);
  }
  // A head whose checks have not settled green gets no reviewer yet: this look passes it by, and the next one asks again. Nor does a pull request GitHub
  // does not show open: a merged one's memory is forgotten once it is retired (`releaseReviewers`), and a tracker that still reads it open must not start a
  // reviewer for it again. A new head after requested changes has no posted review, so it is started here.
  const startable = !posted && !reviewerStarted.has(key) && (state.settled || await onlyApprovalRed(ctx, state));
  if (startable && state.settled) noteGreen(ctx, key);
  else forgetGreen(ctx, url, posted || !state.settled ? null : key);
  const first = startable && (await codeHost.readPullState(url)) === "OPEN" ? await (given.early === true ? startEarlyFor : startFor)(ctx, reviewer, url, state) : null;
  if (first !== null && !state.settled && reviewerStarted.has(key)) log(startedOnApprovalRedWords(url, head));
  await closeAnsweredReviewer(ctx, reviewer, url, state);
  // A re-review the verdict door refused leaves its result on the run and on the pull request (A11-290), before another look at the head is asked for.
  await recordRefusedRereview(ctx, reviewer, url, state, (since) => repliesAfter(ctx, url, key, since));
  // The reply to a block asks for one more look at the same head, once the first reviewer has gone.
  const rereview = first === null ? await rereviewFor(ctx, reviewer, url, state) : null;
  const started = first ?? rereview;
  const tookOver = tookOverOf(started, pullReads.get(url), head);
  const reviewing = await reviewer.live(ref);
  const unclaimed = unclaimedNoteOf(started, reviewing ? ctx.reviewerMemory.unclaimed.get(key) : undefined);
  // A reviewer started for this head with no review posted on it yet, or one re-reviewing a head its block stands on, may be stopped on a dialog (A11-221).
  // A reviewer started before its head's approval was carried has no review of its own posted, so it is still helped past a dialog (A11-482).
  const mayShowDialog = reviewerStarted.has(key) && (!reviewPostedAt(state.reviews, head) || reviewerRereviewed.has(key));
  const stuck = reviewing && mayShowDialog ? await stoppedDialog(ctx, reviewer, url, ref) : null;
  const dialog = stuck === null ? null : await freshReviewerOnce(ctx, reviewer, { url, state, stuck, owed: !posted });
  const read: PullRead = {
    head, settled: state.settled, reviewing, verdict: reviewWordAt(state.reviews, head) ?? (carried ? "approved" : null),
    earlier: earlierReviewWord(state.reviews, head), refusal: started?.refusal ?? null, unposted, ...(tookOver === undefined ? {} : { tookOver }), ...(unclaimed === undefined ? {} : { unclaimed }),
    ...(dialog === null ? {} : { dialog }),
    ...(reviewing && reviewerRereviewed.has(key) && reviewVerdict(state.reviews, head) === "not-convinced" ? { rereview: true } : {}),
  };
  pullReads.set(url, read);
  if (unclaimed !== undefined) sayClaimProblem(ctx, unclaimed);
  // Whatever this look did to the refusals, the card follows it (A11-241). Asked on every look, so a run that was not finished when its refusal came or went is brought into line once it is.
  showStartRefusals(ctx, url);
  await rerunCoveredRefusal(ctx, url, state);
  return { state, unposted };
}

/**
 * A reviewer that ended without a review at its head on its pull request (A11-83): the verdict file it wrote is posted again through the door, and a
 * reviewer that ended with no file is prompted once. Every attempt is remembered per head (`reviewerReposts`), and `MAX_REPOST_ATTEMPTS` is the most
 * there are: past them, and when the door refuses a repost for good, the pool gives up on this cycle and schedules a fresh one ({@link VERDICT_RETRY_MS}, A11-485), and the run says both. Returns that line, or null while there is
 * nothing to say: the reviewer is still working, or an attempt is still to come. Nothing is attempted while the reviewer is working.
 */
async function unpostedVerdict(ctx: PoolContext, port: ReviewerPort, state: ReviewState, url: string, key: string): Promise<string | null> {
  const repost = ctx.reviewerReposts.get(key);
  if (repost?.retryAt !== undefined) return retryVerdict(ctx, port, state, url, { reason: repost.reason ?? NOT_ON_PULL, retryAt: repost.retryAt });
  const reason = await verdictGivenUp(ctx, port, state, url, key);
  return reason === null ? null : scheduleRetry(ctx, url, key, reason);
}

/** Records when the pool next starts a fresh reviewer for a head it gave up on, with the reason it gave up, and answers the line the run says (A11-485). On disk, so a restart keeps it. */
function scheduleRetry(ctx: PoolContext, url: string, key: string, reason: string): string {
  const retryAt = ctx.now() + VERDICT_RETRY_MS;
  ctx.reviewerReposts.set(key, { ...ctx.reviewerReposts.get(key) ?? { attempts: MAX_REPOST_ATTEMPTS }, reason, retryAt });
  rememberReviewers(ctx);
  log(`${url}: the verdict at ${splitHeadKey(key).head.slice(0, 8)} is not posted (${reason}), so a fresh reviewer is started for it at ${new Date(retryAt).toISOString()}`);
  return unpostedLine(reason, retryAt);
}

/**
 * A head the pool gave up on (A11-485): before its retry time the line says when it is; from then, while the pull request is open, the cycle starts again with a fresh reviewer, its attempts counted from none, so it has its own prompt and its own
 * reposts. Recorded BEFORE the start, as every start is. A refused start is scheduled again, and is not counted as herdr's refusal of the head (`counts: false`): two refused retries must not hand the head to a person.
 * A pull request GitHub shows merged or closed owes no verdict, and nothing is said; its memory is forgotten when it is retired. While the reviewer still works, or the pull request cannot be read, the line and its retry time stay,
 * so a retry that stays overdue is still seen by the `unrouted-human-wait` signal. A retry the pool finds it owes nothing after all, looking again right before the start (A11-519), starts nothing: a review posted meanwhile ends
 * the head's record, and anything else keeps the retry as it stood, looked at again on the next sweep. The verdict file the head has does not stop it: that file was given up on, and the fresh reviewer writes its own.
 */
async function retryVerdict(ctx: PoolContext, port: ReviewerPort, state: ReviewState, url: string, { reason, retryAt }: Readonly<{ reason: string; retryAt: number }>): Promise<string | null> {
  const key = `${url}@${state.head}`;
  if (ctx.now() < retryAt) return unpostedLine(reason, retryAt);
  if (await port.settled({ pr: url, head: state.head }) === "working") return unpostedLine(reason, retryAt);
  const pull = await ctx.codeHost.readPullState(url);
  if (pull === null) return unpostedLine(reason, retryAt);
  if (pull !== "OPEN") return null;
  const before = ctx.reviewerReposts.get(key);
  ctx.reviewerReposts.set(key, { attempts: 0 });
  const started = await startAgain(ctx, port, url, state, { counts: false });
  if (started.skipped === "posted") return null;
  if (started.skipped !== undefined) {
    if (before !== undefined) ctx.reviewerReposts.set(key, before);
    return unpostedLine(reason, retryAt);
  }
  if (started.refusal !== null) return scheduleRetry(ctx, url, key, `a fresh reviewer could not be started: ${started.refusal}`);
  log(`${url}: the verdict at ${state.head.slice(0, 8)} was still not posted, so a fresh reviewer was started for it`);
  return null;
}

/**
 * Starts a new reviewer for a head whose reviewer has ended; `counts` says whether herdr's refusal of it counts toward the head's refusal note (A11-241). It does not adopt a pane herdr still lists for the head: that is the reviewer that ended, and the port closes it before it starts the new one. The memory is written by the start.
 * It is the one path of every fresh start (A11-459, A11-485 and A11-496), and it LOOKS AGAIN FIRST (A11-519): a start closes the reviewer before it, so one that was still working, or whose review landed after the sweep read the pull request, would be cut
 * off and paid for twice. It answers `skipped` with the reason, and starts nothing, when {@link noRestartFor} finds one, or when `stillOwed`, a caller's own last look, says the head is owed none (`file`).
 * `ctx` is the pool, `port` the reviewer, and `url` and `state` the pull request at the head. `stuck` replaces a reviewer stopped on a dialog it cannot answer (A11-496), which the port reads as working, since it has not exited.
 */
async function startAgain(ctx: PoolContext, port: ReviewerPort, url: string, state: ReviewState, { counts, stillOwed, stuck }: Readonly<{ counts: boolean; stillOwed?: () => boolean; stuck?: true }>): Promise<StartAnswer> {
  const skipped = await noRestartFor(ctx, port, { ref: { pr: url, head: state.head }, stuck }) ?? (stillOwed?.() === false ? "file" : null);
  if (skipped === "posted") forgetPostedHead(ctx, url, state.head);
  if (skipped !== null) return { refusal: null, tookOver: null, skipped };
  return startWith(ctx, port, url, state.head, { ...await firstReviewKind(ctx, url, state), adopts: false, counts, restarts: true });
}

/** Forgets, in the pool `ctx`, the repost record of `url` at `head`, whose review was posted while a fresh reviewer was owed it, and says so: the head owes nothing (A11-519). */
function forgetPostedHead(ctx: PoolContext, url: string, head: string): void {
  if (ctx.reviewerReposts.delete(`${url}@${head}`)) rememberReviewers(ctx);
  log(`${url}: a review at ${head.slice(0, 8)} was posted meanwhile, so no fresh reviewer is started`);
}

/**
 * Why a fresh reviewer for `ref` (its pull request and head) is not to start now, or null when it is (A11-519): in this order, the `port`'s reviewer is working again, or the pull request read afresh through the pool `ctx` (never the
 * sweep's shared read, A11-365) cannot be read, has moved to another head (which gets its own first review), or has a review posted at this head. A reviewer `stuck` on a dialog is not asked whether it works (A11-496). It changes nothing.
 */
async function noRestartFor(ctx: PoolContext, port: ReviewerPort, { ref, stuck }: Readonly<{ ref: ReviewerRef; stuck?: true }>): Promise<NoRestart | null> {
  if (stuck === undefined && await port.settled(ref) === "working") return "working";
  const fresh = await ctx.codeHost.readReviewState(ref.pr, { fresh: true });
  if (fresh === null) return "unread";
  if (fresh.head !== ref.head) return "moved";
  return reviewPostedAt(fresh.reviews, ref.head) ? "posted" : null;
}

/**
 * Starts the reviewer for `url` at `head` (A11-119's one start path, and A11-156's re-review by the same path). Recorded BEFORE the start, so an instance stopped while the reviewer starts never
 * starts it again for this head; a refusal un-records it. A first review adopts one herdr already lists for this head, where a re-review has none to adopt. The port claims the head for
 * this instance first (A11-149), so a head another instance holds is refused here. A refusal is said once per `url@head`, so a sweep every few minutes does
 * not repeat it for a pull request that stays red. Each start that went ahead is counted for the restart figure, a restart when `kind` says so (A11-519), and written with the memory, so a restart of the board keeps the hour's count.
 */
async function startWith(ctx: PoolContext, reviewer: ReviewerPort, url: string, head: string, kind: StartKind): Promise<StartAnswer> {
  const { refusedHeads, reviewerDropped } = ctx;
  const key = `${url}@${head}`;
  const dropped = kind.droppedKey(key);
  const { looks } = ctx.reviewerMemory;
  // A head can be started more than once (a re-review): what an earlier start recorded is put back when this one is refused, so the body it saw is still the one a later look compares with.
  const recordedBefore = kind.recorded.has(key);
  const earlierLook = looks.get(key);
  kind.recorded.add(key);
  // The decisions a start was briefed with are known only when a run holds the pull request: with none, the brief carries no ticket, and a later change cannot be told from the first sight of them.
  const decisions = heldBy(ctx, url) === undefined ? {} : { decisions: kind.brief.decisions ?? "", plan: kind.brief.planDecisions ?? "" };
  // The lines of the ticket's Decisions that summoned this re-review, kept so that a re-review that stays not convinced after them can be shown to the planner (A11-290).
  const decided = (kind.brief.rereview?.decisions ?? []).filter(({ kind: change }) => change === "added").map(({ text }) => text).join("\n");
  looks.set(key, { at: ctx.now(), body: kind.body, ...decisions, ...(decided === "" ? {} : { decided }) });
  reviewerDropped.delete(dropped);
  rememberReviewers(ctx);
  const adopted = kind.adopts && await reviewer.live({ pr: url, head });
  const started = adopted ? null : await reviewer.start({ pr: url, head }, kind.brief);
  const refusal = started !== null && "refusal" in started ? started.refusal : null;
  // Counted before the memory is written, so a restart keeps the count; the card follows it at the end of the look (A11-241).
  const counted = kind.counts && countStartRefusal(ctx, key, refusal);
  if (started === null) {
    if (counted) rememberReviewers(ctx);
    return { refusal: null, tookOver: null };
  }
  if (!("refusal" in started)) {
    // Why this reviewer has no claim is kept with the start, so the board keeps saying so while it runs, across a restart (A11-172).
    if (started.unclaimed === undefined) ctx.reviewerMemory.unclaimed.delete(key);
    else ctx.reviewerMemory.unclaimed.set(key, started.unclaimed);
    // The port recorded the head its seat's reviewer was started for: written now, so a restart reads that reviewer as live.
    recordStart(ctx.reviewerMemory.starts, { key, at: ctx.now(), restart: kind.restarts === true });
    rememberReviewers(ctx);
    log(`${url}: started ${started.label} ${kind.says} ${head.slice(0, 8)}`);
    if (kind.recorded === ctx.reviewerStarted) sayGreenGap(ctx, url, head, key);
    if (started.tookOver !== undefined) log(`${url}: ${started.tookOver}`);
    return { refusal: null, tookOver: started.tookOver ?? null, ...withUnclaimed(started.unclaimed) };
  }
  if (!recordedBefore) {
    kind.recorded.delete(key);
    reviewerDropped.add(dropped);
  }
  if (earlierLook === undefined) looks.delete(key);
  else looks.set(key, earlierLook);
  rememberReviewers(ctx);
  if (!refusedHeads.has(dropped)) {
    refusedHeads.add(dropped);
    log(started.refusal);
  }
  return { refusal: started.refusal, tookOver: null, ...withUnclaimed(started.unclaimed) };
}

/**
 * Counts a start that came to `refusal` for `key` (`url@head`), or clears the count when it started (`refusal` null) (A11-241). Only herdr's own refusal to start an agent counts (`herdrStartRefusalReason`): any other refusal
 * is something else in the way, and ends the run of herdr's. The same reason as last time adds one; a different reason starts again at 1. Returns whether the memory changed, for the caller to write.
 */
function countStartRefusal(ctx: PoolContext, key: string, refusal: string | null): boolean {
  const { refusals } = ctx.reviewerMemory;
  const reason = refusal === null ? null : herdrStartRefusalReason(refusal);
  if (reason === null) return refusals.delete(key);
  const before = refusals.get(key);
  refusals.set(key, { reason, count: before?.reason === reason ? before.count + 1 : 1 });
  return true;
}

/** Says how long after its checks were first read green a head's reviewer started, and that it was late when it was past {@link REVIEW_START_LIMIT_MS}, so the idle gaps show in the log (A11-306). Forgets the head's green. */
function sayGreenGap(ctx: PoolContext, url: string, head: string, key: string): void {
  const seen = ctx.greenSeen.get(key);
  ctx.greenSeen.delete(key);
  if (seen === undefined) return;
  const gap = ctx.now() - seen;
  log(`${url}: the reviewer started ${Math.round(gap / 1000)} s after the checks of ${head.slice(0, 8)} were first read green${gap > REVIEW_START_LIMIT_MS ? `, later than the ${REVIEW_START_LIMIT_MS / 60_000} minutes it is to start within` : ""}`);
}

/**
 * One cycle of attempts at a head's verdict (A11-83, A11-459): the reason the pool gives up on it, or null while an attempt is still to come or the reviewer is working.
 */
async function verdictGivenUp(ctx: PoolContext, port: ReviewerPort, state: ReviewState, url: string, key: string): Promise<string | null> {
  const { head } = state;
  const { reviewerReposts } = ctx;
  const ref = { pr: url, head };
  const repost = reviewerReposts.get(key) ?? { attempts: 0 };
  const recordRepost = (next: Repost) => {
    reviewerReposts.set(key, next);
    rememberReviewers(ctx);
  };
  if (repost.attempts >= MAX_REPOST_ATTEMPTS) return repost.reason ?? NOT_ON_PULL;
  if (await port.settled(ref) === "working") return null;
  // The reviewer has ended: its review may have been posted since the sweep read the pull request (the code host shares one read among a sweep's readers), so it is read afresh before anything is posted again (A11-365).
  const fresh = await ctx.codeHost.readReviewState(url, { fresh: true });
  if (fresh !== null && fresh.head === head && reviewPostedAt(fresh.reviews, head)) return null;
  const file = port.verdictFileOf(ref);
  if (file === null) {
    // Nothing to post. The reviewer is prompted once, as a reviewer that has just started is. A second look with no file means the prompt failed or wrote none (a board restart took the pane, say): one FRESH reviewer
    // is started for the head (A11-459), and a fresh reviewer that also ends with no file ends the cycle.
    if (repost.fresh === true) return NO_VERDICT_FILE;
    if (repost.attempts > 0) {
      if (repost.reason !== NO_VERDICT_FILE) return NO_VERDICT_FILE;
      await startFreshReviewer(ctx, port, state, url, recordRepost);
      return null;
    }
    recordRepost({ attempts: 1, reason: NO_VERDICT_FILE });
    const prompted = await port.reprompt(ref, await briefOf(ctx, url, state));
    if ("refusal" in prompted) log(`${url}: ${prompted.refusal}`);
    return null;
  }
  const answer = await port.repostVerdict(ref, file);
  if ("posted" in answer) {
    // Counted until a review at this head is on the pull request: the next watch clears the count, and a repost is not made again meanwhile.
    recordRepost({ attempts: repost.attempts + 1 });
    log(`${url}: posted the verdict file ${file} for ${head.slice(0, 8)} through the verdict door`);
    return null;
  }
  const attempts = answer.final ? MAX_REPOST_ATTEMPTS : repost.attempts + 1;
  recordRepost({ attempts, reason: answer.refusal });
  log(`${url}: the verdict at ${head.slice(0, 8)} is not posted (${answer.final ? "not retried" : `attempt ${attempts} of ${MAX_REPOST_ATTEMPTS}`}): ${answer.refusal}`);
  return attempts >= MAX_REPOST_ATTEMPTS ? answer.refusal : null;
}

/**
 * Starts the one fresh reviewer a head gets after its reviewer ended with no verdict file and its prompt came to nothing (A11-459). Recorded BEFORE the start, as every start is, so a stop in the middle never starts a second one;
 * a refusal of the start puts the mark back, so the next sweep tries again, and the cycle ends only once a fresh reviewer has itself ended with no file. Nothing is said while the new reviewer works. A start the pool finds it owes
 * nothing after all (A11-519) puts the mark back too, except for a review posted meanwhile, which has ended the head's record. A verdict file written since the prompt is what the prompt was for: the next sweep posts it, and no
 * fresh reviewer is started.
 */
async function startFreshReviewer(ctx: PoolContext, port: ReviewerPort, state: ReviewState, url: string, record: (next: Repost) => void): Promise<void> {
  const before = ctx.reviewerReposts.get(`${url}@${state.head}`) ?? { attempts: 1 };
  record({ ...before, fresh: true });
  const started = await startAgain(ctx, port, url, state, { counts: true, stillOwed: () => port.verdictFileOf({ pr: url, head: state.head }) === null });
  if (started.skipped === "posted") return;
  if (started.skipped !== undefined) record(before);
  else if (started.refusal === null) log(`${url}: the reviewer for ${state.head.slice(0, 8)} ended with no verdict file and its prompt did not bring one, so a fresh reviewer was started`);
  else record(before);
}

/** Puts what herdr's refusals say of the run that holds `url` on its card, or takes it off once none is refused twice. A pull request no run holds has no card: `agent-org doctor` is where it is read. Writes the queue only when the card changes. */
function showStartRefusals(ctx: PoolContext, url: string): void {
  const held = heldBy(ctx, url);
  if (held === undefined) return;
  const next = recordReviewerRefusal(ctx.store.get(), held.ticket.key, refusalNoteOf(ctx, held), ctx.now());
  if (next !== ctx.store.get()) ctx.store.set(next);
}

/**
 * What herdr's refusals say of a run (A11-241): each of its pull requests whose reviewer herdr has refused to start {@link REFUSED_TWICE} times for the same reason, as `<pull request>: <herdr's reason>`, joined; null while none is.
 * A refusal that is not herdr's (a claim another instance holds, checks not green) is never counted, so it never reaches here.
 */
function refusalNoteOf(ctx: PoolContext, entry: Entry): string | null {
  const lines = pullsOf(entry).flatMap(({ url }) => [...ctx.reviewerMemory.refusals]
    .filter(([key, { count }]) => key.startsWith(`${url}@`) && count >= REFUSED_TWICE).map(([, { reason }]) => `${pullLabel(url)}: ${reason}`));
  return lines.length > 0 ? lines.join("; ") : null;
}

/** Forgets the refusals of every head of `url` but the one under `kept` (`url@head`): a new head is a new review, and a head whose review is posted keeps none (`kept` null). Returns whether any went. */
function forgetRefusalsExcept(ctx: PoolContext, url: string, kept: string | null): boolean {
  const { refusals } = ctx.reviewerMemory;
  const stale = [...refusals.keys()].filter((key) => key.startsWith(`${url}@`) && key !== kept);
  for (const key of stale) refusals.delete(key);
  return stale.length > 0;
}

/** Notes the first look that reads a head's checks settled green with no review on it, which the gap to its reviewer's start is counted from (A11-306). */
function noteGreen(ctx: PoolContext, key: string): void {
  if (!ctx.greenSeen.has(key)) ctx.greenSeen.set(key, ctx.now());
}

/** Forgets the green read of every head of `url` but the one under `kept` (`url@head`; none when null): a new head is read afresh, and a head whose checks went red again, or whose review is posted, is counted from its next green (A11-306). */
function forgetGreen(ctx: PoolContext, url: string, kept: string | null): void {
  for (const key of [...ctx.greenSeen.keys()]) if (key.startsWith(`${url}@`) && key !== kept) ctx.greenSeen.delete(key);
}

/** The first review of a head, whose refusals of herdr's count toward asking a person (A11-241). */
async function startFor(ctx: PoolContext, reviewer: ReviewerPort, url: string, state: ReviewState): Promise<StartAnswer> {
  return startWith(ctx, reviewer, url, state.head, { ...await firstReviewKind(ctx, url, state), counts: true });
}

/** The first review of a head, started by the early pass of green heads (A11-306): the same start, whose refusals count nothing, since the full sweep counts them. */
async function startEarlyFor(ctx: PoolContext, reviewer: ReviewerPort, url: string, state: ReviewState): Promise<StartAnswer> {
  return startWith(ctx, reviewer, url, state.head, { ...await firstReviewKind(ctx, url, state), counts: false });
}

/**
 * The takeover the board keeps for a head (A11-149): the one this start made, else the one an earlier sweep made on the same head. The sweeps that follow find
 * the reviewer running and start nothing, so the note is kept until the head changes.
 */
function tookOverOf(started: StartAnswer | null, kept: PullRead | undefined, head: string): string | undefined {
  if (started?.tookOver) return started.tookOver;
  return kept?.head === head ? kept.tookOver : undefined;
}

/**
 * What the board keeps of a head's claim that could not be written (A11-172): this start's, else, while a reviewer runs that started without a claim, the reason the pool remembers for it (so a restart, and a start
 * `ticket:review` made, are said too). A refused start is tried again on the next sweep, so it is not kept.
 */
function unclaimedNoteOf(started: StartAnswer | null, rememberedWhileReviewing: string | undefined): PullRead["unclaimed"] {
  if (started?.unclaimed !== undefined) return { reason: started.unclaimed, started: started.refusal === null };
  return started === null && rememberedWhileReviewing !== undefined ? { reason: rememberedWhileReviewing, started: true } : undefined;
}

/**
 * The replies to the reviewer's block, posted after it by the board's own account or a person the org declares (`replyAuthorsOf`), or null when they could not be asked: the account the board acts
 * as cannot be read, or the code host does not answer. Null is never "no reply", so the head is asked about again on the next look; it is said once.
 */
async function repliesAfter(ctx: PoolContext, url: string, key: string, since: number): Promise<readonly Reply[] | null> {
  const { codeHost, ownLogin, refusedHeads } = ctx;
  const unasked = `${key}#replies`;
  const said = (why: string) => {
    if (refusedHeads.has(unasked)) return;
    refusedHeads.add(unasked);
    log(`${url}: ${why}, so a reply to its review is not looked for; the next look asks again`);
  };
  // A code host of contract 1.1 reads no replies: said once, as an unreadable answer is, and no re-review is asked.
  if (typeof codeHost.readReplies !== "function") {
    said("the code host does not read replies");
    return null;
  }
  ownLogin.value ??= await codeHost.readOwnLogin();
  if (ownLogin.value === null) {
    said("the account the board acts as could not be read");
    return null;
  }
  const replies = await codeHost.readReplies(url, { since, authors: replyAuthorsOf(ownLogin.value) });
  if (replies === null) said("its replies could not be read");
  else refusedHeads.delete(unasked);
  return replies;
}

/**
 * A RE-REVIEW OF A HEAD THAT STAYS BLOCKED, WHEN SOMETHING NEW ANSWERS THE BLOCK (A11-156, A11-235): when the reviewer's newest review at the head is its `not convinced`, no reviewer is live for the head, and the checks are green,
 * the reviewer is started once more for the same head if the pull request body now differs from the body of the head's last look, or a reply to the block has been posted since the block AND the last look by the board's own account or a person
 * the org declares, or the ticket's Decisions differ from the ones the head's last look was briefed with (A11-250; a person's decision answers a block as a reply does). The brief carries the changed lines and the replies, and any reply or new description
 * line that claims a person decided something and does not link the ticket (`unsupported`), so the reviewer checks the answer, and it still reads the whole diff. A head with no look (started before looks were kept) is re-reviewed by a reply only, and
 * never again if it was re-reviewed then. Every start records a look, so a re-review needs something new each time: a reply the reviewer still rejects cannot summon it again without new work.
 *
 * For a pull request a run holds, the re-review waits only while the run's worker is working (`mayRereview`, A11-274), so the reviewer never reads a body the worker is still editing, and counts as one of the run's rounds
 * (`countRereview`): with none left the run goes to the cap round's deciding agent, or to a person when the board does not watch it (A11-495), and no reviewer starts. A pull request no run holds has no rounds and no cap. Returns the start's answer, or null when nothing was asked.
 */
async function rereviewFor(ctx: PoolContext, reviewer: ReviewerPort, url: string, state: ReviewState): Promise<StartAnswer | null> {
  const { head } = state;
  const block = standingBlock(state.reviews, head);
  const look = ctx.reviewerMemory.looks.get(`${url}@${head}`);
  if (block === null || !await rereviewable(ctx, reviewer, url, state, look)) return null;
  const held = heldBy(ctx, url);
  if (held !== undefined && !mayRereview(held)) return null;
  const changed = bodyAnswersBlock(held, block, bodyChangeSince(look, state));
  const decided = decisionsChangeSince(look, held);
  const amended = planChangeSince(ctx, look, held);
  // The board's own record of a refused re-review is a comment of its account, and answers nothing (A11-290).
  const replies = (await repliesAfter(ctx, url, `${url}@${head}`, Math.max(block.at, look?.at ?? 0)))?.filter(({ text }) => !isRereviewComment(text)) ?? null;
  if (replies === null) return null;
  const unanswered = [replies, changed, decided, amended].every((answer) => answer.length === 0);
  if (unanswered) return null;
  if ((await ctx.codeHost.readPullState(url)) !== "OPEN") return null;
  const how = answeredHow({ edited: changed.length > 0, decided: decided.length > 0, amended: amended.length > 0 });
  if (held !== undefined && !roundsLeft(held)) {
    unreviewedAtCap(ctx, held, answeredWords(url, head, how));
    return null;
  }
  const quoted = replies.slice(-MAX_REPLIES_QUOTED).map(({ author, url: where, text }) => ({ author, url: where, text }));
  const brief = rereviewBrief(await briefOf(ctx, url, state), held, { replies: quoted, changed, decided, amended });
  const started = await startWith(ctx, reviewer, url, head, { recorded: ctx.reviewerRereviewed, droppedKey: rereviewKey, says: "to re-review", brief, adopts: false, body: bodyOf(state), counts: true });
  if (held !== undefined && started.refusal === null) update(ctx, (queue) => countRereview(queue, held.ticket.key, ctx.now(), `the block was answered ${how}`));
  return started;
}

/**
 * The brief of a re-review (A11-156, A11-235, A11-250): the ticket's brief, and what answered the block. A reply or a new description line that claims a person decided something is `unsupported` unless it links the
 * ticket, and a ticket that states no decisions supports none (`ticketUrl` null).
 */
function rereviewBrief(brief: ReviewBrief, held: Entry | undefined, { replies, changed, decided, amended }: Answers): ReviewBrief {
  const ticketUrl = held !== undefined && hasDecisionsSection(held.ticket.description) ? held.ticket.url : null;
  const claimed = [...replies.map(({ text }) => text), ...changed.filter(({ kind }) => kind === "added").map(({ text }) => text)];
  const unsupported = unsupportedClaims(claimed, ticketUrl);
  return { ...brief, rereview: { replies, ...(changed.length === 0 ? {} : { body: changed }), ...(decided.length === 0 ? {} : { decisions: decided }), ...(amended.length === 0 ? {} : { planDecisions: amended }), ...(unsupported.length === 0 ? {} : { unsupported }) } };
}

/** Routes the run that holds a block it has no round left to answer to the cap round's deciding agent (A11-495), or hands it to a person (once) when the board does not watch it, instead of starting the reviewer (A11-235). */
function unreviewedAtCap(ctx: PoolContext, held: Entry, answered: string): void {
  if (held.handedBack !== undefined) return;
  log(`${held.ticket.key}: ${answered}; it has no round left`);
  update(ctx, (queue) => rereviewAtCap(queue, held.ticket.key, answered, ctx.now()));
}

/**
 * Whether the head's block may be looked at again now: the checks have settled (or are red only for approval coverage, which the block's own review leaves red until the refusal is rerun, A11-549), no reviewer is live for the head, and it was not re-reviewed before looks were kept (such a head has no look to compare with, and
 * A11-156's one re-review by reply is spent).
 */
async function rereviewable(ctx: PoolContext, reviewer: ReviewerPort, url: string, state: ReviewState, look: Look | undefined): Promise<boolean> {
  const spent = look === undefined && ctx.reviewerRereviewed.has(`${url}@${state.head}`);
  return !spent && (state.settled || await onlyApprovalRed(ctx, state)) && !await reviewer.live({ pr: url, head: state.head });
}

/**
 * The lines of the plan's decisions that changed since `look` (A11-290): for a pull request a run holds, the decisions its plan records now, against the decisions the head's last start was briefed with. A planner that amends a decision of a stand-off changes them, and the
 * reviewer re-reviews bound by the amendment. Empty when no run holds the pull request, the look does not know the plan's decisions (one written before they were kept, or taken when the plan could not be read or had none), or the plan cannot be read now.
 */
function planChangeSince(ctx: PoolContext, look: Look | undefined, held: Entry | undefined): ReviewBodyLine[] {
  const before = look?.plan;
  if (before === undefined || held === undefined || !knowsPlan(before)) return [];
  const now = planDecisions(ctx, held.ticket.key);
  // A plan that cannot be read now, or records no decision now, is not a plan that was amended: a transient read failure must not summon the reviewer for a block nobody answered.
  return now === null || isPlanUnreadable(now) ? [] : changedLines(before, now);
}

/**
 * The lines of the ticket's decisions that changed since `look` (A11-250): for a pull request a run holds, the decisions its ticket states now, against the decisions the head's last start was briefed with. Empty when no run holds the pull request
 * (no ticket is known), or the look is older than decisions were kept and so does not know them: such a head is re-reviewed by a reply or the body only. The deciding agent's decision to uphold the review is no change the reviewer is asked about: the worker answers the review (A11-553).
 */
function decisionsChangeSince(look: Look | undefined, held: Entry | undefined): ReviewBodyLine[] {
  if (look?.decisions === undefined || held === undefined) return [];
  return changedLines(look.decisions, decisionsOf(held.ticket.description) ?? "").filter(({ text }) => !asksNothingOfReviewer(text));
}

/**
 * The lines of the pull request body that changed since `look`, as the reviewer is told them (A11-235): the old lines that are gone and the new ones, in reading order, with the lines that are blank left out, so a
 * change of spacing is no answer. Empty when the head has no look (the body it was started with is not known), or the body reads as it did.
 */
function bodyChangeSince(look: Look | undefined, state: ReviewState): ReviewBodyLine[] {
  return look === undefined ? [] : changedLines(look.body, bodyOf(state));
}

/**
 * Once its verdict is posted, the reviewer for this head closes: its workspace goes, and its checkout stays (`close`). One still working is kept
 * in `closing`, which `releaseReviewers` asks again: a not-convinced verdict starts a round, and no watch reads this run until it ends.
 * A re-review's reviewer is the exception (A11-156): the block that stands at its head is the one it answers, so it closes once it has posted its own review, or has ended its turn.
 */
async function closeAnsweredReviewer(ctx: PoolContext, reviewer: ReviewerPort, url: string, state: ReviewState): Promise<void> {
  const { closing, reviewerRereviewed } = ctx;
  const { head } = state;
  const ref = { pr: url, head };
  const key = `${url}@${head}`;
  const verdict = reviewVerdict(state.reviews, head);
  const awaitingOwn = reviewerRereviewed.has(key) && verdict === "not-convinced" && await reviewer.settled(ref) === "working";
  if (verdict !== null && !awaitingOwn) recordReviewBeside(ctx, { pr: url, head, verdict, posted: newestReviewOn(state.reviews, head)?.at ?? ctx.now() });
  if (verdict === null || awaitingOwn || !await reviewer.live(ref)) return;
  const answer = await reviewer.close(ref);
  if ("refusal" in answer) {
    log(answer.refusal);
    closing.delete(key);
  } else if (answer.state === "busy") closing.set(key, ref);
  else closing.delete(key);
}

/**
 * {@link recordReview}, not waited for: the reviewer's sessions are read from disk, and the look that saw the verdict goes on to close the reviewer meanwhile. One review is read once at a time.
 */
function recordReviewBeside(ctx: PoolContext, seen: SeenReview): void {
  const busy = recordingReviews.get(ctx) ?? new Set<string>();
  recordingReviews.set(ctx, busy);
  const key = `${seen.pr}@${seen.head}@${seen.posted}`;
  if (busy.has(key)) return;
  busy.add(key);
  void recordReview(ctx, seen)
    .catch((err: unknown) => log(`${seen.pr}: the reviewer's tokens for its review at ${seen.head.slice(0, 8)} could not be recorded (${messageOf(err)})`))
    .finally(() => busy.delete(key));
}

/**
 * Adds the review the board sees to the outcome record of the run that holds its pull request, with the reviewer's Codex tokens since that pull request's review before it, and appends the
 * record (A11-430). A run with no record yet, or one that holds this review already, is left alone before any session is read, so each look of a reviewed head costs nothing more.
 */
export async function recordReview(ctx: PoolContext, seen: SeenReview): Promise<void> {
  const held = heldBy(ctx, seen.pr);
  if (held?.outcomeRun === undefined || holdsReview(held.outcomeRun, seen)) return;
  const label = [...ctx.reviewerMemory.heads].find(([, head]) => head === seen.head)?.[0];
  const read = label === undefined
    ? { unreadable: `the board holds no reviewer seat for ${seen.pr} at ${seen.head.slice(0, 8)}` }
    : await reviewerTurns({ dir: ctx.codexSessions, label, after: reviewTurnsAfter(held.outcomeRun, seen.pr), now: ctx.now() });
  // Read again after the sessions were read: the loop ran meanwhile, and a round may have ended and grown the run.
  const entry = ctx.store.get().entries.find(({ ticket }) => ticket.key === held.ticket.key);
  const ended = entry === undefined ? null : reviewEndOf(entry, seen, read, ctx.now());
  if (entry === undefined || ended === null) return;
  update(ctx, (queue) => recordOutcomeRun(queue, entry.ticket.key, ended.outcomeRun));
  if ("unreadable" in read) log(`${entry.ticket.key}: the reviewer's tokens for its review of ${seen.pr} could not be read: ${read.unreadable}`);
  appendOutcomeSaying(ctx.settings.stateDir, ended.record);
}

/** Says a claim that could not be written once per distinct reason, not once per pull request (A11-172): the pull request's own refusal line is its own, and this is the one line for the cause. */
function sayClaimProblem(ctx: PoolContext, { reason, started }: NonNullable<PullRead["unclaimed"]>): void {
  const said = `${CLAIM_PROBLEM}${reason}`;
  if (ctx.refusedHeads.has(said)) return;
  ctx.refusedHeads.add(said);
  log(started ? `reviews start without a claim on GitHub, because no other instance is seen: ${reason}` : `reviews cannot be claimed on GitHub: ${reason}`);
}

/**
 * The dialog the head's reviewer is stopped on and the port could not answer (A11-221, contract 1.6): its first line, and whether a fresh reviewer may be tried for it (A11-496: not for Codex's trust dialog, nor for the
 * last look's finding kept by a look that could not be made), or null while the reviewer shows none (a reviewer of 1.5, which has no `unblock`, never does). A dialog the port answered is logged. One it left is logged
 * once per dialog, with its text (contract 2.1), and kept on the pull request's read until a look finds none.
 */
async function stoppedDialog(ctx: PoolContext, reviewer: ReviewerPort, url: string, ref: ReviewerRef): Promise<StuckDialog | null> {
  const before = ctx.pullReads.get(url);
  // A look that could not be made says nothing of a dialog, so the last look's finding at this head stands.
  const unread = (why: string): StuckDialog | null => {
    sayOnce(ctx, `${url}@${ref.head}#dialog-unread`, `${url}: the reviewer's dialog could not be looked at (${why}); the last look stands until one can`);
    return before?.head === ref.head && before.dialog !== undefined ? { first: before.dialog, restart: false } : null;
  };
  let seen: ReviewerDialog | null | undefined;
  try {
    seen = await reviewer.unblock?.(ref);
  } catch (err) {
    return unread(messageOf(err));
  }
  if (seen === null || seen === undefined) return null;
  if ("unread" in seen) return unread(seen.unread);
  if ("answered" in seen) {
    log(`${url}: answered the reviewer's dialog at ${ref.head.slice(0, 8)}: "${seen.answered}"`);
    return null;
  }
  sayOnce(ctx, `${url}@${ref.head}#dialog:${seen.stuck}`, `${url}: the reviewer stopped on a dialog it cannot answer: "${seen.stuck}"; its text: ${redactForLog(seen.text ?? seen.stuck)}`);
  return { first: seen.stuck, restart: seen.trust !== true };
}

/**
 * The first line of the dialog `stuck` that the reviewer of `url` at the head of `state` is stopped on, once the pool `ctx` has tried one fresh reviewer for the head in its place through `port` (A11-496), or null when it
 * did, so no person is asked. Only a head still `owed` its review gets one: a re-review's head has its review posted, and a carried approval needs none. A dialog the fresh reviewer may not be tried for, a head that had
 * its fresh reviewer already, and a start that was skipped keep the dialog for a person. A refused start does not: the port closes the stuck reviewer before it starts one, so the next look finds what is left. Nothing is
 * pressed in the dialog.
 */
async function freshReviewerOnce(ctx: PoolContext, port: ReviewerPort, { url, state, stuck, owed }: Readonly<{ url: string; state: ReviewState; stuck: StuckDialog; owed: boolean }>): Promise<string | null> {
  const key = `${url}@${state.head}`;
  if (!stuck.restart || !owed || ctx.reviewerDialogRestarts.has(key)) return stuck.first;
  ctx.reviewerDialogRestarts.add(key);
  const started = await startAgain(ctx, port, url, state, { counts: false, stuck: true });
  if (started.skipped !== undefined) return stuck.first;
  const head = state.head.slice(0, 8);
  log(started.refusal === null ? `${url}: a fresh reviewer was started at ${head}, once, because its reviewer stopped on a dialog the board cannot classify`
    : `${url}: a fresh reviewer for the dialog at ${head} could not be started (${started.refusal}); the next look reads what is left`);
  return null;
}

/** Logs `line` once per `key`: the pool looks at the same pull request on every sweep. */
function sayOnce(ctx: PoolContext, key: string, line: string): void {
  if (ctx.refusedHeads.has(key)) return;
  ctx.refusedHeads.add(key);
  log(line);
}

/**
 * The state a look is made on: the one its caller read, else a read of the pull request. A reviewer that ended with no review on the pull request is about to have its verdict file posted again, so a state that shows no review is read afresh first (A11-356):
 * the code host may answer from a read made a few seconds ago, before the reviewer posted, and a verdict must not be posted twice.
 */
async function readForLook(ctx: PoolContext, reviewer: ReviewerPort, url: string, given: ReviewState | undefined): Promise<ReviewState | null> {
  const state = given ?? await ctx.codeHost.readReviewState(url);
  if (state === null || !await endedWithoutReview(ctx, reviewer, url, state)) return state;
  return (await ctx.codeHost.readReviewState(url, { fresh: true })) ?? state;
}

/**
 * Runs `look` after the look under way at `url`, if there is one, and says whether it had to wait. A look reads the pull request, decides whether to start a reviewer and records the start, with reads between those steps, and the feedback sweep, the
 * sweep of every open pull request and the early start of green heads each make it on a timer of their own: two at once would both pass the guards (a head with no reviewer, a block no re-review answered yet) and start a reviewer each, the second closing the first's workspace.
 * A look that waited does not use the state its caller read before: it was read before the look it waited for.
 */
function oneLookAtATime<T>(ctx: PoolContext, url: string, look: (waited: boolean) => Promise<T>): Promise<T> {
  const looking = LOOKING.get(ctx) ?? new Map<string, Promise<unknown>>();
  LOOKING.set(ctx, looking);
  const earlier = looking.get(url);
  const mine = (earlier === undefined ? look(false) : earlier.then(() => look(true), () => look(true)));
  looking.set(url, mine);
  const done = () => { if (looking.get(url) === mine) looking.delete(url); };
  mine.then(done, done);
  return mine;
}

/** Takes in what the reviewer memory file says and the pool does not: a start `ticket:review` made, its `url@head` and its seat's head (A11-119). */
function adoptRememberedReviewers(ctx: PoolContext): void {
  const { reviewerDropped, reviewerFile, reviewerMemory, reviewerRereviewed, reviewerStarted } = ctx;
  const { memory } = readReviewerMemory(reviewerFile);
  // A head the pool did not know is one `ticket:review` started: its look is taken in with it. For a head the pool holds, its own look is the newer, and one it un-recorded after a refused start is not brought back (A11-235).
  for (const key of memory.started) {
    if (reviewerDropped.has(key) || reviewerStarted.has(key)) continue;
    reviewerStarted.add(key);
    const look = memory.looks.get(key);
    if (look !== undefined && !reviewerMemory.looks.has(key)) reviewerMemory.looks.set(key, look);
  }
  for (const key of memory.rereviewed) if (!reviewerDropped.has(rereviewKey(key))) reviewerRereviewed.add(key);
  for (const [label, head] of memory.heads) reviewerMemory.heads.set(label, head);
  // The latest sighting of each instance, from the pool's copy or the file's: `ticket:review` may have seen a second instance since this pool last wrote. One past the lease says nothing now, so it is
  // neither taken in nor kept (A11-172).
  for (const [instance, at] of memory.seen) reviewerMemory.seen.set(instance, Math.max(at, reviewerMemory.seen.get(instance) ?? at));
  for (const [instance, at] of reviewerMemory.seen) if (ctx.now() - at >= REVIEW_LEASE_MS) reviewerMemory.seen.delete(instance);
  // Why a start `ticket:review` made has no claim, for the heads still started.
  for (const [key, reason] of memory.unclaimed) if (reviewerStarted.has(key) && !reviewerMemory.unclaimed.has(key)) reviewerMemory.unclaimed.set(key, reason);
}

/**
 * Every open pull request of the repositories the org holds gets its reviewer on each new head, whatever run it has (A11-119): a head whose checks have
 * settled green is started once, a head with a posted verdict is not, and a new head after requested changes is. It runs on the server's sweep, not on
 * `watchFeedback`, which reads only the pull requests of a watched run: one still running, one that ended `needs-human`, and one a person opened with no run
 * are all reviewed here. It queues no worker round, since a round is for a watched run. Runs only where there is a reviewer; what `ticket:review` started
 * is adopted first, so the two never start a second reviewer for one head.
 */
export async function reviewNewHeads(ctx: PoolContext): Promise<void> {
  const { codeHost, pullReads, reviewer, settings } = ctx;
  if (reviewer === undefined) return listWhileOff(ctx);
  adoptRememberedReviewers(ctx);
  const listed = new Set<string>();
  let unlisted = false;
  for (const repository of reviewedRepositoriesOf(settings.clones, await warmOrigins(settings.clones))) {
    const urls = await codeHost.openPullUrlsOf(repository);
    if (urls === null) {
      unlisted = true;
      log(`${repository}: its open pull requests could not be listed, so their reviewers are looked at on the next sweep`);
      continue;
    }
    for (const url of urls) {
      listed.add(url);
      const before = pullReads.get(url)?.unposted ?? null;
      const pulled = await reviewPull(ctx, reviewer, url);
      if (pulled === null) {
        log(`${url}: its reviewer could not be checked, the next sweep asks again`);
        continue;
      }
      // Said when it changes: a verdict that stays unposted is one line, not one per sweep.
      if (pulled.unposted !== null && pulled.unposted !== before) log(`${url}: ${pulled.unposted}`);
    }
  }
  // A pull request no longer open is no longer shown, unless a repository could not be listed: then what it showed stays until the next sweep reads it.
  if (!unlisted) for (const url of [...pullReads.keys()]) if (!listed.has(url)) pullReads.delete(url);
  if (!unlisted) forgetClosedRefusals(ctx, listed);
  if (!unlisted) for (const key of [...ctx.greenSeen.keys()]) if (!listed.has(splitHeadKey(key).url)) ctx.greenSeen.delete(key);
  forgetMendedClaimProblems(ctx);
}

/** Forgets the claim problems no pull request has any more, so one that comes back is said again (A11-172). */
function forgetMendedClaimProblems(ctx: PoolContext): void {
  const standing = new Set([...ctx.pullReads.values()].flatMap(({ unclaimed }) => (unclaimed === undefined ? [] : [`${CLAIM_PROBLEM}${unclaimed.reason}`])));
  for (const key of [...ctx.refusedHeads]) if (key.startsWith(CLAIM_PROBLEM) && !standing.has(key)) ctx.refusedHeads.delete(key);
}

/**
 * THE FIRST REVIEW OF A GREEN HEAD STARTS WITHIN 2 MINUTES OF ITS CHECKS GOING GREEN (A11-306). `reviewNewHeads` looks at everything about a pull request's reviewer, and its counts (the refusals that ask a person, A11-241, and the re-posts of a verdict, A11-83) are
 * counted per look, so it stays on the feedback cadence; this pass is on a minute and does one thing: it reads each open pull request's state, and looks at the ones whose head is green, has no review and has no reviewer started and no start refused, with the same
 * `reviewPull` and so the same start. A start it makes counts no refusal (`early`), and a head it left is looked at by `reviewNewHeads` as before, so the idle gap of a green head waiting for a sweep is at most this pass's cadence and nothing else changes.
 */
export async function startGreenReviewers(ctx: PoolContext): Promise<void> {
  const { codeHost, refusedHeads, reviewer, reviewerStarted, settings } = ctx;
  if (reviewer === undefined) return;
  adoptRememberedReviewers(ctx);
  for (const repository of reviewedRepositoriesOf(settings.clones, await warmOrigins(settings.clones))) {
    for (const url of (await codeHost.openPullUrlsOf(repository)) ?? []) {
      const state = await codeHost.readReviewState(url);
      if (state === null) continue;
      const key = `${url}@${state.head}`;
      const open = !reviewPostedAt(state.reviews, state.head) && !reviewerStarted.has(key) && !refusedHeads.has(key) && !ctx.reviewerMemory.carried.has(key);
      const due = open && (state.settled || await onlyApprovalRed(ctx, state));
      if (due) await reviewPull(ctx, reviewer, url, { state, early: true });
    }
  }
}

/** Forgets the refusals of pull requests that are no longer open (A11-241), so a merged or closed pull request does not keep a run at Needs you, or `agent-org doctor` failing. */
function forgetClosedRefusals(ctx: PoolContext, open: ReadonlySet<string>): void {
  const { refusals } = ctx.reviewerMemory;
  const gone = [...refusals.keys()].filter((key) => !open.has(splitHeadKey(key).url));
  if (gone.length === 0) return;
  const closed = new Set(gone.map((key) => splitHeadKey(key).url));
  for (const key of gone) refusals.delete(key);
  rememberReviewers(ctx);
  for (const url of closed) showStartRefusals(ctx, url);
}

/** The one line the board shows while some pull request cannot be claimed for review, or runs without a claim (A11-172), or null: only a machine with a reviewer on has one. */
export const claimWarningOf = (ctx: PoolContext): string | null => (ctx.reviewerState === "on" ? claimWarning(ctx.pullReads.values()) : null);

/** The key under which a sweep remembers it said the open pull requests cannot be listed (it shares `refusedHeads`, whose keys are `url@head`, so it can name no head). */
const UNLISTABLE = "unlistable";

/**
 * WITH REVIEWS REQUIRED AND THE REVIEWER OFF (A11-161), the sweep still lists the open pull requests of the repositories the org holds, through the code host, so each shows "waiting on the
 * reviewer (off)": it reads no review and starts nothing. It lists only what the gate names (`reviewedRepositoriesOf`): where the gate does not load (the reason a reviewer may be off) it says so
 * once, and the runs' own pull requests still show the line from the queue (`pullReviewsOf`). Does nothing when reviews are not required: nothing extra is shown anywhere.
 */
async function listWhileOff(ctx: PoolContext): Promise<void> {
  const { codeHost, offPulls, settings } = ctx;
  if (ctx.reviewerState !== "off-required") return;
  let repositories: string[];
  try {
    repositories = reviewedRepositoriesOf(settings.clones, await warmOrigins(settings.clones));
  } catch (err) {
    // Said once, not on every sweep: the gate that does not load does not load the next time either.
    if (!ctx.refusedHeads.has(UNLISTABLE)) log(`reviews are required and the reviewer is off, and the open pull requests cannot be listed for the board: ${messageOf(err).split("\n")[0]}`);
    ctx.refusedHeads.add(UNLISTABLE);
    return;
  }
  const listed = new Set<string>();
  let unlisted = false;
  for (const repository of repositories) {
    const urls = await codeHost.openPullUrlsOf(repository);
    if (urls === null) {
      unlisted = true;
      log(`${repository}: its open pull requests could not be listed, so the board looks again on the next sweep`);
      continue;
    }
    for (const url of urls) listed.add(url);
  }
  // A repository that could not be listed keeps what it showed until the next sweep reads it.
  if (!unlisted) offPulls.clear();
  for (const url of listed) offPulls.add(url);
}

/** The line each open pull request the board opened for a ticket on the queue reads as, with no read of GitHub: `text` for each, whatever phase its run is in (A11-286, `boardPullsOf`). */
const queueLines = (ctx: PoolContext, text: string): [string, string][] => boardPullsOf(ctx.store.get(), ctx.settledPulls).map(({ url }): [string, string] => [url, text]);

/**
 * The review line of each open pull request, by its url, as the board words it (A11-119, A11-161). With a reviewer on, the review state the pool read. With reviews required and the reviewer
 * off, "waiting on the reviewer (off)" for each pull request the sweep listed and each of a run's. With no reviewer and no requirement, "awaiting your review" for each of a run's open pull
 * requests, and nothing else: people review there.
 */
export function pullReviewsOf(ctx: PoolContext): Record<string, string> {
  switch (ctx.reviewerState) {
    // A pull request of the board's the reviewer has not read yet is listed too, so the map has every open pull request of every ticket in any phase (A11-286).
    case "on": return Object.fromEntries([...queueLines(ctx, NOT_READ_LINE), ...[...ctx.pullReads].map(([url, read]): [string, string] => [url, pullReviewText(read)])]);
    case "off-required": return Object.fromEntries([...[...ctx.offPulls].map((url): [string, string] => [url, REVIEWER_OFF_LINE]), ...queueLines(ctx, REVIEWER_OFF_LINE)]);
    case "none": return Object.fromEntries(queueLines(ctx, AWAITING_PERSON_LINE));
  }
}

/**
 * The reviewers of pull requests that have merged or closed, and of the verdicts still awaiting a close, asked on the server's own sweep (every
 * `FEEDBACK_MS`), not on `watchFeedback`: a merged run leaves the watch, and a `ticket:review` reviewer has no run at all. Each pull request the pool
 * remembers, and each the session lists, has its state read: a merged or closed one is retired (its workspaces, then its checkout, then what is
 * remembered of it), while an open one is left, and one whose state cannot be read is asked again next sweep.
 */
export async function releaseReviewers(ctx: PoolContext): Promise<void> {
  const { closing, codeHost, reviewer, reviewerRereviewed, reviewerStarted } = ctx;
  if (reviewer === undefined) return;
  for (const [key, ref] of [...closing]) {
    const answer = await reviewer.close(ref);
    if ("refusal" in answer) log(answer.refusal);
    if ("refusal" in answer || answer.state !== "busy") closing.delete(key);
  }
  // A pull request whose head carries an approval (A11-482) is retired too, so what is remembered of it goes when it merges.
  const pulls = new Set([...reviewerStarted, ...reviewerRereviewed, ...ctx.reviewerMemory.carried.keys()].map((key) => key.slice(0, key.lastIndexOf("@"))));
  for (const url of await reviewer.listedPulls()) pulls.add(url);
  for (const url of pulls) {
    const state = await codeHost.readPullState(url);
    if (state === null) {
      log(`${url}: its state could not be read, so its reviewer is kept; the next sweep asks again`);
      continue;
    }
    if (state === "OPEN") continue;
    const answer = await reviewer.retire(url);
    if ("refusal" in answer) {
      log(answer.refusal);
      continue;
    }
    if (answer.report !== null) log(answer.report);
    // Forgotten only now that its workspaces and its checkout are gone: until then the next sweep retries it.
    forgetPull(ctx, url);
  }
}

/**
 * Drops what the pool remembers of a pull request: its `url@head` keys (started, resumed, re-posts, re-reviewed, looks, carried approvals) and any verdict still awaiting its close.
 */
function forgetPull(ctx: PoolContext, url: string): void {
  const { closing, reviewerDropped, reviewerReposts, reviewerRereviewed, reviewerResumed, reviewerStarted } = ctx;
  const ofPull = (key: string) => key.startsWith(`${url}@`);
  for (const key of [...reviewerStarted, ...reviewerResumed, ...reviewerReposts.keys(), ...reviewerRereviewed]) {
    if (ofPull(key)) {
      if (reviewerStarted.has(key)) reviewerDropped.add(key);
      if (reviewerRereviewed.has(key)) reviewerDropped.add(rereviewKey(key));
      reviewerStarted.delete(key);
      ctx.reviewerMemory.unclaimed.delete(key);
      ctx.reviewerMemory.looks.delete(key);
      reviewerResumed.delete(key);
      reviewerReposts.delete(key);
      reviewerRereviewed.delete(key);
    }
  }
  for (const key of [...closing.keys()]) if (ofPull(key)) closing.delete(key);
  for (const key of [...ctx.reviewerMemory.carried.keys()]) if (ofPull(key)) ctx.reviewerMemory.carried.delete(key);
  rememberReviewers(ctx);
}
