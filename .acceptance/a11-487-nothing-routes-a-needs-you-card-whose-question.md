A Needs-you card parked on a plan refusal is checked again once per board release, and the unrouted-wait sweep files a kind again only for a case its closed ticket was never told of (A11-487). Each pass, the pool reads the finished single-ticket planning runs whose `needs-human` names no item of the escalation list, whose outcome file still says the planner wrote `planned`, and whose plan folder still holds files (`resettleRefusedPlans` in `pool-settle.ts`). It checks the plan again with this release's checks. A plan the board now takes is attached, and the ticket is queued to be worked (A11-473's card). A refusal the planner can fix, with send-backs left, queues one fresh planning run whose brief quotes the refusal and copies the refused plan. Anything else stays as it is, and is not checked again on that release. Cards that ended because the tracker would not attach a plan, talk sessions, and cards that still hold their pane on the current release are left alone. When a kind's ticket is closed, the sweep asks for the next generation naming only the cases that ticket was never told of. A case it already named stays on the signal's reading and is logged once.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool-plan-send-back.test.ts src/ticket-mode/unrouted-waits/sweep.test.ts src/ticket-mode/pool-attach-retry.test.ts -t "A11-487|A11-484|A11-461|attach"
npx tsc --noEmit
```

Mutation: make `resettleRefusedPlans` return null, and the four A11-487 pool cases that move or record a card fail. Drop `recurAfter`'s `fresh.length === 0` branch, and both A11-487 sweep cases fail. Drop the `NOT_A_REFUSAL` check, and the A11-487 case "ended because the tracker would not attach its plan" fails.

Consumer-declaration: none. No host file key changes. Queue entries gain two optional fields, `planRefused` and `resettledOn`; an older board ignores both.
