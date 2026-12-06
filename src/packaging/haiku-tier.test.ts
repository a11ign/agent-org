// no-token: gh -- the claimer's row read is an injected `readRow`, and every launch is built from a fixture row; nothing here reaches `gh` (agent-org#468)
/**
 * `packages/agent-org/src/worker-profile.ts`'s Haiku tier and `trace/haiku-tier-report.ts` (a11ign/a11ign#4382, the chairman's spend trial).
 *
 * EVERY CLAIM HERE HAS A POSITIVE AND A NEGATIVE CONTROL: a `tier:haiku` row that gets the profile beside the same row that does not, a switch that
 * is on beside the three ways it is off, and a stop rule that trips on a fixture built to trip EXACTLY ONE condition beside the baseline that trips none.
 */
import { test, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { haikuTierProfile, readHaikuSwitch, agentArgs, AUTO_COMPACT_TRIGGER_MARGIN_TOKENS, HAIKU_AUTOCOMPACT_WINDOW_TOKENS,
  HAIKU_PROMPT_CEILING_TOKENS, HAIKU_MODEL_ID, HAIKU_TIER_LABEL, DECLARED_CLAUDE_MODELS, profileFor, HAIKU_TIER_SWITCH_PATH, AUTOCOMPACT_WINDOW_TOKENS, type TierProfile } from "../worker-profile.ts";
import { spawnInvocation } from "../wake/pull-request-spawn-orders.ts";
import { spawnClaimer } from "../wake/release-line-and-seats.ts";
import { repriceEvents, type TraceEvent } from "../trace/store.ts";
import { forgetActivation, substituteCodeHost } from "../plugins/active.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { fakeRow } from "../plugins/fakes/code-host-rows.ts";
import { watchedRows } from "../plugins/fakes/watched-rows.test.support.ts";
import { WindowCutShort } from "../ticket-port/window-cut-short.ts";
import { REPO as REPO_OF_TRACKER } from "../project-identity.ts";
import { closedRowOf, readClosedRows, windowStartOf, measuresOf, reportLines, stopRule, summarise, firstHaikuStart, median, CLOSED_ROWS_LIMIT, MIN_RATE_ROWS,
  type RowMeasures } from "../trace/haiku-tier-report.ts";

const SCRATCH = mkdtempSync(join(tmpdir(), "haiku-tier-"));
after(() => { rmSync(SCRATCH, { recursive: true, force: true }); });
const BODY = "## Region\n\n```\nsrc/a.ts\n```\n\n## Acceptance\n\n```bash\npnpm test\n```\n";
const ROW = { number: 4999, labels: ["ready", "tier:haiku"], body: BODY };

function switchFile(name: string, content: string | null): string {
  const path = join(SCRATCH, name);
  if (content !== null) writeFileSync(path, content);
  return path;
}
const ON = switchFile("on.json", '{ "enabled": true }');

function tiered(row = ROW, switchPath = ON): { profile: TierProfile | null; logs: string[] } {
  const logs: string[] = [];
  return { profile: haikuTierProfile(row, { switchPath, log: (line) => logs.push(line) }), logs };
}

test("the shipped switch is ON, and a tier:haiku row gets a claude-haiku-5-5 launch whose autocompact trigger is inside the prompt ceiling", () => {
  assert.deepEqual(readHaikuSwitch(HAIKU_TIER_SWITCH_PATH), { enabled: true });
  const { profile, logs } = tiered();
  assert.ok(profile, "a clean tier:haiku row must get the Haiku profile");
  assert.deepEqual(logs, []);
  const args = agentArgs(profile);
  assert.equal(args[args.indexOf("--model") + 1], HAIKU_MODEL_ID);
  const window = Number(args[args.indexOf("--autocompact") + 1]);
  assert.equal(window, HAIKU_AUTOCOMPACT_WINDOW_TOKENS);
  assert.ok(window - AUTO_COMPACT_TRIGGER_MARGIN_TOKENS <= HAIKU_PROMPT_CEILING_TOKENS, `trigger ${window - AUTO_COMPACT_TRIGGER_MARGIN_TOKENS} is past the ceiling`);
  const ordinary = profileFor("ready-row-unclaimed");
  assert.ok(!("refusal" in ordinary));
  assert.equal(args[args.indexOf("--effort") + 1], ordinary.effort, "a Haiku worker runs at the ordinary worker's effort");
  assert.equal(args[args.indexOf("--effort") + 1], "high");
  assert.notEqual(args[args.indexOf("--effort") + 1], "low", "negative control: the assumed floor is not what it starts at");
});

test("a Haiku launch and an ordinary launch for the same cause carry the SAME --effort value, so changing one moves the other or fails", () => {
  const effortOf = (args: string[]) => args[args.indexOf("--effort") + 1];
  const ordinary = spawnInvocation({ cause: "ready-row-unclaimed" }, "worker-1", "p1");
  const haiku = spawnInvocation({ cause: "ready-row-unclaimed" }, "worker-1", "p1", {}, tiered().profile);
  assert.ok(!("refusal" in ordinary) && !("refusal" in haiku));
  assert.equal(effortOf(haiku.args), effortOf(ordinary.args));
  assert.equal(effortOf(haiku.args), DECLARED_CLAUDE_MODELS.sonnet.effortLevel);
  assert.equal(HAIKU_MODEL_ID, "claude-haiku-5-5");
});

test("the same row WITHOUT the label carries the ordinary Sonnet profile byte for byte, and says nothing", () => {
  const { profile, logs } = tiered({ ...ROW, labels: ["ready"] });
  assert.equal(profile, null);
  assert.deepEqual(logs, [], "an unlabelled row is the common case and must not log");
  const ordinary = spawnInvocation({ cause: "ready-row-unclaimed" }, "worker-1", "p1");
  assert.ok(!("refusal" in ordinary));
  assert.deepEqual(spawnInvocation({ cause: "ready-row-unclaimed" }, "worker-1", "p1", {}, null), ordinary);
  assert.ok(ordinary.args.includes(String(AUTOCOMPACT_WINDOW_TOKENS)));
  assert.ok(!ordinary.args.includes(HAIKU_MODEL_ID));
  const haiku = spawnInvocation({ cause: "ready-row-unclaimed" }, "worker-1", "p1", {}, tiered().profile);
  assert.ok(!("refusal" in haiku));
  assert.ok(haiku.args.includes(HAIKU_MODEL_ID) && !haiku.args.includes(String(AUTOCOMPACT_WINDOW_TOKENS)));
});

test("enabled:false, a missing file and a malformed file each give the ordinary profile and log a reason", () => {
  const off = tiered(ROW, switchFile("off.json", '{ "enabled": false }'));
  const missing = tiered(ROW, switchFile("absent.json", null));
  const malformed = tiered(ROW, switchFile("bad.json", "{ enabled: "));
  const untyped = tiered(ROW, switchFile("untyped.json", '{ "enabled": "yes" }'));
  for (const [name, got] of Object.entries({ off, missing, malformed, untyped })) {
    assert.equal(got.profile, null, `${name} must fail safe to the ordinary profile`);
    assert.equal(got.logs.length, 1, `${name} must log exactly one reason`);
    assert.match(got.logs[0], /#4999 is tier:haiku but gets the ordinary profile/);
  }
  assert.match(off.logs[0], /switch is off/);
  assert.match(missing.logs[0], /missing or unreadable/);
  assert.match(malformed.logs[0], /not valid JSON/);
  assert.match(untyped.logs[0], /no boolean "enabled"/);
});

test("a tier label never lowers what a row may touch: lane:ceo, needs:chairman, .github/workflows/ and no Acceptance each get the ordinary profile", () => {
  const refused = {
    "lane:ceo": { ...ROW, labels: [...ROW.labels, "lane:ceo"] },
    "needs:chairman": { ...ROW, labels: [...ROW.labels, "needs:chairman"] },
    workflows: { ...ROW, body: BODY.replace("src/a.ts", ".github/workflows/ci.yml") },
    "no acceptance": { ...ROW, body: "## Region\n\n```\nsrc/a.ts\n```\n" },
    "acceptance none": { ...ROW, body: BODY.replace(/## Acceptance[\s\S]*$/, "Acceptance: none -- a docs row\n") },
  };
  for (const [name, row] of Object.entries(refused)) {
    const got = tiered(row);
    assert.equal(got.profile, null, `${name} must not get the Haiku profile`);
    assert.equal(got.logs.length, 1, `${name} must log its reason`);
  }
  assert.match(tiered(refused["lane:ceo"]).logs[0], /lane:ceo/);
  assert.match(tiered(refused["needs:chairman"]).logs[0], /needs:chairman/);
  assert.match(tiered(refused.workflows).logs[0], /\.github\/workflows\//);
  assert.match(tiered(refused["no acceptance"]).logs[0], /no Acceptance/);
  assert.ok(tiered().profile, "positive control: the row without any of them gets the profile");
});

test("the claimer's tier reads the claimed row; a row it cannot read gets the ordinary profile", () => {
  const claimed = { row: 4999, branch: "b", worktree: "w", launchDir: "l" };
  const labelled = spawnClaimer({ readRow: () => ({ labels: ROW.labels, body: BODY }), switchPath: ON });
  assert.equal(labelled.tier?.(claimed)?.model, HAIKU_MODEL_ID);
  const plain = spawnClaimer({ readRow: () => ({ labels: ["ready"], body: BODY }), switchPath: ON });
  assert.equal(plain.tier?.(claimed), null);
  const unreadable = spawnClaimer({ readRow: () => { throw new Error("gh: HTTP 502"); }, switchPath: ON });
  assert.equal(unreadable.tier?.(claimed), null);
  // 2026-12-06: an `agent:` label names the PRODUCT, and replaces the Haiku trial: the labelled row is routed by that name or not at all.
  const opencode = spawnClaimer({ readRow: () => ({ labels: ["ready", "agent:opencode/ai-server/qwen4-35b-a3b"], body: BODY }), switchPath: ON });
  assert.deepEqual([opencode.tier?.(claimed)?.kind, opencode.tier?.(claimed)?.model], ["opencode", "ai-server/qwen4-35b-a3b"]);
  // The row ALSO carries `tier:haiku` with the switch ON, so this assertion can fail: were an agent label
  // ever ignored, the Haiku trial would hand back its profile and this line would catch it (PR review nit, 2026-12-06).
  const refusedAgent = spawnClaimer({ readRow: () => ({ labels: ["ready", "agent:opencode", HAIKU_TIER_LABEL], body: BODY }), switchPath: ON });
  assert.equal(refusedAgent.tier?.(claimed), null, "a label with no model gets the ordinary profile -- and never the Haiku one beside it, though the row carries tier:haiku and the switch is on");
});

// --- the report

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 9, 10);
const REPO = "a11ign/agent-org";

type Fixture = { number: number; haiku: boolean; closedAt: number; rejections?: number; compactions?: number; bulk?: boolean; oversize?: boolean; merged?: boolean };

/** What `gh issue list --json closedByPullRequestsReferences` returns for a pull request's repository: `{id, name, owner: {id, login}}`, with NO `nameWithOwner` (agent-org#530). */
const ghRepository = (repo: string) => { const [login, name] = repo.split("/"); return { id: "R_kgDOfixture", name, owner: { id: "O_kgDOfixture", login } }; };
const ghIssue = (row: Fixture) => ({ number: row.number, labels: row.haiku ? [{ name: HAIKU_TIER_LABEL }] : [{ name: "ready" }], closedAt: new Date(row.closedAt).toISOString(),
  closedByPullRequestsReferences: [{ number: row.number, repository: ghRepository(REPO) }] });

/** Every fixture row goes through `closedRowOf` on the shape `gh` really returns, so the whole suite reads a pull request's repository as the live report does. */
const closedRow = (row: Fixture) => closedRowOf(ghIssue(row));

/** `count` rows of one tier, closed an hour apart from T0, taking `tweak` to differ from the baseline. */
function rows(haiku: boolean, count: number, tweak: (i: number) => Partial<Fixture> = () => ({})): Fixture[] {
  return Array.from({ length: count }, (_, i) => ({ number: (haiku ? 1000 : 2000) + i, haiku, closedAt: T0 + (i + 1) * HOUR, ...tweak(i) }));
}

function verdictsOf(all: Fixture[], now = T0 + 100 * HOUR) {
  const evts = repriceEvents(all.flatMap(events) as unknown as TraceEvent[]);
  const lines = reportLines({ closed: all.map(closedRow), events: evts, now });
  const measured = all.map((row) => measuresOf(closedRow(row), evts));
  const haiku: RowMeasures[] = measured.filter((m) => m.haiku);
  const other: RowMeasures[] = measured.filter((m) => !m.haiku);
  const verdicts = stopRule({ haiku, other, closedInWindow: haiku.length, started: firstHaikuStart(all.filter((r) => r.haiku).map(closedRow), evts), now });
  return { lines, tripped: verdicts.filter((v) => v.tripped === true).map((v) => v.id), unreadable: verdicts.filter((v) => v.tripped === null).map((v) => v.id) };
}

/** One closed row and the store events it leaves: its turns (priced by model), compactions, and its pull request's reviews and merge. */
function events(row: Fixture) {
  const model = row.haiku ? HAIKU_MODEL_ID : "claude-sonnet-5-5";
  const turn = (i: number, tokens = { input: 1000, output: 100, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }) =>
    ({ id: `t${row.number}-${i}`, kind: "turn", source: "transcript", at: T0 + row.number + i, session: `worker-${row.number}`, row: row.number, pr: null, repo: null, model, tokens });
  const big = (input: number) => turn(2, { input, output: 1, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 });
  // `bulk` is a turn as large as a Haiku prompt may be (priced by the model, so it is dear on Sonnet and still cheap on Haiku); `oversize` is one a token past the ceiling.
  const turns = [turn(0), turn(1), ...(row.oversize ? [big(HAIKU_PROMPT_CEILING_TOKENS + 1)] : []), ...(row.bulk ? [big(HAIKU_PROMPT_CEILING_TOKENS - 1000)] : [])];
  const compactions = Array.from({ length: row.compactions ?? 0 }, (_, i) => ({ id: `c${row.number}-${i}`, kind: "compaction", source: "transcript", at: T0 + i, session: `worker-${row.number}`, row: row.number, pr: null, repo: null }));
  const github = (kind: string, key: string, extra = {}) => ({ id: `gh:${REPO}#${row.number}:${kind}:${key}`, kind, source: "github", at: T0, session: "github", row: null, pr: row.number, repo: null, ...extra });
  const reviews = Array.from({ length: row.rejections ?? 0 }, (_, i) => github("reviewed", String(i), { state: "CHANGES_REQUESTED" }));
  return [...turns, ...compactions, ...reviews, ...(row.merged === false ? [] : [github("merged", "m")])];
}

const BASELINE = [...rows(true, MIN_RATE_ROWS), ...rows(false, MIN_RATE_ROWS)];

test("the baseline fixture (eight rows a side, nothing wrong) trips no condition and reads every one", () => {
  const got = verdictsOf(BASELINE);
  assert.deepEqual(got.tripped, []);
  assert.deepEqual(got.unreadable, []);
  assert.equal(median([3, 1, 2]), 2);
  assert.ok(got.lines.some((line) => /first-pass merge: 100% \(n=8\)/.test(line)));
});

test("each of (a) to (e) is tripped by a fixture that trips exactly that one", () => {
  const tweakHaiku = (tweak: (i: number) => Partial<Fixture>) => [...rows(true, MIN_RATE_ROWS, tweak), ...rows(false, MIN_RATE_ROWS)];
  // (a) 4 of 8 Haiku rows need a rework: 50% against 100% is 50 points; one rejection each keeps (b) at 0.5, which is not above 0.5.
  assert.deepEqual(verdictsOf(tweakHaiku((i) => ({ rejections: i < 4 ? 1 : 0 }))).tripped, ["a"]);
  // (b) every Haiku row is rejected once and the others never: 1.0 above the others' 0, with the rate fixture below the minimum so (a) cannot decide.
  const fewHaiku = [...rows(true, 4, () => ({ rejections: 1 })), ...rows(false, 4)];
  assert.deepEqual(verdictsOf(fewHaiku).tripped, ["b"]);
  // (c) one Haiku worker compacting 11 times; and separately one turn recorded above the prompt ceiling.
  assert.deepEqual(verdictsOf(tweakHaiku((i) => ({ compactions: i === 0 ? 11 : 0 }))).tripped, ["c"]);
  assert.deepEqual(verdictsOf(tweakHaiku((i) => ({ oversize: i === 0 }))).tripped, ["c"]);
  // (d) no saving: every Haiku row spends a prompt-ceiling turn the Sonnet rows do not, so its cost is not 40% below.
  assert.deepEqual(verdictsOf(tweakHaiku(() => ({ bulk: true }))).tripped, ["d"]);
  // (e) three Haiku rows closed, and the 72 hours have run.
  const few = [...rows(true, 3), ...rows(false, MIN_RATE_ROWS)];
  assert.deepEqual(verdictsOf(few).tripped, ["e"]);
});

test("controls on the controls: ten compactions is not past the line, and (e) waits for the window", () => {
  const ten = [...rows(true, MIN_RATE_ROWS, (i) => ({ compactions: i === 0 ? 10 : 0 })), ...rows(false, MIN_RATE_ROWS)];
  assert.deepEqual(verdictsOf(ten).tripped, []);
  const few = [...rows(true, 3), ...rows(false, MIN_RATE_ROWS)];
  const early = verdictsOf(few, T0 + 10 * HOUR);
  assert.deepEqual(early.tripped, [], "inside the 72 hours (e) decides nothing");
  assert.ok(early.unreadable.includes("e"));
});

test("a rate over fewer than eight rows says n=<k>, not a rate, and decides nothing", () => {
  const small = [...rows(true, 3), ...rows(false, 3)];
  const got = verdictsOf(small);
  assert.ok(got.lines.some((line) => /first-pass merge: n=3, not a rate/.test(line)), got.lines.join("\n"));
  assert.ok(got.unreadable.includes("a"));
  assert.ok(!got.tripped.includes("a"));
  const summary = summarise([]);
  assert.equal(summary.firstPassRate, null);
});

test("the report separates the tiers: Haiku rows in one block, the rest closed in the same window in another, and rows closed before the first worker are left out", () => {
  const before = { number: 3000, haiku: false, closedAt: T0 - HOUR };
  const lines = verdictsOf([...BASELINE, before]).lines;
  const otherBlock = lines.slice(lines.indexOf("other rows closed in the same window:"));
  assert.match(lines.join("\n"), /tier:haiku rows:\n {2}n=8 closed/);
  assert.match(otherBlock[1], /n=8 closed/, "the row closed before the window must not count");
  assert.equal(firstHaikuStart([], []), null);
});

test("a closing pull request's repo is built from owner.login and name, the shape gh returns, so its store events are found (agent-org#530)", () => {
  const row = closedRowOf(ghIssue({ number: 1000, haiku: true, closedAt: T0 + HOUR }));
  assert.deepEqual(row.pr, { repo: REPO, number: 1000 });
  assert.equal(row.haiku, true);
  assert.equal(measuresOf(row, repriceEvents(events({ number: 1000, haiku: true, closedAt: T0 + HOUR }) as unknown as TraceEvent[])).merged, true);
  // the negative control: the bare name `gh` also returns is not the repo the store's event ids carry, and finds no merge.
  const bare = measuresOf({ ...row, pr: { repo: "agent-org", number: 1000 } }, repriceEvents(events({ number: 1000, haiku: true, closedAt: T0 + HOUR }) as unknown as TraceEvent[]));
  assert.equal(bare.merged, false);
});

test("closedRowOf still takes a nameWithOwner where one is given, takes no pull request as none, and refuses a repository it cannot read rather than matching nothing", () => {
  const withOwner = { number: 7, closedAt: new Date(T0).toISOString(), closedByPullRequestsReferences: [{ number: 70, repository: { nameWithOwner: "a11ign/lab", name: "lab" } }] };
  assert.deepEqual(closedRowOf(withOwner).pr, { repo: "a11ign/lab", number: 70 });
  assert.equal(closedRowOf({ number: 8, closedAt: new Date(T0).toISOString() }).pr, null);
  assert.throws(() => closedRowOf({ ...withOwner, closedByPullRequestsReferences: [{ number: 70, repository: { name: "lab" } }] }), /#7: .*no repository.*keys: name/);
});

// --- the read of the closed rows (agent-org#707, #5076)
// Since A11-160 (step 8) these cases run on the fake code host's rows: `readClosedRows` asks the code host for the closed rows of a window (`readRowsSince`) and KEEPS those whose own `closedAt` falls inside it. What the caller
// ASKS (the connection, the order, the window, the pages it may walk) is read off the operation's request; how the GitHub plugin pages that connection and refuses a window longer than its pages is held beside the operation
// (`plugins/github/rows/trace-rows.test.ts`, moved from this file).

afterEach(() => forgetActivation());

/** The fake code host in place, holding `all` as CLOSED rows (`closedAt`, and the labels a Haiku row carries); `asked` is every request the closed-row read made of it. */
function closedWorld(all: { number: number; haiku: boolean; closedAt: number }[]) {
  const host = createFakeCodeHost();
  const watched = watchedRows(host);
  // The fake lists a window by a row's creation time; every row here is created inside the window, so only `closedAt` decides what the report keeps.
  const createdAt = new Date(T0 + 50 * HOUR).toISOString();
  for (const row of all) {
    host.rowsWorld.rows.set(row.number, fakeRow(host.rowsWorld, row.number, { state: "CLOSED", labels: [row.haiku ? HAIKU_TIER_LABEL : "ready"], createdAt, closedAt: new Date(row.closedAt).toISOString() }));
  }
  substituteCodeHost(watched.host);
  return { world: host.rowsWorld, asked: () => watched.calls.filter((call) => call.op === "readRowsSince").map((call) => call.request.ask) };
}

const EARLY = 10;
/** Row #10 was opened long ago and closed five hours into the window; #20 was closed ten hours BEFORE it; 350 newer rows were all closed inside it. */
const GITHUB = [
  { number: EARLY, haiku: true, closedAt: T0 + 5 * HOUR },
  { number: 20, haiku: false, closedAt: T0 - 10 * HOUR },
  ...Array.from({ length: 350 }, (_, i) => ({ number: 5000 + i, haiku: false, closedAt: T0 + (i % 40) * HOUR })),
];

test("a row closed inside the window is read however long ago it was opened, one closed before it is not, and the report counts the one it read (agent-org#707)", () => {
  const { asked } = closedWorld(GITHUB);
  const rowsRead = readClosedRows(T0, T0 + 100 * HOUR);
  assert.ok(rowsRead.some((row) => row.number === EARLY), "#10 closed in the window must be read");
  assert.ok(!rowsRead.some((row) => row.number === 20), "a row closed before the window is not read");
  assert.equal(rowsRead.length, 351);
  assert.equal(rowsRead.find((row) => row.number === EARLY)?.haiku, true, "the row keeps the tier label it carries");
  // The window is read as a connection of the rows UPDATED since it opened (not the newest CREATED, which never reaches #10) and the read may walk the ten pages `CLOSED_ROWS_LIMIT` is.
  assert.equal(asked().length, 1, "one read of the code host");
  assert.deepEqual([asked()[0].kind, asked()[0].states, asked()[0].orderBy, asked()[0].repo, asked()[0].since, asked()[0].maxPages],
    ["issues", ["CLOSED"], "UPDATED_AT", REPO_OF_TRACKER, new Date(T0).toISOString(), CLOSED_ROWS_LIMIT / 100]);
  const evts = repriceEvents(events({ number: EARLY, haiku: true, closedAt: T0 + 5 * HOUR }) as unknown as TraceEvent[]);
  const lines = reportLines({ closed: rowsRead, events: evts, now: T0 + 100 * HOUR });
  assert.match(lines[lines.indexOf(`${HAIKU_TIER_LABEL} rows:`) + 1], /n=1 closed /, "the Haiku row read is the report's one");
});

test("the read selects by closing time, not by update time: a row UPDATED in the window but closed outside it is not read, and the ends are read to the second", () => {
  const { asked } = closedWorld([
    { number: 1, haiku: false, closedAt: T0 - 10 * HOUR }, // closed before the window, commented on inside it
    { number: 2, haiku: false, closedAt: T0 + 2000 },      // inside: after the second `from` falls in
    { number: 3, haiku: false, closedAt: T0 + HOUR },      // inside: the same second as `to`
    { number: 4, haiku: false, closedAt: T0 + HOUR + 1000 }, // after `to`
    { number: 5, haiku: false, closedAt: T0 + 500 },       // before the second `from` falls in
  ]);
  const read = readClosedRows(T0 + 1500, T0 + HOUR + 999);
  assert.deepEqual(read.map((row) => row.number).sort(), [2, 3]);
  assert.deepEqual([asked()[0].kind, asked()[0].states, asked()[0].orderBy, asked()[0].repo, asked()[0].label], ["issues", ["CLOSED"], "UPDATED_AT", REPO_OF_TRACKER, undefined]);
  assert.equal(asked()[0].since, new Date(T0 + 1000).toISOString(), "the window opens at the second `from` falls in");
});

test("the window opens at the earliest Haiku-model turn the store holds, never a Sonnet turn or another kind of event", () => {
  const turn = (id: string, at: number, model: string) => ({ id, kind: "turn", source: "transcript", at, session: "s", row: 1, pr: null, repo: null, model });
  const held = [turn("a", T0 + 3 * HOUR, HAIKU_MODEL_ID), turn("b", T0 + HOUR, HAIKU_MODEL_ID), turn("c", T0, "claude-sonnet-5-5"), { ...turn("d", T0 - HOUR, HAIKU_MODEL_ID), kind: "compaction" }];
  assert.equal(windowStartOf(held as unknown as TraceEvent[]), T0 + HOUR);
  assert.equal(windowStartOf([held[2]] as unknown as TraceEvent[]), null);
  assert.equal(windowStartOf([]), null);
});

test("a window the code host refuses as longer than its pages THROWS, never a count short by the rows it left behind; one that fits is read whole", () => {
  const { world } = closedWorld([{ number: 1, haiku: false, closedAt: T0 + HOUR }]);
  world.failures.set("readRowsSince", new WindowCutShort("the issues of a11ign/agent-org since the window: more than 1000 rows, so the window may be cut short"));
  assert.throws(() => readClosedRows(T0, T0 + 10 * HOUR), /may be cut short/);
  world.failures.clear();
  assert.deepEqual(readClosedRows(T0, T0 + 10 * HOUR).map((row) => row.number), [1], "control: the same world, unrefused, is read whole");
});

