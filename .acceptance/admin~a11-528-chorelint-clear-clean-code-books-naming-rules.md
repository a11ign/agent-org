Step 16 of 21 of A11-528: the 265 reports of the four naming rules in the 37 files of `src/` top level, part 3 (`event-drift.test.ts` to `org-health-release-failed.test.ts`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `clean-code-book/name-length-matches-scope` 669 -> 487 (182), `id-denylist` 394 -> 318 (76), `clean-code-book/no-flag-argument` 21 -> 18 (3), `clean-code-book/no-number-series-names` 36 -> 32 (4). No rule is configured differently, and no `eslint-disable` or suppression entry is added; no other rule's count rises (`max-params` falls by one, 922 -> 921, because `redRun` in `failure-ledger.test.ts` lost its `keyed` parameter). Only identifiers change, and the 3 boolean parameters of test helpers become two functions or an options object, with every caller changed (`primaryRedRun`/`keyedRedRun`, `mergedPullOf`/`openPullOf`, `{ enabledInTransform }`). Sixteen files that are not tests are touched (`event-drift.ts`, `failure-recorders.ts`, `found-by-chairman.ts`, `gh-identity.ts`, `gh-ledger.ts`, `hand-fix-ledger.ts`, `hang-settings.ts`, `herdr-agents.ts`, `hold-label.ts`, `host-kernel.ts`, `host-units.ts`, `idle-claimant.ts`, `idle-with-open-rows.ts`, `inert-option-incident.ts`, `lane-ownership.ts`, `newest-check-run.ts`); each change is a local name or a type parameter, and no exported name or signature changes (the two parameters renamed in exported functions, `countSuppressed`'s `n` and `isAtLeastAsNew`'s `a` and `b`, keep their positions, and their doc comments follow).

The block runs typecheck and lint, runs the 21 changed test files (with a stand-in `tailscale` first on `PATH`) and prints the four rules' totals on the merge base and on this branch. It fails unless each dropped by exactly the number above and none of this step's files has an entry for any of the four rules. Some tests of the changed test files fail on `origin/main` on this host too; the block compares the names of the failing tests on the base and on this branch rather than demanding none.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh
exit 0
' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/event-drift.test.ts src/failure-ledger.test.ts src/found-by-chairman-daily.test.ts src/gh-conditional.test.ts src/gh-identity.test.ts src/gh-ledger.test.ts src/gh-manager-list-reads.test.ts src/gh-project-item-list.test.ts src/gh-secondary-burst.test.ts src/herdr-agents-session.test.ts src/host-kernel.test.ts src/idle-claimant-stopped.test.ts src/idle-with-open-rows.test.ts src/liaison-seat.test.ts src/merged-row-open-incident.test.ts src/no-loader.test.ts src/orchestrator-one-shot.test.ts src/org-health-app-spender.test.ts src/org-health-auto-off-refusal.test.ts src/org-health-fleet-build.test.ts src/org-health-release-failed.test.ts || echo "some tests failed: compare them with origin/main (the host fails 56 tests in 17 files there too)"
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before, ...args] = process.argv.slice(1);
  const rules = ["clean-code-book/name-length-matches-scope", "id-denylist", "clean-code-book/no-flag-argument", "clean-code-book/no-number-series-names"];
  const claimed = { "clean-code-book/name-length-matches-scope": 182, "id-denylist": 76, "clean-code-book/no-flag-argument": 3, "clean-code-book/no-number-series-names": 4 };
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) { console.log(r + ": " + total(was, r) + " -> " + total(now, r)); if (total(was, r) - total(now, r) !== claimed[r]) bad = true; }
  for (const f of args) for (const r of rules) if (now[f]?.[r]) { console.log("still suppressed: " + f + " " + r); bad = true; }
  if (bad) process.exit(1);
' "$BEFORE" src/event-drift.test.ts src/event-drift.ts src/failure-ledger.test.ts src/failure-recorders.ts src/found-by-chairman-daily.test.ts src/found-by-chairman.ts src/gh-conditional.test.ts src/gh-identity.test.ts src/gh-identity.ts src/gh-ledger.test.ts src/gh-ledger.ts src/gh-manager-list-reads.test.ts src/gh-project-item-list.test.ts src/gh-secondary-burst.test.ts src/hand-fix-ledger.ts src/hang-settings.ts src/herdr-agents-session.test.ts src/herdr-agents.ts src/hold-label.ts src/host-kernel.test.ts src/host-kernel.ts src/host-units.ts src/idle-claimant-stopped.test.ts src/idle-claimant.ts src/idle-with-open-rows.test.ts src/idle-with-open-rows.ts src/inert-option-incident.ts src/lane-ownership.ts src/liaison-seat.test.ts src/merged-row-open-incident.test.ts src/newest-check-run.ts src/no-loader.test.ts src/orchestrator-one-shot.test.ts src/org-health-app-spender.test.ts src/org-health-auto-off-refusal.test.ts src/org-health-fleet-build.test.ts src/org-health-release-failed.test.ts
status=$?; rm -f "${BEFORE:?}"; exit "$status"
```
