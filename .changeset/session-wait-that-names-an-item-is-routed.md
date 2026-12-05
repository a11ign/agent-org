---
"agent-org": patch
---

The `unrouted-human-wait` signal no longer fires for a run that waits on the person's session with an ask that names an item of the escalation list (A11-520). The board already routes that ask: `GET /api/session-asks` lists it, and `needs_attention` lists it as a `session-ask`, so the signal was filing false tickets for every such wait after 30 minutes. An ask that names no item, or an id that is not on the list, still fires as before.
