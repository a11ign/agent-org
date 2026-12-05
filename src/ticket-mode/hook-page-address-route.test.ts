// no-token: none -- the hook's verdict is pure; nothing is run
// A11-480: runs never read the page's address or mint a pairing code through the board: the hook refuses both routes in a Bash command, and pair_code under any server name
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { toolVerdict } from "./hook.ts";

testEach("a run may not call the page address or pairing code route from Bash", [
  { name: "the page's address at localhost", command: "curl -s localhost:4747/api/page-address -H 'x-ticket-token: k'" },
  { name: "a code at the page's port", command: "curl -s -X POST http://127.0.0.1:4748/api/pair-code -H \"x-ticket-token: $(cat k)\"" },
  { name: "a code at a port in a variable", command: "curl -s -X POST \"http://127.0.0.1:${UI_PORT}/api/pair-code\"" },
  { name: "quoted, at the line's end", command: "curl -s 'http://127.0.0.1:4747/api/page-address'" },
], ({ command }) => {
  const verdict = toolVerdict("Bash", { command });
  assert.equal(verdict.code, 2, command);
  assert.match(verdict.say[0], /the board's page address and pairing code routes are the person's/);
});

testEach("a repository's own api/pair-code file, and a command that only names the route, are let through", [
  { name: "api/pair-code.ts", command: "cat src/api/pair-code.ts" },
  { name: "an api/page-addresses folder", command: "ls web/api/page-addresses/" },
  { name: "this repository's own route module", command: "git add src/ticket-mode/page-address-route.ts" },
  { name: "a commit message that names the routes", command: "git commit -m \"feat(mcp): pair_code reads GET /api/page-address, then POST /api/pair-code\"" },
], ({ command }) => {
  assert.deepEqual(toolVerdict("Bash", { command }), { code: 0, say: [] });
});

test("a run may not call pair_code under the agent-org server, nor under another server's name", () => {
  assert.equal(toolVerdict("mcp__agent-org__pair_code", {}, { connectors: [/^mcp__.*/] }).code, 2);
  assert.equal(toolVerdict("mcp__board__pair_code", {}, { connectors: [/^mcp__.*/] }).code, 2);
});
