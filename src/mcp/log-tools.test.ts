// no-token: none -- the board is a fake, in memory or on 127.0.0.1, and its log is the recorded journal in `src/ticket-mode/fixtures/board-log/`; no journalctl, instance or network is reached
// A11-478: board_log reads the board's own log lines through the board, concise within 2 KB by default, the oldest dropped first
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { BoardLogLine, BoardLogRead, LogDeps } from "../ticket-mode/board-log.ts";
import { readBoardLog } from "../ticket-mode/board-log.ts";
import { mcpRoutes } from "../ticket-mode/mcp-routes.ts";
import { boardClientOf } from "./board-client.ts";
import { CONCISE_BYTES } from "./cap.ts";
import { fakeBoard, type Routes, serveFakeBoard } from "./fake-board.test.support.ts";
import { logTools } from "./log-tools.ts";
import { boardTools } from "./server.ts";

const KEY = "k".repeat(48);
/** Just after the recorded window: the fill reason of 20:58:24Z is in the last hour. */
const NOW = Date.parse("2026-12-04T21:01:10Z");
const HOUR = 3_600_000;
const SOURCE = "journalctl --user -u agent-org-instance.service -u agent-org-watchdog.service --since @1796414470";

/** The recorded journal of 2026-12-04, as `journalctl` would answer it on a systemd host. */
const RECORDED: LogDeps = {
  platform: "linux", home: "/home/user", env: {}, read: () => null,
  journal: async () => readFileSync(new URL("../ticket-mode/fixtures/board-log/journal.jsonl", import.meta.url), "utf8"),
};

const line = (at: number, text: string, kinds: BoardLogLine["kinds"] = []): BoardLogLine => ({ at, unit: "instance", kinds, text });

/** `board_log` over a fake board that answers `read` for any since and kind, and the paths it was sent. */
async function call(args: Record<string, unknown>, read: BoardLogRead | [number, unknown]) {
  const answer = Array.isArray(read) ? () => read : read;
  const routes = new Proxy({} as Routes, { get: (_target, name) => (String(name).startsWith("GET /api/board-log?") ? answer : undefined) });
  const board = fakeBoard(routes);
  const tool = logTools({ board, now: () => NOW })[0];
  return { ...(await tool.call(args)), calls: board.calls };
}

test("A11-478 done-when, before merge: board_log {kind: \"fill\", since: \"1h\"} goes MCP to HTTP to the board's route to the recorded journal, and answers the board's fill reasons, newest last", async () => {
  const route = async (path: string) => {
    const [bare, query = ""] = path.split("?");
    return (await mcpRoutes({ source: {} as never, now: () => NOW, codeHost: {} as never, repositories: async () => [], boardLog: (ask) => readBoardLog(ask, RECORDED) }, "GET", bare, {}, new URLSearchParams(query)))
      ?? [404, { error: "no route" }] as const;
  };
  const path = `/api/board-log?since=${NOW - HOUR}&kind=fill`;
  const served = await serveFakeBoard({ [`GET ${path}`]: () => route(path) }, KEY);
  try {
    await assertFillLinesAnswered(served, path);
  } finally {
    await served.close();
  }
});

test("board_log reads the last hour of every kind when given no arguments, and refuses a kind that is not one of the six", async () => {
  const { text, calls } = await call({}, { lines: [line(NOW - 60_000, "github: sweep made 4 calls")], unknownTimes: 0, source: "journalctl …", cut: null });
  assert.deepEqual(calls, [{ method: "GET", path: `/api/board-log?since=${NOW - HOUR}` }]);
  assert.equal(text, "1 line since 2026-12-04T20:01Z (journalctl …), newest last:\n21:00Z [instance] github: sweep made 4 calls");
  const refused = await call({ kind: "warn" }, [200, {}]);
  assert.deepEqual([refused.text, refused.isError, refused.calls], ["kind must be one of fill, watchdog, reviewer, start, error, operator", true, []]);
});

test("the concise answer keeps within 2 KB by dropping the oldest lines, cuts each line to 200 characters, and says how many it dropped", async () => {
  const lines = Array.from({ length: 40 }, (_, n) => line(NOW - (40 - n) * 60_000, `fill: line ${n} ${"x".repeat(300)}`, ["fill"]));
  const { text } = await call({ kind: "fill" }, { lines, unknownTimes: 0, source: "journalctl …", cut: null });
  assert.ok(Buffer.byteLength(text, "utf8") <= CONCISE_BYTES, `${Buffer.byteLength(text, "utf8")} bytes`);
  const shown = text.split("\n");
  assert.match(shown[1], /^and \d+ more: call again with detail: true for all of them$/);
  assert.match(shown.at(-1) ?? "", /^21:00Z \[instance\] fill: line 39 x+…$/, "the newest line is kept, last");
  assert.ok(shown.slice(2).every((each) => each.length <= "21:00Z [instance] ".length + 200));
});

test("an empty fill read says the board says a fill reason only when it changes, and where the current one is", async () => {
  const { text } = await call({ kind: "fill", since: "30m" }, { lines: [], unknownTimes: 0, source: "journalctl …", cut: null });
  assert.equal(text, "No fill line since 2026-12-04T20:31Z (journalctl …): the board says a fill reason only when it changes (saidWhyIdle): board_status's Holding line says the reason now.");
  const other = await call({ kind: "error" }, { lines: [], unknownTimes: 0, source: "journalctl …", cut: null });
  assert.equal(other.text, "No error line since 2026-12-04T20:01Z (journalctl …).");
});

test("lines with no time and a read cut short are said in the head; a window over a day dates each line", async () => {
  const read: BoardLogRead = { lines: [line(NOW - 2 * 86_400_000, "start: A11-1 started in w1", ["start"]), { at: null, unit: "instance", kinds: ["start"], text: "start: A11-2 started in w2" }],
    unknownTimes: 1, source: "instance.log and watchdog.log", cut: { limit: 5000, reachesBackTo: NOW - 3 * 86_400_000 } };
  const { text } = await call({ kind: "start", since: "3d" }, read);
  assert.equal(text, [
    "2 start lines since 2026-12-01T21:01Z (instance.log and watchdog.log), newest last; 1 has no time (the instance's log file carries none), so since is not applied to them; "
      + "the read stopped at the newest 5000 lines, reaching back to 12-01 21:01Z: a later since reads a window it covers:",
    "12-02 21:01Z [instance] start: A11-1 started in w1",
    "no time [instance] start: A11-2 started in w2",
  ].join("\n"));
});

test("detail: true answers the read as JSON, and a board that cannot read its log is a refusal with its sentence", async () => {
  const read: BoardLogRead = { lines: [line(NOW - 60_000, "fill: 4 queued", ["fill"])], unknownTimes: 0, source: "journalctl …", cut: null };
  const { text } = await call({ kind: "fill", detail: true }, read);
  assert.deepEqual(JSON.parse(text), { since: "2026-12-04T20:01:10.000Z", kind: "fill", ...read });
  const failed = await call({}, [502, { error: "the board's log could not be read: journalctl --user …: No journal files were found." }]);
  assert.deepEqual([failed.text, failed.isError], ["the board's log could not be read: journalctl --user …: No journal files were found.", true]);
});

test("board_log is read-only", () => {
  const [tool] = logTools({ board: fakeBoard({}), now: () => NOW });
  assert.deepEqual([tool.name, tool.annotations?.readOnlyHint, tool.annotations?.openWorldHint], ["board_log", true, false]);
});

/** `board_log {kind: "fill"}` over `served` answers the recorded journal's fill lines, asking only for `path`. */
async function assertFillLinesAnswered(served: Awaited<ReturnType<typeof serveFakeBoard>>, path: string): Promise<void> {
  const tool = boardTools(boardClientOf(served.port, KEY), () => NOW).find(({ name }) => name === "board_log")!;
  const answer = await tool.call({ kind: "fill", since: "1h" });
  assert.deepEqual(answer, { text: [
    `3 fill lines since 2026-12-04T20:01Z (${SOURCE}), newest last:`,
    "20:55Z [instance] fill: 3 queued, and the host's load is past its 16 cores",
    "20:58Z [instance] fill: 4 queued, and the host's load is past its 16 cores",
    "21:01Z [instance] fill: 1 queued with free slots, and none starts: A11-451 (blockers unread: not read yet)",
  ].join("\n") });
  assert.deepEqual(served.calls.map(({ path: sent }) => sent), [path]);
}
