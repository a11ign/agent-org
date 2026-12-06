Step 1 of 21 of A11-528: the 109 reports of the four naming rules in 24 files of `plugins/atomic-reviewer` and `plugins/github` are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `clean-code-book/name-length-matches-scope` 2,942 -> 2,869 (73), `id-denylist` 1,206 -> 1,186 (20), `clean-code-book/no-flag-argument` 158 -> 144 (14), `clean-code-book/no-number-series-names` 128 -> 126 (2). No rule is configured differently, and no `eslint-disable` or suppression entry is added. Only identifiers change: no string, log line or message does, and a flag argument of a test helper becomes an options object whose field names the choice, with every caller changed.

The block runs typecheck and lint, loads every changed source file under Node's type stripping, runs the 24 test files that are changed or import a changed file directly (with a stand-in `tailscale` first on `PATH`), and prints the four rules' totals on the merge base and on this branch. It fails unless each dropped by exactly the number above and none of this step's files has an entry for any of the four rules.

Acceptance:
```bash
npm run typecheck && npm run lint
for f in plugins/atomic-reviewer/prompt.ts plugins/github/reviews.ts plugins/github/rows/adapter.ts plugins/github/rows/audit-reads.ts plugins/github/rows/branch-sweep-calls.ts plugins/github/rows/closed-row-page.ts plugins/github/rows/gate-closed-reads.ts plugins/github/rows/gate-row-reads.ts ; do node --input-type=module -e "await import('./$f')" || exit 1; done
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts plugins/atomic-reviewer/checks.test.ts plugins/atomic-reviewer/ci-rule.test.ts plugins/atomic-reviewer/codex-trust.test.ts plugins/atomic-reviewer/onboard.test.ts plugins/atomic-reviewer/port.test.ts plugins/atomic-reviewer/prompt.test.ts plugins/atomic-reviewer/review-command.test.ts plugins/atomic-reviewer/reviewer-dialog.test.ts plugins/atomic-reviewer/two-pools.test.ts plugins/github/app-token.test.ts plugins/github/code-host.test.ts plugins/github/equal-patch-approval.test.ts plugins/github/identity-checks.test.ts plugins/github/merge-flow.test.ts plugins/github/onboard.test.ts plugins/github/pull-feedback.test.ts plugins/github/pull-snapshot.test.ts plugins/github/reviews.test.ts plugins/github/rows/adapter.test.ts plugins/github/rows/audit-rows.test.ts plugins/github/rows/board-filed-row.test.ts plugins/github/rows/close-rows-sweep-retry-process.test.ts plugins/github/rows/closed-row-page.test.ts src/ticket-mode/escalation.test.ts || exit 1
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before, ...args] = process.argv.slice(1);
  const rules = ["clean-code-book/name-length-matches-scope", "id-denylist", "clean-code-book/no-flag-argument", "clean-code-book/no-number-series-names"];
  const claimed = { "clean-code-book/name-length-matches-scope": 73, "id-denylist": 20, "clean-code-book/no-flag-argument": 14, "clean-code-book/no-number-series-names": 2 };
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) { console.log(r + ": " + total(was, r) + " -> " + total(now, r)); if (total(was, r) - total(now, r) !== claimed[r]) bad = true; }
  for (const f of args) for (const r of rules) if (now[f]?.[r]) { console.log("still suppressed: " + f + " " + r); bad = true; }
  if (bad) process.exit(1);
' "$BEFORE" plugins/atomic-reviewer/checks.test.ts plugins/atomic-reviewer/codex-trust.test.ts plugins/atomic-reviewer/onboard.test.ts plugins/atomic-reviewer/prompt.ts plugins/atomic-reviewer/review-command.test.ts plugins/atomic-reviewer/reviewer-dialog.test.ts plugins/atomic-reviewer/two-pools.test.ts plugins/github/app-token.test.ts plugins/github/code-host.test.ts plugins/github/equal-patch-approval.test.ts plugins/github/identity-checks.test.ts plugins/github/merge-flow.test.ts plugins/github/onboard.test.ts plugins/github/pull-feedback.test.ts plugins/github/pull-snapshot.test.ts plugins/github/reviews.ts plugins/github/rows/adapter.ts plugins/github/rows/audit-reads.ts plugins/github/rows/board-filed-row.test.ts plugins/github/rows/branch-sweep-calls.ts plugins/github/rows/close-rows-sweep-retry-process.test.ts plugins/github/rows/closed-row-page.ts plugins/github/rows/gate-closed-reads.ts plugins/github/rows/gate-row-reads.ts 
rm -f "${BEFORE:?}"
```
