import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeTicket } from "../plugins/fakes/tracker.ts";
import { standoffPlanBriefText } from "./standoff-brief.ts";

/** The deciding agent's brief for a ticket, on a machine that attaches plans, or with `over` changing what the brief is given. */
const briefOf = (over: Partial<Parameters<typeof standoffPlanBriefText>[0]> = {}): string => standoffPlanBriefText({
  ticket: fakeTicket("NBF-1"), folder: "/work", ticketDir: "/ticket", planDir: "/ticket/plan", pathsDir: "/ticket/paths", planNames: [], prs: [], feedback: "the review", ...over,
});

test("A11-553: the deciding agent is told to copy and amend the plan where the tracker attaches plans, and not to amend where it attaches none", () => {
  assert.match(briefOf(), /Copy the plan's files from `\/ticket\/paths` into `\/ticket\/plan`/);
  assert.doesNotMatch(briefOf(), /attaches no plans/);
  assert.match(briefOf({ takesPlans: false }), /This machine attaches no plans, so you cannot amend one: decide `upheld`, or `overridden` when the review is a defect, and never `amended`\./);
  assert.doesNotMatch(briefOf({ takesPlans: false }), /Copy the plan's files/);
});

test("A11-553: the brief names the three decisions, the facts to check, and that a security finding or a test failure is never overridden", () => {
  const brief = briefOf();
  for (const named of ['"amended" | "upheld" | "overridden"', "read-only `gh api`", "Never override a security finding or a test failure"]) {
    assert.ok(brief.includes(named), named);
  }
});
