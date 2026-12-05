---
"agent-org": patch
---

A run whose pull requests have all merged or closed no longer shows `verdict not posted`, and the `unrouted-human-wait` signal no longer lists it: only an open pull request is owed a verdict. A line a board from before A11-485 recorded stayed on such runs, since the pool stops watching a run with nothing open (A11-488).
