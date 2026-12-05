---
"agent-org": patch
---

A wait cycle made only of tracker blocker relations between queued runs goes to the planner instead of a person (A11-497). The board replaces the queued run of the cycle's smallest blocked key with a planner round whose brief lists the cycle's tickets, their Decisions and its blocker relations. The round names one relation in `cycle-decision.json`, which the Stop hook refuses unless it is one of the cycle's. The board then puts the seat back on the queue and records the break on the run that waited (`brokenBlockers`), so it no longer waits on that blocker, though the tracker still lists it. The freed run starts, its card says "Not waiting on <key>: the planner broke a wait cycle here (<reason>)", and a second tracker comment says which relation and why. A machine with no planner still asks a person to remove a relation.
