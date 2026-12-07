Step 6 of 42 of A11-524, part 3 of A11-522: the 5 reports of `clean-code-book/error-handling-is-one-thing` and the 42 of `clean-code-book/max-block-statements` in the 28 files that the plan names (`ui/test/cutover/keyboard.page.test.ts` to `ui/test/updating/updating.page.test.ts` in path order) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,236 -> 3,231 (5) and `max-block-statements` 3,344 -> 3,302 (42) on the merge base's totals. No rule is configured differently, and no `eslint-disable` or suppression entry is added. Only test code and test helpers change.

The block runs the root and UI typecheck and lint, builds the UI, runs the UI test files that are changed or import a changed file directly (the page tests drive Chromium, which `ui:test` needs installed), restores `ui/captures`, prints the two rules' totals on the merge base and on this branch, and fails unless they fell by exactly 5 and 42 and none of the step's files keeps an entry for either rule. No selected file is left out. A stand-in `tailscale` is first on `PATH`.

Acceptance:
```bash
npm run typecheck && npm run lint || exit 1
pnpm --dir ui install --frozen-lockfile && npm run ui:typecheck && npm run ui:build || exit 1
B="$(mktemp -d)"; BEFORE="$(mktemp)"
trap 'rm -rf "${B:?}"; rm -f "${BEFORE:?}"; git checkout -q -- ui/captures' EXIT
printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
(cd ui && PATH="$B:$PATH" pnpm exec rstest run --config rstest.config.ts src/new-ticket/new-ticket-connection.test.tsx src/new-ticket/new-ticket-dialog.test.tsx src/new-ticket/new-ticket-request.test.tsx src/new-ticket/new-ticket-states.test.tsx src/notifications/notifications-queueing.test.tsx src/plugins/attention.test.tsx src/plugins/plugins-states.test.tsx src/run-detail/run-detail-actions.test.tsx src/run-detail/run-detail-css.test.ts src/run-detail/run-detail-lifecycle.test.tsx src/run-detail/run-detail-parity.test.tsx src/runs/after-merge-list.test.tsx src/runs/health-number.test.tsx src/runs/host-alerts.test.tsx src/runs/idle-fill-line.test.tsx src/runs/org-checks.test.tsx src/runs/runs-actions.test.tsx src/runs/runs-critical-path.test.tsx src/runs/runs-draining.test.tsx src/runs/runs-parity.test.tsx src/runs/runs-states.test.tsx src/search/search-palette.test.tsx src/shell/pages-lifecycle.test.tsx src/shell/pages-return.test.tsx src/shell/shell-model.test.ts src/shell/shell.test.tsx src/tickets/tickets-actions.test.tsx src/tickets/tickets-draining.test.tsx src/tickets/tickets-filters.test.tsx src/tickets/tickets-from-search.test.tsx src/tickets/tickets-list.test.tsx src/tickets/tickets-model.test.ts src/tickets/tickets-parity.test.tsx src/tickets/tickets-projects.test.tsx src/tickets/tickets-queueing.test.tsx src/tickets/tickets-readiness.test.tsx src/tickets/tickets-scope.test.tsx src/tickets/tickets-states.test.tsx src/tickets/tickets-unreachable.test.tsx src/updating/drain-banner.test.tsx src/updating/updating.test.tsx test/cutover/keyboard.page.test.ts test/cutover/walk.page.test.ts test/dist.page.test.ts test/lessons/lessons.page.test.ts test/new-ticket/new-ticket.page.test.ts test/notifications/notifications.page.test.ts test/outcomes/outcomes.page.test.ts test/overflow.page.test.ts test/package.test.ts test/parity/parity.page.test.ts test/parity/parity.test.ts test/plugins/badge.page.test.ts test/plugins/conflict.test.ts test/plugins/plugins.page.test.ts test/publish/publish.page.test.ts test/responsive/baselines.test.ts test/responsive/responsive-captures.page.test.ts test/responsive/responsive-pages.page.test.ts test/responsive/responsive-shell.page.test.ts test/responsive/responsive-stand.test.ts test/responsive/responsive-tickets.page.test.ts test/return-visit.page.test.ts test/routes.page.test.ts test/run-detail/run-detail.page.test.ts test/runs/runs-styles.test.ts test/runs/runs.page.test.ts test/screenshots.test.ts test/search/search.page.test.ts test/settings/conflict.test.ts test/settings/settings.page.test.ts test/shell-loop/loop.page.test.ts test/shell.page.test.ts test/tickets-unreachable.page.test.ts test/tickets.page.test.ts test/tokens.test.ts test/updating/updating.page.test.ts)
uitests=$?
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const claimed = { "clean-code-book/error-handling-is-one-thing": 5, "clean-code-book/max-block-statements": 42 };
  const files = ["ui/test/cutover/keyboard.page.test.ts", "ui/test/cutover/keyboard.ts", "ui/test/fixtures.ts", "ui/test/instance-routes.ts", "ui/test/lessons/lessons.page.test.ts", "ui/test/new-ticket/new-ticket.page.test.ts", "ui/test/notifications/notifications.page.test.ts", "ui/test/outcomes/outcomes.page.test.ts", "ui/test/parity/parity.page.test.ts", "ui/test/plugins/badge.page.test.ts", "ui/test/plugins/conflict.test.ts", "ui/test/plugins/plugins.page.test.ts", "ui/test/publish/publish.page.test.ts", "ui/test/responsive/baselines.ts", "ui/test/responsive/layout.ts", "ui/test/responsive/responsive-captures.page.test.ts", "ui/test/responsive/responsive-shell.page.test.ts", "ui/test/run-detail/run-detail.page.test.ts", "ui/test/runs/runs.page.test.ts", "ui/test/screenshots.ts", "ui/test/search/search.page.test.ts", "ui/test/settings/conflict.test.ts", "ui/test/settings/settings.page.test.ts", "ui/test/shell-loop/loop.page.test.ts", "ui/test/shell.page.test.ts", "ui/test/site.ts", "ui/test/tickets.page.test.ts", "ui/test/updating/updating.page.test.ts"];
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
[ "$uitests" -eq 0 ] || exit "$uitests"
exit "$status"
```
