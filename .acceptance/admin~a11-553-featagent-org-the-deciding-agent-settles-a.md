The deciding agent (the stand-off round, A11-290, A11-495) now runs on every machine, whether or not `tickets.planner` is set, and settles a worker's dispute of a plan decision and a reviewer's block that is a defect, writing each decision into the ticket's Decisions under `## Decisions (the deciding agent, <date>)`. A stale block the worker answered with a reply and no push opens a stand-off for it instead of reading Needs you. It may amend, uphold or override; the board refuses an override (recorded as `upheld`, with its words) when the review's text names a security word or a required check at the head is not green. A decision the tracker would not take is kept on the run and written again on the next watch. An item of the escalation list still reaches the chairman.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool-standoff-deciding.test.ts src/ticket-mode/standoff-override.test.ts src/ticket-mode/standoff-decision.test.ts src/ticket-mode/board-view/stale-block-contested.test.ts src/ticket-mode/standoff-stop.test.ts src/ticket-mode/standoff-brief.test.ts src/ticket-mode/pool-standoff-planner.test.ts src/ticket-mode/pool-standoff-route.test.ts src/ticket-mode/pool-standoff-worker.test.ts src/ticket-mode/queue/queue-standoff.test.ts src/ticket-mode/board-view/stale-block.test.ts
```

Mutation: make `startStandoffRound` ask `ctx.settings.planner !== null` again and the no-planner cases in `pool-standoff-route.test.ts` fail; make `guarded` in `pool-deciding.ts` let every override stand and the security and red-check cases in `pool-standoff-deciding.test.ts` fail; make `decisionsChangeSince` keep an upheld Decision's lines and the no-re-review case fails.

Consumer-declaration: none -- no host file key or contract changes; the new `contested` and `recorded` fields of a stand-off are optional, so a queue file written before this change is read as it was.
