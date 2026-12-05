A worker's `done` on a tracker with no `complete` call is no longer handed to a person (A11-491, F3 of `docs/human-waits.md`). `completeDone` in `src/ticket-mode/pool-settle.ts` hands it to `recordDoneWithoutCompletion`: the worker's reason and evidence are posted on the ticket as a comment (`resultComment` with `NOT_COMPLETED_NOTE`, which says the board recorded it done and the tracker's state is unchanged), and the run ends on the worker's own `done`, so the card reads Completed. A retry after a lost response reads the comments and posts none twice (`commentOnce`). A tracker with no `comment` either ends `done` with a log line. A comment that fails keeps today's retry and `access` hand-back. The completion path for a tracker with `complete` is moved into `completeInTracker` unchanged.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool-settle-no-complete.test.ts src/ticket-mode/pool-write-retry.test.ts src/ticket-mode/pool.test.ts src/ticket-mode/ticket-comments.test.ts
npm run typecheck
npx eslint src/ticket-mode/pool-settle.ts src/ticket-mode/pool-settle-no-complete.test.ts src/ticket-mode/pool-outcome.ts src/ticket-mode/pool.ts
grep -F '| fixed (A11-491) |' docs/human-waits.md
grep -F '**Fallback in place: A11-491.**' docs/human-waits.md
```
