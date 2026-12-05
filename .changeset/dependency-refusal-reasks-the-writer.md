---
"agent-org": patch
---

A dependency-update request whose writer run made several tickets, or made one and ended with a failure, and one whose ticket the queue refused, no longer wait for a person. The board records the refusal's words in `dependency-tickets.json` (`refusal`, `reasked`, both optional, so an older file reads as before) and asks the writer again once at the next sweep, with the refusal quoted in a "The last request was refused" section of the request. The tickets already made are named to the writer and left as they are. A re-ask the board still cannot queue is logged once and not asked a third time. An add that throws with the ticket on the queue all the same (a failed save) is read as queued, not refused. A run a person stopped on the board is not asked again: its ticket is left as they left it. A11-498.
