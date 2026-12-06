Step 15 of 21 of A11-528: the 332 reports of the four naming rules in the 37 files of `src/` top level, part 2 (`claim-refusal-storm.test.ts` to `engineer-route.ts`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `clean-code-book/name-length-matches-scope` 862 -> 669 (193), `id-denylist` 525 -> 394 (131), `clean-code-book/no-flag-argument` 25 -> 21 (4), `clean-code-book/no-number-series-names` 40 -> 36 (4). No rule is configured differently, and no `eslint-disable` or suppression entry is added; no other rule's count rises (`max-params` falls by one, 923 -> 922, because `row` in `closes-mismatch-check.test.ts` now takes three parameters instead of four). Only identifiers change, and the 4 boolean parameters of test helpers become an options object or two functions, with every caller changed (`{ unreadable }`, `{ fork }`, and `decidedWithOwnerRouting`/`decidedWithoutOwnerRouting`). `showP3` and `showP` in `src/engineer-route.ts` were the same function, so one `showProbability` replaces both. Twelve source files that are not tests are touched (`claim-stall.ts`, `class-repeat.ts`, `close-rows-for-merged-pr.ts`, `close-rows-sweep.ts`, `control-plane-hygiene.ts`, `crash-recover.ts`, `decision-provider.ts`, `disk-headroom.ts`, `dora.ts`, `due-index.ts`, `engineer-escalation.ts`, `engineer-route.ts`); each change is a local name, and no exported name changes.

The block runs typecheck and lint, runs the 25 changed test files (with a stand-in `tailscale` first on `PATH`) and prints the four rules' totals on the merge base and on this branch. It fails unless each dropped by exactly the number above and none of this step's files has an entry for any of the four rules. Some tests of the changed test files fail on `origin/main` on this host too; the block compares the names of the failing tests on the base and on this branch rather than demanding none.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh
exit 0
' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/claimed-region-overlap.test.ts src/claimed-worker-stalled-ledger.test.ts src/claim-refusal-storm.test.ts src/claim-stall-git-reads.test.ts src/claim-stall-hand-start-clock.test.ts src/claim-wait-release.test.ts src/class-match.test.ts src/class-repeat-files-row.test.ts src/class-repeat.test.ts src/closed-claim-rest-read.test.ts src/close-rows-for-merged-pr-closes-none.test.ts src/close-rows-full-form.test.ts src/close-rows-sweep.test.ts src/closes-mismatch-check.test.ts src/codex-drift.test.ts src/crash-recover.test.ts src/dead-owner-respawn-order.test.ts src/decision-provider.test.ts src/defect-class-line.test.ts src/dependency-bot-follow-up-routing.test.ts src/disk-headroom.test.ts src/duplicate-row.test.ts src/engineer-brief-pr-open.test.ts src/engineer-escalation.test.ts src/engineer-route.test.ts || echo "some tests failed: compare them with origin/main (the host fails 56 tests in 17 files there too)"
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before, ...args] = process.argv.slice(1);
  const rules = ["clean-code-book/name-length-matches-scope", "id-denylist", "clean-code-book/no-flag-argument", "clean-code-book/no-number-series-names"];
  const claimed = { "clean-code-book/name-length-matches-scope": 193, "id-denylist": 131, "clean-code-book/no-flag-argument": 4, "clean-code-book/no-number-series-names": 4 };
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) { console.log(r + ": " + total(was, r) + " -> " + total(now, r)); if (total(was, r) - total(now, r) !== claimed[r]) bad = true; }
  for (const f of args) for (const r of rules) if (now[f]?.[r]) { console.log("still suppressed: " + f + " " + r); bad = true; }
  if (bad) process.exit(1);
' "$BEFORE" src/claim-refusal-storm.test.ts src/claim-stall-git-reads.test.ts src/claim-stall-hand-start-clock.test.ts src/claim-stall.ts src/claim-wait-release.test.ts src/claimed-region-overlap.test.ts src/claimed-worker-stalled-ledger.test.ts src/class-match.test.ts src/class-repeat-files-row.test.ts src/class-repeat.test.ts src/class-repeat.ts src/close-rows-for-merged-pr-closes-none.test.ts src/close-rows-for-merged-pr.ts src/close-rows-full-form.test.ts src/close-rows-sweep.test.ts src/close-rows-sweep.ts src/closed-claim-rest-read.test.ts src/closes-mismatch-check.test.ts src/codex-drift.test.ts src/control-plane-hygiene.ts src/crash-recover.test.ts src/crash-recover.ts src/dead-owner-respawn-order.test.ts src/decision-provider.test.ts src/decision-provider.ts src/defect-class-line.test.ts src/dependency-bot-follow-up-routing.test.ts src/disk-headroom.test.ts src/disk-headroom.ts src/dora.ts src/due-index.ts src/duplicate-row.test.ts src/engineer-brief-pr-open.test.ts src/engineer-escalation.test.ts src/engineer-escalation.ts src/engineer-route.test.ts src/engineer-route.ts
status=$?; rm -f "${BEFORE:?}"; exit "$status"
```
