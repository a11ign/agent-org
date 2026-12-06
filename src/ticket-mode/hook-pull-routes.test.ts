// no-token: none -- the hook's verdict is pure; nothing is run
// Runs never read, close or arm a pull request through the board (A11-477, A11-506): the hook refuses the three `/api/pulls/` routes in a Bash command, and close_pr by name under any server.
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { toolVerdict } from "./hook.ts";

const EVERY_CONNECTOR = [/^mcp__.*/];

testEach("a run may not call a pull request route of the board from Bash", [
  { name: "the read", command: "curl -s 'http://127.0.0.1:7317/api/pulls/record?pull=lab%237' -H 'x-ticket-token: k'" },
  { name: "the close", command: "curl -X POST http://127.0.0.1:7317/api/pulls/close -d '{\"pull\":\"lab#7\",\"confirm\":true}'" },
  { name: "the close from node", command: "node -e \"fetch('http://localhost:7317/api/pulls/close', { method: 'POST' })\"" },
  { name: "the arm (A11-506)", command: "curl -X POST http://127.0.0.1:7317/api/pulls/arm -d '{\"pull\":\"lab#7\",\"key\":\"A11-1\",\"confirm\":true}'" },
  { name: "the rerun (A11-555)", command: "curl -X POST http://127.0.0.1:7317/api/pulls/rerun -d '{\"pull\":\"lab#7\"}'" },
  { name: "the rebase (A11-555)", command: "curl -X POST http://127.0.0.1:7317/api/pulls/rebase -d '{\"pull\":\"lab#7\"}'" },
  { name: "the rebase from node", command: "node -e \"fetch('http://localhost:7317/api/pulls/rebase', { method: 'POST' })\"" },
], ({ command }) => {
  const verdict = toolVerdict("Bash", { command });
  assert.equal(verdict.code, 2, command);
  assert.match(verdict.say[0], /the board's pull request routes are the person's/);
});

test("a command that names a repository's own api/pulls file, or another pulls path, is let through", () => {
  assert.deepEqual(toolVerdict("Bash", { command: "cat web/app/api/pulls/route.ts" }), { code: 0, say: [] });
  assert.deepEqual(toolVerdict("Bash", { command: "git add src/app/api/pulls/records.ts" }), { code: 0, say: [] });
  assert.deepEqual(toolVerdict("Bash", { command: "git add src/ticket-mode/pull-route.ts" }), { code: 0, say: [] });
});

testEach("a repository's own api/pulls/close or record file is let through: only the board's route, ended by its query, a quote, a space or the line's end, is refused", [
  { name: "close.ts", command: "cat src/app/api/pulls/close.ts" },
  { name: "record.ts", command: "git add web/api/pulls/record.ts" },
  { name: "a close folder", command: "vim app/api/pulls/close/route.ts" },
  { name: "a closed file", command: "cat app/api/pulls/closed.ts" },
  { name: "an arm folder", command: "vim app/api/pulls/arm/route.ts" },
  { name: "an armed file", command: "cat app/api/pulls/armed.ts" },
  { name: "a rerun folder", command: "vim app/api/pulls/rerun/route.ts" },
  { name: "a rebased file", command: "cat app/api/pulls/rebased.ts" },
], ({ command }) => {
  assert.deepEqual(toolVerdict("Bash", { command }), { code: 0, say: [] });
});

test("A11-476's tracker routes are still refused", () => {
  assert.equal(toolVerdict("Bash", { command: "curl -X POST http://127.0.0.1:7317/api/tracker/tickets" }).code, 2);
  assert.equal(toolVerdict("Bash", { command: "curl -X POST http://127.0.0.1:7317/api/tracker/A11-1/state" }).code, 2);
});

testEach("a run may not call the pull request tools, under agent-org or, for close_pr, any server name", [
  { name: "pr under agent-org", toolName: "mcp__agent-org__pr" },
  { name: "close_pr under agent-org", toolName: "mcp__agent-org__close_pr" },
  { name: "close_pr under another name", toolName: "mcp__board__close_pr" },
  { name: "arm under agent-org (A11-506)", toolName: "mcp__agent-org__arm" },
  { name: "rerun_checks under agent-org (A11-555)", toolName: "mcp__agent-org__rerun_checks" },
  { name: "ask_rebase under agent-org (A11-555)", toolName: "mcp__agent-org__ask_rebase" },
], ({ toolName }) => {
  assert.equal(toolVerdict(toolName, {}, { connectors: EVERY_CONNECTOR }).code, 2, toolName);
});

test("another server's pr or arm tool stays the connector allow-list's to decide", () => {
  assert.deepEqual(toolVerdict("mcp__github__pr", {}, { connectors: EVERY_CONNECTOR }), { code: 0, say: [] });
  assert.deepEqual(toolVerdict("mcp__robot__arm", {}, { connectors: EVERY_CONNECTOR }), { code: 0, say: [] });
});

test("A11-555: the operator's ledger is the board's to write: a command or a file path naming operator-runs.json is refused", () => {
  const command = toolVerdict("Bash", { command: "echo '{}' > operator-runs.json" });
  assert.equal(command.code, 2);
  assert.match(command.say[0], /operator-runs\.json/);
  assert.equal(toolVerdict("Write", { file_path: "/home/agent/.agent-org/operator-runs.json", content: "{}" }).code, 2);
});

test("A11-559: the idle fill's ledger is the board's to write: a command or a file path naming idle-fill.json is refused", () => {
  const command = toolVerdict("Bash", { command: "echo '{}' > idle-fill.json" });
  assert.equal(command.code, 2);
  assert.match(command.say[0], /idle-fill\.json/);
  assert.equal(toolVerdict("Write", { file_path: "/home/agent/.agent-org/idle-fill.json", content: "{}" }).code, 2);
});
