Step 17 of 21 of A11-528: the 211 reports of the four naming rules in the 37 files of `src/` top level, part 4 (`org-retro-account-pause.test.ts` to `repeating-lines-claim-stall-count.test.ts`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `clean-code-book/name-length-matches-scope` 487 -> 382 (105), `id-denylist` 318 -> 229 (89), `clean-code-book/no-flag-argument` 18 -> 13 (5), `clean-code-book/no-number-series-names` 32 -> 20 (12). No rule is configured differently, and no `eslint-disable` or suppression entry is added; no other rule's count rises (`max-params` falls by one, 921 -> 920, because `readoutOf` in `repeating-lines-blocking-impact.test.ts` now takes its two optional values as one options object). Only identifiers change, and the 5 boolean parameters of test helpers become options objects whose field names the choice, with every caller changed (`tick(prs, { enabled })`, `decided(prs, { prOwnerRouting })`, `pruneOfPushedTree(name, pulls, { holdOpenPr })`, `commits({ shippedFirst })`, `readoutOf(holder, rows, { heldRows, open })`). Fourteen files that are not tests are touched (`org-retro.ts`, `org-watch.ts`, `owned-path-signoff.ts`, `pr-hold-state.ts`, `pr-hold.ts`, `pr-open.ts`, `prune-worktrees.ts`, `queue-stalled.ts`, `queue-table.ts`, `reading-schedule.ts`, `ready-label-audit.ts`, `reconstitution-drill.ts`, `red-pr.ts`, `release-behind-main.ts`); each change is a local name, a callback parameter or a destructured binding, and no exported name or signature changes (`renderFigure`'s destructured binding `figure: f` becomes `figure: measurement`, which a caller cannot see).

The block runs typecheck and lint, runs the 23 changed test files (with a stand-in `tailscale` first on `PATH`) and prints the four rules' totals on the merge base and on this branch. It fails unless each dropped by exactly the number above and none of this step's files has an entry for any of the four rules. Some tests of the changed test files fail on `origin/main` on this host too; the block compares the names of the failing tests on the base and on this branch rather than demanding none.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh
exit 0
' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/org-retro-account-pause.test.ts src/org-retro-deadlocks.test.ts src/org-retro-emergency-priority.test.ts src/org-retro-merged-repositories.test.ts src/org-retro-shared-failure.test.ts src/outside-pr-idle-triage.test.ts src/outside-trunk.test.ts src/pane-dialog.test.ts src/pr-hold.test.ts src/pr-open-only-creates.test.ts src/pr-open-other-repository-branch.test.ts src/pr-open.test.ts src/pr-owner-routing.test.ts src/provider-confidence.test.ts src/provider-low-confidence.test.ts src/prune-tmp-janitor.test.ts src/prune-worktrees-commits-only.test.ts src/prune-worktrees-open-pr.test.ts src/release-behind-main.test.ts src/release-consumer-check.test.ts src/release-failure-alarm.test.ts src/repeating-lines-blocking-impact.test.ts src/repeating-lines-claim-stall-count.test.ts || echo "some tests failed: compare them with origin/main (the host fails 56 tests in 17 files there too)"
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before, ...args] = process.argv.slice(1);
  const rules = ["clean-code-book/name-length-matches-scope", "id-denylist", "clean-code-book/no-flag-argument", "clean-code-book/no-number-series-names"];
  const claimed = { "clean-code-book/name-length-matches-scope": 105, "id-denylist": 89, "clean-code-book/no-flag-argument": 5, "clean-code-book/no-number-series-names": 12 };
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) { console.log(r + ": " + total(was, r) + " -> " + total(now, r)); if (total(was, r) - total(now, r) !== claimed[r]) bad = true; }
  for (const f of args) for (const r of rules) if (now[f]?.[r]) { console.log("still suppressed: " + f + " " + r); bad = true; }
  if (bad) process.exit(1);
' "$BEFORE" src/org-retro-account-pause.test.ts src/org-retro-deadlocks.test.ts src/org-retro-emergency-priority.test.ts src/org-retro-merged-repositories.test.ts src/org-retro-shared-failure.test.ts src/org-retro.ts src/org-watch.ts src/outside-pr-idle-triage.test.ts src/outside-trunk.test.ts src/owned-path-signoff.ts src/pane-dialog.test.ts src/pr-hold-state.ts src/pr-hold.test.ts src/pr-hold.ts src/pr-open-only-creates.test.ts src/pr-open-other-repository-branch.test.ts src/pr-open.test.ts src/pr-open.ts src/pr-owner-routing.test.ts src/provider-confidence.test.ts src/provider-low-confidence.test.ts src/prune-tmp-janitor.test.ts src/prune-worktrees-commits-only.test.ts src/prune-worktrees-open-pr.test.ts src/prune-worktrees.ts src/queue-stalled.ts src/queue-table.ts src/reading-schedule.ts src/ready-label-audit.ts src/reconstitution-drill.ts src/red-pr.ts src/release-behind-main.test.ts src/release-behind-main.ts src/release-consumer-check.test.ts src/release-failure-alarm.test.ts src/repeating-lines-blocking-impact.test.ts src/repeating-lines-claim-stall-count.test.ts
status=$?; rm -f "${BEFORE:?}"; exit "$status"
```
