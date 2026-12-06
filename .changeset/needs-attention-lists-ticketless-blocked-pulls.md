---
"agent-org": patch
---

`needs_attention` now lists an open pull request that no ticket holds when a review requesting changes, or a red required check, has blocked it at an unchanged head for more than 20 minutes (A11-542). Before, such a pull request was never routed to anyone. The scheduled `.acceptance/` sweep's pull request is one example: it has no ticket, and it waited with nothing reporting it. The board's new `ticketless-pulls` signal names the pull request, who blocked it and why, and what a person can do. The board starts no round for it and closes nothing.
