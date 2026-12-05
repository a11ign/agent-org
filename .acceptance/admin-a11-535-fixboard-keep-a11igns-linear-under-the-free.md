The board archives a closed ticket 7 days after it closed, once it has no open sub-issue, no open pull request, no unsettled run on the board, no board-reliability watch that may still reopen it, and every After-merge check passed or superseded, and logs each archive. Linear's reads of a ticket's blockers and relations ask for archived tickets too. It counts the tracker's active tickets every 15 minutes and writes a `tracker-full` signal, which `needs_attention` lists, at 90% of the plan's limit, and at once when the tracker refuses a create with "usage limit exceeded"; the signal goes once a count reads below the limit or a ticket is filed. Tracker contract 1.11 adds `activeTicketCount`, `closedTickets` and `archive`; the fake and the Linear plugin implement them, Linear's limit being the free plan's 250.

Acceptance:
```bash
set -e
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm exec rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/tracker-upkeep/ plugins/linear/ src/plugins/fakes/tracker.test.ts src/ticket-mode/fault-injection/fault-tracker.test.ts plugins/github-issues/conformance.test.ts src/ticket-mode/tracker-write-route.test.ts
pnpm exec eslint plugins/linear/archive.ts src/ticket-mode/tracker-upkeep/ src/ticket-mode/tracker-write-route.ts src/ticket-mode/server.ts src/plugins/fakes/tracker.ts src/plugins/conformance/tracker.ts src/plugins/contracts/tracker.ts
```

Consumer-declaration: none -- no host setting is added or changes meaning. The board writes a new state file, `tracker-upkeep.json`, in its state directory, and archives closed tickets in the tracker, which Linear keeps readable by key.
