// no-token: gh -- a state file in a temporary directory; nothing is spawned
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boardSignalsPath, loadSignals, setSignals, type BoardSignal } from "./store.ts";
import { boardSignalsRoute } from "./route.ts";
import { syncBoardSignals, type BoardSignalSourceRun } from "./sweep.ts";
import type { PoolContext } from "../pool-context.ts";
import { attentionItems } from "../../mcp/needs-attention.ts";

const FULL: BoardSignal = { kind: "tracker-full", key: null, reason: "the tracker holds 248 of its 250 issues", since: 1, act: "archive closed issues" };
const NOT_STARTING: BoardSignal = { kind: "workflow-not-starting", key: null, reason: "ci.yml ended in startup_failure 3 times", since: 2, act: "fix the workflow" };

const withDir = (body: (dir: string) => void): void => {
  const dir = mkdtempSync(join(tmpdir(), "board-signals-"));
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const withDirAsync = async (body: (dir: string) => Promise<void>): Promise<void> => {
  const dir = mkdtempSync(join(tmpdir(), "board-signals-"));
  try {
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("A11-533: no file reads as no signals, and each source replaces only its own list", () => withDir((dir) => {
  assert.deepEqual(loadSignals(dir), []);
  setSignals(dir, "workflow-startups", [NOT_STARTING]);
  setSignals(dir, "tracker-upkeep", [FULL]);
  assert.deepEqual(loadSignals(dir), [FULL, NOT_STARTING], "in the order of the sources");
  setSignals(dir, "tracker-upkeep", []);
  assert.deepEqual(loadSignals(dir), [NOT_STARTING], "an empty list clears that source alone");
}));

test("A11-533: a file that cannot be read throws, rather than saying nothing needs attention", () => withDir((dir) => {
  writeFileSync(boardSignalsPath(dir), "{ not json");
  assert.throws(() => loadSignals(dir));
  writeFileSync(boardSignalsPath(dir), JSON.stringify({ "tracker-upkeep": [{ kind: "made-up", key: null, reason: "r", since: null, act: "a" }] }));
  assert.throws(() => loadSignals(dir), /is not a record of the board's signals/);
  assert.throws(() => setSignals(dir, "workflow-startups", []), "nor is a bad file written over");
}));

test("A11-552: a signal's target is optional: a file written before the field existed reads, a string target reads, and a target that is no string is refused", () => withDir((dir) => {
  const old = { kind: "ticketless-pull", key: null, reason: "r", since: 1, act: "a" };
  const targeted = { kind: "stalled", key: "A11-1", reason: "r", since: 1, act: "a", target: "A11-1" };
  writeFileSync(boardSignalsPath(dir), JSON.stringify({ "ticketless-pulls": [old], stalls: [targeted] }));
  assert.deepEqual(loadSignals(dir), [old, targeted]);
  writeFileSync(boardSignalsPath(dir), JSON.stringify({ stalls: [{ ...targeted, target: 7 }] }));
  assert.throws(() => loadSignals(dir), /is not a record of the board's signals/);
}));

test("A11-533: GET /api/board-signals answers the board's clock and every signal; another route is not its", () => withDir((dir) => {
  setSignals(dir, "tracker-upkeep", [FULL]);
  const board = { stateDir: dir, now: () => 42 };
  assert.deepEqual(boardSignalsRoute(board, "GET", "/api/board-signals"), [200, { at: 42, signals: [FULL] }]);
  assert.equal(boardSignalsRoute(board, "POST", "/api/board-signals"), undefined);
  assert.equal(boardSignalsRoute(board, "GET", "/api/session-asks"), undefined);
}));

test("A11-533: the sweep runs the sources' stubs, which write nothing yet and never throw", async () => {
  await assert.doesNotReject(syncBoardSignals({} as PoolContext));
});

test("A11-533: the sweep runs its sources one after the other, so two sources that each take time keep both their lists, and a failed source does not stop the next", () => withDirAsync(async (dir) => {
  const order: string[] = [];
  const slowWriter = (source: "tracker-upkeep" | "workflow-startups", signal: BoardSignal): BoardSignalSourceRun => ({ name: source, sync: async () => {
    order.push(`${source} start`);
    await new Promise((done) => { setTimeout(done, 20); });
    setSignals(dir, source, [signal]);
    order.push(`${source} end`);
  } });
  const failing: BoardSignalSourceRun = { name: "broken", sync: () => Promise.reject(new Error("tracker unreachable")) };
  await syncBoardSignals({} as PoolContext, [slowWriter("tracker-upkeep", FULL), failing, slowWriter("workflow-startups", NOT_STARTING)]);
  assert.deepEqual(order, ["tracker-upkeep start", "tracker-upkeep end", "workflow-startups start", "workflow-startups end"]);
  assert.deepEqual(loadSignals(dir), [FULL, NOT_STARTING]);
}));

test("A11-542: a source this version does not know (a newer release's, before a roll back) is left unread, and the known sources are still read and written", () => withDir((dir) => {
  const newer = { kind: "made-up-later", key: null, reason: "r", since: 1, act: "a" };
  writeFileSync(boardSignalsPath(dir), JSON.stringify({ "tracker-upkeep": [FULL], "a-later-source": [newer] }));
  assert.deepEqual(loadSignals(dir), [FULL]);
  setSignals(dir, "workflow-startups", [NOT_STARTING]);
  assert.deepEqual(loadSignals(dir), [FULL, NOT_STARTING]);
}));

test("A11-542: a kind a newer board serves that this version does not know is listed last, never first", () => {
  const unknown = { kind: "made-up-later", key: null, reason: "r", since: 1, act: "a" } as unknown as BoardSignal;
  const items = attentionItems({ asks: [], queue: { entries: [], paused: false, max: 3 }, health: null, signals: [unknown, FULL] }, 10);
  assert.deepEqual(items.map(({ kind }) => kind), ["tracker-full", "made-up-later"]);
});
