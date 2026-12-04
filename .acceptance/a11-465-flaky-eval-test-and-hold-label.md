The `hold:board` label's description is 100 characters or fewer (it was 122, which GitHub refuses with HTTP 422), a test asserts that bound, and the localReview case of `src/run-eval.test.ts` runs its second case in its own world, so it no longer depends on both repos being committed in the same second.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts plugins/github/merge-queue.test.ts src/run-eval.test.ts
```

Mutation: put the old 122-character text back into `HOLD_DESCRIPTION` and the A11-465 test fails on its length assertion.

Mutation: put the localReview test's second case back on the first world (`evaluateTicket(entry, world().deps, OPTIONS(root))`) and it fails every run with `+ undefined - { count: 0, tokens: 0 }`, because each world's commits now name the world, so two worlds never share a sha.
