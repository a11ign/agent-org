/**
 * no-token: none -- the ledger is a file in a temporary directory; nothing is run and no network is reached
 * A11-555: the operator's ledger keeps 14 days, counts the UTC day's runs, and refuses a file it cannot read.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { EMPTY_LEDGER, KEEP_DAYS, lastRunAt, ledgerPath, loadLedger, type RunRecord, runsOnDay, saveLedger, withRun } from "./ledger.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const stateDir = (): string => { const dir = mkdtempSync(join(tmpdir(), "operator-ledger-")); dirs.push(dir); return dir; };

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 6, 12);
const run = (at: number, over: Partial<RunRecord> = {}): RunRecord => ({ at, model: "haiku", offered: [], routed: [], actions: [], refused: [], state: "ok", costUsd: 0.01, ...over });

test("an absent file is an empty ledger, and a saved one reads back", () => {
  const dir = stateDir();
  assert.deepEqual(loadLedger(dir), EMPTY_LEDGER);
  saveLedger(dir, withRun(EMPTY_LEDGER, run(NOW)), NOW);
  assert.deepEqual(loadLedger(dir), { runs: [run(NOW)] });
});

test("a save drops the runs older than 14 days and keeps the rest", () => {
  const dir = stateDir();
  saveLedger(dir, { runs: [run(NOW - (KEEP_DAYS + 1) * DAY), run(NOW - (KEEP_DAYS - 1) * DAY), run(NOW)] }, NOW);
  assert.deepEqual(loadLedger(dir).runs.map(({ at }) => at), [NOW - (KEEP_DAYS - 1) * DAY, NOW]);
});

test("a file that cannot be read throws, rather than reading as empty and losing the day's count", () => {
  const dir = stateDir();
  writeFileSync(ledgerPath(dir), "{ not json");
  assert.throws(() => loadLedger(dir));
  writeFileSync(ledgerPath(dir), JSON.stringify({ runs: "none" }));
  assert.throws(() => loadLedger(dir), /is not the operator's ledger/);
});

test("the day's runs are those that started on the UTC day, and a run of the same start replaces its record", () => {
  const ledger = { runs: [run(Date.UTC(2026, 11, 5, 23, 59)), run(Date.UTC(2026, 11, 6, 0, 1)), run(Date.UTC(2026, 11, 6, 9))] };
  assert.equal(runsOnDay(ledger, NOW), 2);
  assert.equal(lastRunAt(ledger), Date.UTC(2026, 11, 6, 9));
  assert.equal(lastRunAt(EMPTY_LEDGER), null);
  const replaced = withRun({ runs: [run(NOW, { state: "asking" })] }, run(NOW, { state: "ok" }));
  assert.deepEqual(replaced.runs.map(({ state }) => state), ["ok"]);
});
