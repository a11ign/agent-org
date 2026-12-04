A review tree whose pull request has a `ui/` package is given `ui/node_modules` and the Playwright chromium by the tick (`linkPrimaryDependenciesAsync`, the form the board runs; a failed step starts the tree with a note), and a reviewer that ended with no verdict file and whose prompt failed or wrote none is replaced by one fresh reviewer for its head, once per head (`startFreshReviewer` in `unpostedVerdict`), instead of waiting for a person (A11-459).

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/packaging/review-tree-ui-dependencies.test.ts src/ticket-mode/pool.test.ts
```

Mutation: make `linkPrimaryDependenciesAsync` return after `linkReviewDependencies` and the ui/ test fails on the install calls; make `unpostedVerdict` return `surfaced(NO_VERDICT_FILE)` where it calls `startFreshReviewer` and the pool tests fail on the second start.

Consumer-declaration: none -- no host file key or contract changes. `reviewers.json` gains an optional `fresh` mark on a `reposts` entry, which a file written before reads as absent.
