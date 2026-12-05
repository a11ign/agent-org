// no-token: none -- the hook's verdict is pure; nothing is run
// Runs never write the tracker through the board (A11-476): the hook refuses the `/api/tracker/` routes in a Bash command, and the tracker tools of the board's MCP server by name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { testEach } from "../lib/test-each.ts";
import { toolVerdict } from "./hook.ts";

const EVERY_CONNECTOR = [/^mcp__.*/];

testEach("a run may not call a tracker write route of the board from Bash", [
  { name: "filing a ticket", command: "curl -X POST http://127.0.0.1:7317/api/tracker/tickets -d '{\"title\":\"t\",\"confirm\":true}'" },
  { name: "a comment", command: "curl -s -XPOST 127.0.0.1:7317/api/tracker/A11-1/comment -H 'x-ticket-token: k'" },
  { name: "a state move", command: "node -e \"fetch('http://127.0.0.1:7317/api/tracker/A11-1/state', { method: 'POST' })\"" },
  { name: "a link", command: "wget --post-data='{}' http://localhost:7317/api/tracker/A11-1/link" },
  { name: "an unlink (A11-507)", command: "curl -X POST http://127.0.0.1:7317/api/tracker/A11-1/unlink -d '{\"other\":\"A11-2\",\"confirm\":true}'" },
], ({ command }) => {
  const verdict = toolVerdict("Bash", { command });
  assert.equal(verdict.code, 2, command);
  assert.match(verdict.say[0], /the board's queue actions and tracker writes are the person's/);
});

testEach("a run may not call the tracker tools, under agent-org or, for file_ticket, any server name", [
  { name: "file_ticket under agent-org", toolName: "mcp__agent-org__file_ticket" },
  { name: "comment under agent-org", toolName: "mcp__agent-org__comment" },
  { name: "set_state under agent-org", toolName: "mcp__agent-org__set_state" },
  { name: "link under agent-org", toolName: "mcp__agent-org__link" },
  { name: "unlink under agent-org (A11-507)", toolName: "mcp__agent-org__unlink" },
  { name: "file_ticket under another name", toolName: "mcp__board__file_ticket" },
], ({ toolName }) => {
  assert.equal(toolVerdict(toolName, {}, { connectors: EVERY_CONNECTOR }).code, 2, toolName);
});

test("another server's comment tool stays the connector allow-list's to decide", () => {
  assert.deepEqual(toolVerdict("mcp__linear__comment", {}, { connectors: EVERY_CONNECTOR }), { code: 0, say: [] });
});

test("a command that only reads a board route, or names the tracker routes' source file, is let through", () => {
  assert.deepEqual(toolVerdict("Bash", { command: "curl -s http://127.0.0.1:7317/api/search?q=x" }), { code: 0, say: [] });
  assert.deepEqual(toolVerdict("Bash", { command: "curl -s http://127.0.0.1:7317/api/tracker/A11-1/text" }), { code: 0, say: [] }, "the read of a ticket's text writes nothing (A11-507)");
  assert.deepEqual(toolVerdict("Bash", { command: "git add src/ticket-mode/tracker-write-route.ts" }), { code: 0, say: [] });
  assert.deepEqual(toolVerdict("Bash", { command: "cat web/app/api/tracker/route.ts" }), { code: 0, say: [] }, "a repository's own api/tracker folder is not the board's route");
});
