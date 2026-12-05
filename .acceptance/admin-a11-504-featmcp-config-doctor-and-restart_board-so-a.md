`agent-org mcp` gains `config`, `doctor` and `restart_board` (A11-504), so a host setting is read, changed and put in force with no ssh.

- `config` reads `GET /api/settings/keys?path=<dotted path>` (`src/ticket-mode/settings-key-route.ts`): the Settings page's rows at or under the path, each with its value, source, `applies` and in-force sentence. A row whose schema marks it a secret, or whose last segment names a key path, token, secret or password, answers only `set (masked; the file exists)`, `set (masked; the file is missing)`, `set (masked)` or `not set`: masked in the route, so a key path never leaves the instance. A key read only when the board starts says so and names `restart_board`.
- `config` with `set` sends `POST /api/settings/set`: `previewEdit` first (a value the readers refuse is a 400 that writes and records nothing); without `confirm: true` the preview; with it, `recordDecision` writes ``Set `<key>` in host.json from `<old>` to `<new>`: <reason>`` into the ticket's Decisions, masked, and only then `saveEdit` writes the key with its backup `host.json.bak` and the file's own mode.
- `doctor` reads `GET /api/doctor` (`src/ticket-mode/doctor-route.ts`), which runs the After-merge sweep's doctor child (`hostDoctorLines`), now printing each check's `warning` and `fix`; one doctor at a time. Concise: FAIL and WARN rows only.
- `restart_board` runs in the MCP process, reading the queue view's `live` (`liveRunsOf` in `src/ticket-mode/queue/live-runs.ts`, the rule `liveRunCount` is now derived from, so writer and publish runs count): refused without `confirm: true`, refused while any run is `starting` or `running` (naming each) or when the queue cannot be read; else `restartService("instance")`, then `ui` when it runs, then waits up to 90 s for `GET /api/health`.
- The hook refuses the three routes to every run (`BOARD_SETTINGS_ROUTE_REFUSAL`); `restart_board` is in `OWN_TOOL_NAMES`.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/settings-key-route.test.ts src/ticket-mode/doctor-route.test.ts src/ticket-mode/hook-settings-routes.test.ts src/ticket-mode/after-merge/host-doctor.test.ts src/ticket-mode/settings-edit.test.ts src/mcp/config-tools.test.ts src/mcp/doctor-tool.test.ts src/mcp/restart-tool.test.ts src/mcp/server.test.ts src/mcp/board-client.test.ts src/ticket-mode/hook-mcp.test.ts src/ticket-mode/loop-load-routes.test.ts src/ticket-mode/queue.test.ts src/ticket-mode/pool-figures.test.ts
```

Mutation (each was run, and each fails the named test):
- Turn masking off in `keyRowOf`: `settings-key-route.test.ts` fails (1 of 8).
- Leave writer runs out of `liveRunsOf`: `restart-tool.test.ts` fails (1 of 9).
- Write without `confirm: true`: `config-tools.test.ts` fails (1 of 7).

Live check (After merge, by a person with their own board key once the release is installed): from a session with no ssh, `config(path: "tickets.providers.tracker.ticketLabel", set: "<label>", ticket: "A11-504", confirm: true)` answers `set ... recorded the decision in A11-504's Decisions ...`, and `restart_board(confirm: true)` answers `restarted the instance ...; the board answers again after <n> s`. Quote both on A11-504.
