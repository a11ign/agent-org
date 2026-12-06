import { test } from "node:test";
import assert from "node:assert/strict";
import type { PullFeedback, Review, ReviewState } from "../../plugins/contracts/code-host.ts";
import { ticketlessSignal } from "./detect.ts";

const MIN = 60_000;
const NOW = 1_764_950_000_000;
const URL = "https://github.com/a11ign/a11ign/pull/5755";
const HEAD = "abcdef1234567890";
const PUSHED = "0123456fedcba987";
const REVIEWER = "a11ign-reviewer[bot]";

/** A review by the reviewer in `state` at {@link HEAD}, posted `ago` ms before {@link NOW}; `by` names another `commit` or `author`. */
const review = (state: string, ago: number, by: Partial<Pick<Review, "commit" | "author">> = {}): Review => ({ author: REVIEWER, commit: HEAD, ...by, state, at: NOW - ago });

/** The pull request's state at `head` with `reviews`, its view carrying each review's body (`bodies`, in the order of `reviews`) as GitHub gives it. */
const stateOf = (reviews: readonly Review[], head = HEAD, bodies: readonly string[] = []): ReviewState => ({
  head, trust: "inside", reviews, settled: true,
  view: { reviews: reviews.map(({ commit, at }, index) => ({ body: bodies[index], commit: { oid: commit }, submittedAt: new Date(at).toISOString() })) },
});

/** Feedback at `head` with `failing` checks, the newest finished `ago` ms before {@link NOW}. */
const feedbackOf = (failing: readonly string[], ago: number, head = HEAD): PullFeedback =>
  ({ head, failing, failedAt: failing.length === 0 ? null : NOW - ago }) as unknown as PullFeedback;

const GREEN = feedbackOf([], 0);

test("A11-542: changes requested at the head for 21 minutes is listed, with the pull request, its author, the head and the review's first line", () => {
  const signal = ticketlessSignal({ url: URL, state: stateOf([review("CHANGES_REQUESTED", 21 * MIN)], HEAD, ["The sweep drops a file.\n\nMore detail."]), feedback: GREEN }, NOW);
  assert.deepEqual(signal, {
    kind: "ticketless-pull", key: null, since: NOW - 21 * MIN, target: URL,
    reason: `a11ign/a11ign #5755 (no ticket holds it): changes requested by ${REVIEWER} at abcdef1: "The sweep drops a file."`,
    act: `no board action: a person answers the review on ${URL} (a wrong verdict: push or reply, and the reviewer looks again), or closes it if a scheduled workflow opens it again; or file a ticket for it so a run takes it`,
  });
});

test("A11-542: a review whose body the view does not carry still names its author, with no quote", () => {
  const signal = ticketlessSignal({ url: URL, state: stateOf([review("CHANGES_REQUESTED", 21 * MIN)]), feedback: GREEN }, NOW);
  assert.equal(signal?.reason, `a11ign/a11ign #5755 (no ticket holds it): changes requested by ${REVIEWER} at abcdef1`);
});

test("A11-542: changes requested for 19 minutes is not listed yet", () => {
  assert.equal(ticketlessSignal({ url: URL, state: stateOf([review("CHANGES_REQUESTED", 19 * MIN)]), feedback: GREEN }, NOW), null);
});

test("A11-542: the same pull request after a new push is not listed: the review is at an older commit", () => {
  assert.equal(ticketlessSignal({ url: URL, state: stateOf([review("CHANGES_REQUESTED", 60 * MIN)], PUSHED), feedback: feedbackOf([], 0, PUSHED) }, NOW), null);
});

test("A11-542: approved at the head is not listed, and nor is a block an approval at the head came after", () => {
  assert.equal(ticketlessSignal({ url: URL, state: stateOf([review("APPROVED", 60 * MIN)]), feedback: GREEN }, NOW), null);
  const thenApproved = stateOf([review("CHANGES_REQUESTED", 60 * MIN), review("COMMENTED", 40 * MIN), review("APPROVED", 30 * MIN, { author: "a-person" })]);
  assert.equal(ticketlessSignal({ url: URL, state: thenApproved, feedback: GREEN }, NOW), null);
});

test("A11-542: red at the head for 21 minutes is listed, with the failing checks; red at an older head is not", () => {
  const signal = ticketlessSignal({ url: URL, state: stateOf([]), feedback: feedbackOf(["suite", "lint"], 21 * MIN) }, NOW);
  assert.equal(signal?.reason, "a11ign/a11ign #5755 (no ticket holds it): is red at abcdef1: suite, lint");
  assert.equal(signal?.since, NOW - 21 * MIN);
  assert.equal(ticketlessSignal({ url: URL, state: stateOf([], PUSHED), feedback: feedbackOf(["suite"], 21 * MIN) }, NOW), null);
  assert.equal(ticketlessSignal({ url: URL, state: stateOf([]), feedback: null }, NOW), null, "unread feedback says nothing is red");
});

test("A11-542: changes requested and red together are one signal, with both reasons and the earlier since", () => {
  const signal = ticketlessSignal({ url: URL, state: stateOf([review("CHANGES_REQUESTED", 25 * MIN)]), feedback: feedbackOf(["suite"], 5 * MIN) }, NOW);
  assert.equal(signal?.since, NOW - 25 * MIN);
  assert.equal(signal?.reason, `a11ign/a11ign #5755 (no ticket holds it): changes requested by ${REVIEWER} at abcdef1; is red at abcdef1: suite`);
});
