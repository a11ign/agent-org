A plan the board refuses for a reason its planner can fix (a move to After merge it cannot write, a missing findings, closed-work, behaviour or `## Ticket decisions` section, a folder claim) goes back to the planner's live pane with the board's words, as the After-merge checks refusal already did (A11-288), up to `MAX_SEND_BACKS` (2), and the run stays running with no Needs-you card. Past the cap such a refusal ends the run as before, "Off the escalation list:", saying it was sent back 2 times. A plan folder the board cannot read, an unreadable claims file and a plan that states a conflict with a person's decision still end the run at once. A `## Done-when` with neither a `### Before merge` nor an `### After merge` part is read as all Before merge, so A11-473's one plain line can be moved, and the board writes the section in parts.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool-plan-send-back.test.ts src/ticket-mode/after-merge-move.test.ts src/ticket-mode/plan-ticket-decisions.test.ts
```

Mutation: in `pool-settle.ts`, make `fixableByPlanner` return `{ refusal }` with no `planner`, and the A11-484 send-back tests fail (the run ends Needs you, with no prompt). In `after-merge-move.ts`, make `beforeMergeOf` return `partOf(lines, BEFORE_MERGE)` alone, and the A11-473 tests fail with "holds no such line".

Consumer-declaration: none -- no host file key or contract changes. The refusal file in a run's folder is renamed from `after-merge-refused-<n>.md` to `plan-refused-<n>.md`; nothing outside `pool-plan-send-back.ts` reads it.
