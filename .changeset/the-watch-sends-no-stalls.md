---
"agent-org": minor
---

`messaging:watch` no longer sends a stall to the chairman (A11-503). `stall:all-idle` (every seat idle while rows wait) and `stall:no-merge` (nothing merged on `main` for six hours) were asks that only this watch sent; its timer is disabled on the agents host, their inputs (herdr seats, work-tick orders) are row mode's, and ticket mode reports its own holds through `board_status` and `needs_attention`. `stall` is no longer an event kind, so the core refuses a stall event; `observeStalls`, `allIdleEvents`, `noMergeEvents`, `DEFAULT_STALL_CONFIG`, `takeSample`, `readTicks` and `SAMPLE_LIMIT` are removed, `createReaders` no longer takes `now` or `readSeats`, and `readFixRow` accepts only incident keys. The watch no longer writes `samples.jsonl`. A stall ask still open on an old ledger is no longer folded as an open ask, because nothing would ever clear it.
