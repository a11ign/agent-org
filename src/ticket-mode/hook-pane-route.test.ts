// no-token: none -- the hook's verdict is pure; nothing is run
// A11-479: runs never read a pane through the board: the hook refuses the pane route in a Bash command, and the pane tool under the agent-org server
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { toolVerdict } from "./hook.ts";

testEach("a run may not call the board's pane route from Bash", [
  { name: "at localhost", command: "curl -s 'localhost:4747/api/pane?key=A11-1' -H 'x-ticket-token: k'" },
  { name: "at a port in a variable", command: "curl -s \"http://127.0.0.1:$PORT/api/pane?key=A11-1&lines=200\"" },
  { name: "unquoted, at the line's end", command: "curl -s http://127.0.0.1:4747/api/pane" },
], ({ command }) => {
  const verdict = toolVerdict("Bash", { command });
  assert.equal(verdict.code, 2, command);
  assert.match(verdict.say[0], /the board's log, host and pane routes are the person's/);
});

testEach("a repository's own api/pane file, and a command that only names the route, are let through", [
  { name: "api/pane.ts", command: "cat src/api/pane.ts" },
  { name: "an api/panes folder", command: "ls web/api/panes/" },
  { name: "this repository's own route module", command: "git add src/ticket-mode/pane-route.ts" },
  { name: "a commit message that names the route", command: "git commit -m \"feat(mcp): GET /api/pane reads a run's terminal\"" },
], ({ command }) => {
  assert.deepEqual(toolVerdict("Bash", { command }), { code: 0, say: [] });
});

test("a run may not call pane under the agent-org server", () => {
  assert.equal(toolVerdict("mcp__agent-org__pane", {}, { connectors: [/^mcp__.*/] }).code, 2);
});
