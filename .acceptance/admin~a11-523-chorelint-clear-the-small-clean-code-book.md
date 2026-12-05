Step 4 of 12 of A11-523: the 94 reports of the ticket's small clean-code-book rules in `src/install/`, `src/host-units/`, `src/decision-run/`, `src/mcp/` and `src/plugins/` are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. No rule is configured differently, and no `eslint-disable` or suppression entry is added. Log text, side-effect order, return values and thrown errors do not change.

- `eqeqeq` (31): every `== null` / `!= null` keeps both `null` and `undefined` covered where the type allows both. The fakes' repeated `pull.closedAt != null` is `closedUnmerged(pull)` (`src/plugins/fakes/pull-closed.ts`, tested in `pull-closed.test.ts`); `unknown` API fields use a local `isSet`; optional strings use `?? null` into a local.
- `no-param-reassign` (25): the fake code host's world hands out row numbers and comment ids with `takeNumber()` / `takeCommentId()` and jumps the merge queue with `queueAtFront()`, methods of the world; the fake tracker's status changes are pure (`withStatus`, `completedBy`); `migrateHost`'s helpers are a `HostDraft` class over its own copy; `runCommand` sets the exit code through `CommandProcess.setExitCode`; herdr upkeep counts its new failures from the `newlyFailed` lines.
- `no-unused-vars` (22): unused imports and parameters removed (callers updated), rest-destructures that discard a key are `withoutKeys`.
- `no-noise-words` (6): `HOST_VARIABLE` → `HOST_ENV` (the name `project-config.ts` already uses for the same variable), `GH_REPO_ENV`, `IDENTITY_ENV`, `COMPILE_CACHE_ENV`, `viaHomeAlias`; the fake's `writeHeartbeatVariable` is written as a method of the contract it implements.
- `max-classes-per-file` (4): `BriefTooLargeError`, `BoardUnreachable`, `ServiceRefusal` and `ListModel` move to their own files; the first three are re-exported where they were, so no importer changes.
- `ai-no-ceremonial-catch` (2), `no-hybrid-class`, `stepdown-order`, `no-unneeded-ternary`, `test-asserts` (1 each): `attempt` / `attemptAsync` with the log in the failure branch; `ListModel.error` is private; `matches` follows `press`; `loaded !== undefined`; `parsedWithin` → `assertParsedWithin`.

The block runs typecheck and lint, the tests of the changed files (with a stand-in `tailscale` first on `PATH`), and prints each rule's total in `eslint-suppressions.json` on `origin/main` and on this branch: `@typescript-eslint/no-unused-vars` 355 -> 333, `no-param-reassign` 284 -> 259, `eqeqeq` 71 -> 40, `ai-no-ceremonial-catch` 75 -> 73, `test-asserts` 31 -> 30, `no-noise-words` 7 -> 1, `max-classes-per-file` 4 -> 0, `no-hybrid-class` 2 -> 1, `no-unneeded-ternary` 1 -> 0, `stepdown-order` 1 -> 0 (860 -> 766 in all). The last line fails the block unless the total is 766 or lower.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/plugins/fakes/pull-closed.test.ts src/plugins/fakes/code-host.test.ts src/plugins/fakes/code-host-rows.test.ts src/plugins/fakes/code-host-audit.test.ts src/plugins/fakes/tracker.test.ts src/install/command-exit.test.ts src/install/migrate-host.test.ts src/install/herdr-upkeep.test.ts src/install/update.test.ts src/install/tool-migrate-launchd.test.ts src/install/prompts.test.ts src/install/shell-command.test.ts src/install/ui-asset.test.ts src/install/plugin-install.test.ts src/mcp/cap.test.ts src/mcp/board-client.test.ts src/decision-run/brief.test.ts src/decision-run/classes/row-call-count-signal.test.ts src/decision-run/classes/unclaimed-blocker-cleared.test.ts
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
  if (nowAll > 766) process.exit(1);
' "$BEFORE" @typescript-eslint/no-unused-vars no-param-reassign eqeqeq clean-code-book/ai-no-ceremonial-catch clean-code-book/test-asserts clean-code-book/no-noise-words clean-code-book/ai-no-emoji clean-code-book/no-shared-test-state clean-code-book/ts-no-definite-assignment-assertion max-classes-per-file clean-code-book/no-command-query-mix clean-code-book/no-hybrid-class no-unneeded-ternary clean-code-book/stepdown-order clean-code-book/no-html-in-comments clean-code-book/return-boolean-directly clean-code-book/no-side-effects-in-predicates clean-code-book/no-pure-delegator clean-code-book/no-redundant-comments
rm -f "${BEFORE:?}"
```

Mutation: put back `const { gh: _gh, ...TICKETS_ONLY } = BASE;` in `src/install/migrate-host.test.ts`, and `npm run lint` fails on `@typescript-eslint/no-unused-vars`, because the pruned file no longer suppresses it. Make `closedUnmerged` answer `pull.closedAt !== null` alone, and `pull-closed.test.ts`'s "null or absent" test fails on the absent case. Make `queueAtFront` keep the old positions, and `code-host-rows.test.ts`'s jump-to-front case fails.

Consumer-declaration: none -- the renamed constants (`HOST_ENV` in `src/host-units/`, `GH_REPO_ENV`, `IDENTITY_ENV`, `COMPILE_CACHE_ENV`) are read only inside this repository (searched every repository on the host); the environment variables' own names are unchanged.
