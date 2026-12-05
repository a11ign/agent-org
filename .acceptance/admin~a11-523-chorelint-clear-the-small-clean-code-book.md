Step 6 of 12 of A11-523: the 104 reports of the ticket's small clean-code-book rules in `src/trace`, `src/wake` and `src/work-gate` are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. No rule is configured differently, and no `eslint-disable` or suppression entry is added. Log text, side-effect order, return values, thrown errors and the JSON written to disk do not change.

- `no-unused-vars` (33): unused imports and locals removed; rest-destructures that discard keys are `withoutKeys`.
- `no-param-reassign` (43): the trace tallies are pure (`withTurn`, `costBy`'s `added`); the ETag validator store is a `Map` (`Validators`); the transcript byte count is a `ByteMeter`; `counting` returns its own `usage`; the org-health suppression state is threaded purely; the spare and reviewer registries are written only by their owners' local copies; `scopedInto` became the pure `scopedUnder`; `readPrs` resolves `memoryFile` instead of reassigning its parameter; the outcome-pass test rig sets its answers through `answerClosed` / `answerStore`.
- `ai-no-ceremonial-catch` (20): `attempt` with the same log line in the failure branch, and everything that was inside the `try` still inside the closure.
- `eqeqeq` (6): `(x ?? null) === null`, or `=== null || === undefined`, wherever `undefined` can arrive.
- `test-asserts` (2): `near` → `assertNear`.

The block runs typecheck and lint, the tests of the changed files and of the files that import them (with a stand-in `tailscale` first on `PATH`), and prints each rule's total in `eslint-suppressions.json` on `origin/main` and on this branch: `@typescript-eslint/no-unused-vars` 305 -> 272, `no-param-reassign` 244 -> 201, `eqeqeq` 21 -> 15, `ai-no-ceremonial-catch` 70 -> 50, `test-asserts` 11 -> 9 (666 -> 562 in all). The last line fails the block unless the total is 562 or lower.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/trace/*.test.ts src/wake/*.test.ts src/work-gate/*.test.ts src/work-gate/*/*.test.ts src/claimed-worker-stalled-ledger.test.ts src/claim-stall-git-reads.test.ts src/claim-stall-hand-start-clock.test.ts src/claim-stall-restart-notice.test.ts src/claim-stall.test.ts src/engineer-escalation.test.ts src/gh-conditional.test.ts src/idle-claimant-stopped.test.ts src/org-retro-merged-repositories.test.ts src/packaging/claim-orders-nul.test.ts src/packaging/closed-pr-answer-owed.test.ts src/packaging/closed-row-ends-instance.test.ts src/packaging/ejected-infra-requeue.test.ts src/packaging/flag-switch-ledger.test.ts src/packaging/fleet-gated-nightly.test.ts src/packaging/idle-claimant.test.ts src/packaging/idle-hold-detector-in-gate.test.ts src/packaging/machinery-flag-switch.test.ts src/packaging/reviewer-duplicate-label.test.ts src/packaging/reviewer-restored-by-herdr.test.ts src/packaging/stuck-escalation-goes-to-ceo.test.ts src/packaging/trace-store-readers.test.ts src/packaging/wake-one-row.test.ts src/packaging/wake-row-named-instance.test.ts src/packaging/wake-spare-family.test.ts src/packaging/wake-spare-teardown.test.ts src/packaging/work-gate-chain-wait.test.ts src/packaging/work-gate-ejected-requeue.test.ts src/packaging/work-gate-scopes-and-due-index.test.ts src/packaging/work-gate.test.ts src/repeating-lines-claim-stall-count.test.ts src/reviewer-auth-detector.test.ts src/seat-retire-reset.test.ts src/wake-calm-arm.test.ts src/wake-reviewer-dead.test.ts src/wake-reviewer-instance.test.ts src/wake-round-trips-arm.test.ts src/wake-spare-registry-settle.test.ts src/wake-spawn-worktree.test.ts src/wake-teardown-keyed-rows.test.ts src/wake-worktree-toolchain.test.ts src/worker-state.test.ts src/work-gate-claim-stalled.test.ts src/work-gate-claim-stall-other-tracker.test.ts src/work-gate-cross-repo-pr-owner.test.ts src/work-gate-gh-timeout.test.ts src/work-gate-github-incident.test.ts src/work-gate-green-unarmed-port.test.ts src/work-gate-idle-again-incident.test.ts src/work-gate-org-health-port.test.ts src/work-gate-red-pr-waiting.test.ts src/work-gate-stale-blocker-cleared.test.ts src/work-gate-truncated-pr-files.test.ts src/work-gate-verified-close.test.ts src/work-tick-cost.test.ts src/work-tick-health.test.ts 
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show origin/main:eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before, ...rules] = process.argv.slice(1);
  const totals = (file) => { const d = JSON.parse(fs.readFileSync(file, "utf8")); return Object.fromEntries(rules.map((r) => [r, Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0)])); };
  const was = totals(before), now = totals("eslint-suppressions.json");
  let wasAll = 0, nowAll = 0;
  for (const r of rules) { wasAll += was[r]; nowAll += now[r]; console.log(`${r}: ${was[r]} -> ${now[r]}`); }
  console.log(`all: ${wasAll} -> ${nowAll}`);
  if (nowAll > 562) process.exit(1);
' "$BEFORE" @typescript-eslint/no-unused-vars no-param-reassign eqeqeq clean-code-book/ai-no-ceremonial-catch clean-code-book/test-asserts clean-code-book/no-noise-words clean-code-book/ai-no-emoji clean-code-book/no-shared-test-state clean-code-book/ts-no-definite-assignment-assertion max-classes-per-file clean-code-book/no-command-query-mix clean-code-book/no-hybrid-class no-unneeded-ternary clean-code-book/stepdown-order clean-code-book/no-html-in-comments clean-code-book/return-boolean-directly clean-code-book/no-side-effects-in-predicates clean-code-book/no-pure-delegator clean-code-book/no-redundant-comments
rm -f "${BEFORE:?}"
```

Mutation: make `withEntry` in `src/work-gate/org-health-suppression.ts` not throw, and `org-health-suppression.test.ts`'s "a state file whose counts are not an object fails open" test fails. Put back `const { toolMs, ...event }` in `src/trace/waterfall.test.ts`, and `npm run lint` fails on `@typescript-eslint/no-unused-vars`, because the pruned file no longer suppresses it.

Consumer-declaration: none -- `readValidators` / `saveValidators` / `conditionalReader` / `conditionalGate` / `meteredGhApi` now take and return a `Validators` Map, and `applySuppression` / `ridingDigest` return the state they leave; all are read only inside this repository (searched every repository on the host).
