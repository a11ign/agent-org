// no-token: none -- the hook's verdict is pure; nothing is run
// Runs never read the board's log or the host's health through the board (A11-478): the hook refuses the two routes in a Bash command, and board_log by name under any server.
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { toolVerdict } from "./hook.ts";

const EVERY_CONNECTOR = [/^mcp__.*/];

testEach("a run may not call the board's log or host route from Bash", [
  { name: "the log", command: "curl -s 'http://127.0.0.1:4747/api/board-log?since=1796417700000&kind=fill' -H 'x-ticket-token: k'" },
  { name: "the log, unquoted", command: "curl -s http://127.0.0.1:4747/api/board-log?since=1 -H x-ticket-token:k" },
  { name: "the host", command: "curl -s http://127.0.0.1:4747/api/host -H 'x-ticket-token: k'" },
  { name: "the host from node", command: "node -e \"fetch('http://localhost:4747/api/host')\"" },
  { name: "the host at a port in a variable", command: "curl -s \"http://127.0.0.1:$PORT/api/host\"" },
  { name: "the log at a port in braces", command: "curl -s \"http://127.0.0.1:${PORT}/api/board-log?since=1\"" },
], ({ command }) => {
  const verdict = toolVerdict("Bash", { command });
  assert.equal(verdict.code, 2, command);
  assert.match(verdict.say[0], /the board's log, host and pane routes are the person's/);
});

testEach("a repository's own api/host or api/board-log file is let through: only the board's route, ended by its query, a quote, a space or the line's end, is refused", [
  { name: "api/host.ts", command: "cat src/app/api/host.ts" },
  { name: "an api/hosts folder", command: "ls web/api/hosts/" },
  { name: "an api/host folder's route", command: "vim app/api/host/route.ts" },
  { name: "api/board-log.ts", command: "git add src/api/board-log.ts" },
  { name: "this repository's own route module", command: "git add src/ticket-mode/board-log-route.ts src/ticket-mode/host-route.ts" },
  { name: "a commit message that names the route", command: "git commit -m \"feat: add /api/host route\"" },
  { name: "a grep for the route", command: "rg '\"/api/board-log\"' src" },
  { name: "a folder named for it", command: "mkdir -p src/app/api/host" },
], ({ command }) => {
  assert.deepEqual(toolVerdict("Bash", { command }), { code: 0, say: [] });
});

testEach("a run may not call board_log, under agent-org or any server name", [
  { name: "under agent-org", toolName: "mcp__agent-org__board_log" },
  { name: "under another name", toolName: "mcp__board__board_log" },
], ({ toolName }) => {
  assert.equal(toolVerdict(toolName, {}, { connectors: EVERY_CONNECTOR }).code, 2, toolName);
});

test("A11-477's pull request routes are still refused", () => {
  assert.equal(toolVerdict("Bash", { command: "curl -X POST http://127.0.0.1:7317/api/pulls/close" }).code, 2);
});
