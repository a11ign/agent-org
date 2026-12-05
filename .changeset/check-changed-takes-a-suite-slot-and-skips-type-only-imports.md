---
"agent-org": patch
---

`npm run check:changed` now runs inside one of the host's two suite slots, at `nice -n 15 ionice -c 3`, as a11ign's `verify` already did (#3536, A11-513). Every ticket run calls it, and nothing limited how many ran at once. On 2026-12-05 three suites and two typechecks ran together on the 16-core host, the load stayed near 30 for over 25 minutes, and the board started nothing. The run restarts itself under the slot, so lint, typecheck and tests all share it. `--plan` takes no slot, `CI` runs as it is, and a machine that is not Linux runs without a slot and says so.

Its test selection no longer follows type-only imports (`import type …`, `export type … from`), which TypeScript erases (A11-512). The whole-program typecheck, which always runs, finds a type the change breaks. On the tree at `5b9c95c2`, the most expensive 10% of one-module changes selected at least 1,048 test files before and 853 now. One `import type` in `worker-files.ts` had put 638 tests behind every change to `board-view/pull-status-and-notes.ts`.
