---
"agent-org": patch
---

A Failed run no longer waits for your Retry at once, whatever its cause (A11-494, F6 of `docs/human-waits.md`). A ticket run that crashed while starting, a reseated run whose Claude would not start again, and a run lost in a second restart are started again once by the board; the transient network schedule is unchanged and counted apart. A quick new-ticket run that failed (over its time, stopped, lost in a restart, stopped for an update, or ended `needs-human`) and filed nothing is queued again once as `<id>-retry`, and a publish run that failed before it was seen working, with no links file, is started again once. A restart now keeps the fallbacks a ticket has taken. The Timeline reads "Queued again — an automatic fallback instead of a stop for a person", and Retry gives the ticket its retry again.
