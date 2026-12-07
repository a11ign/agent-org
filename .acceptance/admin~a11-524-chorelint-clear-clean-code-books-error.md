Step 4 of 42 of A11-524, part 3 of A11-522: the 90 reports of `clean-code-book/error-handling-is-one-thing` and the 70 of `clean-code-book/max-block-statements` in the 37 files that the plan names (`plugins/github/ticket-pulls.ts` to `plugins/telegram/send.ts` in path order, across `plugins/github`, `github-issues`, `linear`, `local`, `slack`, `tailscale` and `telegram`) are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,368 -> 3,278 (90) and `max-block-statements` 3,457 -> 3,387 (70) on the merge base's totals. No rule is configured differently, and no `eslint-disable` or suppression entry is added. Each `try` with its `catch` and `finally` moved into a function of its own, or a block of more than two statements became a call to a function named for what it does. Counts of other rules in these files only fell or stayed.

The block runs typecheck and lint, runs the 42 test files that are the changed test files, the sibling `.test.ts` of each changed file and every test file that imports a changed file directly (with a stand-in `tailscale` first on `PATH`), prints the two rules' totals on the merge base and on this branch, and fails unless `error-handling-is-one-thing` fell by exactly 90, `max-block-statements` by exactly 70, and none of the step's files keeps an entry for either rule. One selected file is left out: `src/packaging/host-units.test.ts` is in the host-bound set, and its one failing test on this host (`#2332: END TO END`) fails on the base too.

Acceptance:
```bash
npm run typecheck && npm run lint || exit 1
P="$(mktemp -d)"; B="$(mktemp -d)"; BEFORE="$(mktemp)"
trap 'rm -rf "${P:?}" "${B:?}"; rm -f "${BEFORE:?}"' EXIT
cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts plugins/github-issues/conformance.test.ts plugins/github-issues/fixture-run.test.ts plugins/github-issues/source.test.ts plugins/github/app-token.test.ts plugins/github/event-operations-async.test.ts plugins/github/identity-checks.test.ts plugins/github/ticket-pulls.test.ts plugins/github/update-branch.test.ts plugins/github/wrapper.test.ts plugins/linear/archive.test.ts plugins/linear/call-log.test.ts plugins/linear/conformance.test.ts plugins/linear/hook.test.ts plugins/linear/key.test.ts plugins/linear/linear.test.ts plugins/linear/onboard.test.ts plugins/linear/tracker-writes.test.ts plugins/local/local.test.ts plugins/slack/index.test.ts plugins/tailscale/checks.test.ts plugins/tailscale/conformance.test.ts plugins/tailscale/exposure.test.ts plugins/tailscale/index.test.ts plugins/tailscale/onboard.test.ts plugins/tailscale/tailnet.test.ts plugins/telegram/audience.test.ts plugins/telegram/pair.test.ts plugins/telegram/poll.test.ts plugins/telegram/send.test.ts src/app-role-silent.test.ts src/app-token-cache.test.ts src/gh-identity.test.ts src/install/doctor.test.ts src/install/onboard.test.ts src/install/service.test.ts src/packaging/gh-author-fallback.test.ts src/packaging/gh-wrapper-guard.test.ts src/packaging/host-project-paths.test.ts src/packaging/reviewer-app-role.test.ts src/plugins/boundary.test.ts src/ticket-mode/config-schema.test.ts src/ticket-mode/pool-linear-connections.test.ts
tests=$?
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const rules = ["clean-code-book/error-handling-is-one-thing", "clean-code-book/max-block-statements"];
  const claimed = { "clean-code-book/error-handling-is-one-thing": 90, "clean-code-book/max-block-statements": 70 };
  const files = ["plugins/github/ticket-pulls.ts", "plugins/github/update-branch.ts", "plugins/github/wrapper.ts", "plugins/github-issues/checks.ts", "plugins/github-issues/client.ts", "plugins/github-issues/fake-github.ts", "plugins/github-issues/fixture-run.test.ts", "plugins/github-issues/issues.ts", "plugins/github-issues/settings.ts", "plugins/github-issues/source.test.ts", "plugins/github-issues/source.ts", "plugins/linear/call-log.test.ts", "plugins/linear/call-log.ts", "plugins/linear/checks.ts", "plugins/linear/conformance.test.ts", "plugins/linear/hook.test.ts", "plugins/linear/key.ts", "plugins/linear/linear.test.ts", "plugins/linear/linear.ts", "plugins/linear/onboard.test.ts", "plugins/linear/onboard.ts", "plugins/linear/tracker-writes.ts", "plugins/local/local.test.ts", "plugins/slack/checks.ts", "plugins/slack/index.test.ts", "plugins/tailscale/checks.ts", "plugins/tailscale/exposure.ts", "plugins/tailscale/index.test.ts", "plugins/tailscale/onboard.ts", "plugins/tailscale/stub.ts", "plugins/tailscale/tailnet.ts", "plugins/telegram/audience.test.ts", "plugins/telegram/pair.test.ts", "plugins/telegram/pair.ts", "plugins/telegram/poll.ts", "plugins/telegram/send.test.ts", "plugins/telegram/send.ts"];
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
status=$?; [ "$tests" -eq 0 ] && exit "$status" || exit "$tests"
```
