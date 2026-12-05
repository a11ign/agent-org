// no-token: none -- the board and the page are fakes, in memory or on 127.0.0.1; no instance, exposure or network is reached
// A11-480: pair_code asks the board for its page's address, then the page for a code, and answers the code, its minutes and the page it is for; no address, no code
import assert from "node:assert/strict";
import { test } from "node:test";
import { mcpRoutes } from "../ticket-mode/mcp-routes.ts";
import type { PageAddress } from "../ticket-mode/page-address-route.ts";
import { boardClientOf, PAGE_SERVICE } from "./board-client.ts";
import { CONCISE_BYTES } from "./cap.ts";
import { fakeBoard, type Routes, serveFakeBoard } from "./fake-board.test.support.ts";
import { pairTools } from "./pair-tool.ts";
import { boardTools } from "./server.ts";

const KEY = "k".repeat(48);
const NOW = Date.parse("2026-12-05T04:00:00Z");
const PAGE = "https://agents.tail1234.ts.net:9443/";
const MINTED = { code: "483920", minutes: 10 };

/** The board's own `/api/page-address` answer of `address`, as `mcpRoutes` serves it. */
const addressRoute = (address: PageAddress): Routes[string] => async () =>
  (await mcpRoutes({ source: {} as never, now: () => NOW, codeHost: {} as never, repositories: async () => [], pageAddress: async () => address }, "GET", "/api/page-address", {})) ?? [404, { error: "no route" }];

/** `pair_code` over a board that names `address` and a page on a real socket that mints {@link MINTED} for the key, or answers `mint`; the calls each was sent. */
async function call(args: Record<string, unknown>, address: PageAddress, mint: Routes[string] = MINTED) {
  const board = fakeBoard({ "GET /api/page-address": addressRoute(address) });
  const page = await serveFakeBoard({ "POST /api/pair-code": mint }, KEY);
  try {
    const [tool] = pairTools({ board, page: boardClientOf(page.port, KEY, { service: PAGE_SERVICE }), now: () => NOW });
    return { ...(await tool.call(args)), boardCalls: board.calls, pageCalls: page.calls };
  } finally {
    await page.close();
  }
}

test("pair_code answers the code, its minutes and the tailnet page it is for, from the board's address route and the page's own pair-code route with the key", async () => {
  const { text, isError, boardCalls, pageCalls } = await call({}, { page: PAGE, reach: "tailnet" });
  assert.equal(isError, undefined);
  assert.equal(text, [
    "483920",
    `Type it into ${PAGE} within 10 minutes. It works once, on this board only.`,
    "A code typed into another board's page is refused there.",
  ].join("\n"));
  assert.ok(Buffer.byteLength(text, "utf8") <= CONCISE_BYTES);
  assert.deepEqual(boardCalls, [{ method: "GET", path: "/api/page-address" }]);
  assert.deepEqual(pageCalls.map(({ method, path }) => `${method} ${path}`), ["POST /api/pair-code"], "the page answered only because the key was sent");
});

test("pair_code with detail answers the code, minutes, page, reach and when it expires as JSON", async () => {
  const { text } = await call({ detail: true }, { page: PAGE, reach: "tailnet" });
  assert.deepEqual(JSON.parse(text), { code: "483920", minutes: 10, page: PAGE, reach: "tailnet", expiresAt: "2026-12-05T04:10:00.000Z" });
});

test("a board served only on loopback answers its loopback page, and says so", async () => {
  const { text } = await call({}, { page: "http://127.0.0.1:4748/", reach: "loopback" });
  assert.equal(text.split("\n")[1], "Type it into the board's page, which is served only on this machine's loopback, http://127.0.0.1:4748/, within 10 minutes. It works once, on this board only.");
});

test("a board that cannot name its page is refused with the board's why, and no code is minted", async () => {
  const why = "the exposure serves the board's page but cannot name this machine (is it running?): run agent-org doctor";
  const { text, isError, pageCalls } = await call({}, { page: null, reach: "tailnet", why });
  assert.equal(isError, true);
  assert.equal(text, `no code was made: ${why}`);
  assert.deepEqual(pageCalls, [], "no POST /api/pair-code was sent");
});

test("a page that refuses answers its own sentence", async () => {
  const refusal = "a pairing code is made with the board key: run agent-org ticket:pair";
  const { text, isError } = await call({}, { page: PAGE, reach: "tailnet" }, () => [403, { error: refusal }]);
  assert.equal(isError, true);
  assert.equal(text, refusal);
});

test("a page that is not running is unreachable, and the sentence names its port and the command that runs it", async () => {
  const board = fakeBoard({ "GET /api/page-address": addressRoute({ page: PAGE, reach: "tailnet" }) });
  const [tool] = pairTools({ board, page: boardClientOf(1, KEY, { service: PAGE_SERVICE }), now: () => NOW });
  const { text, isError } = await tool.call({});
  assert.equal(isError, true);
  assert.match(text, /^the board's page at http:\/\/127\.0\.0\.1:1 is not answering \(.+\): is agent-org ticket:ui running\?$/);
});

test("boardTools hands pair_code the page client it is given, and a caller that gives none is refused, minting nothing", async () => {
  const board = fakeBoard({ "GET /api/page-address": addressRoute({ page: PAGE, reach: "tailnet" }) });
  const page = fakeBoard({ "POST /api/pair-code": MINTED });
  const tool = (given?: typeof page) => boardTools(board, () => NOW, given).find(({ name }) => name === "pair_code")!;
  assert.match((await tool(page).call({})).text, /^483920\n/);
  assert.deepEqual(page.calls, [{ method: "POST", path: "/api/pair-code", body: {} }]);
  const unpaged = await tool().call({});
  assert.equal(unpaged.isError, true);
  assert.equal(unpaged.text, "this server was given no client of the board's page");
});
