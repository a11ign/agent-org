Step 13 of 21 of A11-528: the 252 reports of the four naming rules in 34 test files of `src/packaging` (part 5: `tool-version-agreement-unreadable.test.ts` to `worktree-owner.test.ts`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `clean-code-book/name-length-matches-scope` 1,235 -> 1,044 (191), `id-denylist` 678 -> 638 (40), `clean-code-book/no-flag-argument` 42 -> 34 (8), `clean-code-book/no-number-series-names` 61 -> 48 (13). No rule is configured differently, and no `eslint-disable` or suppression entry is added; no other rule's count changes. Only identifiers change, and the 8 boolean parameters of test helpers become an options object or two functions, with every caller changed (`{ declared }`, `{ measured }`, `{ unreadable }`, `{ alreadyMine }`, `{ refuseClose }`, `{ paused }`, and `heldPrClosing`/`unheldPrClosing`). Every file of the step is a test file, so no source file's behaviour is touched.

The block runs typecheck and lint, runs the 34 changed test files (with a stand-in `tailscale` first on `PATH`), and prints the four rules' totals on the merge base and on this branch. It fails unless each dropped by exactly the number above and none of this step's files has an entry for any of the four rules. The 34 test files pass 1,002 tests (28 skipped) on this branch.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh
exit 0
' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/packaging/tool-version-agreement-unreadable.test.ts src/packaging/tool-version-agreement.test.ts src/packaging/trace-compaction-spend.test.ts src/packaging/trace-store-compact.test.ts src/packaging/trace-wake-outcome.test.ts src/packaging/trunk-revert.test.ts src/packaging/ui-asset.test.ts src/packaging/verdict-delivery.test.ts src/packaging/verdict-valid-while-patch-unchanged.test.ts src/packaging/wait-condition.test.ts src/packaging/wait-release-states.test.ts src/packaging/wake-busy-seat-deferral.test.ts src/packaging/wake-clear-settle.test.ts src/packaging/wake-confirms-first-prompt.test.ts src/packaging/wake-drain.test.ts src/packaging/wake-engineer-brief.test.ts src/packaging/wake-escalation-answered.test.ts src/packaging/wake-followup-header.test.ts src/packaging/wake-keep-context-for-standing-seats.test.ts src/packaging/wake-limited-session.test.ts src/packaging/wake-no-clear-for-instances.test.ts src/packaging/wake-one-row.test.ts src/packaging/wake-row-named-instance.test.ts src/packaging/wake-spare-family.test.ts src/packaging/wake-spare-teardown.test.ts src/packaging/wake-stranded-order.test.ts src/packaging/wake.test.ts src/packaging/work-gate-a11ign-readers.test.ts src/packaging/work-gate-awaiting-evidence.test.ts src/packaging/work-gate-emergency-priority.test.ts src/packaging/work-gate-shared-failure.test.ts src/packaging/work-gate.test.ts src/packaging/workflow-run-liveness.test.ts src/packaging/worktree-owner.test.ts || exit 1
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before, ...args] = process.argv.slice(1);
  const rules = ["clean-code-book/name-length-matches-scope", "id-denylist", "clean-code-book/no-flag-argument", "clean-code-book/no-number-series-names"];
  const claimed = { "clean-code-book/name-length-matches-scope": 191, "id-denylist": 40, "clean-code-book/no-flag-argument": 8, "clean-code-book/no-number-series-names": 13 };
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) { console.log(r + ": " + total(was, r) + " -> " + total(now, r)); if (total(was, r) - total(now, r) !== claimed[r]) bad = true; }
  for (const f of args) for (const r of rules) if (now[f]?.[r]) { console.log("still suppressed: " + f + " " + r); bad = true; }
  if (bad) process.exit(1);
' "$BEFORE" src/packaging/tool-version-agreement-unreadable.test.ts src/packaging/tool-version-agreement.test.ts src/packaging/trace-compaction-spend.test.ts src/packaging/trace-store-compact.test.ts src/packaging/trace-wake-outcome.test.ts src/packaging/trunk-revert.test.ts src/packaging/ui-asset.test.ts src/packaging/verdict-delivery.test.ts src/packaging/verdict-valid-while-patch-unchanged.test.ts src/packaging/wait-condition.test.ts src/packaging/wait-release-states.test.ts src/packaging/wake-busy-seat-deferral.test.ts src/packaging/wake-clear-settle.test.ts src/packaging/wake-confirms-first-prompt.test.ts src/packaging/wake-drain.test.ts src/packaging/wake-engineer-brief.test.ts src/packaging/wake-escalation-answered.test.ts src/packaging/wake-followup-header.test.ts src/packaging/wake-keep-context-for-standing-seats.test.ts src/packaging/wake-limited-session.test.ts src/packaging/wake-no-clear-for-instances.test.ts src/packaging/wake-one-row.test.ts src/packaging/wake-row-named-instance.test.ts src/packaging/wake-spare-family.test.ts src/packaging/wake-spare-teardown.test.ts src/packaging/wake-stranded-order.test.ts src/packaging/wake.test.ts src/packaging/work-gate-a11ign-readers.test.ts src/packaging/work-gate-awaiting-evidence.test.ts src/packaging/work-gate-emergency-priority.test.ts src/packaging/work-gate-shared-failure.test.ts src/packaging/work-gate.test.ts src/packaging/workflow-run-liveness.test.ts src/packaging/worktree-owner.test.ts
status=$?; rm -f "${BEFORE:?}"; exit "$status"
```
