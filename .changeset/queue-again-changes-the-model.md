---
"agent-org": patch
---

Queuing a ticket that is already on the board, from the `queue` tool or the page's Queue, changes its model and effort instead of leaving them and saying it did: a queued ticket takes the new choice at once and keeps its batch, blockers and plan, a running or finished one takes it from its next round, and the run's log says `requeued` with the old and the new. The tool's answer is read back from what the board recorded, and says plainly when nothing changed (A11-543).
