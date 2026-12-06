// @ts-check
/**
 * An open pull request no ticket holds that a review or a red check has blocked at its head (A11-542): whether it is listed, since when, and in what words. PURE.
 *
 * A scheduled `.acceptance/` sweep's pull request had no ticket. The board's reviewer requested changes on it, and nothing acted or reported: every route to a person (`needs-you`, `pull-red`, `not-merging`) starts
 * from a ticket's run. This reads what the reviewer's sweep already reads of such a pull request, and lists it once it has been blocked at an unchanged head for longer than `needs_attention`'s own limit,
 * {@link STUCK_MINUTES}. A push moves the head, so a review or a red check at an older commit no longer blocks it, and the item clears with no state kept.
 */
import type { PullFeedback, ReviewState } from "../../plugins/contracts/code-host.ts";
import { STUCK_MINUTES } from "../../mcp/needs-attention.ts";
import { pullLabel } from "../board-view/pull-label.ts";
import type { BoardSignal } from "../board-signals/store.ts";

const MINUTE_MS = 60_000;

/** How much of the head's commit a reason names. */
const SHORT_HEAD = 7;

/** What one pull request was read as: its address, its review state, and its feedback (null when it was not read). */
export type TicketlessPull = Readonly<{ url: string; state: ReviewState; feedback: PullFeedback | null }>;

/** One thing that blocks a pull request at its head: since when, and the words that say what it is. */
type Block = Readonly<{ since: number; words: string }>;

/** The review states that take a side on a head: the newest of them at the head is its verdict. */
const VERDICT_STATES: ReadonlySet<string> = new Set(["APPROVED", "CHANGES_REQUESTED"]);

/** One review as the host's view of the pull request (`ReviewState.view.reviews`) carries it, where its body is. */
type ViewReview = Readonly<{ body?: unknown; commit?: Readonly<{ oid?: unknown }> | null; submittedAt?: unknown }>;

/**
 * The `ticketless-pull` signal for `pull` (its `url`, its review `state` and its `feedback`) at `now`, or null when it is not blocked, or blocked for {@link STUCK_MINUTES} or less. Changes requested and red at the head
 * together are one signal, with both reasons and the earlier `since`. PURE.
 */
export function ticketlessSignal(pull: TicketlessPull, now: number): BoardSignal | null {
  const blocks = [changesRequested(pull.state), redAtHead(pull)].filter((block): block is Block => block !== null);
  if (blocks.length === 0) return null;
  const since = Math.min(...blocks.map((block) => block.since));
  if (now - since <= STUCK_MINUTES * MINUTE_MS) return null;
  return { kind: "ticketless-pull", key: null, reason: `${ticketlessLead(pull.url)}${blocks.map(({ words }) => words).join("; ")}`, since, act: ticketlessAct(pull.url), target: pull.url };
}

/** The changes requested by the newest review at `state`'s head that takes a side, or null when that review approves or there is none. PURE. */
function changesRequested(state: ReviewState): Block | null {
  const verdicts = state.reviews.filter((review) => review.commit === state.head && VERDICT_STATES.has(review.state));
  const newest = verdicts.reduce<(typeof verdicts)[number] | null>((last, review) => (last === null || review.at >= last.at ? review : last), null);
  if (newest?.state !== "CHANGES_REQUESTED") return null;
  const line = reviewLine(state, newest.commit, newest.at);
  const quote = line === null ? "" : `: "${line}"`;
  return { since: newest.at, words: `changes requested by ${newest.author} at ${state.head.slice(0, SHORT_HEAD)}${quote}` };
}

/** The first line of the body of the review in `state`'s view that was posted at `at` on `commit`, trimmed, or null when the view carries none. PURE. */
function reviewLine(state: ReviewState, commit: string, at: number): string | null {
  const reviews: unknown = state.view.reviews;
  if (!Array.isArray(reviews)) return null;
  const match = (reviews as readonly ViewReview[]).find((review) => review.commit?.oid === commit && Date.parse(String(review.submittedAt)) === at);
  if (typeof match?.body !== "string") return null;
  const line = match.body.trim().split("\n")[0]?.trim() ?? "";
  return line === "" ? null : line;
}

/** The red checks of the pull request's `feedback` at its `state`'s head, or null when none failed there or `feedback` was not read. PURE. */
function redAtHead({ state, feedback }: TicketlessPull): Block | null {
  if (!failedAt(feedback, state.head)) return null;
  return { since: feedback.failedAt, words: `is red at ${state.head.slice(0, SHORT_HEAD)}: ${feedback.failing.join(", ")}` };
}

/** Whether `feedback` was read at `head` and names a check that failed there, with when it did. PURE. */
const failedAt = (feedback: PullFeedback | null, head: string): feedback is PullFeedback & Readonly<{ failedAt: number }> =>
  feedback !== null && feedback.head === head && feedback.failing.length > 0 && feedback.failedAt !== null;

/** The words a signal about the pull request at `url` begins with, so the sweep can find the last one it wrote for it. PURE. */
export const ticketlessLead = (url: string): string => `${pullLabel(url)} (no ticket holds it): `;

/** The words every signal about a pull request of `repository` (`owner/name`) begins with, as {@link pullLabel} names it. PURE. */
export const repositoryLead = (repository: string): string => `${repository} #`;

/** What a person does with a blocked pull request at `url`: the board starts no round for it, since no ticket holds it. PURE. */
const ticketlessAct = (url: string): string =>
  `no board action: a person answers the review on ${url} (a wrong verdict: push or reply, and the reviewer looks again), or closes it if a scheduled workflow opens it again; or file a ticket for it so a run takes it`;
