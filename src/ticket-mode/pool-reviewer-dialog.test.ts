// no-token: gh -- the code host, the reviewer, herdr and the clock are all injected fakes; nothing is spawned
// module: a reviewer stopped on a dialog it cannot answer gets one fresh reviewer for its head (A11-496), and the second time reaches the board as Needs you (A11-221)
//
// Built on `pool-fixture.ts`: a pool over the in-memory code host and reviewer, with the one run NBF-1 finished and holding the pull request. The reviewer is started for the head and then shows a dialog (`showing`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import type { Reviewer, ReviewerDialog } from "../plugins/contracts/reviewer.ts";
import { createFakeReviewer, reviewerOver } from "../plugins/fakes/reviewer.ts";
import { runStatus } from "./board-view/pull-status-and-notes.ts";
import { reasonOf } from "./board-view/run-reason.ts";
import { boardLogOf } from "./board-log-capture.ts";
import { poolFixture } from "./pool-fixture.ts";
import type { Outcome } from "./queue/queue-entries-and-outcomes.ts";
import { logOf } from "./queue/run-log.ts";
import { loadReviewerGate, REVIEWER_LOGIN } from "./reviewer-port.ts";
import { withoutKeys } from "../lib/without-keys.ts";

const REPO = "a11ign/nbl-ui-netbox";
const HEAD = "h1";
const STUCK = "Trust this folder? Codex can read, edit, and run files here. Trusting will apply to the repository root: /srv/stranger";
const NOW = 1_000_000;
/** The text the port reports for {@link STUCK} (contract 2.1): its lines and its choices. */
const STUCK_TEXT = `${STUCK}\nTrust and continue\nDon't trust`;
const NOTE = `the reviewer of ${REPO} #1 stopped on a dialog it cannot answer: "${STUCK}": a person answers it in herdr`;

/** The reviewer shows the dialog the port cannot answer, the pool looks at it (its first look starts one fresh reviewer, A11-496, and the look in the watch finds it stuck again) and watches the run, and the run carries the note. */
async function stopAndWatch(made: Pick<Awaited<ReturnType<typeof reviewedRun>>, "reviewer" | "pool" | "ref" | "entry">): Promise<void> {
  await lookAt(made, { stuck: STUCK });
  assert.equal(made.entry().handedBack, NOTE);
}

/** The run with the fake reviewer, which the first sweep started for `HEAD`. */
async function reviewedRun() {
  await loadReviewerGate();
  const reviewer = createFakeReviewer();
  await reviewer.load();
  const { fixture, host, url, pool } = finishedRun(reviewer);
  await pool.reviewNewHeads();
  assert.equal(reviewer.started.length, 1, "the first sweep starts the reviewer");
  return { fixture, host, reviewer, pool, ref: { pr: url, head: HEAD }, url, entry: () => fixture.store.get().entries[0] };
}

/** A finished run NBF-1 holding pull request 1 of `REPO`, over a pool whose reviewer is `reviewerOf`'s: the fixture, the code host and the pull request's url. */
function finishedRun(reviewerOf: Reviewer) {
  const fixture = poolFixture({ keys: ["NBF-1"], tickets: { reviewer: "atomic", drafts: false }, now: () => NOW });
  const host = createFakeCodeHost("worker-bot");
  const { url } = host.seedPull(REPO, 1, { head: HEAD, settled: true, trust: "inside" });
  const queue = fixture.store.get();
  const outcome = { kind: "ready-pr", prs: [{ repo: "nbl-ui-netbox", url }] } as Outcome;
  fixture.store.set({ ...queue, entries: [{ ...queue.entries[0], phase: "finished", finishedAt: NOW / 2, outcome }] });
  return { fixture, host, url, pool: fixture.restart({ codeHost: host, reviewer: reviewerOf }) };
}

/** The reviewer shows `dialog`, and the pool looks at the pull request and watches the run. */
async function lookAt({ reviewer, pool, ref }: Pick<Awaited<ReturnType<typeof reviewedRun>>, "reviewer" | "pool" | "ref">, dialog: ReviewerDialog): Promise<void> {
  reviewer.showing(ref, dialog);
  await pool.reviewNewHeads();
  await pool.watchFeedback();
}

test("A11-496: a reviewer stuck on a dialog the port cannot answer is replaced by one fresh reviewer for its head, with the dialog's text logged and no person asked", async () => {
  const { reviewer, pool, ref, url, entry } = await reviewedRun();
  reviewer.showing(ref, { stuck: STUCK, text: STUCK_TEXT });
  const lines = await boardLogOf(() => pool.reviewNewHeads());
  assert.deepEqual(reviewer.started, [ref, ref], "a fresh reviewer is started for the same head, though the port reads the stuck one as working");
  assert.equal(pool.pullReviews()[url], "reviewing", "nothing is kept on the pull request");
  assert.ok(lines.some((line) => line.includes(`${url}: the reviewer stopped on a dialog it cannot answer: "${STUCK}"; its text: ${STUCK_TEXT}`)), "the dialog's text is logged");
  assert.ok(lines.some((line) => line.includes(`${url}: a fresh reviewer was started at ${HEAD}, once, because its reviewer stopped on a dialog the board cannot classify`)));
  reviewer.showing(ref, null);
  await pool.watchFeedback();
  assert.equal(entry().handedBack, undefined, "the fresh reviewer shows no dialog, and no person is asked");
});

test("A11-496: a reviewer of contract 2.0, which sends no text, has its dialog's first line logged", async () => {
  const { reviewer, pool, ref, url } = await reviewedRun();
  reviewer.showing(ref, { stuck: STUCK });
  const lines = await boardLogOf(() => pool.reviewNewHeads());
  assert.ok(lines.some((line) => line.includes(`${url}: the reviewer stopped on a dialog it cannot answer: "${STUCK}"; its text: ${STUCK}`)));
});

test("A11-496: a refused start of the fresh reviewer is logged and leaves the next look to decide; a dialog still there then goes to a person", async () => {
  const { reviewer, pool, ref, url } = await reviewedRun();
  reviewer.refuseWith("herdr is not running");
  reviewer.showing(ref, { stuck: STUCK });
  const lines = await boardLogOf(() => pool.reviewNewHeads());
  assert.equal(reviewer.started.length, 1);
  assert.ok(lines.some((line) => line.includes(`${url}: a fresh reviewer for the dialog at ${HEAD} could not be started (herdr is not running)`)));
  assert.equal(pool.pullReviews()[url], "reviewing", "the port may have closed the stuck reviewer, so this look claims no dialog");
  await pool.reviewNewHeads();
  assert.equal(pool.pullReviews()[url], `the reviewer stopped on a dialog it cannot answer: "${STUCK}"`, "one try per head");
});

test("A11-496: a Codex trust dialog the port would not answer gets no fresh reviewer: it goes to a person at once, as before", async () => {
  const { reviewer, pool, ref, url, entry } = await reviewedRun();
  reviewer.showing(ref, { stuck: STUCK, text: STUCK_TEXT, trust: true });
  await pool.reviewNewHeads();
  assert.equal(reviewer.started.length, 1, "trusting a folder is a person's call");
  assert.equal(pool.pullReviews()[url], `the reviewer stopped on a dialog it cannot answer: "${STUCK}"`);
  await pool.watchFeedback();
  assert.equal(entry().handedBack, NOTE);
});

test("A11-221, A11-496: a reviewer stuck on a dialog again after its fresh start makes the run read Needs you with the dialog's first line, and the pull request's review line says it", async () => {
  const { reviewer, pool, ref, url, entry } = await reviewedRun();
  assert.equal(pool.pullReviews()[url], "reviewing");
  reviewer.showing(ref, { stuck: STUCK });
  await pool.reviewNewHeads();
  assert.equal(reviewer.started.length, 2, "the first stuck dialog gets one fresh reviewer");
  await pool.reviewNewHeads();
  assert.equal(reviewer.started.length, 2, "the second does not");
  assert.equal(pool.pullReviews()[url], `the reviewer stopped on a dialog it cannot answer: "${STUCK}"`);
  await pool.watchFeedback();
  assert.equal(entry().handedBack, NOTE);
  assert.equal(runStatus(entry() as never), "needs-you");
  assert.equal(reasonOf(entry() as never).line, NOTE);
  const written = JSON.stringify(entry());
  await pool.reviewNewHeads();
  await pool.watchFeedback();
  assert.equal(JSON.stringify(entry()), written, "a later look at the same dialog rewrites nothing");
});

test("A11-221: a look that cannot be made keeps the line and the note, and the next look that reads the pane and finds no dialog clears them", async () => {
  const made = await reviewedRun();
  const { reviewer, pool, ref, url, entry } = made;
  await stopAndWatch(made);
  await lookAt(made, { unread: "reviewer-7's pane could not be read (pane_not_found)" });
  assert.equal(pool.pullReviews()[url], `the reviewer stopped on a dialog it cannot answer: "${STUCK}"`, "the last finding stands");
  assert.equal(entry().handedBack, NOTE);
  reviewer.showing(ref, null);
  await pool.reviewNewHeads();
  await pool.watchFeedback();
  assert.equal(pool.pullReviews()[url], "reviewing");
  assert.equal(entry().handedBack, undefined);
});

test("A11-221: an unblock that throws is an unread look too, and a first look that cannot be made reports no dialog", async () => {
  const made = await reviewedRun();
  const { reviewer, pool, ref, url } = made;
  reviewer.showing(ref, { unread: "herdr did not list the tickets session" });
  await pool.reviewNewHeads();
  assert.equal(pool.pullReviews()[url], "reviewing", "nothing was found before, so nothing is claimed");
  await stopAndWatch(made);
  Object.assign(reviewer, { unblock: () => { throw new Error("herdr crashed"); } });
  await pool.reviewNewHeads();
  assert.equal(pool.pullReviews()[url], `the reviewer stopped on a dialog it cannot answer: "${STUCK}"`);
});

test("A11-221: the note logs Needs you once on the run, as the stale-block note does (A11-219), and the repeated look logs nothing more", async () => {
  const made = await reviewedRun();
  await stopAndWatch(made);
  const needsYou = () => logOf(made.fixture.store.get(), "NBF-1").filter((event) => event.kind === "needs-you");
  assert.equal(needsYou().length, 1);
  assert.match(needsYou()[0].kind === "needs-you" ? needsYou()[0].reason : "", /stopped on a dialog it cannot answer/);
  await made.pool.reviewNewHeads();
  await made.pool.watchFeedback();
  assert.equal(needsYou().length, 1);
});

test("A11-221: the next look that finds no dialog clears the line and the note, and leaves the reviewer open", async () => {
  const made = await reviewedRun();
  const { reviewer, pool, ref, url, entry } = made;
  await stopAndWatch(made);
  reviewer.showing(ref, null);
  await pool.reviewNewHeads();
  assert.equal(pool.pullReviews()[url], "reviewing");
  await pool.watchFeedback();
  assert.equal(entry().handedBack, undefined);
  assert.equal(runStatus(entry() as never), "awaiting-review");
  assert.deepEqual([reviewer.closed, reviewer.retired], [[], []], "nothing was closed: a person answers the dialog in herdr");
});

test("A11-221: a pull request the pool cannot read leaves the note where it was, and the next look that reads it finds the dialog gone", async () => {
  const made = await reviewedRun();
  const { fixture, host, reviewer, ref, entry } = made;
  await stopAndWatch(made);
  const unreadable = fixture.restart({ codeHost: { ...host, readReviewState: async () => null }, reviewer });
  await unreadable.watchFeedback();
  assert.equal(entry().handedBack, NOTE, "a pool that has read nothing does not clear it");
  reviewer.showing(ref, null);
  const readable = fixture.restart({ codeHost: host, reviewer });
  await readable.reviewNewHeads();
  await readable.watchFeedback();
  assert.equal(entry().handedBack, undefined);
});

test("A11-221: the note goes when the pull request is merged, since no reviewer waits on it any more", async () => {
  const made = await reviewedRun();
  const { fixture, pool, url, entry } = made;
  await stopAndWatch(made);
  fixture.store.set({ ...fixture.store.get(), entries: [{ ...entry(), pullStates: { [url]: "merged" } }] });
  await pool.watchFeedback();
  assert.equal(entry().handedBack, undefined);
});

test("A11-221: a re-reviewing reviewer, whose head already has the reviewer's block, is looked at too", async () => {
  const { host, reviewer, pool, ref, url } = await reviewedRun();
  host.pullAt(url)!.reviews = [{ author: REVIEWER_LOGIN, state: "CHANGES_REQUESTED", commit: HEAD, at: 400_000 }];
  host.pullAt(url)!.body = "Closes NBF-1\n";
  reviewer.wrote(ref, null);
  await pool.reviewNewHeads();
  host.pullAt(url)!.body = "Closes NBF-1\n\nOutside-Region: none\n";
  reviewer.showing(ref, { stuck: STUCK });
  const lines = await boardLogOf(() => pool.reviewNewHeads());
  assert.equal(reviewer.started.length, 2, "the edit started a re-review, and a head with its review posted gets no fresh reviewer (A11-496)");
  assert.equal(pool.pullReviews()[url], `the reviewer stopped on a dialog it cannot answer: "${STUCK}"`);
  assert.ok(!lines.some((line) => line.includes("was posted meanwhile")), "nothing is said of a review posted meanwhile");
});

test("A11-221: with no reviewer on the machine the note goes, since no look is coming to clear it", async () => {
  const made = await reviewedRun();
  const { fixture, host, entry } = made;
  await stopAndWatch(made);
  await fixture.restart({ codeHost: host }).watchFeedback();
  assert.equal(entry().handedBack, undefined);
});

test("A11-221: a dialog the port answered is not Needs you: nothing is kept on the pull request or the run", async () => {
  const made = await reviewedRun();
  const { pool, url, entry } = made;
  await lookAt(made, { answered: "Trust this folder?" });
  assert.equal(pool.pullReviews()[url], "reviewing");
  assert.equal(entry().handedBack, undefined);
});

test("A11-221: a reviewer of contract 1.5, which has no unblock, never reports a dialog", async () => {
  await loadReviewerGate();
  const fake = createFakeReviewer();
  const without = withoutKeys(fake, "unblock");
  const { pool, url } = finishedRun(reviewerOver(without));
  await pool.reviewNewHeads();
  await pool.reviewNewHeads();
  assert.equal(pool.pullReviews()[url], "reviewing");
  assert.equal(fake.unblocked.length, 0);
});

test("A11-221: a head with a review posted on it has its reviewer's pane left unread", async () => {
  const { host, reviewer, pool, ref, url } = await reviewedRun();
  host.pullAt(url)!.reviews = [{ author: REVIEWER_LOGIN, state: "APPROVED", commit: HEAD, at: 600_000 }];
  reviewer.showing(ref, { stuck: STUCK });
  const before = reviewer.unblocked.length;
  await pool.reviewNewHeads();
  assert.equal(reviewer.unblocked.length, before, "no look once the verdict is on the pull request");
});
