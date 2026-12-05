---
"agent-org": patch
---

A planning run whose plan could not be attached gets one fresh planning run before it waits for a person (A11-492). A plan the tracker refused or failed to attach 4 times, a planner that wrote no plan, and a plan the board refused past the send-backs, or whose planner could not be prompted, queue the ticket again once as a planning run of its own, with no session to resume, the plan it left copied for the new planner and the board's or the tracker's words quoted in its brief. A batch member that wrote nothing, left a folder or file that is not plain, or whose plan was refused gets its own fresh planning run the same way, and so does each member left when a batch's attach runs out of tries. The second time, the run parks for a person as before; a person's Retry starts the ticket with none used. A plan that states a conflict with a person's decision now ends naming the `contradicts` item of the escalation list, and is never re-planned.
