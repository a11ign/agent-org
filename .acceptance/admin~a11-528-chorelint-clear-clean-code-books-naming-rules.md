Step 18 of 21 of A11-528: the 214 reports of the four naming rules in the 37 files of `src/` top level, part 5 (`repeating-lines-keyed-shelved.test.ts` to `spawn-memory-floor.test.ts`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `clean-code-book/name-length-matches-scope` 382 -> 242 (140), `id-denylist` 229 -> 158 (71), `clean-code-book/no-flag-argument` 13 -> 11 (2), `clean-code-book/no-number-series-names` 20 -> 19 (1). No rule is configured differently, and no `eslint-disable` or suppression entry is added; no other rule's count rises or falls in these files. Only identifiers change, and the 2 boolean parameters of test helpers become options objects whose field names the choice (`deps(fn, JEV, { enabled: false })` in `review-depth.test.ts`; `repository({ lockfile: false })`, with the default now the lockfile case, in `row-claim-installs-worktree.test.ts`), with every caller changed. Eleven files that are not tests are touched (`repeating-lines.ts`, `rescue-hunk.ts`, `review-depth.ts`, `review-eval.ts`, `review-trust.ts`, `review-verdict.ts`, `route-accuracy.ts`, `row-claim.ts`, `row-reachability.ts`, `scheduled-reading.ts`, `settle-closed-status.ts`); each change is a local name, a callback parameter or a destructured binding, with one exception the PR body names: `repeatingLines` and `repeatingLinesTick` take their threshold as `minTicks` instead of `k` (no caller passes it, checked with `git grep` across `/home/agent/repos/*`).

The block runs typecheck and lint, runs the 26 changed test files (with a stand-in `tailscale` first on `PATH`) and prints the four rules' totals on the merge base and on this branch. It fails unless each dropped by exactly the number above and none of this step's files has an entry for any of the four rules. Some tests of the changed test files fail on `origin/main` on this host too; the block compares the names of the failing tests on the base and on this branch rather than demanding none.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh
exit 0
' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/repeating-lines-keyed-shelved.test.ts src/repeating-lines-primary-update-echo.test.ts src/repeating-lines-steady-counters.test.ts src/review-depth.test.ts src/review-eval.test.ts src/review-trust.test.ts src/reviewer-auth-detector.test.ts src/route-accuracy.test.ts src/route-guard.test.ts src/route-outcome.test.ts src/row-claim-emergency-yield.test.ts src/row-claim-existing-branch.test.ts src/row-claim-installs-worktree.test.ts src/row-claim-refusal-cause.test.ts src/row-claim-refusal-kind.test.ts src/row-claim-writes.test.ts src/row-claim.test.ts src/row-file-board.test.ts src/row-file-roadmap.test.ts src/scheduled-reading.test.ts src/seat-mode.test.ts src/seat-retire-reset.test.ts src/serve-by-run-many-rows.test.ts src/serve-by-run.test.ts src/shelved-circle.test.ts src/spawn-memory-floor.test.ts || echo "some tests failed: compare them with origin/main (the host fails 56 tests in 17 files there too)"
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before, ...args] = process.argv.slice(1);
  const rules = ["clean-code-book/name-length-matches-scope", "id-denylist", "clean-code-book/no-flag-argument", "clean-code-book/no-number-series-names"];
  const claimed = { "clean-code-book/name-length-matches-scope": 140, "id-denylist": 71, "clean-code-book/no-flag-argument": 2, "clean-code-book/no-number-series-names": 1 };
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) { console.log(r + ": " + total(was, r) + " -> " + total(now, r)); if (total(was, r) - total(now, r) !== claimed[r]) bad = true; }
  for (const f of args) for (const r of rules) if (now[f]?.[r]) { console.log("still suppressed: " + f + " " + r); bad = true; }
  if (bad) process.exit(1);
' "$BEFORE" src/repeating-lines-keyed-shelved.test.ts src/repeating-lines-primary-update-echo.test.ts src/repeating-lines-steady-counters.test.ts src/repeating-lines.ts src/rescue-hunk.ts src/review-depth.test.ts src/review-depth.ts src/review-eval.test.ts src/review-eval.ts src/review-trust.test.ts src/review-trust.ts src/review-verdict.ts src/reviewer-auth-detector.test.ts src/route-accuracy.test.ts src/route-accuracy.ts src/route-guard.test.ts src/route-outcome.test.ts src/row-claim-emergency-yield.test.ts src/row-claim-existing-branch.test.ts src/row-claim-installs-worktree.test.ts src/row-claim-refusal-cause.test.ts src/row-claim-refusal-kind.test.ts src/row-claim-writes.test.ts src/row-claim.test.ts src/row-claim.ts src/row-file-board.test.ts src/row-file-roadmap.test.ts src/row-reachability.ts src/scheduled-reading.test.ts src/scheduled-reading.ts src/seat-mode.test.ts src/seat-retire-reset.test.ts src/serve-by-run-many-rows.test.ts src/serve-by-run.test.ts src/settle-closed-status.ts src/shelved-circle.test.ts src/spawn-memory-floor.test.ts
status=$?; rm -f "${BEFORE:?}"; exit "$status"
```
