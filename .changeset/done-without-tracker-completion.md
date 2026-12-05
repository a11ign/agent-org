---
"agent-org": patch
---

A worker's `done` on a tracker that has no completion call no longer waits for a person. The board posts the worker's reason and evidence on the ticket as a comment, saying the ticket's state is unchanged, and the run ends `done` in the board's own record. A tracker that cannot comment either still ends the run `done`, and the board's log says no comment was posted (A11-491).
