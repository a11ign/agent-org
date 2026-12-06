---
"agent-org": patch
---

At the board's round cap, a run it watches now goes to the cap round's deciding agent on every machine, whether or not `tickets.planner` is set, instead of being handed to a person as Needs you (A11-495). On a machine whose tracker takes no plans, the deciding agent is told to write its decision alone, and an amended plan it writes anyway is ignored with a log line rather than refusing its decision. A run the board does not watch is still handed back at the cap.
