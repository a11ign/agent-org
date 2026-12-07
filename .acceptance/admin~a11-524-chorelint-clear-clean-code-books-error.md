Step 14 of 42 of A11-524, part 3 of A11-522: the 81 reports of `clean-code-book/error-handling-is-one-thing` and the 37 of `clean-code-book/max-block-statements` in the 16 files of `src/row-file`, `src/run-eval` and `src/ticket-port` that the plan names are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 2,817 -> 2,736 (81) and `max-block-statements` 2,839 -> 2,802 (37) on the merge base's totals. No rule is configured differently, and no `eslint-disable` or suppression entry is added. No new test is written.

The block runs typecheck and lint, runs 40 test files against a copy of the fixture project (with a stand-in `tailscale` first on `PATH`), prints the two rules' totals on the merge base and on this branch, and fails unless they fell by exactly 81 and 37 and none of the step's files keeps an entry for either rule. The test files are those changed, those that import a changed source directly, and those that import `src/row-file.ts`, the command over the three `row-file` sources. None is left out. On the fixture project 89 tests in them skip (it has no `packages/` tree); the pull request says how they went against a copy of a11ign's checkout.

Acceptance:
```bash
npm run typecheck && npm run lint || exit 1
P="$(mktemp -d)"; B="$(mktemp -d)"; BEFORE="$(mktemp)"
trap 'rm -rf "${P:?}" "${B:?}"; rm -f "${BEFORE:?}"' EXIT
cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|g" "$P/.agent-org/host.json"
git -C "$P" init -q && git -C "$P" add -A && git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture || exit 1
printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" node_modules/.bin/rstest run --config scripts/rstest/rstest.config.ts plugins/atomic-reviewer/two-pools.test.ts plugins/github/review-claim-read-cache.test.ts plugins/github/review-claims.test.ts src/blast-radius.test.ts src/class-repeat-files-row.test.ts src/defect-class-line.test.ts src/duplicate-row.test.ts src/packaging/adopter-docs.test.ts src/packaging/pipeline-lane-authorship.test.ts src/packaging/primary-milestone-adopter-rows.test.ts src/packaging/project-vocabulary.test.ts src/packaging/row-file-bare-rstest-run.test.ts src/packaging/row-file-refuses-duplicate-title.test.ts src/packaging/row-file-refuses-unreadable-wait.test.ts src/packaging/row-file.test.ts src/packaging/spec-block-refusal.test.ts src/packaging/tracker-leak-refusal.test.ts src/packaging/wait-release-states.test.ts src/provider-low-confidence.test.ts src/ready-region-repo-promote.test.ts src/ready-region-repo.test.ts src/row-file-board.test.ts src/row-file-roadmap.test.ts src/run-eval.test.ts src/run-eval/diff-score.test.ts src/run-eval/key.test.ts src/run-eval/local-review.test.ts src/run-eval/pre-review-bar.test.ts src/run-eval/sandbox.test.ts src/run-eval/set.test.ts src/run-eval/worker.test.ts src/spec-lint-promotion.test.ts src/spec-lint-retro.test.ts src/state-label-exactly-one.test.ts src/sweep-window.test.ts src/ticket-port/review-claim.test.ts src/ticket-port/ticket-port.test.ts src/unpark-satisfied.test.ts src/unsplit-done-when-post-merge.test.ts src/unsplit-done-when.test.ts
tests=$?
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const claimed = { "clean-code-book/error-handling-is-one-thing": 81, "clean-code-book/max-block-statements": 37 };
  const files = ["src/row-file/issue-body-and-region-checks.ts", "src/row-file/roadmap-and-milestone-checks.ts", "src/row-file/title-kind-and-label-refusals.ts", "src/run-eval/codex-reviewer.ts", "src/run-eval/diff-score.ts", "src/run-eval/key.ts", "src/run-eval/local-review.ts", "src/run-eval/pre-review-bar.test.ts", "src/run-eval/pre-review-bar.ts", "src/run-eval/sandbox.test.ts", "src/run-eval/set.ts", "src/run-eval/worker.test.ts", "src/run-eval/worker.ts", "src/ticket-port/review-claim.test.ts", "src/ticket-port/review-claim.ts", "src/ticket-port/ticket-port.test.ts"];
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const [r, fell] of Object.entries(claimed)) {
    console.log(r + ": " + total(was, r) + " -> " + total(now, r));
    if (total(was, r) - total(now, r) !== fell) bad = true;
    for (const f of files) if (now[f]?.[r]) { console.log("still an entry: " + f + " " + r); bad = true; }
  }
  if (bad) process.exit(1);
' "$BEFORE"
status=$?
[ "$tests" -eq 0 ] || exit "$tests"
exit "$status"
```
