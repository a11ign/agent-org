Step 11 of 42 of A11-524, part 3 of A11-522: the 72 reports of `clean-code-book/error-handling-is-one-thing` and the 84 of `clean-code-book/max-block-statements` in the 40 files of `src/messaging` that the plan names are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 3,009 -> 2,937 (72) and `max-block-statements` 3,065 -> 2,981 (84) on the merge base's totals. No rule is configured differently, no `eslint-disable` or suppression entry is added, and no new test is written. The listener's single-instance lock moved from `listen.ts` to the new `src/messaging/listener-lock.ts`, because `listen.ts` would have passed `max-lines`; `listen.ts` re-exports the three names.

The block runs typecheck and lint, runs 52 test files against a copy of the fixture project (with a stand-in `tailscale` first on `PATH`), prints the two rules' totals on the merge base and on this branch, and fails unless they fell by exactly 72 and 84 and none of the step's files keeps an entry for either rule. The test files are the 50 that are changed or import a changed file directly, and two more that run or classify a changed source: `src/packaging/git-spawn-classification.test.ts` and `src/packaging/messaging-units-start.test.ts`. No file is left out.

Acceptance:
```bash
npm run typecheck && npm run lint || exit 1
P="$(mktemp -d)"; B="$(mktemp -d)"; BEFORE="$(mktemp)"
trap 'rm -rf "${P:?}" "${B:?}"; rm -f "${BEFORE:?}"' EXIT
cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|g" "$P/.agent-org/host.json"
git -C "$P" init -q && git -C "$P" add -A && git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture || exit 1
printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" node_modules/.bin/rstest run --config scripts/rstest/rstest.config.ts plugins/github/rows/messaging-rows.test.ts plugins/telegram/audience.test.ts plugins/telegram/pair.test.ts plugins/telegram/poll.test.ts src/decision-confidence-post.test.ts src/messaging/answers.test.ts src/messaging/ask-ceo.test.ts src/messaging/asks.test.ts src/messaging/audience.test.ts src/messaging/audit-tick.test.ts src/messaging/audit.test.ts src/messaging/chats.test.ts src/messaging/classify.test.ts src/messaging/config.test.ts src/messaging/converse.test.ts src/messaging/core-silent-record.test.ts src/messaging/core.test.ts src/messaging/correct.test.ts src/messaging/forme-button.test.ts src/messaging/github-writer.test.ts src/messaging/inbound.test.ts src/messaging/listen.test.ts src/messaging/measure.test.ts src/messaging/offsets.test.ts src/messaging/placeholders.test.ts src/messaging/plugin.test.ts src/messaging/provider-contract.test.ts src/messaging/record.test.ts src/messaging/reply-cli.test.ts src/messaging/reply.test.ts src/messaging/selftest.test.ts src/messaging/session-queue.test.ts src/messaging/sources/emergency-priority.test.ts src/messaging/sources/incidents.test.ts src/messaging/sources/milestones.test.ts src/messaging/sources/readers.test.ts src/messaging/sources/releases.test.ts src/messaging/sources/requests.test.ts src/messaging/sources/summary.test.ts src/messaging/sources/watched.test.ts src/messaging/walk.test.ts src/messaging/watch-buttons.test.ts src/messaging/watch-list.test.ts src/messaging/watch-provider.test.ts src/packaging/machinery-flag-switch.test.ts src/packaging/persistent-seat-running.test.ts src/route-guard.test.ts src/ticket-mode/readings/announce.test.ts src/ticket-mode/readings/sweep.test.ts src/update-tool.test.ts src/packaging/git-spawn-classification.test.ts src/packaging/messaging-units-start.test.ts
tests=$?
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const claimed = { "clean-code-book/error-handling-is-one-thing": 72, "clean-code-book/max-block-statements": 84 };
  const files = ["src/messaging/answers.test.ts", "src/messaging/answers.ts", "src/messaging/ask-ceo.ts", "src/messaging/asks.test.ts", "src/messaging/asks.ts", "src/messaging/audience.test.ts", "src/messaging/audit-tick.test.ts", "src/messaging/audit.ts", "src/messaging/brief-source.test.support.ts", "src/messaging/chats.test.ts", "src/messaging/chats.ts", "src/messaging/check.ts", "src/messaging/classify.test.ts", "src/messaging/classify.ts", "src/messaging/config.test.ts", "src/messaging/config.ts", "src/messaging/converse.test.ts", "src/messaging/converse.ts", "src/messaging/core.test.ts", "src/messaging/core.ts", "src/messaging/correct.test.ts", "src/messaging/fake-provider.ts", "src/messaging/inbound.test.ts", "src/messaging/ledger.ts", "src/messaging/listen.test.ts", "src/messaging/listen.ts", "src/messaging/measure.test.ts", "src/messaging/measure.ts", "src/messaging/offsets.ts", "src/messaging/pair.ts", "src/messaging/placeholders.test.ts", "src/messaging/placeholders.ts", "src/messaging/plugin.ts", "src/messaging/provider-contract.test.ts", "src/messaging/record.test.ts", "src/messaging/record.ts", "src/messaging/reply-cli.test.ts", "src/messaging/reply-cli.ts", "src/messaging/reply.test.ts", "src/messaging/reply.ts", "src/messaging/listener-lock.ts"];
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
