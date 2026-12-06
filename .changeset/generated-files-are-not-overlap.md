---
"agent-org": minor
---

A repository declares its generated files in `.agent-org/generated.json` (each a `path` and the `regenerate` command that rebuilds it from the tree), and the board's overlap hold leaves them out of every claim: two tickets whose only shared file is `eslint-suppressions.json` or a lockfile run side by side, two that share a source file still wait, and an undeclared file counts as before. The board reads the declaration from each clone's default branch and keeps it ten minutes; a declaration it cannot read or refuses counts as none, so it only ever makes the hold stricter. A round for a conflict in a generated file (a stacked merge the board made, or a merge-queue removal) is told to regenerate the file with its command instead of editing it. agent-org declares `eslint-suppressions.json`, `pnpm-lock.yaml` and `ui/pnpm-lock.yaml`.
