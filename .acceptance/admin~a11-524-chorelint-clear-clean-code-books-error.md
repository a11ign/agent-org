Step 5 of 42 of A11-524, part 3 of A11-522: the 42 reports of `clean-code-book/error-handling-is-one-thing` and the 43 of `clean-code-book/max-block-statements` in the 34 files that the plan names (`scripts/board-restart-check.ts` to `ui/src/updating/drain-banner.test.tsx` in path order, across `scripts`, `ui/dev` and `ui/src`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,278 -> 3,236 (42) and `max-block-statements` 3,387 -> 3,344 (43) on the merge base's totals. No rule is configured differently, and no `eslint-disable` or suppression entry is added. `scripts/board-update-check.ts`, which did not run on `main` (`deps.watchdog is not a function`), gets the dependencies `update()` asks for and is now type-checked.

The block runs the root and UI typecheck (the root one fails if `board-update-check.ts` lacks a dependency of `update()`) and lint, the root test files that import, are, or name by path a changed script (with a stand-in `tailscale` first on `PATH`), builds the UI and runs the UI test files that are changed, sit beside a changed file or import one directly (one of them drives Chromium), restores `ui/captures`, prints the two rules' totals on the merge base and on this branch, and fails unless they fell by exactly 42 and 43 and none of the step's files keeps an entry for either rule. No selected file is left out.

Acceptance:
```bash
npm run typecheck && npm run lint || exit 1
pnpm --dir ui install --frozen-lockfile && npm run ui:typecheck && npm run ui:build || exit 1
P="$(mktemp -d)"; B="$(mktemp -d)"; BEFORE="$(mktemp)"
trap 'rm -rf "${P:?}" "${B:?}"; rm -f "${BEFORE:?}"; git checkout -q -- ui/captures' EXIT
cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/packaging/check-changed-selection.test.ts src/run-eval/compare.test.ts src/run-eval/pre-review-bar.test.ts src/run-eval.test.ts src/ticket-mode/board-thread-sync-guard.test.ts src/ticket-mode/loop-load-routes.test.ts src/ticket-mode/page-timing.test.ts src/ticket-mode/request-thread-load.test.ts src/ticket-mode/stack-wait.test.ts
tests=$?
(cd ui && PATH="$B:$PATH" pnpm exec rstest run --config rstest.config.ts dev/instance-proxy.test.ts src/api/client.test.ts src/api/session-cache.test.ts src/api/use-poll.test.tsx src/plugins/attention.test.tsx src/run-detail/run-detail-actions.test.tsx src/run-detail/run-detail-checks.test.tsx src/run-detail/run-detail-lifecycle.test.tsx src/run-detail/run-detail-model.test.ts src/run-detail/run-detail-timeline.test.tsx src/runs/health-number.test.tsx src/runs/publish-model.test.ts src/runs/runs-critical-path.test.tsx src/runs/runs-model.test.ts src/runs/runs-states.test.tsx src/search/search-palette.test.tsx src/settings/settings-model.test.ts src/settings/use-choices.test.tsx src/shell/routes.test.ts src/shell/shell-model.test.ts src/shell/shell.test.tsx src/tickets/tickets-model.test.ts src/tickets/tickets-projects.test.tsx src/updating/drain-banner.test.tsx test/plugins/conflict.test.ts test/responsive/responsive-stand.test.ts test/run-detail/run-detail.page.test.ts test/settings/conflict.test.ts test/tokens.test.ts)
uitests=$?
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const claimed = { "clean-code-book/error-handling-is-one-thing": 42, "clean-code-book/max-block-statements": 43 };
  const files = ["scripts/board-restart-check.ts", "scripts/board-update-check.ts", "scripts/check-changed.ts", "scripts/eval-review-local.ts", "scripts/loop-load.ts", "scripts/loop-watch.ts", "scripts/page-timing.ts", "scripts/rstest/import-graph.ts", "scripts/run-eval.ts", "ui/dev/instance-proxy.test.ts", "ui/dev/instance-proxy.ts", "ui/src/api/answer.ts", "ui/src/api/client.test.ts", "ui/src/api/session-cache.test.ts", "ui/src/api/session-cache.ts", "ui/src/api/use-poll.test.tsx", "ui/src/run-detail/run-detail-lifecycle.test.tsx", "ui/src/run-detail/run-detail-model.test.ts", "ui/src/run-detail/run-detail-model.ts", "ui/src/run-detail/use-talk.ts", "ui/src/runs/health-number.test.tsx", "ui/src/runs/runs-model.ts", "ui/src/runs/runs-states.test.tsx", "ui/src/search/search-model.ts", "ui/src/search/search-palette.test.tsx", "ui/src/settings/settings-model.ts", "ui/src/settings/use-choices.ts", "ui/src/settings/use-drafts.ts", "ui/src/shell/routes.ts", "ui/src/shell/shell-model.ts", "ui/src/shell/shell.test.tsx", "ui/src/shell/storage.ts", "ui/src/shell/use-scope-reads.ts", "ui/src/updating/drain-banner.test.tsx"];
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
[ "$uitests" -eq 0 ] || exit "$uitests"
exit "$status"
```
