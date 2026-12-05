---
"agent-org": patch
---

A reviewer that ended with no verdict on its pull request is retried by the pool every fifteen minutes with a fresh reviewer, instead of being parked as `verdict not posted` for a person, and a scheduled retry survives a board restart. The run's note says when the next retry is, and the `unrouted-human-wait` signal no longer fires for a case the pool is retrying. A repost of a verdict file names the pull request's repository to the verdict door, so it is not refused for an unknown repository (A11-485).
