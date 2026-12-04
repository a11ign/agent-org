---
"agent-org": minor
---

The board now notices a wait on a person that names no item of the escalation list. A reviewer surfaced as "verdict not posted", a run waiting on the person's session with no answer, an approved pull request with green checks that is not in the merge queue, a queued ticket held by a run with no pushed branch, and a Needs-you card whose stop names no escalation item each fire the health signal `unrouted-human-wait` once they have lasted more than 30 minutes, naming what waits, since when and why (`GET /api/unrouted-waits`). A kind of wait with no open ticket is filed once in the agent-org project (label Ticket mode) through the ticket writer and queued; the same kind again while that ticket is open is a comment on it, never a second ticket. A kind whose ticket was closed is filed again only if it recurs. A11-461.
