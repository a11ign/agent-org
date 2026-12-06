Step 2 of 21 of A11-528: the 32 reports of the four naming rules in 23 files of `plugins/github`, `plugins/linear`, `plugins/telegram`, `scripts` and `ui` are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `clean-code-book/name-length-matches-scope` 2,869 -> 2,854 (15), `id-denylist` 1,186 -> 1,180 (6), `clean-code-book/no-flag-argument` 144 -> 133 (11), `clean-code-book/no-number-series-names` 126 -> 126 (0). No rule is configured differently, and no `eslint-disable` or suppression entry is added. Only identifiers change, and the flag arguments of test helpers become two functions or an options object whose field names the choice, with every caller changed. The one parameter that no caller ever passed (`isProtected` of `BRANCH_ANSWER`) is removed.

The block runs typecheck and lint (and the UI typecheck), loads every changed non-UI source file under Node's type stripping, runs the root test files that are changed or import a changed file directly (with a stand-in `tailscale` first on `PATH`), runs the UI unit and page tests of the changed UI files (then restores `ui/captures`, which the page tests rewrite on this host), and prints the four rules' totals on the merge base and on this branch. It fails unless each dropped by exactly the number above and none of this step's files has an entry for any of the four rules.

Acceptance:
```bash
npm run typecheck && npm run lint && npm run ui:typecheck
for f in plugins/github/rows/pr-hold-calls.ts plugins/github/rows/pr-open-calls.ts plugins/telegram/pair.ts scripts/loop-load.ts ; do node --input-type=module -e "await import('./$f')" || exit 1; done
P="$(mktemp -d)"; cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"
git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
B="$(mktemp -d)"; printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts plugins/github/rows/outside-arm-verdicts.test.ts plugins/github/rows/project-membership.test.ts plugins/github/rows/required-contexts.test.ts plugins/github/rows/rows-since.test.ts plugins/github/stack-retarget.test.ts plugins/github/verdict-door.test.ts plugins/linear/index.test.ts plugins/telegram/send.test.ts plugins/telegram/pair.test.ts src/packaging/merge-method-is-one-fact.test.ts src/ticket-mode/loop-load-routes.test.ts src/ticket-mode/request-thread-load.test.ts || exit 1
rm -rf "${P:?}" "${B:?}"
pnpm --dir ui install --frozen-lockfile && pnpm ui:build
(cd ui && npx rstest run --config rstest.config.ts src/api/use-poll.test.tsx src/lessons/lessons-page.test.tsx src/new-ticket/new-ticket-request.test.tsx src/settings/settings-model.test.ts src/tickets/tickets-model.test.ts src/run-detail/run-detail-checks.test.tsx src/run-detail/run-detail-model.test.ts test/new-ticket/new-ticket.page.test.ts test/settings/settings.page.test.ts test/responsive) || exit 1
git checkout -- ui/captures
BEFORE="$(mktemp)"
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before, ...args] = process.argv.slice(1);
  const rules = ["clean-code-book/name-length-matches-scope", "id-denylist", "clean-code-book/no-flag-argument", "clean-code-book/no-number-series-names"];
  const claimed = { "clean-code-book/name-length-matches-scope": 15, "id-denylist": 6, "clean-code-book/no-flag-argument": 11, "clean-code-book/no-number-series-names": 0 };
  const total = (d, r) => Object.values(d).reduce((n, e) => n + (e[r]?.count ?? 0), 0);
  const was = JSON.parse(fs.readFileSync(before, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  let bad = false;
  for (const r of rules) { console.log(r + ": " + total(was, r) + " -> " + total(now, r)); if (total(was, r) - total(now, r) !== claimed[r]) bad = true; }
  for (const f of args) for (const r of rules) if (now[f]?.[r]) { console.log("still suppressed: " + f + " " + r); bad = true; }
  if (bad) process.exit(1);
' "$BEFORE" plugins/github/rows/outside-arm-verdicts.test.ts plugins/github/rows/pr-hold-calls.ts plugins/github/rows/pr-open-calls.ts plugins/github/rows/project-membership.test.ts plugins/github/rows/required-contexts.test.ts plugins/github/rows/rows-since.test.ts plugins/github/stack-retarget.test.ts plugins/github/verdict-door.test.ts plugins/linear/index.test.ts plugins/telegram/pair.ts plugins/telegram/send.test.ts scripts/loop-load.ts ui/src/api/use-poll.test.tsx ui/src/lessons/lessons-page.test.tsx ui/src/new-ticket/new-ticket-request.test.tsx ui/src/run-detail/Steps.tsx ui/src/run-detail/run-detail-model.ts ui/src/settings/settings-model.test.ts ui/src/tickets/tickets-model.test.ts ui/test/new-ticket/new-ticket.page.test.ts ui/test/responsive/baselines.ts ui/test/responsive/layout.ts ui/test/settings/settings.page.test.ts
rm -f "${BEFORE:?}"
```
