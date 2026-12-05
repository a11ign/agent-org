A plan's `## After-merge checks` section that the board refuses a second time is no longer headed for a 24-hour `session` wait on the person (A11-493, F5 of `docs/human-waits.md`). The section's second send-back now asks the planner to convert the refused checks to `agent` checks (`CONVERT_TO_AGENT` in `src/ticket-mode/pool-plan-send-back.ts`, in both `plan-refused-<n>.md` and the one-line prompt). A `person` check that names an item of the escalation list is kept as it is. A third refusal ends the run like any refusal past the cap: `needs-human`, with no escalation item, shown as "Off the escalation list:". `handToSession`, `HAND_OFF_MS` and the session ask are removed, so no refusal declares a `session` wait.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool-plan-send-back.test.ts
npm run typecheck
npx eslint src/ticket-mode/pool-plan-send-back.ts src/ticket-mode/pool-plan-send-back.test.ts
! grep -rn -e handToSession -e HAND_OFF_MS -e "so the person's session is asked" src ui
grep -F '| fixed (A11-493) |' docs/human-waits.md
grep -F '**Fallback in place: A11-493.**' docs/human-waits.md
```

Mutation: in `sendBack`, set `convert` to `false`. The cases "a second refusal of the After-merge checks section asks the planner to convert…" and "…the second converts, and the third ends the run" then fail on the missing conversion text.
