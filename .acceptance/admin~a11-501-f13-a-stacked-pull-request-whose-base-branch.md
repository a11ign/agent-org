A stacked pull request whose base branch is gone with nothing merged from it is no longer left for a person to retarget (A11-501, F13 of `docs/human-waits.md`). In `retargetSteps` (`plugins/github/stack-retarget.ts`), a `gone` base is first held from every arm bot by the label `hold:gone-base` (made when the repository has none), then moved to the repository's default branch with `gh pr edit --base` and read back, as a `merged` base is. The note `Held for a gone base: …` keeps the board's stack merge off it and records the newest verdict before the hold; the hold and its note are lifted once a review is submitted after that. A hold that cannot be put on moves nothing; a retarget that fails stays held and is tried again; a pull request found with the label and no note is held again. Only a base the run was stacked on is moved, and the head is never touched. `kept`, `ahead` and `merged` bases are unchanged.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts plugins/github/stack-retarget.test.ts src/ticket-mode/pool-stack-merge.test.ts
npm run typecheck
npx eslint plugins/github/stack-retarget.ts plugins/github/stack-retarget.test.ts src/ticket-mode/pool-stack-merge.test.ts
grep -F 'after `hold:gone-base` holds it from the arm bot (A11-501) | none |' docs/human-waits.md
grep -F '**Fallback in place: A11-501.**' docs/human-waits.md
! grep -F 'retarget it by hand' plugins/github/stack-retarget.ts
```
