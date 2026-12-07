// no-token: none -- the board is a fake, in memory or on 127.0.0.1, and the pane is a recorded one in `src/ticket-mode/fixtures/pane/`; no herdr, instance or network is reached
// A11-479: pane reads the end of a run's terminal through the board, with its status and the prompt it shows, concise within 2 KB by default, read only
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import { type PaneFixture, paneFixture, PRIVATE_ADDRESS } from "../ticket-mode/fixtures/pane/pane-fixtures.ts";
import { mcpRoutes } from "../ticket-mode/mcp-routes.ts";
import type { PaneRead } from "../ticket-mode/pane-route.ts";
import type { PaneTail } from "../ticket-mode/pool-pane-read.ts";
import { queueOf } from "./board-cases.test.support.ts";
import { boardClientOf } from "./board-client.ts";
import { CONCISE_BYTES, DETAIL_BYTES } from "./cap.ts";
import { fakeBoard, type Routes, serveFakeBoard } from "./fake-board.test.support.ts";
import { paneTools } from "./pane-tool.ts";
import { boardTools } from "./server.ts";

const KEY = "k".repeat(48);
const NOW = Date.parse("2026-12-04T21:01:10Z");

/** A11-467 as the list sends it on 2026-12-04: running, sitting on the folder-trust prompt, which the pool read and marked as waiting on a person. */
const A11_467: ViewEntry = { ticket: { key: "A11-467", url: "u", branch: "b" }, phase: "running", startedAt: NOW - 3_600_000, workspace: "w7", pane: "w7-1", waiting: true,
  prompt: "Claude Code is asking to trust /home/agent/.local/state/agent-org/tickets/A11-467: answer it in the terminal" };
const QUEUE = queueOf([A11_467]);

const tailOf = (fixture: PaneFixture): PaneTail => ({ key: "A11-467", phase: "running", workspace: "w7", pane: "w7-1", text: paneFixture(fixture) });

/** `pane` refuses this `lines` value, having sent the board nothing. */
async function assertLinesRefusedUnread(lines: unknown): Promise<void> {
  const refused = await call({ key: "A11-467", lines });
  assert.equal(refused.isError, true, String(lines));
  assert.deepEqual(refused.calls, []);
}

/** `pane` over a fake board whose pool reads `fixture`, and the paths it was sent. */
async function call(args: Record<string, unknown>, fixture: PaneFixture | null = "trust") {
  const routes = new Proxy({} as Routes, {
    get: (_target, name) => {
      const route = String(name);
      if (route === "GET /api/queue") return QUEUE;
      if (route.startsWith("GET /api/pane?")) return () => paneAnswer(route.slice(4), async () => (fixture === null ? null : tailOf(fixture)));
      return undefined;
    },
  });
  const board = fakeBoard(routes);
  const [tool] = paneTools({ board, now: () => NOW });
  return { ...(await tool.call(args)), calls: board.calls };
}

/** The board's own `/api/pane` answer over `tail`, as `mcpRoutes` serves it. */
async function paneAnswer(path: string, tail: (key: string, lines: number) => Promise<PaneTail | null>): Promise<readonly [number, unknown]> {
  const [bare, query = ""] = path.split("?");
  return (await mcpRoutes({ source: {} as never, now: () => NOW, codeHost: {} as never, repositories: async () => [], pane: tail }, "GET", bare, {}, new URLSearchParams(query)))
    ?? [404, { error: "no route" }];
}

test("pane {key} goes MCP to HTTP to the board's route to the pool's read, and answers the run's status, its pane, the trust prompt and the newest lines", async () => {
  const path = "/api/pane?key=A11-467&lines=40";
  const served = await serveFakeBoard({ [`GET ${path}`]: () => paneAnswer(path, async () => tailOf("trust")), "GET /api/queue": QUEUE }, KEY);
  try {
    await assertTrustPromptAnswered(served);
  } finally {
    await served.close();
  }
});

test("the leak pane says what was redacted, and the address is not in the answer", async () => {
  const { text } = await call({ key: "A11-467" }, "working-with-lan-address");
  assert.ok(!text.includes(PRIVATE_ADDRESS));
  assert.match(text, /^1 redacted \(private LAN IPv4 address\)$/m);
  assert.match(text, /\[redacted: private LAN IPv4 address\]:8765/);
});

test("lines is sent to the board, and a count outside 1 to 200 is refused before anything is read", async () => {
  const { calls } = await call({ key: "A11-467", lines: 120 }, "idle");
  assert.ok(calls.some(({ path }) => path === "/api/pane?key=A11-467&lines=120"));
  for (const lines of [0, 201, 2.5, "40"]) await assertLinesRefusedUnread(lines);
});

test("the concise answer keeps within 2 KB by dropping the oldest lines first, and says how many it dropped", async () => {
  const long = Array.from({ length: 200 }, (_, n) => `line ${n} ${"x".repeat(60)}`).join("\n");
  const routes: Routes = { "GET /api/queue": QUEUE,
    "GET /api/pane?key=A11-467&lines=200": () => paneAnswer("/api/pane?key=A11-467&lines=200", async () => ({ ...tailOf("idle"), text: long })) };
  const [tool] = paneTools({ board: fakeBoard(routes), now: () => NOW });
  const { text } = await tool.call({ key: "A11-467", lines: 200 });
  assert.ok(Buffer.byteLength(text, "utf8") <= CONCISE_BYTES, `${Buffer.byteLength(text, "utf8")} bytes`);
  assert.match(text.split("\n")[1], /^and \d+ more: call again with detail: true for all of them$/);
  assert.match(text.split("\n").at(-1) ?? "", /^line 199 x+$/);
});

test("detail: true answers the read as JSON within 200 KB, its lines under textLines, with the status", async () => {
  const { text } = await call({ key: "A11-467", detail: true }, "trust");
  assert.ok(Buffer.byteLength(text, "utf8") <= DETAIL_BYTES);
  const read = JSON.parse(text) as Omit<PaneRead, "text"> & { status: string; textLines: string[] };
  assert.equal(read.status, "needs-you");
  assert.equal(read.prompt?.kind, "trust");
  assert.equal(read.textLines.at(-1), " Enter to confirm · Esc to exit");
  assert.equal("text" in read, false);
});

test("an unknown key's 404 reads as a sentence, and a run with no pane says why", async () => {
  const unknown = await call({ key: "A11-999" }, null);
  assert.deepEqual([unknown.text, unknown.isError], ["A11-999 has no run on the board", true]);
  const routes: Routes = { "GET /api/queue": queueOf([]),
    "GET /api/pane?key=A11-500&lines=40": () => paneAnswer("/api/pane?key=A11-500&lines=40",
      async () => ({ key: "A11-500", phase: "queued", workspace: null, pane: null, text: null, why: "A11-500 is queued: its run has no terminal yet" })) };
  const [tool] = paneTools({ board: fakeBoard(routes), now: () => NOW });
  assert.deepEqual(await tool.call({ key: "A11-500" }), { text: "A11-500: queued, no workspace; no line, read at 21:01:10Z: A11-500 is queued: its run has no terminal yet." });
});

test("pane is read-only", () => {
  const [tool] = paneTools({ board: fakeBoard({}), now: () => NOW });
  assert.deepEqual([tool.name, tool.annotations?.readOnlyHint, tool.annotations?.openWorldHint], ["pane", true, false]);
});

/** `pane {key: "A11-467"}` over `served` answers the run's status, its pane, the trust prompt and the newest lines. */
async function assertTrustPromptAnswered(served: Awaited<ReturnType<typeof serveFakeBoard>>): Promise<void> {
  const tool = boardTools(boardClientOf(served.port, KEY), () => NOW).find(({ name }) => name === "pane")!;
  const { text } = await tool.call({ key: "A11-467" });
  const lines = text.split("\n");
  assert.equal(lines[0], "A11-467: needs-you, pane w7-1 in workspace w7; last 19 lines, newest last, read at 21:01:10Z:");
  assert.equal(lines[1], "Prompt (trust): Claude Code is asking to trust /home/agent/.local/state/agent-org/tickets/A11-467: answer it in the terminal. No tool answers it: a person does, in the run's terminal.");
  assert.equal(lines.at(-1), " Enter to confirm · Esc to exit");
  assert.ok(Buffer.byteLength(text, "utf8") <= CONCISE_BYTES);
  assert.deepEqual(served.calls.map(({ path: sent }) => sent).sort(), ["/api/pane?key=A11-467&lines=40", "/api/queue"]);
}
