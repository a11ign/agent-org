`holderMove` reads a Waiting holder by what it waits on, not by the status alone (A11-510). A holder Waiting on background work, a fleet job or a CI run its worker declared, or for its Claude allowance to reset, can move by itself, and the sentence names the wait and when it ends (`A11-491 is Waiting on background work, until 10:39, so it can move by itself`). A holder Waiting on another ticket (`waitingOnTicket`, or a declared ticket wait), a pull request, or the person's session cannot, and the sentence names it (`A11-491 is Waiting on A11-480, so it cannot move by itself`). The `unrouted-human-wait` signal's `held-by-unpushed-run` kind, the Runs page's long-wait list and `doctor` all read this one `holderMove`, so none of them counts a queued ticket held behind a holder that moves by itself.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/board-view/long-waits.test.ts src/ticket-mode/unrouted-waits/detect.test.ts src/ticket-mode/queue/queue-long-waits.test.ts src/ticket-mode/pool-long-waits.test.ts
```

Mutation: in `runMove`, delete `if (status === "waiting") return waitingMove(run, entries);` (the base reading) and all seven A11-510 cases fail. Make `waitedOnOthers` return `null` for a `pullRequest` wait and the pull request assertions of the A11-510 "another ticket, a pull request, or the person's session" case fail.

Consumer-declaration: none -- no host file key or contract changes.
