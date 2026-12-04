// no-token: none -- the transport over in-memory streams; nothing is run and no network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { testEach } from "../lib/test-each.ts";
import { negotiatedVersion, replyTo, serveStdio, type Tool } from "./protocol.ts";

const INFO = { name: "agent-org", version: "test" };
const ECHO: Tool = { name: "echo", title: "Echo", description: "says what it is given", inputSchema: { type: "object" }, annotations: { readOnlyHint: true },
  call: async (args) => (args.fail === true ? { text: "refused: asked to", isError: true } : { text: `said ${String(args.word)}` }) };
const THROWS: Tool = { name: "throws", title: "Throws", description: "throws", inputSchema: { type: "object" }, call: async () => { throw new Error("it broke"); } };
const TOOLS = [ECHO, THROWS];

testEach("initialize answers the client's protocol version when it is one this server speaks, else the newest", [
  { name: "the newest", asked: "2025-06-18", answered: "2025-06-18" },
  { name: "an older one", asked: "2024-11-05", answered: "2024-11-05" },
  { name: "one it does not know", asked: "2099-01-01", answered: "2025-06-18" },
  { name: "none", asked: undefined, answered: "2025-06-18" },
], ({ asked, answered }) => {
  assert.equal(negotiatedVersion(asked), answered);
});

test("tools/list lists each tool with its schema and hints", async () => {
  const reply = await replyTo({ jsonrpc: "2.0", id: 1, method: "tools/list" }, TOOLS, INFO);
  assert.deepEqual(reply, { jsonrpc: "2.0", id: 1, result: { tools: [
    { name: "echo", title: "Echo", description: "says what it is given", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
    { name: "throws", title: "Throws", description: "throws", inputSchema: { type: "object" } },
  ] } });
});

testEach("tools/call answers a tool's text, its refusal, and a throw as a refusal", [
  { name: "an answer", tool: "echo", args: { word: "hi" }, result: { content: [{ type: "text", text: "said hi" }], isError: false } },
  { name: "a refusal", tool: "echo", args: { fail: true }, result: { content: [{ type: "text", text: "refused: asked to" }], isError: true } },
  { name: "a throw", tool: "throws", args: {}, result: { content: [{ type: "text", text: "it broke" }], isError: true } },
], async ({ tool, args, result }) => {
  assert.deepEqual(await replyTo({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: tool, arguments: args } }, TOOLS, INFO), { jsonrpc: "2.0", id: 7, result });
});

testEach("a message the server cannot take is a protocol error; a notification is never answered", [
  { name: "an unknown method", message: { jsonrpc: "2.0", id: 2, method: "resources/list" }, reply: { jsonrpc: "2.0", id: 2, error: { code: -32601, message: "no method resources/list" } } },
  { name: "an unknown tool", message: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "nope" } }, reply: { jsonrpc: "2.0", id: 3, error: { code: -32602, message: "no tool nope: tools/list names them" } } },
  { name: "not JSON-RPC 2.0", message: { id: 4, method: "ping" }, reply: { jsonrpc: "2.0", id: 4, error: { code: -32600, message: "not a JSON-RPC 2.0 request" } } },
  { name: "a notification", message: { jsonrpc: "2.0", method: "notifications/initialized" }, reply: null },
  { name: "ping", message: { jsonrpc: "2.0", id: 5, method: "ping" }, reply: { jsonrpc: "2.0", id: 5, result: {} } },
], async ({ message, reply }) => {
  assert.deepEqual(await replyTo(message, TOOLS, INFO), reply);
});

test("serveStdio answers one line per request, a parse error for a line that is not JSON, and ends with its input", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const served = serveStdio({ input, output, tools: TOOLS, info: INFO });
  input.end(["{not json", "", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })].join("\n"));
  await served;
  const lines = String(output.read()).trim().split("\n").map((line) => JSON.parse(line) as unknown);
  assert.deepEqual(lines, [{ jsonrpc: "2.0", id: null, error: { code: -32700, message: "a line that is not JSON" } }, { jsonrpc: "2.0", id: 1, result: {} }]);
});
