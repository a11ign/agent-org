`messaging:watch` sends no request any more: the request source (`readRequests`, `observeRequests`), its buttons, its open-request keys and its snooze filter are removed, so a `needs:chairman` row whose brief is refused no longer sits labelled with nobody told (A11-502, F14 of `docs/human-waits.md`). `requestEvent` stays for `chairman:correct`. `messaging:listen` sends the "not delivered" notice again when it could not send it at the time: `retryUndeliveredNotices` runs at start and every 60 s (`startNoticeRetries`), sends `notReached()` as a reply to the chairman's message, writes one `converse-notice` line per try, stops after three tries and logs the third failure once, and skips refusals more than 24 hours old.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/messaging/listen.test.ts src/messaging/sources/requests.test.ts src/messaging/asks.test.ts src/messaging/walk.test.ts src/messaging/watch-buttons.test.ts src/messaging/forme-button.test.ts src/messaging/watch-provider.test.ts src/messaging/requests-hand-act.test.ts src/messaging/sources/emergency-priority.test.ts src/messaging/correct.test.ts
npm run typecheck
npx eslint src/messaging/watch.ts src/messaging/listen.ts src/messaging/sources/requests.ts src/messaging/brief-source.test.support.ts src/messaging/listen.test.ts src/messaging/sources/requests.test.ts src/messaging/asks.test.ts src/messaging/walk.test.ts src/messaging/watch-buttons.test.ts src/messaging/forme-button.test.ts src/messaging/watch-provider.test.ts src/messaging/requests-hand-act.test.ts src/messaging/sources/emergency-priority.test.ts
```

Step 2 of 2: `docs/human-waits.md` marks F14 as in place. In section G2 the four rows of the request source and the listener (`requests.ts:301-334`, `requests.ts:280-288`, `core.ts:127-141`, `listen.ts:209`) name their A11-502 fallback, with the code's current lines, and gap `none`; Coverage points 1 and 2 say the label sends no request any more; and the F14 follow-up begins `**Fallback in place (A11-502).**`.

Acceptance:
```bash
set -eu
doc=docs/human-waits.md
fail() { echo "FAIL: $*"; exit 1; }
row() { grep -F "| \`$1" "$doc" | grep '^|' || { echo "FAIL: no G2 row for $1" >&2; exit 1; }; }
# F14 is marked in place, and no G2 row is left with gap F14.
grep -q '^- \*\*F14\. A request to the chairman that is never sent\.\*\* \*\*Fallback in place (A11-502)\.\*\*' "$doc" || fail "F14 bullet not marked in place"
if grep -E '^\| `src/messaging/' "$doc" | grep -q '| F14 |$'; then fail "a G2 row still has gap F14"; fi
# Each of the four rows names its fallback, the code's current lines, and gap none.
row 'src/messaging/sources/requests.ts:301-334` (now `requestEvent`, `:284-318`)' | grep -q '| removed with the request source (A11-502).*| none |$' || fail "requests.ts:301-334 row"
row 'src/messaging/sources/requests.ts:280-288` (now `refusalReason`, `:268-273`)' | grep -q '| removed with the request source: only the disabled `messaging:watch` sent requests (A11-502).*| none |$' || fail "requests.ts:280-288 row"
row 'src/messaging/core.ts:127-141` (now `planReminder`, `:120-126`)' | grep -q '| no request reaches it since the request source was removed (A11-502).*| none |$' || fail "core.ts:127-141 row"
row 'src/messaging/listen.ts:209` (now `:199-206`' | grep -q '| the notice is sent again every minute, up to three times (A11-502).*| none |$' || fail "listen.ts:209 row"
grep -q 'No `request` is sent any more' "$doc" || fail "Coverage point 2"
grep -q 'Since A11-502 the label sends no request' "$doc" || fail "Coverage point 1"
# What the doc says about the code is true at this head.
if grep -rnE '\b(readRequests|observeRequests)\b' src plugins scripts --include='*.ts' | grep -v '^[^:]*:[0-9]*: *//' | grep -v '^[^:]*:[0-9]*: *\*' | grep -q .; then fail "the request source is still referenced in code"; fi
[ "$(grep -rlE 'kind: "request"' src plugins --include='*.ts' | grep -v '\.test\.')" = "src/messaging/sources/requests.ts" ] || fail "something besides requestEvent builds a request"
[ "$(grep -rlE '\brequestEvent\(' src plugins --include='*.ts' | grep -v '\.test\.' | sort | tr '\n' ' ')" = "src/messaging/correct.ts src/messaging/sources/requests.ts src/work-gate/chairman-ask-orders.ts " ] || fail "requestEvent has a caller besides the two validators"
grep -q 'export const NOTICE_RETRY_EVERY_MS = 60_000;' src/messaging/listen.ts || fail "retry is not every 60 s"
grep -q 'export const NOTICE_MAX_TRIES = 3;' src/messaging/listen.ts || fail "retry is not three tries"
grep -q 'export const NOTICE_MAX_AGE_MS = 24 \* 60 \* 60_000;' src/messaging/listen.ts || fail "max age is not a day"
grep -q 'stopRetries = startNoticeRetries(' src/messaging/listen.ts || fail "the listener does not start the retries"
sed -n 270p src/messaging/listen.ts | grep -q 'export async function retryUndeliveredNotices' || fail "listen.ts:270"
sed -n 199p src/messaging/listen.ts | grep -q 'async function refuse(' || fail "listen.ts:199"
sed -n 205p src/messaging/listen.ts | grep -q 'the chairman could not be told' || fail "listen.ts:205"
sed -n 268p src/messaging/sources/requests.ts | grep -q '^function refusalReason' || fail "requests.ts:268"
sed -n 284p src/messaging/sources/requests.ts | grep -q '^export function requestEvent' || fail "requests.ts:284"
sed -n 120p src/messaging/core.ts | grep -q '^function planReminder' || fail "core.ts:120"
sed -n 230p src/messaging/core.ts | grep -q 'announcement not sent: .* Put the ask on a row with needs:chairman' || fail "core.ts:230"
sed -n 19p src/messaging/sources/requests.ts | grep -q 'NEEDS_CHAIRMAN = "needs:chairman"' || fail "requests.ts:19"
sed -n 19p src/messaging/sources/summary.ts | grep -q 'NEEDS_CHAIRMAN_LABEL = "needs:chairman"' || fail "summary.ts:19"
sed -n 216p src/messaging/sources/requests.ts | grep -q 'export function latestBrief' || fail "requests.ts:216"
sed -n 72p src/messaging/correct.ts | grep -q 'requestEvent(' || fail "correct.ts:72"
sed -n 85p src/work-gate/chairman-ask-orders.ts | grep -q 'requestEvent(' || fail "chairman-ask-orders.ts:85"
[ "$(grep -rl 'sources/summary' src plugins scripts --include='*.ts' | grep -v '\.test\.')" = "src/messaging/watch.ts" ] || fail "the summary source runs outside the watch"
echo "step 2 acceptance passed"
```
