// no-token: none -- a pure reading of a description; nothing is run
// A11-477: close_pr closes only a pull request the ticket's Decisions say to close
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { closeDecisionOf } from "./pull-close-decision.ts";

const PULL = { url: "https://github.com/a11ign/a11ign/pull/5740", repository: "a11ign/a11ign", number: 5740 };
const decided = (line: string) => `## Problem\n\nTwo pull requests.\n\n## Decisions (the chairman, 2026-12-04)\n\n* **Decision:** ${line}\n`;

testEach("a Decisions line that names the pull request in any of its three forms and says to close it is the decision", [
  { name: "its address", line: "Close https://github.com/a11ign/a11ign/pull/5740: superseded by #5743" },
  { name: "owner/repo#n", line: "Closing a11ign/a11ign#5740, its work moves to A11-480" },
  { name: "repo#n", line: "a11ign#5740 is to be closed: superseded" },
  { name: "repo#n in another case", line: "CLOSE A11IGN#5740." },
], ({ line }) => {
  assert.equal(closeDecisionOf(decided(line), PULL), `* **Decision:** ${line}`);
});

testEach("a line that does not decide to close this pull request is no decision", [
  { name: "names it without a close word", description: decided("Keep a11ign#5740 open until the review") },
  { name: "another pull request whose number starts with this one's", description: decided("Close a11ign#57404") },
  { name: "a shorter number that this one's starts with", description: decided("Close a11ign#574") },
  { name: "the same repository name under another owner", description: decided("Close someone/a11ign#5740") },
  { name: "a repository whose name ends with this one's", description: decided("Close not-a11ign#5740") },
  { name: "a close word in a word", description: decided("The enclosed a11ign#5740 notes") },
  { name: "a line inside a code fence", description: "## Decisions (the chairman, 2026-12-04)\n\n```\nClose a11ign#5740\n```\n" },
  { name: "a line outside the Decisions", description: "## Problem\n\nClose a11ign#5740.\n\n## Decisions (the chairman, 2026-12-04)\n\n* **Decision:** Ship it.\n" },
  { name: "no description", description: "" },
], ({ description }) => {
  assert.equal(closeDecisionOf(description, PULL), null);
});

test("the first line that decides it is the one answered, trimmed", () => {
  const description = `${decided("Keep a11ign#5740 for now")}\n* **Decision:** Close a11ign#5740: superseded by a11ign#5743\n* **Decision:** Close a11ign#5740 later\n`;
  assert.equal(closeDecisionOf(description, PULL), "* **Decision:** Close a11ign#5740: superseded by a11ign#5743");
});
