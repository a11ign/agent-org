---
"agent-org": patch
---

The `unrouted-human-wait` health signal no longer counts a queued ticket held behind a run that is Waiting on its own background work or on its Claude allowance (A11-510). `holderMove`, which the signal, the Runs page's long-wait list and `doctor` share, now reads a Waiting holder by what it waits on: background work, a fleet job, a CI run or the allowance reset move by themselves, and the sentence names the wait and when it ends; a wait on another ticket, a pull request or the person's session does not, and the sentence names it.
