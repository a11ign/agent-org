`agent-org mcp`'s `needs_attention` lists approved pull requests stuck out of the merge queue the way the chairman's `stuck.sh` did (A11-481). The watch's `markedHeads` (`src/ticket-mode/board-view/not-merging.ts`) stamps `PullHead.armedBlockedSince` on an open, approved head that is armed, BLOCKED, not queued, not conflicting and not red, whatever its pending checks, and `PullHead.unarmedSince` on one that is not armed; each is kept at the same head and reading and dropped otherwise, and dropped once older than 15 minutes for a pull request into another branch than the default one (the merge flow is asked only then, as for the card). The pure board-view module `src/ticket-mode/board-view/out-of-queue.ts` selects a run's pull requests whose stamp is older than the limit and words them. `needs_attention` (`src/mcp/needs-attention.ts`) lists them under `not-merging` past `STUCK_MINUTES` (20), each pull request once, with `respond(key)`. Crashed runs that hold tickets and session asks keep their code, with a test per kind.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/mcp/needs-attention.test.ts src/ticket-mode/board-view/not-merging.test.ts src/ticket-mode/board-view/out-of-queue.test.ts src/ticket-mode/board-view/not-merging-watch.test.ts
npm run typecheck
npx eslint src/mcp/needs-attention.ts src/mcp/needs-attention.test.ts src/mcp/read-tools.ts src/ticket-mode/board-view/not-merging.ts src/ticket-mode/board-view/not-merging.test.ts src/ticket-mode/board-view/out-of-queue.ts src/ticket-mode/board-view/out-of-queue.test.ts src/ticket-mode/board-view/view-types-and-filters.ts
```

Live check (the Done-when, after merge, by a verifier run once the release is installed): over a day, every pull request or run the host's `stuck.sh` and `crashed.py` print, held by a board run, is matched to a `needs_attention` item (`detail: true`); quote any that is not.
