import { test } from "node:test";
import assert from "node:assert/strict";
import { checksNotGreen, overrideRefusal, SECURITY_WORDS, securityWordIn } from "./standoff-override.ts";

const GREEN = { head: "abcd1234ef56", settled: true, red: [] } as const;
const DEFECT = "`README.md` and `packages/cli/src/cli.ts` do not document the new flag.";

test("A11-553: the security word list is the one the plan fixed, and matches in any case, inside a word too", () => {
  assert.deepEqual([...SECURITY_WORDS], ["security", "secret", "credential", "token", "permission", "injection", "xss", "csrf", "cve", "vulnerab", "pull_request_target", "chainguard", "ruleset", "auth"]);
  for (const word of SECURITY_WORDS) assert.equal(securityWordIn([`The change has a ${word.toUpperCase()}ish problem.`]), word, word);
  assert.equal(securityWordIn(["The bundle is over 200 KB."]), null);
  assert.equal(securityWordIn(["a vulnerability in the parser"]), "vulnerab", "a prefix, so `vulnerable` and `vulnerability` both match");
  assert.equal(securityWordIn([null, "this leaks a Token", null]), "token", "the texts read are joined, a missing one is skipped");
});

test("A11-553: a review that cites paths outside the diff, over green checks, may be overridden", () => {
  assert.equal(overrideRefusal({ texts: [DEFECT, DEFECT], head: GREEN.head, checks: GREEN }), null);
});

test("A11-553: a review that names a security finding is never overridden, whichever of its texts names it", () => {
  const refused = overrideRefusal({ texts: [DEFECT, "The workflow prints the deploy TOKEN to the log."], head: GREEN.head, checks: GREEN });
  assert.equal(refused, 'the review\'s text names "token", a security finding, which is never overridden');
  assert.match(overrideRefusal({ texts: ["The ruleset bypass list is widened."], head: GREEN.head, checks: GREEN }) ?? "", /names "ruleset"/);
  assert.match(overrideRefusal({ texts: ["pull_request_target runs the PR's code."], head: GREEN.head, checks: GREEN }) ?? "", /names "pull_request_target"/);
});

test("A11-553: a required check that is red, not settled, read at another head, or not read counts as not green, and the override is refused", () => {
  const refusal = (checks: Parameters<typeof overrideRefusal>[0]["checks"]) => overrideRefusal({ texts: [DEFECT], head: GREEN.head, checks });
  assert.match(refusal({ ...GREEN, red: ["gate", "unit"] }) ?? "", /required checks are red at abcd1234: gate, unit, and a test failure is never overridden/);
  assert.match(refusal({ ...GREEN, settled: false }) ?? "", /have not settled green, and a test failure is never overridden/);
  assert.match(refusal({ ...GREEN, head: "0000ffff1111" }) ?? "", /last read of the pull request's checks is at 0000ffff, not abcd1234/);
  assert.match(refusal(undefined) ?? "", /the board has not read the pull request's checks/, "a check it cannot read counts as not green");
  assert.equal(checksNotGreen(GREEN, GREEN.head), null, "CONTROL: green at the head is not refused");
});

test("A11-553: a review whose text was not read cannot be cleared of a security finding, so it is not overridden", () => {
  assert.match(overrideRefusal({ texts: [null, null], head: GREEN.head, checks: GREEN }) ?? "", /text was not read, so a security finding in it cannot be ruled out/);
  assert.match(overrideRefusal({ texts: ["  ", null], head: GREEN.head, checks: GREEN }) ?? "", /text was not read/);
});
