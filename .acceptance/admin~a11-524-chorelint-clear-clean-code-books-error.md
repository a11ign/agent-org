Step 9 of 42 of A11-524, part 3 of A11-522: the 75 reports of `clean-code-book/error-handling-is-one-thing` and the 54 of `clean-code-book/max-block-statements` in the 30 files of `src/install` and `src/lib` that the plan names are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,101 -> 3,026 (75) and `max-block-statements` 3,134 -> 3,080 (54) on the merge base's totals. No rule is configured differently, no `eslint-disable` or suppression entry is added, and no new test is written.

The block runs typecheck and lint, runs 66 of the 67 test files that are changed or import a changed file directly against a copy of the fixture project (with a stand-in `tailscale` first on `PATH`), prints the two rules' totals on the merge base and on this branch, and fails unless they fell by exactly 75 and 54 and none of the step's files keeps an entry for either rule. One selected file is left out: `src/packaging/tick-heartbeat-is-written.test.ts`, whose test "#3880: a code host the tick cannot reach" fails on the host this was written on, on the clean base as on this branch.

Acceptance:
```bash
npm run typecheck && npm run lint || exit 1
P="$(mktemp -d)"; B="$(mktemp -d)"; BEFORE="$(mktemp)"
trap 'rm -rf "${P:?}" "${B:?}"; rm -f "${BEFORE:?}"' EXIT
cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|g" "$P/.agent-org/host.json"
git -C "$P" init -q && git -C "$P" add -A && git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture || exit 1
printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" node_modules/.bin/rstest run --config scripts/rstest/rstest.config.ts plugins/tailscale/checks.test.ts src/host-units/host-install-unattended.test.ts src/install/doctor.test.ts src/install/onboard.test.ts src/install/plugin-install.test.ts src/install/pnpm.test.ts src/install/shell-command.test.ts src/install/terminal.test.ts src/install/tool-migrate-launchd.test.ts src/install/tool-versions.test.ts src/install/ui-asset.test.ts src/install/ui-build-fallback.test.ts src/install/update-drain.test.ts src/install/update-safety.test.ts src/install/update.test.ts src/install/write-atomic.test.ts src/lib/git-sandbox.test.ts src/lib/resolve-typescript.test.ts src/lib/tree-wide-guard.test.ts src/mcp/read-tools.test.ts src/messaging/placeholders.test.ts src/messaging/reply-cli.test.ts src/messaging/sources/readers.test.ts src/messaging/watch-list.test.ts src/no-project-names.test.ts src/packaging/acceptance-commands.test.ts src/packaging/blocking-calls-ratchet.test.ts src/packaging/board-appendix-gate-record.test.ts src/packaging/board-liveness.test.ts src/packaging/board-reported-data-integrity.test.ts src/packaging/bootstrap-copies-match-toolchain.test.ts src/packaging/changeset-sweep-run.test.ts src/packaging/gh-call-inventory.test.ts src/packaging/gh-identity-declared.test.ts src/packaging/gh-token-jobs.test.ts src/packaging/git-reads-name-their-checkout.test.ts src/packaging/home-checkout-refusal.test.ts src/packaging/host-tool-install.test.ts src/packaging/messaging-units-start.test.ts src/packaging/mjs-ratchet.test.ts src/packaging/pin-ratchet.test.ts src/packaging/pr-template-acceptance.test.ts src/packaging/primary-checkout-guard.test.ts src/packaging/project-config.test.ts src/packaging/project-vocabulary.test.ts src/packaging/region-paths-checkout.test.ts src/packaging/row-claim-template-fields-rule.test.ts src/packaging/row-file.test.ts src/packaging/tick-survives-a-renamed-program.test.ts src/packaging/tool-version-agreement-unreadable.test.ts src/packaging/tool-version-agreement.test.ts src/packaging/tracker-leak-refusal.test.ts src/packaging/update-primary.test.ts src/packaging/waiting-language-rule.test.ts src/packaging/wake-start-budget.test.ts src/packaging/work-gate.test.ts src/packaging/work-tick-completion-record.test.ts src/packaging/work-tick-gate-budget.test.ts src/remedies-say-pnpm.test.ts src/ticket-mode/failed-retry.test.ts src/ticket-mode/host-route.test.ts src/ticket-mode/update-drain.test.ts src/ticket-port/review-claim.test.ts src/update-tool.test.ts src/work-gate-claim-stalled.test.ts src/work-tick-cost.test.ts
tests=$?
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const claimed = { "clean-code-book/error-handling-is-one-thing": 75, "clean-code-book/max-block-statements": 54 };
  const files = ["src/install/shell-command.ts", "src/install/terminal.ts", "src/install/tool-install.ts", "src/install/tool-migrate.ts", "src/install/tool-versions.test.ts", "src/install/tool-versions.ts", "src/install/ui-asset.test.ts", "src/install/ui-asset.ts", "src/install/ui-build-fallback.test.ts", "src/install/update-drain.ts", "src/install/update-safety.ts", "src/install/update.test.ts", "src/install/update.ts", "src/install/write-atomic.ts", "src/lib/changed-files.ts", "src/lib/cli-flags.ts", "src/lib/git-sandbox.test.ts", "src/lib/git-sandbox.ts", "src/lib/installed-tool-imports.ts", "src/lib/leak-patterns.ts", "src/lib/local-import-closure.ts", "src/lib/npm-cli-executable.ts", "src/lib/pin-ratchet.ts", "src/lib/resolve-typescript.ts", "src/lib/spawn-census.ts", "src/lib/tick-completion.ts", "src/lib/tool-version-agreement.ts", "src/lib/tree-wide-guard-org-side.ts", "src/lib/tree-wide-guard.test.ts", "src/lib/walk-scope.ts"];
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const [r, fell] of Object.entries(claimed)) {
    console.log(r + ": " + total(was, r) + " -> " + total(now, r));
    if (total(was, r) - total(now, r) !== fell) bad = true;
    for (const f of files) if (now[f]?.[r]) { console.log("still an entry: " + f + " " + r); bad = true; }
  }
  if (bad) process.exit(1);
' "$BEFORE"
status=$?
[ "$tests" -eq 0 ] || exit "$tests"
exit "$status"
```
