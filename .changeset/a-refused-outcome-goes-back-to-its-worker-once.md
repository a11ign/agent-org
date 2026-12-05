---
"agent-org": patch
---

An outcome the board cannot end a run on (`published` or `drafted` on a ticket run, `reviewed` outside a review round, `planned` outside a planning run, a `done` it refuses, or an `edit` it does not take) is now sent back once to the live worker, with the outcome kinds the run can end on, instead of parking the run for a person at once. The run's second refused outcome parks it as before, Off the escalation list (A11-489).
