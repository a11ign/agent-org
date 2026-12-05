---
"agent-org": patch
---

Ticket mode trusts its two root folders (the state directory's `tickets` and the worktree root) in Claude Code's config, not each run's folders, and reads the config back before every start: a run whose folders are still not trusted after a second write is not started, and the board says why, so Claude is never launched into a folder-trust dialog nobody answers (A11-511). A trust dialog that shows anyway for a folder the board made is named on the card as a defect of the board's pre-trust, logged once per run as `pretrust defect (A11-511)`, and listed by `needs_attention` as the new kind `trust-defect`. It is still a person's answer.
