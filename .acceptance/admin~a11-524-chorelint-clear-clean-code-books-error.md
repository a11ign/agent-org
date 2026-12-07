Step 3 of 42 of A11-524, part 3 of A11-522: the 67 reports of `clean-code-book/error-handling-is-one-thing` and the 59 of `clean-code-book/max-block-statements` in the 40 files of `plugins/github` that the plan names (`plugins/github/rows/class-comment-ops.test.ts` to `plugins/github/sync-gh-guard.test.ts` in path order) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,435 -> 3,368 (67) and `max-block-statements` 3,516 -> 3,457 (59) on the merge base's totals. No rule is configured differently, and no `eslint-disable` or suppression entry is added. Each `try` with its `catch` and `finally` moved into a function of its own, or a block of more than two statements became a call to a function named for what it does. Counts of other rules in these files only fell or stayed.

The block runs typecheck and lint, runs the 37 test files that are the changed test files, the sibling `.test.ts` of each changed file and every test file that imports a changed file directly (with a stand-in `tailscale` first on `PATH`; none of them is in the host-bound set that fails on the base on this host), prints the two rules' totals on the merge base and on this branch, and fails unless `error-handling-is-one-thing` fell by exactly 67, `max-block-statements` by exactly 59, and none of the step's files keeps an entry for either rule.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh
exit 0
' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts plugins/github/event-operations-async.test.ts plugins/github/rows/board-snapshot-rows.test.ts plugins/github/rows/class-comment-ops.test.ts plugins/github/rows/class-row-reads.test.ts plugins/github/rows/closed-row-page.test.ts plugins/github/rows/closing-claim-reads.test.ts plugins/github/rows/closing-merged-window.test.ts plugins/github/rows/closing-rows.test.ts plugins/github/rows/closing-worker-reads.test.ts plugins/github/rows/cross-repo-red-refusal-process.test.ts plugins/github/rows/filing-rows.test.ts plugins/github/rows/gate-pull-reads.test.ts plugins/github/rows/gate-reads.test.ts plugins/github/rows/gate-runner.test.ts plugins/github/rows/gate-stale-blocker.test.ts plugins/github/rows/index.test.ts plugins/github/rows/messaging-rows.test.ts plugins/github/rows/misc-rows.test.ts plugins/github/rows/open-pull-heads.test.ts plugins/github/rows/outside-arm-verdicts.test.ts plugins/github/rows/pipeline-lane-authorship-process.test.ts plugins/github/rows/probe-reads.test.ts plugins/github/rows/project-membership.test.ts plugins/github/rows/required-contexts.test.ts plugins/github/rows/rows-by-label-closed.test.ts plugins/github/rows/rows-by-label-refusal.test.ts plugins/github/rows/rows-by-label.test.ts plugins/github/rows/rows-since-windows.test.ts plugins/github/rows/rows-since.test.ts plugins/github/rows/runners-inherit.test.ts plugins/github/rows/runners.test.ts plugins/github/stack-extension.test.ts plugins/github/stack-live-check-command.test.ts plugins/github/stack-live-check.test.ts plugins/github/stack-merge.test.ts plugins/github/stack-retarget.test.ts plugins/github/sync-gh-guard.test.ts
tests=$?
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const rules = ["clean-code-book/error-handling-is-one-thing", "clean-code-book/max-block-statements"];
  const claimed = { "clean-code-book/error-handling-is-one-thing": 67, "clean-code-book/max-block-statements": 59 };
  const files = ["plugins/github/rows/class-comment-ops.test.ts", "plugins/github/rows/class-comment-ops.ts", "plugins/github/rows/class-row-reads.ts", "plugins/github/rows/closed-row-page.ts", "plugins/github/rows/closing-rows.ts", "plugins/github/rows/cross-repo-red-refusal-process.test.ts", "plugins/github/rows/filing-rows.ts", "plugins/github/rows/gate-closed-reads.ts", "plugins/github/rows/gate-pull-reads.ts", "plugins/github/rows/gate-row-reads.ts", "plugins/github/rows/gate-runner.test.ts", "plugins/github/rows/gate-runner.ts", "plugins/github/rows/index.test.ts", "plugins/github/rows/messaging-rows.test.ts", "plugins/github/rows/misc-rows.ts", "plugins/github/rows/open-pull-heads.ts", "plugins/github/rows/open-pulls.ts", "plugins/github/rows/outside-arm-verdicts.test.ts", "plugins/github/rows/pipeline-lane-authorship-process.test.ts", "plugins/github/rows/pr-hold-calls.ts", "plugins/github/rows/pr-open-calls.ts", "plugins/github/rows/probe-reads.ts", "plugins/github/rows/project-membership.ts", "plugins/github/rows/required-contexts.test.ts", "plugins/github/rows/rows-by-label-refusal.test.ts", "plugins/github/rows/rows-by-label.test.ts", "plugins/github/rows/rows-by-label.ts", "plugins/github/rows/rows-since.ts", "plugins/github/rows/rules-delivery.ts", "plugins/github/rows/runners-inherit.test.ts", "plugins/github/rows/runners.test.ts", "plugins/github/stack-extension.ts", "plugins/github/stack-live-check-command.test.ts", "plugins/github/stack-live-check-command.ts", "plugins/github/stack-live-check.test.ts", "plugins/github/stack-live-check.ts", "plugins/github/stack-merge.ts", "plugins/github/stack-retarget.test.ts", "plugins/github/stack-retarget.ts", "plugins/github/sync-gh-guard.test.ts"];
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
