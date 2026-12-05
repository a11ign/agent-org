---
"agent-org": patch
---

The `unrouted-human-wait` signal no longer fires for a queued ticket held on the files of a run with no pushed branch when that run's own wait on a person names an item of the escalation list (A11-521): a session ask that names one, or a Needs-you stop that names one. That wait is already routed to the person, and the answer that moves the run releases the tickets queued behind it. A holder whose ask or stop names no item still fires after 30 minutes, and the long-wait list and `doctor` still say it cannot move by itself.
