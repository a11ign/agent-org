`agent-org mcp`'s `detail: true` answers are always valid JSON of at most 200 KB (A11-474). `detailText` in `src/mcp/cap.ts` no longer cuts serialised JSON: it drops whole items from the lists each tool names, as few as fit (found by a binary search), and adds a top-level `omitted` note per list with `dropped`, `get` and, where items have ticket keys, `keys`. A list-rooted record (`search_tickets`, `run_log`) that is trimmed becomes `{ items, omitted }`; a record still over the cap with every list empty becomes `{ omitted: { record: { bytes, limit, get } } }`. `board_status`'s detail leaves finished runs out (counted under `finishedRuns`); `finished: true` with `page` lists them 50 a page, newest finished first. `run_log` takes `until`, which the trimmed log's note points at.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/mcp/cap.test.ts src/mcp/read-tools.test.ts
```

Mutation: put back `detailText = (record) => capText(JSON.stringify(record, null, 2), DETAIL_BYTES)` and the over-the-cap tests in both files fail at `JSON.parse`; make `dropRank` rank every unfinished run alike and "drops queued runs before a running run" fails.

Consumer-declaration: none -- no host file key or route changes. The MCP tools gain the optional arguments `finished` and `page` (`board_status`) and `until` (`run_log`).
