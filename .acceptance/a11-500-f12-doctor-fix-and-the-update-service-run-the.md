`agent-org doctor --fix` runs the repair each failing doctor row carries (A11-500, step 1 of 6). `Repair` (`src/plugins/manifest.ts`) is the fix a row prints, as something to run, or the escalation item (`access`, `frozen`) that leaves it for a person. `repairAll` (`src/install/doctor-repair.ts`) runs the repairs of the rows that fail or warn, one at a time, never throws, runs a shared repair once, says `left for a person (<item>)` for an item, holds the `agent-org update` repair back inside the update, and holds back, while a run is live, a repair that restarts what runs use (the herdr `--move`, the start of a running instance). The terminal and connector repairs refuse a host file with no provider block that names its provider, rather than write one the settings reader refuses. `--dry-run` runs nothing. Every program a repair runs goes through `RepairSeams`, and the real seams refuse every program under the test runner. The board's plugin rows drop the repair (`plugins-api.ts`).

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/install/doctor-repair.test.ts src/install/doctor.test.ts src/install/migrate-host.test.ts src/install/onboard.test.ts src/install/herdr-install.test.ts src/ticket-mode/plugins-api.test.ts src/install/ui-build-fallback.test.ts
```

Before running it, put a stand-in `tailscale` first on `PATH` (the house rule for `doctor` and `onboard` tests).
