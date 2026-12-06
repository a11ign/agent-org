The board tells the chairman a project's weekly readings and reports a target missed two readings running (A11-548, step 1 of 2). A reading is a JSON document a project produces each period (`src/ticket-mode/readings/reading.ts`). Every hour, at a tracker refresh, the board's new `readings` source reads each served repository's `board-reading` workflow artifact (code host contract 4.8, the optional `readArtifactFile`, answered by `plugins/github/artifacts.ts`) and every file `agent-org reading:put --file=<path>` queued, sends each valid reading once to the announcements channel as a silent `summary` announcement (the ledger dedupes `summary:reading:<name>:<period>`), and writes one `target-missed` board signal for each target missed in two periods one cadence apart, which `needs_attention` lists with no board action. A met target the next period clears it; a gap breaks the run; messaging that is off sends nothing and still writes the signal. Step 2 (a11ign) makes its CI-health table and its calls-and-dollars figures readings and stops posting to #928.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/readings plugins/github/artifacts.test.ts src/mcp/needs-attention.test.ts src/ticket-mode/board-signals src/plugins/built-in.test.ts plugins/github/index.test.ts
grep -F 'export const CODE_HOST_CONTRACT_VERSION = "4.8";' src/plugins/contracts/code-host.ts
grep -F '"contract": "4.8"' plugins/github/package.json
grep -F '"reading:put"' src/commands.ts
grep -F '"target-missed"' src/ticket-mode/board-signals/store.ts src/mcp/needs-attention.ts
grep -F 'syncReadings' src/ticket-mode/board-signals/sweep.ts
npm run typecheck
npm run lint
```

The tests that prove each line of the ticket's acceptance, "the table goes to the configured channel, and a target missed in two consecutive weekly readings produces one needs-attention item":
- `src/ticket-mode/readings/announce.test.ts`, "a reading goes once to the announcement destination, silent, and a second read of the same period sends nothing" (and its control, which turns the kind into an ask and sees the destination change).
- `src/ticket-mode/readings/sweep.test.ts`, "a week's reading is told to the announcement channel once, and the same miss the next week is one target-missed item in needs_attention".
- `src/ticket-mode/readings/state.test.ts`, the cases of one period, a gap and a met target.
- `src/ticket-mode/readings/put-command.test.ts`, which runs `agent-org reading:put` for a good file and a bad one.

The Done-when line, "the weekly table reaches the announcements channel, a repeated miss reaches needs-attention, and nothing posts to #928", is an After-merge check the planner moved there (it needs a Monday reading on the host through a published release); step 2 (a11ign) is the half that stops #928.

Mutation: in `state.ts`, compare `daysBetween(...)` with `>=` instead of `===` in `areConsecutive`, and `state.test.ts`'s gap case fails. Drop the `ledger` dedupe by making `readingKey` include `Date.now()`, and `announce.test.ts`'s once-only case fails. Remove the `setSignals(stateDir, "readings", ...)` call in `sweep.ts`, and `sweep.test.ts`'s first test fails.

Consumer-declaration: code host contract 4.8 adds one OPTIONAL read, `readArtifactFile`; a 4.7 plugin is read as one that cannot be asked, and the board then reads no artifact (readings queued on the host are still read). `board-signals.json` gains entries under a new source `readings`, of a new kind `target-missed`, listed by `needs_attention` after `queue-stalled`; the board writes two new state files, `readings-state.json` and the directory `readings/`, which only this source and `reading:put` touch; no host-file key changes. The new command `agent-org reading:put --file=<path>` is what a project's host-built reading calls.
