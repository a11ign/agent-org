The clock's `trace -- --ingest` opens the store LIGHT between hourly re-keying runs (A11-514): `readStoreLight` reads `gh_call` lines for their ids only and parses every other line (a line in another key order is parsed), `appendToStore` never supersedes an id held by id only, and `settleWakeOutcomes` leaves seat wakes to the hourly full run. Every other reader, and the hourly run, read the whole store. The trace pages publisher regenerates for a moved head at most once per `MIN_GAP_MS` (1 h).

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/trace/trace.test.ts src/trace/publish.test.ts src/trace/gh-calls.test.ts src/trace/ingest-state.test.ts src/trace/freshness-healthy-schedules.test.ts src/packaging/trace-compaction-spend.test.ts
npm run typecheck
npx eslint src/trace/store.ts src/trace/trace.ts src/trace/publish.ts src/trace/trace.test.ts src/trace/publish.test.ts
grep -n 'export function readStoreLight' src/trace/store.ts
grep -n 'MIN_GAP_MS' src/trace/publish.ts
```
