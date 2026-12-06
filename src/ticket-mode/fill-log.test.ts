import { test } from "node:test";
import assert from "node:assert/strict";
import { FillLog } from "./fill-log.ts";
import { newFillState } from "./health-figures.ts";

test("a new log remembers nothing: no pass, no start, no hold, not stopping", () => {
  const log = new FillLog();
  assert.deepEqual(log.read(), newFillState());
  assert.equal(log.isStopping(), false);
  assert.equal(log.holdReason(), null);
});

test("a completed pass clears the early return an earlier pass recorded", () => {
  const log = new FillLog();
  log.gaveUp("tracker unreachable", 100);
  assert.deepEqual(log.read().early, { reason: "tracker unreachable", at: 100 });
  log.completed(200);
  assert.equal(log.read().completedAt, 200);
  assert.equal(log.read().early, null);
});

test("a hold keeps when it began while one reason follows another, and ends when the reason goes (A11-473)", () => {
  const log = new FillLog();
  log.holds("queue paused", () => 100);
  log.holds("host loaded", () => 300);
  assert.equal(log.holdReason(), "host loaded");
  assert.equal(log.read().holdingSince, 100);
  log.holds(null, () => 400);
  assert.equal(log.holdReason(), null);
  assert.equal(log.read().holdingSince, null);
  log.holds("allowance spent", () => 500);
  assert.equal(log.read().holdingSince, 500);
});

test("the clock is read only when a hold begins, not while one goes on or when none holds", () => {
  const log = new FillLog();
  let reads = 0;
  const clock = () => { reads += 1; return 100; };
  log.holds(null, clock);
  log.holds("queue paused", clock);
  log.holds("host loaded", clock);
  assert.equal(reads, 1);
});

test("the held runs, the latest start and a stop are each remembered", () => {
  const log = new FillLog();
  log.held([{ key: "A-1", reason: "blockers unread" }]);
  log.started(700);
  log.stop();
  assert.deepEqual(log.read().held, [{ key: "A-1", reason: "blockers unread" }]);
  assert.equal(log.read().lastStartAt, 700);
  assert.equal(log.isStopping(), true);
});

test("what read gives is a copy: a later report does not change it", () => {
  const log = new FillLog();
  const before = log.read();
  log.started(700);
  assert.equal(before.lastStartAt, null);
});
