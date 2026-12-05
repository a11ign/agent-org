// @ts-check
// module: how many of a pane's last lines a read may ask for (A11-479) -- DATA, with no import
//
// `agent-org mcp`'s `pane` and the board's `GET /api/pane` both read these. The MCP server imports this and not `pane-route.ts`, which reads the project's leak patterns: the server must start without a project.

/** The lines a read answers when none are asked for. */
export const DEFAULT_PANE_LINES = 40;
/** The most lines one read may ask for: 200 lines stay well within the 200 KB detail cap. */
export const MAX_PANE_LINES = 200;
