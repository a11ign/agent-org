---
"agent-org": minor
---

`agent-org mcp`'s `needs_attention` lists what the chairman's `stuck.sh` listed (A11-481): an approved pull request with auto-merge on that GitHub has read BLOCKED for more than 20 minutes while a required check is still running or never reported, and an approved pull request auto-merge is not on for, green or not. Both are `not-merging` items, named once each, with `respond(key)` as the act. The watch stamps the two readings on the pull request's head (`PullHead.armedBlockedSince` and `unarmedSince`), kept while the head and the reading stay, never for a red pull request (which `pull-red` lists), and dropped after 15 minutes for one stacked on another's branch. The card and the Needs-you escalation do not change. Crashed runs and session asks were already listed; they now have a test for each.
