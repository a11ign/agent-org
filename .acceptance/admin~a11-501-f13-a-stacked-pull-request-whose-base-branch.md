A stacked pull request whose base branch is gone with nothing merged from it is no longer left for a person to retarget (A11-501, F13 of `docs/human-waits.md`). In `retargetSteps` (`plugins/github/stack-retarget.ts`), a `gone` base is moved to the repository's default branch with `gh pr edit --base` and read back, as a `merged` base is. A move that worked is a log line and no note, as the plan decided. A retarget that fails is a `Needs retarget` note and is tried again. The wider diff is left to the pull request's own review, with no extra flag, as the plan decided. Only a base the run was stacked on is moved, and the head is never touched. `kept`, `ahead` and `merged` bases are unchanged.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts plugins/github/stack-retarget.test.ts
npm run typecheck
grep -F 'retargeted to the default branch, as a merged base is (A11-501) | none |' docs/human-waits.md
grep -F '**Fallback in place: A11-501.**' docs/human-waits.md
! grep -F 'retarget it by hand' plugins/github/stack-retarget.ts
! grep -F 'hold:gone-base' plugins/github/stack-retarget.ts docs/human-waits.md docs/guide/ticket-mode.md
```
