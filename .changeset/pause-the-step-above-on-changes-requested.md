---
"agent-org": minor
---

A plan step stacked on the open pull request of the step before it (`stepBase`) is paused while that pull request has changes requested at its head: it, and the next round of a step that has started, starts nothing until the head no longer reads so, and its card says `Paused: step 1 (#811) has changes requested`. A worker that is already running is not stopped. The board reads the review of the pull request below on every sweep and, for a step that is queued and not started, starts a round that answers it on the lower step's branch ahead of the step, once for each head and counted among the board's own rounds; the step is queued again when the round has pushed. A conflict on the pull request below a queued step is answered on that branch too, where it was answered on a branch the step had not made.
