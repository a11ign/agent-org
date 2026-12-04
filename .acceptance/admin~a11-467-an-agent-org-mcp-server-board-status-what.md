`agent-org mcp` gains `add_decision` (A11-467, step 2 of 2), over a new board route, `POST /api/queue/<KEY>/decision`. The route reads the ticket fresh through the board's tracker source and appends `## Decisions (<who>, <date>)` with one `**Decision:**` bullet (`withDecision`, which shares `withAnswer`'s placement and de-duplication), `who` defaulting to the tracker's name for the person; it needs no run on the board and leaves the queue alone (`src/ticket-mode/decision-route.test.ts`: the entry written and read by `decisionsOf`, the repeat not written twice, each malformed request, a ticket the tracker does not have, a tracker that cannot edit, cannot be read or refuses the write, a second decision while the first is written, and the route served by a real `createBoard`). The tool sends it and passes the board's refusal through (`src/mcp/action-tools.test.ts`), and a run can call neither the route nor the tool (`src/ticket-mode/hook-mcp.test.ts`). Step 1's server, read tools, other actions and locks are unchanged and their tests still run.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/decision-route.test.ts src/ticket-mode/answer-decision.test.ts src/ticket-mode/hook-answer.test.ts src/ticket-mode/server-answer.test.ts src/ticket-mode/pool-answer.test.ts src/mcp/server.test.ts src/mcp/needs-attention.test.ts src/mcp/read-tools.test.ts src/mcp/action-tools.test.ts src/mcp/protocol.test.ts src/mcp/board-client.test.ts src/ticket-mode/hook-mcp.test.ts
grep -q 'claude mcp add agent-org -- ssh' README.md
grep -q 'add_decision' README.md
```

Mutation: drop `|decision` from `queueActionRoute`'s verbs in `src/ticket-mode/server.ts`, and "the board serves the route under its queue actions, with no run of the ticket on the board" fails with a 404; drop the `body.endsWith(bullets)` check in `withEntry` (`answer-decision.ts`), and "the route heads the entry with the name given, and the same decision sent again is not written twice" fails; drop `"add_decision"` from `OWN_TOOL_NAMES`, and "a run may not write a decision into a ticket through the board's decision route" fails.

Consumer-declaration: none -- no host file key or contract changes. One new board route, under the queue actions every run is already refused, and one new MCP tool.
