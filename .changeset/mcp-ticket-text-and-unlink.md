---
"agent-org": minor
---

`agent-org mcp`'s `ticket` shows the ticket's own text, and `unlink` removes a relation (A11-507), so a person's session reads a ticket's Decisions and comments, and clears a stale blocker, with no ssh. `ticket` with `text: true` adds the ticket's `## Decisions (...)` sections, the rest of its description cut to fit, and its newest three comments, within 2 KB, read through the board's new `GET /api/tracker/<KEY>/text` route and the enabled tracker's source; `detail: true` gives the whole description and every comment as JSON. A ticket with no run on the board is now read from the tracker instead of refused. `unlink` (key, other, kind, reason, `confirm: true`) records "Removed the relation: ..." in key's Decisions first, then removes the relation through tracker contract 1.12's new optional `unlink`, which the fake and the Linear plugin implement, and says so when there was none.
