The stack-retarget sweep keeps a stacked pull request's base when an earlier pull request from the base's branch name merged but the branch has since moved to a commit not on the default branch (A11-466). A base whose head is the merged commit, is on the default branch, or is deleted is still retargeted to the default branch.

Acceptance:
```bash
A11Y_PRIVATE_TMP_BASE="$(mktemp -d)" npx rstest run --config scripts/rstest/rstest.config.ts plugins/github/stack-retarget.test.ts plugins/github/stack-live-check.test.ts
```

Mutation: make `baseKindOf` return "merged" whenever a merged pull request exists (drop the `mergedAtHead || headOnDefault()` test), and the A11-466 "keeps its base" test fails.

Consumer-declaration: none -- no host file key or contract changes.
