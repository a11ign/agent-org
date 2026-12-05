Ticket mode makes sure Claude Code trusts a run's folders before it starts (A11-511). It trusts the board's two roots, `join(stateDir, "tickets")` and `worktreeRoot`, from settings (`trustRoots` in `src/ticket-mode/claude-trust.ts`). Before every start it writes them, reads the config back, and checks each run folder is trusted by its own record or a parent's (`ensureTrusted`, `isTrusted`). A read-back that finds a record lost to another writer's older copy writes once more. When the folders are still not trusted, or the config cannot be written, the start throws before any workspace is opened, and the log says `Claude was not started: ... (A11-511)` (`pretrust` in `pool-start.ts`). A trust dialog for a folder the board made is named a pretrust defect on the card, logged once per run, and listed by `needs_attention` as `trust-defect` (`trust-defect.ts`, `pool-watch.ts`, `src/mcp/needs-attention.ts`). The board still sends it no key. A run whose environment is restored checks trust before its workspace is closed, and is kept where it is when the check fails (`pool-reseat.ts`).

Acceptance:
```bash
AGENT_ORG_HOST="${AGENT_ORG_HOST:?set to a host declaration, as scripts/test-entry.ts says}" npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/claude-trust.test.ts src/mcp/needs-attention.test.ts src/ticket-mode/pool.test.ts src/ticket-mode/pool-resume.test.ts
```

Consumer-declaration: none -- ticket mode's own start path and the board's `needs_attention` tool. The `PoolDeps.trustDirs` seam keeps its signature, and `needs_attention` gains one kind.
