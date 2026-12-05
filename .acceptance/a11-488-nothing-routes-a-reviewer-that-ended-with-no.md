A "verdict not posted" line is owed only while one of the run's pull requests is open (A11-488). The pool clears the line only when it watches the run, and it watches no run whose pull requests have all merged or closed, so the line a board from before A11-485 recorded stayed on four runs whose pull requests had merged (A11-430, A11-452, A11-455, A11-463), and the `unrouted-human-wait` signal listed them for good. `verdictNote` now answers null for a run with no open pull request, and the signal's `verdictsNotPosted` reads the run through it, so the card and the signal agree. A pool test also pins the upgrade path: a give-up recorded before A11-485 (no `retryAt`, as the fresh reviewer that ended with no file left it, or with its reposts used up, as the door's GH_REPO refusal left it) gets a retry time on the first sweep of the new version, leaves the signal, and a fresh reviewer fifteen minutes later.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool.test.ts src/ticket-mode/unrouted-waits/detect.test.ts src/ticket-mode/board-view.test.ts plugins/atomic-reviewer/port.test.ts -t "A11-485|A11-488|verdict|repost"
pnpm --dir ui exec rstest run --config rstest.config.ts src/runs/runs-model.test.ts
npx tsc --noEmit
```

Mutation: drop `&& openPulls(entry).length > 0` from `verdictNote` and the `A11-488` case in `detect.test.ts` fails; make `verdictGivenUp` return null for a stored record whose attempts are used up and the "door refused for good" `A11-488` case in `pool.test.ts` fails (no A11-485 case does); skip `scheduleRetry` for a stored record with no `retryAt` and both `A11-488` cases in `pool.test.ts` fail.

Consumer-declaration: none -- no host file key or stored field changes; a run's `verdictNotPosted` is kept as recorded and only read differently.
