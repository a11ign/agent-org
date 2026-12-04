Every run the board starts pre-trusts its start folder and its `--add-dir` directory in Claude Code's own config (`projects[<dir>].hasTrustDialogAccepted`, in `$CLAUDE_CONFIG_DIR/.claude.json` or `~/.claude.json`) before herdr starts Claude, so Claude Code 2.1.326 and later raise no "Adding a new directory" trust dialog that nobody answers (`src/ticket-mode/claude-trust.ts`, called once from `startAgent` in `src/ticket-mode/pool-start.ts`). A pre-trust that fails is logged and the run starts anyway. A worker pane that still shows a Claude Code trust dialog reads as `kind: "trust"` (`src/ticket-mode/safety-prompt.ts`), is never answered, and its card reads "Waiting on a person: Claude Code is asking to trust <dir>: answer it in the terminal".

The first block is the unit and pool tests. The second is the live check on a host with `claude` and `tmux` (agents): it makes a fresh directory under the tickets state directory, pre-trusts it with this branch's `trustDirs`, starts `claude --add-dir <it> --dangerously-skip-permissions` in a detached tmux session from this checkout, and after 20 s fails if the pane shows "Adding a new directory". It then removes the trust record and the directory. On `main` (no pre-trust) the same pane shows the dialog, which is how the check was seen to fail on the base.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/claude-trust.test.ts src/ticket-mode/safety-prompt.test.ts src/ticket-mode/pool.test.ts -t "A11-468|A11-174|A11-209"
```

```bash
set -eu
NODE=$(command -v node)
REPO=$PWD
D=$(mktemp -d ~/.local/state/agent-org/tickets/.trust-check-XXXX)
SESSION="trust-check-$$"
cleanup() {
  tmux kill-session -t "$SESSION" 2>/dev/null || true
  "$NODE" -e '
    const { readFileSync, writeFileSync, renameSync, statSync } = require("node:fs");
    import(process.argv[1]).then(({ claudeConfigPath }) => {
      const path = claudeConfigPath(process.env);
      const config = JSON.parse(readFileSync(path, "utf8"));
      delete config.projects[process.argv[2]];
      writeFileSync(`${path}.trust-check.tmp`, `${JSON.stringify(config, null, 2)}\n`, { mode: statSync(path).mode & 0o777 });
      renameSync(`${path}.trust-check.tmp`, path);
    });' "$REPO/src/ticket-mode/claude-trust.ts" "$D"
  rm -rf "${D:?}"
}
trap cleanup EXIT
"$NODE" -e 'import(process.argv[1]).then((m) => m.trustDirs([process.argv[2]], { path: m.claudeConfigPath(process.env) }))' "$REPO/src/ticket-mode/claude-trust.ts" "$D"
tmux new-session -d -s "$SESSION" -x 120 -y 40 -c "$REPO" "claude --add-dir '$D' --dangerously-skip-permissions"
sleep 20
if tmux capture-pane -p -t "$SESSION" | grep -q "Adding a new directory"; then echo "FAIL: the trust dialog showed for $D"; exit 1; fi
echo "PASS: no trust dialog for a pre-trusted --add-dir"
```
