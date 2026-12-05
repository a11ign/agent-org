// no-token: gh -- the code host, the reviewer, herdr and the clock are injected fakes; nothing is spawned
/**
 * A11-519: THE POOL TOOK A REVIEWER STILL INSIDE ITS TURN FOR ONE THAT HAD ENDED, and started a second reviewer at the same head minutes before the first one's verdict landed (#2151 at 53304f76: started 11:55:38, a fresh reviewer
 * 11:59:41, approved 12:03:49). These drive the pool's sweep (`reviewNewHeads`) minute by minute. The first case reads the reviewer through the atomic port's own `settled`, over a herdr whose pane shows idle between the steps of a
 * long turn, so it is the port's reading of herdr that is under test. The others give the pool a reviewer that does read as ended, and check that the pool looks again right before any fresh start (`startAgain`).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { atomicReviewerPort, REVIEWER_ENDED_CONFIRM_MS } from "../../plugins/atomic-reviewer/port.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { createFakeReviewer } from "../plugins/fakes/reviewer.ts";
import type { ReviewerRef, ReviewerSettled } from "../plugins/contracts/reviewer.ts";
import { reviewingHelpers } from "../plugins/reviewing-helpers.ts";
import { REPO } from "../project-identity.ts";
import { VERDICT_RETRY_MS } from "./pool-reviewers.ts";
import { poolFixture } from "./pool-fixture.ts";
import { loadReviewerGate, noReviewerMemory, readReviewerMemory, REVIEWER_LOGIN, reviewerMemoryPath, writeReviewerMemory } from "./reviewer-port.ts";
import { RESTART_WINDOW_MS, type ReviewerStart } from "./reviewer-restarts.ts";

const MINUTE = 60_000;
const HEAD = "h1";
const LABEL = "reviewer-7";
const VERDICT_FILE = "/work/reviewer-7/verdict-7.md";

/**
 * Pull request 7 of the project's own repository, open at `h1` with its checks green and no review, and a pool whose reviewer is the fake, with `settled` and `verdictFileOf` as `given` makes them on the board's clock (`clock.ms`).
 * `remembered` is the starts the reviewer memory file holds when the pool starts. `post()` puts the reviewer's approval at `h1` on the pull request, as the verdict door would, `sweep()` runs one sweep and answers its log, and
 * `advance(ms)` moves the clock on.
 */
async function slowReview(given: (clock: { ms: number }) => Readonly<{ settled: (ref: ReviewerRef) => Promise<ReviewerSettled>; verdictFileOf: (ref: ReviewerRef) => string | null }>, remembered: readonly ReviewerStart[] = []) {
  await loadReviewerGate();
  const clock = { ms: 100 * MINUTE };
  const fixture = poolFixture({ keys: [], tickets: { reviewer: "atomic", drafts: false }, now: () => clock.ms });
  const host = createFakeCodeHost("worker-bot");
  const { url } = host.seedPull(REPO, 7, { head: HEAD, body: "A change.\n", settled: true, trust: "inside", reviews: [] });
  const reviewer = Object.assign(createFakeReviewer(), given(clock));
  await reviewer.load();
  if (remembered.length > 0) writeReviewerMemory(reviewerMemoryPath(fixture.settings.stateDir), { ...noReviewerMemory(), starts: [...remembered] });
  const pool = fixture.restart({ codeHost: host, reviewer });
  const post = (): void => {
    const pull = host.pullAt(url)!;
    pull.reviews = [...pull.reviews, { author: REVIEWER_LOGIN, state: "APPROVED", commit: HEAD, at: clock.ms }];
  };
  const sweep = () => captured(() => pool.reviewNewHeads());
  const advance = (ms: number): void => { clock.ms += ms; };
  return { clock, fixture, host, reviewer, pool, url, post, sweep, advance };
}

/** Runs `act` with the board's log captured, and answers the lines it wrote. */
async function captured(act: () => Promise<unknown>): Promise<string> {
  const written: string[] = [];
  const restore = divertStderr(written);
  try {
    await act();
    return written.join("");
  } finally {
    restore();
  }
}

/** Sends what is written to stderr into `written` instead, and answers the function that puts stderr back. */
function divertStderr(written: string[]): () => void {
  const write = process.stderr.write;
  process.stderr.write = ((chunk: string) => { written.push(String(chunk)); return true; }) as typeof process.stderr.write;
  return () => { process.stderr.write = write; };
}

/** Runs `count` sweeps of `run`'s pool, a minute apart on its clock. */
async function sweepMinutes(run: Readonly<{ sweep: () => Promise<string>; advance: (ms: number) => void }>, count: number): Promise<void> {
  for (let sweep = 0; sweep < count; sweep += 1) {
    await run.sweep();
    run.advance(MINUTE);
  }
}

/** The atomic port's own `settled`, over a herdr that lists the reviewer in its `seat` as `seat.status`, started for `h1`, on the board's `clock`. */
function portSettled(seat: { status: string }, clock: { ms: number }) {
  const runAsync = async (args: string[]): Promise<string> =>
    (args.includes("workspace") && args.includes("list") ? JSON.stringify({ result: { workspaces: [{ label: LABEL, workspace_id: "w7", agent_status: seat.status }] } }) : JSON.stringify({ type: "ok" }));
  const helpers = reviewingHelpers({ session: "tickets", run: () => "{}", runAsync, codeHost: () => createFakeCodeHost(), clones: {}, instance: "work", heads: new Map([[LABEL, HEAD]]) });
  return atomicReviewerPort(helpers, { now: () => clock.ms }).settled;
}

/** What herdr shows of the slow reviewer at each minute: still starting, then working, then idle while its long test command runs, working again, and idle once it has written its verdict file. */
const SLOW_TURN: Readonly<Record<number, string>> = { 0: "unknown", 1: "working", 2: "idle", 3: "idle", 4: "working", 5: "idle" };

/** The minute the slow reviewer writes its verdict file; its review is on the pull request a minute later. */
const VERDICT_WRITTEN_AT = 5;

test("A11-519 (Wanted 3): a reviewer whose pane shows idle between the steps of its turn, and which writes its verdict file 5 minutes in, gets no prompt and no second reviewer", async () => {
  const seat = { status: "unknown" };
  const file = { written: false };
  const run = await slowReview((clock) => ({ settled: portSettled(seat, clock), verdictFileOf: () => (file.written ? VERDICT_FILE : null) }));
  const t0 = run.clock.ms;
  const reachMinute = (minute: number): void => {
    run.clock.ms = t0 + minute * MINUTE;
    seat.status = SLOW_TURN[minute] ?? "idle";
    file.written = minute >= VERDICT_WRITTEN_AT;
    if (minute === VERDICT_WRITTEN_AT + 1) run.post();
  };
  let said = "";
  for (let minute = 0; minute <= 20; minute += 1) {
    reachMinute(minute);
    said += await run.sweep();
  }
  assert.equal(run.reviewer.started.length, 1, "one reviewer for the head, and no second one");
  assert.deepEqual(run.reviewer.reprompted, [], "nor was it prompted as if it had ended");
  assert.doesNotMatch(said, /fresh reviewer/);
  assert.doesNotMatch(said, /ended with no verdict file|verdict not posted/);
  assert.equal(readReviewerMemory(reviewerMemoryPath(run.fixture.settings.stateDir)).memory.reposts.size, 0, "nothing is recorded as unposted");
});

test("A11-519: the port's confirm time is shorter than the pool's retry, so a reviewer that really ended still gets its prompt and its fresh reviewer", () => {
  assert.ok(REVIEWER_ENDED_CONFIRM_MS < VERDICT_RETRY_MS);
});

/**
 * A reviewer the pool reads as ended with no verdict file, until `armed`: once it has been prompted and the pool has looked for its file once more, which is right before a fresh start, `armed` is set and `onArmed` runs at the next `settled`.
 * `settledWhenArmed` is what that `settled` answers. The test sets `state.prompted` once its pool is made.
 */
function endedReviewer(onArmed: () => void, settledWhenArmed: ReviewerSettled) {
  const state = { armed: false, fired: false, prompted: () => false };
  const given = () => ({
    settled: async (): Promise<ReviewerSettled> => {
      if (!state.armed) return "ended";
      if (!state.fired) {
        state.fired = true;
        onArmed();
      }
      return settledWhenArmed;
    },
    verdictFileOf: () => {
      if (state.prompted()) state.armed = true;
      return null;
    },
  });
  return { state, given };
}

test("A11-519 (Wanted 2): a fresh reviewer is not started when the reviewer is found working again right before the start", async () => {
  const made = endedReviewer(() => {}, "working");
  const run = await slowReview(made.given);
  made.state.prompted = () => run.reviewer.reprompted.length > 0;
  await run.sweep();
  run.advance(MINUTE);
  await run.sweep();
  assert.equal(run.reviewer.reprompted.length, 1, "the reviewer that ended with no file was prompted");
  run.advance(MINUTE);
  const said = await run.sweep();
  assert.equal(run.reviewer.started.length, 1, "finding the reviewer working again, the pool started no fresh reviewer");
  assert.equal(made.state.fired, true, "it asked the reviewer right before the fresh start");
  assert.doesNotMatch(said, /fresh reviewer was started/);
  assert.equal(readReviewerMemory(reviewerMemoryPath(run.fixture.settings.stateDir)).memory.reposts.get(`${run.url}@${HEAD}`)?.fresh, undefined, "the head is not marked as having had its fresh reviewer");
});

test("A11-519 (Wanted 2): a review posted at the head after the sweep read it, and before the fresh start, starts nothing and clears the head's record", async () => {
  const run = await slowReview(() => ({ settled: async () => "ended", verdictFileOf: () => null }));
  const made = endedReviewer(() => run.post(), "ended");
  Object.assign(run.reviewer, made.given());
  made.state.prompted = () => run.reviewer.reprompted.length > 0;
  await run.sweep();
  run.advance(MINUTE);
  await run.sweep();
  run.advance(MINUTE);
  const said = await run.sweep();
  assert.equal(run.reviewer.started.length, 1, "no fresh reviewer");
  assert.match(said, /a review at h1 was posted meanwhile, so no fresh reviewer is started/);
  assert.equal(readReviewerMemory(reviewerMemoryPath(run.fixture.settings.stateDir)).memory.reposts.has(`${run.url}@${HEAD}`), false, "the head owes nothing, so its record is gone");
});

/**
 * A reviewer `settled` that always reads ended, and, once `arm()` was called, posts the review at the head the first time it is asked after the pull request's state was read: the retry reads that state and then asks the reviewer
 * again right before the start, so the review lands between the two. `run` is the pool's (its fake GitHub's `host` and its `post`), and `fired()` says the review was posted.
 */
function postingAtRetry(run: Readonly<{ host: ReturnType<typeof createFakeCodeHost>; post: () => void }>) {
  const retry = { due: false, fired: false };
  const settled = async (): Promise<ReviewerSettled> => {
    if (retry.due && !retry.fired && run.host.calls.some((call) => call.startsWith("readPullState"))) {
      retry.fired = true;
      run.post();
    }
    return "ended";
  };
  return { settled, arm: () => { retry.due = true; }, fired: () => retry.fired };
}

test("A11-519 (Wanted 2): the fifteen-minute retry (A11-485) starts nothing for a head whose review is posted by then, after the first review, its prompt and its fresh reviewer all ended with no file", async () => {
  const run = await slowReview(() => ({ settled: async () => "ended", verdictFileOf: () => null }));
  const retry = postingAtRetry(run);
  Object.assign(run.reviewer, { settled: retry.settled });
  await sweepMinutes(run, 4);
  const key = `${run.url}@${HEAD}`;
  const retryAt = readReviewerMemory(reviewerMemoryPath(run.fixture.settings.stateDir)).memory.reposts.get(key)?.retryAt;
  assert.ok(retryAt !== undefined, "the pool gave up and scheduled a retry");
  assert.equal(run.reviewer.started.length, 2, "the first reviewer and its fresh one");
  run.clock.ms = retryAt;
  run.host.calls.length = 0;
  retry.arm();
  const said = await run.sweep();
  assert.equal(run.reviewer.started.length, 2, "the retry started nothing");
  assert.equal(retry.fired(), true, "the review landed after the sweep read the pull request");
  assert.match(said, /posted meanwhile/);
  assert.doesNotMatch(said, /was still not posted, so a fresh reviewer was started/);
});

test("A11-519 (Wanted 4): each start is recorded with whether it was a restart, and the pool's figures count the restarts per head over the hour", async () => {
  const run = await slowReview(() => ({ settled: async () => "ended", verdictFileOf: () => null }));
  await sweepMinutes(run, 3);
  assert.equal(run.reviewer.started.length, 2, "a reviewer that really ended still gets its fresh reviewer");
  const key = `${run.url}@${HEAD}`;
  const starts = readReviewerMemory(reviewerMemoryPath(run.fixture.settings.stateDir)).memory.starts;
  assert.deepEqual(starts?.map(({ key: head, restart }) => [head, restart]), [[key, false], [key, true]], "on disk, so a board restart keeps the hour");
  assert.deepEqual(run.pool.figures().reviewers, { starts: 2, restarts: 1, heads: [{ key, restarts: 1 }] });
});

test("A11-519 (Wanted 4): a start older than the hour leaves the memory file at the next start, and is not read back from it", async () => {
  const old: ReviewerStart = { key: "https://github.com/a11ign/agent-org/pull/1@aaaa", at: 100 * MINUTE - RESTART_WINDOW_MS - 1, restart: true };
  const run = await slowReview(() => ({ settled: async () => "working", verdictFileOf: () => null }), [old]);
  await run.sweep();
  assert.equal(run.reviewer.started.length, 1);
  const starts = readReviewerMemory(reviewerMemoryPath(run.fixture.settings.stateDir)).memory.starts;
  assert.deepEqual(starts?.map(({ key }) => key), [`${run.url}@${HEAD}`], "only this hour's start is on disk");
});
