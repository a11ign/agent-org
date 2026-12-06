// @ts-check
// module: the names of `agent-org mcp`'s tools (A11-467) -- DATA, with no import
//
// THE HOOK REFUSES THEM BY NAME. `ticket:hook` is a process started for every tool call of every run, so it must not import the server's code to
// know what to refuse. This file is the one list both read: the server offers a tool only under a name listed here (`server.test.ts` pins it), and the
// hook refuses every tool of a server registered as `agent-org`, and the tools only this server offers (`OWN_TOOL_NAMES`) under any server name, to every run,
// whatever `tickets.connectors` allows. A generic name (`stop`, `retry`, `ticket`, `search_tickets`) is refused only under `agent-org`: another server's tool of that
// name (a container's `stop`, a help desk's `search_tickets`) stays the connector allow-list's to decide.

/** The name `agent-org mcp` is registered under in the README's `claude mcp add` line: every tool of a server so named is refused to a run as well. */
export const MCP_SERVER_NAME = "agent-org";

/** Every tool the server offers, read tools first. */
export const MCP_TOOL_NAMES = [
  "board_status", "needs_attention", "ticket", "search_tickets", "run_log", "board_log", "pane", "config", "doctor",
  "answer_session_ask", "queue", "retry", "respond", "approve", "stop", "remove", "pause", "unpause", "add_decision", "restart_board",
  "file_ticket", "comment", "set_state", "link", "unlink",
  "pr", "close_pr", "arm", "repo_file", "pair_code",
  "rerun_checks", "ask_rebase",
] as const;

export type McpToolName = (typeof MCP_TOOL_NAMES)[number];

/** The tools no other server is likely to offer under these names: a call of one, under any server name, is this server's. */
export const OWN_TOOL_NAMES: readonly McpToolName[] = ["board_status", "needs_attention", "answer_session_ask", "file_ticket", "close_pr", "pair_code", "board_log", "restart_board", "repo_file"];

/** Whether `toolName`, as Claude Code names a connector's tool (`mcp__<server>__<tool>`), is this server's: any tool of a server named `agent-org`, or one of {@link OWN_TOOL_NAMES} under any server. PURE. */
export function isBoardMcpTool(toolName: string): boolean {
  const named = /^mcp__(.+?)__(.+)$/.exec(toolName);
  if (named === null) return false;
  const [, server, tool] = named;
  return server === MCP_SERVER_NAME || (OWN_TOOL_NAMES as readonly string[]).includes(tool);
}
