---
"agent-org": patch
---

A pull request that was approved and then pushed to no longer waits for ever for a review of its new head. A head whose only red is `deliberateRefusals` refusing with "APPROVAL DOES NOT COVER THE HEAD" (and the `gate` that needs it) now gets its reviewer: the board reads the refusal's reason from the job's log, and any other reason, a hold or a real failing test, still keeps the reviewer from starting. The reviewer contract is 2.2: `ReviewBrief.approvalOnlyRed` lets the atomic reviewer start for such a head. Once the reviewer approves the head, the board reruns the refusal's job once, so `gate` turns green with no person acting. `needs_attention` lists a pull request approved at an older commit whose head no reviewer has started on for more than 20 minutes (`approval-not-covering-head`).
