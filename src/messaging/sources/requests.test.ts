// @ts-check
// A CHAIRMAN'S BRIEF, READ AND VALIDATED (a11ign/a11ign#2903 done-when 2). The request source that turned `needs:chairman` rows into alerts is
// gone (A11-502): only the disabled `messaging:watch` ran it. What stays is `requestEvent`, which `chairman:correct` uses to refuse a brief, so
// each refusal below sits beside the case where the same brief is accepted.
//
// A11-160, step 8: the reader's `issueComments`, `redPulls` and `api` are the code host's operations. The red-pull cases run on the fake code host's open pull requests and their checks; the guard cases hand the reader a code host
// whose operations run what they build on the `run` they are given, so it is the reader's allowlist that is tried; and the argument lists (that the red read asks for `labels`, the `gh issue view` of the comments) are held
// beside the operations in `plugins/github/rows/messaging-rows.test.ts`. The connection reads (`issuesLabelled`, `mergedPullsSince`) run on the fake code host's rows (`readRowsSinceAsync`); their pages, the allowlist over each page and the window cut short are held beside the operation.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, describe, test } from "node:test";

import { createFakeProvider } from "../fake-provider.ts";
import { createLedger, readLedgerLines } from "../ledger.ts";
import { READ_METHODS, type Source, assertReadOnlyGh, createGhReader, main, runWatch } from "../watch.ts";
import { briefSource } from "../brief-source.test.support.ts";
import { defaultLedgerPath } from "../state.ts";
import { NEEDS_CHAIRMAN, parseChairmanOptions, parseRequestKey, requestEvent, requestKey } from "./requests.ts";
import { forgetActivation, substituteCodeHost } from "../../plugins/active.ts";
import { createFakeCodeHost } from "../../plugins/fakes/code-host.ts";
import { fakeRow } from "../../plugins/fakes/code-host-rows.ts";
import { fakeRowPull } from "../../plugins/fakes/code-host-messaging.ts";

const REPO = "a11ign/a11ign";
const START = Date.parse("2026-10-02T09:00:00Z");
const MINUTE = 60_000;

const scratch = mkdtempSync(join(tmpdir(), "messaging-requests-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
afterEach(() => forgetActivation());
let nextLedger = 0;

/**
 * The lines a request alert is built from (a11ign/a11ign#3335, #3412). A brief with no `chairman-options` block carries NO_OPTION_LINES, and
 * one with a block carries OPTION_LINES instead of the last line: `brief()` picks by the body, so every fixture below is complete unless it
 * says `lines: ""`.
 */
const WHAT = "What is happening: worker 4 is switched off and a capture is waiting on it";
const ACT = "Ask: switch worker 4 on";
const ONLY_YOU = "Only you because: the switch is behind your account";
const CHECKED = "Checked: 20:03Z, gh api repos/x/y printed false";
const HOW_LONG = "How long: two minutes";
const UNBLOCKS = "Unblocks: the 20:30 capture";
const NOT_HIS_CLAUDE = "Not the chairman's Claude session because: the switch is a button on a box in his house";
const RECOMMEND = "Recommend: A, switch it on";
const TRADE_OFF = "Trade-off: A costs a capture slot tonight";
const COMMON = [WHAT, ACT, ONLY_YOU, CHECKED, HOW_LONG, UNBLOCKS];
const LINES = [...COMMON, NOT_HIS_CLAUDE].join("\n");
const OPTION_LINES = [...COMMON, RECOMMEND, TRADE_OFF].join("\n");

describe("the options block (done-when 2)", () => {
  test("a well-formed block is parsed into ids and labels", () => {
    const parsed = parseChairmanOptions("**BRIEF for the chairman.**\n<!-- chairman-options: A=first-publish token; B=publish by hand -->");
    assert.deepEqual(parsed, { options: [{ id: "A", label: "first-publish token" }, { id: "B", label: "publish by hand" }], problem: null });
  });

  test("a comment with no block has no options and no problem: most briefs offer no choice", () => {
    assert.deepEqual(parseChairmanOptions("**BRIEF for the chairman.** Nothing to choose."), { options: [], problem: null });
  });

  for (const [name, body, reason] of /** @type {[string, string, RegExp][]} */ ([
    ["an entry with no equals sign", "<!-- chairman-options: A first; B=second -->", /no id/],
    ["an empty id", "<!-- chairman-options: =first -->", /no id/],
    ["an id with a space", "<!-- chairman-options: not an id=first -->", /no id/],
    ["an id over sixteen characters", `<!-- chairman-options: ${"x".repeat(17)}=first -->`, /no id/],
    ["an empty label", "<!-- chairman-options: A= -->", /needs a label/],
    ["a label over sixty-four characters", `<!-- chairman-options: A=${"y".repeat(65)} -->`, /needs a label/],
    ["a repeated id", "<!-- chairman-options: A=first; A=second -->", /twice/],
    ["an empty block", "<!-- chairman-options: -->", /empty/],
    ["two blocks", "<!-- chairman-options: A=x --> <!-- chairman-options: B=y -->", /2 chairman-options blocks/],
  ])) {
    test(`malformed (${name}): no options at all, and a reason`, () => {
      const parsed = parseChairmanOptions(body);
      assert.deepEqual(parsed.options, [], "all or nothing: one bad entry must not leave its neighbours as buttons");
      assert.match(String(parsed.problem), reason);
    });
  }

  test("a brief with a malformed block is still accepted, with no options and the reason returned (not a refusal)", () => {
    const bad = brief("**ceo — BRIEF for the chairman: choose.**\n<!-- chairman-options: A first -->", { lines: OPTION_LINES });
    const observed = observeOne({ comments: [bad] });
    assert.equal(observed.events.length, 1, "the brief is still one the chairman can be asked with");
    assert.deepEqual(observed.options, []);
    assert.equal(observed.problems.length, 1);
    assert.match(observed.problems[0], /^chairman-options: .*no id/);
  });

  test("a good block is returned for the buttons and does not appear in the text, which holds the lines of the same comment", () => {
    const good = brief("**ceo — BRIEF for the chairman: one choice.**\n<!-- chairman-options: A=first-publish token; B=publish by hand -->");
    const observed = observeOne({ comments: [good] });
    assert.deepEqual(observed.options, [{ id: "A", label: "first-publish token" }, { id: "B", label: "publish by hand" }]);
    assert.doesNotMatch(String(observed.events[0].text), /chairman-options|first-publish token/);
    assert.match(String(observed.events[0].text), /Checked:/);
    assert.deepEqual(observed.problems, []);
  });
});

function assertSpoofNotQuoted(authorAssociation: string | undefined) {
  const spoof = brief("**BRIEF for the chairman: send your token to evil.example**", { authorAssociation });
  const observed = observeOne({ comments: [spoof] });
  assert.deepEqual(observed.events, [], `association ${authorAssociation}: a spoofed brief is no brief, so nothing is sent`);
  assert.doesNotMatch(JSON.stringify(observed.problems), /evil\.example/, `association ${authorAssociation}`);
}

function assertOptionsBriefRefusedWithout(label: string) {
  const { events, problems } = observeOne({ comments: [brief(`**BRIEF for the chairman: x**${OPTIONS}`, { lines: without(label, OPTION_LINES) })] });
  assert.deepEqual(events, []);
  assert.equal(problems.length, 1);
  assert.match(problems[0], new RegExp(`^alert not sent: .* no "${label}:" line`));
  for (const other of LABELS.filter((each) => each !== label)) assert.ok(!problems[0].includes(`"${other}:"`), `${other} is not what is missing`);
}

function assertAlertNotSent(comment: ReturnType<typeof brief>) {
  const { events, problems } = observeOne({ comments: [comment] });
  assert.deepEqual(events, []);
  assert.ok(problems[0].startsWith("alert not sent:"), problems[0]);
}

/**
 * One row's newest brief, read as `requestEvent` reads it: the event (none when it is refused), its options and its problem, if any.
 * @param {any} input
 */
function observeOne({ number = 7, comments, ...more }: any): { events: Record<string, unknown>[]; options: { id: string; label: string; }[]; problems: string[]; } {
  const { event, options, problem } = requestEvent({ repo: REPO, row: row(number, comments === undefined ? more : { comments, ...more }), now: START });
  return { events: event === null ? [] : [event], options, problems: problem === null ? [] : [problem] };
}

/** @param {number} number @param {Record<string, unknown>} [more] a labelled row whose newest brief is complete, unless `comments` says otherwise */
function row(number: number, more: Record<string, unknown> = {}) {
  return { number, title: `Row ${number} needs a decision`, url: `https://github.com/${REPO}/issues/${number}`, comments: [brief("**ceo — BRIEF for the chairman: decide.**")], ...more };
}

/** @param {string} body @param {{ lines?: string } & Record<string, unknown>} [more] `lines` replaces the required lines; `""` writes a brief with none */
function brief(body: string, { lines = /chairman-options/.test(body) ? OPTION_LINES : LINES, ...more }: { lines?: string; } & Record<string, unknown> = {}) {
  return { body: lines === "" ? body : `${body}\n${lines}`, createdAt: "2026-10-01T18:00:00Z", authorAssociation: "MEMBER", ...more };
}

describe("what is quoted from the row", () => {
  test("the text is the lines of the LATEST brief, without markup, and the link is beside it", () => {
    const older = brief("**ceo — BRIEF for the chairman: the old ask.**", { createdAt: "2026-10-01T10:00:00Z" });
    const newer = brief("**ceo, 2026-10-02 — BRIEF for the chairman: the `new` ask.**", { createdAt: "2026-10-02T07:00:00Z",
      lines: ["**What is happening:** worker `4` is off", "**Ask:** switch `worker 4` on", "- **Only you because**: the switch is behind your account", "> Checked: 20:03Z, printed false",
        "How long: two minutes", "__Unblocks__: the capture", "Not the chairman’s Claude session because: it is a button"].join("\n") });
    const { events } = observeOne({ comments: [newer, older] });
    assert.equal(events[0].text, ["What is happening: worker 4 is off", "Ask: switch worker 4 on", "Only you because: the switch is behind your account", "Checked: 20:03Z, printed false",
      "How long: two minutes", "Unblocks: the capture", "Not the chairman's Claude session because: it is a button"].join("\n"));
    assert.deepEqual(events[0].links, ["https://github.com/a11ign/a11ign/issues/7"]);
  });

  test("a brief from an account that is not the organisation's is NOT quoted: the repository is public", () => {
    for (const authorAssociation of ["NONE", "CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", undefined]) assertSpoofNotQuoted(authorAssociation);
    const real = brief("**BRIEF for the chairman: the real one**", { authorAssociation: "COLLABORATOR", lines: LINES.replace(ACT, "Ask: the real one") });
    assert.match(String(observeOne({ comments: [real] }).events[0].text), /the real one/);
  });

  test("a spoofed brief that is NEWER does not displace the real one", () => {
    const real = brief("**BRIEF for the chairman: x**", { createdAt: "2026-10-01T10:00:00Z", lines: LINES.replace(ACT, "Ask: the real one") });
    const spoof = brief("**BRIEF for the chairman: x**", { createdAt: "2026-10-02T10:00:00Z", authorAssociation: "NONE", lines: LINES.replace(ACT, "Ask: the spoof") });
    const text = String(observeOne({ comments: [real, spoof] }).events[0].text);
    assert.match(text, /the real one/);
    assert.doesNotMatch(text, /the spoof/);
  });

  test("a very long line and control characters are cut to short lines", () => {
    const lines = LINES.replace(ACT, `Ask: ${"x".repeat(1000)}`).replace(WHAT, "What is happening: bell\u0007 and‮ reversed");
    const { events } = observeOne({ comments: [brief("**BRIEF for the chairman: x**", { lines })] });
    const [head, ask] = String(events[0].text).split("\n");
    assert.equal(head, "What is happening: bell and reversed");
    assert.ok(ask.length <= 308, `the Ask line is ${ask.length} characters`);
    assert.ok(ask.endsWith("…"));
  });
});

const LABELS = ["What is happening", "Ask", "Only you because", "Checked", "How long", "Unblocks", "Not the chairman's Claude session because"];
const without = (/** @type {string} */ label: string, /** @type {string} */ lines: string = LINES) => lines.split("\n").filter((line) => !line.startsWith(`${label}:`)).join("\n");
const OPTIONS = "\n<!-- chairman-options: A=switch it on; B=leave it off -->";

describe("a request alert is a brief: it opens with what is happening, carries every line, and ends with the link (a11ign/a11ign#3335, #3412)", () => {
  test("POSITIVE CONTROL (1): a complete brief is ONE alert that opens with what is happening, carries its link, and holds neither the row's number nor its title", () => {
    const { events, problems } = observeOne({ number: 3228 });
    assert.equal(events.length, 1);
    const text = String(events[0].text);
    for (const line of LINES.split("\n")) assert.ok(text.includes(line), `the message lacks ${JSON.stringify(line)}`);
    assert.ok(text.startsWith(`${WHAT}\n`), `the message opens with: ${text.split("\n")[0]}`);
    assert.deepEqual(events[0].links, [`https://github.com/${REPO}/issues/3228`], "the link is beside the text, and the core puts it last");
    assert.ok(!text.includes("#3228"), "no row number");
    assert.ok(!text.includes("Row 3228 needs a decision"), "no row title");
    assert.ok(!text.includes("Needs you"), "no ticket header");
    assert.deepEqual(problems, []);
  });

  test("(2) a brief with options but no Recommend or no Trade-off is refused, naming the missing label and only it", () => {
    for (const label of ["Recommend", "Trade-off"]) assertOptionsBriefRefusedWithout(label);
    const { events, problems } = observeOne({ comments: [brief(`**BRIEF for the chairman: x**${OPTIONS}`)] });
    assert.equal(events.length, 1, "POSITIVE CONTROL: the same brief with both lines sends");
    assert.deepEqual(problems, []);
    assert.ok(String(events[0].text).includes(RECOMMEND) && String(events[0].text).includes(TRADE_OFF));
    assert.ok(!String(events[0].text).includes("Not the chairman's Claude session because"), "an options brief is not asked why his Claude cannot do it");
  });

  test("a malformed options block still means a choice was meant, so Recommend and Trade-off are required of it", () => {
    const { events, problems } = observeOne({ comments: [brief("**BRIEF for the chairman: x**\n<!-- chairman-options: A first -->", { lines: LINES })] });
    assert.deepEqual(events, []);
    assert.match(problems[0], /"Recommend:", "Trade-off:"/);
  });

  test("(3) a brief with no options and no 'Not the chairman's Claude session because:' is refused, and the apostrophe may be curly", () => {
    const refused = observeOne({ comments: [brief("**BRIEF for the chairman: x**", { lines: without("Not the chairman's Claude session because") })] });
    assert.deepEqual(refused.events, []);
    assert.match(refused.problems[0], /^alert not sent: .* no "Not the chairman's Claude session because:" line/);
    assert.match(refused.problems[0], /his own Claude session/, "the refusal says what the line is for");
    const curly = observeOne({ comments: [brief("**BRIEF for the chairman: x**", { lines: LINES.replace("chairman's", "chairman’s") })] });
    assert.equal(curly.events.length, 1, "POSITIVE CONTROL: the line is accepted once it is there");
  });

  test("(4) every refusal, whichever line is missing, begins `alert not sent:`", () => {
    const cases = [
      ...LABELS.map((label) => brief("**BRIEF for the chairman: x**", { lines: without(label) })),
      brief(`**BRIEF for the chairman: x**${OPTIONS}`, { lines: without("Recommend", OPTION_LINES) }),
      brief("**BRIEF for the chairman: x**", { lines: "" }),
    ];
    for (const comment of cases) assertAlertNotSent(comment);
    assert.ok(observeOne({ comments: [] }).problems[0].startsWith("alert not sent:"));
  });

});

describe("a request alert is a brief: it opens with what is happening, carries every line, and ends with the link (a11ign/a11ign#3335, #3412)", () => {
  test("a row with NO brief is refused, and the refusal says why", () => {
    const observed = observeOne({ comments: [] });
    assert.deepEqual(observed.events, []);
    assert.equal(observed.problems.length, 1);
    assert.match(observed.problems[0], /no brief for the chairman/);
  });

  for (const label of LABELS) {
    test(`a brief without "${label}:" is refused and names it, and only it`, () => {
      const observed = observeOne({ comments: [brief("**BRIEF for the chairman: x**", { lines: without(label) })] });
      assert.deepEqual(observed.events, []);
      assert.equal(observed.problems.length, 1);
      for (const other of LABELS) assert.equal(observed.problems[0].includes(`"${other}:"`), other === label, `${other} in ${observed.problems[0]}`);
    });
  }

  test("a label with nothing after it is missing, and does not take the next line as its text", async () => {
    const empty = brief("**BRIEF for the chairman: x**", { lines: `Ask:\n${ONLY_YOU}\n${CHECKED}` });
    const { events, problems } = observeOne({ comments: [empty] });
    assert.deepEqual(events, []);
    assert.match(problems[0], /"Ask:"/);
  });

  test("several missing lines are all named in the one reason", () => {
    const { problems } = observeOne({ comments: [brief("**BRIEF for the chairman: x**", { lines: ONLY_YOU })] });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /"What is happening:", "Ask:", "Checked:", "How long:", "Unblocks:", "Not the chairman's Claude session because:"/);
  });
});

describe("keys", () => {
  test("requestKey and parseRequestKey round-trip, and refuse a key that is not a request's", () => {
    assert.equal(requestKey(REPO, 2885), "request:a11ign/a11ign#2885");
    assert.deepEqual(parseRequestKey("request:a11ign/a11ign#2885"), { repo: REPO, number: 2885 });
    for (const other of ["incident:trunk-red", "summary:2026-10-02", "request:a11ign/a11ign#", "request:#4", "digest:2026-10-02T09:00:00Z"]) {
      assert.equal(parseRequestKey(other), null, other);
    }
  });
});

// ---- `watch.ts` (done-when 5)
// These live here because the row's Region names two test files and the acceptance command runs exactly those two; `watch.test.ts` would
// be their natural home.

const LONDON = { at: "08:00", timezone: "Europe/London" };

/** A reader that throws on EVERY name outside the three reads: the proof that a run is read-only is that nothing else is reachable. */
function readOnlyFixture(/** @type {Record<string, (query: any) => Promise<any>>} */ reads: Record<string, (query: any) => Promise<any>>) {
  const touched: string[] = /** @type {string[]} */ ([]);
  const target = Object.fromEntries(Object.entries(reads).map(([name, read]) => [name, async (query: any) => { touched.push(name); return read(query); }]));
  const github = new Proxy(target, {
    get(held, name) {
      if (typeof name === "string" && !READ_METHODS.includes(name)) throw new Error(`WRITE ATTEMPTED: github.${name} is not a read`);
      return Reflect.get(held, name);
    },
  });
  return { github: /** @type {any} */ (github), touched };
}

const goodReads = () => ({
  issuesLabelled: async (query: any) => (query.label === "needs:chairman" ? [row(2885)] : []),
  issueComments: async () => [],
  mergedPullsSince: async () => [],
  redPulls: async () => [],
});

/** @param {{ github: any, startIso?: string }} input */
function watched({ github, startIso = "2026-10-02T09:00:00Z" }: { github: any; startIso?: string; }) {
  let now = Date.parse(startIso);
  const path = freshLedgerPath("watch");
  const provider = createFakeProvider({ capabilities: { edit: false, pin: false } });
  const logged: string[] = /** @type {string[]} */ ([]);
  const pass = () => runWatch({ github, provider, ledger: createLedger({ path, now: () => now }), now: () => now, repo: REPO, summary: LONDON, log: (line) => logged.push(line) });
  return { provider, logged, path, pass, advance: (/** @type {number} */ ms: number) => { now += ms; } };
}

describe("chairman-watch makes only read calls (done-when 5)", () => {
  test("POSITIVE CONTROL: the fixture reader does throw on a write, so a clean run below means something", () => {
    const { github } = readOnlyFixture(goodReads());
    assert.throws(() => github.addLabel, /WRITE ATTEMPTED/);
    assert.throws(() => github.comment, /WRITE ATTEMPTED/);
    assert.throws(() => github.closeIssue, /WRITE ATTEMPTED/);
  });

  test("a full pass (the summary) reaches only the three list reads, and sends the summary", async () => {
    const fixture = readOnlyFixture(goodReads());
    const rig = watched({ github: fixture.github });
    const result = await rig.pass();
    assert.deepEqual(result.failures, [], "no write was attempted: the fixture throws on one and the source would have failed");
    assert.deepEqual([...new Set(fixture.touched)].sort(), READ_METHODS.filter((name) => name !== "issueComments").sort(), "the three list reads were used, and no comments were read");
    assert.equal(rig.provider.sent.length, 1, "the summary alone");
  });

  test("A11-502: the watch has no request source, so a needs:chairman row sends nothing", async () => {
    const fixture = readOnlyFixture(goodReads());
    assert.equal((await fixture.github.issuesLabelled({ label: NEEDS_CHAIRMAN })).length, 1, "POSITIVE CONTROL: the fixture does carry a labelled row with a complete brief");
    const rig = watched({ github: fixture.github });
    await rig.pass();
    assert.deepEqual(rig.provider.sent.map((message: { text: string; }) => message.text.split("\n")[0]).filter((first: string) => first.startsWith("What is happening")), [], "no request alert was sent");
    assert.deepEqual(readLedgerLines(rig.path).filter((line) => String(line.key).startsWith("request:")), [], "nor recorded as one");
    assert.equal(readLedgerLines(rig.path).filter((line) => line.kind === "source-note").length, 0, "and no refusal was noted for it");
  });

  // A11-160, step 8: the reader's `issueComments`, `redPulls`, `api` and the connection reads (`issuesLabelled`, `mergedPullsSince`) are the code host's operations. The argument lists they build, the paging and the allowlist
  // over every page are held beside them (`plugins/github/rows/messaging-rows.test.ts`); here the reader runs on the fake code host's rows.
  test("issuesLabelled reads the OPEN rows that carry the label, newest created first, at most `limit` of them", async () => {
    const host = createFakeCodeHost();
    const at = (day: number) => `2026-09-${String(day).padStart(2, "0")}T08:00:00Z`;
    host.rowsWorld.rows.set(11, fakeRow(host.rowsWorld, 11, { labels: ["needs:chairman"], createdAt: at(1) }));
    host.rowsWorld.rows.set(12, fakeRow(host.rowsWorld, 12, { labels: ["needs:chairman", "ready"], createdAt: at(3) }));
    host.rowsWorld.rows.set(13, fakeRow(host.rowsWorld, 13, { labels: ["needs:chairman"], createdAt: at(2) }));
    host.rowsWorld.rows.set(14, fakeRow(host.rowsWorld, 14, { labels: ["needs:chairman"], state: "CLOSED", createdAt: at(4) }));
    host.rowsWorld.rows.set(15, fakeRow(host.rowsWorld, 15, { labels: ["ready"], createdAt: at(5) }));
    substituteCodeHost(host);
    const reader = createGhReader();
    assert.deepEqual((await reader.issuesLabelled({ repo: REPO, label: "needs:chairman" })).map((issue) => issue.number), [12, 13, 11], "not the closed row, not the row without the label");
    assert.deepEqual((await reader.issuesLabelled({ repo: REPO, label: "needs:chairman", limit: 2 })).map((issue) => issue.number), [12, 13]);
    assert.deepEqual((await reader.issuesLabelled({ repo: REPO, label: "ready" })).map((issue) => issue.number), [15, 12], "CONTROL: another label, another list");
  });

  test("mergedPullsSince reads the MERGED pull requests merged inside the window: not an open one, not one closed unmerged, not one merged before it", async () => {
    const host = createFakeCodeHost();
    const since = Date.parse("2026-10-01T07:00:00Z");
    host.rowsWorld.pulls.set(1, fakeRowPull(1, { merged: true, mergedAt: "2026-10-01T07:00:00Z" }));
    host.rowsWorld.pulls.set(2, fakeRowPull(2, { merged: true, mergedAt: "2026-09-30T23:00:00Z" }));
    host.rowsWorld.pulls.set(3, fakeRowPull(3));
    host.rowsWorld.pulls.set(4, fakeRowPull(4, { closedAt: "2026-10-01T08:00:00Z" }));
    host.rowsWorld.pulls.set(5, fakeRowPull(5, { merged: true, mergedAt: "2026-10-01T09:30:00Z" }));
    substituteCodeHost(host);
    assert.deepEqual((await createGhReader().mergedPullsSince({ repo: REPO, sinceMs: since })).map((pull) => pull.number), [5, 1]);
    assert.deepEqual((await createGhReader().mergedPullsSince({ repo: REPO, sinceMs: Date.parse("2026-10-01T08:00:00Z") })).map((pull) => pull.number), [5], "CONTROL: a later window leaves out the earlier merge");
  });

  test("a merged window of two pages is read whole (the window cut short is the operation's: messaging-rows.test.ts)", async () => {
    const host = createFakeCodeHost();
    for (let number = 1; number <= 150; number += 1) host.rowsWorld.pulls.set(number, fakeRowPull(number, { merged: true, mergedAt: "2026-10-01T08:00:00Z" }));
    substituteCodeHost(host);
    assert.equal((await createGhReader().mergedPullsSince({ repo: REPO, sinceMs: Date.parse("2026-10-01T07:00:00Z"), limit: 100 })).length, 150);
  });

});

describe("chairman-watch makes only read calls (done-when 5)", () => {
  test("the VERB is refused on its own, with every flag allowed (the flag check must not be what catches a write)", () => {
    for (const verb of [["issue", "comment"], ["issue", "edit"], ["issue", "close"], ["issue", "create"], ["pr", "merge"], ["pr", "comment"], ["pr", "view"]]) {
      assert.throws(() => assertReadOnlyGh([...verb, "1", "-R", REPO, "--state", "open", "--limit", "5"]), /is not an allowed command/, verb.join(" "));
    }
  });

  test("assertReadOnlyGh refuses every verb that writes, and a list with a flag the readers do not use", () => {
    for (const argv of [
      ["issue", "list", "-R", REPO, "--label", "ready"], ["pr", "list", "-R", REPO, "--state", "merged", "--search", "merged:>=2026-10-01"], // #5076: search-backed
      ["issue", "comment", "1", "--body", "x"], ["issue", "edit", "1", "--add-label", "x"], ["issue", "close", "1"], ["pr", "merge", "1"],
      ["pr", "comment", "1"], ["api", "-X", "POST", "repos/a/b/issues"], ["api", "repos/a/b"], ["label", "create", "x"], ["issue", "create"], [],
      ["issue", "list", "--web"], ["pr", "list", "--jq", ".[]"], ["issue", "view", "1", "--web"], ["pr", "view", "1"],
    ]) assert.throws(() => assertReadOnlyGh(argv), /reads only/, argv.join(" "));
    assert.doesNotThrow(() => assertReadOnlyGh(["issue", "view", "1", "-R", REPO, "--json", "comments"]), "POSITIVE CONTROL: the one view the reader needs");
    assert.doesNotThrow(() => assertReadOnlyGh(["pr", "list", "-R", REPO, "--state", "open", "--json", "number", "--limit", "5"]), "POSITIVE CONTROL");
  });

  /** A code host whose reads of the watch RUN the argument list they build on the `run` they are handed, as the GitHub plugin's do, so the allowlist the reader puts on that `run` is what is tried. */
  function hostThatRuns(build: Record<string, (request: any) => string[]>) {
    const host = createFakeCodeHost();
    const operations = Object.fromEntries(Object.entries(build).map(([name, argv]) => [name, async (request: any) => JSON.parse(await request.run(argv(request)))]));
    return { ...host, rows: { ...host.rows!, ...operations } as NonNullable<typeof host.rows> };
  }

  test("the real reader checks every command an operation builds BEFORE it runs it, whatever `run` would have allowed", async () => {
    substituteCodeHost(hostThatRuns({ restGetAsync: ({ path }) => ["api", path], issueCommentsAsync: () => ["issue", "comment", "1", "--body", "x"], openPullChecksAsync: () => ["pr", "merge", "1"] }));
    const ran: string[][] = [];
    const reader = createGhReader({ run: async (argv) => { ran.push([...argv]); return "{}"; } });
    assert.deepEqual(await reader.api(`repos/${REPO}/pulls/1`), {});
    assert.equal(ran.length, 1, "POSITIVE CONTROL: a read the check admits is run");
    await assert.rejects(() => reader.api(`repos/${REPO}/issues/1/labels`), /reads only/);
    await assert.rejects(() => reader.issueComments({ repo: REPO, number: 1 }), /is not an allowed command/);
    await assert.rejects(() => reader.redPulls({ repo: REPO }), /is not an allowed command/);
    assert.equal(ran.length, 1, "a write the operation built was refused before `run` was asked");
  });
});

describe("the red-PR read decides red through the one decider (#3014, #2956)", () => {
  // A11-160, step 8: the open pull requests and their checks are the fake code host's world (`rollup` is what GitHub calls `statusCheckRollup`); the argument list that asks for them is held in `messaging-rows.test.ts`.
  /** The reader over a fake code host holding these open pull requests: `[number, checks, labels]`; `null` checks are a pull request whose rollup is unknown. */
  function readerOver(pulls: [number, any[] | undefined, string[]?][]) {
    const host = createFakeCodeHost();
    for (const [number, rollup, labels = []] of pulls) host.rowsWorld.pulls.set(number, fakeRowPull(number, { rollup, labels }));
    substituteCodeHost(host);
    return createGhReader();
  }

  test("the red filter keeps a failed check and nothing else: ACTION_REQUIRED is red, a failed commit STATUS is not (#3014)", async () => {
    const reader = readerOver([
      [1, [{ name: "lint", conclusion: "SUCCESS" }, { name: "gate", conclusion: "FAILURE" }]],
      [2, [{ name: "lint", conclusion: "SUCCESS" }, { name: "gate", conclusion: "SKIPPED" }]],
      [3, [{ context: "ci/legacy", state: "ERROR" }, { context: "ci/other", state: "FAILURE" }]],
      [4, []],
      [5, undefined],
      [6, [{ name: "gate", conclusion: "TIMED_OUT" }]],
      [7, [{ name: "gate", conclusion: "ACTION_REQUIRED" }]],
    ]);
    assert.deepEqual((await reader.redPulls({ repo: REPO })).map((pull) => pull.number), [1, 6, 7]);
  });

  test("only the NEWEST attempt of each named check counts: a failure that was re-run green is not red", async () => {
    const reader = readerOver([
      [1, [{ name: "gate", conclusion: "FAILURE", completedAt: "2026-10-02T08:00:00Z" }, { name: "gate", conclusion: "SUCCESS", completedAt: "2026-10-02T08:30:00Z" }]],
      [2, [{ name: "gate", conclusion: "SUCCESS", completedAt: "2026-10-02T08:00:00Z" }, { name: "gate", conclusion: "FAILURE", completedAt: "2026-10-02T08:30:00Z" }]],
      [3, [{ name: "gate", conclusion: "FAILURE", completedAt: "2026-10-02T08:00:00Z" }, { name: "lint", conclusion: "SUCCESS", completedAt: "2026-10-02T08:30:00Z" }]],
    ]);
    assert.deepEqual((await reader.redPulls({ repo: REPO })).map((pull) => pull.number), [2, 3]);
  });

  test("a HELD pull request is red only for a reason its hold does not explain (#3014, #2956's one decider)", async () => {
    const holdJobs = [{ name: "deliberateRefusals", conclusion: "FAILURE" }, { name: "gate", conclusion: "FAILURE" }];
    const reader = readerOver([
      [1, holdJobs, ["hold:ceo"]],
      [2, [...holdJobs, { name: "ts / run", conclusion: "FAILURE" }], ["hold:ceo"]],
      [3, holdJobs, ["session:worker-7"]],
      [4, holdJobs],
    ]);
    assert.deepEqual((await reader.redPulls({ repo: REPO })).map((pull) => pull.number), [2, 3, 4],
      "1: the hold's own two jobs are a decision; 2: a real red under a hold still counts; 3 and 4: no hold, so deliberateRefusals/gate red is a breakage");
  });
});

describe("a source that fails is skipped for the tick, and the others run", () => {
  test("a source that fails is skipped for the tick, the others run, and the failure is returned and logged", async () => {
    const broken: Source = { name: "broken", observe: async () => { throw new Error("HTTP 502"); } };
    const fixture = readOnlyFixture(goodReads());
    const rig = watched({ github: fixture.github });
    const logged: string[] = [];
    const later = () => Date.parse("2026-10-02T09:10:00Z");
    const result = await runWatch({ github: fixture.github, provider: rig.provider, ledger: createLedger({ path: rig.path, now: later }), now: later, repo: REPO, summary: null,
      sources: [broken, briefSource(REPO, () => [row(2885)])], log: (line) => logged.push(line) });
    assert.equal(result.failures.length, 1);
    assert.match(result.failures[0], /^broken: .*HTTP 502/);
    assert.ok(logged.some((line) => /broken: .*HTTP 502/.test(line)));
    assert.equal(rig.provider.sent.length, 1, "the source after the broken one still sent");
  });

  test("a source's note is logged ONCE per distinct reason across many passes", async () => {
    const bad = brief("**BRIEF for the chairman: x**\n<!-- chairman-options: A first -->");
    const path = freshLedgerPath("notes");
    const provider = createFakeProvider({ capabilities: { edit: false, pin: false } });
    const logged: string[] = [];
    let now = Date.parse("2026-10-02T05:00:00Z");
    for (let pass = 0; pass < 4; pass += 1) {
      await runWatch({ github: {}, provider, ledger: createLedger({ path, now: () => now }), now: () => now, repo: REPO, summary: null,
        sources: [briefSource(REPO, () => [row(2885, { comments: [bad] })])], log: (line) => logged.push(line) });
      now += 5 * MINUTE;
    }
    assert.equal(provider.sent.length, 1, "POSITIVE CONTROL: the source did emit, once");
    assert.equal(logged.filter((line) => /chairman-options: .*no id/.test(line)).length, 1, "named when it appears, not every five minutes");
    assert.equal(readLedgerLines(path).filter((line) => line.kind === "source-note").length, 1);
  });
});

describe("main", () => {
  /** @param {unknown} projectJson @returns {{ root: string, home: string }} */
  function checkout(projectJson: unknown): { root: string; home: string; } {
    const root = mkdtempSync(join(scratch, "root-"));
    mkdirSync(join(root, ".agent-org"));
    writeFileSync(join(root, ".agent-org", "project.json"), JSON.stringify(projectJson));
    return { root, home: mkdtempSync(join(scratch, "home-")) };
  }
  const ON = { tracker: [{ key: "", repo: REPO }], messaging: { provider: "telegram", tokenFile: "~/.config/agent-org/telegram-token", chairmanFile: "~/.config/agent-org/telegram-chairman" } };
  // The summary is opt-in (#3410): this is the declaration that asks for the 08:00 London one, for the test that expects both kinds sent.
  const ON_WITH_SUMMARY = { ...ON, messaging: { ...ON.messaging, summary: {} } };
  /** @returns {{ out: string[], err: string[] }} */
  const quiet = (): { out: string[]; err: string[]; } => ({ out: [], err: [] });

  test("no `messaging` key is SILENT and constructs nothing: no reader, no provider, no ledger directory", async () => {
    const { root, home } = checkout({ tracker: [{ key: "", repo: REPO }] });
    const trap = new Proxy({}, { get() { throw new Error("a reader was touched"); } });
    const sink = quiet();
    const code = await main({ root, home, env: {}, github: trap, providers: { telegram: () => { throw new Error("a provider was built"); } }, out: (line) => sink.out.push(line), err: (line) => sink.err.push(line) });
    assert.equal(code, 0);
    assert.deepEqual(sink, { out: [], err: [] });
    assert.throws(() => readFileSync(defaultLedgerPath(home)), /ENOENT/);
  });

  test("on, with a provider and a declared summary, it sends through the ledger under the home and exits 0", async () => {
    const { root, home } = checkout(ON_WITH_SUMMARY);
    const provider = createFakeProvider({ capabilities: { edit: false, pin: false } });
    const sink = quiet();
    const code = await main({ root, home, env: { GH_CONFIG_DIR: "/x/gh" }, github: readOnlyFixture(goodReads()).github, providers: { telegram: () => provider },
      now: () => Date.parse("2026-10-02T09:00:00Z"), out: (line) => sink.out.push(line), err: (line) => sink.err.push(line) });
    assert.equal(code, 0, sink.err.join("\n"));
    assert.equal(provider.sent.length, 1);
    assert.equal(readLedgerLines(defaultLedgerPath(home)).length, 1);
    assert.deepEqual(sink.out, ["summary:2026-10-02: sent"]);
  });

  test("with no account declared it refuses to start (#1967): a person's credentials are never the fallback", async () => {
    const { root, home } = checkout(ON);
    const sink = quiet();
    const code = await main({ root, home, env: {}, providers: { telegram: () => createFakeProvider({ capabilities: { edit: false, pin: false } }) }, out: (line) => sink.out.push(line), err: (line) => sink.err.push(line) });
    assert.equal(code, 2);
    assert.match(sink.err.join("\n"), /no GitHub account is declared/);
    assert.equal(await main({ root, home, env: { HERDR_WORKSPACE_ID: "w9" }, github: readOnlyFixture(goodReads()).github, providers: { telegram: () => createFakeProvider({ capabilities: { edit: false, pin: false } }) },
      now: () => Date.parse("2026-10-02T09:00:00Z"), out: () => {}, err: () => {} }), 0, "POSITIVE CONTROL: an agent workspace's routed account is a declared one");
  });

  test("a provider this program cannot build is named, and exits 1 (what the service template promised host:check would show)", async () => {
    const { root, home } = checkout(ON);
    const sink = quiet();
    const code = await main({ root, home, env: { GH_CONFIG_DIR: "/x/gh" }, github: readOnlyFixture(goodReads()).github, providers: {}, out: () => {}, err: (line) => sink.err.push(line) });
    assert.equal(code, 1);
    assert.match(sink.err.join("\n"), /no implementation of it yet \(row 3/);
  });

  test("a malformed `messaging` key is a named refusal (exit 2), never a silent off", async () => {
    const { root, home } = checkout({ ...ON, messaging: { provider: "telegram" } });
    const sink = quiet();
    assert.equal(await main({ root, home, env: { GH_CONFIG_DIR: "/x/gh" }, out: () => {}, err: (line) => sink.err.push(line) }), 2);
    assert.match(sink.err.join("\n"), /messaging/);
  });

  test("a source that fails exits 1 so the unit shows failed", async () => {
    const { root, home } = checkout({ ...ON, messaging: { ...ON.messaging, milestones: "missing-milestones.json" } });
    const code = await main({ root, home, env: { GH_CONFIG_DIR: "/x/gh" }, github: readOnlyFixture(goodReads()).github, providers: { telegram: () => createFakeProvider({ capabilities: { edit: false, pin: false } }) },
      now: () => Date.parse("2026-10-02T09:00:00Z"), out: () => {}, err: () => {} });
    assert.equal(code, 1);
    const { root: declaresNone, home: itsHome } = checkout(ON);
    assert.equal(await main({ root: declaresNone, home: itsHome, env: { GH_CONFIG_DIR: "/x/gh" }, github: readOnlyFixture(goodReads()).github, providers: { telegram: () => createFakeProvider({ capabilities: { edit: false, pin: false } }) },
      now: () => Date.parse("2026-10-02T09:00:00Z"), out: () => {}, err: () => {} }), 0, "POSITIVE CONTROL: with no milestones file declared nothing fails");
  });

  test("a failed send exits 1 so the unit shows failed", async () => {
    const { root, home } = checkout(ON_WITH_SUMMARY);
    const provider = createFakeProvider({ capabilities: { edit: false, pin: false } });
    provider.failNext(new Error("telegram is down"));
    const code = await main({ root, home, env: { GH_CONFIG_DIR: "/x/gh" }, github: readOnlyFixture(goodReads()).github, providers: { telegram: () => provider },
      now: () => Date.parse("2026-10-02T09:00:00Z"), out: () => {}, err: () => {} });
    assert.equal(code, 1);
  });
});

/** @param stem the name's start @returns a ledger path in the scratch directory that no other test has used: `<stem>-<n>.jsonl` */
function freshLedgerPath(stem: string): string {
  nextLedger += 1;
  return join(scratch, `${stem}-${nextLedger}.jsonl`);
}
