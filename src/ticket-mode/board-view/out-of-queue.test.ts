// no-token: none -- pure functions over plain data; nothing is spawned
//
// A11-481: an approved pull request armed and BLOCKED, or not armed, is listed by `needs_attention` once its stamp is older than the limit, in the board's words. The stamps themselves are `not-merging.test.ts`'s.
import { test } from "node:test";
import assert from "node:assert/strict";
import { APPROVED, MINUTE, NOW, PR, PRS, runWith } from "./not-merging.test.support.ts";
import { outOfQueuePulls, outOfQueueWords } from "./out-of-queue.ts";

/** `needs_attention`'s limit, in minutes. */
const LIMIT = 20;
const BLOCKED = { ...APPROVED, pending: ["gate", "suite (1)"], armedBlockedSince: NOW - 21 * MINUTE };
const UNARMED = { ...APPROVED, unarmedSince: NOW - 30 * MINUTE };

test("A11-481: a run's pull request is selected once its stamp is older than the limit, with when it began and why; exactly the limit is not older", () => {
  assert.deepEqual(outOfQueuePulls(runWith(BLOCKED), NOW, LIMIT), [{ url: PR, head: BLOCKED, since: NOW - 21 * MINUTE, why: "armed-blocked" }]);
  assert.deepEqual(outOfQueuePulls(runWith(UNARMED), NOW, LIMIT), [{ url: PR, head: UNARMED, since: NOW - 30 * MINUTE, why: "unarmed" }]);
  assert.deepEqual(outOfQueuePulls(runWith({ ...BLOCKED, armedBlockedSince: NOW - LIMIT * MINUTE }), NOW, LIMIT), []);
});

test("A11-481: nothing is selected for a draft, a parked or running run, a merged pull request, or a head with no stamp (a stacked pull request loses its stamp at the watch)", () => {
  assert.deepEqual(outOfQueuePulls(runWith(BLOCKED, { outcome: { kind: "draft-pr", prs: PRS } }), NOW, LIMIT), []);
  assert.deepEqual(outOfQueuePulls(runWith(BLOCKED, { workspace: "w1" }), NOW, LIMIT), []);
  assert.deepEqual(outOfQueuePulls(runWith(BLOCKED, { phase: "running" }), NOW, LIMIT), []);
  assert.deepEqual(outOfQueuePulls(runWith(BLOCKED, { pullStates: { [PR]: "merged" } }), NOW, LIMIT), []);
  assert.deepEqual(outOfQueuePulls(runWith(APPROVED), NOW, LIMIT), []);
});

test("A11-481: the words name the pull request and its head, and for one BLOCKED the checks that have not passed, or that none is running", () => {
  assert.equal(outOfQueueWords({ url: PR, head: BLOCKED, why: "armed-blocked" }), "a11ign/plugin #10 at 91cfe96d is approved and armed, and GitHub reads it BLOCKED: checks not passed: gate, suite (1)");
  assert.equal(outOfQueueWords({ url: PR, head: { ...BLOCKED, pending: [] }, why: "armed-blocked" }), "a11ign/plugin #10 at 91cfe96d is approved and armed, and GitHub reads it BLOCKED: no required check is running");
  assert.equal(outOfQueueWords({ url: PR, head: UNARMED, why: "unarmed" }), "a11ign/plugin #10 at 91cfe96d is approved and auto-merge is not on for it");
});
