---
"agent-org": minor
---

A ticket whose plan has numbered steps no longer waits for step N's pull request to merge before it starts step N + 1: once that pull request is open with green checks, the next step is queued on it. The step works on its own branch, `<ticket branch>-step-<N + 1>`, made from step N's branch by `ticket:worktree <repo> --from <branch> --step <N + 1>`, and opens its pull request on step N's branch, linked with `gh stack link`. When step N's pull request merges, the board retargets the step above it to the default branch. A stack is at most two deep, the card reads `Stacked on step 1 (#811); step 1 of 2 is open; step 2 queued`, and the board records `stepBase` on the run. A step whose pull request has red checks, or is not open, or is stacked on a blocker, queues after the merge as before.
