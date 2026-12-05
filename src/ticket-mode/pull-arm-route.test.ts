/**
 * no-token: none -- the code host and the tracker are the fakes in memory; nothing is spawned and no network is reached
 *
 * A11-506: the board asks the arm bot for an approved, green, unheld pull request, after recording the person's decision, and refuses naming every unmet condition
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import type { PullRecord, PullRecordCheck, PullRecordReview } from "../plugins/contracts/code-host-pull-record.ts";
import { createFakeCodeHost, type FakePull } from "../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { holdDecisions, releaseDecisions } from "./decisions-lock.ts";
import { pullArmRoute } from "./pull-arm-route.ts";
import type { PullRouteDeps } from "./pull-route.ts";
import { REVIEWER_LOGIN } from "./reviewer-port.ts";

const NOW = new Date(2026, 11, 5, 12).getTime();
const REPOSITORY = "a11ign/lab";
const URL = `https://github.com/${REPOSITORY}/pull/7`;
const HEAD = "2".repeat(40);
const EARLIER = "1".repeat(40);
const DESCRIPTION = "## Problem\n\nStuck out of the queue.\n";
const NOTHING = "nothing was recorded or dispatched";
const ROUTE = "/api/pulls/arm";

const review = (over: Partial<PullRecordReview> = {}): PullRecordReview =>
  ({ author: REVIEWER_LOGIN, state: "APPROVED", at: "2026-12-05T10:00:00Z", commit: HEAD, body: "approved", url: `${URL}#r1`, ...over });
const check = (over: Partial<PullRecordCheck> = {}): PullRecordCheck => ({ name: "gate", status: "COMPLETED", conclusion: "SUCCESS", required: true, detailsUrl: null, ...over });

/** An approved, green, unheld, open pull request into main, at `HEAD`, with `over` laid on its record. */
const ready = (over: Partial<PullRecord> = {}): Partial<PullRecord> => ({
  merge: { mergeable: "mergeable", mergeState: "CLEAN", reviewDecision: "approved", armed: false, queued: false },
  reviews: [review()], checks: [check(), check({ name: "lint", conclusion: "FAILURE", required: false })], labels: ["enhancement"], ...over,
});

/** A fake tracker holding A11-1, a fake code host holding pull request 7 of `a11ign/lab` with `record` over it and `pull` over its seed, and the route over them. */
function board(record: Partial<PullRecord> | null = ready(), pull: Partial<FakePull> = {}) {
  const tracker = createFakeTracker([fakeTicket("A11-1", { description: DESCRIPTION })]);
  const host = createFakeCodeHost();
  host.seedPull(REPOSITORY, 7, { head: HEAD, record, ...pull });
  const deps: PullRouteDeps = { source: tracker, now: () => NOW, codeHost: host, repositories: async () => [REPOSITORY, "a11ign/agent-org"] };
  const held = async (): Promise<string> => (await tracker.read("A11-1"))?.description ?? "";
  const arm = async (body: Record<string, unknown> = ARM) => (await pullArmRoute(deps, { method: "POST", path: ROUTE, body }))!;
  return { tracker, host, deps, held, arm };
}

const ARM = { pull: "lab#7", key: "A11-1", confirm: true };

/** What `arm` answers while another write holds A11-1's Decisions, which are released after it. */
async function releasedAfter(arm: () => Promise<[number, unknown]>): Promise<[number, unknown]> {
  try {
    return await arm();
  } finally {
    releaseDecisions("A11-1");
  }
}
const HEADING = "## Decisions (Fake Person, 2026-12-05)";

test("A11-506 dispatch: the decision is in the ticket's Decisions BEFORE the arm bot is asked, and the answer names the heading, the head, the path and the approval", async () => {
  const { host, held, arm } = board();
  const original = host.requestStackMerge!;
  let atAsk = "";
  host.requestStackMerge = async (request) => { atAsk = await held(); return original(request); };
  assert.deepEqual(await arm(), [200, { url: URL, key: "A11-1", heading: HEADING, head: HEAD, stacked: false, approval: "head" }]);
  const decision = `Arm ${URL} at 2222222: approved (at its head), required checks green (gate), no hold: label. The arm bot (auto-arm.yml) is asked to arm it with auto-merge; agent-org never merges it.`;
  assert.ok(atAsk.endsWith(`${HEADING}\n\n* **Decision:** ${decision}\n`), `the decision was recorded before the ask:\n${atAsk}`);
  assert.equal(await held(), atAsk, "and nothing else was written");
  assert.deepEqual(host.stackMerges.requests, [{ repo: REPOSITORY, number: 7 }], "the arm bot is asked once, for this pull request");
  assert.deepEqual(host.calls, [`readPullRecord ${URL}`, `stackMergeFactsOf ${URL}`, `requestStackMerge ${REPOSITORY}#7`], "read, checked, then asked: nothing merges, closes or arms by itself");
  assert.deepEqual(host.armed, [], "the board arms nothing itself");
});

test("A11-506 dispatch: a stacked pull request is asked of the arm bot the same way, and the decision says it is merged with the stack merge", async () => {
  const { host, held, arm } = board();
  host.stackMerges.facts.set(URL, { stacked: true });
  const [status, answer] = await arm();
  assert.deepEqual([status, (answer as { stacked: boolean }).stacked], [200, true]);
  assert.match(await held(), /The arm bot \(auto-arm\.yml\) is asked to merge it with the stack merge; agent-org never merges it\.\n$/);
  assert.deepEqual(host.stackMerges.requests, [{ repo: REPOSITORY, number: 7 }]);
});

test("A11-506 dispatch: an approval carried from an earlier commit with an equal patch (A11-482) is enough, and the decision names the commit it was given at", async () => {
  const reviews = [{ author: REVIEWER_LOGIN, state: "APPROVED", at: 1, commit: EARLIER }];
  const { held, arm } = board(ready({ reviews: [review({ commit: EARLIER })] }), { reviews, patchIds: { [EARLIER]: "p1", [HEAD]: "p1" } });
  const [status, answer] = await arm();
  assert.deepEqual([status, (answer as { approval: string }).approval], [200, "equal-patch"]);
  assert.match(await held(), /approved \(at an equal patch, approved at 1111111\)/);
});

testEach("A11-506 refusal: each unmet condition is a 409 that names it, and nothing is recorded or dispatched", [
  { name: "closed", record: ready(), pull: { state: "closed" as const }, said: "it is closed" },
  { name: "base not the default branch", record: ready(), facts: { base: "admin/a11-505" }, said: "its base is admin/a11-505, not main: the arm bot arms only a pull request into the default branch" },
  { name: "review decision not approved", record: ready({ merge: { ...ready().merge!, reviewDecision: "review-required" } }), said: "its review decision is review-required, not approved" },
  { name: "no approval at the head or an equal patch", record: ready({ reviews: [review({ commit: EARLIER })] }), pull: { patchIds: { [EARLIER]: "p1", [HEAD]: "p2" }, reviews: [{ author: REVIEWER_LOGIN, state: "APPROVED", at: 1, commit: EARLIER }] },
    said: "no approval at its head 2222222 or at an equal patch" },
  { name: "the equal-patch read cannot answer", record: ready({ reviews: [] }), said: "no approval at its head 2222222 or at an equal patch (the equal-patch read could not answer)" },
  { name: "an approval its author since replaced with changes requested", record: ready({ reviews: [review(), review({ state: "CHANGES_REQUESTED", at: "2026-12-05T11:00:00Z" })] }),
    said: "no approval at its head 2222222 or at an equal patch (the equal-patch read could not answer)" },
  { name: "a required check red", record: ready({ checks: [check({ conclusion: "FAILURE" })] }), said: "required checks red: gate" },
  { name: "a required check pending", record: ready({ checks: [check({ status: "IN_PROGRESS", conclusion: null })] }), said: "required checks pending: gate" },
  { name: "no required check", record: ready({ checks: [check({ required: false })] }), said: "the host reports no required check at its head" },
  { name: "a hold: label", record: ready({ labels: ["hold:chairman", "enhancement"] }), said: "it is held by hold:chairman" },
  { name: "labels not reported in full (a plugin of 4.5, or a list cut short)", record: ready({ labels: undefined }), said: "this instance's code host does not report the pull request's labels in full (code host contract 4.6), so a hold cannot be ruled out" },
], async ({ record, pull = {}, facts, said }) => {
  const { host, held, arm } = board(record, pull);
  if (facts !== undefined) host.stackMerges.facts.set(URL, facts);
  assert.deepEqual(await arm(), [409, { error: `refused: a11ign/lab#7 is not armed, because ${said}: ${NOTHING}` }]);
  assert.deepEqual([await held(), host.stackMerges.requests], [DESCRIPTION, []]);
});

test("A11-506 refusal: every unmet condition is named in the one refusal", async () => {
  const { host, held, arm } = board(ready({ checks: [check({ conclusion: "FAILURE" }), check({ name: "e2e", status: "QUEUED", conclusion: null })], labels: ["hold:ceo"] }));
  assert.deepEqual(await arm(), [409, { error: `refused: a11ign/lab#7 is not armed, because required checks red: gate; required checks pending: e2e; it is held by hold:ceo: ${NOTHING}` }]);
  assert.deepEqual([await held(), host.stackMerges.requests], [DESCRIPTION, []]);
});

testEach("A11-506: a pull request already queued, merged or armed is answered as such, and nothing is recorded or dispatched", [
  { name: "queued", record: ready({ merge: { ...ready().merge!, armed: true, queued: true } }), pull: {}, already: "queued" },
  { name: "merged", record: ready(), pull: { state: "merged" as const }, already: "merged" },
  { name: "armed", record: ready({ merge: { ...ready().merge!, armed: true } }), pull: {}, already: "armed" },
], async ({ record, pull, already }) => {
  const { host, held, arm } = board(record, pull);
  assert.deepEqual(await arm(), [200, { url: URL, key: "A11-1", already }]);
  assert.deepEqual([await held(), host.calls], [DESCRIPTION, [`readPullRecord ${URL}`]]);
});

test("A11-506: an arm without confirm: true, with a key that is none, or with a reference that names no pull request is a 400, and nothing is read", async () => {
  const { host, arm } = board();
  assert.deepEqual(await arm({ ...ARM, confirm: undefined }), [400, { error: "refused: arming a pull request needs confirm: true, so it is never done by a default or a guess" }]);
  assert.equal((await arm({ ...ARM, key: "not a key" }))[0], 400);
  assert.match(String(((await arm({ ...ARM, pull: "nope#7" }))[1] as { error: string }).error), /^no repository of the board is named nope/);
  assert.deepEqual(host.calls, []);
});

test("A11-506: a code host without the stack merge, or a tracker that cannot write text, is a 400 that names what is missing", async () => {
  const { deps } = board();
  const noStack = { ...deps, codeHost: { ...deps.codeHost, stackMergeFactsOf: undefined, requestStackMerge: undefined } };
  assert.deepEqual(await pullArmRoute(noStack, { method: "POST", path: ROUTE, body: ARM }), [400, { error: `this instance's code host cannot stackMergeFactsOf, requestStackMerge (code host contracts 1.16 and 4.4): ${NOTHING}` }]);
  const noWrite = { ...deps, source: { ...deps.source, updateTicketText: undefined } };
  assert.deepEqual(await pullArmRoute(noWrite, { method: "POST", path: ROUTE, body: ARM }), [400, { error: `this instance's tracker cannot edit a ticket's text, so the decision cannot be recorded: ${NOTHING}` }]);
});

test("A11-506: an unknown ticket is a 404, and an unreadable pull request or stack a 503, with nothing recorded or dispatched", async () => {
  const unknown = board();
  assert.deepEqual(await unknown.arm({ ...ARM, key: "A11-404" }), [404, { error: `the tracker has no ticket A11-404: ${NOTHING}` }]);
  assert.deepEqual(unknown.host.calls, [], "the pull request is not read for a ticket that is none");
  const unread = board(null);
  assert.deepEqual(await unread.arm(), [503, { error: `could not read a11ign/lab#7 from the code host: ${NOTHING}` }]);
  const noFacts = board();
  noFacts.host.stackMergeFactsOf = async () => null;
  assert.deepEqual(await noFacts.arm(), [503, { error: `could not read whether a11ign/lab#7 is stacked: ${NOTHING}` }]);
  for (const { held, host } of [unread, noFacts]) assert.deepEqual([await held(), host.stackMerges.requests], [DESCRIPTION, []]);
});

test("A11-506: an arm bot that cannot be asked is a 502 that says the decision was recorded", async () => {
  const { host, held, arm } = board();
  host.stackMerges.requestRefusal = "HTTP 404: workflow auto-arm.yml not found\nmore";
  assert.deepEqual(await arm(), [502, { error: `the decision was recorded in A11-1's Decisions under "${HEADING}", but the arm bot could not be asked: HTTP 404: workflow auto-arm.yml not found` }]);
  assert.match(await held(), /\* \*\*Decision:\*\* Arm https:\/\/github\.com\/a11ign\/lab\/pull\/7 at 2222222/);
});

test("A11-506: a ticket whose Decisions another write holds is a 409, and the arm bot is not asked", async () => {
  const { host, arm } = board();
  assert.ok(holdDecisions("A11-1"));
  assert.equal((await releasedAfter(arm))[0], 409);
  assert.deepEqual(host.stackMerges.requests, []);
});

test("A11-506: any other request is not this route's", async () => {
  const { deps } = board();
  assert.equal(await pullArmRoute(deps, { method: "GET", path: ROUTE, body: {} }), undefined);
  assert.equal(await pullArmRoute(deps, { method: "POST", path: "/api/pulls/close", body: {} }), undefined);
});
