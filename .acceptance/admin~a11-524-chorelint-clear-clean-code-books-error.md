Step 8 of 42 of A11-524, part 3 of A11-522: the 83 reports of `clean-code-book/error-handling-is-one-thing` and the 92 of `clean-code-book/max-block-statements` in the 40 files of `src/install` that the plan names are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,184 -> 3,101 (83) and `max-block-statements` 3,226 -> 3,134 (92) on the merge base's totals. No rule is configured differently, and no `eslint-disable` or suppression entry is added. One module is new, `src/install/herdr-program.ts`: `herdr-upkeep.ts` would have passed 500 lines.

The block runs typecheck and lint, runs the 43 test files that are changed or import a changed file directly against a copy of the fixture project (with a stand-in `tailscale` first on `PATH`), prints the two rules' totals on the merge base and on this branch, and fails unless they fell by exactly 83 and 92 and none of the step's files keeps an entry for either rule. No selected file is left out.

Acceptance:
```bash
npm run typecheck && npm run lint || exit 1
P="$(mktemp -d)"; B="$(mktemp -d)"; BEFORE="$(mktemp)"
trap 'rm -rf "${P:?}" "${B:?}"; rm -f "${BEFORE:?}"' EXIT
cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|g" "$P/.agent-org/host.json"
git -C "$P" init -q && git -C "$P" add -A && git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture || exit 1
printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" node_modules/.bin/rstest run --config scripts/rstest/rstest.config.ts plugins/github/checks.test.ts plugins/linear/index.test.ts plugins/local/local.test.ts plugins/tailscale/checks.test.ts src/install/bun.test.ts src/install/chromium.test.ts src/install/command-exit.test.ts src/install/doctor-repair.test.ts src/install/doctor.test.ts src/install/gh-account.test.ts src/install/herdr-install.test.ts src/install/herdr-move.test.ts src/install/herdr-service.test.ts src/install/herdr-upkeep.test.ts src/install/house-notes.test.ts src/install/install-sh.test.ts src/install/migrate-host.test.ts src/install/onboard-demo.test.ts src/install/onboard-profile.test.ts src/install/onboard-repos.test.ts src/install/onboard.test.ts src/install/paths.test.ts src/install/plugin-install.test.ts src/install/prompts.test.ts src/install/service-cli.test.ts src/install/service-launchd.test.ts src/install/service.test.ts src/install/shell-command.test.ts src/install/time-limit.test.ts src/install/tool-migrate-launchd.test.ts src/install/tool-versions.test.ts src/install/ui-asset.test.ts src/install/ui-build-fallback.test.ts src/install/update-drain.test.ts src/install/update.test.ts src/mcp/restart-tool.test.ts src/ticket-mode/capture-command.test.ts src/ticket-mode/ci-spend/rules.test.ts src/ticket-mode/escalation.test.ts src/ticket-mode/host-alerts.test.ts src/ticket-mode/host-route.test.ts src/ticket-mode/pool-exposure.test.ts src/ticket-mode/ui-build.test.ts
tests=$?
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const claimed = { "clean-code-book/error-handling-is-one-thing": 83, "clean-code-book/max-block-statements": 92 };
  const files = ["src/install/breaking-release.ts", "src/install/bun.test.ts", "src/install/bun.ts", "src/install/chromium.ts", "src/install/command-exit.ts", "src/install/doctor-repair.ts", "src/install/doctor.test.ts", "src/install/doctor.ts", "src/install/fixtures/release-server.ts", "src/install/gh-account.test.ts", "src/install/gh-account.ts", "src/install/herdr-install.test.ts", "src/install/herdr-install.ts", "src/install/herdr-move.ts", "src/install/herdr-place.ts", "src/install/herdr-plugins.ts", "src/install/herdr-service.test.ts", "src/install/herdr-upkeep.test.ts", "src/install/herdr-upkeep.ts", "src/install/house-notes.ts", "src/install/instance-queue.ts", "src/install/migrate-host.test.ts", "src/install/migrate-host.ts", "src/install/onboard-demo.test.ts", "src/install/onboard-profile.ts", "src/install/onboard-repos.test.ts", "src/install/onboard-repos.ts", "src/install/onboard.test.ts", "src/install/onboard.ts", "src/install/paths.ts", "src/install/plugin-install.test.ts", "src/install/plugin-install.ts", "src/install/plugin-upkeep.ts", "src/install/prompts.test.ts", "src/install/prompts.ts", "src/install/service-cli.test.ts", "src/install/service.test.ts", "src/install/service.ts", "src/install/shell-command-cli.ts", "src/install/shell-command-fix.ts", "src/install/herdr-program.ts"];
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
