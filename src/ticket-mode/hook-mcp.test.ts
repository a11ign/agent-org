// no-token: none -- the hook's verdict is pure; nothing is run
// A run never starts or calls `agent-org mcp` (A11-467): it acts with the person's board key. The server refuses to start under AGENT_ORG_TICKET (`src/mcp/server.test.ts`); these are the hook's two locks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { testEach } from "../lib/test-each.ts";
import { MCP_TOOL_NAMES } from "../mcp/tool-names.ts";
import { toolVerdict } from "./hook.ts";

const EVERY_CONNECTOR = [/^mcp__.*/];

testEach("a run may not start agent-org mcp from Bash, however it is spelled", [
  { name: "the launcher", command: "agent-org mcp" },
  { name: "the launcher by its path", command: "/home/agent/.local/bin/agent-org mcp" },
  { name: "through env, unsetting the run's mark", command: "env -u AGENT_ORG_TICKET agent-org mcp" },
  { name: "over ssh", command: "ssh agents-ts agent-org mcp" },
  { name: "through pnpm exec", command: "pnpm exec agent-org mcp" },
  { name: "bin.ts", command: "node /home/agent/.agent-org/tool/versions/v0.360.0/src/bin.ts mcp" },
  { name: "its file, run with node", command: "node src/mcp/server.ts" },
  { name: "piped a request", command: "echo '{}' | agent-org mcp" },
], ({ command }) => {
  const verdict = toolVerdict("Bash", { command });
  assert.equal(verdict.code, 2, command);
  assert.match(verdict.say[0], /agent-org mcp acts with the person's board key, so a run never starts it or calls its tools/);
});

testEach("a command that only names the server's files or another mcp command is let through", [
  { name: "a test run of its files", command: "node_modules/.bin/rstest run src/mcp/server.test.ts" },
  { name: "git add of its source", command: "git add src/mcp/server.ts src/mcp/protocol.ts" },
  { name: "another program's mcp subcommand", command: "claude mcp list" },
  { name: "another agent-org command", command: "agent-org ticket:worktree agent-org" },
], ({ command }) => {
  assert.deepEqual(toolVerdict("Bash", { command }), { code: 0, say: [] });
});

testEach("every tool of the server is refused to a run, whatever the server is registered as and whatever tickets.connectors allows", MCP_TOOL_NAMES.flatMap((tool) => [
  { name: `${tool} as agent-org`, toolName: `mcp__agent-org__${tool}` },
  { name: `${tool} under another name`, toolName: `mcp__board__${tool}` },
]), ({ toolName }) => {
  const verdict = toolVerdict(toolName, {}, { connectors: EVERY_CONNECTOR, publish: EVERY_CONNECTOR });
  assert.equal(verdict.code, 2, toolName);
  assert.equal(verdict.say[0], `ticket-mode: ${toolName} is refused: agent-org mcp acts with the person's board key, so a run never starts it or calls its tools`);
});

test("a tool of a server registered as agent-org is refused even when its name is not one of the server's", () => {
  assert.equal(toolVerdict("mcp__agent-org__anything_new", {}, { connectors: EVERY_CONNECTOR }).code, 2);
});

test("the refusal holds for a new-ticket run too, which reads connectors the machine allows", () => {
  assert.equal(toolVerdict("mcp__agent-org__search_tickets", {}, { connectors: EVERY_CONNECTOR, writer: true }).code, 2);
});

test("another connector the machine allows is still let through", () => {
  assert.deepEqual(toolVerdict("mcp__linear__get_issue", {}, { connectors: [/^mcp__linear__(get|list|search|extract)_/] }), { code: 0, say: [] });
});
