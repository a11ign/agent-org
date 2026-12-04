A wait on a person that names no item of the escalation list (a reviewer's "verdict not posted", an unanswered session ask, an approved green pull request that is not queued, a queued ticket held by a run with no pushed branch, a Needs-you stop with no escalation id) fires the health signal `unrouted-human-wait` after more than 30 minutes (`src/ticket-mode/unrouted-waits/detect.ts`). The board's sweep files one ticket per kind in the agent-org project (label Ticket mode) through the writer path, queues it, and comments the new cases of a kind whose ticket is open instead of filing a second one.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/unrouted-waits/detect.test.ts src/ticket-mode/unrouted-waits/sweep.test.ts
```

Mutation: change `now - since > WAIT_LIMIT_MS` in `firingWaits` to `>=` and the thirty-minutes test fails; make `settleKind` push a request when the entry is `filed` and the ticket is open, and the "same kind again" test fails on its second-ticket assertion.

Consumer-declaration: none -- no host file key or contract changes. One new read route, `GET /api/unrouted-waits`, and one new state file beside the queue, `unrouted-waits.json`.
