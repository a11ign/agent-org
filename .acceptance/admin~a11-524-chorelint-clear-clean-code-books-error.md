Step 2 of 42 of A11-524, part 3 of A11-522: the 110 reports of `clean-code-book/error-handling-is-one-thing` and the 71 of `clean-code-book/max-block-statements` in the 40 files of `plugins/github` that the plan names (`plugins/github/app-token.test.ts` to `plugins/github/rows/claim-ops.ts` in path order) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,545 -> 3,435 (110) and `max-block-statements` 3,587 -> 3,516 (71) on the merge base's totals. No rule is configured differently, and no `eslint-disable` or suppression entry is added. Each `try` with its `catch` and `finally` moved into a function of its own that the original function returns from, or a loop body or block of more than two statements became a call to a function named for what it does. Counts of other rules in these files only fell or stayed (`max-lines-per-function` 31, `max-depth` 15, `ai-no-inline-comments` 9, `complexity` 3, `jsdoc-names-every-parameter` 2).

The block runs typecheck and lint, runs the 51 test files that are the changed test files, the sibling `.test.ts` of each changed file and every test file that imports a changed file directly (with a stand-in `tailscale` first on `PATH`; none of them is in the host-bound set that fails on the base on this host), prints the two rules' totals on the merge base and on this branch, and fails unless `error-handling-is-one-thing` fell by exactly 110, `max-block-statements` by exactly 71, and none of the step's files keeps an entry for either rule.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh
exit 0
' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts plugins/atomic-reviewer/onboard.test.ts plugins/github/app-token.test.ts plugins/github/call-counter.test.ts plugins/github/check-runs.test.ts plugins/github/ci-spend.test.ts plugins/github/closed-work.test.ts plugins/github/close-pull.test.ts plugins/github/code-host.test.ts plugins/github/command-exec.test.ts plugins/github/comment-review.test.ts plugins/github/conditional-reads.test.ts plugins/github/conformance.test.ts plugins/github/default-branch-checks.test.ts plugins/github/equal-patch-approval.test.ts plugins/github/event-operations-async.test.ts plugins/github/identity-checks.test.ts plugins/github/index.test.ts plugins/github/merged-findings.test.ts plugins/github/merge-flow-checks.test.ts plugins/github/merge-flow.test.ts plugins/github/merge-queue.test.ts plugins/github/onboard.test.ts plugins/github/pull-feedback.test.ts plugins/github/pull-record.test.ts plugins/github/pull-snapshot.test.ts plugins/github/replies.test.ts plugins/github/repositories.test.ts plugins/github/reviews.test.ts plugins/github/rows/adapter.test.ts plugins/github/rows/arming.test.ts plugins/github/rows/arm-refuses-an-ejected-pr-process.test.ts plugins/github/rows/arm-refuses-open-blocker-process.test.ts plugins/github/rows/audit-rows.test.ts plugins/github/rows/claim-ops.test.ts plugins/github/rows/filing-rows.test.ts plugins/github/rows/index.test.ts plugins/github/wrapper.test.ts plugins/linear/onboard.test.ts plugins/tailscale/onboard.test.ts src/app-role-silent.test.ts src/app-token-cache.test.ts src/install/onboard.test.ts src/packaging/gh-author-fallback.test.ts src/packaging/gh-ledger-per-hour.test.ts src/packaging/host-project-paths.test.ts src/packaging/merge-method-is-one-fact.test.ts src/packaging/merge-queue.test.ts src/ticket-mode/board-view.test.ts src/ticket-mode/closed-work-account.test.ts src/ticket-mode/pool-closed-work.test.ts src/ticket-mode/ticket-comments.test.ts
tests=$?
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const rules = ["clean-code-book/error-handling-is-one-thing", "clean-code-book/max-block-statements"];
  const claimed = { "clean-code-book/error-handling-is-one-thing": 110, "clean-code-book/max-block-statements": 71 };
  const files = ["plugins/github/app-token.test.ts", "plugins/github/app-token.ts", "plugins/github/author-flag.ts", "plugins/github/call-counter.ts", "plugins/github/check-runs.ts", "plugins/github/ci-spend.ts", "plugins/github/close-pull.ts", "plugins/github/closed-work.ts", "plugins/github/code-host.test.ts", "plugins/github/command-exec.test.ts", "plugins/github/conditional-reads.ts", "plugins/github/conformance.test.ts", "plugins/github/default-branch-checks.ts", "plugins/github/equal-patch-approval.test.ts", "plugins/github/equal-patch-approval.ts", "plugins/github/identity-checks.ts", "plugins/github/merge-flow-checks.test.ts", "plugins/github/merge-flow-checks.ts", "plugins/github/merge-flow-command.ts", "plugins/github/merge-flow.ts", "plugins/github/merge-queue.ts", "plugins/github/merged-findings.ts", "plugins/github/onboard.ts", "plugins/github/pull-feedback.ts", "plugins/github/pull-record.ts", "plugins/github/pull-snapshot.test.ts", "plugins/github/pull-snapshot.ts", "plugins/github/replies.ts", "plugins/github/repositories.ts", "plugins/github/rerun-runs.ts", "plugins/github/reviews.ts", "plugins/github/rows/adapter.ts", "plugins/github/rows/approval-reads.ts", "plugins/github/rows/arm-refuses-an-ejected-pr-process.test.ts", "plugins/github/rows/arm-refuses-open-blocker-process.test.ts", "plugins/github/rows/arming.test.ts", "plugins/github/rows/arming.ts", "plugins/github/rows/audit-reads.ts", "plugins/github/rows/branch-sweep-calls.ts", "plugins/github/rows/claim-ops.ts"];
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) {
    console.log(r + ": " + total(was, r) + " -> " + total(now, r));
    if (total(was, r) - total(now, r) !== claimed[r]) bad = true;
    for (const f of files) if (now[f]?.[r]) { console.log("still an entry: " + f + " " + r); bad = true; }
  }
  if (bad) process.exit(1);
' "$BEFORE"
status=$?; rm -f "${BEFORE:?}"; [ "$tests" -eq 0 ] && exit "$status" || exit "$tests"
```
