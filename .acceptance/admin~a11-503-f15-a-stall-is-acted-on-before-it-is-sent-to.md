`messaging:watch` sends no stall any more: the stall kinds `stall:all-idle` and `stall:no-merge` are removed (A11-503, F15 of `docs/human-waits.md`). `stall` is no longer an event kind (`EVENT_KINDS`) or a kind with an audience (`DEFAULT_CONFIG.kinds`), so a stall event is refused at the event door; the watch's `STALLS` host source, `observeStalls`, `allIdleEvents`, `noMergeEvents`, `DEFAULT_STALL_CONFIG`, the herdr seat sample (`takeSample`, `samples.jsonl`) and `readTicks` are gone, and `readFixRow` accepts only incident keys. `stall.ts` keeps the helpers the other sources import (`observe`, `instant`, `span`, `requireReader`, `withMeaning`), and `readLastMerge` stays for the `lastMerge` placeholder. One watch run with nothing failing makes two `gh api` calls instead of four. A stall ask still open on an old ledger is not folded as an open ask (`asks.ts`), since nothing would ever clear it.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/messaging/audience.test.ts src/messaging/sources/readers.test.ts src/messaging/sources/stall.test.ts src/messaging/asks.test.ts src/messaging/audit.test.ts src/messaging/measure.test.ts src/messaging/sources/incidents.test.ts src/messaging/placeholders.test.ts
npm run typecheck
npx eslint src/messaging/asks.ts src/messaging/core.ts src/messaging/event.ts src/messaging/watch.ts src/messaging/sources/readers.ts src/messaging/sources/stall.ts src/messaging/sources/summary.ts src/messaging/audience.test.ts src/messaging/sources/readers.test.ts src/messaging/sources/stall.test.ts src/messaging/asks.test.ts src/messaging/audit.test.ts src/messaging/measure.test.ts
! grep -rn '"stall"' src/messaging/event.ts src/messaging/core.ts
! grep -rn 'observeStalls\|takeSample\|readTicks' src --include='*.ts'
```

Step 2 of 2: `docs/human-waits.md` marks F15 as removed. Section G2's stall row (`core.ts:54-57`, `stall.ts:91-92`) says the path is removed, why, and has gap `none`; Coverage point 2 says only `request` is an ask, with the core's current lines; and the F15 follow-up begins `**Removed (A11-503).**`.

Acceptance:
```bash
set -eu
doc=docs/human-waits.md
fail() { echo "FAIL: $*"; exit 1; }
# F15 is marked removed, and no row is left with gap F15.
grep -q '^- \*\*F15\. A stall is sent to the chairman as an ask\.\*\* \*\*Removed (A11-503)\.\*\*' "$doc" || fail "F15 bullet not marked removed"
if grep '^|' "$doc" | grep -q '| F15 |$'; then fail "a row still has gap F15"; fi
grep -F '| `src/messaging/core.ts:54-57`, `src/messaging/sources/stall.ts:91-92` (removed by A11-503) |' "$doc" | grep -q '| removed: only the disabled `messaging:watch` ran it, and ticket mode reports its holds through `board_status` and `needs_attention` (A11-472, A11-473) (A11-503).*| none |$' || fail "stall row"
grep -q 'Only `request` is an ask' "$doc" || fail "Coverage point 2"
if grep -q 'Only `request` and `stall` are asks' "$doc"; then fail "Coverage point 2 still names stall as an ask"; fi
# What the doc says about the code is true at this head.
grep -q 'export const EVENT_KINDS = Object.freeze(\["request", "incident", "summary", "release", "milestone", "watch"\]);' src/messaging/event.ts || fail "EVENT_KINDS"
[ -d src/messaging ] && [ -d plugins ] || fail "run from the repository root"
if grep -rnE '\b(observeStalls|STALLS)\b' src plugins --include='*.ts' --exclude='*.test.ts' | grep -v '^[^:]*:[0-9]*: *//' | grep -v '^[^:]*:[0-9]*: *\*' | grep -q .; then fail "the stall source is still referenced in code"; fi
sed -n 49p src/messaging/core.ts | grep -q 'kinds: Object.freeze({' || fail "core.ts:49"
sed -n 62p src/messaging/core.ts | grep -q '^  }),$' || fail "core.ts:62"
sed -n 217p src/messaging/core.ts | grep -q 'declares no audience' || fail "core.ts:217"
sed -n 230p src/messaging/core.ts | grep -q 'announcement not sent: ' || fail "core.ts:230"
sed -n 249p src/messaging/core.ts | grep -q 'return refuseAsking(ctx, event);' || fail "core.ts:249"
sed -n 500p src/ticket-mode/pool-start.ts | grep -q '^export function deliberateHold' || fail "pool-start.ts:500"
sed -n 49p src/messaging/asks.ts | grep -q 'RETIRED_ASK_KEY = /^stall:/' || fail "asks.ts:49"
# The doc cites the lines the checks above pin.
for cite in 'src/messaging/core.ts:49-62' 'src/messaging/core.ts:230`, `:249`), and a kind that declares no audience (`:217`)' 'src/ticket-mode/pool-start.ts:500' 'src/messaging/asks.ts:49'; do grep -qF "$cite" "$doc" || fail "doc does not cite $cite"; done
grep -q 'describe("A11-503: a stall is not a message kind, and the watch has no stall source"' src/messaging/audience.test.ts || fail "the A11-503 test"
echo "step 2 acceptance passed"
```
