// The feedback on one pull request that ticket mode's board answers on its own: the newest review, conversation comment and inline comment
// from anyone but the board's own account, and its failing checks. Read from the repository's snapshot (`pull-snapshot.ts`, A11-365), so this file asks GitHub for no pull request of its own; `readOwnLogin` is handed the plugin's `gh`. It moved here from
// `src/ticket-port/` with the rest of ticket mode's GitHub reads (A11-160). Which checks are red is core's to decide (`red-pr.ts`, #2956, which row mode shares), so this file
// asks the `policy` it is given, since a plugin imports core's types only (ADR 0001).
import type { FailingCheck, PullFeedback, PullQueue, QueueRemoval, ReviewDecision } from "../../src/plugins/contracts/code-host.ts";
import type { CommentReview, ReviewCommentMatcher } from "../../src/plugins/contracts/review-comments.ts";
import type { CodeHostPolicy } from "../../src/plugins/manifest.ts";
import type { AsyncGh } from "./gh.ts";
import { flowGateOf, MAX_FILE_PAGES, rollupOf, type PullSnapshots, type RepoFlow } from "./pull-snapshot.ts";

export type { FailingCheck, PullFeedback };

export { MAX_FILE_PAGES };

/** A review is feedback when it asks for something: an approval or a dismissed review is not. */
const FEEDBACK_REVIEWS: ReadonlySet<string> = new Set(["COMMENTED", "CHANGES_REQUESTED"]);
/** The reviews that take a side on a commit: the newest of them on the head commit says whether it is approved. */
const VERDICT_REVIEWS: ReadonlySet<string> = new Set(["APPROVED", "CHANGES_REQUESTED"]);
/** GitHub's review decisions, as the board words them. */
export const REVIEW_DECISIONS: Readonly<Record<string, ReviewDecision>> = { APPROVED: "approved", CHANGES_REQUESTED: "changes-requested", REVIEW_REQUIRED: "review-required" };
/** The conclusions of a check run that are neither a pass nor red (`red-pr.ts`'s `RED_CONCLUSIONS`): GitHub holds a merge on them, and the board does not read them as green. */
const NOT_PASSED_CONCLUSIONS: ReadonlySet<string> = new Set(["CANCELLED", "STALE"]);
/** The states of a commit status that have not concluded. */
const UNCONCLUDED_STATUSES: ReadonlySet<string> = new Set(["PENDING", "EXPECTED"]);
/** The states of a commit status that mean it failed, read as a check run's conclusion so `red-pr.ts` can decide on it. */
const FAILED_STATUSES: ReadonlySet<string> = new Set(["FAILURE", "ERROR"]);

type Login = { login?: string } | null;
export type Check = { __typename?: string; name?: string; context?: string; conclusion?: string | null; state?: string; startedAt?: string | null;
  completedAt?: string | null; createdAt?: string; detailsUrl?: string | null; isRequired?: boolean };

/** {@link readOwnLogin} without holding the process still (A11-356). */
export async function readOwnLoginAsync(run: AsyncGh): Promise<string | null> {
  try {
    const login = (await run(["api", "user", "--jq", ".login"])).trim();
    return login === "" ? null : login;
  } catch {
    return null;
  }
}

/** The login of the account `run` acts as, which is the board's workers' own, or null when it cannot be read. */
export function readOwnLogin(run: (args: string[]) => string): string | null {
  try {
    const login = run(["api", "user", "--jq", ".login"]).trim();
    return login === "" ? null : login;
  } catch {
    return null;
  }
}

const time = (value: string | null | undefined): number | null => {
  const at = Date.parse(value ?? "");
  return Number.isNaN(at) ? null : at;
};

const nameOf = (check: Check): string => (check.__typename === "StatusContext" ? check.context : check.name) ?? "";

/** Each context as a check run, which the red-check decider and the newest-run comparator read: a commit status is a run named for its context, failed by its state, completed when it was created. */
const asCheckRuns = (contexts: readonly Check[]): Check[] => contexts.map((check) => (check.__typename === "StatusContext"
  ? { name: check.context ?? "", conclusion: FAILED_STATUSES.has(check.state ?? "") ? "FAILURE" : check.state, state: check.state, completedAt: check.createdAt, isRequired: check.isRequired }
  : check));

/** The conclusions of a check run, and the states of a commit status, that are a pass: GitHub merges on them, and a skipped or neutral check does not hold a merge. */
const PASSED_CONCLUSIONS: ReadonlySet<string> = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

/**
 * The checks whose newest run is not red (`red`, as {@link failingChecks} reads the newest of each name), split into the ones that passed and the ones that have not (contract 1.15): `passing` is the newest run concluded
 * green, `pending` is a run with no conclusion yet, a cancelled or stale one, and a commit status that is pending or expected. A name is in one of `red`, `passing` and `pending`, never two. A commit status is read as a check run, as it is there.
 */
export function settledChecks(contexts: readonly Check[], policy: CodeHostPolicy, red: ReadonlySet<string>): { passing: string[]; pending: string[] } {
  const newest = new Map<string, Check>();
  for (const run of asCheckRuns(contexts)) {
    const seen = newest.get(run.name ?? "");
    if (seen === undefined || policy.isAtLeastAsNew(run, seen)) newest.set(run.name ?? "", run);
  }
  const passed = (run: Check): boolean => run.state !== undefined ? run.state === "SUCCESS" : PASSED_CONCLUSIONS.has(run.conclusion ?? "");
  const notRed = [...newest.values()].filter((run) => !red.has(run.name ?? ""));
  return { passing: notRed.filter(passed).map(({ name }) => name ?? ""), pending: notRed.filter((run) => !passed(run)).map(({ name }) => name ?? "") };
}

/**
 * THE FEEDBACK ON THE PULL REQUEST AT `url`, leaving out what `self` wrote and what `alsoIgnore` wrote, or null for "could not ask": an address that is not a GitHub pull
 * request, a repository `snapshots` cannot read, and an answer without the pull request. Null is never "no feedback". The pull request is the repository's snapshot's, shared with every other reader (A11-365).
 */
export async function readPullFeedback(url: string, self: string, snapshots: PullSnapshots, policy: CodeHostPolicy, alsoIgnore: readonly string[] = [], reviewComments: readonly ReviewCommentMatcher[] = []):
  Promise<PullFeedback | null> {
  const pull = pullOf(url);
  if (pull === null) return null;
  return feedbackOrNull(pull, snapshots, { self, policy, alsoIgnore, reviewComments });
}

/** What {@link readPullFeedback} is asked besides the pull request and its snapshots: the account to leave out, the accounts to ignore too, the policy and the review-comment matchers. */
type FeedbackAsk = { self: string; policy: CodeHostPolicy; alsoIgnore: readonly string[]; reviewComments: readonly ReviewCommentMatcher[] };

/** The feedback on `pull` from `snapshots` as `ask` says, or null when the read fails or the answer is of an unexpected shape. */
async function feedbackOrNull(pull: { owner: string; repo: string; number: number }, snapshots: PullSnapshots, ask: FeedbackAsk): Promise<PullFeedback | null> {
  try {
    return await feedbackFromSnapshot(pull, snapshots, ask);
  } catch {
    // An answer of an unexpected shape is no reading either.
    return null;
  }
}

/** The feedback on `pull` from `snapshots` as `ask` says, or null when the snapshot has no such pull request. THROWS for a read that fails or an answer of an unexpected shape. */
async function feedbackFromSnapshot(pull: { owner: string; repo: string; number: number }, snapshots: PullSnapshots, ask: FeedbackAsk): Promise<PullFeedback | null> {
  const repository = `${pull.owner}/${pull.repo}`;
  const read = await snapshots.pull(repository, pull.number);
  const pr = read?.node;
  if (read === null || pr === undefined || typeof pr.state !== "string") return null;
  const files = await changedFiles(pull, pr.files, snapshots);
  return { ...feedbackOf(pr, ask.self, ask.alsoIgnore, ask.policy, await flowRequiresOf(snapshots, repository, pr, read.flow)), ...commentReviewFeedback(pr, ask.reviewComments), files: files.paths, filesComplete: files.complete };
}

/** The owner, repository and number of a GitHub pull request's web address, or null for any other address. */
export function pullOf(url: string): { owner: string; repo: string; number: number } | null {
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)\/?$/.exec(url);
  return match === null ? null : { owner: match[1], repo: match[2], number: Number(match[3]) };
}

/**
 * The checks the repository's flow requires where GitHub names none: `gate` in a merge-bot repository (A11-341), the pull request that adds the bot included (A11-344), else none. A rollup of more than one page is not read in full, so `gate` could be on a page not read and
 * every check past it would stop counting: it is read as one without the flow, which counts the checks seen, as `reviews.ts` does. Where GitHub names a required check the flow is not asked at all: the required checks decide, and the head's file is not read.
 */
async function flowRequiresOf(snapshots: PullSnapshots, repository: string, pr: Record<string, any>, flow: RepoFlow): Promise<string[]> {
  const { checks, cut } = rollupOf(pr);
  return cut || checks.some((check: Check | null) => check?.isRequired === true) ? [] : await flowGateOf(snapshots, repository, pr, flow);
}

/** A page of changed files as GitHub gives it: its paths, and whether another page follows. Any other shape is not a page. */
type FilesPage = { nodes: { path: string }[]; pageInfo: { hasNextPage: boolean; endCursor?: unknown } };

const isFilesPage = (page: any): page is FilesPage =>
  page !== null && typeof page === "object" && Array.isArray(page.nodes) && page.nodes.every((file: any) => typeof file?.path === "string")
  && page.pageInfo !== null && typeof page.pageInfo === "object" && typeof page.pageInfo.hasNextPage === "boolean";

/**
 * Every file the pull request changes: the page the first read returned, then the pages after it, one read each, up to {@link MAX_FILE_PAGES}.
 * `complete` is true only when the last page read says no page follows. A page that is missing or of another shape, the first included, and pages
 * left past the cap, leave it false with the paths read so far: files not seen are unknown, never none. A page that cannot be read throws, so the
 * read is no reading at all. The pages after the first are read through the snapshots (`pull-snapshot.ts`).
 */
export async function changedFiles(pull: { owner: string; repo: string; number: number }, first: unknown, snapshots: PullSnapshots):
  Promise<{ paths: string[]; complete: boolean }> {
  const paths: string[] = [];
  let pages = 1;
  let step = readFilesPage(first, pages, paths);
  while (typeof step === "string") {
    pages += 1;
    step = readFilesPage(await morePageOf(snapshots, pull, step), pages, paths);
  }
  return step;
}

/** Adds the paths of `page`, the number `pages` of the pages read so far, to `paths`: the end cursor of the page after it when one is to be read, else what {@link changedFiles} answers. */
function readFilesPage(page: unknown, pages: number, paths: string[]): { paths: string[]; complete: boolean } | string {
  if (!isFilesPage(page)) return { paths, complete: false };
  paths.push(...page.nodes.map((file) => file.path));
  if (!page.pageInfo.hasNextPage) return { paths, complete: true };
  if (pages >= MAX_FILE_PAGES || typeof page.pageInfo.endCursor !== "string") return { paths, complete: false };
  return page.pageInfo.endCursor;
}

/** The page of the changed files of `pull` that follows `cursor`, read through `snapshots`. THROWS for an answer that is no object. */
async function morePageOf(snapshots: PullSnapshots, pull: { owner: string; repo: string; number: number }, cursor: string): Promise<unknown> {
  const page = await snapshots.moreFiles(`${pull.owner}/${pull.repo}`, pull.number, cursor);
  if (page === null || typeof page !== "object") throw new Error("a page of the changed files did not answer");
  return page;
}

type Review = { state: string; submittedAt?: string; author: Login; commit?: { oid?: string } | null };

/** Whether `review` takes a side on commit `head`, and an author `counts` for wrote it. A review on an earlier commit says nothing of this one. */
const rulesOn = (review: Review, head: string, counts: (author: Login) => boolean): boolean =>
  VERDICT_REVIEWS.has(review.state) && review.commit?.oid === head && counts(review.author);

/** The latest of some times, or null when none is known. */
const latestOf = (times: readonly (number | null)[]): number | null => {
  const known = times.filter((at): at is number => at !== null);
  return known.length === 0 ? null : Math.max(...known);
};

/** A bot's login as GraphQL gives it (`ci-bot`) and as REST and the web give it (`ci-bot[bot]`): one account either way. */
const accountOf = (login: string): string => login.replace(/\[bot\]$/, "");

/** A timeline item as the snapshot query asks for it: only a force-push carries the commit it left the branch at. */
type ForcePush = { __typename?: string; createdAt?: string; afterCommit?: { oid?: string } | null } | null;

type Comment = { createdAt?: string; lastEditedAt?: string | null; body?: string; url?: string; author: Login };

/**
 * The review comment at the head (contract 4.2): the newest conversation comment by an account a matcher names whose body, trimmed, starts with that matcher's text, posted or LAST EDITED after the head arrived. A CI review
 * often posts a placeholder and edits it in place when it finishes, so the later of the two times is the comment's. Left out when no matcher is given, or when the answer does not say when the head arrived; null when none is there.
 */
export function commentReviewFeedback(pr: Record<string, any>, matchers: readonly ReviewCommentMatcher[]): { commentReviewAtHead?: CommentReview | null } {
  const head = typeof pr.headRefOid === "string" ? pr.headRefOid : null;
  if (matchers.length === 0 || head === null) return {};
  const arrived = headArrivedAt(pr, head);
  if (arrived === null) return {};
  const reviews = (pr.comments?.nodes ?? []).flatMap((comment: Comment): CommentReview[] => {
    const review = reviewAfter(comment, arrived);
    return review !== null && isReviewComment(review.author, comment.body as string, matchers) ? [review] : [];
  });
  return { commentReviewAtHead: reviews.length === 0 ? null : reviews.reduce((newest: CommentReview, review: CommentReview) => (review.at > newest.at ? review : newest)) };
}

/** Whether a comment `login` wrote with the body `body` is one a matcher names: its author, a bot's `[bot]` ending aside, and the start of its body once trimmed. */
function isReviewComment(login: string, body: string, matchers: readonly ReviewCommentMatcher[]): boolean {
  const account = accountOf(login);
  const text = body.trim();
  return matchers.some(({ author, startsWith }) => account === accountOf(author) && text.startsWith(startsWith));
}

/**
 * When the head arrived on the branch, or null when the answer does not say (contract 4.2). GitHub's GraphQL gives no time for an ordinary push (`pushedDate` is deprecated and answers null), so this is the later of
 * the head commit's own time (`committedDate`), which no push can precede, and the time of a force-push that left the branch at the head, which is when a rebased or an older commit arrived. The commit is the last
 * of the commits connection, which can lag the branch for a few seconds after a push, so its time counts only when it is the head.
 */
export function headArrivedAt(pr: Record<string, any>, head: string): number | null {
  const commit = pr.commits?.nodes?.at(-1)?.commit;
  const committed = commit?.oid === head ? time(commit.committedDate) : null;
  const nodes: readonly ForcePush[] = Array.isArray(pr.timelineItems?.nodes) ? pr.timelineItems.nodes : [];
  const forcePushes = nodes.flatMap((node) => (node?.__typename === "HeadRefForcePushedEvent" && node.afterCommit?.oid === head ? [time(node.createdAt)] : []));
  return latestOf([committed, ...forcePushes]);
}

/** A conversation comment as a review, when it has an author and a body and was posted or last edited after `arrived`; null otherwise. PURE. */
function reviewAfter(comment: Comment, arrived: number): CommentReview | null {
  const login = comment.author?.login;
  const at = latestOf([time(comment.createdAt), time(comment.lastEditedAt)]);
  const readable = typeof login === "string" && typeof comment.body === "string";
  if (!readable || at === null || at <= arrived) return null;
  return { author: login, at, url: typeof comment.url === "string" ? comment.url : "" };
}

/** The queue's part of the feedback: left out when the host did not say. */
const queueFeedback = (pr: Record<string, any>): { queue?: PullQueue } => {
  const queue = queueOf(pr);
  return queue === undefined ? {} : { queue };
};

/**
 * What the merge queue did to the pull request, from the query's timeline (contract 1.21), or undefined when the answer carries none, which is "the host did not say" and never "no removals". The timeline holds only removals, commits and
 * force-pushes, oldest first, so the removals since the head last moved are the ones after the last node that is not a removal. A pull request in the queue now has a `mergeQueueEntry`.
 */
export function queueOf(pr: Record<string, any>): PullQueue | undefined {
  const nodes: unknown = pr.timelineItems?.nodes;
  if (!Array.isArray(nodes)) return undefined;
  const isRemoval = (node: any): boolean => node?.__typename === "RemovedFromMergeQueueEvent";
  const lastPush = nodes.findLastIndex((node) => !isRemoval(node));
  const removals = nodes.slice(lastPush + 1).map((node: any): QueueRemoval => ({
    at: time(node.createdAt) ?? 0, reason: typeof node.reason === "string" ? node.reason : "unknown", actor: typeof node.actor?.login === "string" ? node.actor.login : null,
    groupCommit: typeof node.beforeCommit?.oid === "string" ? node.beforeCommit.oid : null,
  }));
  return { queued: pr.mergeQueueEntry !== null && pr.mergeQueueEntry !== undefined, removals };
}

/** The feedback in one pull request as the query returns it, its files aside. Throws on an answer of another shape, which the caller reads as no reading. */
function feedbackOf(pr: Record<string, any>, self: string, alsoIgnore: readonly string[], policy: CodeHostPolicy, flowRequires: readonly string[]): Omit<PullFeedback, "files" | "filesComplete"> {
  const others = (author: Login) => author?.login !== undefined && author.login !== self && !alsoIgnore.includes(author.login);
  const items: { at: number | null; author: string }[] = [
    ...(pr.reviews?.nodes ?? []).filter((r: { state: string; author: Login }) => FEEDBACK_REVIEWS.has(r.state) && others(r.author))
      .map((r: { submittedAt: string; author: Login }) => ({ at: time(r.submittedAt), author: r.author?.login ?? "" })),
    ...[...(pr.comments?.nodes ?? []), ...(pr.reviewThreads?.nodes ?? []).flatMap((t: { comments?: { nodes?: unknown[] } }) => t.comments?.nodes ?? [])]
      .filter((c: { author: Login }) => others(c.author))
      .map((c: { createdAt: string; author: Login }) => ({ at: time(c.createdAt), author: c.author?.login ?? "" })),
  ];
  // The branch's own head, which a review's commit is compared with: the commits connection can lag the ref by a few seconds after a push.
  const head = typeof pr.headRefOid === "string" ? pr.headRefOid : null;
  const { checks: contexts, cut: rollupCut } = rollupOf(pr) as { checks: Check[]; cut: boolean };
  // A rollup cut at 100 may hide a red or running required run: nothing is said to be only cancelled then.
  const red = failingChecks(contexts, policy, flowRequires);
  const failing = red.filter(({ counted }) => counted);
  const newest = (times: (number | null)[]): number | null => times.reduce<number | null>((max, at) => (at !== null && (max === null || at > max) ? at : max), null);
  return {
    state: pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : "open",
    feedbackAt: newest(items.map(({ at }) => at)),
    authors: [...new Set(items.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map(({ author }) => author))],
    failing: failing.map(({ name }) => name),
    failures: red.map(({ name, detailsUrl }) => ({ name, detailsUrl })),
    failedAt: newest(failing.map(({ at }) => at)),
    conflicting: pr.mergeable === "CONFLICTING" || pr.mergeStateStatus === "DIRTY",
    behind: pr.mergeStateStatus === "BEHIND",
    blocked: pr.mergeStateStatus === "BLOCKED",
    cancelledRequired: rollupCut ? [] : cancelledRequired(contexts),
    // Absent when the answer carries no `autoMergeRequest` at all: that is "the host did not say", and a pull request with auto-merge off has the field as null.
    ...(pr.autoMergeRequest === undefined ? {} : { armed: pr.autoMergeRequest !== null }),
    mergeable: pr.mergeable === "MERGEABLE",
    head,
    approvedAtHead: head !== null && verdictAt(pr.reviews?.nodes ?? [], head, others) === "approved",
    base: typeof pr.baseRefName === "string" ? pr.baseRefName : null,
    // A decision GitHub does not give, or gives in words this does not know, is left out: absent is not the same as null, which is a branch that requires no review.
    ...(pr.reviewDecision === null || Object.hasOwn(REVIEW_DECISIONS, String(pr.reviewDecision)) ? { reviewDecision: pr.reviewDecision === null ? null : REVIEW_DECISIONS[String(pr.reviewDecision)] } : {}),
    // The reviewer's own verdict counts for readiness, which is why this leaves out the workers' account alone.
    verdictAtHead: head === null ? null : verdictAt(pr.reviews?.nodes ?? [], head, (author) => author?.login !== undefined && author.login !== self),
    pendingRequired: pendingRequired(contexts, policy, flowRequires),
    body: typeof pr.body === "string" ? pr.body : "",
    ...queueFeedback(pr),
  };
}

/** What the newest review that {@link rulesOn} commit `head` says, or null when none does. */
function verdictAt(reviews: readonly Review[], head: string, counts: (author: Login) => boolean): "approved" | "changes-requested" | null {
  const at = (review: Review): number => time(review.submittedAt) ?? 0;
  const newer = (latest: Review | null, review: Review): Review => (latest === null || at(review) >= at(latest) ? review : latest);
  const newest = reviews.filter((review) => rulesOn(review, head, counts)).reduce<Review | null>(newer, null);
  return newest === null ? null : newest.state === "APPROVED" ? "approved" : "changes-requested";
}

/**
 * The cancelled runs of the required checks on the head commit (contract 1.28), when EVERY run of a required check there that did not pass is a cancelled one; empty otherwise. A concurrency group that cancels one of two runs of a head leaves a green `gate` beside the cancelled
 * one, and GitHub keeps the pull request BLOCKED on the cancelled one: all the runs of a name are read, not the newest alone. A required run that failed, is still running or has no conclusion, and a required commit status that has not passed, mean the pull request waits on something else, and the answer is empty.
 */
export function cancelledRequired(contexts: readonly Check[]): { name: string; detailsUrl: string | null }[] {
  const unpassed = contexts.filter((check) => check.isRequired === true && !(check.__typename === "StatusContext" ? check.state === "SUCCESS" : PASSED_CONCLUSIONS.has(check.conclusion ?? "")));
  const onlyCancelled = unpassed.every((check) => check.__typename !== "StatusContext" && check.conclusion === "CANCELLED");
  return onlyCancelled ? unpassed.map((check) => ({ name: nameOf(check), detailsUrl: typeof check.detailsUrl === "string" ? check.detailsUrl : null })) : [];
}

/**
 * Each check on the head commit, newest per name, that failed, as `red-pr.ts` decides it. `counted` says whether the board answers it: a pull request with required checks counts only
 * those (in a merge-bot repository with none, `gate` alone, A11-341), and one with none counts every check, because then nothing tells a gate from the rest, and the worker is told to leave every check passing. A check that is not counted
 * is still listed, so a round can name the job behind a roll-up that failed. A commit status is read as a check run: its context is its name, its failure its conclusion, and
 * its time its completion.
 */
export function failingChecks(contexts: readonly Check[], policy: CodeHostPolicy, flowRequires: readonly string[] = []): { name: string; at: number | null; detailsUrl: string | null; counted: boolean }[] {
  const required = requiredNames(contexts, flowRequires);
  const asRuns = asCheckRuns(contexts);
  return policy.redChecksOf({ rollup: asRuns, labels: [] }).map(({ name, failedAt }) =>
    ({ name, at: Number.isNaN(failedAt) ? null : failedAt, detailsUrl: detailsUrlOf(asRuns, name, policy), counted: required === null || required.has(name) }));
}

/** The details address of the newest run of the check `name`, as the red-check decider reads the newest of each name, or null when it has none. */
function detailsUrlOf(runs: readonly Check[], name: string, policy: CodeHostPolicy): string | null {
  const newest = runs.filter((run) => run.name === name).reduce<Check | null>((latest, run) => (latest === null || policy.isAtLeastAsNew(run, latest) ? run : latest), null);
  return typeof newest?.detailsUrl === "string" ? newest.detailsUrl : null;
}

/**
 * The names of the checks the pull request waits on, or null when nothing tells a gate from the rest and every check counts. They are the checks GitHub says are required (`isRequired`, from the base branch's rulesets and
 * protection). Where it says none is, the checks the repository's flow requires (`flowRequires`: the merge bot's own condition, `gate`, for a merge-bot repository, A11-341) are the required ones: a private repository on GitHub Free has no ruleset to name it, and
 * a red check that is not the merge condition holds nothing. A required `gate` that has no run on the head yet is named here and not in the rollup, as a required check of a ruleset is.
 */
function requiredNames(contexts: readonly Check[], flowRequires: readonly string[]): ReadonlySet<string> | null {
  const required = new Set(contexts.filter((check) => check.isRequired === true).map(nameOf));
  if (required.size > 0) return required;
  return flowRequires.length > 0 ? new Set(flowRequires) : null;
}

/**
 * The names of the checks the pull request waits on that have not passed, newest per name: a check run with no conclusion yet or that was cancelled (a cancelled gate blocks the merge, and no newer run
 * replaced it) or went stale, and a commit status that is pending or expected. They are the required checks, or every check where none is required, as {@link requiredNames} says. A rerun that is
 * under way replaces the failure it re-runs. A required check that has no run on the head yet is not in the rollup and is not named.
 */
function pendingRequired(contexts: readonly Check[], policy: CodeHostPolicy, flowRequires: readonly string[]): string[] {
  const newest = new Map<string, Check>();
  for (const run of asCheckRuns(contexts)) {
    const seen = newest.get(run.name ?? "");
    if (seen === undefined || policy.isAtLeastAsNew(run, seen)) newest.set(run.name ?? "", run);
  }
  const required = requiredNames(contexts, flowRequires);
  const unpassed = (run: Check): boolean => (run.state !== undefined ? UNCONCLUDED_STATUSES.has(run.state) : run.conclusion === null || run.conclusion === undefined || NOT_PASSED_CONCLUSIONS.has(run.conclusion));
  return [...newest.values()].filter((run) => (required === null || required.has(run.name ?? "")) && unpassed(run)).map(({ name }) => name ?? "");
}
