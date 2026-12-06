A step whose pull request is open with green checks queues the next plan step on that pull request instead of waiting for it to merge. The step works on `<ticket branch>-step-<N + 1>`, made from step N's branch by `ticket:worktree <repo> --from <branch> --step <N + 1>`, and its brief says it is stacked, opens its pull request on step N's branch and links it with `gh stack link`. The board records `stepBase` on the run and the card says `Stacked on step 1 (#811); step 1 of 2 is open; step 2 queued`. When step N's pull request merges the step above it is retargeted to the default branch (without the step base it is not), a queued step whose base merged before it started becomes the next step queued after a merge, and a stack is at most two deep. Red checks, a pull request that is not open, two pull requests, another repository, a parked run and a run stacked on a blocker's open pull request queue after the merge as before.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/queue/queue-stacked-step.test.ts src/ticket-mode/worktree-command.test.ts src/ticket-mode/queue-view.test.ts src/ticket-mode/plan-steps.test.ts src/ticket-mode/queue.test.ts
```

Consumer-declaration: none -- ticket mode's own queue, brief, worktree command and board card; `ticket:serve`, the board page and the worker's `ticket:worktree` call are the only consumers, and all read the new `stepBase` field and `--step` option in this pull request.
