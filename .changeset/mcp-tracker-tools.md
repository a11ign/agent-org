---
"agent-org": minor
---

`agent-org mcp` writes the tracker through the board (A11-476): `file_ticket` files a ticket in the parent's team (else `tickets.pick`'s, else the workspace's only one) with the instance's ticket label, the new Linear setting `tickets.providers.tracker.ticketLabel`; `comment` posts a comment; `set_state` moves a ticket to a state by name; and `link` records that one ticket blocks another, is related to it, or is a duplicate of it. Each needs `confirm: true`, and `set_state` and `link` record the person's reason in the ticket's Decisions before they act. `search_tickets` takes `state: "any"` to include closed tickets. Tracker contract 1.10 adds the optional `createTicket`, `setState`, `link` and a `closed` search; a 1.9 tracker still loads and refuses the writes by name.
