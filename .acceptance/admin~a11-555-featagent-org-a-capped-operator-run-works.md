The board starts a capped, one-shot operator session every 30 minutes that works the routine items of `needs_attention` (a red pull request is responded to, a crashed run retried, a ticket the board filed queued on the saved choice, a dependency bot's pull request rebased, a failed required check rerun, a ticket linked or commented) and routes the escalation list to the chairman. The model answers JSON only; the board carries out each action through the chairman's own tools under `runsPerDay` and `actionsPerRun`, logs every line as `operator: …`, and records each run's cost in `operator-runs.json`.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/operator src/ticket-mode/pull-rerun-route.test.ts src/mcp/pull-rerun-tools.test.ts src/ticket-mode/hook-pull-routes.test.ts src/mcp/server.test.ts src/ticket-mode/settings.test.ts src/ticket-mode/config-schema.test.ts src/ticket-mode/server.test.ts src/ticket-mode/board-log-route.test.ts src/mcp/log-tools.test.ts
npm run typecheck
npx eslint src/ticket-mode/operator src/ticket-mode/pull-rerun-route.ts src/ticket-mode/config-schema-operator.ts src/mcp/pull-rerun-tools.ts
```

Consumer-declaration: one new optional host file key, `tickets.operator` (`{ enabled?, runsPerDay?, actionsPerRun?, model?, maxBudgetUsd? }`: true or false, default true; a whole number of 0 or more, default 24; a whole number above 0, default 8; one word, default `haiku`; a number above 0, default 0.5; a bad value refuses the board's start by name), documented in `docs/guide/configuration.md` and `config-schema.ts`. A new board-owned file, `operator-runs.json`, in the state directory. A new log kind, `operator`, for `board_log`. Two new board routes, `POST /api/pulls/rerun` and `POST /api/pulls/rebase`, and two MCP tools, `rerun_checks` and `ask_rebase`, which `ticket:hook` refuses to every run.
