---
"agent-org": patch
---

The trace ingest that `a11ign-trace-ingest.timer` runs reads the store lighter between its hourly re-keying runs (A11-514). It reads the `gh_call` lines, 88% of the store, for their ids only and parses the rest, because a run that does not re-key needs to know only that those ids are held. Wake outcomes, which are read from `gh` calls, are settled on the hourly full run. They were already written in 3-hour batches. Every other command that reads the store still reads all of it. The trace pages publisher (`a11ign-trace-publish.timer`) regenerates at most once an hour (`MIN_GAP_MS`). Before, it regenerated whenever `main` moved in any of nine repositories, which was 470 times on 2026-12-04, and each time it re-read the whole 1.6 GB store.
