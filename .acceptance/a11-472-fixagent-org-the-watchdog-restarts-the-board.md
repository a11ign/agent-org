The watchdog does not restart for `no-start` while the board holds starts on purpose (a paused queue, the host's load past its cores, a spent Claude allowance), and it still restarts when queued runs could start with no explanation (A11-472). `deliberateHold` (`src/ticket-mode/pool-start.ts`) names the three holds. `fill()` records the hold in `FillState.holding`, so the figures report `startable: 0` from that pass. `judgeFigures` (`src/ticket-mode/watchdog.ts`) leaves a board alone, with a note naming the hold, when `runs.holding` is set. `src/ticket-mode/pool-figures.test.ts` covers each hold from a real `fill()` pass, a load dip between passes, the hold clearing on the next pass that starts runs, and the pure `deliberateHold`. `src/ticket-mode/watchdog.test.ts` covers each hold, the unexplained case, and `no-fill` while holding.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/watchdog.test.ts src/ticket-mode/pool-figures.test.ts src/ticket-mode/pool-bounded-reads.test.ts src/ticket-mode/allowance-reset.test.ts
```

Consumer-declaration: none -- the change is inside the board and its watchdog command; no public interface changes.
