The `unrouted-human-wait` sweep holds a closed kind's recurrence until the board runs the closed ticket's fix (A11-516). When a kind's ticket is closed and a case it was never told of fires, the sweep asks the tracker for the ticket's pull requests. While one that merged into the board's own repository is not in the version the board runs, nothing is filed. The case stays on the signal's reading, and the log says once `A11-700 is closed by <url>, which the version the board runs does not contain yet`. Once the board runs a version with that merge, a case that still fires is filed as the next generation, as before. A ticket with no merged pull request, or a tracker that cannot list pull requests, holds nothing. A board that cannot tell (git cannot read its version, or the tracker's read fails) files nothing and says why once. "The version the board runs" is the folder its process started from (`TOOL_ROOT`), read in the tool's mirror by the merge's subject `Merge pull request #<n> from` (`running.ts`).

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/unrouted-waits/sweep.test.ts src/ticket-mode/unrouted-waits/running.test.ts src/ticket-mode/unrouted-waits/detect.test.ts
```

Mutation: in `heldBy` (`settle.ts`), make it `return null` at its top, and the four A11-516 hold cases in `sweep.test.ts` fail. In `fixRunning` (`running.ts`), return `"running"` when `git log` prints nothing, and the v0.372.2 assertion fails.

Consumer-declaration: none -- no host file key or contract changes.
