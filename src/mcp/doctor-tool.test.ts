// no-token: none -- the board is a fake in memory; the doctor is never run
// A11-504: doctor answers the host doctor's FAIL and WARN rows by default, every row with detail: true, and waits for the board longer than any other read
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DoctorLine } from "../ticket-mode/after-merge/observe.ts";
import type { BoardClient, ReadOptions } from "./board-client.ts";
import { CALL_MS } from "./board-client.ts";
import { DOCTOR_READ_MS, doctorTools } from "./doctor-tool.ts";
import { fakeBoard } from "./fake-board.test.support.ts";

const LINES: readonly DoctorLine[] = [
  { name: "instance", ok: true, detail: "running", fix: null },
  { name: "tracker key", ok: false, detail: "the file is missing", fix: "agent-org plugin secret tracker" },
  { name: "update lag", ok: false, detail: "2 releases behind", warning: true, fix: null },
  { name: "herdr", ok: true, detail: "running", fix: null },
];

/** `doctor` over a board whose doctor answers `lines`, and the reads it was sent with their options. */
async function call(args: Record<string, unknown>, lines: readonly DoctorLine[] = LINES) {
  const board = fakeBoard({ "GET /api/doctor": { lines } });
  const reads: { path: string; options?: ReadOptions }[] = [];
  const recording: BoardClient = { read: (path, options) => { reads.push({ path, options }); return board.read(path); }, send: board.send };
  const [tool] = doctorTools({ board: recording });
  return { ...(await tool.call(args)), reads };
}

test("the concise answer is the count, then each FAIL row and each WARN row with its fix; passing rows are left out", async () => {
  const { text, isError } = await call({});
  assert.equal(isError, undefined);
  assert.equal(text, ["4 checks: 1 FAIL, 1 WARN", "FAIL tracker key: the file is missing (fix: agent-org plugin secret tracker)", "WARN update lag: 2 releases behind"].join("\n"));
});

test("every check passing is one line", async () => {
  assert.equal((await call({}, [LINES[0], LINES[3]])).text, "all 2 checks pass");
});

test("detail: true answers every row as JSON", async () => {
  assert.deepEqual(JSON.parse((await call({ detail: true })).text), LINES);
});

test("the read waits for the doctor's own limit, longer than any other call", async () => {
  const { reads } = await call({});
  assert.deepEqual(reads, [{ path: "/api/doctor", options: { timeoutMs: DOCTOR_READ_MS } }]);
  assert.ok(DOCTOR_READ_MS > 5 * 60_000 && DOCTOR_READ_MS > CALL_MS);
});

test("a doctor that did not run answers the board's sentence as a refusal", async () => {
  const board = fakeBoard({ "GET /api/doctor": () => [503, { error: "the doctor did not run: spawn node ETIMEDOUT" }] });
  const [tool] = doctorTools({ board });
  assert.deepEqual(await tool.call({}), { text: "the doctor did not run: spawn node ETIMEDOUT", isError: true });
});
