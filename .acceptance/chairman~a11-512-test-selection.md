`npm run check:changed` takes one of the host's two suite slots at `nice -n 15 ionice -c 3` before it runs anything (A11-513); `--plan`, a run already inside a slot, and a run off Linux take none. Its test selection no longer follows `import type` / `export type … from` statements, which TypeScript erases (A11-512); a mixed `import { type A, b }` and `import type from "./x"` (a default import named `type`) are still edges.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/packaging/check-changed-selection.test.ts src/packaging/suite-slots.test.ts
npm run typecheck
npx eslint scripts/check-changed.ts scripts/rstest/import-graph.ts src/packaging/check-changed-selection.test.ts
grep -n 'runUnderSlot' scripts/check-changed.ts
grep -n 'TYPE_ONLY_STATEMENT' scripts/rstest/import-graph.ts
```
