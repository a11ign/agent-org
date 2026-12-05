`docs/human-waits.md` marks F12 as having a fallback (A11-500, step 6 of 6). Every row of sections G and G2 that was marked F12 now names its fallback (repaired by `doctor --fix` and the update, by `host:check --fix`, or left for a person with its `access` or `frozen` item) and a Gap of `none` or "no command can know the value: <reason>". A new table under section G, "F12: each row and its answer", gives each row its repair, item or no command with the reason, and says what onboard's refusals rely on. The F12 bullet under the follow-ups starts with `**Fallback in place (A11-500).**`. Steps 1 to 5 hold the code and its tests. This step also stops the host file repair saying `repaired` when it moved nothing (a host file the reader refuses for a reason other than old keys): it now says `could not repair host file`.

Acceptance:
```bash
set -e
doc=docs/human-waits.md
# No row of the tables still has F12 as its open gap.
! grep -nE '\| F12 \|$' "$doc"
# The F12 follow-up starts with its fallback mark.
grep -q '^- \*\*Fallback in place (A11-500)\.\*\* \*\*F12\.' "$doc"
# The per-row table is there, and names the access and frozen items and the no-command rows.
grep -q '^### F12: each row and its answer (A11-500)$' "$doc"
table=$(sed -n '/^### F12: each row and its answer/,/^## G2/p' "$doc")
for answer in 'item: `frozen`' 'item: `access`' '| no command |' 'repair: `agent-org start <name>`'; do
  grep -qF "$answer" <<< "$table"
done
# The code the doc describes, and the host file repair that moved nothing is not said to be repaired.
npx rstest run --config scripts/rstest/rstest.config.ts src/install/doctor-repair.test.ts src/install/update.test.ts src/install/doctor.test.ts src/install/migrate-host.test.ts
```
