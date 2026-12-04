---
"agent-org": patch
---

A stacked pull request rebased onto main after the one below it merged keeps the reviewer's approval: its head is new but its patch is not, and the verdict door refuses a second review there. The board now reads that approval from GitHub (code host contract 4.3, `readEqualPatchApproval`), records it for the new head, starts no reviewer and says no verdict is unposted, and asks the arm bot once to arm the pull request, so it reaches the merge queue with no person (A11-482). The door's refusal at a standing approval now says `approved at equal patch` and no longer names `product-manager`, the reviewer is told to end its turn with that line and to write its verdict file at the top of its checkout, and the `gh` wrapper no longer prints `cannot create` when a reviewer cannot write its read cache.
