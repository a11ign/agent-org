`agent-org mcp`'s `detail: true` answers are always valid JSON of at most 200 KB (A11-474). `detailText` in `src/mcp/cap.ts` no longer cuts serialised JSON: it drops whole items from the lists each tool names, as few as fit (found by a binary search), and adds a top-level `omitted` note per list with `dropped`, `get` and, where items have ticket keys, `keys`. A list-rooted record (`search_tickets`, `run_log`) that is trimmed becomes `{ items, omitted }`; a record still over the cap with every list empty becomes `{ omitted: { record: { bytes, limit, get } } }`. `board_status`'s detail leaves finished runs out (counted under `finishedRuns`); `finished: true` with `page` lists them 50 a page, newest finished first. `run_log` takes `until`, which the trimmed log's note points at.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/mcp/cap.test.ts src/mcp/read-tools.test.ts
```

Mutation: put back `detailText = (record) => capText(JSON.stringify(record, null, 2), DETAIL_BYTES)` and the over-the-cap tests in both files fail at `JSON.parse`; make `dropRank` rank every unfinished run alike and "drops queued runs before a running run" fails.

Consumer-declaration: none -- no host file key or route changes. The MCP tools gain the optional arguments `finished` and `page` (`board_status`) and `until` (`run_log`).

Live check (the Done-when, "on the host `board_status {detail:true}` parses with `JSON.parse`"): run on the agents host, from the checkout or installed tool folder under test (`TOOL`). It feeds the host's own queue file, shaped by the board's list view (`listEntry`), through that code's `board_status` with `detail: true`, and parses the answer. It reads no board key and starts no `agent-org mcp`, so a ticket run or verifier run may run it. Pass: it prints `PARSES` and exits 0. On base `92b621d29` it prints `DOES NOT PARSE` and exits 1.
```bash
TOOL="${TOOL:-$PWD}" QUEUE="${QUEUE:-$HOME/.local/state/agent-org/tickets/queue.json}" node --input-type=module -e '
import { readFileSync } from "node:fs";
const { readTools } = await import(`${process.env.TOOL}/src/mcp/read-tools.ts`);
const { listEntry } = await import(`${process.env.TOOL}/src/ticket-mode/queue-view.ts`);
const { runLog, ciSpend, interventions, ...queue } = JSON.parse(readFileSync(process.env.QUEUE, "utf8"));
const view = { ...queue, entries: queue.entries.map((entry) => listEntry(entry)) };
const board = { read: async (path) => { if (path === "/api/queue") return view; throw new Error(`not read here: ${path}`); }, send: async () => ({}) };
const tool = readTools({ board, now: () => Date.now() }).find(({ name }) => name === "board_status");
const { text } = await tool.call({ detail: true });
try { const parsed = JSON.parse(text); console.log(`PARSES: ${Buffer.byteLength(text)} bytes, ${parsed.queue.entries.length} runs listed, finishedRuns.total ${parsed.finishedRuns.total}`); }
catch (error) { console.log(`DOES NOT PARSE: ${error.message}`); process.exit(1); }'
```
