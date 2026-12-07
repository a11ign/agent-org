Step 1 of 42 of A11-524, part 3 of A11-522: the 31 reports of `clean-code-book/error-handling-is-one-thing` and the 13 of `clean-code-book/max-block-statements` in the 7 files of `plugins/atomic-reviewer` that the plan names (`codex-trust.test.ts`, `codex-trust.ts`, `port.test.ts`, `port.ts`, `prompt.test.ts`, `reviewer-dialog.test.ts`, `two-pools.test.ts`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,576 -> 3,545 (31) and `max-block-statements` 3,600 -> 3,587 (13) on the merge base's totals. No rule is configured differently, and no `eslint-disable` or suppression entry is added. Each `try` with its `catch` and `finally` moved into a function of its own that the original function returns from (`readConfigText`, `parsedTrustConfig`, `writeTrustEntry`, `parseWithEntry`, `firstLineOfDescriptor`, `runReleasingSeat`, `writeClaimRelease`, `readPane`, `postThroughDoor`, `readUncommittedPaths`, `modifiedAt`); a block of more than two statements became a call to a function named for what it does. Counts of other rules in these files only fell or stayed.

The block runs typecheck and lint, runs the 15 test files of `plugins/atomic-reviewer` (the changed ones and every file that imports `codex-trust.ts` or `port.ts` directly, or imports them through `index.ts`) and the 2 outside it that import `port.ts` directly (with a stand-in `tailscale` first on `PATH`), prints the two rules' totals on the merge base and on this branch, and fails unless `error-handling-is-one-thing` fell by exactly 31, `max-block-statements` by exactly 13, and none of the step's files keeps an entry for either rule.

Acceptance:
```bash
npm run typecheck && npm run lint
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh
exit 0
' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts plugins/atomic-reviewer/checks.test.ts plugins/atomic-reviewer/ci-rule.test.ts plugins/atomic-reviewer/codex-trust.test.ts plugins/atomic-reviewer/conformance.test.ts plugins/atomic-reviewer/dotted-repository.test.ts plugins/atomic-reviewer/index.test.ts plugins/atomic-reviewer/long-seat-name.test.ts plugins/atomic-reviewer/onboard.test.ts plugins/atomic-reviewer/port.test.ts plugins/atomic-reviewer/prompt.test.ts plugins/atomic-reviewer/review-command.test.ts plugins/atomic-reviewer/reviewer-dialog.test.ts plugins/atomic-reviewer/settled.test.ts plugins/atomic-reviewer/start-holds-no-loop.test.ts plugins/atomic-reviewer/two-pools.test.ts src/session-tmp.test.ts src/ticket-mode/pool-reviewer-slow-verdict.test.ts
tests=$?
rm -rf "${P:?}" "${B:?}"
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const rules = ["clean-code-book/error-handling-is-one-thing", "clean-code-book/max-block-statements"];
  const claimed = { "clean-code-book/error-handling-is-one-thing": 31, "clean-code-book/max-block-statements": 13 };
  const files = ["plugins/atomic-reviewer/codex-trust.test.ts", "plugins/atomic-reviewer/codex-trust.ts", "plugins/atomic-reviewer/port.test.ts", "plugins/atomic-reviewer/port.ts", "plugins/atomic-reviewer/prompt.test.ts", "plugins/atomic-reviewer/reviewer-dialog.test.ts", "plugins/atomic-reviewer/two-pools.test.ts"];
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) {
    console.log(r + ": " + total(was, r) + " -> " + total(now, r));
    if (total(was, r) - total(now, r) !== claimed[r]) bad = true;
    for (const f of files) if (now[f]?.[r]) { console.log("still an entry: " + f + " " + r); bad = true; }
  }
  if (bad) process.exit(1);
' "$BEFORE"
status=$?; rm -f "${BEFORE:?}"; [ "$tests" -eq 0 ] && exit "$status" || exit "$tests"
```
