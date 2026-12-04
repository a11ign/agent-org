// @ts-check
// module: the names of `agent-org mcp`'s tools (A11-467) -- DATA, with no import
//
// THE HOOK REFUSES THESE BY NAME. `ticket:hook` is a process started for every tool call of every run, so it must not import the server's code to
// know what to refuse. This file is the one list both read: the server registers a tool only under a name listed here (`tools.test.ts` pins it), and the
// hook refuses `mcp__<any server>__<one of these>` to every run, whatever name the person registered the server under and whatever `tickets.connectors` allows.

/** The name `agent-org mcp` is registered under in the README's `claude mcp add` line: every tool of a server so named is refused to a run as well. */
export const MCP_SERVER_NAME = "agent-org";

/** Every tool the server offers, read tools first. */
export const MCP_TOOL_NAMES = [
  "board_status", "needs_attention", "ticket", "search_tickets", "run_log",
  "answer_session_ask", "queue", "retry", "respond", "approve", "stop", "remove", "pause", "unpause",
] as const;

export type McpToolName = (typeof MCP_TOOL_NAMES)[number];

/** Whether `toolName`, as Claude Code names a connector's tool (`mcp__<server>__<tool>`), is one of this server's: by the server's name, or by a tool name it offers. PURE. */
export function isBoardMcpTool(toolName: string): boolean {
  const named = /^mcp__(.+?)__(.+)$/.exec(toolName);
  if (named === null) return false;
  const [, server, tool] = named;
  return server === MCP_SERVER_NAME || (MCP_TOOL_NAMES as readonly string[]).includes(tool);
}
