// no-token: gh -- herdr, the tracker and the clock are all injected; nothing is spawned
// A11-491 (F3 of docs/human-waits.md): a worker's `done` on a tracker with no `complete` call was handed to a person as "this tracker cannot complete <KEY>",
// although the work was finished and verified and the stop is on no item of the escalation list. The board now posts the result as a comment and ends the run `done` in its own record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { runStatus, workingNote } from "./board-view/pull-status-and-notes.ts";
import { herdrName } from "./pool.ts";
import { resultComment } from "./pool-outcome.ts";
import { poolFixture } from "./pool-fixture.ts";
import { NOT_COMPLETED_NOTE } from "./pool-settle.ts";
import { logOf } from "./queue/run-log.ts";
import { WRITE_RETRY_NOTE, writeWait } from "./result-write-retry.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { ticketDir } from "./ticket-paths.ts";
import type { TicketSource } from "./source.ts";
import { withoutKeys } from "../lib/without-keys.ts";

const KEY = "NBF-1";
const DONE = { kind: "done", reason: "every Done-when line holds on main", evidence: ["npm test: 12 pass"] } as const;
const HOUR = 3_600_000;
/** The pool's clock starts ahead of the real one, so an outcome file the test writes now is older than a run that ends on it, as a worker's is on a real clock. */
const START = Date.now() + HOUR;
const settled = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

/** NBF-1's run, held In Progress, ended `done` over `source`: a tracker with no `complete`. The first tick after the outcome is written settles it. */
async function doneRun(source: TicketSource) {
  const clock = { now: START };
  const made = poolFixture({ keys: [KEY], max: 1, source, now: () => clock.now, tickets: { workingState: "In Progress" } });
  await made.pool.tick();
  made.status.set(herdrName(KEY), "working");
  await made.pool.tick();
  writeFileSync(join(ticketDir(made.settings, KEY), "outcome.json"), JSON.stringify(DONE));
  made.status.set(herdrName(KEY), "idle");
  const tick = async (after = 0) => { clock.now += after; await made.pool.tick(); await settled(); };
  const said = await logged(() => tick());
  return { ...made, tick, said, log: () => logOf(made.store.get(), KEY) };
}

/** What the board writes to its log while `act` runs. */
async function logged(act: () => Promise<void>): Promise<string> {
  const lines: string[] = [];
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array) => { lines.push(String(chunk)); return true; }) as typeof process.stderr.write;
  try {
    await act();
  } finally {
    process.stderr.write = write;
  }
  return lines.join("");
}

/** The fake tracker without its `complete` call, and, with `withComment` false, without `comment` either. */
function noCompleteTracker({ withComment = true }: { withComment?: boolean } = {}) {
  const tracker = createFakeTracker([fakeTicket(KEY)]);
  const rest = withoutKeys(tracker, "complete", "comment");
  return { tracker, source: (withComment ? { ...rest, comment: tracker.comment } : rest) as TicketSource };
}

test("A11-491: a done on a tracker that cannot complete a ticket posts the worker's result as a comment and ends done, with no person asked", async () => {
  const { tracker, source } = noCompleteTracker();
  const run = await doneRun(source);
  assert.deepEqual(tracker.comments, [{ key: KEY, text: resultComment(DONE, NOT_COMPLETED_NOTE) }], "one comment: the worker's reason and evidence, and why the ticket was not moved");
  assert.doesNotMatch(tracker.comments[0].text, /Completed by the ticket board/, "it does not claim a completion that did not happen");
  assert.deepEqual(run.entry(KEY).outcome, DONE, "the worker's own done, not rewritten");
  assert.deepEqual([run.entry(KEY).phase, runStatus(run.entry(KEY))], ["finished", "completed"]);
  assert.equal(run.log().some((event) => event.kind === "needs-you"), false, "no Needs-you event in the run log");
  assert.equal(tracker.ticketOf(KEY)?.status, "In Progress", "the tracker's state is not moved");
});

test("A11-491: a tracker with neither complete nor comment still ends the run done, and the board's log names the ticket", async () => {
  const { tracker, source } = noCompleteTracker({ withComment: false });
  const run = await doneRun(source);
  assert.deepEqual(tracker.comments, []);
  assert.deepEqual(run.entry(KEY).outcome, DONE);
  assert.equal(runStatus(run.entry(KEY)), "completed");
  assert.match(run.said, new RegExp(`${KEY}: this tracker can neither complete a ticket nor comment on one.*no comment was posted`));
});

test("A11-491: a comment that fails on the network keeps the run running with the write-retry note, and the next try posts it and ends done", async () => {
  const { tracker, source } = noCompleteTracker();
  let fails = 1;
  const flaky: TicketSource = { ...source, comment: async (key, text) => {
    if (fails > 0) { fails -= 1; throw new TypeError("fetch failed"); }
    return tracker.comment!(key, text);
  } };
  const run = await doneRun(flaky);
  assert.deepEqual([run.entry(KEY).phase, run.entry(KEY).outcome], ["running", undefined], "not ended, and no person");
  assert.deepEqual(workingNote(run.entry(KEY)), { text: WRITE_RETRY_NOTE, stalled: false, waiting: false });
  await run.tick(writeWait(1));
  assert.equal(tracker.comments.length, 1);
  assert.deepEqual(run.entry(KEY).outcome, DONE);
});

test("A11-491: a comment the tracker refuses ends under the access item with the tracker's words, as a refused completion does", async () => {
  const { source } = noCompleteTracker();
  const refusal = Object.assign(new Error("Linear answered 400: Argument Validation Error"), { status: 400 });
  const run = await doneRun({ ...source, comment: async () => { throw refusal; } });
  const outcome = run.entry(KEY).outcome;
  assert.deepEqual([outcome?.kind, outcome?.kind === "needs-human" ? outcome.escalation : undefined], ["needs-human", "access"]);
  assert.match(outcome?.kind === "needs-human" ? outcome.reason : "", new RegExp(`the result of ${KEY} could not be posted on it \\(${refusal.message}\\): ${DONE.reason}$`));
});

test("A11-491: a comment the tracker took whose response was lost is not posted again on the retry", async () => {
  const { tracker, source } = noCompleteTracker();
  let tries = 0;
  const lost: TicketSource = { ...source, comment: async (key, text) => {
    tries += 1;
    await tracker.comment!(key, text);
    if (tries === 1) throw new TypeError("fetch failed");
  } };
  const run = await doneRun(lost);
  assert.equal(run.entry(KEY).outcome, undefined, "the lost response is tried again, not ended");
  await run.tick(writeWait(1));
  assert.deepEqual([tries, tracker.comments.length], [1, 1], "the retry reads the comment already there and posts none");
  assert.deepEqual(run.entry(KEY).outcome, DONE);
});
