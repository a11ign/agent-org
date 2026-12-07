// module: one pull request read in full (code host contract 4.4, A11-477; its labels since 4.6, A11-506) -- what `agent-org mcp`'s `pr` answers a person with
//
// FROM THE SNAPSHOT, LIKE EVERY OTHER READER (`pull-snapshot.ts`). An open pull request costs no call of its own: it is in its repository's open list, which already holds its body, reviews, inline comments, checks and merge state. A pull
// request that is not open costs the one read by number the snapshot already makes for it. Pages of changed files past the first are read as `readPullFeedback` reads them. The overlap with the other open pull requests comes from the
// same open list, comparing the first page of each one's files: no further call.
//
// Null is "could not ask": an address that is no pull request of GitHub, a repository that cannot be read and an answer of another shape are all null, never "it has none of these".
import type { OverlappingPull, PullMergeable, PullRecord, PullRecordCheck, PullRecordComment, PullRecordReview } from "../../src/plugins/contracts/code-host-pull-record.ts";
import type { CodeHostPolicy } from "../../src/plugins/manifest.ts";
import { changedFiles, pullOf, REVIEW_DECISIONS } from "./pull-feedback.ts";
import { type PullNode, type PullSnapshots, type RepoSnapshot, rollupOf } from "./pull-snapshot.ts";

/** The contract's cap on `overlapping` (`MAX_OVERLAPPING` in `code-host-pull-record.ts`), held here because a plugin imports core's types only. */
const MAX_OVERLAPPING = 10;

const MERGEABLE: Readonly<Record<string, PullMergeable>> = { MERGEABLE: "mergeable", CONFLICTING: "conflicting" };
const STATES: Readonly<Record<string, PullRecord["state"]>> = { OPEN: "open", MERGED: "merged", CLOSED: "closed" };
/** A commit status's states that have not concluded: the rest are its conclusion. */
const UNCONCLUDED_STATUSES: ReadonlySet<string> = new Set(["PENDING", "EXPECTED"]);

type Login = { login?: unknown } | null | undefined;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
const loginOf = (author: Login): string => text(author?.login);
const nodesOf = (connection: unknown): Record<string, any>[] => {
  const nodes = (connection as { nodes?: unknown } | null | undefined)?.nodes;
  return Array.isArray(nodes) ? nodes.filter((node): node is Record<string, any> => node !== null && typeof node === "object") : [];
};

/** The paths of the first page of files the node lists. PURE. */
const firstFilesOf = (node: PullNode): string[] => nodesOf(node.files).map((file) => text(file.path)).filter((path) => path !== "");

/** Whether the node names what a record cannot do without: its state, its branches and its head. PURE. */
const isWhole = (node: PullNode): boolean => STATES[text(node.state)] !== undefined && [node.baseRefName, node.headRefName, node.headRefOid].every((value) => typeof value === "string" && value !== "");

/**
 * THE PULL REQUEST AT `url` READ IN FULL (contract 4.4), or null for "could not ask". Its record is the snapshot's node mapped field by field, its files every page of them (up to the cap, `filesComplete` saying whether all), and its overlap
 * the repository's open list compared on files; a repository whose open list cannot be read gives no overlap and `overlapComplete: false`.
 */
export async function readPullRecord(url: string, snapshots: PullSnapshots, policy: CodeHostPolicy): Promise<PullRecord | null> {
  const pull = pullOf(url);
  if (pull === null) return null;
  return recordOrNull({ url, pull, snapshots, policy });
}

/** What one read of a pull request is given: its address, the parts of it, the snapshots to read it from and the policy that decides its checks. */
type PullRead = { url: string; pull: { owner: string; repo: string; number: number }; snapshots: PullSnapshots; policy: CodeHostPolicy };

/** The record of the pull request `read` names, or null when the read fails or the answer is of another shape. */
async function recordOrNull(read: PullRead): Promise<PullRecord | null> {
  try {
    return await recordFromSnapshot(read);
  } catch {
    // an answer of another shape, or a page of files that would not read, is no reading
    return null;
  }
}

/** The record of the pull request `read` names, or null when the snapshot has no whole node for it. THROWS for a read that fails or an answer of another shape. */
async function recordFromSnapshot(read: PullRead): Promise<PullRecord | null> {
  const { pull, snapshots } = read;
  const repository = `${pull.owner}/${pull.repo}`;
  const node = (await snapshots.pull(repository, pull.number))?.node;
  if (node === undefined || !isWhole(node)) return null;
  const files = await changedFiles(pull, node.files, snapshots);
  const open = await snapshots.snapshot(repository);
  return { ...fieldsOf(read, node), files: files.paths, filesComplete: files.complete,
    overlapping: open === null ? [] : overlappingOf(open, pull.number, files.paths), overlapComplete: open?.complete === true, ...labelsOf(node) };
}

/** The fields of the record of the pull request `read` names that `node` gives field by field: all but its files, its overlap and its labels. PURE apart from asking the policy. */
function fieldsOf(read: PullRead, node: PullNode): Omit<PullRecord, "files" | "filesComplete" | "overlapping" | "overlapComplete" | "labels"> {
  const { url, pull, policy } = read;
  return {
    url, repository: `${pull.owner}/${pull.repo}`, number: pull.number, title: text(node.title), body: text(node.body), author: loginOf(node.author),
    state: STATES[text(node.state)], draft: node.isDraft === true, base: node.baseRefName, branch: node.headRefName, head: node.headRefOid,
    merge: mergeOf(node), reviews: reviewsOf(node), inlineComments: inlineCommentsOf(node), checks: checksOf(node, policy),
  };
}

/** Where the node stands for a merge. PURE. */
function mergeOf(node: PullNode): PullRecord["merge"] {
  return {
    mergeable: MERGEABLE[text(node.mergeable)] ?? "unknown",
    mergeState: textOrNull(node.mergeStateStatus),
    reviewDecision: REVIEW_DECISIONS[text(node.reviewDecision)] ?? null,
    armed: node.autoMergeRequest !== null && node.autoMergeRequest !== undefined,
    queued: node.mergeQueueEntry !== null && node.mergeQueueEntry !== undefined,
  };
}

/**
 * The open pull requests of `snapshot` other than `number` that change at least one of `files`, newest first (highest number first), at most {@link MAX_OVERLAPPING}. Each is compared on the first page of its files, which is all the open
 * list holds: a pull request with more files than that may overlap on a file not read. PURE.
 */
export function overlappingOf(snapshot: RepoSnapshot, number: number, files: readonly string[]): OverlappingPull[] {
  const ours = new Set(files);
  return [...snapshot.pulls.values()]
    .filter((other) => other.number !== number && other.state === "OPEN")
    .map((other) => ({ url: text(other.url), number: other.number as number, title: text(other.title), branch: text(other.headRefName), sharedFiles: firstFilesOf(other).filter((path) => ours.has(path)) }))
    .filter(({ sharedFiles }) => sharedFiles.length > 0)
    .sort((a, b) => b.number - a.number)
    .slice(0, MAX_OVERLAPPING);
}

/** The checks on the node's head commit, newest per name as the board decides the newest run, in the rollup's order. PURE apart from asking `policy`. */
function checksOf(node: PullNode, policy: CodeHostPolicy): PullRecordCheck[] {
  const newest = new Map<string, ReturnType<typeof checkOf>>();
  for (const context of rollupOf(node).checks) keepNewest(newest, checkOf(context), policy);
  return [...newest.values()].map(({ name, status, conclusion, required, detailsUrl }) => ({ name, status, conclusion, required, detailsUrl }));
}

/** Puts `check` in `newest` unless `newest` holds a run of its name that `policy` says is at least as new. */
function keepNewest(newest: Map<string, ReturnType<typeof checkOf>>, check: ReturnType<typeof checkOf>, policy: CodeHostPolicy): void {
  const seen = newest.get(check.name);
  if (seen === undefined || policy.isAtLeastAsNew(check, seen)) newest.set(check.name, check);
}

/** One context of the rollup as a check: a commit status is named by its context, pending until it has a state that concludes, and concluded by that state. PURE. */
function checkOf(context: Record<string, any>): PullRecordCheck & { completedAt: string | null; startedAt: string | null } {
  if (context.__typename === "StatusContext") return statusCheckOf(context);
  const required = context.isRequired === true;
  return { name: text(context.name), status: text(context.status), conclusion: textOrNull(context.conclusion), required, detailsUrl: textOrNull(context.detailsUrl), completedAt: textOrNull(context.completedAt), startedAt: textOrNull(context.startedAt) };
}

/** A commit status `context` as a check: pending until it has a state that concludes, and concluded by that state. PURE. */
function statusCheckOf(context: Record<string, any>): ReturnType<typeof checkOf> {
  const required = context.isRequired === true;
  const state = text(context.state);
  const concluded = state !== "" && !UNCONCLUDED_STATUSES.has(state);
  return { name: text(context.context), status: concluded ? "COMPLETED" : "PENDING", conclusion: concluded ? state : null, required, detailsUrl: textOrNull(context.targetUrl), completedAt: textOrNull(context.createdAt), startedAt: null };
}

/** The inline comments of every review thread of the node, each with whether its thread is resolved, oldest first. PURE. */
function inlineCommentsOf(node: PullNode): PullRecordComment[] {
  return nodesOf(node.reviewThreads).flatMap((thread) => nodesOf(thread.comments).map((comment) => ({
    author: loginOf(comment.author), path: text(comment.path), line: Number.isInteger(comment.line) ? (comment.line as number) : null, at: text(comment.createdAt), body: text(comment.body), url: text(comment.url), resolved: thread.isResolved === true,
  }))).sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * The names of `node`'s labels (contract 4.6): none when it lists none, and no list at all when GitHub cut it short (more than the first page), since a `hold:` label past the page would read as no hold. PURE.
 */
function labelsOf(node: PullNode): Readonly<{ labels?: string[] }> {
  if ((node.labels as { pageInfo?: { hasNextPage?: unknown } } | null | undefined)?.pageInfo?.hasNextPage === true) return {};
  return { labels: nodesOf(node.labels).map((label) => text(label.name)).filter((name) => name !== "") };
}

/** The reviews of the node, oldest first. PURE. */
function reviewsOf(node: PullNode): PullRecordReview[] {
  return nodesOf(node.reviews).map((review) => ({ author: loginOf(review.author), state: text(review.state), at: text(review.submittedAt), commit: textOrNull(review.commit?.oid), body: text(review.body), url: text(review.url) }))
    .sort((a, b) => a.at.localeCompare(b.at));
}
