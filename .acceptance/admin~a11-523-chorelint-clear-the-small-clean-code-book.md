Step 1 of 12 of A11-523: the reports of the ticket's 19 small clean-code-book rules in `plugins/`, `scripts/` and `src/lib/` are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. Two shared helpers the later steps use are added: `withoutKeys` (`src/lib/without-keys.ts`) and `attempt` / `attemptAsync` (`src/lib/attempt.ts`). A plugin imports core's types only (ADR 0001, `src/plugins/boundary.test.ts`), so the plugins use neither: each of the three plugin catches returns the fallback its caller already reads (an unread state, a chain that did not hold, a step that did not work), and `plugins/atomic-reviewer/codex-trust.ts` drops its key locally. No rule is configured differently, and no `eslint-disable` or suppression entry is added.

The block runs typecheck and lint, the helpers' own tests and the tests of the changed plugin files, and prints each rule's total in `eslint-suppressions.json` on `origin/main` and on this branch. The 48 reports cleared: `@typescript-eslint/no-unused-vars` 483 -> 477, `no-param-reassign` 399 -> 386, `eqeqeq` 90 -> 76, `ai-no-ceremonial-catch` 79 -> 76, `test-asserts` 61 -> 56, `no-noise-words` 18 -> 17, `ai-no-emoji` 16 -> 12, `no-shared-test-state` 7 -> 6, `max-classes-per-file` 5 -> 4 (1,176 -> 1,128 in all). The last line fails the block unless the total is 1,128 or lower.

Acceptance:
```bash
npm run typecheck && npm run lint
npx rstest run --config scripts/rstest/rstest.config.ts src/lib/attempt.test.ts src/lib/without-keys.test.ts src/plugins/boundary.test.ts plugins/github/stack-live-check.test.ts plugins/github/rows/arming.test.ts plugins/github/event-operations-async.test.ts plugins/local/local.test.ts plugins/telegram/send.test.ts plugins/telegram/poll.test.ts plugins/github-issues/ plugins/atomic-reviewer/port.test.ts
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
  if (nowAll > 1128) process.exit(1);
' "$BEFORE" @typescript-eslint/no-unused-vars no-param-reassign eqeqeq clean-code-book/ai-no-ceremonial-catch clean-code-book/test-asserts clean-code-book/no-noise-words clean-code-book/ai-no-emoji clean-code-book/no-shared-test-state clean-code-book/ts-no-definite-assignment-assertion max-classes-per-file clean-code-book/no-command-query-mix clean-code-book/no-hybrid-class no-unneeded-ternary clean-code-book/stepdown-order clean-code-book/no-html-in-comments clean-code-book/return-boolean-directly clean-code-book/no-side-effects-in-predicates clean-code-book/no-pure-delegator clean-code-book/no-redundant-comments
rm -f "${BEFORE:?}"
```

Mutation: put back `const { agentOrg: _ships, ...rest } = ...` in `scripts/board-update-check.ts`, and `npm run lint` fails on `@typescript-eslint/no-unused-vars`, because the pruned file no longer suppresses it. In `src/lib/attempt.ts`, rethrow from `attempt`'s catch, and `attempt.test.ts`'s "work that throws" test fails. Import `attemptAsync` in `plugins/telegram/poll.ts` from `../../src/lib/attempt.ts` again, and `src/plugins/boundary.test.ts` fails.

Consumer-declaration: none -- no host file key, contract or exported name changes. `TelegramApiError` moved to `plugins/telegram/telegram-api-error.ts` and `poll.ts` re-exports it.
