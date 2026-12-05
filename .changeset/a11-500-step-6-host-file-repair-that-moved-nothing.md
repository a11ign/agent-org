---
"agent-org": patch
---

`agent-org doctor --fix` and the update no longer say `repaired host file` when the host file is refused for a reason other than old keys and the old-keys move had nothing to move (A11-500, step 6 of 6). They now say `could not repair host file: … nothing is written`, and the row stays failed with its printed fix. `docs/human-waits.md` marks F12 as having its fallback: each doctor, plugin and host-drift row is listed with its repair, its `access` or `frozen` item, or why no command can fix it.
