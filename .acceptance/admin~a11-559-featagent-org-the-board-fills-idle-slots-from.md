When free slots have stayed free for more than 15 minutes and nothing queued can start, the board queues ready tickets from the tracker on the saved model and effort, in priority then age order, preferring tickets disjoint from what is running, at most `tickets.idleFill.perDay` (default 10) a UTC day. A ready ticket has the ticket label, is in Todo or Backlog, has `## Acceptance` and `## Done-when`, has no open blocker, no `do not queue` label, and did not end `needs-human`. At the cap the board stops and lists `idle-fill-cap` in needs_attention; the day's count is on the pool bar and in `board_status`; each auto-queue logs `queued by=board reason=idle-fill`; `tickets.idleFill.enabled: false` turns it off.

Acceptance:
```bash
# 3 free slots and 2 ready disjoint tickets: both are queued, each marked by=board reason=idle-fill, with the log line
# A `do not queue` ticket is not queued
# A ticket with an open blocker is not queued
# The 11th of the day is held and listed as idle-fill-cap (one signal, cleared the next UTC day)
# The setting off queues nothing
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/idle-fill/ src/ticket-mode/run-log.test.ts src/ticket-mode/settings.test.ts src/ticket-mode/config-schema.test.ts src/ticket-mode/readme-keys.test.ts src/ticket-mode/hook-pull-routes.test.ts src/ticket-mode/server.test.ts src/mcp/needs-attention.test.ts src/mcp/read-tools.test.ts plugins/linear/linear.test.ts plugins/linear/conformance.test.ts src/plugins/fakes/tracker.test.ts
```

Consumer-declaration: the tracker contract goes 1.12 to 1.13 (an optional `labelled(label)` on the ticket source and an optional `Ticket.createdAt`); the Linear plugin in this repository implements both, a tracker plugin that does not is told once in the board log that it cannot fill idle slots, and a new `tickets.idleFill` setting has a default. `ticket:serve`, the board page and the MCP `board_status` read the new `idleFill` field of `GET /api/queue` in this pull request.
