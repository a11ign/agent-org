Step 10 of 42 of A11-524, part 3 of A11-522: the 17 reports of `clean-code-book/error-handling-is-one-thing` and the 15 of `clean-code-book/max-block-statements` in the 15 files of `src/mcp` and `src/merge-guard` that the plan names are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,026 -> 3,009 (17) and `max-block-statements` 3,080 -> 3,065 (15) on the merge base's totals. No rule is configured differently, no `eslint-disable` or suppression entry is added. One older bug in `src/mcp/cap.ts`, a file the step changes, is fixed with two new tests in `src/mcp/cap.test.ts`: `capText` cut inside an emoji at some limits, and looped for ever on a limit smaller than its own closing line. Nothing else changes behaviour.

The block runs typecheck and lint, runs 24 test files against a copy of the fixture project (with a stand-in `tailscale` first on `PATH`), prints the two rules' totals on the merge base and on this branch, and fails unless they fell by exactly 17 and 15 and none of the step's files keeps an entry for either rule. The test files are the 20 that are changed or import a changed file directly, and four more that reach a moved function through `src/merge-guard.ts` or read the changed sources: `src/packaging/git-reads-name-their-checkout.test.ts`, `src/packaging/merge-guard.test.ts`, `src/packaging/tests-first.test.ts`, `src/packaging/workflow-run-liveness.test.ts`. No file is left out.

Acceptance:
```bash
npm run typecheck && npm run lint || exit 1
P="$(mktemp -d)"; B="$(mktemp -d)"; BEFORE="$(mktemp)"
trap 'rm -rf "${P:?}" "${B:?}"; rm -f "${BEFORE:?}"' EXIT
cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|g" "$P/.agent-org/host.json"
git -C "$P" init -q && git -C "$P" add -A && git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture || exit 1
printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" node_modules/.bin/rstest run --config scripts/rstest/rstest.config.ts src/mcp/action-tools.test.ts src/mcp/arm-tool.test.ts src/mcp/board-client.test.ts src/mcp/board-holds.test.ts src/mcp/cap.test.ts src/mcp/config-tools.test.ts src/mcp/doctor-tool.test.ts src/mcp/log-tools.test.ts src/mcp/pair-tool.test.ts src/mcp/pane-tool.test.ts src/mcp/protocol.test.ts src/mcp/pull-tools.test.ts src/mcp/read-tools.test.ts src/mcp/repo-file-tool.test.ts src/mcp/restart-tool.test.ts src/mcp/server.test.ts src/mcp/ticket-text.test.ts src/mcp/tracker-tools.test.ts src/packaging/git-reads-name-their-checkout.test.ts src/packaging/merge-guard-checks-rule.test.ts src/packaging/merge-guard-reconciliation.test.ts src/packaging/merge-guard.test.ts src/packaging/tests-first.test.ts src/packaging/workflow-run-liveness.test.ts
tests=$?
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const claimed = { "clean-code-book/error-handling-is-one-thing": 17, "clean-code-book/max-block-statements": 15 };
  const files = ["src/mcp/action-tools.ts", "src/mcp/board-client.test.ts", "src/mcp/board-client.ts", "src/mcp/cap.ts", "src/mcp/log-tools.test.ts", "src/mcp/pane-tool.test.ts", "src/mcp/protocol.ts", "src/mcp/pull-tools.test.ts", "src/mcp/restart-tool.ts", "src/mcp/server.test.ts", "src/mcp/server.ts", "src/mcp/tracker-tools.test.ts", "src/merge-guard/checks-rule.ts", "src/merge-guard/reconciliation.ts", "src/merge-guard/safety-verdict.ts"];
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
