// no-token: none -- the board is a fake in memory; nothing is run and no network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { testEach } from "../lib/test-each.ts";
import { hostShapedQueue } from "../ticket-mode/queue-view-fixture.ts";
import type { ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import type { RunEvent } from "../ticket-mode/queue/run-log.ts";
import type { SessionAsk } from "../ticket-mode/session-asks.ts";
import { BoardUnreachable } from "./board-client.ts";
import { CONCISE_BYTES, DETAIL_BYTES } from "./cap.ts";
import { A11_231, A11_232, A11_256, A11_256_ASK, healthOf, HOUR, MINUTE, NOW, PR_2017, PR_2017_RUN, queueOf, REAL_CASES } from "./board-cases.test.support.ts";
import { fakeBoard, type Routes } from "./fake-board.test.support.ts";
import { HOST_READ_MS, readTools } from "./read-tools.ts";
import type { HostRead } from "../ticket-mode/host-route.ts";
import type { UpdateStatus } from "../install/update-safety.ts";
import type { BoardClient } from "./board-client.ts";

const CONFIG = { choice: { model: "sonnet", effort: "high" }, version: "v0.360.0", max: 2 };
/** The host on 2026-12-04 (A11-478): loaded past its 16 cores, every service running, a release behind, auto-update 7 minutes ago. */
const STATUS: UpdateStatus = { checkedAt: new Date(NOW - 7 * MINUTE).toISOString(), channel: "release", installed: "v0.364.3", latest: "v0.365.0", latestSince: "2026-12-04T15:00:00Z" };
const SERVICES = ["herdr", "instance", "ui", "terminal", "auto-update", "watchdog"] as const;
const HOST: HostRead = { load: [17.2, 15.1, 12.4], cores: 16, services: SERVICES.map((name) => ({ name, state: "running" })), update: { kind: "status", status: STATUS } };
const LOG: RunEvent[] = Array.from({ length: 14 }, (_, n) => ({ kind: "round", cause: "asked", reason: `round ${n}`, at: NOW - (14 - n) * HOUR }) as unknown as RunEvent);

const ROUTES: Routes = {
  "GET /api/queue": queueOf(REAL_CASES),
  "GET /api/config": CONFIG,
  "GET /api/health": healthOf({ startable: 0, freeSlots: 1, sinceLastStartMs: 12 * MINUTE }, { held: [{ key: "A11-232", reason: "blockers unread: timeout, retrying at 18:05Z" }], restarts: 1 }),
  "GET /api/session-asks": { at: NOW, asks: [A11_256_ASK] },
  "GET /api/board-signals": { at: NOW, signals: [] },
  "GET /api/host": HOST,
  "GET /api/queue/A11-390": { entry: { ...PR_2017_RUN, ticket: { ...PR_2017_RUN.ticket, title: "Merge the gate fix" }, planSteps: 2, partial: "step 1 of 2: the route", blockers: [{ key: "A11-389", state: "completed", status: "Done" }] }, runLog: LOG },
  "GET /api/search?q=board": [
    { key: "A11-390", title: "Merge the gate fix", status: "In Progress", statusType: "started", project: "Agent org", assignee: { name: "agent" } },
    { key: "A11-600", title: "A board page", status: "Todo", statusType: "unstarted", project: "Agent org", assignee: { name: "someone" } },
    { key: "A11-601", title: "Another board thing", status: "Todo", statusType: "unstarted", project: "Website", assignee: null },
  ],
  // With closed tickets too (A11-476): the open ones and a finished one.
  "GET /api/search?q=board&closed=1": [
    { key: "A11-390", title: "Merge the gate fix", status: "In Progress", statusType: "started", project: "Agent org", assignee: { name: "agent" } },
    { key: "A11-600", title: "A board page", status: "Todo", statusType: "unstarted", project: "Agent org", assignee: { name: "someone" } },
    { key: "A11-601", title: "Another board thing", status: "Todo", statusType: "unstarted", project: "Website", assignee: null },
    { key: "A11-300", title: "The first board", status: "Done", statusType: "completed", project: "Agent org", assignee: null },
  ],
};

const toolOf = (name: string, board: BoardClient) => {
  const tool = readTools({ board, now: () => NOW }).find((each) => each.name === name);
  assert.ok(tool, name);
  return tool;
};
const call = (name: string, args: Record<string, unknown> = {}, routes: Routes = ROUTES) => toolOf(name, fakeBoard(routes)).call(args);

test("board_status says the board is up, its version, slots, runs, why each queued run waits, the last hour and the last start", async () => {
  const { text, isError } = await call("board_status");
  assert.equal(isError, undefined);
  assert.equal(text, [
    "Board: active, version v0.360.0, not paused",
    "Slots: 1 of 2 used, 1 free",
    "Runs: 1 running, 1 queued (0 startable)",
    "Last start: 12 min ago (2026-12-04T17:48Z)",
    "Last hour: 6 of 120 outside calls failed, 3 loop holds, 1 watchdog restarts",
    "Host: load 17.2 (1 min) of 16 cores, past them: the board starts nothing",
    "Services: herdr running, instance running, ui running, terminal running, auto-update running, watchdog running",
    "Version: v0.364.3 deployed, newest release v0.365.0 (behind since 2026-12-04T15:00:00Z)",
    "Auto-update: last checked 7 min ago (2026-12-04T17:53Z)",
    "Queued, and why each is not starting:",
    "  A11-232: blockers unread: timeout, retrying at 18:05Z",
  ].join("\n"));
});

test("A11-559: board_status says the idle fill's count of the day beside its cap, that the cap is reached, or that it is off, and nothing when the board sends none", async () => {
  const line = async (idleFill?: { on: boolean; count: number; cap: number }) => {
    const queue = { ...(ROUTES["GET /api/queue"] as object), ...(idleFill === undefined ? {} : { idleFill }) };
    const { text } = await call("board_status", {}, { ...ROUTES, "GET /api/queue": queue });
    return text.split("\n").filter((each) => each.startsWith("Idle fill"));
  };
  assert.deepEqual(await line({ on: true, count: 4, cap: 10 }), ["Idle fill: 4 of 10 today"]);
  assert.deepEqual(await line({ on: true, count: 10, cap: 10 }), ["Idle fill: cap reached"]);
  assert.deepEqual(await line({ on: false, count: 0, cap: 10 }), ["Idle fill: off"]);
  assert.deepEqual(await line(), []);
});

/** board_status's four host lines (A11-478) for `host`. */
async function hostLinesOf(host: HostRead): Promise<string[]> {
  const { text } = await call("board_status", {}, { ...ROUTES, "GET /api/host": host });
  return text.split("\n").filter((line) => /^(?:Host|Services|Version|Auto-update): /.test(line));
}

test("A11-478: a host within its cores says only its load, and a service that is not running is listed first, in capitals", async () => {
  const states = { terminal: "stopped", watchdog: "not-registered", "auto-update": "unknown" } as const;
  const services = SERVICES.map((name) => ({ name, state: states[name as keyof typeof states] ?? "running", ...(name === "auto-update" ? { why: "systemctl: Failed to connect to bus" } : {}) }));
  const lines = await hostLinesOf({ ...HOST, load: [3.14, 2, 1], services });
  assert.deepEqual(lines.slice(0, 2), [
    "Host: load 3.1 (1 min) of 16 cores",
    "Services: TERMINAL stopped, AUTO-UPDATE unknown (systemctl: Failed to connect to bus), WATCHDOG not registered, herdr running, instance running, ui running",
  ]);
});

test("A11-478: the version and auto-update lines say the newest release, the main channel, and a status that is missing or unreadable", async () => {
  const update = (status: Partial<UpdateStatus> | "absent" | "unreadable"): HostRead["update"] =>
    status === "absent" ? { kind: "absent" } : status === "unreadable" ? { kind: "unreadable", why: "it is not valid JSON" } : { kind: "status", status: { ...STATUS, ...status } };
  assert.deepEqual((await hostLinesOf({ ...HOST, update: update({ installed: "v0.365.0" }) })).slice(2), ["Version: v0.365.0 deployed, which is the newest release", "Auto-update: last checked 7 min ago (2026-12-04T17:53Z)"]);
  assert.deepEqual((await hostLinesOf({ ...HOST, update: update({ channel: "main", installed: "main-2f3f57e", latest: "main" }) }))[2], "Version: follows main at main-2f3f57e");
  assert.deepEqual((await hostLinesOf({ ...HOST, update: update("absent") })).slice(2), ["Version: unknown until auto-update has run", "Auto-update: has not run yet"]);
  assert.deepEqual((await hostLinesOf({ ...HOST, update: update("unreadable") })).slice(2), ["Version: unknown (the update status is unreadable)", "Auto-update: status unreadable: it is not valid JSON"]);
});

test("A11-478: a host route that fails is one line that says why, and the rest of board_status stands; detail: true carries the host", async () => {
  const { text } = await call("board_status", {}, { ...ROUTES, "GET /api/host": () => [500, { error: "spawnSync systemctl ENOENT" }] });
  assert.deepEqual(text.split("\n").slice(4, 7), ["Last hour: 6 of 120 outside calls failed, 3 loop holds, 1 watchdog restarts", "Host: unknown (/api/host: spawnSync systemctl ENOENT)", "Queued, and why each is not starting:"]);
  const older = await call("board_status", {}, { ...ROUTES, "GET /api/host": undefined });
  assert.match(older.text, /\nHost: unknown \(\/api\/host: no route GET \/api\/host\)\n/, "an instance older than A11-478 says so in one line");
  assert.deepEqual(JSON.parse((await call("board_status", { detail: true })).text).host, HOST);
});

test("A11-478: a host route the busy board thread does not answer in time is one line, and board_status does not wait for it", async () => {
  const busy: BoardClient = { ...fakeBoard(ROUTES), read: (path) => (path === "/api/host" ? new Promise(() => {}) : fakeBoard(ROUTES).read(path)) };
  const started = Date.now();
  const { text } = await toolOf("board_status", busy).call({});
  assert.ok(Date.now() - started < HOST_READ_MS + 2_000, "answered once the host read's own limit passed");
  assert.match(text, /\nHost: unknown \(\/api\/host: no answer within 5 s: the board thread is busy\)\nQueued/);
});

test("board_status on a board that does not answer says so as an answer, not a refusal", async () => {
  const down: BoardClient = { read: async () => { throw new BoardUnreachable("the board at http://127.0.0.1:4747 is not answering (ECONNREFUSED): is agent-org ticket:serve running?"); }, send: async () => ({}) };
  const { text, isError } = await toolOf("board_status", down).call({});
  assert.equal(isError, undefined);
  assert.equal(text, "Board: not answering: the board at http://127.0.0.1:4747 is not answering (ECONNREFUSED): is agent-org ticket:serve running?");
});

test("board_status words a queued run with no held reason by the card's wait note", async () => {
  const { text } = await call("board_status", {}, { ...ROUTES, "GET /api/health": healthOf() });
  assert.match(text, /\n {2}A11-232: Waits on A11-231, which crashed$/);
});

test("needs_attention lists the real cases with the tool that acts on each", async () => {
  const { text } = await call("needs_attention");
  const lines = text.split("\n");
  assert.equal(lines[0], "3 items need attention, most urgent first:");
  assert.match(lines[1], /^- \[session-ask\] A11-256: waits on your session: Run `agent-org doctor`.* \(14 h 0 min\) -> answer_session_ask\(key: "A11-256"/);
  assert.match(lines[2], /^- \[crashed\] A11-231: A11-232 waits on A11-231, which crashed; a person retries it \(2 d 0 h\) -> retry\(key: "A11-231"\)$/);
  assert.match(lines[3], /^- \[not-merging\] A11-390: a11ign\/agent-org #2017 is blocked behind a cancelled run of gate/);
});

test("needs_attention says so when nothing needs attention, and when the health route could not be read", async () => {
  const { text } = await call("needs_attention", {}, { ...ROUTES, "GET /api/queue": queueOf([]), "GET /api/session-asks": { at: NOW, asks: [] }, "GET /api/health": undefined });
  assert.equal(text, "Nothing needs attention (board health unread, so a board that starts nothing is not checked: no route GET /api/health).");
});

test("A11-533: needs_attention lists the board's signals, and says so when they could not be read", async () => {
  const signal = { kind: "tracker-full", key: null, reason: "the tracker holds 248 of its 250 issues", since: NOW - HOUR, act: "archive closed issues" };
  const quiet = { ...ROUTES, "GET /api/queue": queueOf([]), "GET /api/session-asks": { at: NOW, asks: [] } };
  const { text } = await call("needs_attention", {}, { ...quiet, "GET /api/board-signals": { at: NOW, signals: [signal] } });
  assert.match(text.split("\n")[1], /^- \[tracker-full\] board: the tracker holds 248 of its 250 issues .*-> archive closed issues$/);
  const unread = await call("needs_attention", {}, { ...quiet, "GET /api/board-signals": undefined });
  assert.equal(unread.text, "Nothing needs attention (board signals unread: no route GET /api/board-signals).");
});

test("ticket answers the phase, outcome, plan step, pull requests with review and checks, blockers and the last 10 log events", async () => {
  const { text } = await call("ticket", { key: "A11-390" });
  const lines = text.split("\n");
  assert.deepEqual(lines.slice(0, 3), ["A11-390: Merge the gate fix", "Phase: finished; status: awaiting-review; outcome: ready-pr", "Plan step: 1 of 2"]);
  assert.ok(lines.includes("Blockers: A11-389 (Done)"), text);
  assert.ok(lines.includes("  a11ign/agent-org #2017: open, review approved, checks green"), text);
  assert.ok(lines.includes("Run log (last 10 of 14):"), text);
  assert.equal(lines.filter((line) => line.includes(" round ")).length, 10);
  assert.match(lines.at(-1) ?? "", /^ {2}2026-12-04T17:00Z round cause=asked reason=round 13$/);
});

test("ticket of a key neither the board nor the tracker holds is refused with the board's own sentence (A11-507: the tracker is read when there is no run)", async () => {
  assert.deepEqual(await call("ticket", { key: "A11-999" }), { text: "no route GET /api/tracker/A11-999/text", isError: true });
});

test("search_tickets answers the board's search, narrowed by its filters, with whether each ticket is on the board", async () => {
  const all = await call("search_tickets", { query: "board" });
  assert.equal(all.text, [
    "3 tickets match \"board\":",
    "- A11-390 [In Progress] Merge the gate fix (on the board: awaiting-review)",
    "- A11-600 [Todo] A board page (not on the board)",
    "- A11-601 [Todo] Another board thing (not on the board)",
  ].join("\n"));
  const narrowed = await call("search_tickets", { query: "board", state: "todo", project: "agent" });
  assert.equal(narrowed.text, "1 ticket match \"board\" (3 more filtered out):\n- A11-600 [Todo] A board page (not on the board)", "a named state reads closed tickets too, and keeps that state's");
  assert.equal((await call("search_tickets", { query: "board", assignee: "some" })).text.split("\n").length, 2);
});

test("search_tickets reads open tickets only with no state, and with state: \"any\" reads closed ones too and keeps every state", async () => {
  const board = fakeBoard(ROUTES);
  assert.equal((await toolOf("search_tickets", board).call({ query: "board" })).text.split("\n")[0], "3 tickets match \"board\":");
  const any = await toolOf("search_tickets", board).call({ query: "board", state: "any" });
  assert.equal(any.text.split("\n")[0], "4 tickets match \"board\":", "no state filter is applied");
  assert.match(any.text, /^- A11-300 \[Done\] The first board \(not on the board\)$/m);
  assert.deepEqual(board.calls.filter(({ path }) => path.startsWith("/api/search")).map(({ path }) => path), ["/api/search?q=board", "/api/search?q=board", "/api/search?q=board&closed=1"]);
});

test("search_tickets with a state keeps the open matches even when closed tickets fill the closed search's page", async () => {
  const crowded = { ...ROUTES, "GET /api/search?q=board&closed=1": Array.from({ length: 25 }, (_, n) => ({ key: `A11-${n}`, title: `Old board ${n}`, status: "Done", statusType: "completed", project: "Agent org", assignee: null })) };
  const todo = await call("search_tickets", { query: "board", state: "Todo" }, crowded);
  assert.match(todo.text, /^2 tickets match "board" \(26 more filtered out\):\n- A11-600 \[Todo\]/);
});

test("search_tickets with a named state reads closed tickets too, so a closed state can be found", async () => {
  assert.equal((await call("search_tickets", { query: "board", state: "Done" })).text, "1 ticket match \"board\" (3 more filtered out):\n- A11-300 [Done] The first board (not on the board)");
});

test("run_log answers the events after since, newest last, for an ISO time and for a duration", async () => {
  const byTime = await call("run_log", { key: "A11-390", since: new Date(NOW - 3 * HOUR - MINUTE).toISOString() });
  assert.deepEqual(byTime.text.split("\n").slice(1).map((line) => /reason=(.*)$/.exec(line)?.[1]), ["round 11", "round 12", "round 13"]);
  assert.match(byTime.text.split("\n")[0], /^A11-390: 3 events since 2026-12-04T14:59Z, newest last:$/);
  const byDuration = await call("run_log", { key: "A11-390", since: "2h" });
  assert.equal(byDuration.text.split("\n").length, 2, "an event exactly at since is not after it");
  assert.deepEqual(await call("run_log", { key: "A11-390", since: "yesterday-ish" }),
    { text: "since must be an ISO time, such as 2026-12-04T18:00:00Z, or a duration back from now, such as 30m, 2h or 1d", isError: true });
});

// ---- The cap: no default answer over about 2 KB, and detail: true the full record ----

const big = hostShapedQueue();
const manyAsks: SessionAsk[] = Array.from({ length: 300 }, (_, n) => ({ ...A11_256_ASK, key: `A11-${n + 1000}`, ask: `${A11_256_ASK.ask} (copy ${n})` }));
const crashedMany: ViewEntry[] = Array.from({ length: 200 }, (_, n) => ({ ...A11_231, ticket: { ...A11_231.ticket, key: `A11-${n + 2000}` } }));
const bigEntry = { ...big.entries[140], outcome: { kind: "needs-human", reason: `${"why ".repeat(2000)}the end of the reason` } };
const bigLog = Array.from({ length: 500 }, (_, n) => ({ kind: "round", cause: "asked", reason: `a reason worded at the length a worker words one, number ${n}`, at: NOW - (499 - n) * MINUTE }));
const BIG: Routes = {
  ...ROUTES,
  "GET /api/queue": { ...big, entries: [...big.entries, ...crashedMany, A11_232, A11_256, PR_2017_RUN] },
  "GET /api/session-asks": { at: NOW, asks: manyAsks },
  [`GET /api/queue/${bigEntry.ticket.key}`]: { entry: bigEntry, runLog: bigLog },
  "GET /api/search?q=ticket": Array.from({ length: 500 }, (_, n) => ({ key: `A11-${n}`, title: `Ticket ${n}: ${"words ".repeat(20)}`, status: "Todo", project: "Agent org" })),
};

testEach("no read tool's default answer is over 2 KB, against a host-sized board; detail: true answers the full record", [
  { name: "board_status", args: {}, full: "\"entries\"" },
  { name: "needs_attention", args: {}, full: "A11-1299" },
  { name: "ticket", args: { key: bigEntry.ticket.key }, full: "the end of the reason" },
  { name: "search_tickets", args: { query: "ticket" }, full: "A11-499" },
  { name: "run_log", args: { key: bigEntry.ticket.key }, full: "number 0" },
], async ({ name, args, full }) => {
  const concise = await call(name, args, BIG);
  assert.equal(concise.isError, undefined, concise.text);
  assert.ok(Buffer.byteLength(concise.text) <= CONCISE_BYTES, `${name}: ${Buffer.byteLength(concise.text)} bytes`);
  assert.ok(!concise.text.includes(full), `${name}'s concise answer leaves the rest to detail`);
  const detailed = await call(name, { ...args, detail: true }, BIG);
  assert.ok(detailed.text.includes(full), `${name}'s detail answers the full record`);
});

test("a list cut to fit says how many it left out and how to read them all", async () => {
  const { text } = await call("needs_attention", {}, BIG);
  assert.match(text, /\nand \d+ more: call again with detail: true for all of them$/);
  assert.match(text, /^\d+ items need attention/);
});

test("the pull request line says a conflict, red checks and running checks", async () => {
  const entry: ViewEntry = { ...PR_2017_RUN, pullHeads: { [PR_2017]: { head: "aa", approved: false, review: "changes-requested", red: ["suite"], pending: [], conflict: { base: "main" } } } };
  const { text } = await call("ticket", { key: "A11-390" }, { ...ROUTES, "GET /api/queue/A11-390": { entry, runLog: [] } });
  assert.ok(text.includes("  a11ign/agent-org #2017: open, review changes-requested, checks red: suite, conflicts with main"), text);
});

// ---- detail: true is always JSON within the cap, and says what it left out (A11-474) ----

type Omitted = Readonly<Record<string, Readonly<{ dropped: number; get: string; keys?: readonly string[] }>>>;

/** A `detail: true` answer parsed, after checking it was not refused and fits the cap. */
function parsedDetail(answer: Readonly<{ text: string; isError?: boolean }>): Record<string, unknown> {
  assert.equal(answer.isError, undefined, answer.text);
  assert.ok(Buffer.byteLength(answer.text) <= DETAIL_BYTES, `${Buffer.byteLength(answer.text)} bytes is over ${DETAIL_BYTES}`);
  return JSON.parse(answer.text) as Record<string, unknown>;
}

const PADDING = "a title worded at the length the tracker allows, ".repeat(20);
const queuedMany: ViewEntry[] = Array.from({ length: 400 }, (_, n) => ({ ...A11_232, ticket: { ...A11_232.ticket, key: `A11-${n + 3000}`, title: PADDING } as ViewEntry["ticket"], queuedAt: NOW - (400 - n) * MINUTE }));
const finishedMany = (count: number): ViewEntry[] => Array.from({ length: count }, (_, n) => ({ ...A11_231, ticket: { ...A11_231.ticket, key: `A11-${n + 5000}` }, finishedAt: NOW - n * MINUTE }));

test("board_status detail over the cap parses, fits, and drops the oldest queued runs with how many and how to read them", async () => {
  const routes = { ...ROUTES, "GET /api/queue": queueOf([...queuedMany].reverse()) };
  const answer = parsedDetail(await call("board_status", { detail: true }, routes));
  const { queue, omitted } = answer as { queue: { entries: ViewEntry[] }; omitted: Omitted };
  const { dropped, get, keys } = omitted["queue.entries"];
  assert.ok(dropped > 0 && dropped < 400, `dropped ${dropped}`);
  assert.equal(queue.entries.length + dropped, 400);
  assert.deepEqual([...(keys ?? [])].sort(), queuedMany.slice(0, dropped).map(({ ticket }) => ticket.key).sort(), "the oldest queued go first");
  assert.match(get, /^ticket with each key under keys/);
});

test("board_status detail over the cap drops queued runs before a running run, even one that joined the queue earlier", async () => {
  const routes = { ...ROUTES, "GET /api/queue": queueOf([A11_256, ...queuedMany]) };
  const answer = parsedDetail(await call("board_status", { detail: true }, routes));
  const { queue, omitted } = answer as { queue: { entries: ViewEntry[] }; omitted: Omitted };
  assert.ok(omitted["queue.entries"].dropped > 0);
  assert.equal(queue.entries[0].ticket.key, "A11-256", `${A11_256.ticket.key} started ${(NOW - (A11_256.startedAt ?? 0)) / HOUR} h ago, before any queued run, and is kept`);
});

test("board_status detail leaves the finished runs out by default, and counts them under finishedRuns", async () => {
  const answer = parsedDetail(await call("board_status", { detail: true }));
  const { queue, finishedRuns } = answer as { queue: { entries: ViewEntry[] }; finishedRuns: unknown };
  assert.deepEqual(queue.entries.map(({ ticket }) => ticket.key), ["A11-256", "A11-232"]);
  assert.deepEqual(finishedRuns, { total: 2, shown: 0, get: "board_status with detail: true, finished: true and page: 1; needs_attention lists the finished runs that need acting on" });
  assert.equal("omitted" in answer, false, "nothing was dropped");
});

test("board_status detail with finished: true pages the finished runs 50 at a time, newest finished first, a run with no finish time last", async () => {
  const noFinish: ViewEntry = { ...A11_231, ticket: { ...A11_231.ticket, key: "A11-4999" }, finishedAt: undefined };
  const finished = [...finishedMany(119), noFinish].reverse();
  const routes = { ...ROUTES, "GET /api/queue": queueOf([...finished, A11_232]) };
  const pageOf = async (page: number) => parsedDetail(await call("board_status", { detail: true, finished: true, page }, routes)) as { queue: { entries: ViewEntry[] }; finishedRuns: unknown };
  const second = await pageOf(2);
  assert.deepEqual(second.queue.entries.map(({ ticket }) => ticket.key), ["A11-232", ...Array.from({ length: 50 }, (_, n) => `A11-${n + 5050}`)]);
  assert.deepEqual(second.finishedRuns, { total: 120, page: 2, pages: 3, perPage: 50 });
  assert.equal((await pageOf(3)).queue.entries.at(-1)?.ticket.key, "A11-4999");
  const past = await pageOf(4);
  assert.deepEqual(past.queue.entries.map(({ ticket }) => ticket.key), ["A11-232"]);
  assert.deepEqual(past.finishedRuns, { total: 120, page: 4, pages: 3, perPage: 50 });
  const first = parsedDetail(await call("board_status", { detail: true, finished: true }, routes)) as { queue: { entries: ViewEntry[] } };
  assert.equal(first.queue.entries[1].ticket.key, "A11-5000", "page 1 when no page is given");
});

test("board_status detail over the cap with finished runs shown drops the finished runs, oldest first, before any unfinished run", async () => {
  const bigFinished = finishedMany(50).map((entry) => ({ ...entry, ticket: { ...entry.ticket, title: PADDING.repeat(4) } as ViewEntry["ticket"] }));
  const routes = { ...ROUTES, "GET /api/queue": queueOf([...queuedMany.slice(0, 100), ...bigFinished]) };
  const answer = parsedDetail(await call("board_status", { detail: true, finished: true }, routes));
  const { queue, omitted } = answer as { queue: { entries: ViewEntry[] }; omitted: Omitted };
  const { dropped, keys } = omitted["queue.entries"];
  assert.ok(dropped > 0 && dropped < 50, `dropped ${dropped}`);
  assert.deepEqual(keys, bigFinished.slice(50 - dropped).reverse().map(({ ticket }) => ticket.key), "the oldest finished go first");
  assert.equal(queue.entries.filter(({ phase }) => phase !== "finished").length, 100);
});

testEach("board_status refuses finished or page it cannot use, naming the argument", [
  { name: "finished alone", args: { finished: true }, refusal: "finished needs detail: true: the short answer lists no finished runs" },
  { name: "page alone", args: { page: 2 }, refusal: "page needs detail: true: the short answer lists no finished runs" },
  { name: "page without finished", args: { detail: true, page: 2 }, refusal: "page needs finished: true: it pages the finished runs" },
  { name: "page 0", args: { detail: true, finished: true, page: 0 }, refusal: "page must be a whole number of at least 1" },
  { name: "page 1.5", args: { detail: true, finished: true, page: 1.5 }, refusal: "page must be a whole number of at least 1" },
  { name: "page as a string", args: { detail: true, finished: true, page: "2" }, refusal: "page must be a whole number of at least 1" },
  { name: "finished as a string", args: { detail: true, finished: "yes" }, refusal: "finished must be true or false" },
], async ({ args, refusal }) => {
  assert.deepEqual(await call("board_status", args), { text: refusal, isError: true });
});

const hugeLog = Array.from({ length: 3000 }, (_, n) => ({ kind: "round", cause: "asked", reason: `${"a long reason ".repeat(10)}number ${n}`, at: NOW - (3000 - n) * MINUTE }));
const HUGE: Routes = {
  ...ROUTES,
  "GET /api/session-asks": { at: NOW, asks: Array.from({ length: 1500 }, (_, n) => ({ ...A11_256_ASK, key: `A11-${n + 1000}`, ask: `${A11_256_ASK.ask} ${PADDING}` })) },
  [`GET /api/queue/${bigEntry.ticket.key}`]: { entry: bigEntry, runLog: hugeLog },
  "GET /api/search?q=ticket": Array.from({ length: 3000 }, (_, n) => ({ key: `A11-${n}`, title: `Ticket ${n}: ${PADDING}`, status: "Todo", project: "Agent org" })),
};

testEach("every read tool's detail over the cap parses, fits, and says how many it dropped and how to read them", [
  { name: "ticket", args: { key: bigEntry.ticket.key }, list: "runLog", get: new RegExp(`^run_log with key: "${bigEntry.ticket.key}", detail: true and until: "`) },
  { name: "run_log", args: { key: bigEntry.ticket.key }, list: "items", get: new RegExp(`^run_log with key: "${bigEntry.ticket.key}", detail: true and until: "`) },
  { name: "needs_attention", args: {}, list: "items", get: /^ticket with each key under keys/ },
  { name: "search_tickets", args: { query: "ticket" }, list: "items", get: /^search_tickets with a narrower query/ },
], async ({ name, args, list, get }) => {
  const answer = parsedDetail(await call(name, { ...args, detail: true }, HUGE));
  const note = (answer.omitted as Omitted)[list];
  assert.ok(note.dropped > 0, JSON.stringify(note));
  assert.match(note.get, get);
});

test("run_log's note leads to the events it dropped: until reads back to the newest of them", async () => {
  const first = parsedDetail(await call("run_log", { key: bigEntry.ticket.key, detail: true }, HUGE)) as { items: RunEvent[]; omitted: Omitted };
  const until = /until: "(.*)"$/.exec(first.omitted.items.get)?.[1] ?? "";
  const back = parsedDetail(await call("run_log", { key: bigEntry.ticket.key, detail: true, until }, HUGE)) as { items: RunEvent[] };
  const dropped = first.omitted.items.dropped;
  assert.equal(back.items.at(-1)?.at, hugeLog[dropped - 1].at, "the second read ends at the newest event the first one dropped");
  assert.equal(first.items[0].at, hugeLog[dropped].at);
});

test("run_log's until keeps the events at or before it, and says so in its head", async () => {
  const { text } = await call("run_log", { key: "A11-390", since: "4h", until: "2h" });
  assert.equal(text.split("\n")[0], "A11-390: 2 events since 2026-12-04T14:00Z until 2026-12-04T16:00Z, newest last:");
  assert.deepEqual(text.split("\n").slice(1).map((line) => /reason=(.*)$/.exec(line)?.[1]), ["round 11", "round 12"]);
  assert.deepEqual(await call("run_log", { key: "A11-390", until: "soon" }),
    { text: "until must be an ISO time, such as 2026-12-04T18:00:00Z, or a duration back from now, such as 30m, 2h or 1d", isError: true });
});
