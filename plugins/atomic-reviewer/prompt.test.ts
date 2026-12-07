// no-token: none -- pure text
import { test } from "node:test";
import assert from "node:assert/strict";
import { CI_COST_RULE } from "./ci-rule.ts";
import { closedWorkWords, closingWords, DECISION_RULE, decisionWords, EQUAL_PATCH_RULE, IMPOSSIBLE_BEFORE_MERGE_RULE, NO_SECTION_LINE, NO_TICKET_LINE, PLAN_DECISION_RULE, planDecisionWords, POST_MERGE_RULE, RATCHET_RULE, rereviewWords, REVIEW_DIFF_LIST_LIMIT, reviewDiffRule, reviewDiffWords, reviewWords, UNSUPPORTED_RULE, unrequiredRedWords } from "./prompt.ts";

const GATE = "Ready (not a draft) #7 at `h1` has settled green checks and no verdict at that head. Review it per .agent-org/roles/reviewer.md and post the verdict as it says.";
const DONE_WHEN = "## Done-when\n\n### Before merge\n\n- a test\n\n### After merge (who runs it)\n\n- the chairman, after 0.9.0";

test("A11-156: a first review and a reprompt are sent the gate's prompt, then the ticket's Done-when, then the post-merge rule", () => {
  const words = reviewWords(GATE, { doneWhen: DONE_WHEN });
  assert.ok(words.startsWith(GATE), "the gate's own prompt, unchanged");
  assert.ok(words.indexOf(DONE_WHEN) > GATE.length && words.indexOf(POST_MERGE_RULE) > words.indexOf(DONE_WHEN), "then the Done-when, then the rule");
  assert.ok(words.endsWith(POST_MERGE_RULE));
  assert.match(POST_MERGE_RULE, /"After merge" part is not a merge condition/);
  assert.match(POST_MERGE_RULE, /names how that line will be run and by whom/);
});

/** A11-266's Done-when as it was: a Before-merge line that only a published release can meet. */
const RELEASE_ONLY = "## Done-when\n\n### Before merge\n\n- The tests pass.\n- A real macOS `agent-org update` installing the UI build is quoted.";

test("A11-275: a first review, a reprompt and a re-review of a Done-when whose Before-merge line needs a release carry the rule beside it: treat it as After merge, say so, and do not block", () => {
  const first = reviewWords(GATE, { doneWhen: RELEASE_ONLY });
  const again = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "https://github.com/o/r/pull/7", roleFile: ".agent-org/roles/reviewer.md", replies: [{ author: "w", url: "https://github.com/o/r/pull/7#c1", text: "It needs a release." }], doneWhen: RELEASE_ONLY });
  for (const words of [first, again, reviewWords(GATE, undefined)]) {
    assert.ok(words.includes(IMPOSSIBLE_BEFORE_MERGE_RULE), "every prompt carries the rule, with a Done-when or without");
    assert.ok(words.indexOf(IMPOSSIBLE_BEFORE_MERGE_RULE) < words.indexOf(POST_MERGE_RULE), "just before the post-merge rule");
  }
  for (const words of [first, again]) assert.ok(words.indexOf(RELEASE_ONLY) < words.indexOf(IMPOSSIBLE_BEFORE_MERGE_RULE), "after the Done-when it applies to");
  const says = [
    /"Before merge" part that no branch can meet before merge, because it needs a published release, a person's own machine, or something else the worker cannot reach, is treated as an After-merge line/,
    /Say so in your review: name the line, say why it cannot be met before merge/,
    /Do not block the pull request on it\./,
    /how that line will be run after merge and by whom\. A pull request that says neither has a defect/,
  ];
  for (const words of says) assert.match(IMPOSSIBLE_BEFORE_MERGE_RULE, words);
});

test("A11-156: with no Done-when to give, or no brief at all, the prompt says the pull request is the only copy of the contract, and still carries the rule", () => {
  for (const brief of [{ doneWhen: null }, undefined]) {
    const words = reviewWords(GATE, brief);
    assert.ok(words.includes(NO_TICKET_LINE) && words.endsWith(POST_MERGE_RULE));
  }
  assert.match(NO_TICKET_LINE, /only copy of the contract/);
});

test("A11-156: a re-review prompt says what it is, lists each reply with its author and address, quotes the Done-when, states the rule, and tells how the verdict posts, in that order", () => {
  const words = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "https://github.com/o/r/pull/7", roleFile: ".agent-org/roles/reviewer.md",
    replies: [{ author: "worker-bot", url: "https://github.com/o/r/pull/7#c1", text: "Not a defect.\nSecond line." }, { author: "DanBeckDev", url: "https://github.com/o/r/pull/7#c2", text: "Agreed." }], doneWhen: DONE_WHEN });
  const order = ["re-review of #7", "`a1b2c3d4`", "no new commit", "- worker-bot (https://github.com/o/r/pull/7#c1):\n  Not a defect.\n  Second line.", "- DanBeckDev (https://github.com/o/r/pull/7#c2):", DONE_WHEN, POST_MERGE_RULE,
    "Review it per .agent-org/roles/reviewer.md", "Corrects review: Review of #7 at `a1b2c3d4`", "refused by the door at this patch (exit 3)"].map((part) => words.indexOf(part));
  assert.ok(order.every((at) => at >= 0), `every part is there: ${order}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "and in the order the plan gives");
  assert.ok(!words.includes("has settled green checks and no verdict at that head"), "the gate's first-review sentence is not true of a re-review, and is not sent");
});

test("A11-235: a body-only re-review says the description changed, lists its removed and added lines, tells the reviewer to review the whole diff, and lists no replies", () => {
  const words = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "https://github.com/o/r/pull/7", roleFile: ".agent-org/roles/reviewer.md", replies: [], doneWhen: DONE_WHEN,
    body: [{ kind: "removed", text: "none" }, { kind: "added", text: "Outside-Region: src/a.ts — the reason" }] });
  const order = ["re-review of #7", "no new commit", "the pull request's description has been edited", "Review the whole diff again, not only the answer", "- none\n+ Outside-Region: src/a.ts — the reason", DONE_WHEN, POST_MERGE_RULE, "Corrects review: Review of #7 at `a1b2c3d4`"].map((part) => words.indexOf(part));
  assert.ok(order.every((at) => at >= 0), `every part is there: ${order}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "in that order");
  assert.ok(!words.includes("a reply has been posted") && !words.includes("The replies posted since that review"), "no reply is claimed");
});

test("A11-235: a re-review for a description edit and a reply says both and lists the lines before the replies; a reply alone still says only the reply", () => {
  const replies = [{ author: "worker-bot", url: "https://github.com/o/r/pull/7#c1", text: "Done: the reason is stated." }];
  const both = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "u", roleFile: "r.md", replies, doneWhen: null, body: [{ kind: "added", text: "Outside-Region: src/a.ts — the reason" }] });
  assert.ok(both.includes("the pull request's description has been edited and a reply has been posted to it"));
  assert.ok(both.indexOf("+ Outside-Region: src/a.ts") < both.indexOf("- worker-bot (https://github.com/o/r/pull/7#c1):"), "the description's lines come first");
  const reply = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "u", roleFile: "r.md", replies, doneWhen: null });
  assert.ok(reply.includes("a reply has been posted to it") && !reply.includes("description"), "a reply alone does not mention the description");
  assert.ok(reply.includes("Review the whole diff again, not only the answer"), "and still reviews the whole diff");
});

test("A11-235: a long run of changed lines is cut with the length said, as a long reply is", () => {
  const words = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "u", roleFile: "r.md", replies: [], doneWhen: null, body: [{ kind: "added", text: "y".repeat(5000) }] });
  assert.match(words, /\[cut: \d+ more characters on the pull request\]/);
  assert.ok(!words.includes("y".repeat(4001)));
});

test("A11-156: the line the approval is told to carry is the one the verdict door's names_review looks for: the commit in backticks, after the opener", () => {
  const words = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "u", roleFile: "r.md", replies: [{ author: "w", url: "u", text: "t" }], doneWhen: null });
  assert.ok(words.includes("Corrects review: Review of #7 at `a1b2c3d4`"));
  assert.ok(words.includes("Review of #7 at `a1b2c3d4"), "the door's own grep: Review of #<n> at, a backtick, then the first eight characters");
});

test("A11-156: a re-review without a ticket says so, and a long reply is cut with the length said", () => {
  const words = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "https://github.com/o/r/pull/7", roleFile: "r.md", replies: [{ author: "worker-bot", url: "u", text: "x".repeat(5000) }], doneWhen: null });
  assert.ok(words.includes(NO_TICKET_LINE));
  assert.match(words, /\[cut: 1000 more characters on the pull request\]/);
  assert.ok(!words.includes("x".repeat(4001)), "no more than the limit is quoted");
});

// A11-175: the checks left red because they are not required are named, and a pull request that finishes one step of a plan is reviewed against that step.
const SECTION = "### Step 3 of 9: Reviews, checks and the verdict door\n\nMove the reviewer's GitHub calls into `plugins/github`.\n\n- `agent-org:plugins/github/reviews.ts`";

test("A11-175: the prompt names the unrequired red checks and says they did not hold the review, in a first review, a reprompt and a re-review", () => {
  const first = reviewWords(GATE, { doneWhen: DONE_WHEN }, ["checks (cross-repo)", "lint"]);
  const naming = unrequiredRedWords(["checks (cross-repo)", "lint"]);
  assert.match(naming, /`checks \(cross-repo\)`, `lint`/);
  assert.match(naming, /not required, so they did not hold this review/);
  assert.match(naming, /A failure this diff caused is still a defect to name/);
  assert.ok(first.indexOf(naming) > GATE.length && first.indexOf(naming) < first.indexOf(DONE_WHEN), "after the gate's words and before the contract");
  const again = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "u", roleFile: "r.md", replies: [{ author: "w", url: "u", text: "t" }], doneWhen: DONE_WHEN, unrequiredRed: ["checks (cross-repo)"] });
  assert.ok(again.includes(unrequiredRedWords(["checks (cross-repo)"])), "a re-review names them too");
  for (const none of [undefined, []]) {
    assert.equal(unrequiredRedWords(none), "", "nothing red and not required: nothing is said");
    assert.equal(reviewWords(GATE, { doneWhen: DONE_WHEN }, none), reviewWords(GATE, { doneWhen: DONE_WHEN }), "and the prompt is the one it always was");
  }
});

test("A11-175: a step brief quotes the section, states the ratchets' direction and heads the Done-when 'for the last step (step 9 of 9)'", () => {
  const words = reviewWords(GATE, { doneWhen: DONE_WHEN, step: { step: 3, of: 9, section: SECTION } });
  const order = ["This pull request is step 3 of 9 of its ticket's plan", `The plan's section for step 3:\n\n${SECTION}`, RATCHET_RULE,
    `The ticket's Done-when, for the last step (step 9 of 9), as the ticket states it:\n\n${DONE_WHEN}`, "Do not block this step on a whole-ticket line that only the last step can meet, unless this step makes that line harder to meet", POST_MERGE_RULE].map((part) => words.indexOf(part));
  assert.ok(order.every((at) => at > GATE.length), `every part is there, after the gate's words: ${order}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "in the order: the step, its section, the ratchets, the last step's Done-when, then the post-merge rule");
  assert.ok(!words.includes("The ticket's Done-when, as the ticket states it"), "the whole-ticket heading is not used for a step");
  assert.match(RATCHET_RULE, /a baseline or allow-list it changes only shrinks, a rule or check it changes only tightens, and a change the other way is a defect/);
});

test("A11-175: a step brief with no section says so, and the reviewer goes by the body's Partial: line; a re-review carries the step too", () => {
  const words = reviewWords(GATE, { doneWhen: DONE_WHEN, step: { step: 3, of: 9, section: null } });
  assert.ok(words.includes(NO_SECTION_LINE) && !words.includes("The plan's section for step 3"));
  assert.match(NO_SECTION_LINE, /go by the `Partial:` line of the pull request body/);
  const noTicket = reviewWords(GATE, { doneWhen: null, step: { step: 3, of: 9, section: SECTION } });
  assert.ok(noTicket.includes(SECTION) && noTicket.includes(NO_TICKET_LINE) && !noTicket.includes("for the last step"), "with no Done-when there is none to head");
  const again = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "u", roleFile: "r.md", replies: [{ author: "w", url: "u", text: "t" }], doneWhen: DONE_WHEN, step: { step: 3, of: 9, section: SECTION } });
  assert.ok(again.indexOf("step 3 of 9") < again.indexOf("for the last step (step 9 of 9)") && again.indexOf("for the last step") < again.indexOf(POST_MERGE_RULE));
  const long = reviewWords(GATE, { doneWhen: null, step: { step: 3, of: 9, section: "y".repeat(9000) } });
  assert.match(long, /\[cut: 1000 more characters on the pull request\]/);
});

test("A11-175: with no step in the brief the prompt is the one it was: the whole ticket's Done-when under its own heading", () => {
  const words = reviewWords(GATE, { doneWhen: DONE_WHEN });
  assert.equal(words, `${GATE}\n\nThe ticket's Done-when, as the ticket states it:\n\n${DONE_WHEN}\n\n${CI_COST_RULE}\n\n${EQUAL_PATCH_RULE}\n\n${IMPOSSIBLE_BEFORE_MERGE_RULE}\n\n${POST_MERGE_RULE}`);
});

// A11-213: an explicit decision in the ticket overrides a general direction the reviewer holds, and the reviewer is told so wherever it reads the ticket.
const DECISION = "This step widens the policy's permissions by the chairman's decision on 2026-10-24.";
const STEP = { step: 4, of: 8, section: SECTION };
const REPLY = [{ author: "worker-bot", url: "https://github.com/o/r/pull/7#c1", text: "The ticket settles this." }];

test("A11-213: a ticket decision and a contrary general rule: the prompt quotes the decision, says it overrides the ratchets' direction, and says to quote it and not request changes", () => {
  const words = reviewWords(GATE, { doneWhen: DONE_WHEN, decisions: DECISION, step: STEP });
  assert.ok(words.includes(`The ticket's explicit decisions, as the ticket states them:\n\n${DECISION}`), "the decision, as the ticket words it");
  assert.ok(words.includes(DECISION_RULE), "and the rule that it comes first");
  assert.match(DECISION_RULE, /explicit decision in the ticket \(a line marked as the chairman's decision, or a `## Decisions` or `## Behaviour` section\) overrides a general direction/);
  assert.match(DECISION_RULE, /your role file, the gate's rules or the ratchets' direction/);
  assert.match(DECISION_RULE, /say so in your review, quote the decision, and do not request changes for it/);
  assert.match(DECISION_RULE, /beyond what the decision allows is still a defect/);
  assert.match(RATCHET_RULE, /a change the other way is a defect, unless the ticket's explicit decision says otherwise\.$/, "and the ratchet rule itself yields to it");
  const order = [GATE, "The ticket's explicit decisions", DECISION, DECISION_RULE, "This pull request is step 4 of 8", RATCHET_RULE, "for the last step", POST_MERGE_RULE].map((part) => words.indexOf(part));
  assert.ok(order.every((at) => at >= 0), `every part is there: ${order}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "the decisions come after the gate's words and before the step and the Done-when");
});

test("A11-213: the decision and its rule are in a re-review too, so the reply to a block that held a rule against the decision can be corrected", () => {
  const again = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "https://github.com/o/r/pull/7", roleFile: "r.md", replies: REPLY, doneWhen: DONE_WHEN, decisions: DECISION, step: STEP });
  const order = ["re-review of #7", "The ticket settles this.", DECISION, DECISION_RULE, "step 4 of 8", POST_MERGE_RULE, "Corrects review: Review of #7 at `a1b2c3d4`"].map((part) => again.indexOf(part));
  assert.ok(order.every((at) => at >= 0), `every part is there: ${order}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "after the replies, before the post-merge rule and the verdict instructions");
});

test("A11-213: a ticket with no decision gets the prompt it always got, and a long decision is cut with the length said", () => {
  assert.equal(decisionWords(undefined), "");
  assert.equal(reviewWords(GATE, { doneWhen: DONE_WHEN }), `${GATE}\n\nThe ticket's Done-when, as the ticket states it:\n\n${DONE_WHEN}\n\n${CI_COST_RULE}\n\n${EQUAL_PATCH_RULE}\n\n${IMPOSSIBLE_BEFORE_MERGE_RULE}\n\n${POST_MERGE_RULE}`, "a brief with no decisions reads as one from before them");
  assert.ok(!reviewWords(GATE, { doneWhen: DONE_WHEN }).includes(DECISION_RULE), "and there is no rule about a decision that is not there");
  assert.match(decisionWords("z".repeat(9000)), /\[cut: 1000 more characters on the pull request\]/);
});

const REREVIEW = { number: 7, head: "a1b2c3d4e5f6", pr: "https://github.com/o/r/pull/7", roleFile: ".agent-org/roles/reviewer.md", doneWhen: DONE_WHEN };
const DECIDED = "## Decisions (the chairman, 2026-10-25)\n\n* **Question:** Which wording?\n* **Answer:** Keep the current wording.";

test("A11-250: a re-review for a change to the ticket's Decisions says so, lists the changed lines ahead of the replies and the full decisions, and carries the rule", () => {
  const words = rereviewWords({ ...REREVIEW, replies: [], decisions: DECIDED,
    decided: [{ kind: "added", text: "## Decisions (the chairman, 2026-10-25)" }, { kind: "added", text: "* **Answer:** Keep the current wording." }] });
  assert.match(words, /since that review the ticket's Decisions have changed, and the head is yours/);
  const order = ["The ticket's Decisions changed since your review", "+ * **Answer:** Keep the current wording.", "The ticket's explicit decisions, as the ticket states them", DECISION_RULE].map((part) => words.indexOf(part));
  assert.ok(order.every((at) => at > 0) && order.every((at, i) => i === 0 || at > order[i - 1]), `in order: ${order}`);
  assert.doesNotMatch(words, /replies posted since/, "and no reply is listed");
});

test("A11-250: a first review and a re-review carry the rule that a claim of a person's decision with no link to the ticket is unsupported", () => {
  assert.match(DECISION_RULE, /says a person decided something, with no link to the ticket whose Decisions record it, is unsupported: it does not answer your finding/);
  assert.ok(reviewWords(GATE, { doneWhen: DONE_WHEN, decisions: DECIDED }).includes(DECISION_RULE));
  assert.ok(rereviewWords({ ...REREVIEW, replies: [], decisions: DECIDED, decided: [{ kind: "added", text: "x" }] }).includes(DECISION_RULE));
});

test("A11-250: each unsupported claim is quoted with the sentence that it is unsupported and does not answer the finding; none quotes nothing", () => {
  const reply = { author: "worker-bot", url: "https://github.com/o/r/pull/7#c1", text: "decided by the chairman, no change" };
  const words = rereviewWords({ ...REREVIEW, replies: [reply], unsupported: [reply.text] });
  assert.ok(words.includes(`${UNSUPPORTED_RULE}\n\n- decided by the chairman, no change`));
  assert.match(UNSUPPORTED_RULE, /claims a person's decision that the ticket's Decisions do not record\. Treat it as unsupported: it does not answer your finding/);
  assert.ok(words.indexOf("replies posted since") < words.indexOf(UNSUPPORTED_RULE), "after the replies it is about");
  assert.doesNotMatch(rereviewWords({ ...REREVIEW, replies: [reply], unsupported: [] }), /Treat it as unsupported/);
  assert.doesNotMatch(rereviewWords({ ...REREVIEW, replies: [reply] }), /Treat it as unsupported/);
});

// ---- A11-257: the plan's decisions bind the reviewer

const PLAN_DECISIONS = "## Decisions made without a person\n\n- Product: the pill says Held. Reason: the board's word for it.";
const ESCALATION = "Only these reach a person (the escalation list). Each has an id:\n\n- `outward`: anything outward-facing";

test("A11-257: a reviewer does not re-raise a planned decision: the first review, the reprompt and the re-review carry the plan's decisions, the order of authority and the note-not-finding rule", () => {
  const first = reviewWords(GATE, { doneWhen: DONE_WHEN, decisions: DECISION, planDecisions: PLAN_DECISIONS, escalation: ESCALATION });
  const again = rereviewWords({ ...REREVIEW, replies: REPLY, decisions: DECISION, planDecisions: PLAN_DECISIONS, escalation: ESCALATION });
  for (const [which, words] of [["a first review and a reprompt", first], ["a re-review", again]] as const) assertCarriesPlanDecisions(which, words);
  assert.match(PLAN_DECISION_RULE, /you do not request changes on a point a decision settled/);
  assert.match(PLAN_DECISION_RULE, /write a "Note \(not a finding\)" in your review body that quotes the decision and says why, and approve on that point/);
  assert.match(PLAN_DECISION_RULE, /in a first review, a reprompt and a re-review/);
});

/** Asserts that the prompt `words` of `which` quotes the plan's decisions and the rule, carries the escalation list, and puts them in the order of authority. */
function assertCarriesPlanDecisions(which: string, words: string): void {
  assert.ok(words.includes(`The plan's decisions, as the board read them:\n\n${PLAN_DECISIONS}`), `${which} quotes the plan's decisions`);
  assert.ok(words.includes(PLAN_DECISION_RULE), `${which} carries the rule`);
  assert.ok(words.includes(ESCALATION), `${which} carries the escalation list the decisions cannot override`);
  const order = [DECISION_RULE, "The plan's decisions, as the board read them", PLAN_DECISION_RULE, ESCALATION, POST_MERGE_RULE].map((part) => words.indexOf(part));
  assert.ok(order.every((at) => at >= 0) && order.every((at, i) => i === 0 || at > order[i - 1]), `${which}: the ticket's decisions, then the plan's, then the list, then the post-merge rule: ${order}`);
}

test("A11-257: the reviewer's order of authority is stated: the ticket's Decisions (latest first), the plan's decisions, the plan's text, its own rules; a plan line a ticket Decision contradicts is no finding", () => {
  assert.match(PLAN_DECISION_RULE, /1\. the ticket's Decisions, the latest entry first; 2\. the plan's decisions; 3\. the plan's text; 4\. your own general rules, your role file and the gate's rules among them\./);
  assert.match(PLAN_DECISION_RULE, /A finding that contradicts a higher source is not raised: at most it is a note\./);
  assert.match(PLAN_DECISION_RULE, /Where the plan and the ticket's Decisions differ, the ticket's Decisions win, and a plan line a ticket Decision contradicts is not a finding\./);
});

test("A11-257: a decision on an escalation-list item, or against a recorded chairman decision, does not bind: that is a finding that quotes the item", () => {
  assert.match(PLAN_DECISION_RULE, /A decision does not bind when it falls on an item of the escalation list below, or contradicts a recorded decision of the chairman: that is a finding, and it quotes the item\./);
});

test("A11-257: a brief with no plan decisions gets the prompt it always got, and a long set of decisions is cut with the length said", () => {
  assert.equal(planDecisionWords(undefined, ESCALATION), "");
  assert.equal(reviewWords(GATE, { doneWhen: DONE_WHEN }), `${GATE}\n\nThe ticket's Done-when, as the ticket states it:\n\n${DONE_WHEN}\n\n${CI_COST_RULE}\n\n${EQUAL_PATCH_RULE}\n\n${IMPOSSIBLE_BEFORE_MERGE_RULE}\n\n${POST_MERGE_RULE}`);
  assert.ok(!reviewWords(GATE, { doneWhen: DONE_WHEN, decisions: DECISION }).includes(PLAN_DECISION_RULE), "and no rule about decisions of a plan that is not there");
  assert.match(planDecisionWords("z".repeat(9000), undefined), /\[cut: 1000 more characters on the pull request\]/);
  assert.ok(!planDecisionWords("a", undefined).includes("Only these reach a person"), "the list is quoted only when the brief carries it");
});

test("A11-249: a first review and a reprompt with closed work in the brief carry the list and the rule that a missing item is a finding, after the Done-when; without closed work the prompt is unchanged", () => {
  const closedWork = "Closed pull request #14 (https://github.com/o/r/pull/14), branch b, work not on main:\n- commit " + "a".repeat(40) + " feat: refuse unknown options\n- file src/check-report.ts";
  const words = reviewWords(GATE, { doneWhen: DONE_WHEN, closedWork });
  assert.ok(words.includes(closedWork), "the list, whole");
  assert.match(words, /`## Work from closed pull requests` section must say, for each commit and file, carried over \(where\) or dropped \(why\)\. Check each claim against the diff\./);
  assert.match(words, /Each item the section leaves out, and each `carried over` the diff does not show, is a finding\./);
  assert.ok(words.indexOf(DONE_WHEN) < words.indexOf(closedWork) && words.indexOf(closedWork) < words.indexOf(IMPOSSIBLE_BEFORE_MERGE_RULE), "after the Done-when, before the Before-merge rule");
  assert.equal(reviewWords(GATE, { doneWhen: DONE_WHEN }), reviewWords(GATE, { doneWhen: DONE_WHEN, ...{} }), "no closed work, no change");
  assert.ok(!reviewWords(GATE, { doneWhen: DONE_WHEN }).includes("Work from closed pull requests"));
  assert.equal(closedWorkWords(undefined), "");
  assert.match(closedWorkWords("x".repeat(20000)), /\[cut: 4000 more characters on the pull request\]/, "a long list is cut and says so");
});

test("A11-290: a re-review is told its refused `not convinced` is recorded from its verdict file, so it keeps the file and writes every reason in it", () => {
  const words = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "u", roleFile: "r.md", replies: [{ author: "w", url: "u#c", text: "Disputes a decision: the limit." }], doneWhen: null });
  assert.match(words, /The refusal does not lose your verdict\. The door keeps a copy of your verdict file beside it, and the board reads it/);
  assert.match(words, /leave the file where it is: do not delete it/);
});

test("A11-290: a planner's amendment of a decision is an answer: the re-review is told which lines of the plan's decisions changed, and is bound by the amended decision", () => {
  const words = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "u", roleFile: "r.md", replies: [], doneWhen: null, planChanged: [{ kind: "removed", text: "- The bundle stays under 200 KB." }, { kind: "added", text: "- The bundle stays under 400 KB." }], planDecisions: "- The bundle stays under 400 KB." });
  assert.match(words, /since that review the planner amended a decision of the plan, and the head is yours to read once more/);
  assert.match(words, /The plan's decisions changed since your review, by the planner's amendment \("-" is a line it no longer has, "\+" a line it now has\)\. You are bound by the amended decision/);
  assert.match(words, /- - The bundle stays under 200 KB\.\n\+ - The bundle stays under 400 KB\./);
  assert.ok(words.indexOf("by the planner's amendment") < words.indexOf("The plan's decisions, as the board read them"), "the change is told before the decisions themselves");
});

// A11-274: the word that names the ticket, as the board worked it out from the run's other pull requests, so eight siblings approved with `Refs` and the ninth blocked for it cannot happen again.
const OPEN_SIBLING = "https://github.com/a11ign/one/pull/4";
const MERGED_SIBLING = "https://github.com/a11ign/two/pull/5";
const REFS = { key: "A11-253", word: "refs", open: [OPEN_SIBLING], merged: [MERGED_SIBLING] } as const;
const CLOSES = { key: "A11-253", word: "closes", open: [], merged: [OPEN_SIBLING, MERGED_SIBLING] } as const;
const REFS_SENTENCE = `Other pull requests of this ticket are still open: ${OPEN_SIBLING}. This one is not the last to merge, so \`Refs A11-253\` with a \`Partial:\` line is right. Do not ask for \`Closes A11-253\`.`;
const CLOSES_SENTENCE = `Every other pull request of this ticket has merged (${OPEN_SIBLING}, ${MERGED_SIBLING}), and this is the last step. It names the ticket \`Closes A11-253\`, with no \`Partial:\` line. \`Refs A11-253\` here is a finding.`;

test("A11-274: each word's sentence is in the first review's prompt and in the re-review's, after the Done-when and before the CI cost rule", () => {
  for (const [closing, sentence] of [[REFS, REFS_SENTENCE], [CLOSES, CLOSES_SENTENCE]] as const) assertSentenceInBothPrompts(closing, sentence);
});

/** Asserts that `sentence`, the one for the closing word of `closing`, is in the first review's prompt and the re-review's, after the Done-when and before the CI cost rule. */
function assertSentenceInBothPrompts(closing: typeof REFS | typeof CLOSES, sentence: string): void {
  const first = reviewWords(GATE, { doneWhen: DONE_WHEN, closing });
  const again = rereviewWords({ number: 7, head: "a1b2c3d4e5f6", pr: "u", roleFile: "r.md", replies: [], body: [{ kind: "added", text: "Closes A11-253" }], doneWhen: DONE_WHEN, closing });
  for (const words of [first, again]) {
    assert.ok(words.includes(sentence), closing.word);
    assert.ok(words.indexOf(DONE_WHEN) < words.indexOf(sentence) && words.indexOf(sentence) < words.indexOf(CI_COST_RULE), `${closing.word}: in its place`);
  }
}

test("A11-274: a Refs with no sibling open is for a step that is not the plan's last, and a Closes with none merged says no other is open", () => {
  assert.equal(closingWords({ key: "A11-1", word: "refs", open: [], merged: [] }), "This pull request finishes a step that is not the plan's last, so `Refs A11-1` with a `Partial:` line is right. Do not ask for `Closes A11-1`.");
  assert.equal(closingWords({ key: "A11-1", word: "closes", open: [], merged: [] }), "No other pull request of this ticket is open, and this is the last step. It names the ticket `Closes A11-1`, with no `Partial:` line. `Refs A11-1` here is a finding.");
});

test("A11-274: a brief with no word reads as it did", () => {
  assert.equal(closingWords(undefined), "");
  const words = reviewWords(GATE, { doneWhen: DONE_WHEN });
  assert.ok(!words.includes("Do not ask for `Closes") && !words.includes("here is a finding."), "no word is said");
  assert.equal(words.indexOf(DONE_WHEN) + DONE_WHEN.length + 2, words.indexOf(CI_COST_RULE), "the Done-when is followed by the CI cost rule, as before");
});

test("A11-482: a first review is told that a refusal at an equal APPROVED patch ends with `approved at equal patch`, and that its verdict file goes at the top of its checkout, never in /tmp", () => {
  assert.ok(reviewWords(GATE, { doneWhen: DONE_WHEN }).includes(EQUAL_PATCH_RULE));
  for (const said of [/end your turn with the line `approved at equal patch`/, /post nothing, write no second verdict/, /at the top of your checkout, never in `\/tmp`/]) assert.match(EQUAL_PATCH_RULE, said);
  assert.doesNotMatch(EQUAL_PATCH_RULE, /product-manager/);
});

const MERGE_BASE = "3e26eba5".padEnd(40, "0");
const HEAD = "c0ffee12".padEnd(40, "1");
const BASE_TIP = "ba5e7140".padEnd(40, "2");
const diffOf = (files: readonly string[]) => ({ base: "main", baseTip: BASE_TIP, mergeBase: MERGE_BASE, head: HEAD, files });
const rereviewOf = (files: readonly string[]) => rereviewWords({ number: 7, head: HEAD, pr: "https://github.com/o/r/pull/7", roleFile: "r.md", replies: [], doneWhen: DONE_WHEN, diff: diffOf(files) });

test("A11-375: the pull request's own diff is stated with its command and base, lists exactly its files, and says a Region finding names no other path", () => {
  const files = ["src/a.ts", ".acceptance/x.md", "docs/odd name.md"];
  const words = reviewDiffWords(diffOf(files));
  assert.equal(words, `This pull request's own diff is \`git diff ${MERGE_BASE} ${HEAD}\`: the merge base of \`c0ffee12\` with \`main\` as the code host has it now (\`ba5e7140\`), fetched for you. `
    + `It changes exactly these 3 files:\n\n- src/a.ts\n- .acceptance/x.md\n- docs/odd name.md\n\n${reviewDiffRule("main")}`, "the list, one path per line, and nothing else in it");
  assert.match(reviewDiffRule("main"), /never name it in a Region or Outside-Region finding\. Do not use this checkout's `origin\/main`, a two-dot diff or the working tree/);
  assert.equal(words.includes("origin/main...HEAD"), false);
  assert.ok(reviewDiffWords(diffOf(["only.ts"])).includes("It changes exactly this file:\n\n- only.ts\n\n"));
});

test("A11-375: the re-review states the diff right after saying what it is, before the rest of its brief", () => {
  const files = ["src/a.ts"];
  const again = rereviewOf(files);
  const [opening, second] = again.split("\n\n");
  assert.ok(opening.startsWith("This is a re-review of #7"));
  assert.ok(second.startsWith("This pull request's own diff is") && again.includes(reviewDiffWords(diffOf(files))));
});

test("A11-375: above the limit the prompt gives the count and the command that lists exactly the files, and lists none", () => {
  const many = Array.from({ length: REVIEW_DIFF_LIST_LIMIT + 35 }, (_, index) => `.acceptance/sweep-${index}.md`);
  const words = reviewDiffWords(diffOf(many));
  assert.ok(words.includes(`It changes exactly 335 files, too many to list here: \`git diff --name-only --no-renames ${MERGE_BASE} ${HEAD}\` lists them.`));
  assert.equal(words.includes(".acceptance/sweep-0.md"), false);
  assert.ok(words.endsWith(reviewDiffRule("main")) && rereviewOf(many).includes(words), "the rule still follows, and the re-review carries the same words");
  const atLimit = reviewDiffWords(diffOf(many.slice(0, REVIEW_DIFF_LIST_LIMIT)));
  assert.ok(atLimit.includes(`these ${REVIEW_DIFF_LIST_LIMIT} files:`) && atLimit.includes(`.acceptance/sweep-${REVIEW_DIFF_LIST_LIMIT - 1}.md`), "POSITIVE CONTROL: at the limit every path is listed");
});

test("A11-375: a re-review given no diff is the one it was", () => {
  assert.equal(rereviewWords({ number: 7, head: HEAD, pr: "https://github.com/o/r/pull/7", roleFile: "r.md", replies: [], doneWhen: DONE_WHEN }).includes("own diff"), false);
});
