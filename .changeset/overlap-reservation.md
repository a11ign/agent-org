---
"agent-org": minor
---

A queued run that has waited on file overlap for `tickets.overlapReserveMinutes` (30 by default) holds a reservation on its files: no newer queued run whose files overlap them starts ahead of it, so one run can no longer be overtaken again and again by newer runs that each block it in turn. Runs already at work are not stopped, a run that touches none of the reserved files is not held, reservations go oldest first, and Start anyway passes one. The held run's card reads "Reserved by <key> since <hh:mm> UTC: both touch <files>", and the run that holds it says "Holds a reservation since <hh:mm> UTC".
