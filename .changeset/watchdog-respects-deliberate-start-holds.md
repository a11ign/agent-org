---
"agent-org": patch
---

The watchdog no longer restarts the board for `no-start` while the board holds starts on purpose: the queue is paused, the host's load is past its cores, or the Claude allowance is spent (A11-472). Each `fill()` pass that starts nothing for one of these reasons records it in `holding`, as it already did for a draining update, a stopping instance and a failing preflight. The health figures then report nothing startable until the next pass, so a dip in the load between passes no longer reads as runs that could start. The watchdog also reads `holding` itself and logs `would restart (no-start), but the board holds starts on purpose: <reason>`. A board whose queued runs could start, with nothing to explain why, is still restarted, and `no-fill` is unchanged. `board_status` now shows the hold after its runs line.
