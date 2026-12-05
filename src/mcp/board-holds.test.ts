// no-token: none -- the board is a fake in memory; nothing is run and no network is reached
// A11-473: `board_status` says a board-wide hold once, and "waits for a free slot" only when no slot is free; `needs_attention` lists a hold that has lasted past the watchdog's no-start window
import { test } from "node:test";
import assert from "node:assert/strict";
import { testEach } from "../lib/test-each.ts";
import type { ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import { NO_START_MS } from "../ticket-mode/watchdog.ts";
import type { BoardClient } from "./board-client.ts";
import { A11_231, A11_232, healthOf, MINUTE, NOW, queueOf } from "./board-cases.test.support.ts";
import { fakeBoard, type Routes } from "./fake-board.test.support.ts";
import { readTools } from "./read-tools.ts";

const queuedRun = (key: string): ViewEntry => ({ ticket: { key, url: `https://linear.app/a11ign/issue/${key}/x`, branch: `admin/${key.toLowerCase()}-x` }, phase: "queued", queuedAt: NOW - 30 * MINUTE });
const runningRun = (key: string): ViewEntry => ({ ...queuedRun(key), phase: "running", startedAt: NOW - 40 * MINUTE });

/** The board of 2026-12-04 at about 20:58Z: ten slots, five running, four queued. */
const QUEUED_KEYS = ["A11-601", "A11-602", "A11-603", "A11-604"];
const BOARD: readonly ViewEntry[] = [...["A11-501", "A11-502", "A11-503", "A11-504", "A11-505"].map(runningRun), ...QUEUED_KEYS.map(queuedRun)];
const LOAD_HOLD = "4 queued, and the host's load is past its 16 cores";
/** The three holds a pass of the board makes on purpose (A11-472), as `deliberateHold` words them. */
const DELIBERATE_HOLDS = [LOAD_HOLD, "4 queued, and the queue is paused", "4 queued, and the Claude allowance is spent until 2026-12-04T23:00:00.000Z"];

const toolOf = (name: string, board: BoardClient) => {
  const tool = readTools({ board, now: () => NOW }).find((each) => each.name === name);
  assert.ok(tool, name);
  return tool;
};

/** The routes of a board with `entries` on ten slots, answering `health`. */
const routesOf = (entries: readonly ViewEntry[], health: ReturnType<typeof healthOf>): Routes => ({
  "GET /api/queue": queueOf(entries, { max: 10 }), "GET /api/config": { version: "v0.364.2", max: 10 }, "GET /api/health": health, "GET /api/session-asks": { at: NOW, asks: [] }, "GET /api/board-signals": { at: NOW, signals: [] },
});

const statusOf = async (entries: readonly ViewEntry[], health: ReturnType<typeof healthOf>): Promise<string> => (await toolOf("board_status", fakeBoard(routesOf(entries, health))).call({})).text;
const attentionOf = async (entries: readonly ViewEntry[], health: ReturnType<typeof healthOf>): Promise<string> => (await toolOf("needs_attention", fakeBoard(routesOf(entries, health))).call({})).text;

/** The line of `text` for each queued run. */
const queuedLines = (text: string): string[] => text.split("\n").filter((line) => QUEUED_KEYS.some((key) => line.startsWith(`  ${key}:`)));
const occurrences = (text: string, part: string): number => text.split(part).length - 1;

testEach("board_status prints a board-wide hold once, on a Holding line with how long it has stood, and each queued line points to it", DELIBERATE_HOLDS.map((holding) => ({ name: holding, holding })), async ({ holding }) => {
  const text = await statusOf(BOARD, healthOf({ freeSlots: 5, startable: 0, holding, holdingForMs: 12 * MINUTE }));
  assert.equal(occurrences(text, holding), 1, text);
  assert.ok(text.split("\n").includes(`Holding: ${holding} (for 12 min)`), text);
  assert.deepEqual(queuedLines(text), QUEUED_KEYS.map((key) => `  ${key}: held by the board (see Holding)`));
  assert.ok(!text.includes("waits for a free slot"), "five slots are free");
});

test("the Holding line follows the Runs line, which no longer carries the hold, and says no duration when an older board serves none", async () => {
  const lines = (await statusOf(BOARD, healthOf({ freeSlots: 5, startable: 0, holding: LOAD_HOLD }))).split("\n");
  const runs = lines.findIndex((line) => line.startsWith("Runs:"));
  assert.deepEqual(lines.slice(runs, runs + 2), ["Runs: 5 running, 4 queued (0 startable)", `Holding: ${LOAD_HOLD}`]);
});

test("with no hold and no slot free, each queued line says it waits for a free slot", async () => {
  const text = await statusOf(BOARD, healthOf({ freeSlots: 0, startable: 0 }));
  assert.ok(!text.includes("Holding:"), text);
  assert.deepEqual(queuedLines(text), QUEUED_KEYS.map((key) => `  ${key}: waits for a free slot`));
});

test("with no hold and slots free, no queued line says it waits for a free slot: each waits for the board's next pass", async () => {
  const text = await statusOf(BOARD, healthOf({ freeSlots: 2, startable: 4 }));
  assert.ok(!text.includes("waits for a free slot"), text);
  assert.deepEqual(queuedLines(text), QUEUED_KEYS.map((key) => `  ${key}: waits for the board's next pass`));
});

test("with no health figures, the free slots are the queue's own and a full queue still says it waits for a free slot", async () => {
  const full: ViewEntry[] = [...Array.from({ length: 10 }, (_, n) => runningRun(`A11-7${String(n).padStart(2, "0")}`)), queuedRun("A11-601")];
  const text = (await toolOf("board_status", fakeBoard({ ...routesOf(full, healthOf()), "GET /api/health": undefined })).call({})).text;
  assert.match(text, /\n {2}A11-601: waits for a free slot$/);
});

test("a queued run with a blocker still open keeps its wait note under a hold: the note outlasts the hold", async () => {
  const text = await statusOf([A11_231, A11_232], healthOf({ freeSlots: 5, startable: 0, holding: "1 queued, and the host's load is past its 16 cores", holdingForMs: 3 * MINUTE }));
  assert.match(text, /\n {2}A11-232: Waits on A11-231, which crashed$/);
});

test("needs_attention lists a board-wide hold that has stood past the watchdog's no-start window, with its reason and since when", async () => {
  const health = healthOf({ freeSlots: 5, startable: 0, holding: LOAD_HOLD, holdingForMs: NO_START_MS + MINUTE, sinceLastStartMs: 40 * MINUTE });
  const lines = (await attentionOf(BOARD, health)).split("\n");
  assert.deepEqual(lines, ["1 item needs attention, most urgent first:",
    `- [not-starting] board: the board holds every queued run on purpose: ${LOAD_HOLD}, for 11 min (11 min) -> no board action: the board starts them once this hold ends`]);
});

test("needs_attention does not list a hold shorter than the watchdog's no-start window: that is the board working as meant", async () => {
  const health = healthOf({ freeSlots: 5, startable: 0, holding: LOAD_HOLD, holdingForMs: NO_START_MS - MINUTE, sinceLastStartMs: 40 * MINUTE });
  assert.equal(await attentionOf(BOARD, health), "Nothing needs attention.");
});

testEach("against a board older than A11-473, with no hold duration, the time since the last start stands in for it", [
  { name: "45 minutes since the last start: listed", sinceLastStartMs: 45 * MINUTE, listed: /for 45 min/ },
  { name: "no start since the board began: listed", sinceLastStartMs: null, listed: /, since the board began/ },
  { name: "5 minutes since the last start: the hold cannot be older, so not listed", sinceLastStartMs: 5 * MINUTE, listed: null },
], async ({ sinceLastStartMs, listed }) => {
  const text = await attentionOf(BOARD, healthOf({ freeSlots: 5, startable: 0, holding: LOAD_HOLD, sinceLastStartMs }));
  if (listed === null) return assert.equal(text, "Nothing needs attention.");
  assert.match(text, /^1 item needs attention/);
  assert.match(text, listed);
});

test("a paused queue that also holds is listed once, by the paused item, since when the hold began", async () => {
  const health = healthOf({ freeSlots: 5, startable: 0, holding: "4 queued, and the queue is paused", holdingForMs: 30 * MINUTE, sinceLastStartMs: 45 * MINUTE });
  const answer = await toolOf("needs_attention", fakeBoard({ ...routesOf(BOARD, health), "GET /api/queue": queueOf(BOARD, { max: 10, paused: true }) })).call({ detail: true });
  const { items } = JSON.parse(answer.text) as { items: { kind: string; reason: string; since: number | null; act: string }[] };
  assert.deepEqual(items, [{ kind: "not-starting", key: null, reason: "the board is paused with 4 queued runs", since: NOW - 30 * MINUTE, act: "unpause()" }]);
});

test("needs_attention lists no hold when nothing is queued: an update draining an idle board holds back no run", async () => {
  const health = healthOf({ freeSlots: 5, startable: 0, holding: "an update is draining, so no run starts until it has applied", holdingForMs: 25 * MINUTE, sinceLastStartMs: 40 * MINUTE });
  assert.equal(await attentionOf(BOARD.filter(({ phase }) => phase !== "queued"), health), "Nothing needs attention.");
});
