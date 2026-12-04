A pull request rebased onto main with the same patch keeps the reviewer's approval (A11-482). The board asks the code host whether the reviewer's APPROVED verdict stands at another commit with the head's patch (`readEqualPatchApproval`, code host contract 4.3). When it does, the board records it for the new head (`reviewerMemory.carried`), starts no reviewer, says no verdict is unposted, and asks the arm bot once (`requestStackMerge`). The card then reads the head approved while GitHub's review decision still counts it. The verdict door's refusal at a standing approval says `approved at equal patch` and names no `product-manager`. The reviewer prompt says to end with that line and to write the verdict file at the top of the checkout. The `gh` wrapper's read-cache store is silent when it cannot write.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool-equal-patch.test.ts plugins/github/equal-patch-approval.test.ts src/packaging/door-refuses-second-review.test.ts plugins/atomic-reviewer/prompt.test.ts src/packaging/gh-read-cache.test.ts plugins/github/no-per-pull-reads.test.ts
test "$(grep -c product-manager plugins/github/reviewer/pr-review-verdict.sh)" = 0
npx tsc --noEmit
```

Mutation: make `carryEqualPatchApproval` return false and the same-patch rebase, restart, refusal-after-start and arm-bot-retry cases in `pool-equal-patch.test.ts` fail; swap the redirections in `read_cache_store` back and the A11-482 case in `gh-read-cache.test.ts` fails.

Consumer-declaration: none -- no host file key changes; the code host contract gains an optional operation (4.3), which a plugin of 4.2 reads as "cannot say".
