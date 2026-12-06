/**
 * no-token: none -- the code host is the fake in memory; nothing is spawned and no network is reached
 *
 * A11-555: the board reruns an open pull request's failed required checks, never beside a run still going at its head, and asks a dependency bot to rebase its own pull request, and no other.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import type { PullRecord } from "../plugins/contracts/code-host-pull-record.ts";
import { createFakeCodeHost, type FakePull, fakePullUrl } from "../plugins/fakes/code-host.ts";
import { createFakeTracker } from "../plugins/fakes/tracker.ts";
import { pullRerunRoute } from "./pull-rerun-route.ts";
import type { PullRouteDeps } from "./pull-route.ts";

const REPOSITORY = "a11ign/lab";
const URL = fakePullUrl(REPOSITORY, 7);
const HEAD = "2".repeat(40);
const RERUN = "/api/pulls/rerun";
const REBASE = "/api/pulls/rebase";
const RUN = "https://github.com/a11ign/lab/actions/runs/55/job/1";

/** A fake code host holding pull request 7 of `a11ign/lab` as `pull` and `record` say, and the route over it. */
function board(pull: Partial<FakePull> = {}, record: Partial<PullRecord> = {}) {
  const host = createFakeCodeHost();
  host.seedPull(REPOSITORY, 7, { head: HEAD, record: { author: "someone", state: "open", ...record }, ...pull });
  const deps: PullRouteDeps = { source: createFakeTracker([]), now: () => 0, codeHost: host, repositories: async () => [REPOSITORY] };
  const call = (path: string, body: Record<string, unknown> = { pull: URL }) => pullRerunRoute(deps, { method: "POST", path, body });
  return { host, call };
}

const red = (over: Partial<FakePull["feedback"]> = {}): Partial<FakePull> => ({ feedback: { failing: ["gate"], failures: [{ name: "gate", detailsUrl: RUN }, { name: "lint", detailsUrl: "https://github.com/a11ign/lab/actions/runs/56/job/2" }], ...over } });

test("only the routes' own requests are answered", async () => {
  const { call, host } = board(red());
  assert.equal(await pullRerunRoute({ source: createFakeTracker([]), now: () => 0, codeHost: host, repositories: async () => [] }, { method: "GET", path: RERUN, body: {} }), undefined);
  assert.equal(await call("/api/pulls/arm"), undefined);
});

test("rerun reruns the failed REQUIRED checks of an open pull request, once, and answers their names", async () => {
  const { call, host } = board(red());
  const [status, answer] = (await call(RERUN))!;
  assert.equal(status, 200);
  assert.deepEqual(answer, { url: URL, head: HEAD, checks: ["gate"] });
  assert.deepEqual(host.checksAndClaims.reruns, [[RUN]], "the failed check that is not required (lint) is left alone");
});

testEach("rerun refuses, rerunning nothing", [
  { name: "a closed pull request", pull: { ...red(), state: "closed" as const }, status: 409, why: /is closed: nothing was rerun/ },
  { name: "a merged pull request", pull: { ...red(), state: "merged" as const }, status: 409, why: /is merged: nothing was rerun/ },
  { name: "one with no failed required check", pull: { feedback: { failing: [], failures: [] } }, status: 409, why: /has no failed required check at its head/ },
  { name: "one whose failed checks name no run (a commit status)", pull: { feedback: { failing: ["gate"], failures: [{ name: "gate", detailsUrl: null }] } }, status: 409, why: /names a run the host can rerun/ },
], async ({ pull, status, why }) => {
  const { call, host } = board(pull);
  const [got, answer] = (await call(RERUN))!;
  assert.equal(got, status);
  assert.match((answer as { error: string }).error, why);
  assert.deepEqual(host.checksAndClaims.reruns, []);
});

test("rerun refuses while a run of the failing checks' workflow is still going at the head, because a rerun would cancel it (A11-403)", async () => {
  const { call, host } = board(red());
  host.checksAndClaims.runsInProgress = true;
  const [status, answer] = (await call(RERUN))!;
  assert.equal(status, 409);
  assert.match((answer as { error: string }).error, /still going at a11ign\/lab#7's head, and a rerun would cancel it: nothing was rerun/);
  assert.deepEqual(host.checksAndClaims.reruns, []);
  assert.deepEqual(host.checksAndClaims.inProgressAsked.length, 1);
});

test("rerun refuses when the host cannot say whether a run is going", async () => {
  const { call, host } = board(red());
  host.checksAndClaims.runsInProgress = null;
  const [status, answer] = (await call(RERUN))!;
  assert.equal(status, 409);
  assert.match((answer as { error: string }).error, /could not say whether a run/);
  assert.deepEqual(host.checksAndClaims.reruns, []);
});

test("rerun answers the host's own sentence when it refuses the rerun, as a 502; and a pull request the host cannot read as a 503", async () => {
  const refused = board(red());
  refused.host.refuseReruns("the run is too old to rerun");
  const [status, answer] = (await refused.call(RERUN))!;
  assert.equal(status, 502);
  assert.match((answer as { error: string }).error, /would not rerun a11ign\/lab#7's failed checks: the run is too old to rerun/);
  const unread = await board(red()).call(RERUN, { pull: "a11ign/lab#99" });
  assert.equal(unread![0], 503);
  const malformed = await board(red()).call(RERUN, { pull: "not a pull request" });
  assert.equal(malformed![0], 400);
});

test("rebase comments `@dependabot rebase` on an open pull request a dependency bot opened", async () => {
  const { call, host } = board({}, { author: "app/dependabot" });
  const [status, answer] = (await call(REBASE))!;
  assert.equal(status, 200);
  assert.deepEqual(answer, { url: URL, bot: "dependabot", comment: "@dependabot rebase" });
  assert.deepEqual(host.comments.posted, [{ url: URL, comment: "@dependabot rebase" }]);
});

test("rebase asks Renovate with its own name", async () => {
  const { call, host } = board({}, { author: "renovate[bot]" });
  assert.equal((await call(REBASE))![0], 200);
  assert.deepEqual(host.comments.posted.map(({ comment }) => comment), ["@renovate rebase"]);
});

testEach("rebase refuses, commenting nothing", [
  { name: "a person's pull request", record: { author: "a-person" }, why: /was opened by a-person, not a dependency bot/ },
  { name: "a worker's pull request", record: { author: "agent-org-workers[bot]" }, why: /not a dependency bot/ },
  { name: "a closed bot pull request", record: { author: "app/dependabot", state: "closed" as const }, why: /is closed: nothing was asked/ },
], async ({ record, why }) => {
  const { call, host } = board({}, record);
  const [status, answer] = (await call(REBASE))!;
  assert.equal(status, 409);
  assert.match((answer as { error: string }).error, why);
  assert.deepEqual(host.comments.posted, []);
});

test("rebase answers a 503 and comments nothing when the host throws on reading the pull request", async () => {
  const { call, host } = board({}, { author: "app/dependabot" });
  host.readPullRecord = async () => { throw new Error("host down"); };
  const [status, answer] = (await call(REBASE))!;
  assert.equal(status, 503);
  assert.match((answer as { error: string }).error, /could not read a11ign\/lab#7 from the code host: nothing was asked/);
  assert.deepEqual(host.comments.posted, []);
});

test("rebase answers the host's own sentence when it takes no comment, as a 502", async () => {
  const { call, host } = board({}, { author: "app/dependabot" });
  host.comments.refusals.set(URL, "comments are locked");
  const [status, answer] = (await call(REBASE))!;
  assert.equal(status, 502);
  assert.match((answer as { error: string }).error, /would not take the comment "@dependabot rebase" on a11ign\/lab#7: comments are locked/);
});
