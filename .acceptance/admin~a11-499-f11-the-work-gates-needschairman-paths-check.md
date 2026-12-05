`docs/human-waits.md` marks F11 done (A11-499, step 2 of 2). Step 1 (#2140) removed the row-mode work gate's `needs:chairman` paths, because nothing in ticket mode reaches them: `a11ign-work-tick.timer` is disabled on the agents host and only the tick called each one. This step gives every row of sections F and G2 that step 1 removed the Fallback "removed: only the disabled row-mode tick reached it (A11-499)" with Gap `none`, starts both F11 bullets under "Follow-ups" with **Removed (A11-499)**, and rewrites Coverage point 1: the board no longer adds the label outside the rows contract, and `src/packaging/needs-chairman-writers.test.ts` checks it. It also drops the two references to `chairman-ask-orders.ts:85` as a caller of `requestEvent`, since step 1 deleted that module. The rows for `requests.ts:301-334` and `core.ts:127-141` stay A11-502's. On the base branch, the first check below finds 9 rows whose Gap is `F11`.

Acceptance:
```bash
test "$(grep -c '| F11 |' docs/human-waits.md)" -eq 0
test "$(grep -c '^- \*\*F11.*\*\*Removed (A11-499)' docs/human-waits.md)" -eq 2
! grep -q 'chairman-ask-orders.ts:85`)' docs/human-waits.md
grep -q 'needs-chairman-writers.test.ts' docs/human-waits.md
test ! -e src/work-gate/chairman-ask-orders.ts && test ! -e src/ticket-port/chairman-brief.ts
npx rstest run --config scripts/rstest/rstest.config.ts src/packaging/needs-chairman-writers.test.ts
```

Consumer-declaration: none -- documentation only.
