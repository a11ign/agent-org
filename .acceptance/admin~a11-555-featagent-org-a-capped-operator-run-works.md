The board starts a capped, one-shot operator session every 30 minutes that works the routine items of `needs_attention` (a red pull request is responded to, a crashed run retried, a ticket the board filed queued on the saved choice, a dependency bot's pull request rebased, a failed required check rerun, a ticket linked or commented) and routes the escalation list to the chairman. The model answers JSON only; the board carries out each action through the chairman's own tools under `runsPerDay` and `actionsPerRun`, logs every line as `operator: …`, and records each run's cost in `operator-runs.json`.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/operator src/ticket-mode/pull-rerun-route.test.ts src/mcp/pull-rerun-tools.test.ts src/ticket-mode/hook-pull-routes.test.ts src/mcp/server.test.ts src/ticket-mode/settings.test.ts src/ticket-mode/config-schema.test.ts src/ticket-mode/server.test.ts src/ticket-mode/board-log-route.test.ts src/mcp/log-tools.test.ts
npm run typecheck
npx eslint src/ticket-mode/operator src/ticket-mode/pull-rerun-route.ts src/ticket-mode/config-schema-operator.ts src/mcp/pull-rerun-tools.ts
```

Consumer-declaration: one new optional host file key, `tickets.operator` (`{ enabled?, runsPerDay?, actionsPerRun?, model?, maxBudgetUsd? }`: true or false, default true; a whole number of 0 or more, default 24; a whole number above 0, default 8; one word, default `haiku`; a number above 0, default 0.5; a bad value refuses the board's start by name), documented in `docs/guide/configuration.md` and `config-schema.ts`. A new board-owned file, `operator-runs.json`, in the state directory. A new log kind, `operator`, for `board_log`. Two new board routes, `POST /api/pulls/rerun` and `POST /api/pulls/rebase`, and two MCP tools, `rerun_checks` and `ask_rebase`, which `ticket:hook` refuses to every run.

## After merge

One check, from the plan's "After-merge checks": "For one week, routine needs-attention items are cleared within an hour with no person acting, within the cap." It is not a merge condition and not a person's job (the ticket's Decisions (the planner, 2026-12-06): reviewers do not block a pull request on it). It needs a published release, so it cannot run before one is installed.

- **Verifier:** an `agent` run, which the board starts once this change is in a release installed on the host.
- **Window:** 7 days from the install.
- **Procedure the verifier follows:**
  1. Read `operator-runs.json` in the board's state directory for the 7 days. For each UTC day, count the records (runs started) and check the count is at most `tickets.operator.runsPerDay`; for each record, check `actions.length` is at most `tickets.operator.actionsPerRun`. Sum `costUsd` and report it.
  2. Read `board_log(kind: "operator")` for the same window: every action line starts `operator: `, and each run ends with an `operator: run ended: …` line.
  3. For each routine item the log shows acted on (`respond`, `retry`, `queue`, `rerun` or `rebase`), confirm from the board log or `needs_attention` that it left the list within 1 hour of first being listed, with no `respond`/`retry`/`queue` by anyone but `operator` in between.
- **Result:** the verifier records `passed` or `failed` with one line of evidence through `POST /api/after-merge/A11-555/1` with `{ "result": "passed" | "failed", "evidence": "<one line>", "by": "agent" }`. It is `failed` if a day is over `runsPerDay`, a run is over `actionsPerRun`, or a routine item stayed listed over an hour while the operator was enabled and under its caps.
