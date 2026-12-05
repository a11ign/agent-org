An outcome the board cannot end a run on no longer parks the run for a person at once (A11-489, F1 of `docs/human-waits.md`). At each of the six refusal sites (`published` or `drafted` on a ticket run, `reviewed` outside a review run, `planned` outside a planning run, a `done` the board refuses, an `edit` from a planning or review run, an `edit` for a ticket the tracker does not have), the board sends the refusal and the outcome kinds the run's brief offers to the live worker's pane once (`sendBackBeforeParking` in `src/ticket-mode/pool-outcome-send-back.ts`), marks the outcome stale and leaves the run running. The run's second refused outcome parks it with the same reason as before. A talk session, and a prompt herdr refuses, park at once. `outcome-sent-back.json` records the send-back, and `clearRunDir` removes it when a run starts, so each run gets one.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool-outcome-send-back.test.ts src/ticket-mode/pool.test.ts src/ticket-mode/pool-plan-send-back.test.ts
npm run typecheck
npx eslint src/ticket-mode/pool-outcome-send-back.ts src/ticket-mode/pool-outcome-send-back.test.ts src/ticket-mode/pool-settle.ts src/ticket-mode/pool-outcome.ts src/ticket-mode/pool-prepare.ts src/ticket-mode/queue/queue-entries-and-outcomes.ts src/ticket-mode/pool.test.ts src/ticket-mode/pool-watch.ts src/ticket-mode/pool-plan-send-back.ts src/ticket-mode/pool-plan-send-back.test.ts
test "$(grep -cF '| fixed (A11-489) |' docs/human-waits.md)" = 4
grep -F 'park only if the second outcome is also refused. **Fallback in place: A11-489.**' docs/human-waits.md
```

Mutation: in `sendBackBeforeParking`, call `refused.park(entry)` unconditionally. Every "A11-489 site …" case then fails: no prompt is sent and the run parks on the first refused outcome.
