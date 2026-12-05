---
"agent-org": patch
---

The retired row-mode work gate no longer adds `needs:chairman`, or tells a seat to add it, anywhere outside the rows contract (A11-499). Removed: the chairman's brief on a pull request whose check says `Cleared-by: human` (`fileReviewGatedHuman`), the `Then-ask-chairman:` ask raised when every `Waiting-for:` is true (`chairman-ask-orders.ts`, with its filing refusal), the refused `priority:chairman` row order to `ceo` and its ledger, the `parked-on-the-chairman` board-truth question, and the `needs:chairman` wording in the `chairman-answered` (its re-apply option), `blocked-unexaminable`, `unclaimed-blocker-cleared`, `disk-headroom-low`, `parked-without-condition` and unsplit Done-when texts. Only the disabled `a11ign-work-tick` reached any of them. A new test, `src/packaging/needs-chairman-writers.test.ts`, fails if such a writer comes back.
