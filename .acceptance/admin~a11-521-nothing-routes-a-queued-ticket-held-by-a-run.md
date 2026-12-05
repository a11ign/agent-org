The `unrouted-human-wait` signal's `held-by-unpushed-run` kind no longer counts a queued ticket held on the files of a run with no pushed branch whose own wait on a person names an item of the escalation list (A11-521). `heldByUnpushedRun` in `src/ticket-mode/unrouted-waits/detect.ts` skips a holder with an unanswered session ask whose `escalation` is on the list, or whose current run is a Needs-you card for a stop that names an item. That routed wait owns the tickets queued behind it. A holder whose ask or stop names no item, or an id not on the list, still fires after 30 minutes. `holderMove` is unchanged, so the long-wait list and `doctor` still say the holder cannot move by itself.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/unrouted-waits/detect.test.ts src/ticket-mode/unrouted-waits/sweep.test.ts src/ticket-mode/session-asks.test.ts
```

Consumer-declaration: none -- the board's own health signal; no exported type or endpoint changes.
