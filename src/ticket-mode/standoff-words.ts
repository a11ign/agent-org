// @ts-check
// module: the words of a stand-off (A11-290) -- the comment that records a refused re-review on its pull request, and the text of the round that settles it -- PURE
//
// THE COMMENT OPENS `rereview:` AND NEVER AS A VERDICT. The gate reads a comment as a verdict only when it opens `Review of` or `Re-read of` (`review-verdict.ts`, `CONVENTION_OPENER`), so this one is read as none, and it is posted by the board's
// own account, which is the account whose replies start a re-review: {@link isRereviewComment} is how a reply reader leaves it out.
import { pullLabel } from "./board-view/pull-label.ts";
import type { PlannerDecision, Standoff } from "./queue/standoff-types.ts";

/** How a comment that records a refused re-review starts. */
export const REREVIEW_OPENER = "rereview:";

/** Whether a reply is the board's own record of a refused re-review, which answers nothing and starts no re-review. */
export const isRereviewComment = (text: string): boolean => text.trimStart().toLowerCase().startsWith(REREVIEW_OPENER);

const quoted = (text: string): string => text.trim().split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");

/** The comment recorded on the pull request for a re-review the verdict door refused at `head`: the word first, then the re-reviewer's verdict and reasons as it wrote them. */
export function rereviewComment(head: string, verdict: "convinced" | "not-convinced", reasons: string): string {
  const word = verdict === "not-convinced" ? "still not convinced" : "convinced, but the verdict door refused it";
  return `${REREVIEW_OPENER} ${word} at \`${head.slice(0, 8)}\`\n\nThe re-review of this head ended, and the verdict door refused a second review at an equal patch, so the standing review stays as it is. `
    + `The re-reviewer's verdict and reasons, as it wrote them:\n\n${quoted(reasons)}`;
}

/** What the deciding agent's round is told: the account, and that the dispute is its to settle. */
export const standoffPlannerFeedback = (standoff: Standoff): string => (standoff.contested === true
  ? `${accountFor(standoff)}\n\nThe worker kept its code and answered the review: either it disputes a decision of the plan or the ticket, which you may change when a person did not make it, or it says the review is wrong. Check the facts yourself, then amend, uphold or override.`
  : standoff.decisions === null
  ? `${accountFor(standoff)}\n\nThe worker's reply disputes a decision of the plan or the ticket, which you may change when a person did not make it.`
  : `${accountFor(standoff)}\n\nThe ticket's Decisions bind the reviewer and the plan, and a person made them: you cannot change one. Decide whether the re-reviewer's reasons deny or contradict the changed Decision. If they do, uphold it and quote the Decision in your reason, so the worker answers the pull request with it.`);

/** The account of the stand-off `standoff`: for one the board opened for a stale block the worker answered with a reply and no push (A11-553) there is no re-review, so it is the block and the reply. */
function accountFor(standoff: Standoff): string {
  if (standoff.contested !== true) return accountOf(standoff);
  const { url, head, review, reply } = standoff;
  return [
    `The reviewer blocked ${url} at \`${head.slice(0, 8)}\`, the board asked the worker to answer the block, and the worker replied and pushed nothing: the head has not changed.`,
    review === null ? "The review it answered: read it on the pull request." : `The review it answered:\n\n${quoted(review)}`,
    reply === null ? "The worker's reply: none was read; read the conversation on the pull request." : `The worker's reply:\n\n${quoted(reply)}`,
  ].join("\n\n");
}

/** The text a stand-off's round carries in common: the review the worker answered, what it replied, and the re-review that stayed not convinced. */
function accountOf({ url, head, review, reply, reasons, decisions }: Standoff): string {
  return [
    `The reviewer re-reviewed ${url} at \`${head.slice(0, 8)}\` after the worker answered its block with no commit, and is still not convinced. The head has not changed, so the verdict door did not post a second review: it recorded the result.`,
    review === null ? "The review it answered: read it on the pull request." : `The review it answered:\n\n${quoted(review)}`,
    reply === null ? "The worker's reply: none was read; read the conversation on the pull request." : `The worker's reply:\n\n${quoted(reply)}`,
    `The re-review, as the re-reviewer wrote it:\n\n${quoted(reasons)}`,
    ...(decisions === null ? [] : [`The ticket's Decisions changed before this re-review, which had them in its prompt, and it still stayed not convinced. The changed Decision, as the ticket words it:\n\n${quoted(decisions)}`]),
  ].join("\n\n");
}

/** What the deciding agent's `decided` decision is told to the worker as: the words after "it". */
const decidedWords = (decided: PlannerDecision): string => (decided.decision === "upheld" ? "upheld the decision and the review's reasons" : decided.decision === "amended" ? "amended the decision" : "overrode the review's block");

/** What the worker's round is told: the account, what the deciding agent decided when it did, and what it must do. */
export function standoffWorkerFeedback(standoff: Standoff): string {
  const planner = standoff.planner === undefined ? ""
    : `\n\nThe deciding agent decided this stand-off: it ${decidedWords(standoff.planner)}. Its reason:\n\n${quoted(standoff.planner.reason)}`;
  return `${accountFor(standoff)}${planner}\n\nYou must meet the ${standoff.contested === true ? "review's" : "re-reviewer's"} reasons: change the code, or the measurement or the evidence they name, so that this head changes. A second reply with no change at this head is refused by the Stop hook `
    + "unless you stop with a `needs-human` outcome that names an item of the escalation list.";
}

/** The longest the reason of a decision the board writes into the ticket is, in characters. */
const DECISION_REASON_CHARS = 1500;

/** What each decision did, in the words the ticket's Decision gives after "the deciding agent". */
const DONE_BY: Readonly<Record<PlannerDecision["decision"], string>> = {
  amended: "amended the plan's disputed decision; the reviewer re-reviews bound by the amended plan",
  upheld: "upheld the disputed decision and the review's reasons; the worker answers the review",
  overridden: "overrode the review's block as a reviewer defect; the reviewer re-reviews bound by this Decision",
};

/** Whether the Decisions line `text` is the deciding agent's decision to uphold, or its heading (A11-553): it asks nothing new of the reviewer, whose block stands and which the worker answers, so no re-review is summoned by it. PURE. */
export const asksNothingOfReviewer = (text: string): boolean => text.includes(`the deciding agent ${DONE_BY.upheld}`) || /^#{1,6}\s+Decisions \(the deciding agent, [^)]*\)\s*$/.test(text.trim());

/** The `reason` as the ticket keeps it: trimmed, and cut at {@link DECISION_REASON_CHARS} characters. */
const keptReason = (reason: string): string => (reason.trim().length > DECISION_REASON_CHARS ? `${reason.trim().slice(0, DECISION_REASON_CHARS - 1).trimEnd()}…` : reason.trim());

/**
 * The Decision the board writes into the ticket's Decisions for the stand-off `standoff` the deciding agent settled with `decided` (A11-553): the pull request and its head, what was decided, and the agent's reason, which holds the evidence it checked. The heading it stands under
 * is `the deciding agent`, so a reader sees who decided. PURE.
 */
export function standoffDecisionText(standoff: Pick<Standoff, "url" | "head">, decided: PlannerDecision): string {
  const { url, head } = standoff;
  return `For ${pullLabel(url)} at \`${head.slice(0, 8)}\` (${url}), the deciding agent ${DONE_BY[decided.decision]}. Reason and evidence: ${keptReason(decided.reason)}`;
}
