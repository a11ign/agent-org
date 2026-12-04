`agent-org mcp` is a stdio MCP server over the board's own API (A11-467, step 1 of 2). It starts, lists its tools and answers `board_status` and `needs_attention` against a fake board on a socket that checks the key (`src/mcp/server.test.ts`, which runs it as a child process through `bin.ts mcp`). `needs_attention` reproduces A11-256's session ask, A11-231 crashed holding A11-232, and #2017 approved and BLOCKED behind a cancelled gate run (`src/mcp/needs-attention.test.ts`). Every tool and every refusal has a test (`read-tools.test.ts`, `action-tools.test.ts`), no default answer passes 2 KB against a host-sized queue, and `detail: true` returns the full record. A run cannot start or call it: the server refuses under `AGENT_ORG_TICKET`, and the hook refuses a command that starts it, and its tools (`src/ticket-mode/hook-mcp.test.ts`). The README carries the `claude mcp add` line.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/mcp/server.test.ts src/mcp/needs-attention.test.ts src/mcp/read-tools.test.ts src/mcp/action-tools.test.ts src/mcp/protocol.test.ts src/mcp/board-client.test.ts src/ticket-mode/hook-mcp.test.ts
grep -q 'claude mcp add agent-org -- ssh' README.md
```

Mutation: drop the `isBoardMcpTool` line from `toolVerdict` in `src/ticket-mode/hook.ts`, and every case of "every tool of the server, registered as agent-org, is refused…" and "the tools only this server offers are refused under any server name" in `hook-mcp.test.ts` fails; drop the `startRefusal` check in `src/mcp/server.ts`, and "agent-org mcp refuses to start in a ticket run" fails.

Consumer-declaration: none -- no host file key or contract changes. One new command, `agent-org mcp`, and one new hook refusal for runs.
