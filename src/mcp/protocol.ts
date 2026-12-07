// @ts-check
// module: the MCP stdio transport of `agent-org mcp` (A11-467) -- newline-delimited JSON-RPC 2.0 on stdin and stdout
//
// HAND-WRITTEN, NO SDK. agent-org ships from a git tag with no registry install step and keeps its runtime dependencies few, and the part of MCP a stdio tool server needs is small: `initialize`, its
// `notifications/initialized`, `ping`, `tools/list` and `tools/call`. One JSON message per line each way (the MCP stdio transport); stdout carries nothing else, so every log line goes to stderr.
//
// A TOOL'S REFUSAL IS A RESULT, NOT A PROTOCOL ERROR. MCP keeps protocol errors for a message the server cannot take (an unknown method, an unknown tool); a tool that ran and said no answers
// `isError: true` with its sentence, which the agent reads. A tool that throws is answered the same way, with the thrown message.
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

/** The protocol versions this server speaks, newest first: a client that asks for one of them is answered in it, any other in the newest. */
export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;

/** What a tool answers: its text, and whether it is a refusal. */
export type ToolAnswer = Readonly<{ text: string; isError?: boolean }>;

/** A tool as the server lists and calls it. `inputSchema` is plain JSON Schema. */
export type Tool = Readonly<{
  name: string;
  title: string;
  description: string;
  inputSchema: Readonly<Record<string, unknown>>;
  /** MCP's hints: a read tool is `readOnlyHint`, a tool that stops or removes work is `destructiveHint`. */
  annotations?: Readonly<Record<string, boolean>>;
  call(args: Readonly<Record<string, unknown>>): Promise<ToolAnswer>;
}>;

/** The server's name and version, as `initialize` answers them. */
export type ServerInfo = Readonly<{ name: string; version: string }>;

type Message = Readonly<{ jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown }>;
type Reply = Readonly<Record<string, unknown>>;

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

const errorReply = (id: unknown, code: number, message: string): Reply => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const resultReply = (id: unknown, result: unknown): Reply => ({ jsonrpc: "2.0", id, result });

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The tool list as `tools/list` answers it. PURE. */
const listed = (tools: readonly Tool[]) => ({ tools: tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, ...(annotations ? { annotations } : {}) })) });

/** Serve `tools` on `input` and `output` until `input` ends. Each request is answered as it is read; replies may come back out of order, as JSON-RPC allows, matched by `id`. */
export async function serveStdio({ input, output, tools, info }: Readonly<{ input: Readable; output: Writable; tools: readonly Tool[]; info: ServerInfo }>): Promise<void> {
  // The replies still under way: each leaves the set as it is written, so a long session holds only the calls in flight.
  const pending = new Set<Promise<void>>();
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    const replied: Promise<void> = replyToLine(line, tools, info).then((reply) => {
      if (reply !== null) output.write(`${JSON.stringify(reply)}\n`);
    }).finally(() => pending.delete(replied));
    pending.add(replied);
  }
  await Promise.all(pending);
}

/** The reply to one line read from stdin: a line that is not JSON is a parse error, a blank line nothing. */
async function replyToLine(line: string, tools: readonly Tool[], info: ServerInfo): Promise<Reply | null> {
  if (line.trim() === "") return null;
  const parsed = parsedJson(line);
  return parsed === null ? errorReply(null, PARSE_ERROR, "a line that is not JSON") : replyTo(parsed.message, tools, info);
}

/** The JSON value `line` holds, wrapped so that a line reading `null` is told from one that is not JSON, which answers null. PURE. */
function parsedJson(line: string): Readonly<{ message: unknown }> | null {
  try {
    return { message: JSON.parse(line) };
  } catch {
    return null;
  }
}

/** The reply to one request, or null for a notification, which is never answered. */
export async function replyTo(message: unknown, tools: readonly Tool[], info: ServerInfo): Promise<Reply | null> {
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") return errorReply((message as Message)?.id, INVALID_REQUEST, "not a JSON-RPC 2.0 request");
  const { id, method } = message;
  const params = isObject(message.params) ? message.params : {};
  if (id === undefined) return null;
  if (method === "initialize") return resultReply(id, { protocolVersion: negotiatedVersion(params.protocolVersion), capabilities: { tools: { listChanged: false } }, serverInfo: info });
  if (method === "ping") return resultReply(id, {});
  if (method === "tools/list") return resultReply(id, listed(tools));
  if (method !== "tools/call") return errorReply(id, METHOD_NOT_FOUND, `no method ${method}`);
  const tool = tools.find(({ name }) => name === params.name);
  if (tool === undefined) return errorReply(id, INVALID_PARAMS, `no tool ${String(params.name)}: tools/list names them`);
  return resultReply(id, await callTool(tool, isObject(params.arguments) ? params.arguments : {}));
}

/** The answer to `tools/call`: the tool's text as MCP content. */
async function callTool(tool: Tool, args: Readonly<Record<string, unknown>>): Promise<Reply> {
  const answer = await answerOrRefusal(() => tool.call(args));
  return { content: [{ type: "text", text: answer.text }], isError: answer.isError === true };
}

/** `run`, with anything it throws answered as a refusal in the thrown sentence: a board's refusal, an argument's, or why the board was not reached. Every tool is called through it. */
export async function answerOrRefusal(run: () => Promise<ToolAnswer>): Promise<ToolAnswer> {
  try {
    return await run();
  } catch (error) {
    return { text: String((error as Error)?.message ?? error), isError: true };
  }
}

/** The version `initialize` answers: the client's own when this server speaks it, else the newest. PURE. */
export function negotiatedVersion(asked: unknown): string {
  return (PROTOCOL_VERSIONS as readonly unknown[]).includes(asked) ? (asked as string) : PROTOCOL_VERSIONS[0];
}
