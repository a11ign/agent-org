---
"agent-org": patch
---

The trace ingest (`trace -- --ingest`, which `a11ign-trace-ingest.timer` runs) re-keys stored `gh` calls, and checks the store for duplicate ids, once an hour instead of on every run (A11-514). Re-keying a stored call supersedes it, and a supersede rewrites the whole store, which was 1.6 GB on 2026-12-05. A profile of one run showed 40 s of its 157 s in that rewrite and 14 s in the duplicate scan. `countedHours` also formats each hour once instead of twice for every one of four million calls, which saves 22 s. A call a turn now follows is keyed on the next hourly run, never lost, and the store still holds one line per id. A run that skipped the check prints "duplicate ids: not checked".
