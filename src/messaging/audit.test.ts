// @ts-check
// THE AUDIENCE AUDIT (a11ign/a11ign#4746, row 4 of 5 of #928): an announcement that asks the chairman something, and an ask with no row or record, are ledger incidents.
//
// POSITIVE CONTROLS: every "flagged" has a twin over the same line with the one offending part changed, so a check that never fires turns the first red and one that always
// fires turns the twin red. The last describe drives the REAL core, so the lines the audit reads are the ones the messenger writes and not ones this file imagined; its
// row-less ask's tick is the case that would be a false positive if the audit read an `edited` line. The mutations, both directions, are pasted in the pull request.

import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { MESSAGING_AUDIENCE_MISUSE_KIND, parseFailureLedger } from "../failure-ledger.ts";
import { withoutKeys } from "../lib/without-keys.ts";
import { EXCERPT_LENGTH, HALF, REQUEST_MARKERS, announcementAsks, asksSomething, auditLines, auditMessaging, misuseOf } from "./audit.ts";
import { createMessenger } from "./core.ts";
import { createFakeProvider } from "./fake-provider.ts";
import { createLedger } from "./ledger.ts";

const START = Date.parse("2026-10-10T09:00:00Z");
const MINUTE = 60_000;
const TS = new Date(START).toISOString();

const scratch = mkdtempSync(join(tmpdir(), "messaging-audit-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
let nextDir = 0;

type Line = Record<string, any>;

/** An announcement line as the core writes it; `over` is what a case changes. */
const announcement = (over: Line = {}): Line => ({
  key: "incident:power", status: "sent", kind: "first", audience: "announcement", providerMessageId: "m-1",
  text: "Power is back", ts: TS, ...over,
});
/** An ask line as the core writes it for a row. */
const ask = (over: Line = {}): Line => ({
  key: "request:a11ign/a11ign#7", status: "sent", kind: "first", audience: "ask", providerMessageId: "m-2",
  text: "Ask: switch worker 4 on", askId: "request:a11ign/a11ign#7:1", row: "a11ign/a11ign#7", rowLess: null, ts: TS, ...over,
});

function paths() {
  const dir = join(scratch, `run-${nextDir += 1}`);
  return { dir, ledgerPath: join(dir, "ledger.jsonl"), failureLogPath: join(dir, "failure-ledger"), cursorPath: join(dir, "audit-cursor") };
}

function appendTo(path: string, lines: Line[]) {
  const ledger = createLedger({ path, now: () => START });
  for (const line of lines) ledger.append(withoutKeys(line, "ts"));
}

const halvesOf = (line: Line) => misuseOf(line).map((misuse) => misuse.half);
const entriesOf = (path: string) => (existsSync(path) ? parseFailureLedger(readFileSync(path, "utf8"), path) : []);

describe("an announcement that asks the chairman something is flagged", () => {
  test("a line ending in `?` is flagged, and the same sentence stated is not", () => {
    assert.deepEqual(halvesOf(announcement({ text: "Worker 4 is off.\nShould I switch it on?" })), [HALF.question]);
    assert.deepEqual(halvesOf(announcement({ text: "Worker 4 is off.\nI switched it on." })), [], "the twin: no question, no flag");
  });

  test("each request marker is flagged on its own, and the control is the text without it", () => {
    const incident = { key: "incident:trunk-red" };
    for (const marker of REQUEST_MARKERS) {
      assert.deepEqual(halvesOf(announcement({ ...incident, text: `Row 7 is waiting: ${marker}worker-4` })), [HALF.question], marker);
    }
    assert.deepEqual(halvesOf(announcement({ ...incident, text: "Reply with yes to switch it on" })), [HALF.question], "a request to reply");
    assert.deepEqual(halvesOf(announcement({ ...incident, text: "Row 7 is waiting on worker-4" })), [], "the twin: none of the markers");
  });

  test("a release quotes a change log, so none of its words is read as asking; the same words in any other announcement still are", () => {
    const stuckCauseRelease = "agent-org 0.133.14 is out: A stuck-cause row the tick filed in the primary's tracker is closed, with a comment naming the cause key, once its answer:ceo is removed (a11ign/agent-org#622).\nhttps://github.com/a11ign/agent-org/releases/tag/v0.133.14";
    const blockedByRelease = "agent-org 0.156.13 is out: worker:state blocked <row> --on <n> <reason> writes a native blockedBy edge from <row> to <n> and posts the reason, with no answer: label, because no answer is owed (a11ign/agent-org#921).\nhttps://github.com/a11ign/agent-org/releases/tag/v0.156.13";
    const quotedReplyRelease = "agent-org 0.196.1 is out: A reply that quotes a NOT CONVINCED review is no longer read as the verdict";
    assert.deepEqual(halvesOf(announcement({ key: "release:a11ign/agent-org@v0.133.14", providerMessageId: "4", text: stuckCauseRelease })), [], "the first false flag, ledger line 4");
    assert.deepEqual(halvesOf(announcement({ key: "release:a11ign/agent-org@v0.156.13", providerMessageId: "140", text: blockedByRelease })), [], "the second false flag, ledger line 140");
    assert.deepEqual(halvesOf(announcement({ key: "release:a11ign/agent-org@v0.196.1", text: quotedReplyRelease })), [], "the third false flag: the noun 'reply' in a change log");
    assert.deepEqual(halvesOf(announcement({ key: "release:a11ign/agent-org@v0.156.13", text: "Shipped. Shall I tell the fleet?" })), [], "a release's trailing `?` quotes a change log and asks nothing");
    assert.deepEqual(halvesOf(announcement({ key: "release:a11ign/agent-org@v0.156.13", text: "Shipped. Reply with yes to tell the fleet" })), [], "a release's word 'reply' asks nothing");
    assert.deepEqual(halvesOf(announcement({ key: "incident:rota", text: "Shipped. Shall I tell the fleet?" })), [HALF.question], "positive control: the same `?` in a non-release is still a question");
    assert.deepEqual(halvesOf(announcement({ key: "milestone:a11ign/agent-org#9", text: "Shipped. Reply with yes to tell the fleet" })), [HALF.question], "positive control: the same word 'reply' in a non-release is still a question");
    assert.equal(announcementAsks("release:a11ign/agent-org@v0.156.13", "once its answer:ceo is removed"), false, "a release's label name asks nothing");
    assert.equal(announcementAsks("incident:trunk-red", "once its answer:ceo is removed"), true, "positive control: a label marker outside a release asks");
  });

  test("the SAME question in an ask is not this half's: an ask may ask", () => {
    assert.deepEqual(halvesOf(ask({ text: "Switch worker 4 on?" })), []);
    assert.equal(asksSomething("Switch worker 4 on?"), true, "positive control: the text IS a question");
  });

  test("a line from before `audience` existed is classified by its kind", () => {
    const legacy = withoutKeys(announcement({ text: "Ready to ship?" }), "audience");
    assert.deepEqual(halvesOf(legacy), [HALF.question]);
  });
});

describe("an ask with no row or no record is flagged", () => {
  test("an ask naming no row and no reason is flagged `ask-row`; with a row it is not", () => {
    assert.deepEqual(halvesOf(ask({ row: null, rowLess: null })), [HALF.row]);
    assert.deepEqual(halvesOf(ask()), [], "the twin: it has its row and its record");
  });

  test("an ask line that carries why it has no row is not flagged: that is the declared exception (a stall's, on a ledger from before A11-503)", () => {
    assert.deepEqual(halvesOf(ask({ key: "stall:no-merge", row: null, rowLess: "a stall is the whole org not moving" })), []);
  });

  test("an ask with no `askId` is flagged `ask-record`, and one with it is not", () => {
    assert.deepEqual(halvesOf(ask({ askId: undefined })), [HALF.record]);
    assert.deepEqual(halvesOf(ask({ askId: "" })), [HALF.record], "an empty record is no record");
  });

  test("an ask missing both halves is flagged twice, each half on its own entry", () => {
    assert.deepEqual(halvesOf(ask({ row: null, askId: undefined })), [HALF.row, HALF.record]);
  });
});

describe("only what reached the chairman is audited", () => {
  const offending = { text: "Switch it on?" };
  const cases: [string, Line][] = [
    ["a failed send", announcement({ ...offending, status: "failed" })],
    ["a message held for the digest", announcement({ ...offending, status: "digested" })],
    ["the digest line", announcement({ ...offending, kind: "digest" })],
    ["the open-asks list", ask({ key: "asks:list", kind: "asks-list", row: undefined, askId: undefined })],
    ["a tick of an ask in place", ask({ edited: true, row: null, rowLess: undefined })],
    ["an inbound line", announcement({ ...offending, direction: "in" })],
  ];
  for (const [name, line] of cases) {
    test(`${name} is not audited`, () => {
      assert.deepEqual(halvesOf(line), []);
      assert.equal(auditLines([line]).checked, 0);
    });
  }

  test("the control: the same offending announcement, delivered, is audited and flagged", () => {
    assert.deepEqual(auditLines([announcement(offending)]).misuses.length, 1);
  });
});

describe("the entry names the message and the half, and quotes at most 80 characters", () => {
  test("one flagged announcement is one failure-ledger line of the class, naming ref and half, tab-free", () => {
    const files = paths();
    const text = `Secret check\tgh${"a".repeat(36)} ${"word ".repeat(40)}?`;
    appendTo(files.ledgerPath, [announcement({ key: "release:a", providerMessageId: "m-0" })]);
    auditMessaging({ ...files, now: START, report: () => {}, print: () => {} });
    appendTo(files.ledgerPath, [announcement({ text, providerMessageId: "m-9" })]);
    const result = auditMessaging({ ...files, now: START + MINUTE, report: () => {}, print: () => {} });
    const [entry, ...rest] = entriesOf(files.failureLogPath);
    assert.equal(result.flagged, 1);
    assert.equal(rest.length, 0);
    assert.equal(entry.classKey, MESSAGING_AUDIENCE_MISUSE_KIND);
    assert.match(entry.ref, /^m-9 announcement-question "/);
    const quoted = JSON.parse(entry.ref.slice(entry.ref.indexOf('"')));
    assert.ok(quoted.length <= EXCERPT_LENGTH, `${quoted.length} characters quoted`);
    assert.ok(!entry.ref.includes("a".repeat(36)), "a token-shaped string is redacted before the cut");
    assert.equal(entry.at, START, "dated by the line, not by the tick that found it");
  });
});

describe("the cursor: a pass writes only what it has not seen, and says how many it checked", () => {
  test("the first run baselines at the end: what was sent before the record existed is not an incident", () => {
    const files = paths();
    appendTo(files.ledgerPath, [ask({ row: undefined, askId: undefined, rowLess: undefined })]);
    const said: string[] = [];
    const result = auditMessaging({ ...files, now: START, report: () => {}, print: (line) => said.push(line) });
    assert.equal(result.flagged, 0);
    assert.deepEqual(entriesOf(files.failureLogPath), []);
    assert.deepEqual(said, [], "a baseline pass found nothing and says nothing (agent-org#699)");
    assert.equal(result.line, "messaging audit: 0 checked, 0 flagged", "the reading is still on the result");
    assert.equal(readFileSync(files.cursorPath, "utf8").trim(), "1");
  });

  test("a second pass over the same ledger writes nothing; a new offending line is the only new entry", () => {
    const files = paths();
    appendTo(files.ledgerPath, [announcement()]);
    auditMessaging({ ...files, now: START, report: () => {}, print: () => {} });
    appendTo(files.ledgerPath, [announcement({ text: "Ready?", providerMessageId: "m-5" }), ask({ providerMessageId: "m-6" })]);
    const said: string[] = [];
    const first = auditMessaging({ ...files, now: START + MINUTE, report: () => {}, print: (line) => said.push(line) });
    assert.deepEqual({ checked: first.checked, flagged: first.flagged, appended: first.appended }, { checked: 2, flagged: 1, appended: 1 });
    const second = auditMessaging({ ...files, now: START + 2 * MINUTE, report: () => {}, print: (line) => said.push(line) });
    assert.deepEqual({ checked: second.checked, flagged: second.flagged, appended: second.appended }, { checked: 0, flagged: 0, appended: 0 });
    assert.equal(entriesOf(files.failureLogPath).length, 1, "100 ticks would still be one entry");
    assert.deepEqual(said, ["messaging audit: 2 checked, 1 flagged"], "the pass that flagged says so; the clean one after it says nothing");
    assert.equal(second.line, "messaging audit: 0 checked, 0 flagged", "the silent pass still carries its count");
  });

  test("a refused append leaves the cursor, so the next pass tries again and reports why", () => {
    const files = paths();
    appendTo(files.ledgerPath, [announcement()]);
    auditMessaging({ ...files, now: START, report: () => {}, print: () => {} });
    appendTo(files.ledgerPath, [announcement({ text: "Ready?", providerMessageId: "m-5" })]);
    const reported: string[] = [];
    const blocked = auditMessaging({ ...files, failureLogPath: join(files.dir, "no-such", "\0bad"), now: START, report: (line) => reported.push(line), print: () => {} });
    assert.notEqual(blocked.refused, null);
    assert.ok(reported.some((line) => line.includes("NOT RECORDED")), "the refusal is reported, never swallowed");
    assert.equal(readFileSync(files.cursorPath, "utf8").trim(), "1", "the cursor did not move past the unwritten line");
    const retried = auditMessaging({ ...files, now: START, report: () => {}, print: () => {} });
    assert.equal(retried.flagged, 1);
    assert.equal(entriesOf(files.failureLogPath).length, 1);
  });

  test("an unreadable cursor is reported and the pass does not run, never read as start-over", () => {
    const files = paths();
    appendTo(files.ledgerPath, [announcement({ text: "Ready?" })]);
    writeFileSync(files.cursorPath, "not a count");
    const reported: string[] = [];
    const result = auditMessaging({ ...files, now: START, report: (line) => reported.push(line), print: () => {} });
    assert.notEqual(result.refused, null);
    assert.ok(reported[0].startsWith("messaging audit: NOT RUN"));
    assert.deepEqual(entriesOf(files.failureLogPath), []);
  });
});

describe("the count line is printed only when something was flagged (agent-org#699)", () => {
  /** A scratch host whose cursor is already at the end of one earlier line, so the next pass audits only what is appended after. */
  function baselined() {
    const files = paths();
    appendTo(files.ledgerPath, [announcement({ key: "release:earlier", providerMessageId: "m-0" })]);
    pass(files, START);
    return files;
  }
  /** One pass over `files`, with what it printed and what it reported. */
  function pass(files: ReturnType<typeof paths>, now: number) {
    const said: string[] = [];
    const reported: string[] = [];
    const result = auditMessaging({ ...files, now, report: (line) => reported.push(line), print: (line) => said.push(line) });
    return { result, said, reported };
  }

  test("a clean pass prints nothing: lines were checked, none flagged, and the result still carries the count", () => {
    const files = baselined();
    appendTo(files.ledgerPath, [announcement({ text: "Worker 4 is off. I switched it on.", providerMessageId: "m-1" })]);
    const clean = pass(files, START + MINUTE);
    assert.equal(clean.result.checked, 1, "positive control: the pass did read a line, so nothing printed is not nothing read");
    assert.equal(clean.result.flagged, 0);
    assert.deepEqual(clean.said, []);
    assert.equal(clean.result.line, "messaging audit: 1 checked, 0 flagged");
    assert.deepEqual(clean.reported, [], "and it reports nothing on stderr either");

    const twinFiles = baselined();
    appendTo(twinFiles.ledgerPath, [announcement({ text: "Worker 4 is off. Should I switch it on?", providerMessageId: "m-1" })]);
    assert.deepEqual(pass(twinFiles, START + MINUTE).said, ["messaging audit: 1 checked, 1 flagged"], "the twin with the one offending part: the same pass is loud");
  });

  test("a pass that flags one still prints `messaging audit: n checked, 1 flagged`", () => {
    const files = baselined();
    appendTo(files.ledgerPath, [
      announcement({ text: "Ready to ship?", providerMessageId: "m-1" }),
      announcement({ text: "Shipped.", providerMessageId: "m-2" }),
    ]);
    const flagged = pass(files, START + MINUTE);
    assert.equal(flagged.result.flagged, 1);
    assert.deepEqual(flagged.said, ["messaging audit: 2 checked, 1 flagged"]);
    assert.equal(flagged.result.line, flagged.said[0], "what is printed is what the result carries");

    const twinFiles = baselined();
    appendTo(twinFiles.ledgerPath, [
      announcement({ text: "Ready to ship.", providerMessageId: "m-1" }),
      announcement({ text: "Shipped.", providerMessageId: "m-2" }),
    ]);
    assert.deepEqual(pass(twinFiles, START + MINUTE).said, [], "the twin with the question stated: the same two lines, nothing printed");
  });

  test("the first-run baseline pass prints nothing and still writes the cursor", () => {
    const files = paths();
    appendTo(files.ledgerPath, [announcement({ text: "Something earlier?", providerMessageId: "m-0" }), ask({ providerMessageId: "m-1" })]);
    const first = pass(files, START);
    assert.deepEqual(first.said, []);
    assert.equal(readFileSync(files.cursorPath, "utf8").trim(), "2", "the cursor is at the end of the ledger");
    assert.ok(first.reported.some((line) => line.startsWith("messaging audit: first run, baseline at 2")), "the baseline is still said once, on the report channel");
    assert.deepEqual(entriesOf(files.failureLogPath), [], "what was sent before the record is not audited");

    appendTo(files.ledgerPath, [announcement({ text: "Ready to ship?", providerMessageId: "m-2" })]);
    assert.deepEqual(pass(files, START + MINUTE).said, ["messaging audit: 1 checked, 1 flagged"], "the control: the pass after the baseline is not silenced by it");
  });

  test("a clean pass that could not write its cursor is still reported, though it prints nothing", { skip: process.getuid?.() === 0 && "root writes through a read-only file, so the write cannot be made to fail" }, () => {
    const files = baselined();
    appendTo(files.ledgerPath, [announcement({ text: "All quiet.", providerMessageId: "m-1" })]);
    chmodSync(files.cursorPath, 0o444);
    const blocked = pass(files, START + MINUTE);
    assert.equal(blocked.result.checked, 1, "positive control: a line was read and the pass ran");
    assert.equal(blocked.result.flagged, 0);
    assert.notEqual(blocked.result.refused, null);
    assert.deepEqual(blocked.said, []);
    assert.ok(blocked.reported.some((line) => line.startsWith("messaging audit: cursor NOT WRITTEN")), "silence on stdout must not hide a pass that did not finish");
  });
});

describe("against the real core: the lines the messenger writes are the lines the audit reads", () => {
  test("a release whose text asks is not flagged; a milestone that asks is; a request, a row-less ask and its tick are not", async () => {
    const files = paths();
    let at = START;
    const provider = createFakeProvider();
    const ledger = createLedger({ path: files.ledgerPath, now: () => at });
    // No shipped kind is a row-less ask since A11-503 removed the stall, so this run declares one: the audit still reads such lines on old ledgers.
    const config = { kinds: { incident: { audience: "ask", holdDownMs: 0, rowLess: "an incident is the whole org's, so it belongs to no one row" } } };
    const messenger = createMessenger({ provider, ledger, now: () => at, config });
    auditMessaging({ ...files, now: at, report: () => {}, print: () => {} });
    const event = (over: Record<string, unknown>) => ({ severity: "warning", firstSeenAt: START, text: "x", ...over });
    await messenger.tick([
      event({ key: "request:a11ign/a11ign#7", kind: "request", text: "Ask: switch worker 4 on" }),
      event({ key: "incident:trunk-red", kind: "incident", text: "main is red" }),
      event({ key: "release:a11ign/agent-org@v0.7.8", kind: "release", text: "v0.7.8 is out. Shall I tell the fleet?" }),
    ]);
    at += MINUTE;
    // A separate tick: the first one has spent the rate limit's burst, and a milestone past it is deferred, not sent.
    await messenger.tick([event({ key: "milestone:a11ign/agent-org#9", kind: "milestone", text: "Milestone 9 is done. Shall I tell the fleet?" })]);
    at += MINUTE;
    await messenger.tick([event({ key: "incident:trunk-red", kind: "incident", text: "main is green again", resolved: true })]);
    const said: string[] = [];
    const result = auditMessaging({ ...files, now: at, report: () => {}, print: (line) => said.push(line) });
    const written = JSON.parse(`[${readFileSync(files.ledgerPath, "utf8").trim().split("\n").join(",")}]`);
    assert.ok(written.some((line: Line) => line.edited === true), "positive control: the row-less ask WAS ticked in place, so the skip is exercised");
    assert.equal(result.checked, 4, said.join());
    assert.equal(result.flagged, 1);
    const [entry] = entriesOf(files.failureLogPath);
    assert.match(entry.ref, /announcement-question "Milestone 9 is done\. Shall I tell the fleet\?"$/);
  });
});
