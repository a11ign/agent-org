// no-token: gh -- no `gh` call is made here; the tick is handed its blocked list, a resolver and a scratch directory (a11ign/a11ign#4602)
// #4602 (fix 3 of 4 for the lock-gridlock class, epic #4437): the gate counts rows shelved per holder and minutes. 5 rows for 30 minutes is a ledger incident.
//
// POSITIVE CONTROLS: the boundary is the control. 5 rows at 29 minutes does not fire and at 31 does, 4 rows at 31 does not, and an episode that fired once does not fire on the next
// tick. A counter that never fires fails the 31-minute test; one that fires on a count of 1 or at minute 0 fails the three negatives. The mutations, both directions, are in the pull request.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildReport } from "./org-retro/journal-stats-and-verdicts.ts";
import { renderReport } from "./org-retro.ts";
import { FAILURE_LEDGER_FILE, parseFailureLedger, repeatsIn } from "./failure-ledger.ts";
import {
  advance, BLOCKING_FILE, BLOCKING_MIN_MINUTES, BLOCKING_MIN_ROWS, blockingImpactTick, deadlocksAmong, escalationText, heldRefOf, holdingsOf, LOCK_GRIDLOCK_KIND, MAX_TICK_GAP_MS, parseRecord, resolverOf,
  rowComment, topBlocker, wakeOrder, wakeText, type BlockingRecord, type Held, type Incident, type Ref, type Shelved,
} from "./blocking-impact.ts";

const T0 = Date.parse("2026-10-09T10:00:00Z");
const MINUTE = 60_000;
const B4_ROW = (held: number) => `overlaps the Region of #${held}, a row already claimed (\`in-progress\`) that has no open pull request declaring \`Closes #${held}\` yet, and which declares: src/work-gate.ts. B4: no two rows are worked on the same file at once`;
const B4_PR = (held: number) => `overlaps #${held}, which already touches: src/work-gate.ts. B4: no two open pull requests touch the same file`;

/** `count` ready rows (#1001, #1002, ...) shelved behind row `held`. */
const behind = (held: number, count: number, first = 1001): Shelved[] => Array.from({ length: count }, (_, i) => ({ number: first + i, reason: B4_ROW(held) }));
/** The holder table of the fixture: rows 100 and 200 are held by `worker-a` and `worker-b`, pull request 300 by `worker-a` and stands for row 100. */
const HOLDERS: Record<number, Held> = { 100: { holder: "worker-a", row: 100 }, 200: { holder: "worker-b", row: 200 }, 300: { holder: "worker-a", row: 100 } };
const resolve = (ref: Ref): Held | null => HOLDERS[ref.number] ?? null;

/** Run one tick a minute for `minutes` minutes from `T0` over the same blocked list, collecting every incident. */
function runFor(blocked: Shelved[], minutes: number): { record: BlockingRecord | null; incidents: Incident[] } {
  let record: BlockingRecord | null = null;
  const incidents: Incident[] = [];
  const { holdings } = holdingsOf(blocked, resolve);
  for (let minute = 0; minute <= minutes; minute += 1) {
    const step = advance(record, { now: T0 + minute * MINUTE, holdings });
    record = step.record;
    incidents.push(...step.incidents);
  }
  return { record, incidents };
}

test("the thresholds are the row's: 5 rows, 30 minutes", () => {
  assert.equal(BLOCKING_MIN_ROWS, 5);
  assert.equal(BLOCKING_MIN_MINUTES, 30);
});

test("5 shelved rows at 29 minutes do not fire, and at 31 minutes they do", () => {
  assert.deepEqual(runFor(behind(100, 5), 29).incidents, [], "29 minutes is under the line");
  const { incidents } = runFor(behind(100, 5), 31);
  assert.equal(incidents.length, 1, "positive control: 31 minutes fires");
  assert.deepEqual(incidents[0], { holder: "worker-a", since: T0, minutes: 30, rows: [1001, 1002, 1003, 1004, 1005], heldRows: [100] }, "it fires at the first tick that reaches 30 minutes");
});

test("4 shelved rows at 31 minutes do not fire", () => {
  assert.deepEqual(runFor(behind(100, 4), 31).incidents, []);
  assert.equal(runFor(behind(100, 5), 31).incidents.length, 1, "positive control: the same minutes with a fifth row fire");
});

test("an episode is ONE incident, not one per tick", () => {
  assert.equal(runFor(behind(100, 5), 120).incidents.length, 1, "two hours of ticks, one incident");
});

test("an episode that ended and began again is a second incident", () => {
  const blocked = behind(100, 5);
  const { holdings } = holdingsOf(blocked, resolve);
  const quiet = holdingsOf(behind(100, 2), resolve).holdings;
  let record: BlockingRecord | null = null;
  const incidents: Incident[] = [];
  // 35 minutes shelved, one tick below the row count, then 35 minutes shelved again
  const ticks = [...Array(36).fill(holdings), quiet, ...Array(36).fill(holdings)];
  ticks.forEach((held, index) => {
    const step = advance(record, { now: T0 + index * MINUTE, holdings: held });
    record = step.record;
    incidents.push(...step.incidents);
  });
  assert.equal(incidents.length, 2);
  assert.notEqual(incidents[0].since, incidents[1].since, "the second episode has its own start");
});

test("a gap between ticks breaks the episode: unobserved minutes are not shelved minutes", () => {
  const { holdings } = holdingsOf(behind(100, 5), resolve);
  const first = advance(null, { now: T0, holdings });
  const after = advance(first.record, { now: T0 + MAX_TICK_GAP_MS + MINUTE, holdings });
  assert.equal(after.record.episodes["worker-a"].since, T0 + MAX_TICK_GAP_MS + MINUTE, "the episode began again after the gap");
  const unreadable = advance(null, { now: T0 + 40 * MINUTE, holdings });
  assert.deepEqual(unreadable.incidents, [], "no record is no history: 40 minutes is not claimed on a first tick");
});

test("holdings are per holder, and a pull request is resolved to its holder too", () => {
  const blocked = [...behind(100, 3), ...behind(200, 2, 2001), { number: 3001, reason: B4_PR(300) }];
  const { holdings, unattributed } = holdingsOf(blocked, resolve);
  assert.deepEqual(holdings.get("worker-a"), { rows: [1001, 1002, 1003, 3001], heldRows: [100] });
  assert.deepEqual(holdings.get("worker-b"), { rows: [2001, 2002], heldRows: [200] });
  assert.equal(unattributed, 0);
});

test("a shelving that names no holder is not counted, and one naming a holder nobody knows is counted as unattributed", () => {
  const blocked: Shelved[] = [{ number: 1, reason: "has no `## Open-check` -- `row-claim` refuses it" }, { number: 2, reason: B4_ROW(999) }, { number: 3, reason: B4_ROW(100) }];
  const { holdings, unattributed } = holdingsOf(blocked, resolve);
  assert.deepEqual([...holdings.keys()], ["worker-a"]);
  assert.equal(unattributed, 1, "the template gap is nobody's; the unknown holder is shown, not dropped");
});

test("the resolver places a claimed row by its own label, a pull request by its label and Closes, and nothing else", () => {
  const sessionOf = (item: { session?: string }) => item.session ?? null;
  const closesOf = (pr: { closes?: number[] }) => pr.closes ?? [];
  const resolveOpen = resolverOf({
    rows: [{ number: 100, session: "worker-a" }, { number: 101 }] as any, sessionOf, closesOf,
    prs: [{ number: 300, session: "worker-a", closes: [100] }, { number: 301, session: "worker-c" }, { number: 12, repo: "a11ign/agent-org", session: "worker-d", closes: [4602] }] as any,
  });
  assert.deepEqual(resolveOpen({ number: 100 }), { holder: "worker-a", row: 100 });
  assert.deepEqual(resolveOpen({ number: 300 }), { holder: "worker-a", row: 100 }, "a pull request stands for the row it closes");
  assert.deepEqual(resolveOpen({ number: 301 }), { holder: "worker-c", row: null });
  assert.deepEqual(resolveOpen({ number: 12, repo: "a11ign/agent-org" }), { holder: "worker-d", row: 4602 });
  assert.equal(resolveOpen({ number: 12 }), null, "a bare number is not another repository's pull request");
  assert.equal(resolveOpen({ number: 101 }), null, "a row with no session label has no holder");
  assert.equal(resolveOpen({ number: 999 }), null);
});

// agent-org#695: a keyed tracker's shelving names ITS rows by bare number. The resolver used to look every bare number up among the home tracker's rows, so agent-org#475 shelved behind
// agent-org#469 was looked for as a11ign#469 (a merged pull request), found no holder and was counted "nobody is known to hold". The mutation (`refOfShelving` leaves the ref bare) fails (a).
const KEYED = "a11ign/agent-org";
const sessionOf = (item: { session?: string }) => item.session ?? null;
const closesOf = (pr: { closes?: number[] }) => pr.closes ?? [];
const keyedResolver = (open: { rows?: object[]; prs?: object[]; trackers?: Record<string, object[]> }) =>
  resolverOf({ rows: (open.rows ?? []) as any, prs: (open.prs ?? []) as any, trackers: open.trackers as any, sessionOf, closesOf });

test("a keyed tracker's shelving naming a bare number is attributed to that tracker's claimed row, and unattributed is 0", () => {
  const resolveOpen = keyedResolver({ rows: [], trackers: { [KEYED]: [{ number: 469, session: "worker-agent-org-469" }, { number: 521, session: "worker-agent-org-521" }] } });
  const blocked: Shelved[] = [475, 530, 689].map((number) => ({ number, reason: B4_ROW(469), repo: KEYED }));
  const { holdings, unattributed } = holdingsOf([...blocked, { number: 522, reason: B4_ROW(521), repo: KEYED }], resolveOpen);
  assert.equal(unattributed, 0);
  assert.deepEqual(holdings.get("worker-agent-org-469"), { rows: [475, 530, 689], heldRows: [469], heldIn: KEYED });
  assert.deepEqual(holdings.get("worker-agent-org-521"), { rows: [522], heldRows: [521], heldIn: KEYED });
  // negative control: the same shelvings with the tracker's rows not handed to the resolver (what the gate did) are the count the row is filed about
  assert.equal(holdingsOf(blocked, keyedResolver({ rows: [] })).unattributed, 3, "positive control: without the keyed rows the three are counted unattributed");
});

test("the same bare number with no repo resolves to the home tracker's row, and a keyed one to its own tracker's, never the other's", () => {
  const resolveOpen = keyedResolver({ rows: [{ number: 469, session: "worker-home" }], trackers: { [KEYED]: [{ number: 469, session: "worker-agent-org-469" }] } });
  const { holdings, unattributed } = holdingsOf([{ number: 1001, reason: B4_ROW(469) }, { number: 475, reason: B4_ROW(469), repo: KEYED }], resolveOpen);
  assert.equal(unattributed, 0);
  assert.deepEqual(holdings.get("worker-home"), { rows: [1001], heldRows: [469] }, "the home shelving is what it was: no `heldIn`");
  assert.deepEqual(holdings.get("worker-agent-org-469"), { rows: [475], heldRows: [469], heldIn: KEYED });
  const homeOnly = keyedResolver({ rows: [{ number: 469, session: "worker-home" }] });
  assert.deepEqual(holdingsOf([{ number: 1001, reason: B4_ROW(469) }], homeOnly).holdings.get("worker-home"), { rows: [1001], heldRows: [469] }, "no `trackers` given: exactly the old resolver");
  assert.equal(holdingsOf([{ number: 475, reason: B4_ROW(469), repo: KEYED }], homeOnly).unattributed, 1, "a keyed number is not looked for among the home rows");
});

test("a keyed shelving naming a number no open row of that tracker holds is still unattributed", () => {
  const resolveOpen = keyedResolver({ rows: [{ number: 999, session: "worker-home" }], prs: [{ number: 999, session: "worker-home-pr" }],
    trackers: { [KEYED]: [{ number: 469, session: "worker-agent-org-469" }, { number: 998 }] } });
  const { holdings, unattributed } = holdingsOf([
    { number: 475, reason: B4_ROW(999), repo: KEYED }, // held nowhere in the keyed tracker; a home row 999 is claimed, and must not catch it
    { number: 476, reason: B4_ROW(998), repo: KEYED }, // an open keyed row, with no `session:` label
    { number: 477, reason: B4_ROW(469), repo: "a11ign/other" }, // a tracker whose rows were not read
  ], resolveOpen);
  assert.equal(unattributed, 3);
  assert.deepEqual([...holdings.keys()], []);
});

test("a keyed tracker's pull-request text stays the home repository's pull request, and `#N in <repo>` is that repository's", () => {
  const resolveOpen = keyedResolver({ rows: [], prs: [{ number: 12, session: "worker-home" }, { number: 12, repo: KEYED, session: "worker-agent-org-12", closes: [700] }],
    trackers: { [KEYED]: [{ number: 12, session: "worker-agent-org-row-12" }] } });
  const { holdings } = holdingsOf([
    { number: 475, reason: B4_PR(12), repo: KEYED },
    { number: 476, reason: `overlaps #12 in ${KEYED}, which already touches: src/work-gate.ts. B4: no two open pull requests touch the same file`, repo: KEYED },
  ], resolveOpen);
  assert.deepEqual(holdings.get("worker-home"), { rows: [475], heldRows: [] }, "a keyed repository's own pull requests are named with their repository, so a bare one is the home's (`prName`)");
  assert.deepEqual(holdings.get("worker-agent-org-12"), { rows: [476], heldRows: [700] });
});

test("a keyed tracker's deadlock is read over that tracker's own edges, and a home row of the same number is not its edge", () => {
  const edges = (blockedBy: number[]) => ({ blockedBy: { nodes: blockedBy.map((number) => ({ number, state: "OPEN" })) } });
  const open = {
    // the keyed tracker: pull request agent-org#32 closes #20, which waits on #10, which agent-org#32 shelves
    prs: [{ number: 32, repo: KEYED, session: "worker-agent-org-32", closes: [20] }],
    trackers: { [KEYED]: [{ number: 20, ...edges([10]) }, { number: 10 }] },
  };
  const shelved: Shelved[] = [{ number: 10, reason: `overlaps #32 in ${KEYED}, which already touches: src/work-gate.ts. B4`, repo: KEYED }];
  assert.deepEqual(deadlocksAmong(shelved, keyedResolver(open)), [{ shelved: 10, pr: "agent-org#32", path: [20, 10], repo: KEYED }]);
  const homeEdge = keyedResolver({ ...open, trackers: { [KEYED]: [{ number: 20 }, { number: 10 }] }, rows: [{ number: 20, ...edges([10]) }] });
  assert.deepEqual(deadlocksAmong(shelved, homeEdge), [], "negative control: the edge is the home tracker's row 20, not the keyed one's");
  const named = holdingsOf(shelved, keyedResolver(open), new Set([`${KEYED}#10`]));
  assert.equal(named.unattributed, 0);
});

test("a keyed tracker's incident writes its row comment in that tracker, and none when a holder's held rows are in two", () => {
  const keyedBlocked = (held: number, count: number, first = 1001): Shelved[] => Array.from({ length: count }, (_, i) => ({ number: first + i, reason: B4_ROW(held), repo: KEYED }));
  const resolveOpen = keyedResolver({ rows: [{ number: 100, session: "worker-agent-org-469" }], trackers: { [KEYED]: [{ number: 469, session: "worker-agent-org-469" }] } });
  inScratch((dir) => {
    const comments: [number, string | undefined][] = [];
    const run = (minute: number, blocked: Shelved[]) => blockingImpactTick({ blocked, resolve: resolveOpen, stateDir: dir, now: T0 + minute * MINUTE,
      comment: (row, _body, repo) => { comments.push([row, repo]); }, log: () => {} });
    for (let minute = 0; minute < 30; minute += STEP) run(minute, keyedBlocked(469, 5));
    const orders = run(30, keyedBlocked(469, 5));
    assert.equal(orders.length, 1);
    assert.equal(orders[0].session, "worker-agent-org-469");
    assert.deepEqual(comments, [[469, KEYED]], "agent-org#469 is written, and a11ign#469 is not");
  });
  inScratch((dir) => {
    const comments: unknown[] = [];
    const mixed = [...keyedBlocked(469, 3), ...behind(100, 2).map((row) => ({ ...row, reason: B4_ROW(100) }))];
    const run = (minute: number) => blockingImpactTick({ blocked: mixed, resolve: resolveOpen, stateDir: dir, now: T0 + minute * MINUTE, comment: (...args) => { comments.push(args); }, log: () => {} });
    for (let minute = 0; minute < 30; minute += STEP) run(minute);
    assert.equal(run(30).length, 1, "positive control: the wake still goes");
    assert.deepEqual(comments, [], "a row number that could be either tracker's is not written");
  });
});

test("heldRefOf reads both B4 texts and nothing else", () => {
  assert.deepEqual(heldRefOf(B4_ROW(321)), { number: 321 });
  assert.deepEqual(heldRefOf(B4_PR(322)), { number: 322 });
  assert.deepEqual(heldRefOf("overlaps #12 in a11ign/agent-org, which already touches: src/x.ts"), { number: 12, repo: "a11ign/agent-org" });
  assert.equal(heldRefOf("waiting on #5 -- declared on the row"), null);
});

test("the wake text names the count and the rows", () => {
  const incident: Incident = { holder: "worker-a", since: T0, minutes: 31, rows: [1001, 1002, 1003, 1004, 1005], heldRows: [100] };
  const text = wakeText(incident);
  assert.match(text, /you are blocking 5 rows; land, split or release/);
  for (const row of incident.rows) assert.ok(text.includes(`#${row}`), `names #${row}`);
  assert.match(text, /31 minutes/);
  assert.match(rowComment(incident), /shelves 5 ready rows/);
  const order = wakeOrder(incident);
  assert.equal(order.session, "worker-a");
  assert.equal(order.subject, "row-100");
  assert.equal(order.prompt, text);
});

test("the wake text cuts a long list and says how many more", () => {
  const rows = Array.from({ length: 28 }, (_, i) => 1001 + i);
  const text = wakeText({ holder: "worker-a", since: T0, minutes: 90, rows, heldRows: [100] });
  assert.match(text, /you are blocking 28 rows/);
  assert.match(text, /\+16 more/);
});

test("the daily pass names the top blocker from a two-holder fixture, by row-minutes", () => {
  const holdings = holdingsOf([...behind(100, 6), ...behind(200, 12, 2001)], resolve).holdings;
  let record: BlockingRecord | null = null;
  for (let minute = 0; minute <= 10; minute += 1) record = advance(record, { now: T0 + minute * MINUTE, holdings }).record;
  const top = topBlocker(record!, T0 + 10 * MINUTE);
  assert.deepEqual(top, { holder: "worker-b", row: 200, rows: 12, minutes: 10, rowMinutes: 120 }, "worker-b: 12 rows x 10 minutes beats worker-a's 6 x 10");
  const flipped = holdingsOf([...behind(100, 12), ...behind(200, 6, 2001)], resolve).holdings;
  let other: BlockingRecord | null = null;
  for (let minute = 0; minute <= 10; minute += 1) other = advance(other, { now: T0 + minute * MINUTE, holdings: flipped }).record;
  assert.equal(topBlocker(other!, T0 + 10 * MINUTE)?.holder, "worker-a", "positive control: the order follows the numbers, not the holder's name");
  assert.equal(topBlocker({ at: T0, episodes: {}, samples: [] }, T0), null, "nothing shelved is null, not a holder with zero");
});

test("the top blocker counts only the last 24 hours", () => {
  const old = { at: T0 - 25 * 60 * MINUTE, holder: "worker-b", row: 200, rows: 20, minutes: 500 };
  const recent = { at: T0 - MINUTE, holder: "worker-a", row: 100, rows: 5, minutes: 2 };
  assert.equal(topBlocker({ at: T0, episodes: {}, samples: [old, recent] }, T0)?.holder, "worker-a");
});

test("the record keeps 24 hours of samples and no more, so the file does not grow for ever", () => {
  const old = { at: T0 - 25 * 60 * MINUTE, holder: "worker-b", row: 200, rows: 20, minutes: 2 };
  const { record } = advance({ at: T0 - MINUTE, episodes: {}, samples: [old] }, { now: T0, holdings: holdingsOf(behind(100, 2), resolve).holdings });
  assert.deepEqual(record.samples.map((sample) => sample.holder), ["worker-a"], "the 25-hour-old sample is dropped and this tick's is kept");
});

test("the daily report prints the top blocker line, and says so when nothing was shelved", () => {
  const holdings = holdingsOf(behind(100, 6), resolve).holdings;
  let record: BlockingRecord | null = null;
  for (let minute = 0; minute <= 10; minute += 1) record = advance(record, { now: T0 + minute * MINUTE, holdings }).record;
  const now = T0 + 10 * MINUTE;
  const reads = { merged: [], openPrs: [], journal: "", ledger: "", turns: [], handFixes: null };
  const line = (blockingRecord: string | null) => renderReport(buildReport({ ...reads, blockingRecord }, now)).split("\n").find((reportLine) => reportLine.startsWith("- Top blocker"));
  assert.match(line(JSON.stringify(record))!, /Top blocker.*worker-a.*#100.*6 rows.*10m/);
  assert.match(line(JSON.stringify({ at: now, episodes: {}, samples: [] }))!, /nothing was shelved/);
  assert.match(line(null)!, /unknown/, "an unread record is unknown, never 'nothing shelved'");
});

function inScratch(body: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "blocking-impact-"));
  try { body(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

const STEP = 5;
/** Ticks every `STEP` minutes over [from, to] (a gap past `MAX_TICK_GAP_MS` would end the episode), returning every order. */
function tickThrough(dir: string, { from, to, count }: { from: number; to: number; count: number }, seen: { comments: [number, string][]; log: string[] }) {
  const orders = [];
  for (let minute = from; minute <= to; minute += STEP) orders.push(...tickAt(dir, minute, count, seen));
  return orders;
}

/** A tick over `behind(100, count)` at minute `minute`, with every effect recorded. */
function tickAt(dir: string, minute: number, count: number, seen: { comments: [number, string][]; log: string[] }) {
  return blockingImpactTick({ blocked: behind(100, count), resolve, stateDir: dir, now: T0 + minute * MINUTE,
    comment: (row, body) => { seen.comments.push([row, body]); }, log: (line) => seen.log.push(line) });
}

/** The product-manager order after an hour of ticks every 5 minutes, with `open` as the board the resolver reads. */
function escalationAnHourLater(dir: string, open: { rows?: object[]; prs?: object[] }) {
  const orders = [];
  for (let minute = 0; minute <= 60; minute += 5) {
    orders.push(...blockingImpactTick({ blocked: behind(100, 5), resolve: keyedResolver(open), stateDir: dir, now: T0 + minute * MINUTE, comment: () => {}, log: () => {} }));
  }
  return orders.find((o) => o.session === "product-manager");
}

/** The parsed failure ledger under `dir`. */
function ledgerOf(dir: string) {
  return parseFailureLedger(readFileSync(join(dir, FAILURE_LEDGER_FILE), "utf8"));
}

test("the live tick records the incident once, comments on the held row for the incident and for its escalation, wakes the holder once, escalates once, and prints each holder's count", () => {
  inScratch((dir) => {
    const seen = { comments: [] as [number, string][], log: [] as string[] };
    assert.deepEqual(tickThrough(dir, { from: 0, to: 25, count: 5 }, seen), [], "25 minutes is under the line");
    const orders = tickThrough(dir, { from: 30, to: 90, count: 5 }, seen);
    assert.deepEqual(orders.map((o) => o.session), ["worker-a", "product-manager"], "one wake across an hour of ticks, and one escalation at 60 minutes");
    assert.equal(orders[0].cause, "ready-row-unclaimable");
    assert.deepEqual(seen.comments.map(([row]) => row), [100, 100], "a row write for the incident and one for the escalation, both on row 100");
    assert.match(seen.comments[1][1], /lock-gridlock-escalated: worker-a since/);
    const ledger = parseFailureLedger(readFileSync(join(dir, FAILURE_LEDGER_FILE), "utf8"));
    assert.deepEqual(ledger.map((e) => e.classKey), [LOCK_GRIDLOCK_KIND], "one ledger event under the class key: the escalation writes none");
    assert.ok(seen.log.some((line) => /worker-a shelves 5 rows behind #100: #1001 #1002 #1003 #1004 #1005/.test(line)), `the count is printed: ${seen.log.join(" | ")}`);
    assert.ok(existsSync(join(dir, BLOCKING_FILE)));
  });
});

// agent-org#1426: a fired episode still standing an hour after its wake is escalated to product-manager once. The mutations (escalate at 59, drop the `fired` check, drop the once-only flag)
// fail the positive control and the negatives below.
test("positive control: an episode fired at 30 with 5 rows still shelved at 60 raises ONE product-manager order at 60, and none at 61 or 62", () => {
  inScratch((dir) => {
    const seen = { comments: [] as [number, string][], log: [] as string[] };
    assert.deepEqual(tickThrough(dir, { from: 0, to: 55, count: 5 }, seen).map((o) => o.session), ["worker-a"], "the holder's wake at 30, and nothing else before 60");
    const at60 = tickAt(dir, 60, 5, seen);
    assert.deepEqual(at60.map((o) => o.session), ["product-manager"], "positive control: one escalation at 60 minutes");
    assert.equal(at60[0].cause, "ready-row-unclaimable");
    assert.equal(at60[0].causeKey, `product-manager/lock-gridlock/worker-a-${T0}-escalated`);
    assert.match(at60[0].prompt, /escalation of the wake already sent to worker-a/);
    assert.deepEqual(tickAt(dir, 61, 5, seen), [], "the next tick makes none");
    assert.deepEqual(tickAt(dir, 62, 5, seen), [], "nor the one after");
    assert.deepEqual(seen.comments.map(([row]) => row), [100, 100], "the row write for the incident, and one for the escalation");
    assert.match(seen.comments[1][1], /lock-gridlock-escalated: worker-a since/);
    const ledger = ledgerOf(dir);
    assert.deepEqual(ledger.map((e) => e.classKey), [LOCK_GRIDLOCK_KIND], "the escalation writes no ledger line: still one occurrence");
  });
});

test("negative: at 59 minutes no escalation is raised", () => {
  inScratch((dir) => {
    const seen = { comments: [] as [number, string][], log: [] as string[] };
    const orders = [...tickThrough(dir, { from: 0, to: 55, count: 5 }, seen), ...tickAt(dir, 59, 5, seen)];
    assert.deepEqual(orders.map((o) => o.session), ["worker-a"], "59 minutes is under the escalation line");
  });
});

test("negative: at 61 minutes with only 4 rows shelved, no escalation is raised", () => {
  inScratch((dir) => {
    const seen = { comments: [] as [number, string][], log: [] as string[] };
    tickThrough(dir, { from: 0, to: 55, count: 5 }, seen);
    assert.deepEqual(tickAt(dir, 61, 4, seen), [], "4 rows is under the row line, so the episode ends and nothing is escalated");
    assert.equal(seen.comments.length, 1, "only the incident's row write, from minute 30");
  });
});

test("negative: a gap past MAX_TICK_GAP_MS restarts the clock, so the tick at 61 after the gap escalates nothing", () => {
  inScratch((dir) => {
    const seen = { comments: [] as [number, string][], log: [] as string[] };
    assert.deepEqual(tickThrough(dir, { from: 0, to: 30, count: 5 }, seen).map((o) => o.session), ["worker-a"]);
    assert.deepEqual(tickAt(dir, 61, 5, seen), [], "31 minutes unobserved: a new episode that has lasted none of them");
  });
});

test("a record with no escalated key reads false, and its fired episode escalates once", () => {
  const { holdings } = holdingsOf(behind(100, 5), resolve);
  let record: BlockingRecord | null = null;
  const escalations: Incident[] = [];
  for (let minute = 0; minute <= 61; minute += 1) {
    const step = advance(record, { now: T0 + minute * MINUTE, holdings });
    record = step.record;
    escalations.push(...step.escalations);
    if (minute === 31) {
      assert.equal(record.episodes["worker-a"].fired, true, "the episode fired at 30");
      delete record.episodes["worker-a"].escalated;
      assert.equal("escalated" in record.episodes["worker-a"], false, "a record written before the key existed");
    }
  }
  assert.equal(escalations.length, 1, "absent reads as not escalated: one escalation at 60");
  assert.equal(escalations[0].minutes, 60);
  assert.equal(record?.episodes["worker-a"].escalated, true, "and the flag is now set, so it is once");
});

test("the escalation names the holder, its row, the shelved rows, the minutes, the pull request's state, and the three ways out in order", () => {
  const incident: Incident = { holder: "worker-a", since: T0, minutes: 60, rows: [1001, 1002, 1003, 1004, 1005], heldRows: [100] };
  const text = escalationText(incident, { pr: "300", review: "APPROVED" });
  assert.match(text, /escalation of the wake already sent to worker-a/);
  assert.ok(text.includes("row #100 ") && text.includes("(#1001 #1002 #1003 #1004 #1005)"), "the held row, and the shelved rows as they are listed");
  assert.ok(text.includes("worker-a's pull request 300 has review decision APPROVED"), "the holder's pull request state");
  const [one, two, three] = ["(1)", "(2)", "(3)"].map((mark) => text.indexOf(mark));
  assert.ok(one >= 0 && one < two && two < three, "the three ways out, in order");
  assert.match(text, /releases no claim/);
  assert.match(escalationText(incident, undefined), /worker-a has no open pull request the gate could read/, "a holder with no pull request the gate can read");
});

// agent-org#1426 (reviewer, #1468): the holder's pull request is found by its `Closes` and label through the REAL resolver (`resolverOf`), not a fake `prOf`. Row 100's pull request is #300, and the number-keyed lookup this replaced could not find it.
test("the escalation reads the holder's pull request and its review decision through the real resolver", () => {
  inScratch((dir) => {
    const open = { rows: [{ number: 100, session: "worker-a" }], prs: [{ number: 300, session: "worker-a", closes: [100], reviewDecision: "APPROVED" }] };
    const orders = [];
    for (let minute = 0; minute <= 60; minute += 5) {
      orders.push(...blockingImpactTick({ blocked: behind(100, 5), resolve: keyedResolver(open), stateDir: dir, now: T0 + minute * MINUTE, comment: () => {}, log: () => {} }));
    }
    const escalation = orders.find((o) => o.session === "product-manager");
    assert.ok(escalation, "the escalation is raised at 60");
    assert.match(escalation.prompt, /worker-a's pull request #300 has review decision APPROVED/);
  });
});

test("the escalation says the holder has no pull request the gate can read when its only pull request closes another row", () => {
  inScratch((dir) => {
    const open = { rows: [{ number: 100, session: "worker-a" }], prs: [{ number: 300, session: "worker-a", closes: [999], reviewDecision: "APPROVED" }] };
    const escalation = escalationAnHourLater(dir, open);
    assert.ok(escalation, "the escalation is raised at 60");
    assert.match(escalation.prompt, /worker-a has no open pull request the gate could read/);
  });
});

test("two episodes of one holder are two ledger refs, which is what makes the class a repeat", () => {
  inScratch((dir) => {
    const seen = { comments: [] as [number, string][], log: [] as string[] };
    tickThrough(dir, { from: 0, to: 35, count: 5 }, seen);
    tickAt(dir, 40, 1, seen);
    tickThrough(dir, { from: 45, to: 80, count: 5 }, seen);
    const entries = parseFailureLedger(readFileSync(join(dir, FAILURE_LEDGER_FILE), "utf8"));
    assert.equal(entries.length, 2);
    assert.deepEqual(repeatsIn(entries, { windowMs: 24 * 60 * MINUTE, now: T0 + 80 * MINUTE }).map((r) => r.classKey), [LOCK_GRIDLOCK_KIND]);
  });
});

test("a record that cannot be written is reported and writes no row comment", () => {
  inScratch((dir) => {
    const seen = { comments: [] as [number, string][], log: [] as string[] };
    const orders = blockingImpactTick({ blocked: behind(100, 5), resolve, stateDir: dir, now: T0, write: () => { throw new Error("disk full"); }, comment: (r, b) => { seen.comments.push([r, b]); }, log: (message) => seen.log.push(message) });
    assert.deepEqual(orders, [], "one tick is no episode");
    const record = advance(null, { now: T0, holdings: holdingsOf(behind(100, 5), resolve).holdings }).record;
    const open = { ...record, at: T0 + 31 * MINUTE - MINUTE };
    const later = blockingImpactTick({ blocked: behind(100, 5), resolve, stateDir: dir, now: T0 + 31 * MINUTE, read: () => JSON.stringify(open), write: () => { throw new Error("disk full"); },
      comment: (r, b) => { seen.comments.push([r, b]); }, log: (message) => seen.log.push(message) });
    assert.equal(later.length, 1, "the order still goes");
    assert.deepEqual(seen.comments, [], "the row comment would repeat every tick, so it waits for a record that holds");
    assert.ok(seen.log.some((message) => /was not written \(disk full\)/.test(message)));
  });
});

test("an unreadable record is reported and starts afresh, and a refused row write does not stop the order", () => {
  inScratch((dir) => {
    const log: string[] = [];
    const orders = blockingImpactTick({ blocked: behind(100, 5), resolve, stateDir: dir, now: T0, read: () => "not json", log: (message) => log.push(message) });
    assert.deepEqual(orders, []);
    assert.ok(log.some((message) => /could not be read/.test(message)), "a corrupt file is said, not mistaken for a first tick");
    assert.throws(() => parseRecord("{}"));
  });
  inScratch((dir) => {
    const log: string[] = [];
    const refused = { comments: [] as [number, string][], log };
    assert.deepEqual(tickThrough(dir, { from: 0, to: 25, count: 5 }, refused), []);
    const second = blockingImpactTick({ blocked: behind(100, 5), resolve, stateDir: dir, now: T0 + 30 * MINUTE, comment: () => { throw new Error("rate limited"); }, log: (message) => log.push(message) });
    assert.equal(second.length, 1);
    assert.ok(log.some((message) => /row write on #100 was refused \(rate limited\)/.test(message)));
  });
});
