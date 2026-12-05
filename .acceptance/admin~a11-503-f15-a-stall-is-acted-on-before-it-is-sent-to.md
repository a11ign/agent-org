`messaging:watch` sends no stall any more: the stall kinds `stall:all-idle` and `stall:no-merge` are removed (A11-503, F15 of `docs/human-waits.md`). `stall` is no longer an event kind (`EVENT_KINDS`) or a kind with an audience (`DEFAULT_CONFIG.kinds`), so a stall event is refused at the event door; the watch's `STALLS` host source, `observeStalls`, `allIdleEvents`, `noMergeEvents`, `DEFAULT_STALL_CONFIG`, the herdr seat sample (`takeSample`, `samples.jsonl`) and `readTicks` are gone, and `readFixRow` accepts only incident keys. `stall.ts` keeps the helpers the other sources import (`observe`, `instant`, `span`, `requireReader`, `withMeaning`), and `readLastMerge` stays for the `lastMerge` placeholder. One watch run with nothing failing makes two `gh api` calls instead of four. A stall ask still open on an old ledger is not folded as an open ask (`asks.ts`), since nothing would ever clear it.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/messaging/audience.test.ts src/messaging/sources/readers.test.ts src/messaging/sources/stall.test.ts src/messaging/asks.test.ts src/messaging/audit.test.ts src/messaging/measure.test.ts src/messaging/sources/incidents.test.ts src/messaging/placeholders.test.ts
npm run typecheck
npx eslint src/messaging/asks.ts src/messaging/core.ts src/messaging/event.ts src/messaging/watch.ts src/messaging/sources/readers.ts src/messaging/sources/stall.ts src/messaging/sources/summary.ts src/messaging/audience.test.ts src/messaging/sources/readers.test.ts src/messaging/sources/stall.test.ts src/messaging/asks.test.ts src/messaging/audit.test.ts src/messaging/measure.test.ts
! grep -rn '"stall"' src/messaging/event.ts src/messaging/core.ts
! grep -rn 'observeStalls\|takeSample\|readTicks' src --include='*.ts'
```
