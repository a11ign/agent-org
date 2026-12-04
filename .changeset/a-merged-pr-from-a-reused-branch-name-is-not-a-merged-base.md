---
"agent-org": patch
---

The board no longer retargets a stacked pull request to `main` because an earlier pull request from its base's branch name merged (A11-466). A base counts as merged only when its branch is deleted, its head is the commit a merged pull request merged, or its head is on the default branch (GitHub's compare says `behind` or `identical`). A branch that moved on after that merge keeps its stacked pull requests, so they no longer carry its unreviewed commits into `main`.
