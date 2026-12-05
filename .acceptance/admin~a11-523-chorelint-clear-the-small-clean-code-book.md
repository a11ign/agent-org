Step 3 of 12 of A11-523: the 211 reports of the ticket's small clean-code-book rules in `src/packaging/` are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. No rule is configured differently, and no `eslint-disable` or suppression entry is added. Every file changed is a test, a test fixture, or a rename of an exported constant or function whose value and behaviour do not change.

- `no-unused-vars` (114): unused imports deleted; the orphaned fixtures of `work-gate-a11ign-readers.test.ts` and `work-gate.test.ts` deleted with the comments and empty section headers that only described them (no `test(` call is removed); rest-destructures that discard a key are `withoutKeys`; a call kept for its side effect (`forge`, `releaseMove`) keeps the call and drops the binding.
- `no-param-reassign` (82): fixture builders return an edited copy instead of changing their parameter. The refusal tables of `project-config` / `project-vocabulary` and the mutation tables of `release-dry-run`, `release-tag-on-merge`, `release-triggers-itself` and `ui-asset` use the new `src/packaging/fixtures/document-edits.ts` (`withFieldAt`, `withoutFieldAt`, `withEntriesAt`, each tested in `document-edits.test.ts`); the retro tests' clock is `fixtures/fake-clock.ts`'s `FakeClock`; the snapshot test's tally is a `MutationCounter`; the canary's flag switch is `memoryIo().setFlag`; the trunk sweep and `row-file`'s claim race take declarative options.
- `no-noise-words` (8, and 2 more at the definition): `HOST_VARIABLE` → `HOST_ENV`, `TICK_SCOPES_VARIABLE` → `TICK_SCOPES_ENV` (renamed where it is exported, in `src/work-tick.ts` and `src/work-gate/reads/read-memo-and-exit.ts`, and their importers), `unitsWithoutHostVariable` → `unitsWithoutHostEnv` (`src/host-units.ts`).
- `test-asserts` (5): helpers that assert on every path are named as assertions (`assertCase`, `assertOrderedOncePerHalf`, `assertInProject`); the two that asserted nothing assert it (`assert.doesNotThrow` on the pre-commit hook in a linked worktree; an empty delivery records no write).
- `ai-no-emoji` (2): the recorded body's robot face is `String.fromCodePoint(0x1f916)`, the same bytes.

The block runs typecheck and lint, the tests of the changed files, and prints each rule's total in `eslint-suppressions.json` on `origin/main` and on this branch: `@typescript-eslint/no-unused-vars` 469 -> 355, `no-param-reassign` 366 -> 284, `test-asserts` 36 -> 31, `no-noise-words` 17 -> 7, `ai-no-emoji` 12 -> 10 (1,073 -> 860 in all). The last line fails the block unless the total is 860 or lower.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/packaging/fixtures/document-edits.test.ts src/packaging/release-dry-run.test.ts src/packaging/release-tag-on-merge.test.ts src/packaging/release-triggers-itself.test.ts src/packaging/project-config.test.ts src/packaging/project-vocabulary.test.ts src/packaging/trunk-sweep.test.ts src/packaging/board-snapshot-scope.test.ts src/packaging/org-retro-tick-budget.test.ts src/packaging/org-retro-kept-as-read.test.ts src/packaging/machinery-canary.test.ts src/packaging/wake.test.ts
rm -rf "${P:?}"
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
  if (nowAll > 860) process.exit(1);
' "$BEFORE" @typescript-eslint/no-unused-vars no-param-reassign eqeqeq clean-code-book/ai-no-ceremonial-catch clean-code-book/test-asserts clean-code-book/no-noise-words clean-code-book/ai-no-emoji clean-code-book/no-shared-test-state clean-code-book/ts-no-definite-assignment-assertion max-classes-per-file clean-code-book/no-command-query-mix clean-code-book/no-hybrid-class no-unneeded-ternary clean-code-book/stepdown-order clean-code-book/no-html-in-comments clean-code-book/return-boolean-directly clean-code-book/no-side-effects-in-predicates clean-code-book/no-pure-delegator clean-code-book/no-redundant-comments
rm -f "${BEFORE:?}"
```

Mutation: put back `const { events: _events, ...rest } = fixtureHostJson();` in `src/packaging/host-units-event-receiver.test.ts`, and `npm run lint` fails on `@typescript-eslint/no-unused-vars`, because the pruned file no longer suppresses it. Make `dropHandoffs` in `src/wake/seat-reset.ts` write when it is given no ids, and `wake.test.ts`'s "dropping nothing writes nothing" fails on its new assertion. In `fixtures/document-edits.ts` mutate `document` instead of the copy, and `document-edits.test.ts`'s "the document itself is unchanged" assertions fail.

Consumer-declaration: none -- the renamed exports (`TICK_SCOPES_ENV`, `unitsWithoutHostEnv`) are read only inside this repository (searched every repository on the host); the environment variable's own name, `A11Y_TICK_SCOPES_FILE`, is unchanged.
