A wait cycle made only of tracker blocker relations between queued runs used to post "a person must remove one blocker relation in the tracker" and leave every run of it queued: nothing in it was live, so the board had nothing to release (F9 of A11-462, step 2 of 3 of A11-497). A wait cycle is not on the escalation list, so it now goes to the planner:

- the board replaces the queued run of the cycle's smallest key with a planner round (`cycleRound`, which remembers the run it replaced), whose brief lists the cycle's tickets, their Decisions and its blocker relations;
- the round writes `cycle-decision.json` (`{ "from", "blocker", "reason" }`) and ends `planned`; the Stop hook refuses it until the decision names one of the cycle's relations, and a `needs-human` naming an item of the escalation list needs none;
- the board puts the seat back on the queue as it was, records the break on the run that waited (`brokenBlockers`), which `waitsOn` then ignores, so the cycle is gone and the freed run starts; the card says "Not waiting on <key>: the planner broke a wait cycle here (<reason>)", and a second tracker comment says which relation and why;
- a machine with no planner keeps the old notice (F7, A11-495); a cycle that still has `files` or `waits-on` edges is unchanged.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool-wait-cycles.test.ts src/ticket-mode/cycle-decision.test.ts src/ticket-mode/cycle-stop.test.ts src/ticket-mode/queue/queue-cycle.test.ts src/ticket-mode/board-view/wait-cycles.test.ts src/ticket-mode/cap-stop.test.ts src/ticket-mode/pool-cap.test.ts src/ticket-mode/board-view.test.ts
```

Consumer-declaration: none -- ticket mode's own queue, hook, briefs and pool; `ticket:serve` and the workers it starts are the only consumers, and all change in this pull request.
