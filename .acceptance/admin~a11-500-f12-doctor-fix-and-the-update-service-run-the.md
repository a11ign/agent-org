The host-drift findings carry their fix, and `host:check --fix` runs it (A11-500, step 5 of 6). A finding may carry a `repair` (`Repair` in `src/plugins/manifest.ts`); `host:check --fix` runs them through the doctor's runner (`repairAll`, via `src/host-units/host-finding-repairs.ts`), and `--fix --dry-run` runs nothing. A stopped Codex daemon is started with `codex app-server daemon start` (`src/codex-drift.ts`); Codex missing is `frozen`; the root hang, kdump and crash-record commands (`src/hang-settings.ts`, `src/host-kernel.ts`), the github.com credential helper and a person's `gh` login (`src/host-units/host-drift-findings-and-notes.ts`) are `access`, and are never run. `host:check --json` prints the findings without their repair, and `--fix`/`--dry-run` are refused together with `--install`, `--unattended` or `--json`, so the install given `--dry-run` still installs nothing.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/host-units/host-drift-findings-and-notes-repair.test.ts src/packaging/host-check-fix-entry.test.ts src/codex-drift.test.ts src/host-kernel.test.ts src/work-gate-host-drift-manual-fix.test.ts
```
