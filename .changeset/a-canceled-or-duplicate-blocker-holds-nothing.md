---
"agent-org": patch
---

A canceled or duplicate blocker holds nothing (A11-497). It will never finish, so a queued run no longer waits on it forever for a person: the run starts, on the default branch, and its card says "Not waiting on <key>: it was canceled, so it will never finish" (or "marked a duplicate") in place of "<key> was canceled: a person decides". One set of tracker states ends every wait on a ticket (completed, canceled, duplicate), so a run the board stopped on its worker's ticket wait, a worker's declared ticket wait, the round-cap ticket wait and the wait-state check all end on a duplicate as they did on a cancel, and a failed ticket wait says "marked a duplicate" for one. The round-cap brief leaves duplicate blockers out, as it did canceled ones.
