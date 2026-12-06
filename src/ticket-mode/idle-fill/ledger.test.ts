import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { fileLedger, queuedToday, withQueued } from "./ledger.ts";
import { idleFillQueueView } from "./figures.ts";
import { idleFillText } from "../board-view/idle-fill-text.ts";

const NOON = Date.UTC(2026, 11, 6, 12);
const DAY = 24 * 60 * 60_000;

test("A11-559: the count is the keys of today's ledger, and a ledger of an earlier day counts 0", () => {
  const ledger = { day: "2026-12-06", keys: ["A11-1", "A11-2"] };
  assert.equal(queuedToday(ledger, NOON), 2);
  assert.equal(queuedToday(ledger, NOON + DAY), 0);
  assert.equal(queuedToday({ day: "", keys: [] }, NOON), 0);
});

test("A11-559: queuing adds to today's keys and starts again on a new UTC day", () => {
  const ledger = { day: "2026-12-06", keys: ["A11-1"] };
  assert.deepEqual(withQueued(ledger, { keys: ["A11-2"], now: NOON }), { day: "2026-12-06", keys: ["A11-1", "A11-2"] });
  assert.deepEqual(withQueued(ledger, { keys: ["A11-3"], now: NOON + DAY }), { day: "2026-12-07", keys: ["A11-3"] });
});

test("A11-559: the file ledger is empty with no file, keeps what it is given, and refuses a file that is not a ledger rather than reading it as empty", () => {
  const dir = tmpDir("idle-fill-");
  const store = fileLedger(dir);
  assert.deepEqual(store.read(), { day: "", keys: [] });
  store.write({ day: "2026-12-06", keys: ["A11-1"] });
  assert.deepEqual(fileLedger(dir).read(), { day: "2026-12-06", keys: ["A11-1"] });
  assert.equal(existsSync(join(dir, "idle-fill.json.next")), false);
  writeFileSync(join(dir, "idle-fill.json"), '{"day":"2026-12-06","keys":[1]}');
  assert.throws(() => store.read(), /is not the idle fill's ledger/);
  writeFileSync(join(dir, "idle-fill.json"), "{ not json");
  assert.throws(() => store.read());
  assert.match(readFileSync(join(dir, "idle-fill.json"), "utf8"), /not json/, "and leaves the file as it was");
});

test("A11-559: the queue view carries the count and the cap, and nothing at all when the ledger cannot be read", () => {
  const dir = tmpDir("idle-fill-view-");
  const settings = { stateDir: dir, idleFill: { enabled: true, perDay: 10 } };
  assert.deepEqual(idleFillQueueView(settings, NOON), { idleFill: { on: true, count: 0, cap: 10 } });
  writeFileSync(join(dir, "idle-fill.json"), "{ not json");
  assert.deepEqual(idleFillQueueView(settings, NOON), {});
});

test("A11-559: the idle fill is worded as off, as the cap reached, or as its count of the day", () => {
  assert.equal(idleFillText({ on: false, count: 3, cap: 10 }), "Idle fill: off");
  assert.equal(idleFillText({ on: true, count: 10, cap: 10 }), "Idle fill: cap reached");
  assert.equal(idleFillText({ on: true, count: 11, cap: 10 }), "Idle fill: cap reached");
  assert.equal(idleFillText({ on: true, count: 3, cap: 10 }), "Idle fill: 3 of 10 today");
});
