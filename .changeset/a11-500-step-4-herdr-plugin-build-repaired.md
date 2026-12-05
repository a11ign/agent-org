---
"agent-org": minor
---

A herdr plugin whose build is gone is repaired (A11-500, step 4 of 6; A11-469). `agent-org doctor` has a failing `herdr plugin <repo>` row when the plugin's folder has no `node_modules` or no `dist`: herdr lists it, and it cannot run. `doctor --fix` reinstalls it at the release it is on, installing bun first when the machine has none, and restarts the terminal service onto it. The update reinstalls such a plugin too, even when its release is the newest. A plugin step the update recorded as failing (an install, the uninstall of a stale copy, a terminal that did not restart) is now tried again on the next update run instead of being held until a newer release: a repeat that fails the same way adds no log line and keeps the first record. A terminal service that did not restart onto a moved web UI is recorded and restarted again by the next run, stopped or running. The `doctor` row for a recorded failure is repaired by `agent-org update`.
