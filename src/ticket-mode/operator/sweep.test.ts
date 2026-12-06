/**
 * no-token: none -- the board is a fake over fixture reads and the model a fake exec that answers a fixed JSON result; no model runs and nothing is sent
 * A11-555: the operator run, from fixture needs-attention lists to what the board sends.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { A11_231, healthOf, HOUR, MINUTE, NOW, queueOf } from "../../mcp/board-cases.test.support.ts";
import { type Routes, fakeBoard } from "../../mcp/fake-board.test.support.ts";
import type { ExecResult } from "../../plugins/manifest.ts";
import type { ViewEntry } from "../board-view/view-types-and-filters.ts";
import { DEFAULT_OPERATOR, type OperatorSettings } from "../settings.ts";
import { kindsOf } from "../board-log-kinds.ts";
import { saveLedger as saveFilingLedger, EMPTY_LEDGER as EMPTY_FILING, ledgerPath as filingLedgerPath, withFiled } from "../board-filing/ledger.ts";
import { type OperatorDeps, operatorSweep } from "./sweep.ts";
import { type Entry } from "./order.ts";
import { ledgerPath, loadLedger, type OperatorLedger, saveLedger } from "./ledger.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const ticketOf = (key: string) => ({ key, title: `the ticket ${key}`, url: `https://linear.app/a11ign/issue/${key}/x`, branch: `admin/${key.toLowerCase()}-x` });
const RED_URL = "https://github.com/a11ign/agent-org/pull/1950";
/** A11-1's run: finished, its pull request open and red. */
const RED: ViewEntry = { ticket: ticketOf("A11-1"), phase: "finished", trackerState: "started", finishedAt: NOW - HOUR, outcome: { kind: "ready-pr", prs: [{ url: RED_URL }] },
  pullStates: { [RED_URL]: "open" }, pullHeads: { [RED_URL]: { head: "bb", approved: false, red: ["suite (3)"], pending: [] } } };
/** A11-2's run: crashed. */
const CRASHED: ViewEntry = { ...A11_231, ticket: ticketOf("A11-2") };
/** A11-3's run: needs a person's answer. */
const NEEDS_YOU: ViewEntry = { ticket: ticketOf("A11-3"), phase: "finished", trackerState: "started", finishedAt: NOW - 2 * HOUR, outcome: { kind: "needs-human", reason: "Which retention period: 30 or 90 days?" } };

const ASK = { kind: "waiting-run", key: "A11-4", url: "u", pullRequests: [], ask: "Run the doctor on the chairman's Mac", sentAt: NOW - 3 * HOUR, answer: "/api/session-asks/A11-4/answer" };

type Setup = Readonly<{ entries?: readonly ViewEntry[]; asks?: readonly unknown[]; answer?: unknown; raw?: string; cfg?: Partial<OperatorSettings>; ledger?: OperatorLedger; extra?: Routes; now?: number; exec?: Partial<ExecResult> }>;

const run = (item: number, doing: Entry["do"], more: Partial<Entry> = {}): Entry => ({ item, do: doing, why: "because", ...more });

test("a red pull request gets respond: the board sends the round once, and the log names it", async () => {
  const { sweep, sent, lines, asked } = setup({ entries: [RED], answer: { actions: [run(1, "respond", { why: "red on its own code" })] } });
  await sweep();
  assert.deepEqual(sent().map(({ path }) => path), ["/api/queue/A11-1/respond"]);
  assert.equal(asked.length, 1);
  assert.ok(lines.some((line) => line.startsWith("operator: A11-1: respond: red on its own code: started a round for A11-1")), lines.join("\n"));
});

test("a crashed run gets retry: the board sends it once", async () => {
  const { sweep, sent } = setup({ entries: [CRASHED], answer: { actions: [run(1, "retry")] } });
  await sweep();
  assert.deepEqual(sent().map(({ path }) => path), ["/api/queue/A11-2/retry"]);
});

test("a red pull request's failed checks are rerun through the board's rerun route", async () => {
  const { sweep, sent } = setup({ entries: [RED], answer: { actions: [run(1, "rerun")] } });
  await sweep();
  assert.deepEqual(sent().map(({ path, body }) => [path, body]), [["/api/pulls/rerun", { pull: RED_URL }]]);
});

/** What a sweep over a list of only `alone`'s routed item did: the prompts it asked, what it sent, what it said and the runs it recorded. */
async function routedAlone(alone: Setup) {
  const { sweep, asked, sent, lines, stateDir } = setup(alone);
  await sweep();
  return { asked: asked.length, sent: sent(), said: lines.filter((line) => /^operator: A11-[34]: routed to the chairman \((needs-you|session-ask)\)$/.test(line)), runs: loadLedger(stateDir).runs };
}

test("an escalation item is routed and not acted on: a list of only a needs-you run, or only a session ask, starts no session and sends nothing", async () => {
  const seen = await Promise.all([{ entries: [NEEDS_YOU] }, { asks: [ASK], entries: [] }].map(routedAlone));
  assert.deepEqual(seen.map(({ asked, sent, runs }) => [asked, sent, runs]), [[0, [], []], [0, [], []]], "no session, nothing sent and no run recorded, so nothing is spent from the cap");
  assert.ok(seen.every(({ said }) => said.length === 1), "each route is said once");
});

test("a routed item is never shown to the model, and an entry that names it by a number the model was not given is refused with nothing sent", async () => {
  const { sweep, asked, sent, lines } = setup({ entries: [CRASHED, NEEDS_YOU], answer: { actions: [run(2, "retry")] } });
  await sweep();
  assert.equal(asked.length, 1);
  assert.doesNotMatch(asked[0].prompt, /retention period/);
  assert.deepEqual(sent(), []);
  assert.ok(lines.includes("operator: item 2: refused retry: item 2 was not offered"), lines.join("\n"));
});

test("an empty list starts no session and records no run, and says so once", async () => {
  const { sweep, asked, lines, stateDir, board } = setup();
  await sweep();
  await sweep();
  assert.equal(asked.length, 0);
  assert.deepEqual(loadLedger(stateDir).runs, []);
  assert.deepEqual(board.calls.filter(({ method }) => method === "POST"), []);
  assert.deepEqual(lines, ["operator: nothing to act on"]);
});

test("the cap holds: with actionsPerRun 2 and an answer of 3 actions, 2 are sent and the third is refused as over the cap", async () => {
  const { sweep, sent, lines, stateDir } = setup({ entries: [RED, CRASHED], cfg: { actionsPerRun: 2 },
    answer: { actions: [run(2, "respond"), run(1, "retry"), run(2, "rerun")] } });
  await sweep();
  assert.deepEqual(sent().map(({ path }) => path), ["/api/queue/A11-1/respond", "/api/queue/A11-2/retry"]);
  assert.ok(lines.some((line) => line === "operator: A11-1: refused rerun: over the cap of 2 actions a run"), lines.join("\n"));
  const [record] = loadLedger(stateDir).runs;
  assert.equal(record.actions.length, 2);
  assert.equal(record.refused.length, 1);
});

test("leave is no action and does not count toward the cap", async () => {
  const { sweep, sent, lines } = setup({ entries: [RED, CRASHED], cfg: { actionsPerRun: 1 },
    answer: { actions: [run(2, "leave", { route: "deciding-agent" }), run(1, "retry")] } });
  await sweep();
  assert.deepEqual(sent().map(({ path }) => path), ["/api/queue/A11-2/retry"]);
  assert.ok(lines.includes("operator: A11-1: left for deciding-agent: because"), lines.join("\n"));
});

test("with runsPerDay 1 and a run already today, or a run 10 minutes ago, no session starts", async () => {
  const earlier = { at: NOW - 3 * HOUR, model: "haiku", offered: [], routed: [], actions: [], refused: [], state: "ok", costUsd: 0 } as const;
  const dayCap = setup({ entries: [CRASHED], cfg: { runsPerDay: 1 }, ledger: { runs: [earlier] }, answer: { actions: [run(1, "retry")] } });
  await dayCap.sweep();
  assert.equal(dayCap.asked.length, 0);
  const recent = setup({ entries: [CRASHED], ledger: { runs: [{ ...earlier, at: NOW - 10 * MINUTE }] }, answer: { actions: [run(1, "retry")] } });
  await recent.sweep();
  assert.equal(recent.asked.length, 0);
  const none = setup({ entries: [CRASHED], cfg: { runsPerDay: 0 } });
  await none.sweep();
  assert.equal(none.asked.length, 0);
  const off = setup({ entries: [CRASHED], cfg: { enabled: false } });
  await off.sweep();
  assert.equal(off.asked.length, 0);
});

test("a run 31 minutes ago and one the day before do not hold the next run back", async () => {
  const earlier = { at: NOW - 31 * MINUTE, model: "haiku", offered: [], routed: [], actions: [], refused: [], state: "ok", costUsd: 0 } as const;
  const { sweep, sent } = setup({ entries: [CRASHED], cfg: { runsPerDay: 2 }, ledger: { runs: [earlier] }, answer: { actions: [run(1, "retry")] } });
  await sweep();
  assert.equal(sent().length, 1);
});

test("a do outside the item's allowed set is refused and nothing is sent: rerun on a crashed run", async () => {
  const { sweep, sent, lines } = setup({ entries: [CRASHED], answer: { actions: [run(1, "rerun")] } });
  await sweep();
  assert.deepEqual(sent(), []);
  assert.ok(lines.some((line) => line.startsWith("operator: A11-2: refused rerun: rerun is not allowed for a crashed item")), lines.join("\n"));
});

test("an item acted on is not offered again for 2 hours, and is routed to the chairman after two actings in 24 hours", async () => {
  const acted = (hoursAgo: number) => ({ at: NOW - hoursAgo * HOUR, model: "haiku", offered: [], routed: [], actions: [{ kind: "crashed", key: "A11-2", do: "retry" }], refused: [], state: "ok", costUsd: 0 } as const);
  const waiting = setup({ entries: [CRASHED], ledger: { runs: [acted(1)] } });
  await waiting.sweep();
  assert.equal(waiting.asked.length, 0);
  assert.deepEqual(waiting.lines, ["operator: nothing to act on"]);
  const looping = setup({ entries: [CRASHED], ledger: { runs: [acted(20), acted(3)] } });
  await looping.sweep();
  assert.equal(looping.asked.length, 0);
  assert.deepEqual(looping.lines.slice(0, 1), ["operator: A11-2: routed to the chairman (crashed, the operator acted twice and it is still listed)"]);
  const again = setup({ entries: [CRASHED], ledger: { runs: [acted(3)] }, answer: { actions: [run(1, "retry")] } });
  await again.sweep();
  assert.equal(again.asked.length, 1, "once, 3 hours ago, it is offered again");
});

test("a board tool's refusal is the board's sentence, counts as an attempt, and is not an action taken", async () => {
  const { sweep, lines, stateDir } = setup({ entries: [CRASHED], extra: { "POST /api/queue/A11-2/retry": () => [409, { error: "A11-2 has a run at work" }] }, answer: { actions: [run(1, "retry")] } });
  await sweep();
  assert.ok(lines.includes("operator: A11-2: refused retry: A11-2 has a run at work"), lines.join("\n"));
  const [record] = loadLedger(stateDir).runs;
  assert.deepEqual(record.actions, []);
  assert.deepEqual(record.refused, [{ kind: "crashed", key: "A11-2", do: "retry", why: "A11-2 has a run at work", tried: true }]);
});

test("a filed, unqueued ticket is queued on the saved choice", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "operator-filing-"));
  dirs.push(stateDir);
  saveFilingLedger(stateDir, withFiled(EMPTY_FILING, "stalled:A11-77", { key: "A11-9", now: NOW - 5 * HOUR, counted: true }));
  const found = [{ key: "A11-9", title: "stalled: A11-77", status: "Todo", statusType: "unstarted", project: null }];
  const sent: unknown[] = [];
  const { sweep, board } = setup({ extra: { "GET /api/search?q=A11-9": found, "POST /api/queue": (body) => { sent.push(body); return [200, { entries: [] }]; } } });
  const lines: string[] = [];
  const asked: string[] = [];
  const own = operatorSweep({ settings: () => DEFAULT_OPERATOR, stateDir, board, now: () => NOW, log: (line) => lines.push(line),
    ask: async (prompt) => { asked.push(prompt); return { status: 0, stdout: JSON.stringify({ result: JSON.stringify({ actions: [run(1, "queue")] }), total_cost_usd: 0.01 }), stderr: "" }; } });
  void sweep;
  await own();
  assert.match(asked[0], /\[filed-unqueued\] A11-9/);
  assert.deepEqual(sent, [{ keys: ["A11-9"], model: "sonnet", effort: "medium", plan: true, keepExisting: true }]);
});

test("a filed ticket already on the board, or one the search does not find open, is not offered", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "operator-filing-"));
  dirs.push(stateDir);
  saveFilingLedger(stateDir, withFiled(withFiled(EMPTY_FILING, "stalled:A11-77", { key: "A11-9", now: NOW - HOUR, counted: true }), "stalled:A11-78", { key: "A11-10", now: NOW - HOUR, counted: true }));
  const onBoard: ViewEntry = { ticket: ticketOf("A11-9"), phase: "queued", queuedAt: NOW - HOUR };
  const { board } = setup({ entries: [onBoard], extra: { "GET /api/search?q=A11-10": [] } });
  const asked: string[] = [];
  await operatorSweep({ settings: () => DEFAULT_OPERATOR, stateDir, board, now: () => NOW, log: () => {}, ask: async (prompt) => { asked.push(prompt); return { status: 0, stdout: "", stderr: "" }; } })();
  assert.deepEqual(asked, []);
});

/** A sweep over `stateDir`'s filing ledger and the fake board of `extra` routes and `entries`, with the lines it says and the prompts it asks. */
function filedSweep(stateDir: string, extra: Routes, entries: readonly ViewEntry[] = []) {
  const { board } = setup({ extra, entries });
  const lines: string[] = [];
  const asked: string[] = [];
  const sweep = operatorSweep({ settings: () => DEFAULT_OPERATOR, stateDir, board, now: () => NOW, log: (line) => lines.push(line), ask: async (prompt) => { asked.push(prompt); return { status: 0, stdout: "", stderr: "" }; } });
  return { sweep, board, lines, asked };
}

test("a filing ledger that cannot be read is said once as a failed read, not read as no filings, and the other items are still offered", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "operator-filing-"));
  dirs.push(stateDir);
  writeFileSync(filingLedgerPath(stateDir), "{ not json");
  const { sweep, lines, asked } = filedSweep(stateDir, {}, [CRASHED]);
  await sweep();
  await sweep();
  assert.match(asked[0], /\[crashed\] A11-2/);
  assert.equal(lines.filter((line) => /^operator: filed tickets could not be checked: the filing ledger could not be read: /.test(line)).length, 1, lines.join("\n"));
});

test("a failed search is said, not remembered as not open: the next turn asks the tracker again, and queues the ticket once it answers", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "operator-filing-"));
  dirs.push(stateDir);
  saveFilingLedger(stateDir, withFiled(EMPTY_FILING, "stalled:A11-77", { key: "A11-9", now: NOW - 5 * HOUR, counted: true }));
  let down = true;
  const found = [{ key: "A11-9", title: "stalled: A11-77", status: "Todo", statusType: "unstarted", project: null }];
  const { sweep, board, lines, asked } = filedSweep(stateDir, { "GET /api/search?q=A11-9": async () => (down ? [503, { error: "tracker down" }] : [200, found]) });
  await sweep();
  assert.ok(lines.includes("operator: filed tickets could not be checked: A11-9: the tracker's search failed: tracker down"), lines.join("\n"));
  assert.deepEqual(asked, []);
  down = false;
  await sweep();
  assert.equal(board.calls.filter(({ path }) => path === "/api/search?q=A11-9").length, 2);
  assert.match(asked[0], /\[filed-unqueued\] A11-9/);
});

test("cost is logged per run: the ledger's record carries the result's total_cost_usd and the end line names it", async () => {
  const { sweep, stateDir, lines } = setup({ entries: [CRASHED], answer: { actions: [run(1, "retry")] } });
  await sweep();
  const [record] = loadLedger(stateDir).runs;
  assert.equal(record.costUsd, 0.0123);
  assert.equal(record.model, "haiku");
  assert.equal(record.state, "ok");
  assert.deepEqual(record.offered, [{ kind: "crashed", key: "A11-2" }]);
  assert.equal(lines.at(-1), "operator: run ended: 1 actions, 0 routed, 0 refused, $0.0123 on haiku (ok)");
});

/** The state of a run that `seen` shows sent nothing and took no action. */
function takingNothing(seen: Awaited<ReturnType<typeof recordOfRun>>): string {
  assert.deepEqual(seen.sent, []);
  assert.deepEqual(seen.record.actions, []);
  return seen.record.state;
}

/** What a run over `from` sent and recorded: the calls it sent and its one record. */
async function recordOfRun(from: Setup) {
  const { sweep, sent, stateDir } = setup(from);
  await sweep();
  return { sent: sent(), record: loadLedger(stateDir).runs[0] };
}

test("an unreadable or schema-breaking answer takes no action and is recorded with its state", async () => {
  const cases: readonly [string, string][] = [
    ["not json", JSON.stringify({ result: "I would retry A11-2.", total_cost_usd: 0.01 })],
    ["wrong shape", JSON.stringify({ result: JSON.stringify({ actions: [{ item: "one", do: "retry", why: "x" }] }), total_cost_usd: 0.01 })],
    ["route with a retry", JSON.stringify({ result: JSON.stringify({ actions: [{ item: 1, do: "retry", why: "x", route: "chairman" }] }), total_cost_usd: 0.01 })],
    ["a comment with no body", JSON.stringify({ result: JSON.stringify({ actions: [{ item: 1, do: "comment", why: "x" }] }), total_cost_usd: 0.01 })],
  ];
  const states = (await Promise.all(cases.map(([, raw]) => recordOfRun({ entries: [CRASHED], raw })))).map(takingNothing);
  assert.deepEqual(states, ["unreadable", "schema-mismatch", "schema-mismatch", "schema-mismatch"]);
});

test("a session claude cut at its budget, its timeout or by failing is recorded as such and takes no action", async () => {
  const outcomes: readonly [Partial<{ status: number | null; stdout: string; signal: string; spawnError: string }>, string][] = [
    [{ status: 1, stdout: JSON.stringify({ subtype: "error_max_budget_usd", total_cost_usd: 0.5 }) }, "over-budget"],
    [{ status: null, signal: "SIGTERM", spawnError: "spawn claude ETIMEDOUT" }, "timeout"],
    [{ status: 1, stdout: "" }, "exit-nonzero"],
    [{ status: null, spawnError: "spawn claude ENOENT" }, "exit-nonzero"],
  ];
  const states = (await Promise.all(outcomes.map(([exec]) => recordOfRun({ entries: [CRASHED], exec: { stdout: "", ...exec } })))).map(takingNothing);
  assert.deepEqual(states, outcomes.map(([, state]) => state));
});

test("a link records the operator as its author and a comment says it is the operator's", async () => {
  const sent: Record<string, unknown>[] = [];
  const keep = (body: Record<string, unknown>): [number, unknown] => { sent.push(body); return [200, { added: true, comment: "c" }]; };
  const { sweep } = setup({ entries: [CRASHED], extra: { "POST /api/tracker/A11-2/link": keep, "POST /api/tracker/A11-2/comment": keep },
    answer: { actions: [run(1, "link", { other: "A11-7", kind: "related", why: "same cause" }), run(1, "comment", { body: "retried after a network failure" })] } });
  await sweep();
  assert.deepEqual(sent, [{ other: "A11-7", kind: "related", reason: "same cause", who: "operator", confirm: true }, { body: "Operator run: retried after a network failure", confirm: true }]);
});

test("every line the operator writes starts with operator: and is of the operator kind", async () => {
  const { sweep, lines } = setup({ entries: [CRASHED, NEEDS_YOU, RED], answer: { actions: [run(1, "retry"), run(2, "leave", { route: "filer" }), run(2, "retry")] } });
  await sweep();
  assert.ok(lines.length >= 4);
  lines.forEach((line) => assert.ok(/^operator: /.test(line) && kindsOf("instance", line).includes("operator"), line));
});

test("the ledger is written before the model is asked, so a board that stops meanwhile still counts the run", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "operator-"));
  dirs.push(stateDir);
  const seen: string[] = [];
  const board = fakeBoard({ "GET /api/session-asks": { at: NOW, asks: [] }, "GET /api/queue": queueOf([CRASHED]), "GET /api/health": healthOf(), "GET /api/board-signals": { signals: [] } });
  await operatorSweep({ settings: () => DEFAULT_OPERATOR, stateDir, board, now: () => NOW, log: () => {},
    ask: async () => { seen.push(JSON.parse(readFileSync(ledgerPath(stateDir), "utf8")).runs[0].state); return { status: 0, stdout: "", stderr: "" }; } })();
  assert.deepEqual(seen, ["asking"]);
});

test("a ledger that cannot be read stops the operator rather than being read as empty", async () => {
  const { sweep, stateDir } = setup({ entries: [CRASHED] });
  writeFileSync(ledgerPath(stateDir), "{ not json");
  await assert.rejects(sweep());
});

test("the sweep does not start over itself while a session is under way", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "operator-"));
  dirs.push(stateDir);
  const board = fakeBoard({ "GET /api/session-asks": { at: NOW, asks: [] }, "GET /api/queue": queueOf([CRASHED]), "GET /api/health": healthOf(), "GET /api/board-signals": { signals: [] } });
  let asks = 0;
  let release: () => void = () => {};
  const held = new Promise<void>((done) => { release = done; });
  const sweep = operatorSweep({ settings: () => DEFAULT_OPERATOR, stateDir, board, now: () => NOW, log: () => {}, ask: async () => { asks += 1; await held; return { status: 0, stdout: "", stderr: "" }; } });
  const first = sweep();
  await new Promise((done) => setTimeout(done, 20));
  await sweep();
  release();
  await first;
  assert.equal(asks, 1);
});

/** A sweep over a fake board and a fake model, as `setup` says (its `entries`, `asks`, `answer`, `raw` reply, `cfg`, `ledger`, `extra` routes, `now` and the `exec` result's own fields); `asked` holds each prompt, `lines` the board's log. */
function setup({ entries = [], asks = [], answer = { actions: [] }, raw, cfg = {}, ledger, extra = {}, now = NOW, exec = {} }: Setup = {}) {
  const stateDir = mkdtempSync(join(tmpdir(), "operator-"));
  dirs.push(stateDir);
  if (ledger !== undefined) saveLedger(stateDir, ledger, now);
  const routes: Routes = {
    "GET /api/session-asks": { at: now, asks }, "GET /api/queue": queueOf(entries), "GET /api/health": healthOf(), "GET /api/board-signals": { signals: [] },
    "GET /api/config": { choice: { model: "sonnet", effort: "medium" } },
    "POST /api/queue/A11-1/respond": queueOf(entries), "POST /api/queue/A11-2/retry": queueOf(entries), "POST /api/queue/A11-3/retry": queueOf(entries),
    "POST /api/pulls/rerun": { url: RED_URL, head: "bb", checks: ["suite (3)"] },
    ...extra,
  };
  const board = fakeBoard(routes);
  const asked: { prompt: string; model: string; maxBudgetUsd: number }[] = [];
  const lines: string[] = [];
  const result = raw ?? JSON.stringify({ type: "result", is_error: false, result: JSON.stringify(answer), total_cost_usd: 0.0123 });
  const deps: OperatorDeps = { settings: () => ({ ...DEFAULT_OPERATOR, ...cfg }), stateDir, board, now: () => now, log: (line) => lines.push(line),
    ask: async (prompt, bounds) => { asked.push({ prompt, model: bounds.model, maxBudgetUsd: bounds.maxBudgetUsd }); return { status: 0, stdout: result, stderr: "", ...exec }; } };
  const sweep = operatorSweep(deps);
  const sent = () => board.calls.filter(({ method }) => method === "POST");
  return { sweep, board, asked, lines, stateDir, sent };
}
