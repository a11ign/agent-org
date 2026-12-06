Queuing a ticket that is already on the board (the MCP `queue` tool and the page's Queue, `POST /api/queue`) changes its model and effort, or says plainly that it did not. A queued run takes the new choice at once and keeps its batch, blockers, plan and paths, and its log gets a `requeued` event (`why: "choice"`) naming the old and the new. A run that has started or finished stores the new choice for its next round, and the answer says so. An equal choice changes and logs nothing. The MCP answer is worded from the `choices` the board read back from the stored record, never from the request; an older board's answer with no `choices` names no model.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/queue/queue-rechoose.test.ts src/mcp/action-tools.test.ts src/ticket-mode/server.test.ts
```

Mutation: make `rechoose` return the queue unchanged and the `changed` and `next-round` cases in `queue-rechoose.test.ts`, the `A11-543` cases in `server.test.ts` and the answer cases in `action-tools.test.ts` fail.

Consumer-declaration: none -- no host file key or contract changes.
