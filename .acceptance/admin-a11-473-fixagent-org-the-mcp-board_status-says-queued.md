`agent-org mcp`'s `board_status` and `needs_attention` say a board-wide hold, once, and for how long (A11-473). The board records when its hold of every queued run began (`FillState.holdingSince`, kept while one reason follows another, cleared when the hold ends) and `/api/health` serves it as `runs.holdingForMs`. `fill()` settles `holding` once a pass: a pass that would start runs ends any other hold before it asks the preflight, and a failing preflight's hold stands across passes. `board_status` prints `Holding: <reason> (for <N> min)` on its own line after `Runs:` (the `; holding:` suffix is gone); a queued line under a hold says `held by the board (see Holding)` unless the run has its own wait note; "waits for a free slot" appears only when no slot is free, and otherwise `waits for the board's next pass`. `needs_attention` lists one `not-starting` item for a hold of queued runs older than the watchdog's `NO_START_MS` (10 min), with `since` when the hold began; a paused queue stays the paused item's alone, and a hold with nothing queued is not listed.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/mcp/board-holds.test.ts src/ticket-mode/hold-since.test.ts src/mcp/read-tools.test.ts src/mcp/needs-attention.test.ts src/ticket-mode/pool-figures.test.ts src/ticket-mode/watchdog.test.ts
```

Mutation: put back `?? (status === "queued" ? "waits for a free slot" : status)` in `queuedReason` and the load, paused and allowance cases and "slots free" case of `board-holds.test.ts` fail; drop `else if (fillState.holding === null)` from `noteFillHolding` so every pass restarts the hold and `hold-since.test.ts`'s 7-minute and changed-reason cases fail; put back the two-step `noteFillHolding` in `fill()` (null, then `PREFLIGHT_FAILING` after the await) and "a failing preflight's hold keeps when it began" fails; drop `queued > 0` from `notStartingItems` and "lists no hold when nothing is queued" fails.

Consumer-declaration: none -- no host file key changes. `/api/health` gains the optional figure `runs.holdingForMs`; a reader of an older instance gets none, and `needs_attention` then uses `runs.sinceLastStartMs` in its place.

Live check before merge: the 2026-12-04 20:58Z figures (10 slots, 5 running, 4 queued, held for load for 12 minutes) through this checkout's `board_status`, over an in-memory board. Pass: it prints a `Holding: 4 queued, and the host's load is past its 16 cores (for 12 min)` line and no line says `waits for a free slot`, and it exits 0. On base `4b609dccd` it exits 1.
```bash
TOOL="${TOOL:-$PWD}" node --input-type=module -e '
const { readTools } = await import(`${process.env.TOOL}/src/mcp/read-tools.ts`);
const now = Date.parse("2026-12-04T20:58:00Z");
const run = (key, phase) => ({ ticket: { key, url: "u", branch: "b" }, phase, queuedAt: now - 1800000, ...(phase === "running" ? { startedAt: now - 2400000 } : {}) });
const entries = [...[1, 2, 3, 4, 5].map((n) => run(`A11-50${n}`, "running")), ...[1, 2, 3, 4].map((n) => run(`A11-60${n}`, "queued"))];
const hold = "4 queued, and the host'"'"'s load is past its 16 cores";
const health = { figures: { at: now, uptimeMs: 1, loop: { lastMinute: { p50Ms: 1, p99Ms: 1 }, lastHour: { p50Ms: 1, p99Ms: 1 } }, syncHolds: { lastHour: 0, holdMs: 200 }, calls: {}, outsideCalls: { calls: 0, failures: 0, failuresPer100: 0 },
  runs: { sinceLastStartMs: 1500000, startable: 0, freeSlots: 5, starting: 0, oldestStartingMs: null, holding: hold, holdingForMs: 720000 }, fill: { sinceLastCompletedMs: 1000, lastEarlyReturn: null, held: [] } }, watchdog: null };
const routes = { "/api/queue": { entries, max: 10, paused: false }, "/api/config": { version: "check" }, "/api/health": health };
const board = { read: async (path) => routes[path], send: async () => ({}) };
const { text } = await readTools({ board, now: () => now }).find((tool) => tool.name === "board_status").call({});
console.log(text);
const ok = text.split("\n").includes(`Holding: ${hold} (for 12 min)`) && !text.includes("waits for a free slot");
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);'
```
