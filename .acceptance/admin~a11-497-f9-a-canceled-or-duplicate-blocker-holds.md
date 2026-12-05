`docs/human-waits.md` marks F9 as having a fallback (A11-497, step 3 of 3). Steps 1 and 2 (#2142, #2157) built it: a canceled or duplicate blocker holds nothing and the card says so, and a wait cycle of blocker relations alone is broken at the blocker the planner names. This step changes only the doc: section C's two F9 rows get their fallback; the canceled-blocker row's Gap is `none`, and the wait-cycle row's Gap is `F7 (no planner configured)`, as the cap rows', and the F9 follow-up bullet reads **Fallback in place (A11-497).**

Acceptance:
```bash
grep -F '| a canceled or duplicate blocker holds nothing, and the card says so (A11-497) | none |' docs/human-waits.md
grep -F 'a cycle of blockers alone goes to the planner, which names the blocker to break (A11-497, `pool-cycle.ts`) | F7 (no planner configured) |' docs/human-waits.md
grep -F -- '- **F9. A canceled or duplicate blocker, and a wait cycle.** **Fallback in place (A11-497).**' docs/human-waits.md
! grep -E '\| F9 \|$' docs/human-waits.md
grep -n 'export const neverFinishes' src/ticket-mode/board-view/waits-on.ts
grep -n 'export function releasedNote' src/ticket-mode/board-view/pull-status-and-notes.ts
grep -n 'export function askPlanner' src/ticket-mode/pool-cycle.ts
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/queue.test.ts src/ticket-mode/pool-wait-cycles.test.ts src/ticket-mode/board-view.test.ts src/ticket-mode/board-view/waits-on.test.ts src/ticket-mode/board-view/wait-cycles.test.ts src/ticket-mode/cycle-decision.test.ts src/ticket-mode/cycle-stop.test.ts src/ticket-mode/queue/queue-cycle.test.ts
```

The two rstest files hold the Done-when tests "A11-497: a run whose only blocker is canceled starts…" (`queue.test.ts`) and "A11-497: a named cycle is broken…" (`pool-wait-cycles.test.ts`), merged in steps 1 and 2.

Consumer-declaration: none -- documentation only.
