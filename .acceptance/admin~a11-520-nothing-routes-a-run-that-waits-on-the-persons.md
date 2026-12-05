The `unrouted-human-wait` signal's `session-wait` kind counts only the session asks that name no item of the escalation list (A11-520). `waitingRuns` now carries each session wait's `escalation` on its `WaitingRun`, and `sessionWaits` in `src/ticket-mode/unrouted-waits/detect.ts` skips an ask whose `escalation` is an item of the list (`escalationItem`). That ask is routed already: `GET /api/session-asks` and `needs_attention` still list it. An ask that names no item, or an id that is not on the list, still fires after 30 minutes, as before.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/unrouted-waits/detect.test.ts src/ticket-mode/unrouted-waits/sweep.test.ts src/ticket-mode/session-answers.test.ts src/ticket-mode/session-asks.test.ts src/mcp/needs-attention.test.ts
```

Consumer-declaration: none -- the board's own health signal; `WaitingRun` gains an optional field that `waitingRunAsks` does not copy into `GET /api/session-asks`.
