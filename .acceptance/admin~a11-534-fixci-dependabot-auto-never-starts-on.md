`dependabot-auto` no longer runs on `pull_request_target`, which GitHub refuses to start on a public repository by default (A11-534, step 2 of 3). agent-org takes `@a11ign/toolchain` 0.16.0, which generates the workflow on `workflow_run` of `ci` only, and its two Octo STS policies are rewritten to the `workflow_run` event and the `ref:refs/heads/main` subject that 0.16.0's `dependabot-config --check` requires. The approve policy keeps its `job_workflow_ref` pin to `main`, `actor_id: "49699333"` and `actor: dependabot\[bot\]`, and both keep agent-org's immutable ids. Every exact `@a11ign/toolchain@<version>` install under `.github/workflows/` (`ci.yml`, `request-thread-repeat.yml`, `sandbox-repeat.yml`) names 0.16.0, as A11-426's bump moved them together.

Acceptance:
```bash
! grep -n 'pull_request_target' .github/workflows/dependabot-auto.yml .github/chainguard/dependabot-approve.sts.yaml | grep -v ':\s*#'
test "$(node -p 'require("./node_modules/@a11ign/toolchain/package.json").version')" = 0.16.0
test "$(grep -c '"@a11ign/toolchain@0.16.0"' .github/workflows/ci.yml)" = 3
test "$(grep -rhoE '@a11ign/toolchain@[0-9]+\.[0-9]+\.[0-9]+' .github/workflows | sort -u)" = "@a11ign/toolchain@0.16.0"
pnpm exec dependabot-config --check
npx rstest run --config scripts/rstest/rstest.config.ts src/packaging/dependabot-config.test.ts
grep -F 'subject: repo:a11ign@320310787/agent-org@1388747923:ref:refs/heads/main' .github/chainguard/dependabot-approve.sts.yaml
grep -F 'actor_id: "49699333"' .github/chainguard/dependabot-approve.sts.yaml
grep -F 'subject_pattern: repo:a11ign@320310787/agent-org@1388747923:ref:refs/heads/main' .github/chainguard/dependabot-guard.sts.yaml
npm run typecheck
```

Mutation: put `event_name: pull_request_target` back in `.github/chainguard/dependabot-approve.sts.yaml`, and `pnpm exec dependabot-config --check` and `src/packaging/dependabot-config.test.ts` fail, naming `claim_pattern.event_name`.

Consumer-declaration: none -- no host file key or contract changes; a repository workflow, its trust policies and a dev dependency.
