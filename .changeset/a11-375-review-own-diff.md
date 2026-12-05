---
"agent-org": patch
---

The reviewer no longer blocks a pull request on files that are not in its diff (A11-375). Before each prompt, the board fetches the pull request's base branch and works out the files the head changes since its merge base with that branch: the same list GitHub shows. The reviewer is told that list and the rule that a Region or `Outside-Region:` finding names only those paths. Before, the reviewer worked the files out itself against its checkout's `origin/main`, which could be days old. A branch that had merged a newer `main`, or branched from one, was then blocked on every other ticket's files. When the base cannot be fetched, no reviewer starts and the next sweep tries again. `ticket:review-local` now fetches its base before it reads its diff.
