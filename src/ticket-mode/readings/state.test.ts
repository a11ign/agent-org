import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { ACT, loadReadings, PERIODS_KEPT, readingsStatePath, recordReading, type ReadingsRecord, repeatedMisses, saveReadings, LATE_GRACE_DAYS, STALE_AFTER_CADENCES } from "./state.ts";
import { PASS_RATE, QUEUE_FAILURES, readingOf } from "./reading.test.support.ts";

const WEEK = 7 * 86_400_000;
const DAY = 86_400_000;
/** The record after the sweep sees these `readings`, in this order. */
const seen = (...readings: Parameters<typeof recordReading>[1][]): ReadingsRecord => readings.reduce(recordReading, {} as ReadingsRecord);
/** The day after the later period starts: the board reads the Monday the week's reading is published. */
const NOW = Date.parse("2026-12-08T09:00:00Z");

test("A11-548: a target missed in two consecutive periods is exactly one target-missed signal, naming both readings and the target", () => {
  const record = seen(readingOf("2026-11-23", [{ ...PASS_RATE, value: "70%" }]), readingOf("2026-11-30", [PASS_RATE]));
  assert.deepEqual(repeatedMisses(record, NOW), [{
    kind: "target-missed", key: null, since: Date.parse("2026-11-30"), act: ACT,
    reason: "acme/app: First-run pass rate missed two readings running: 70% (2026-11-23), 72% (2026-11-30); target at least 80%",
  }]);
  assert.equal(ACT, "no board action: a target the chairman set; the reading is in the announcements channel");
});

test("A11-548: one period, a target met in the later period, and a target missed only in the earlier one give no signal", () => {
  assert.deepEqual(repeatedMisses(seen(readingOf("2026-11-30")), NOW), [], "one period is not two running");
  assert.deepEqual(repeatedMisses(seen(readingOf("2026-11-23"), readingOf("2026-11-30", [])), NOW), [], "met in the later period");
  assert.deepEqual(repeatedMisses(seen(readingOf("2026-11-23", []), readingOf("2026-11-30")), NOW), [], "missed only in the later period");
  assert.deepEqual(repeatedMisses(seen(readingOf("2026-11-23", [PASS_RATE]), readingOf("2026-11-30", [QUEUE_FAILURES])), NOW), [], "a different target is not the same miss");
  assert.deepEqual(repeatedMisses({}, NOW), []);
});

test("A11-548: a period the board did not see breaks the run: a gap of two cadences gives none, and the next miss starts counting again", () => {
  const gapped = seen(readingOf("2026-11-16"), readingOf("2026-11-30"));
  assert.deepEqual(repeatedMisses(gapped, NOW), [], "P and P minus two weeks are not consecutive");
  const resumed = recordReading(gapped, readingOf("2026-12-07"));
  assert.equal(repeatedMisses(resumed, Date.parse("2026-12-08T09:00:00Z")).length, 1, "the two newest periods are one cadence apart again");
  assert.deepEqual(repeatedMisses(seen(readingOf("2026-11-30"), readingOf("2026-12-02")), NOW), [], "two periods closer than a cadence are not consecutive either");
});

test("A11-548: a met target clears the signal at the next reading, since the list is what the record holds now", () => {
  const twice = seen(readingOf("2026-11-23"), readingOf("2026-11-30"));
  assert.equal(repeatedMisses(twice, NOW).length, 1);
  const met = recordReading(twice, readingOf("2026-12-07", []));
  assert.deepEqual(repeatedMisses(met, Date.parse("2026-12-08T09:00:00Z")), []);
  const missedAgain = recordReading(met, readingOf("2026-12-14"));
  assert.deepEqual(repeatedMisses(missedAgain, Date.parse("2026-12-15T09:00:00Z")), [], "after a met period one miss is one miss");
});

test("A11-548: three periods missing the same target give one signal, from the last two", () => {
  const record = seen(readingOf("2026-11-16", [{ ...PASS_RATE, value: "60%" }]), readingOf("2026-11-23", [{ ...PASS_RATE, value: "70%" }]), readingOf("2026-11-30"));
  const signals = repeatedMisses(record, NOW);
  assert.equal(signals.length, 1);
  assert.match(signals[0].reason, /70% \(2026-11-23\), 72% \(2026-11-30\)/);
});

test("A11-548: two targets missed in both periods are two signals, one for each, and the reading's name orders readings", () => {
  const both = [PASS_RATE, QUEUE_FAILURES];
  const record = seen(readingOf("2026-11-23", both), readingOf("2026-11-30", both), readingOf("2026-11-23", [PASS_RATE], { name: "token-cost" }), readingOf("2026-11-30", [PASS_RATE], { name: "token-cost" }));
  assert.equal(repeatedMisses(record, NOW).length, 3);
});

test("A11-548: a reading of the same period seen again replaces what was kept of it, and one of an earlier period is left out", () => {
  const first = seen(readingOf("2026-11-23"), readingOf("2026-11-30", [QUEUE_FAILURES]));
  const rerun = recordReading(first, readingOf("2026-11-30", [PASS_RATE]));
  assert.deepEqual(rerun["ci-health"].map((each) => each.period), ["2026-11-23", "2026-11-30"]);
  assert.equal(repeatedMisses(rerun, NOW).length, 1, "the second slot's reading of the week is the one kept");
  assert.equal(recordReading(rerun, readingOf("2026-11-09")), rerun, "an earlier period changes nothing");
  assert.equal(recordReading(rerun, readingOf("2026-11-30", [PASS_RATE]))["ci-health"].length, PERIODS_KEPT);
});

test("A11-548: a week with no reading breaks the run: the signal stands until the next period ends with no reading and its day of grace, and is then dropped", () => {
  const record = seen(readingOf("2026-11-23"), readingOf("2026-11-30"));
  const next = Date.parse("2026-11-30") + WEEK;
  assert.equal(repeatedMisses(record, next).length, 1, "the next period has begun: its reading may still come");
  const edge = Date.parse("2026-11-30") + STALE_AFTER_CADENCES * WEEK + LATE_GRACE_DAYS * DAY;
  assert.equal(repeatedMisses(record, edge).length, 1, "at the edge of the grace it stands");
  assert.deepEqual(repeatedMisses(record, edge + 1), [], "a period ended with no reading, so no signal is kept for the one before");
  const resumed = recordReading(record, readingOf("2026-12-14"));
  assert.deepEqual(repeatedMisses(resumed, Date.parse("2026-12-14")), [], "a reading after the gap starts counting again from one");
});

test("A11-548: the record is written whole and read back, a missing file is no record, and one that is not a record throws", () => {
  const dir = tmpDir("readings-state-");
  assert.deepEqual(loadReadings(dir), {});
  const record = seen(readingOf("2026-11-23"), readingOf("2026-11-30"));
  saveReadings(dir, record);
  assert.deepEqual(loadReadings(dir), record);
  for (const bad of ["not json", "[]", JSON.stringify({ "ci-health": [{ period: "2026-13-01", cadenceDays: 7, misses: [] }] }), JSON.stringify({ x: [{ period: "2026-11-30", cadenceDays: 7, misses: [{ id: "a" }] }] })]) {
    writeFileSync(readingsStatePath(dir), bad);
    assert.throws(() => loadReadings(dir));
  }
});
