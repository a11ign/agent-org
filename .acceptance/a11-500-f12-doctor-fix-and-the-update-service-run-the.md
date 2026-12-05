`agent-org update` runs the doctor's repairs after its move and keep steps (A11-500, step 2 of 6). `runUpdate` (`src/install/update.ts`) runs the update under the update lock, then, with the lock released, reads the doctor's rows (`UpdateDeps.repair.diagnose`, production: `diagnose(defaultDoctorDeps())`) and hands them to `repairAll` with `context: "update"`, logging one line per row. `access` and `frozen` rows are left and said, the `agent-org update` repair is not run inside the update, a repair that fails is a line and the exit status is unchanged, rows that cannot be read are one error line, and the repairs run after a refused move too. They do not run when `current` moved (the code running is the old release; the next cycle runs them) nor when another update holds the lock. A new repair mark, `runs: "start"` (`src/plugins/manifest.ts`), is carried by the start of every service that is not running (`startRepair`, `src/install/doctor.ts`, which now always takes the state the row read): the update leaves it as it is, since it may be a person's choice, and `doctor --fix` still starts it.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/install/update.test.ts src/install/doctor-repair.test.ts src/install/doctor.test.ts src/install/update-drain.test.ts src/install/tool-versions.test.ts src/install/plugin-install.test.ts src/host-units/host-install-unattended.test.ts
```

Before running it, put a stand-in `tailscale` first on `PATH` (the house rule for `doctor` tests).
