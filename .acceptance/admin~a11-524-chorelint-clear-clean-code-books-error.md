Step 15 of 42 of A11-524, part 3 of A11-522: the 75 reports of `clean-code-book/error-handling-is-one-thing` and the 133 of `clean-code-book/max-block-statements` in the 28 files of `src/trace` that the plan names are fixed in the code, not suppressed, and `eslint-suppressions.json` is pruned. `error-handling-is-one-thing` 2,736 -> 2,661 (75) and `max-block-statements` 2,802 -> 2,669 (133) on the merge base's totals. No rule is configured differently, and no `eslint-disable` or suppression entry is added. No new test is written. `src/trace/freshness-effects.ts` is new: the two effects against the real host and the constants they use, moved out of `freshness.ts` to keep it under `max-lines`. `freshness.ts` re-exports the same names, so the change adds no exported name.

The block runs typecheck and lint, runs 31 test files against a copy of the fixture project (with a stand-in `tailscale` first on `PATH`), prints the two rules' totals on the merge base and on this branch, and fails unless they fell by exactly 75 and 133 and none of the step's files keeps an entry for either rule. The test files are those changed and those that import a changed source directly. None is left out.

Acceptance:
```bash
npm run typecheck && npm run lint || exit 1
P="$(mktemp -d)"; B="$(mktemp -d)"; BEFORE="$(mktemp)"
trap 'rm -rf "${P:?}" "${B:?}"; rm -f "${BEFORE:?}"' EXIT
cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|g" "$P/.agent-org/host.json"
git -C "$P" init -q && git -C "$P" add -A && git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture || exit 1
printf '#!/bin/sh\nexit 0\n' > "$B/tailscale"; chmod +x "$B/tailscale"
PATH="$B:$PATH" AGENT_ORG_HOST="$P/.agent-org/host.json" node_modules/.bin/rstest run --config scripts/rstest/rstest.config.ts src/gh-conditional.test.ts src/packaging/haiku-tier-report.test.ts src/packaging/haiku-tier.test.ts src/packaging/trace-compaction-spend.test.ts src/packaging/trace-store-compact.test.ts src/packaging/trace-store-readers.test.ts src/packaging/trace-wake-outcome.test.ts src/serve-by-run.test.ts src/trace/aggregate.test.ts src/trace/clock-feed.test.ts src/trace/codex-price.test.ts src/trace/codex-turns.test.ts src/trace/freshness-healthy-schedules.test.ts src/trace/freshness.test.ts src/trace/gh-calls.test.ts src/trace/github-events.test.ts src/trace/growth.test.ts src/trace/haiku-tier-report.test.ts src/trace/headless-pilot.test.ts src/trace/ingest-state.test.ts src/trace/manager-spend.test.ts src/trace/map.test.ts src/trace/otel-receiver.test.ts src/trace/publish.test.ts src/trace/swimlane.test.ts src/trace/trace.test.ts src/trace/triage-jev.test.ts src/trace/triage-sample.test.ts src/trace/waterfall.test.ts src/work-gate/route-outcome-pass.test.ts src/work-tick-health.test.ts
tests=$?
git show "$(git merge-base HEAD origin/main)":eslint-suppressions.json > "$BEFORE"
node -e '
  const fs = require("fs");
  const [before] = process.argv.slice(1);
  const claimed = { "clean-code-book/error-handling-is-one-thing": 75, "clean-code-book/max-block-statements": 133 };
  const files = ["src/trace/aggregate.test.ts", "src/trace/aggregate.ts", "src/trace/codex-turns.ts", "src/trace/freshness-healthy-schedules.test.ts", "src/trace/freshness.test.ts", "src/trace/freshness.ts", "src/trace/gh-calls.ts", "src/trace/github-events.ts", "src/trace/growth.test.ts", "src/trace/growth.ts", "src/trace/headless-pilot.test.ts", "src/trace/headless-pilot.ts", "src/trace/ingest-state.ts", "src/trace/manager-spend.ts", "src/trace/map.ts", "src/trace/otel-receiver.test.ts", "src/trace/otel-receiver.ts", "src/trace/publish.test.ts", "src/trace/publish.ts", "src/trace/store.ts", "src/trace/swimlane.ts", "src/trace/trace.test.ts", "src/trace/trace.ts", "src/trace/triage-jev.test.ts", "src/trace/triage-jev.ts", "src/trace/triage-sample.ts", "src/trace/waterfall.test.ts", "src/trace/waterfall.ts"];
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
