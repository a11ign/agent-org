`messaging:watch` sends no request any more: the request source (`readRequests`, `observeRequests`), its buttons, its open-request keys and its snooze filter are removed, so a `needs:chairman` row whose brief is refused no longer sits labelled with nobody told (A11-502, F14 of `docs/human-waits.md`). `requestEvent` stays for `chairman:correct`. `messaging:listen` sends the "not delivered" notice again when it could not send it at the time: `retryUndeliveredNotices` runs at start and every 60 s (`startNoticeRetries`), sends `notReached()` as a reply to the chairman's message, writes one `converse-notice` line per try, stops after three tries and logs the third failure once, and skips refusals more than 24 hours old.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/messaging/listen.test.ts src/messaging/sources/requests.test.ts src/messaging/asks.test.ts src/messaging/walk.test.ts src/messaging/watch-buttons.test.ts src/messaging/forme-button.test.ts src/messaging/watch-provider.test.ts src/messaging/requests-hand-act.test.ts src/messaging/sources/emergency-priority.test.ts src/messaging/correct.test.ts
npm run typecheck
npx eslint src/messaging/watch.ts src/messaging/listen.ts src/messaging/sources/requests.ts src/messaging/brief-source.test.support.ts src/messaging/listen.test.ts src/messaging/sources/requests.test.ts src/messaging/asks.test.ts src/messaging/walk.test.ts src/messaging/watch-buttons.test.ts src/messaging/forme-button.test.ts src/messaging/watch-provider.test.ts src/messaging/requests-hand-act.test.ts src/messaging/sources/emergency-priority.test.ts
```

Step 2 of 2: `docs/human-waits.md` marks F14 as in place. In section G2 the four rows of the request source and the listener (`requests.ts:301-334`, `requests.ts:280-288`, `core.ts:127-141`, `listen.ts:209`) name their A11-502 fallback and gap `none`; Coverage point 2 says no `request` is sent any more; the F14 follow-up begins `**Fallback in place (A11-502).**`; and the line references to `requests.ts` that step 1 moved point at the current lines.

Acceptance:
```bash
set -e
doc=docs/human-waits.md
# F14 is marked in place, and no G2 row is left with gap F14.
grep -q '^- \*\*F14\. A request to the chairman that is never sent\.\*\* \*\*Fallback in place (A11-502)\.\*\*' "$doc"
! grep -E '^\| `src/messaging/(sources/requests|listen)\.ts' "$doc" | grep -q '| F14 |$'
for row in 'requests.ts:301-334' 'requests.ts:280-288' 'core.ts:127-141' 'listen.ts:209'; do
  grep -F "$row" "$doc" | grep '^|' | grep -q 'A11-502.*| none |$'
done
grep -q 'No `request` is sent any more' "$doc"
# The request source the doc says is removed is gone, and the code it names is where it says.
! grep -rqE 'export (async )?function (readRequests|observeRequests)' src/messaging/sources/requests.ts
sed -n 270p src/messaging/listen.ts | grep -q 'export async function retryUndeliveredNotices'
sed -n 199,206p src/messaging/listen.ts | grep -q 'the chairman could not be told'
sed -n 19p src/messaging/sources/requests.ts | grep -q 'NEEDS_CHAIRMAN = "needs:chairman"'
sed -n 216p src/messaging/sources/requests.ts | grep -q 'export function latestBrief'
sed -n 72p src/messaging/correct.ts | grep -q 'requestEvent('
sed -n 85p src/work-gate/chairman-ask-orders.ts | grep -q 'requestEvent('
echo "step 2 acceptance passed"
```
