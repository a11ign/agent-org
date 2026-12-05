Step 5 of 12 of A11-523: the 100 reports of the ticket's small clean-code-book rules in the other `src/` subfolders (`claim-stall`, `merge-guard`, `messaging`, `org-health`, `org-retro`, `row-claim`, `row-file`, `run-eval`, `ticket-port`) and the `src/` top-level files `m` to `q` are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. No rule is configured differently, and no `eslint-disable` or suppression entry is added. Log text, side-effect order, return values and thrown errors do not change.

- `no-unused-vars` (28): unused imports, constants and parameters removed (callers updated); rest-destructures that discard a key are `withoutKeys`.
- `eqeqeq` (19): every `== null` / `!= null` keeps `undefined` covered wherever it can arrive (`x ?? null` into a local, or `!== null && !== undefined` for API fields); `resolvedAt` is `string | null` and only ever passed that.
- `test-asserts` (19): the helpers that assert are named so (`assertRefusedAt`, `assertRefused`, `assertResolvesInPlace`).
- `no-param-reassign` (15): the provider-confidence tally is pure (`withAnswer`); the ledger's and the asks list's changes are pure field functions (`notificationFields`, `listChangedBy`); the retro memory writes through `holdMark` / `holdText`; the prune's budget is a `RemovalBudget` class; `makeFileDir` returns the test file's directory and the rstest setup file points `TMPDIR` at it; the selftest fake port takes its queue through `useQueue`.
- `ai-no-emoji` (10): the ask's tick is `String.fromCodePoint(0x2705)`, the same character (a new test pins it); the PR body fixture's robot face is built from its code point; comments and test names say "the tick".
- `no-shared-test-state` (5): the scratch-path counters move into `freshLedgerPath` / `freshPath` / `freshHome`.
- `ai-no-ceremonial-catch` (3), `return-boolean-directly` (1): `attempt` / `attemptAsync` with the log in the failure branch; `openPrsOf` returns `null` on a refused read instead of logging and rethrowing, and `openPrsOfEach` stops at the first one; `isInBuild` returns its last condition.

The block runs typecheck and lint, the tests of the changed files (with a stand-in `tailscale` first on `PATH`), and prints each rule's total in `eslint-suppressions.json` on `origin/main` and on this branch: `@typescript-eslint/no-unused-vars` 333 -> 305, `no-param-reassign` 259 -> 244, `eqeqeq` 40 -> 21, `ai-no-ceremonial-catch` 73 -> 70, `test-asserts` 30 -> 11, `ai-no-emoji` 10 -> 0, `no-shared-test-state` 6 -> 1, `return-boolean-directly` 1 -> 0 (766 -> 666 in all). The last line fails the block unless the total is 666 or lower.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/merged-row-open-incident.test.ts src/messaging/asks.test.ts src/messaging/audit.test.ts src/messaging/config.test.ts src/messaging/inbound.test.ts src/messaging/listen.test.ts src/messaging/provider-contract.test.ts src/messaging/secret.test.ts src/messaging/selftest.test.ts src/messaging/sources/milestones.test.ts src/messaging/sources/readers.test.ts src/messaging/sources/requests.test.ts src/messaging/core.test.ts src/messaging/session-queue.test.ts src/org-retro-release-reasons.test.ts src/packaging/org-retro.test.ts src/packaging/org-retro-read-cost.test.ts src/packaging/multi-board-claim.test.ts src/packaging/wake-drain.test.ts src/packaging/row-file.test.ts src/provider-confidence.test.ts src/provider-low-confidence.test.ts src/prune-tmp-janitor.test.ts src/prune-worktrees-commits-only.test.ts src/private-tmp.test.ts src/org-health.test.ts src/pr-hold.test.ts src/pr-hold-state-direction.test.ts src/claim-stall.test.ts src/run-eval/worker.test.ts src/ticket-port/ticket-port.test.ts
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
  if (nowAll > 666) process.exit(1);
' "$BEFORE" @typescript-eslint/no-unused-vars no-param-reassign eqeqeq clean-code-book/ai-no-ceremonial-catch clean-code-book/test-asserts clean-code-book/no-noise-words clean-code-book/ai-no-emoji clean-code-book/no-shared-test-state clean-code-book/ts-no-definite-assignment-assertion max-classes-per-file clean-code-book/no-command-query-mix clean-code-book/no-hybrid-class no-unneeded-ternary clean-code-book/stepdown-order clean-code-book/no-html-in-comments clean-code-book/return-boolean-directly clean-code-book/no-side-effects-in-predicates clean-code-book/no-pure-delegator clean-code-book/no-redundant-comments
rm -f "${BEFORE:?}"
```

Mutation: make `TICK` `String.fromCodePoint(0x2714)` and `asks.test.ts`'s "the tick is the one check-mark character" test fails. Drop the `"not recorded"` log from `keepReading` and `org-retro.test.ts`'s "a readings file that could not be read" test fails. Put back `const { ts: _ts, ...line } of lines` in `src/messaging/audit.test.ts`, and `npm run lint` fails on `@typescript-eslint/no-unused-vars`, because the pruned file no longer suppresses it.

Consumer-declaration: none -- `enterFileDir` became `makeFileDir`, `RemovalBudget` is new, and `removeFromLeaves` takes a `RemovalBudget`; all are read only inside this repository (searched every repository on the host).
