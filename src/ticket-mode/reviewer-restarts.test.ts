// no-token: none -- pure, and one memory file in a temporary directory
/**
 * A11-519: the reviewer restarts the board counts per head over the last hour. A restart is a fresh reviewer for a head (A11-459) or its retry (A11-485), never a first review or a re-review.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { noReviewerMemory, readReviewerMemory, writeReviewerMemory } from "./reviewer-port.ts";
import { recordStart, RESTART_WINDOW_MS, reviewerRestartFigures, type ReviewerStart } from "./reviewer-restarts.ts";

const HOUR = RESTART_WINDOW_MS;
const FIRST_HEAD = "https://github.com/a11ign/agent-org/pull/1@aaaa";
const SECOND_HEAD = "https://github.com/a11ign/agent-org/pull/2@bbbb";

test("the window is the last hour: a start an hour old or older is not counted", () => {
  const starts: ReviewerStart[] = [{ key: FIRST_HEAD, at: 0, restart: true }, { key: FIRST_HEAD, at: 1, restart: true }, { key: SECOND_HEAD, at: HOUR, restart: false }];
  assert.deepEqual(reviewerRestartFigures(starts, HOUR), { starts: 2, restarts: 1, heads: [{ key: FIRST_HEAD, restarts: 1 }] });
  assert.deepEqual(reviewerRestartFigures(starts, HOUR + 1), { starts: 1, restarts: 0, heads: [] });
});

test("heads are ranked by their restarts, most first, and a first review or a re-review is not a restart", () => {
  const starts: ReviewerStart[] = [{ key: FIRST_HEAD, at: 10, restart: false }, { key: FIRST_HEAD, at: 20, restart: true }, { key: SECOND_HEAD, at: 30, restart: false }, { key: SECOND_HEAD, at: 40, restart: true },
    { key: SECOND_HEAD, at: 50, restart: true }, { key: SECOND_HEAD, at: 60, restart: false }];
  assert.deepEqual(reviewerRestartFigures(starts, 100), { starts: 6, restarts: 3, heads: [{ key: SECOND_HEAD, restarts: 2 }, { key: FIRST_HEAD, restarts: 1 }] });
});

test("recording a start drops, in place, the starts the window has passed, so the record holds an hour at most", () => {
  const starts: ReviewerStart[] = [{ key: FIRST_HEAD, at: 0, restart: true }, { key: FIRST_HEAD, at: 10, restart: false }];
  recordStart(starts, { key: SECOND_HEAD, at: HOUR + 5, restart: true });
  assert.deepEqual(starts, [{ key: FIRST_HEAD, at: 10, restart: false }, { key: SECOND_HEAD, at: HOUR + 5, restart: true }]);
});

test("the starts round-trip through the reviewer memory file, a file with none reads as none, and a malformed start is left out", () => {
  const path = join(tmpDir("reviewer-restarts-"), "reviewers.json");
  const starts: ReviewerStart[] = [{ key: FIRST_HEAD, at: 5, restart: false }, { key: FIRST_HEAD, at: 6, restart: true }];
  writeReviewerMemory(path, { ...noReviewerMemory(), starts });
  assert.deepEqual(readReviewerMemory(path), { memory: { ...noReviewerMemory(), starts }, unreadable: false });
  writeReviewerMemory(path, noReviewerMemory());
  assert.deepEqual(readReviewerMemory(path), { memory: noReviewerMemory(), unreadable: false }, "a file from before A11-519, with no starts, reads as none");
  writeFileSync(path, JSON.stringify({ heads: {}, started: [], resumed: [], starts: [{ key: FIRST_HEAD, at: 7, restart: true }, { key: FIRST_HEAD, at: "soon", restart: true }, null] }));
  assert.deepEqual(readReviewerMemory(path).memory.starts, [{ key: FIRST_HEAD, at: 7, restart: true }]);
});
