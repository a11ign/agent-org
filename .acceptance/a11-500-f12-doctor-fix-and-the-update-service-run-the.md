A herdr plugin whose build is gone is repaired by `doctor --fix` and the update (A11-500, step 4 of 6; A11-469). `doctor` fails a `herdr plugin <repo>` row when the plugin's root has no `node_modules` or no `dist` (a new `DoctorDeps.exists` seam), and its repair (`RepairSeams.reinstallHerdrPlugin`) installs bun when there is none, then reinstalls the plugin at its release through the update's own `movePlugin` (`reinstallPlugin` in `src/install/herdr-upkeep.ts`) and restarts the terminal. Herdr upkeep reinstalls a plugin with no build even when its tag is current, retries a recorded failed step (install, stale uninstall, terminal restart) once per update cycle instead of holding it until a newer tag (a repeat failure is quiet and keeps its first record), and records a refused terminal restart so the next cycle starts it again. A recorded-failure doctor row is repaired by `agent-org update`.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/install/herdr-upkeep.test.ts src/install/doctor.test.ts src/install/doctor-repair.test.ts src/install/update.test.ts src/install/onboard.test.ts src/install/bun.test.ts
```

Before running it, put a stand-in `tailscale` first on `PATH` (the house rule for `doctor` and `onboard` tests).
