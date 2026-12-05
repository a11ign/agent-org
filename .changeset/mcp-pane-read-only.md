---
"agent-org": minor
---

`agent-org mcp` reads the end of a run's terminal (A11-479). `pane` takes a ticket's `key` and `lines` (1 to 200, 40 when not given) and answers the last lines of that run's pane, newest last, with the run's status and the prompt the pane shows (a safety prompt, Claude Code's folder-trust prompt or another dialog). The board reads the pane with `herdr agent read --source recent` and replaces every match of the instance's leak patterns with `[redacted: <name>]` before it answers. It is read only: no tool types into a pane or answers a prompt. `needs_attention` names the pane of a running run that reads Needs you, and points at `pane`. New board route `GET /api/pane`, read only and refused to every run by the ticket hook.
