---
"agent-org": patch
---

`agent-org mcp`'s `detail: true` answers are always valid JSON (A11-474). A record over the 200 KB cap used to come back cut in the middle of its JSON text, which no parser could read; it now drops whole items of its lists (finished runs, then the oldest queued, for `board_status`; the oldest events for `ticket` and `run_log`; the least urgent or least relevant for `needs_attention` and `search_tickets`) and says under a top-level `omitted` how many it dropped and how to read them. A list-rooted answer that is trimmed becomes `{ items, omitted }`. `board_status`'s detail leaves finished runs out and counts them under `finishedRuns`; `finished: true` lists them 50 a page, newest first, with `page`. `run_log` takes `until`, so the oldest events a trimmed answer dropped can be read back.
