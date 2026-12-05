A reviewer that ended with no verdict on its pull request is moved on by the pool, never parked for a person (A11-485). When the pool gives up on a head's verdict (its reposts are spent or refused for good, or its prompt and its one fresh reviewer brought no verdict file), it schedules a retry fifteen minutes on (`VERDICT_RETRY_MS`), kept per head in the reviewer memory file (`Repost.retryAt`) so a board restart keeps it. At that time, while the pull request is open, it starts a fresh reviewer for the head with its attempts counted from none. The run records the retry (`verdictRetryAt`) and its line says when it is, and the `unrouted-human-wait` signal counts the case from the retry time, so it fires only for a retry overdue by thirty minutes. The verdict door is run for a repost with `GH_REPO` taken from the pull request URL, so a seat that is not cloned-only no longer refuses for an unknown repository.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pool.test.ts src/ticket-mode/unrouted-waits/detect.test.ts plugins/atomic-reviewer/port.test.ts -t "A11-485|verdict|repost"
npx tsc --noEmit
```

Mutation: delete the `retryAt` branch in `unpostedVerdict` and the four `A11-485` cases in `pool.test.ts` fail; drop `since: entry.verdictRetryAt` in `detect.ts` and the `A11-485` case in `detect.test.ts` fails; run the door with `reviewerEnvOf` again in `repostReviewerVerdict` and the `A11-485` repost case in `port.test.ts` fails.

Consumer-declaration: none -- no host file key changes; the reviewer memory file gains an optional `retryAt` per repost; an older board ignores it and reads the head as given up, as it did before.
