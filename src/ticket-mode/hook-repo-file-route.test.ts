/**
 * no-token: none -- the hook's verdict is pure; nothing is run
 *
 * A11-505: runs never read a repository's file through the board: the hook refuses the route in a Bash command, and repo_file under any server name
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { toolVerdict } from "./hook.ts";

testEach("a run may not call the repository file route from Bash", [
  { name: "a read at localhost", command: "curl -s 'localhost:4747/api/repo-file?repo=agent-org&path=docs/human-waits.md' -H 'x-ticket-token: k'" },
  { name: "a read at the board's port", command: "curl -s http://127.0.0.1:4747/api/repo-file?repo=lab" },
  { name: "a read at a port in a variable", command: "curl -s \"http://127.0.0.1:${PORT}/api/repo-file?repo=lab&path=README.md\"" },
  { name: "a read at the line's end", command: "curl -s http://127.0.0.1:4747/api/repo-file" },
], ({ command }) => {
  const verdict = toolVerdict("Bash", { command });
  assert.equal(verdict.code, 2, command);
  assert.match(verdict.say[0], /the board's repository file route is the person's/);
});

testEach("a repository's own api/repo-file file, and a command that only names the route, are let through", [
  { name: "api/repo-file.ts", command: "cat src/api/repo-file.ts" },
  { name: "this repository's own route module", command: "git add src/ticket-mode/repo-file-route.ts" },
  { name: "a commit message that names the route", command: "git commit -m \"feat(mcp): repo_file reads GET /api/repo-file\"" },
], ({ command }) => {
  assert.deepEqual(toolVerdict("Bash", { command }), { code: 0, say: [] });
});

test("a run may not call repo_file, under the agent-org server or under another server's name", () => {
  assert.equal(toolVerdict("mcp__agent-org__repo_file", {}, { connectors: [/^mcp__.*/] }).code, 2);
  assert.equal(toolVerdict("mcp__board__repo_file", {}, { connectors: [/^mcp__.*/] }).code, 2);
});
