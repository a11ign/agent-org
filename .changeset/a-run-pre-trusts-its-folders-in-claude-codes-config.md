---
"agent-org": patch
---

A run no longer stops at Claude Code's "Adding a new directory" trust dialog (A11-468). Since Claude Code 2.1.326, `--add-dir` asks whether a directory with no trust record is trusted, even under `--dangerously-skip-permissions`, and every ticket's state directory is new, so every new run stopped there with "Waiting on a person: Security guide". Before herdr starts Claude, the board now records the run's start folder and its `--add-dir` directory as trusted in Claude Code's config (`projects[<dir>].hasTrustDialogAccepted`, in `$CLAUDE_CONFIG_DIR/.claude.json` or `~/.claude.json`), keeping every other key, writing atomically, and never overwriting a file it cannot parse. A failed write is logged and the run starts anyway. A pane that still shows a Claude Code trust dialog is never answered by the board, and its card now reads "Waiting on a person: Claude Code is asking to trust <dir>: answer it in the terminal".
