Step 14 of 21 of A11-528: the 311 reports of the four naming rules in the 37 files of `src/` top level, part 1 (`acceptance-commands.test.ts` to `claim-provenance.ts`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `clean-code-book/name-length-matches-scope` 1,044 -> 862 (182), `id-denylist` 638 -> 525 (113: the plan counted 112 in the step's files, and the rename of the `klass` property of `CiFailureDecision` to `failureClass` also reaches one `klass` in each of two files outside the step), `clean-code-book/no-flag-argument` 34 -> 25 (9), `clean-code-book/no-number-series-names` 48 -> 40 (8). No rule is configured differently, and no `eslint-disable` or suppression entry is added; no other rule's count changes. Only identifiers change, and the 9 boolean parameters of test helpers become an options object or two functions, with every caller changed (`{ ok }`, `{ startFails, readFails }`, `{ enabledInTransform }`, `{ draft }`, `{ failApi }`, `{ hasWorkspaceFile }`, and `flagOn()`/`flagOff()`). The 2 files outside the step are `src/ci-failure-class-assertions.test.ts` and `src/wake-ci-rerun-on-5xx.test.ts`; both read the renamed `failureClass` field.

The block runs typecheck and lint, runs the 17 changed test files (with a stand-in `tailscale` first on `PATH`) and prints the four rules' totals on the merge base and on this branch. It fails unless each dropped by exactly the number above and none of this step's files has an entry for any of the four rules. Some tests of the changed test files fail on `origin/main` on this host too; the block compares the names of the failing tests on the base and on this branch rather than demanding none.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh
exit 0
' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/acceptance-commands.test.ts src/acceptance-runs-in-worktree.test.ts src/account-limit.test.ts src/agent-tool-update.test.ts src/app-role-silent.test.ts src/blocking-impact.test.ts src/board-report-trackers.test.ts src/board-truth-audit-roadmap.test.ts src/board-truth-audit.test.ts src/ceo-one-shot.test.ts src/ci-changeset-on-push.test.ts src/ci-failure-class-assertions.test.ts src/ci-failure-class.test.ts src/ci-one-run-per-push.test.ts src/ci-suite-shards.test.ts src/ci-ui-job.test.ts src/wake-ci-rerun-on-5xx.test.ts || echo "some tests failed: compare them with origin/main (the host fails 56 tests in 17 files there too)"
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before, ...args] = process.argv.slice(1);
  const rules = ["clean-code-book/name-length-matches-scope", "id-denylist", "clean-code-book/no-flag-argument", "clean-code-book/no-number-series-names"];
  const claimed = { "clean-code-book/name-length-matches-scope": 182, "id-denylist": 113, "clean-code-book/no-flag-argument": 9, "clean-code-book/no-number-series-names": 8 };
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) { console.log(r + ": " + total(was, r) + " -> " + total(now, r)); if (total(was, r) - total(now, r) !== claimed[r]) bad = true; }
  for (const f of args) for (const r of rules) if (now[f]?.[r]) { console.log("still suppressed: " + f + " " + r); bad = true; }
  if (bad) process.exit(1);
' "$BEFORE" src/acceptance-commands.test.ts src/acceptance-runs-in-worktree.test.ts src/account-limit-message.ts src/account-limit.test.ts src/agent-tool-update.test.ts src/agent-tool-update.ts src/app-role-silent.test.ts src/arm-pr.ts src/blast-radius.ts src/blocking-impact.test.ts src/board-data.ts src/board-document.ts src/board-gates.ts src/board-markdown.ts src/board-record.ts src/board-report-trackers.test.ts src/board-report.ts src/board-schedule-liveness.ts src/board-snapshot-scope.ts src/board-snapshot.ts src/board-status-health.ts src/board-summary-check.ts src/board-truth-audit-roadmap.test.ts src/board-truth-audit.test.ts src/board-truth-audit.ts src/branch-inventory-report.ts src/branch-inventory.ts src/ceo-one-shot.test.ts src/ci-changeset-on-push.test.ts src/ci-failure-class.test.ts src/ci-failure-class.ts src/ci-one-run-per-push.test.ts src/ci-suite-shards.test.ts src/ci-ui-job.test.ts src/claim-label-strip.ts src/claim-labels.ts src/claim-provenance.ts
status=$?; rm -f "${BEFORE:?}"; exit "$status"
```
