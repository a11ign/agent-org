---
"agent-org": minor
---

The person's own Claude session can open a pull request. `agent-org session:claim`, run in a checkout of a declared repository, stamps the tree through the same writer `row-claim` uses, and `pr:open` then opens the pull request, draft when asked and with no `Draft-because:` line, labelled `session:interactive` and never armed, with the same Acceptance and `Closes` checks. A ticket run cannot claim, a tree another session stamped cannot be claimed, and a session that is neither stays refused (A11-464).
