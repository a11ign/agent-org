`needs_attention` now lists an open pull request that no ticket holds once a review requesting changes, or a red required check, has blocked it at an unchanged head for more than 20 minutes (`STUCK_MINUTES`) (A11-542). A third source of the board's signals, `ticketless-pulls` (`src/ticket-mode/ticketless-pulls/`), runs on every tracker refresh. It reads the open pull requests of the repositories the reviewer watches and skips any that a ticket's run holds, any by an author outside the org, and drafts. It writes one `ticketless-pull` signal per blocked pull request. The signal names the pull request, who requested changes at which head and the first line of their review, or which checks are red. Its act line says that a person answers the review, closes the pull request if a scheduled workflow opens it again, or files a ticket. The board itself starts no round and closes nothing. When a read answers "could not ask", the last signal stays. A push clears the signal, because the review is no longer at the head. The signals file now tolerates a source this version does not know: it leaves that source unread instead of refusing the whole file, so a roll back stays readable. `needs_attention` now ranks a kind it does not know last, not first.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/ticketless-pulls/detect.test.ts src/ticket-mode/ticketless-pulls/sweep.test.ts src/ticket-mode/board-signals/board-signals.test.ts
grep -F '"ticketless-pull"' src/ticket-mode/board-signals/store.ts src/mcp/needs-attention.ts
grep -F 'name: "ticketless pulls", sync: syncTicketlessPulls' src/ticket-mode/board-signals/sweep.ts
npm run typecheck
```

Mutation: put back `isSignalsFile`'s refusal of an unknown source, and the board-signals test "a source this version does not know … is left unread" fails. Make `rankOf` return `indexOf` as-is, and "a kind a newer board serves … is listed last" fails. Delete the `{ name: "ticketless pulls", sync: syncTicketlessPulls }` line from `src/ticket-mode/board-signals/sweep.ts`. The sweep test "the board's signals sweep runs this source on every refresh" then fails. Change `review.commit === state.head` in `detect.ts` to `true`, and the detect test "the same pull request after a new push is not listed" fails.

Consumer-declaration: none. No host file key or contract changes. It adds one board-signal kind that `/api/board-signals` serves and `needs_attention` lists.
