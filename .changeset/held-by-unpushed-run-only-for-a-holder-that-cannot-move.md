---
"agent-org": patch
---

The `unrouted-human-wait` health signal no longer counts a queued ticket held by the files of a run that is still at work and has not pushed yet (A11-486). Its `held-by-unpushed-run` kind now reports only a holder that cannot move by itself, read with the same `holderMove` the long-wait list and `doctor` use, and the case's reason names the holder's board status. Before, every run that took more than 30 minutes to its first push tripped the signal and filed a ticket.
