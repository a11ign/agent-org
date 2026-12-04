The `unrouted-human-wait` signal's `held-by-unpushed-run` kind counts a queued ticket only when the run that holds its files has no pushed branch AND cannot move by itself, read with the board's own `holderMove` (A11-486). A queued ticket behind an In progress run that has not pushed yet is no case: that run's worker owns the wait. A case still reported names the holder's board status in its `why` (`A11-14 is Needs you, so it cannot move by itself`).

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/unrouted-waits/detect.test.ts src/ticket-mode/unrouted-waits/sweep.test.ts
```

Mutation: delete `if (move.moves) return [];` in `heldByUnpushedRun` and the A11-486 In progress case in `detect.test.ts` fails; drop `: ${move.words}` from the `why` and the A11-461 held-by-unpushed-run case and the A11-486 Waiting case fail.

Consumer-declaration: none -- no host file key or contract changes.
