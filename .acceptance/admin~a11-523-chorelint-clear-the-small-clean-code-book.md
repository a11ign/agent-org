Step 2 of 12 of A11-523: the 53 reports of the ticket's small clean-code-book rules in the UI package (`ui/`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. No rule is configured differently, and no `eslint-disable` or suppression entry is added.

- `no-param-reassign` (20): the test stand-ins that a helper changed through its parameter now change through a method of the stand-in: `change(fields)` on the settings and plugins stands, `show(runs)` on the writer view, `stop` / `startOn` / `failWith` on the updating checks' link, and a `replaceRun` closure in the notifications page check. `openTerminalWhenReady`'s wait is a small `TerminalWait` class that holds the tab, so it still points it by setting `location.href` (which, unlike `assign`, a tab on another origin allows), and the test tabs come from one `standInTab` in `ui/test/fixtures.ts`.
- `test-asserts` (20): helpers that already assert on every path are named as assertions (`assertFitsThenCapture`, `assertKeyboardWalk`, `assertHoldsFocus`); the tests that asserted nothing assert what their name says (the address landed on and the instance chosen, the cleared notification gone after a reload, the skeleton drawn on a first visit, the conflict banner's sentence).
- `eqeqeq` (5): each `== null` keeps `undefined` covered where it can arrive (a field an older instance does not send): `typeof x === "string"` or `=== undefined || === null`.
- `no-unused-vars` (7), `no-redundant-comments` (1).

The block runs typecheck and lint for the root and the UI, the UI's unit tests, and prints each rule's total in `eslint-suppressions.json` on `origin/main` and on this branch. The 53 reports cleared: `@typescript-eslint/no-unused-vars` 476 -> 469, `no-param-reassign` 386 -> 366, `eqeqeq` 76 -> 71, `test-asserts` 56 -> 36, `no-redundant-comments` 1 -> 0 (1,126 -> 1,073 in all). The last line fails the block unless the total is 1,073 or lower.

Acceptance:
```bash
npm run typecheck && npm run lint
pnpm --dir ui install --frozen-lockfile && pnpm ui:typecheck
pnpm --dir ui exec rstest run --config rstest.config.ts src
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
  if (nowAll > 1073) process.exit(1);
' "$BEFORE" @typescript-eslint/no-unused-vars no-param-reassign eqeqeq clean-code-book/ai-no-ceremonial-catch clean-code-book/test-asserts clean-code-book/no-noise-words clean-code-book/ai-no-emoji clean-code-book/no-shared-test-state clean-code-book/ts-no-definite-assignment-assertion max-classes-per-file clean-code-book/no-command-query-mix clean-code-book/no-hybrid-class no-unneeded-ternary clean-code-book/stepdown-order clean-code-book/no-html-in-comments clean-code-book/return-boolean-directly clean-code-book/no-side-effects-in-predicates clean-code-book/no-pure-delegator clean-code-book/no-redundant-comments
rm -f "${BEFORE:?}"
```

The page checks (`ui/test/**/*.page.test.ts`) need the build and Chromium: `pnpm ui:build && pnpm ui:test` runs them with the rest (CI's `ui` job).

Mutation: in `ui/src/updating/update-model.ts` write `known?.note === null` alone, and `update-model.test.ts`'s "an instance that sends no drain note at all" fails; in `ui/src/run-detail/run-detail-model.ts` write `needs.request !== undefined` for the `typeof` test, and `run-detail-checks.test.tsx`'s "sends the request as null" fails. Put back `const { needsYou: _needsYou, ...` in `ui/src/runs/after-merge-list.test.tsx`, and `npm run lint` fails on `@typescript-eslint/no-unused-vars`, because the pruned file no longer suppresses it.

Consumer-declaration: none -- no host file key, contract or exported name of the server changes; the UI package is private.
