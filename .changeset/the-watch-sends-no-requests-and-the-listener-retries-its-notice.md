---
"agent-org": minor
---

`messaging:watch` no longer turns a `needs:chairman` row into a request for the chairman (A11-502). It was the only sender of requests, its timer is disabled on the agents host, and ticket mode labels no row `needs:chairman`; a brief it refused ("alert not sent") left the row labelled and told nobody. `readRequests` and `observeRequests` are removed, and so are the watch's request buttons, its open-request keys and its snooze filter. `requestEvent` stays, so `chairman:correct` still validates a brief. A project that still labels rows `needs:chairman` and runs the watch gets no request from it, and a request already open in its ledger is not told as cleared.

`messaging:listen` now sends again the "not delivered" notice it could not send when the chairman's message reached no queue: every minute, as a reply to his message, up to three times, for refusals from the last day. Each try is one `converse-notice` ledger line, and the third failure is said once on the journal. Only the notice `tellingWhenUndelivered` owed is retried, never `converse.ts`'s own, and the listener waits for a retry under way before it releases its lock.
