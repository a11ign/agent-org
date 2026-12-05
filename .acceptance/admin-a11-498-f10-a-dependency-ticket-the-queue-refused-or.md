A dependency-update request that the board could not queue is no longer left for a person (A11-498, F10 of `docs/human-waits.md`). When the writer run made several tickets, or one and a failure other than a person's stop on the board (`recordEnd` in `src/ticket-mode/dependency-updates/settle.ts`), or the queue refused its ticket (`queueFiled`), the `filed` entry records a one-line `refusal`. `due` (`context.ts`) makes such an entry due at once, once. `requestTicket` (`request.ts`) asks the writer again, appending the refusal quoted as data (`withRefusal`, through `quotable`, kept within `WRITER_REQUEST_CHARS`), and marks the request `reasked`. A refusal of the re-ask is said once and asked no third time. A state file written before this change reads as before.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/dependency-updates/sweep.test.ts src/ticket-mode/dependency-updates/ticket-request.test.ts src/ticket-mode/unrouted-waits/sweep.test.ts src/ticket-mode/main-red/*.test.ts
npm run typecheck
npx eslint src/ticket-mode/dependency-updates/
grep -F "the rest are asked of the writer again once with the refusal's words (A11-498) | none |" docs/human-waits.md
grep -F '**Fallback in place: A11-498.**' docs/human-waits.md
```
