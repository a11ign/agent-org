`docs/human-waits.md` lists every path in agent-org that hands work to a person, with its file and line, what triggers it, and whether it is an item of the escalation list. A dependency-update writer request that made no ticket three times is now asked again once a day, so that path no longer ends with a person (`dependency-updates/context.ts`, `due`).

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/dependency-updates/sweep.test.ts
```

Mutation: restore `entry.attempts < MAX_ATTEMPTS &&` in `due`, and the A11-462 assertion at the end of the retry test fails (no fourth writer run after a day).
