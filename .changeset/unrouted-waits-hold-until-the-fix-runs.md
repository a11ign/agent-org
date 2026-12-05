---
"agent-org": patch
---

The `unrouted-human-wait` sweep no longer files a new ticket for a kind of wait whose closed ticket's fix has merged but is not yet in the version the board runs (A11-516). A ticket closes when its pull request merges, before the board updates. So a case that crossed thirty minutes in that gap was filed again against a cause already fixed, as A11-516 itself was. The case stays on the signal's reading and is logged once. It is filed as the next generation if it still fires once the board runs the fix. A ticket closed with no merged pull request is filed again as before.
