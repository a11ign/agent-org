// no-token: none -- starts `agent-org mcp` as a child process against a fake board on 127.0.0.1; no real instance, key or network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { withoutKeys } from "../lib/without-keys.ts";
import { COMMANDS } from "../commands.ts";
import { boardKey, boardKeyPath } from "../ticket-mode/board-key.ts";
import { A11_256_ASK, healthOf, NOW, queueOf, REAL_CASES } from "./board-cases.test.support.ts";
import { serveFakeBoard } from "./fake-board.test.support.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { repoPathKey } from "../plugins/fakes/code-host-repo-path.ts";
import { mcpRoutes } from "../ticket-mode/mcp-routes.ts";
import { boardTools, startRefusal } from "./server.ts";
import { fakeBoard } from "./fake-board.test.support.ts";
import { MCP_TOOL_NAMES, OWN_TOOL_NAMES } from "./tool-names.ts";

const BIN = fileURLToPath(new URL("../bin.ts", import.meta.url));

/** A host file naming a board on `port`, with its key made in the state directory as the instance makes it. */
function hostOn(port: number): Readonly<{ host: string; key: string }> {
  const stateDir = tmpDir("mcp-server-");
  const host = join(stateDir, "host.json");
  writeFileSync(host, JSON.stringify({ clones: { "agent-org": "/r/agent-org" }, stateDir, tickets: { port } }));
  return { host, key: boardKey(boardKeyPath(stateDir)) };
}

const rpc = (id: number, method: string, params: Record<string, unknown> = {}) => ({ jsonrpc: "2.0", id, method, params });

/** One tool called through `agent-org mcp` against the board `host` names: its result, from a server that exited 0. */
async function callTool(host: string, name: string, args: Record<string, unknown> = {}): Promise<Readonly<{ isError: boolean; content: readonly { text: string }[] }>> {
  const { code, stdout, stderr } = await runMcp(childEnv(host), [rpc(1, "tools/call", { name, arguments: args })]);
  assert.equal(code, 0, stderr);
  return (JSON.parse(stdout.trim()) as { result: { isError: boolean; content: { text: string }[] } }).result;
}

/** Run `agent-org mcp`, write `lines` to it, close its stdin, and answer what it printed and how it ended. */
function runMcp(env: NodeJS.ProcessEnv, lines: readonly unknown[]): Promise<Readonly<{ code: number | null; stdout: string; stderr: string }>> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [BIN, "mcp"], { env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", fail);
    child.on("close", (code) => done({ code, stdout, stderr }));
    child.stdin.end(lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
  });
}

/** The environment the child runs in: the test's own, without a ticket run's mark unless `ticket` names one, and with `AGENT_ORG_HOST` naming `host`. */
function childEnv(host: string, ticket?: string): NodeJS.ProcessEnv {
  const env = withoutKeys(process.env, "AGENT_ORG_TICKET");
  return { ...env, AGENT_ORG_HOST: host, ...(ticket === undefined ? {} : { AGENT_ORG_TICKET: ticket }) };
}

test("agent-org mcp starts, lists its tools, and answers board_status and needs_attention from the board, sending the key", async () => {
  const routes = { "GET /api/queue": queueOf(REAL_CASES), "GET /api/config": { choice: { model: "sonnet", effort: "high" }, version: "v0.360.0" },
    "GET /api/health": healthOf(), "GET /api/session-asks": { at: NOW, asks: [A11_256_ASK] }, "GET /api/board-signals": { at: NOW, signals: [] } };
  const stateDir = tmpDir("mcp-key-");
  const key = boardKey(boardKeyPath(stateDir));
  const board = await serveFakeBoard(routes, key);
  try {
    const host = join(stateDir, "host.json");
    writeFileSync(host, JSON.stringify({ clones: { "agent-org": "/r/agent-org" }, stateDir, tickets: { port: board.port } }));
    const { code, stdout, stderr } = await runMcp(childEnv(host), [
      rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } }),
      { jsonrpc: "2.0", method: "notifications/initialized" },
      rpc(2, "tools/list"),
      rpc(3, "tools/call", { name: "board_status", arguments: {} }),
      rpc(4, "tools/call", { name: "needs_attention", arguments: {} }),
    ]);
    assert.equal(code, 0, stderr);
    const replies = new Map(stdout.trim().split("\n").map((line) => JSON.parse(line) as { id: number; result: Record<string, unknown> }).map((reply) => [reply.id, reply.result]));
    assert.equal(replies.size, 4, "one reply per request, none for the notification");
    assert.equal(replies.get(1)?.protocolVersion, "2025-06-18");
    assert.deepEqual((replies.get(1)?.serverInfo as { name: string }).name, "agent-org");
    assert.deepEqual((replies.get(2)?.tools as { name: string }[]).map(({ name }) => name), [...MCP_TOOL_NAMES]);
    const textOf = (id: number) => ((replies.get(id)?.content as { text: string }[])[0]).text;
    assert.match(textOf(3), /^Board: active, version v0.360.0, not paused\n/);
    assert.match(textOf(4), /^3 items need attention, most urgent first:\n- \[session-ask\] A11-256/);
    assert.ok(board.calls.length > 0 && board.calls.every(({ path }) => path.startsWith("/api/")), "every answer came from the board's API");
  } finally {
    await board.close();
  }
});

test("A11-480: agent-org mcp's pair_code reads the page's address from the board and mints the code on the page's own port, both with the key", async () => {
  const stateDir = tmpDir("mcp-pair-");
  const key = boardKey(boardKeyPath(stateDir));
  const board = await serveFakeBoard({ "GET /api/page-address": { page: "https://agents.tail1234.ts.net:9443/", reach: "tailnet" } }, key);
  const page = await serveFakeBoard({ "POST /api/pair-code": { code: "483920", minutes: 10 } }, key);
  try {
    const host = join(stateDir, "host.json");
    writeFileSync(host, JSON.stringify({ clones: { "agent-org": "/r/agent-org" }, stateDir, tickets: { port: board.port, uiPort: page.port } }));
    const result = await callTool(host, "pair_code");
    assert.equal(result.isError, false);
    assert.match(result.content[0].text, /^483920\nType it into https:\/\/agents\.tail1234\.ts\.net:9443\/ within 10 minutes\./);
    assert.deepEqual(board.calls.map(({ method, path }) => `${method} ${path}`), ["GET /api/page-address"]);
    assert.deepEqual(page.calls.map(({ method, path }) => `${method} ${path}`), ["POST /api/pair-code"]);
  } finally {
    await Promise.all([board.close(), page.close()]);
  }
});

test("agent-org mcp refuses to start in a ticket run, saying why, and answers nothing", async () => {
  const { host } = hostOn(1);
  const { code, stdout, stderr } = await runMcp(childEnv(host, "A11-467"), [rpc(1, "initialize")]);
  assert.equal(code, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /^agent-org mcp: refused: agent-org mcp acts with the person's board key, and this is the run of ticket A11-467 \(AGENT_ORG_TICKET is set\): a run never drives the board\n$/);
});

test("agent-org mcp refuses to start without a board key, with the key reader's own sentence", async () => {
  const stateDir = tmpDir("mcp-nokey-");
  const host = join(stateDir, "host.json");
  writeFileSync(host, JSON.stringify({ clones: { "agent-org": "/r/agent-org" }, stateDir, tickets: { port: 1 } }));
  const { code, stderr } = await runMcp(childEnv(host), []);
  assert.equal(code, 1);
  assert.match(stderr, /does not exist: start the instance once with agent-org ticket:serve, which makes it/);
});

test("a tool called on a board that is not running answers why, through the server", async () => {
  const { host } = hostOn(1);
  const { stdout } = await runMcp(childEnv(host), [rpc(1, "tools/call", { name: "needs_attention", arguments: {} })]);
  const reply = JSON.parse(stdout.trim()) as { result: { isError: boolean; content: { text: string }[] } };
  assert.equal(reply.result.isError, true);
  assert.match(reply.result.content[0].text, /^the board at http:\/\/127\.0\.0\.1:1 is not answering \(.+\): is agent-org ticket:serve running\?$/);
});

test("startRefusal refuses only where AGENT_ORG_TICKET names a run", () => {
  assert.equal(startRefusal({}), null);
  assert.equal(startRefusal({ AGENT_ORG_TICKET: "" }), null);
  assert.match(startRefusal({ AGENT_ORG_TICKET: "A11-1" }) ?? "", /this is the run of ticket A11-1/);
});

test("the command table runs the server as agent-org mcp, and every tool it offers is a name the hook refuses", () => {
  assert.equal(COMMANDS.mcp, "mcp/server.ts");
  assert.deepEqual(boardTools(fakeBoard({})).map(({ name }) => name), [...MCP_TOOL_NAMES]);
});

test("A11-479: no tool types into a pane or answers a prompt: a person answers it in the run's terminal", () => {
  const writers = boardTools(fakeBoard({})).map(({ name }) => name).filter((name) => /send|type|keys|press|answer_prompt|trust/.test(name));
  assert.deepEqual(writers, []);
});

test("A11-504: config and doctor are offered among the read tools and restart_board after the board's actions; restart_board is this server's under any name", () => {
  const names = boardTools(fakeBoard({})).map(({ name }) => name);
  assert.deepEqual(names.slice(names.indexOf("pane"), names.indexOf("pane") + 4), ["pane", "config", "doctor", "answer_session_ask"]);
  assert.deepEqual(names.slice(names.indexOf("add_decision"), names.indexOf("add_decision") + 3), ["add_decision", "restart_board", "file_ticket"]);
  assert.ok(OWN_TOOL_NAMES.includes("restart_board"));
  assert.ok(!OWN_TOOL_NAMES.includes("config") && !OWN_TOOL_NAMES.includes("doctor"), "generic names are refused only under the agent-org server");
});

test("A11-504: agent-org mcp's config reads a setting from the board with the key, and its answer names restart_board", async () => {
  const stateDir = tmpDir("mcp-config-");
  const key = boardKey(boardKeyPath(stateDir));
  const row = { key: "tickets.providers.tracker.ticketLabel", file: "host.json", value: "Ticket mode", source: "host.json", state: "enabled", masked: false, applies: "board", inForce: null, why: null };
  const board = await serveFakeBoard({ "GET /api/settings/keys?path=tickets.providers.tracker.ticketLabel": { path: row.key, near: [], rows: [row] } }, key);
  try {
    const host = join(stateDir, "host.json");
    writeFileSync(host, JSON.stringify({ clones: { "agent-org": "/r/agent-org" }, stateDir, tickets: { port: board.port } }));
    const result = await callTool(host, "config", { path: row.key });
    assert.equal(result.isError, false);
    assert.equal(result.content[0].text, "1 setting at tickets.providers.tracker.ticketLabel:\ntickets.providers.tracker.ticketLabel = Ticket mode (host.json)\nread only when the board starts: restart_board puts a change in force");
  } finally {
    await board.close();
  }
});

test("A11-505: repo_file is offered after the pull request tools and is this server's under any name", () => {
  const names = boardTools(fakeBoard({})).map(({ name }) => name);
  assert.deepEqual(names.slice(names.indexOf("pr"), names.indexOf("pr") + 5), ["pr", "close_pr", "arm", "repo_file", "pair_code"]);
  assert.ok(OWN_TOOL_NAMES.includes("repo_file"));
});

test("A11-506: arm is offered and listed, and, a generic name, is refused to a run only under agent-org", () => {
  assert.ok(boardTools(fakeBoard({})).some(({ name }) => name === "arm"));
  assert.ok(MCP_TOOL_NAMES.includes("arm"));
  assert.ok(!OWN_TOOL_NAMES.includes("arm"));
});

test("A11-555: rerun_checks and ask_rebase are offered last, are listed, and, generic names, are refused to a run only under agent-org", () => {
  const names = boardTools(fakeBoard({})).map(({ name }) => name);
  assert.deepEqual(names.slice(-2), ["rerun_checks", "ask_rebase"]);
  assert.deepEqual(MCP_TOOL_NAMES.slice(-2), ["rerun_checks", "ask_rebase"]);
  assert.ok(!OWN_TOOL_NAMES.includes("rerun_checks" as never) && !OWN_TOOL_NAMES.includes("ask_rebase" as never));
});

test("A11-505: the Done-when's call, repo_file {repo: \"agent-org\", path: \"docs/human-waits.md\"}, through agent-org mcp returns the file from the board's route over the code host", async () => {
  const stateDir = tmpDir("mcp-repo-file-");
  const text = "# Human waits\n\nA11-462's follow-ups.\n";
  const codeHost = createFakeCodeHost();
  codeHost.repoPaths.answers.set(repoPathKey("a11ign/agent-org", "docs/human-waits.md"), { repository: "a11ign/agent-org", path: "docs/human-waits.md", ref: null, kind: "file", sha: "f".repeat(40), size: Buffer.byteLength(text), text });
  const deps = { source: {} as never, now: () => NOW, codeHost, repositories: async () => ["a11ign/agent-org", "a11ign/lab"] };
  const query = new URLSearchParams({ repo: "agent-org", path: "docs/human-waits.md" });
  const board = await serveFakeBoard({ [`GET /api/repo-file?${query.toString()}`]: async () => (await mcpRoutes(deps, "GET", "/api/repo-file", {}, query))! }, boardKey(boardKeyPath(stateDir)));
  const result = await closingAfter(board, () => callTool(hostFileOn(board.port, stateDir), "repo_file", { repo: "agent-org", path: "docs/human-waits.md" }));
  assert.equal(result.isError, false);
  assert.equal(result.content[0].text, `a11ign/agent-org:docs/human-waits.md at the default branch (fffffff): lines 1-3 of 3, ${Buffer.byteLength(text)} bytes\n# Human waits\n\nA11-462's follow-ups.`);
  assert.deepEqual(codeHost.repoPaths.asked, [{ repository: "a11ign/agent-org", path: "docs/human-waits.md", ref: undefined }]);
});

/** What `run` answers, with the served `board` closed after it, however it ended. */
async function closingAfter<T>(board: Readonly<{ close: () => Promise<void> }>, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } finally {
    await board.close();
  }
}

/** A host file in `stateDir` that names the board on `port`, with the key the board answers to made in `stateDir`. */
function hostFileOn(port: number, stateDir: string): string {
  const host = join(stateDir, "host.json");
  writeFileSync(host, JSON.stringify({ clones: { "agent-org": "/r/agent-org" }, stateDir, tickets: { port } }));
  return host;
}
