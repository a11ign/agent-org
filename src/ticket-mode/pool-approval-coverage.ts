// @ts-check
/**
 * A head whose only red is the refusal that its approval does not cover it (A11-549): the board starts the reviewer for it, reruns the refusal once the head is approved, and lists a stale approval no reviewer is working on.
 *
 * THE DEADLOCK (two pull requests of the org's main repository, A11-536 and A11-537, 2026-12-05/06, each stuck 10 hours or more). The reviewer approves head A, the worker pushes B, and `deliberateRefusals` (`merge-guard --ci-gate`,
 * `merge-guard/approval-head-rule.ts`) refuses B with `APPROVAL DOES NOT COVER THE HEAD`; `gate`, which needs it, goes red with it. The board starts a reviewer only on a head whose checks have settled green, and B can be green only
 * once a reviewer has approved it. Neither moved, and nothing listed the pull request.
 *
 * THE BOARD READS THE REFUSAL'S REASON, NEVER THE CHECK'S NAME. A red `deliberateRefusals` is also a hold, a head that is not the branch tip, a tests-first refusal. {@link onlyApprovalRed} reads the log of the job, takes the reasons of its
 * `REFUSING to auto-arm` block, and answers true only when every one of them is `APPROVAL_NOT_COVERING_HEAD` by `reasonKind`, the classification `merge-guard` already owns, and no other check of the head is red or running (a check the branch
 * does not require and that failed holds nothing, as it does for `settled`). A log that cannot be read, or has no such block, is not approval-only.
 *
 * ONCE THE HEAD IS APPROVED THE BOARD RERUNS THE REFUSAL ({@link rerunCoveredRefusal}), since `ci.yml` does not run on a review event ("`gate` does not rerun on a review event"), once per head and with at most {@link MAX_RERUN_REFUSALS}
 * refusals by the host.
 *
 * THE DETECTOR ({@link syncApprovalCoverage}) lists what this does not unstick, whatever the cause: a pull request whose newest approval by the reviewer is at an older commit than its head, with no review at the head and no reviewer started
 * for it, for more than `needs_attention`'s {@link STUCK_MINUTES}. The clock is read from GitHub, the head's first check run to start (CI starting on the head is the push), so a restart of the board neither loses nor restarts it.
 *
 * This module imports no module of the reviewer's gate (`reviewer-port.ts` loads those on demand): a board with no reviewer loads it all the same.
 */
import { ZERO_DATE, newestPerName, normaliseConclusion } from "../newest-check-run.ts";
import { withoutColour, LOG_TIMESTAMP } from "../ci-log-lines.ts";
import { HOLD_OWN_JOBS, brokenChecks } from "../red-pr.ts";
import { reasonKind } from "../merge-guard/reason-kind.ts";
import { STUCK_MINUTES } from "../mcp/needs-attention.ts";
import type { Review, ReviewState } from "../plugins/contracts/code-host.ts";
import { loadSignals, setSignals, type BoardSignal } from "./board-signals/store.ts";
import { pullLabel } from "./board-view/pull-label.ts";
import type { PoolContext } from "./pool-context.ts";
import { heldBy } from "./pool-standoff.ts";
import { log, messageOf } from "./pool-state.ts";
import { repositoryLead } from "./ticketless-pulls/detect.ts";
import { reviewedRepositories, type WatchedRepositories } from "./ticketless-pulls/sweep.ts";
import { REVIEWER_LOGIN, reviewPostedAt, reviewVerdict } from "./reviewer-port.ts";

/** The job that runs `merge-guard --ci-gate`, and so holds the refusal. */
const REFUSAL_JOB = "deliberateRefusals";

/** How many times the host may refuse the rerun of a head's refusal before the board stops asking, as `pool-cancelled-gate.ts` bounds its own. */
export const MAX_RERUN_REFUSALS = 3;

const MINUTE_MS = 60_000;

/** How much of a commit the board's words name. */
const SHORT_HEAD = 8;

/** The first line of the refusal block `merge-guard --ci-gate` prints: `REFUSING to auto-arm #<n>:`, one reason a line after it. */
const REFUSAL_HEADER = /^REFUSING to auto-arm #\S+:$/;

/** The conclusions of a check that holds nothing: it passed, or had nothing to say. Any other, and a check with none yet (still running), holds the head. */
const HOLDS_NOTHING: readonly string[] = ["success", "skipped", "neutral"];

/** How many checks one page of the host's rollup holds (`contexts(first: 100)`): a rollup this long may be cut, and what it does not show may be red or running. */
const ROLLUP_PAGE = 100;

/** How long a log that could not be read waits before it is read again: the early pass looks every minute, and a log GitHub refuses (expired, forbidden) would be asked for at every look. */
const UNREAD_ASK_AGAIN_MS = 5 * 60_000;

/** The reason kind `merge-guard`'s `reasonKind` gives a refusal for an approval that does not cover the head. */
const APPROVAL_KIND = "APPROVAL_NOT_COVERING_HEAD";

/** What the board asked of the host for one head: whether the rerun was taken, and how many times the host refused it. */
type Rerun = Readonly<{ taken: boolean; refused: number }>;

/** What the board remembers for the life of its process: which job logs it classified, and when a log last could not be read (by the job's address), and the reruns it made (by `url@head`). */
type Memory = Readonly<{ classified: Map<string, boolean>; unreadAt: Map<string, number>; reruns: Map<string, Rerun> }>;

/** The address of the failing `deliberateRefusals` job (null when the host names none), as {@link refusalCheckOf} found it. */
type RefusalCheck = Readonly<{ detailsUrl: string | null }>;

/** What one pull request came to: its signal (null when it is not stuck), or unknown when its state could not be read. */
type Reading = Readonly<{ signal: BoardSignal | null }> | "unknown";

/** One pull request the detector looks at: its address, its review state, whether a reviewer is started for its head, and the ticket whose run holds it (null when none does). */
type Looked = Readonly<{ url: string; state: ReviewState; started: boolean; key: string | null }>;

const memories = new WeakMap<PoolContext, Memory>();

/**
 * Once the reviewer's approval is posted at the head of `url` and the head is still red only for approval coverage, reruns the failed jobs of that run (`rerunFailedChecks`: `deliberateRefusals` and the `gate` that needs it), so the approval
 * turns the head green with no person acting (`ci.yml` does not run on a review event). `ctx` is the pool and `state` what it read of the pull request. Once per head: the next look finds the rerun running, or the head green. A refusal by the
 * host is logged with its reason and asked again at the next look, up to {@link MAX_RERUN_REFUSALS} times for a head; then the board says it stopped.
 */
export async function rerunCoveredRefusal(ctx: PoolContext, url: string, state: ReviewState): Promise<void> {
  if (reviewVerdict(state.reviews, state.head) !== "convinced") return;
  const tried = triesOf(ctx, `${url}@${state.head}`);
  if (tried.taken || tried.refused >= MAX_RERUN_REFUSALS) return;
  const detailsUrl = refusalCheckOf(state)?.detailsUrl;
  if (detailsUrl === null || detailsUrl === undefined || !(await onlyApprovalRed(ctx, state))) return;
  if ((await ctx.codeHost.readPullState(url)) !== "OPEN" || await headIsBusy(ctx, detailsUrl, state.head)) return;
  recordRerun(ctx, { url, head: state.head }, await rerunOf(ctx, detailsUrl));
}

/**
 * Whether the pool `ctx`'s code host says a run of the workflow `detailsUrl` belongs to has not completed at `head`, or could not say. A rerun joins the workflow's concurrency group and cancels a sibling run still running (as `pool-cancelled-gate.ts`
 * found), so the board reruns only on a quiet head and asks again at the next look. A host without `runsInProgress` is read as one that cannot tell, and quiet, as that module reads it.
 */
async function headIsBusy(ctx: PoolContext, detailsUrl: string, head: string): Promise<boolean> {
  try {
    const answer = await ctx.codeHost.runsInProgress?.([detailsUrl], head);
    return answer !== undefined && answer !== false;
  } catch {
    return true;
  }
}

/**
 * Whether the head of `state`, read by the pool `ctx`, is red ONLY because its approval does not cover it: nothing is pending, nothing but `deliberateRefusals` and its `gate` (and the checks that are not required) is red, and the log of the
 * failing `deliberateRefusals` job holds at least one reason and nothing but `APPROVAL_NOT_COVERING_HEAD` reasons (`reasonKind`). False for a hold, a head that is not the branch tip, a tests-first refusal, a reason `reasonKind` does not know, a
 * log that cannot be read and one with no refusal block. A log is read once per job: its answer is kept for the life of the process. A log that could not be read is not kept as an answer, and is asked for again after {@link UNREAD_ASK_AGAIN_MS}.
 */
export async function onlyApprovalRed(ctx: PoolContext, state: ReviewState): Promise<boolean> {
  if (state.settled) return false;
  const detailsUrl = refusalCheckOf(state)?.detailsUrl;
  if (detailsUrl === null || detailsUrl === undefined) return false;
  return memoryOf(ctx).classified.get(detailsUrl) ?? (await classify(ctx, detailsUrl));
}

/** Reads the log of the job at `detailsUrl` through the pool `ctx` and keeps whether it refuses for nothing but approval coverage; false when the log cannot be read, which is asked again only after {@link UNREAD_ASK_AGAIN_MS}. */
async function classify(ctx: PoolContext, detailsUrl: string): Promise<boolean> {
  if (ctx.now() - (memoryOf(ctx).unreadAt.get(detailsUrl) ?? -Infinity) < UNREAD_ASK_AGAIN_MS) return false;
  const text = await readLog(ctx, detailsUrl);
  return text === null ? noteUnread(ctx, detailsUrl) : keepAnswer(ctx, detailsUrl, refusalReasonsOf(text));
}

/** Notes in the pool `ctx` that the log at `detailsUrl` could not be read now, and answers false: it is not approval-only. */
function noteUnread(ctx: PoolContext, detailsUrl: string): false {
  memoryOf(ctx).unreadAt.set(detailsUrl, ctx.now());
  return false;
}

/** Keeps in the pool `ctx`, for the job at `detailsUrl`, whether its refusal's `reasons` are at least one and all for approval coverage, and answers it. */
function keepAnswer(ctx: PoolContext, detailsUrl: string, reasons: readonly string[]): boolean {
  const answer = reasons.length > 0 && reasons.every((reason) => reasonKind(reason) === APPROVAL_KIND);
  memoryOf(ctx).classified.set(detailsUrl, answer);
  return answer;
}

/** The log behind `detailsUrl` as the pool `ctx`'s code host reads it, or null when the host could not read it (said in the board's log when it threw). */
async function readLog(ctx: PoolContext, detailsUrl: string): Promise<string | null> {
  try {
    return await ctx.codeHost.readCheckLog(detailsUrl);
  } catch (err) {
    log(`the log of ${REFUSAL_JOB} on ${detailsUrl} could not be read: ${messageOf(err)}`);
    return null;
  }
}

/**
 * The failing `deliberateRefusals` check of `state`'s head when nothing else holds it, or null. It is red by the org's decider, and every other check has concluded and passed, bar the `gate` that aggregates it and the checks that are not required
 * (`state.unrequiredRed`, which hold nothing, A11-175). A rollup as long as one page of the host's may be cut, and holds the head too. A check still running, cancelled or errored holds the head: this is stricter than `settled`, which sets a cancelled duplicate of a passed run aside. It reads no log. PURE.
 */
export function refusalCheckOf(state: ReviewState): RefusalCheck | null {
  if (rollupOf(state).length >= ROLLUP_PAGE) return null;
  const rollup = newestPerName(rollupOf(state));
  const refusal = rollup.find((check) => nameOf(check) === REFUSAL_JOB);
  if (refusal === undefined || !isRed(refusal)) return null;
  const excused = [...HOLD_OWN_JOBS, ...(state.unrequiredRed ?? [])];
  if (rollup.some((check) => !excused.includes(nameOf(check)) && !HOLDS_NOTHING.includes(normaliseConclusion(check.conclusion) ?? ""))) return null;
  const { detailsUrl } = refusal as { detailsUrl?: unknown };
  return { detailsUrl: typeof detailsUrl === "string" ? detailsUrl : null };
}

/**
 * The reasons of the last `REFUSING to auto-arm` block of a `deliberateRefusals` job's `jobLog`, without the colour codes, the runner's timestamps or the `- ` that opens each; none when the log holds no such block. A reason runs over several lines,
 * and only its first starts with `- `, so a continuation line is never read as a reason. PURE.
 */
export function refusalReasonsOf(jobLog: string): string[] {
  const lines = withoutColour(jobLog).split("\n").map((line) => line.replace(LOG_TIMESTAMP, "").trim());
  const header = lines.map((line) => REFUSAL_HEADER.test(line)).lastIndexOf(true);
  return header === -1 ? [] : lines.slice(header + 1).filter((line) => line.startsWith("- ")).map((line) => line.slice(2));
}

/** Asks the pool `ctx`'s code host to rerun the failed jobs of the run `detailsUrl` names: why it refused, or null once they are rerun. A call that threw is a refusal. */
async function rerunOf(ctx: PoolContext, detailsUrl: string): Promise<string | null> {
  try {
    return await ctx.codeHost.rerunFailedChecks([detailsUrl]);
  } catch (err) {
    return messageOf(err);
  }
}

/** Keeps what the host answered (`refused`: why it refused, or null when it took the rerun) for `pull`'s head in the pool `ctx`'s memory, and says it in the board's log. */
function recordRerun(ctx: PoolContext, pull: Readonly<{ url: string; head: string }>, refused: string | null): void {
  const key = `${pull.url}@${pull.head}`;
  const tried = triesOf(ctx, key);
  const next = refused === null ? { ...tried, taken: true } : { ...tried, refused: tried.refused + 1 };
  memoryOf(ctx).reruns.set(key, next);
  log(`${pull.url}: ${rerunWords(pull.head, refused, next.refused)}`);
}

/** What the board says of a rerun of the refusal at `head`: taken when `refused` is null, else refused for that reason, the `refusals`-th time. PURE. */
function rerunWords(head: string, refused: string | null, refusals: number): string {
  const shown = head.slice(0, SHORT_HEAD);
  if (refused === null) return `the head ${shown} is approved, so ${REFUSAL_JOB} and the checks that need it were rerun`;
  const then = refusals >= MAX_RERUN_REFUSALS ? `the board stops asking for this head after ${MAX_RERUN_REFUSALS} refusals` : "asked again at the next look";
  return `the rerun of ${REFUSAL_JOB} at ${shown} was refused (${refused}); ${then}`;
}

/** What the pool `ctx`'s board asked of the host for the head under `key` (`url@head`): nothing yet when it asked none. */
function triesOf(ctx: PoolContext, key: string): Rerun {
  return memoryOf(ctx).reruns.get(key) ?? { taken: false, refused: 0 };
}

/** The memory of the pool `ctx`, made on first use: no field of the pool's context holds it, so the pool's shape is unchanged. */
function memoryOf(ctx: PoolContext): Memory {
  const kept = memories.get(ctx);
  if (kept !== undefined) return kept;
  const made = { classified: new Map<string, boolean>(), unreadAt: new Map<string, number>(), reruns: new Map<string, Rerun>() };
  memories.set(ctx, made);
  return made;
}

/** The words the board's log says when a reviewer starts for `head` of the pull request at `url` though it is red only for its approval. PURE. */
export function startedOnApprovalRedWords(url: string, head: string): string {
  return `${url}: the reviewer started for ${head.slice(0, SHORT_HEAD)}, whose only red is ${REFUSAL_JOB} refusing for approval coverage`;
}

/**
 * Writes the `approval-coverage` signals of the board `ctx`: each open pull request of the reviewer's repositories (`reviewedRepositories`, or `repositoriesOf` where a test names them) that {@link approvalCoverageSignal} lists. Only a board
 * with a reviewer reads them, as the reviewer's own sweep does. A pull request of an outside author and a draft are left out, as the ticketless sweep leaves them: they wait on their author. A READ THAT FAILED IS A STATED UNKNOWN, NOT A CLEAR:
 * a repository whose list, or a pull request whose state, could not be read keeps the signal the last sweep wrote for it.
 */
export async function syncApprovalCoverage(ctx: PoolContext, repositoriesOf: WatchedRepositories = reviewedRepositories): Promise<void> {
  const { stateDir } = ctx.settings;
  const last = loadSignals(stateDir).filter(({ kind }) => kind === "approval-not-covering-head");
  if (ctx.reviewer === undefined) {
    if (last.length > 0) setSignals(stateDir, "approval-coverage", []);
    return;
  }
  const signals: BoardSignal[] = [];
  for (const repository of await repositoriesOf(ctx)) signals.push(...(await repositorySignals(ctx, last, repository)));
  setSignals(stateDir, "approval-coverage", signals);
}

/** The signals of `repository`'s open pull requests on the board `ctx`; `last`, the ones the last sweep wrote, are kept for it when its list could not be read. */
async function repositorySignals(ctx: PoolContext, last: readonly BoardSignal[], repository: string): Promise<BoardSignal[]> {
  const urls = await ctx.codeHost.openPullUrlsOf(repository);
  if (urls === null) return last.filter(({ reason }) => reason.startsWith(repositoryLead(repository)));
  const signals: BoardSignal[] = [];
  for (const url of urls) signals.push(...signalOf(last, url, await readPull(ctx, url)));
  return signals;
}

/** The signal `reading` of the pull request at `url` comes to, as a list of one or none: the one in `last` for it when the reading is unknown. PURE. */
function signalOf(last: readonly BoardSignal[], url: string, reading: Reading): BoardSignal[] {
  const signal = reading === "unknown" ? last.find(({ reason }) => reason.startsWith(coverageLead(url))) : reading.signal;
  return signal === undefined || signal === null ? [] : [signal];
}

/** What the pull request at `url` comes to on the board `ctx`: unknown when its review state could not be read, no signal for an outside author's or a draft, else {@link approvalCoverageSignal}. */
async function readPull(ctx: PoolContext, url: string): Promise<Reading> {
  const state = await ctx.codeHost.readReviewState(url);
  if (state === null) return "unknown";
  if (state.trust !== "inside" || state.view.isDraft === true) return { signal: null };
  const key = `${url}@${state.head}`;
  const started = ctx.reviewerStarted.has(key) || ctx.reviewerMemory.carried.has(key);
  return { signal: approvalCoverageSignal({ url, state, started, key: heldBy(ctx, url)?.ticket.key ?? null }, ctx.now()) };
}

/**
 * The `approval-not-covering-head` signal for `pull` at `now`, or null: its newest approval by the reviewer is at another commit than its head, no review is posted at the head, no reviewer has started for it (`pull.started`), and that has stood
 * for more than {@link STUCK_MINUTES}, counted from the head's first check run to start. A head with no check run that has started says nothing yet: it was pushed this moment. PURE.
 */
export function approvalCoverageSignal(pull: Looked, now: number): BoardSignal | null {
  const { url, state } = pull;
  const approval = newestApproval(state.reviews);
  if (approval === null || isCovered(pull, approval)) return null;
  const since = firstCheckStart(state);
  if (since === null) return null;
  if (now - since <= STUCK_MINUTES * MINUTE_MS) return null;
  const reason = `${coverageLead(url)}${approval.commit.slice(0, SHORT_HEAD)}, its head is ${state.head.slice(0, SHORT_HEAD)}, and no reviewer has started for the head`;
  return { kind: "approval-not-covering-head", key: pull.key, since, reason, act: "no board action: a reviewer starts for a head whose checks are green or red only for approval coverage; if the head is red for another reason, fix that, and if it is not, approve the head and rerun its failed checks" };
}

/** Whether the head of `pull` needs no reviewer: `approval` covers it, a reviewer has started for it, or a review is posted at it. PURE. */
function isCovered(pull: Looked, approval: Review): boolean {
  return approval.commit === pull.state.head || pull.started || reviewPostedAt(pull.state.reviews, pull.state.head);
}

/** The newest approval the reviewer posted on any commit of `reviews`, or null when it posted none. PURE. */
function newestApproval(reviews: readonly Review[]): Review | null {
  const approvals = reviews.filter((review) => review.author === REVIEWER_LOGIN && review.state === "APPROVED");
  return approvals.reduce<Review | null>((newest, review) => (newest === null || review.at > newest.at ? review : newest), null);
}

/** When the earliest check run of `state`'s head started, in epoch milliseconds, or null when none says: CI starting on the head is the push. PURE. */
function firstCheckStart(state: ReviewState): number | null {
  const starts = rollupOf(state).map(startOf).filter(Number.isFinite);
  return starts.length === 0 ? null : Math.min(...starts);
}

/** When `check` started, in epoch milliseconds, or NaN when it says none (a run still queued reports the zero date). PURE. */
function startOf(check: any): number {
  return typeof check?.startedAt === "string" && check.startedAt !== ZERO_DATE ? Date.parse(check.startedAt) : Number.NaN;
}

/** The words every signal of this source about the pull request at `url` begins with, so the sweep can find the last one it wrote for it. PURE. */
function coverageLead(url: string): string {
  return `${pullLabel(url)} was approved at `;
}

/** The checks of the pull request in `state` as the host read it (`state.view.statusCheckRollup`), or none when it names none. PURE. */
function rollupOf(state: ReviewState): any[] {
  return Array.isArray(state.view.statusCheckRollup) ? state.view.statusCheckRollup : [];
}

/** The name `check` goes by in the rollup. PURE. */
function nameOf(check: any): string {
  return String(check?.name ?? "");
}

/** Whether `check` is red, as the org's one decider reads it (`red-pr.ts`), with no hold excusing any job. PURE. */
function isRed(check: any): boolean {
  return brokenChecks({ statusCheckRollup: [check] }, { holdStands: () => false }).length > 0;
}
