// no-token: none -- the board is a fake on 127.0.0.1, and the cap is pure; no real instance is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { boardClientOf, BoardRefusal, BoardUnreachable, PAGE_SERVICE } from "./board-client.ts";
import { capText, fitLines } from "./cap.ts";
import { serveFakeBoard } from "./fake-board.test.support.ts";

const KEY = "a".repeat(48);

test("the client sends the key and a JSON body, and answers the route's JSON", async () => {
  const board = await serveFakeBoard({ "GET /api/queue": { entries: [] }, "POST /api/paused": (body) => [200, { paused: body.paused }] }, KEY);
  try {
    await assertKeyedCallsAnswered(board);
  } finally {
    await board.close();
  }
});

test("a refusal carries the board's own sentence and status; a wrong key is the board's refusal too", async () => {
  const board = await serveFakeBoard({ "POST /api/queue/A11-1/retry": () => [409, { error: "A11-1 cannot be retried: it is running" }] }, KEY);
  try {
    await assert.rejects(boardClientOf(board.port, KEY).send("/api/queue/A11-1/retry", {}), (error: unknown) =>
      error instanceof BoardRefusal && error.status === 409 && error.message === "A11-1 cannot be retried: it is running");
    await assert.rejects(boardClientOf(board.port, "b".repeat(48)).read("/api/queue"), /^Error: this server answers only to its key$/);
  } finally {
    await board.close();
  }
});

test("a board that is not running is unreachable, with its address and what to check", async () => {
  await assert.rejects(boardClientOf(1, KEY).read("/api/queue"), (error: unknown) =>
    error instanceof BoardUnreachable && /^the board at http:\/\/127\.0\.0\.1:1 is not answering \(.+\): is agent-org ticket:serve running\?$/.test(error.message));
});

test("A11-480: a page client that is not answering names the page and the command that runs it, not the board's", async () => {
  await assert.rejects(boardClientOf(1, KEY, { service: PAGE_SERVICE }).send("/api/pair-code", {}), (error: unknown) =>
    error instanceof BoardUnreachable && /^the board's page at http:\/\/127\.0\.0\.1:1 is not answering \(.+\): is agent-org ticket:ui running\?$/.test(error.message));
});

test("capText cuts on a character boundary and says what it cut; fitLines keeps the newest lines when asked", () => {
  const cut = capText("é".repeat(100), 60);
  assert.ok(Buffer.byteLength(cut) <= 60);
  assert.match(cut, /^é+\n\[cut: 200 bytes, shown up to 60\]$/);
  assert.equal(capText("short", 60), "short");
  const lines = Array.from({ length: 50 }, (_, n) => `line ${n}`);
  const oldest = fitLines("head", lines, 120);
  assert.match(oldest, /^head\nline 0\n.*\nand \d+ more: call again with detail: true for all of them$/s);
  const newest = fitLines("head", lines, 120, { fromEnd: true });
  assert.match(newest, /^head\nand \d+ more: call again with detail: true for all of them\n.*line 49$/s);
});

/** A read and a write of `board` answer its JSON, and it saw both with their bodies. */
async function assertKeyedCallsAnswered(board: Awaited<ReturnType<typeof serveFakeBoard>>): Promise<void> {
  const client = boardClientOf(board.port, KEY);
  assert.deepEqual(await client.read("/api/queue"), { entries: [] });
  assert.deepEqual(await client.send("/api/paused", { paused: true }), { paused: true });
  assert.deepEqual(board.calls.map(({ method, path, body }) => ({ method, path, body })), [{ method: "GET", path: "/api/queue", body: {} }, { method: "POST", path: "/api/paused", body: { paused: true } }]);
}
