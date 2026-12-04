---
"agent-org": minor
---

`agent-org mcp` gains `add_decision(key, text, who?)` (A11-467, step 2 of 2): it appends a person's decision to the ticket's Decisions through the board's tracker, as `## Decisions (<who>, <date>)` with one `**Decision:**` bullet, so a decision is recorded in the ticket before anything acts on it. It calls a new board route, `POST /api/queue/<KEY>/decision` with `{ text, who? }`, which needs no run on the board, places and de-duplicates the entry as the answer route does, and answers 400 for a malformed request or a tracker that cannot edit text, 404 for a ticket the tracker does not have, 409 while another decision for the same ticket is being written, 503 when the tracker cannot be read and 502 when it refuses the write. The ticket hook already refuses every run a call to `/api/queue/<KEY>/<verb>`, and now refuses `add_decision` under any server name too.
