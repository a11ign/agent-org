---
"agent-org": patch
---

A reviewer that ended with no verdict file and whose one prompt failed or wrote none (a board restart took its pane, say) is replaced by one fresh reviewer for its head, once per head, instead of being surfaced as "verdict not posted" for a person to clear (A11-459). `Repost.fresh` is the mark, kept in `reviewers.json`; a start the host refuses puts it back, and a fresh reviewer that also ends with no file is the failure the run says, as before. The review tree of a pull request whose tree has a `ui/` package now gets `ui/node_modules` (`pnpm install` in `ui/`, frozen to its own lockfile when it has one) and the Playwright chromium (`pnpm exec playwright-core install chromium`, into `~/.cache/ms-playwright`) from the tick, so the UI Acceptance runs under the reviewer's sandbox, which can neither reach the registry nor write the cache. A failed step refuses the tree, and the next tick retries.
