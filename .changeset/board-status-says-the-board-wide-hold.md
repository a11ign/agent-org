---
"agent-org": patch
---

`agent-org mcp`'s `board_status` says why the board holds every queued run on purpose (the host's load past its cores, a paused queue or a spent Claude allowance) once, on a `Holding:` line with how long it has held, and says "waits for a free slot" only when no slot is free. `needs_attention` lists a hold of queued runs that has lasted longer than the watchdog's 10-minute no-start window. `/api/health` serves how long the hold has stood as `runs.holdingForMs` (A11-473).
