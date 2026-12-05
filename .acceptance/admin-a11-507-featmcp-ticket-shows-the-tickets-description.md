`agent-org mcp`'s `ticket` shows the ticket's own text, and `unlink` removes a relation (A11-507).

- `ticket` with `text: true` reads the board's new `GET /api/tracker/<KEY>/text` route (`src/ticket-mode/tracker-read-route.ts`), which reads through the enabled tracker's source (`read`, and `readComments` where the source has it). The answer keeps the run's lines, then the ticket's `## Decisions (...)` sections (oldest dropped first when they do not fit), the rest of the description cut to fit, and the newest three comments, within 2 KB, ending with a line that `detail: true` gives everything whenever anything was cut (`src/mcp/ticket-text.ts`).
- `ticket` with `text: true` and `detail: true` answers JSON with the run, the whole description and every comment, oldest first; the run log and then the oldest comments are trimmed to fit 200 KB, never the description.
- A ticket with no run on the board (the queue read's 404) is read from the tracker: its title, state and address. With a run and no `text`, `ticket` answers exactly as before and does not read the tracker.
- `unlink(key, other, kind, reason, who?, confirm)` sends the board's `POST /api/tracker/<KEY>/unlink`, which checks what `link` checks in the same order, records "Removed the relation: <KEY> <relation> <OTHER>: <reason>" in key's Decisions, and only then calls tracker contract 1.12's new optional `unlink`. A relation the tracker does not have answers "no relation: ... so nothing was removed; recorded the decision".
- The fake tracker and the Linear plugin (`unlinkIssues`, `issueRelationDelete` by the relation's id) implement `unlink`; the conformance suite checks it. The hook refuses the unlink route and the `unlink` tool to every run, and lets the read of a ticket's text through.

Acceptance:
```bash
set -e
pnpm install --frozen-lockfile
pnpm run typecheck
npx rstest run --config scripts/rstest/rstest.config.ts src/mcp/ticket-text.test.ts src/ticket-mode/tracker-read-route.test.ts src/ticket-mode/tracker-write-route.test.ts src/mcp/tracker-tools.test.ts src/mcp/read-tools.test.ts src/ticket-mode/hook-tracker-routes.test.ts src/plugins/fakes/tracker.test.ts plugins/linear/tracker-writes.test.ts plugins/linear/conformance.test.ts plugins/github-issues/conformance.test.ts src/ticket-mode/fault-injection/fault-tracker.test.ts src/mcp/server.test.ts src/plugins/built-in.test.ts src/plugins/registry.test.ts plugins/linear/index.test.ts
pnpm exec eslint src/mcp/ticket-text.ts src/mcp/read-tools.ts src/mcp/tracker-tools.ts src/ticket-mode/tracker-read-route.ts src/ticket-mode/tracker-write-route.ts src/plugins/fakes/tracker.ts src/plugins/conformance/tracker.ts src/plugins/contracts/tracker.ts plugins/linear/tracker-writes.ts
```

Live check (After merge, by a verifier run once the release is installed on the host): `ticket {key:"A11-462", text:true}` shows a Decisions line of A11-462; `link` A11-507 related A11-462, then `unlink` it with `confirm: true`: quote "removed: ..." and the "Removed the relation" line in A11-507's Decisions.
