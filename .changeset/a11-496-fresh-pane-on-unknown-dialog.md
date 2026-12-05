---
"agent-org": patch
---

A dialog the board cannot classify no longer waits for you at once (A11-496, F8 of `docs/human-waits.md`). A worker's pane stopped on a dialog that is not a start dialog, a safety prompt or a trust prompt (a question menu its agent raised, a dialog a new Claude Code shows, or a start dialog still there after the board's four answers) gets the run one fresh agent in a fresh pane once the board has seen the same dialog on two passes in a row, once per ticket. A reviewer stopped on a dialog its port cannot answer gets one fresh reviewer for the same head. The dialog's text is logged every time a pane shows it, and nothing is pressed in it: trust prompts and safety prompts past their declines are never answered and never restarted. The reviewer contract is 2.1: `{ stuck }` may carry the dialog's `text`.
