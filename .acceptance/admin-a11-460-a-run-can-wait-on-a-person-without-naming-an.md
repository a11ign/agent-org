A `working` outcome that waits on a person's session (`waitingOn: [{ session }]`) is refused by the Stop hook unless the item names an item of the escalation list in `escalation`. The briefs say that a fact a command on the host reads is run by the worker, not confirmed by a person.

Acceptance:
```bash
AGENT_ORG_HOST=<a host declaration> npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/escalation-stop.test.ts src/ticket-mode/escalation.test.ts src/ticket-mode/wait-on/wait-parse.test.ts
```

Mutation: make `offListSessionWait` in `src/ticket-mode/hook.ts` return null, and the A11-460 stop test fails on its first assertion (code 2 expected, 0 given).
