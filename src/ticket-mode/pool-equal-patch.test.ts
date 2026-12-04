// no-token: gh -- the code host, the reviewer, herdr and the clock are injected fakes; nothing is spawned
// A11-482: a stacked pull request rebased onto main after the one below it merged has a new head and the same patch. The verdict door refuses a second review there, so the board records the reviewer's approval for the new head,
// starts no reviewer, says no verdict is unposted, and asks the arm bot once, so the pull request reaches the merge queue with no person. Built on `pool-fixture.ts`, against the fake code host (the fake GitHub) and the fake reviewer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { createFakeReviewer } from "../plugins/fakes/reviewer.ts";
import { isPullReadyToMerge } from "./board-view/pull-readiness.ts";
import { poolFixture } from "./pool-fixture.ts";
import type { Outcome } from "./queue/queue-entries-and-outcomes.ts";
import { loadReviewerGate, readReviewerMemory, REVIEWER_LOGIN, reviewerMemoryPath } from "./reviewer-port.ts";

const REPO = "a11ign/nbl-ui-netbox";
const APPROVED_AT = "h1";
const REBASED = "h2";
const MINUTE = 60_000;

/** Run `act` with the board's log captured, and return the lines it wrote. */
async function captured(act: () => Promise<unknown>): Promise<string> {
  const written: string[] = [];
  const write = process.stderr.write;
  process.stderr.write = ((chunk: string) => { written.push(String(chunk)); return true; }) as typeof process.stderr.write;
  try {
    await act();
  } finally {
    process.stderr.write = write;
  }
  return written.join("");
}

/**
 * NBF-1, finished `ready-pr`, holding pull request 1, which the reviewer approved at `h1` and which was then rebased to `h2` with its checks green. `patchIds` is what the fake reads of the two commits' patches (null: it cannot read them),
 * and `review` the reviewer's review at `h1`.
 */
async function rebasedRun({ patchIds = { [APPROVED_AT]: "p1", [REBASED]: "p1" } as Record<string, string> | null, review = "APPROVED", dismissed = false } = {}) {
  await loadReviewerGate();
  const clock = { ms: 100 * MINUTE };
  const fixture = poolFixture({ keys: ["NBF-1"], tickets: { reviewer: "atomic", drafts: false }, now: () => clock.ms });
  const host = createFakeCodeHost("worker-bot");
  const reviews = [{ author: REVIEWER_LOGIN, state: review, commit: APPROVED_AT, at: 10 * MINUTE }, ...(dismissed ? [{ author: REVIEWER_LOGIN, state: "DISMISSED", commit: APPROVED_AT, at: 20 * MINUTE }] : [])];
  const { url } = host.seedPull(REPO, 1, { head: REBASED, body: "Closes NBF-1\n", settled: true, trust: "inside", reviews, ...(patchIds === null ? {} : { patchIds }) });
  const reviewer = createFakeReviewer();
  await reviewer.load();
  const queue = fixture.store.get();
  const outcome = { kind: "ready-pr", prs: [{ repo: "nbl-ui-netbox", url }] } as Outcome;
  fixture.store.set({ ...queue, entries: [{ ...queue.entries[0], phase: "finished", finishedAt: clock.ms, outcome, pullStates: { [url]: "open" } }] });
  const pool = fixture.restart({ codeHost: host, reviewer });
  const memory = () => readReviewerMemory(reviewerMemoryPath(fixture.settings.stateDir)).memory;
  const armAsks = () => host.calls.filter((call) => call === "requestStackMerge a11ign/nbl-ui-netbox#1").length;
  return { clock, fixture, host, reviewer, pool, pull: host.pullAt(url)!, url, memory, armAsks, entry: () => fixture.store.get().entries[0] };
}

test("A11-482: a same-patch rebase, from verdict to merge-queue entry: the approval is carried, no reviewer starts, the arm bot is asked once, and the head reads approved and ready", async () => {
  const run = await rebasedRun();
  const said = await captured(() => run.pool.reviewNewHeads());
  assert.equal(run.reviewer.started.length, 0, "the door can only refuse a reviewer at this head, so none is started");
  assert.deepEqual(run.memory().carried.get(`${run.url}@${REBASED}`)?.from, APPROVED_AT, "the approval at h1 is recorded for h2, on disk");
  assert.match(said, /approved at equal patch: the approval at h1 stands for h2, so no reviewer was started and the arm bot was asked to arm it/);
  assert.doesNotMatch(said, /ended with no verdict file|verdict not posted/);
  assert.equal(run.armAsks(), 1, "the arm bot's arm-approved is dispatched for the pull request");
  assert.deepEqual(run.host.stackMerges.requests, [{ repo: REPO, number: 1 }]);
  await captured(() => run.pool.watchFeedback());
  assert.equal(run.entry().verdictNotPosted, undefined);
  assert.equal(run.entry().pullHeads?.[run.url]?.approved, true, "the card reads the head approved");
  assert.ok(isPullReadyToMerge(run.entry(), run.url), "and ready to merge, so the stack merge's sweep reads it ready too");
  const again = await captured(async () => { await run.pool.reviewNewHeads(); await run.pool.startGreenReviewers(); await run.pool.watchFeedback(); });
  assert.equal(run.reviewer.started.length, 0, "a second sweep starts nothing");
  assert.equal(run.armAsks(), 1, "and asks the arm bot nothing more");
  assert.doesNotMatch(again, /approved at equal patch/, "the carry is said once");
});

test("A11-482: a carried approval survives a restart: the restarted pool starts no reviewer and asks the arm bot nothing more", async () => {
  const run = await rebasedRun();
  await captured(() => run.pool.reviewNewHeads());
  const restarted = run.fixture.restart({ codeHost: run.host, reviewer: run.reviewer });
  await captured(async () => { await restarted.reviewNewHeads(); await restarted.startGreenReviewers(); });
  assert.equal(run.reviewer.started.length, 0);
  assert.equal(run.armAsks(), 1);
});

test("A11-482: the refusal after a start: a reviewer started while the patch could not be read ends with nothing posted, and the next look carries the approval instead of prompting or replacing it", async () => {
  const run = await rebasedRun({ patchIds: null });
  await captured(() => run.pool.reviewNewHeads());
  assert.equal(run.reviewer.started.length, 1, "a patch that could not be read is never equal: the reviewer starts, as today");
  // The door refused it at the equal patch: it ended, with no review and no verdict file the board can read.
  run.reviewer.wrote({ pr: run.url, head: REBASED }, null);
  run.pull.patchIds = { [APPROVED_AT]: "p1", [REBASED]: "p1" };
  run.clock.ms += 10 * MINUTE;
  const said = await captured(async () => { await run.pool.reviewNewHeads(); await run.pool.watchFeedback(); await run.pool.reviewNewHeads(); });
  assert.equal(run.reviewer.started.length, 1, "no fresh reviewer is started (A11-459's replacement is for a head with no verdict)");
  assert.equal(run.reviewer.reprompted.length, 0, "and the ended one is not prompted");
  assert.equal(run.memory().carried.get(`${run.url}@${REBASED}`)?.from, APPROVED_AT);
  assert.equal(run.armAsks(), 1);
  assert.equal(run.entry().verdictNotPosted, undefined);
  assert.doesNotMatch(said, /ended with no verdict file|verdict not posted/, said);
});

test("A11-482 control: a rebased head whose patch differs gets its reviewer, as today, and is not asked about again", async () => {
  const run = await rebasedRun({ patchIds: { [APPROVED_AT]: "p1", [REBASED]: "p2" } });
  await captured(async () => { await run.pool.reviewNewHeads(); await run.pool.reviewNewHeads(); });
  assert.equal(run.reviewer.started.length, 1);
  assert.equal(run.memory().carried.size, 0);
  assert.equal(run.armAsks(), 0);
  assert.equal(run.host.calls.filter((call) => call.startsWith("readEqualPatchApproval")).length, 1, "a head's patch never changes, so \"none\" is remembered");
});

test("A11-482 control: a block at an equal patch, and an approval its account's newest review dismissed, carry nothing", async () => {
  for (const over of [{ review: "CHANGES_REQUESTED" }, { dismissed: true }]) {
    const run = await rebasedRun(over);
    await captured(() => run.pool.reviewNewHeads());
    assert.equal(run.memory().carried.size, 0, JSON.stringify(over));
    assert.equal(run.armAsks(), 0, JSON.stringify(over));
  }
});

test("A11-482 control: a patch read that cannot answer carries nothing, and is asked again once five minutes have passed, not on every look", async () => {
  const run = await rebasedRun({ patchIds: null });
  const reads = () => run.host.calls.filter((call) => call.startsWith("readEqualPatchApproval")).length;
  await captured(async () => { await run.pool.reviewNewHeads(); await run.pool.reviewNewHeads(); });
  assert.equal(run.memory().carried.size, 0);
  assert.equal(reads(), 1, "the second look, a minute later at most, does not read again");
  run.clock.ms += 6 * MINUTE;
  await captured(() => run.pool.reviewNewHeads());
  assert.equal(reads(), 2, "null is never \"none\", so it is asked again once the wait is over");
});

test("A11-482: an approval dismissed after it was carried takes the carry back, and the head is reviewed", async () => {
  const run = await rebasedRun();
  await captured(() => run.pool.reviewNewHeads());
  assert.equal(run.memory().carried.size, 1);
  run.pull.reviews = [...run.pull.reviews, { author: REVIEWER_LOGIN, state: "DISMISSED", commit: APPROVED_AT, at: 30 * MINUTE }];
  const said = await captured(() => run.pool.reviewNewHeads());
  assert.match(said, /the approval at h1 carried to h2 no longer stands, so the head is reviewed/);
  assert.equal(run.memory().carried.size, 0);
  assert.equal(run.reviewer.started.length, 1, "a reviewer starts for the head, as for any head with no verdict");
});

test("A11-482: an arm bot that refuses the ask is asked again once the wait is over, and the head stays carried meanwhile", async () => {
  const run = await rebasedRun();
  run.host.stackMerges.requestRefusal = "HTTP 403: workflow dispatch refused";
  const said = await captured(() => run.pool.reviewNewHeads());
  assert.match(said, /the arm bot could not be asked to arm it \(HTTP 403: workflow dispatch refused\)/);
  assert.equal(run.reviewer.started.length, 0, "the head is carried whatever the arm bot answered");
  run.host.stackMerges.requestRefusal = null;
  await captured(() => run.pool.reviewNewHeads());
  assert.deepEqual(run.host.stackMerges.requests, [], "not asked again before the wait is over");
  run.clock.ms += 16 * MINUTE;
  await captured(() => run.pool.reviewNewHeads());
  assert.deepEqual(run.host.stackMerges.requests, [{ repo: REPO, number: 1 }]);
});
