`auto-arm.yml` stops using `pull_request_target`, which GitHub refuses to start on a public repository by default since 2026-12-04 (every run since ended `startup_failure`; #2158 and #2105 sat approved and unarmed). Pull-request events, including lifting a `hold:` label, now reach `relay` on `pull_request`, which mints nothing and dispatches `main`'s copy; `arm-approved` is the only arming job and arms only an approved, unheld pull request. The Octo STS policy admits only `workflow_dispatch` on `main`. Chairman's decision 2026-12-05: fix it in the workflows, and leave GitHub's default restriction on.

Acceptance:
```bash
AGENT_ORG_HOST="${AGENT_ORG_HOST:?}" npx rstest run --config scripts/rstest/rstest.config.ts src/packaging/auto-arm-octo-sts.test.ts src/packaging/auto-arm-stack-merge.test.ts src/packaging/auto-arm-workflow-honours-hold.test.ts src/packaging/outside-arm.test.ts src/packaging/auto-arm-token.test.ts
npm run typecheck
npm run lint
! grep -n 'pull_request_target' .github/workflows/auto-arm.yml .github/chainguard/auto-arm.sts.yaml | grep -v '^[^:]*:[0-9]*:\s*#'
grep -nE 'types: \[.*unlabeled' .github/workflows/auto-arm.yml
grep -n '^  event_name: workflow_dispatch$' .github/chainguard/auto-arm.sts.yaml
```
