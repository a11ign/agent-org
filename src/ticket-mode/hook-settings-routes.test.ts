// no-token: none -- the hook's verdict is pure; nothing is run
// A11-504: runs never read or set a host setting, nor run the host's doctor, through the board: the hook refuses the three routes in a Bash command, and restart_board under any server name
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { toolVerdict } from "./hook.ts";

testEach("a run may not call the setting or doctor routes from Bash", [
  { name: "a setting read at localhost", command: "curl -s 'localhost:4747/api/settings/keys?path=tickets' -H 'x-ticket-token: k'" },
  { name: "a set at the board's port", command: "curl -s -X POST http://127.0.0.1:4747/api/settings/set -d '{\"key\":\"tickets.drafts\"}'" },
  { name: "the doctor at a port in a variable", command: "curl -s \"http://127.0.0.1:${PORT}/api/doctor\"" },
  { name: "the doctor at the line's end", command: "curl -s http://127.0.0.1:4747/api/doctor" },
], ({ command }) => {
  const verdict = toolVerdict("Bash", { command });
  assert.equal(verdict.code, 2, command);
  assert.match(verdict.say[0], /the board's setting and doctor routes are the person's/);
});

testEach("a repository's own api/doctor or api/settings file, and a command that only names a route, are let through", [
  { name: "api/doctor.ts", command: "cat src/api/doctor.ts" },
  { name: "an api/settings folder", command: "ls web/api/settings/" },
  { name: "this repository's own route modules", command: "git add src/ticket-mode/settings-key-route.ts src/ticket-mode/doctor-route.ts" },
  { name: "a commit message that names the routes", command: "git commit -m \"feat(mcp): config reads GET /api/settings/keys and sets POST /api/settings/set; doctor reads GET /api/doctor\"" },
  { name: "the page's own settings read", command: "curl -s http://127.0.0.1:4747/api/settings" },
], ({ command }) => {
  assert.deepEqual(toolVerdict("Bash", { command }), { code: 0, say: [] });
});

test("a run may not call config, doctor or restart_board under the agent-org server, nor restart_board under another server's name", () => {
  for (const tool of ["config", "doctor", "restart_board"]) assert.equal(toolVerdict(`mcp__agent-org__${tool}`, {}, { connectors: [/^mcp__.*/] }).code, 2, tool);
  assert.equal(toolVerdict("mcp__board__restart_board", {}, { connectors: [/^mcp__.*/] }).code, 2);
});
