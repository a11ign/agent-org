import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { attentionItems } from "../../mcp/needs-attention.ts";
import { createFakeTracker, fakeTicket } from "../../plugins/fakes/tracker.ts";
import { loadSignals, setSignals, type BoardSignal } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import type { Entry } from "../queue/queue-entries-and-outcomes.ts";
import type { TicketSource } from "../source.ts";
import { ticketDir } from "../ticket-paths.ts";
import { FOUND_FILE, findingHash } from "./found.ts";
import { QUIET_MS, syncBoardFiling } from "./sweep.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 6, 8);
const REPOSITORY = "a11ign/agent-org";
const WORKFLOW = ".github/workflows/dependabot-auto.yml";
const TARGET = `${REPOSITORY}:${WORKFLOW}`;
const PULL = "https://github.com/a11ign/a11ign/pull/5755";

const workflowSignal = (target = TARGET): BoardSignal => ({ kind: "workflow-not-starting", key: null, reason: `${REPOSITORY} dependabot-auto (${WORKFLOW}, on pull_request_target): the last 3 runs ended startup_failure`, since: T0 - 30 * 60_000, act: "no board action: fix the workflow's trigger", target });
const stalledSignal = (target: string): BoardSignal => ({ kind: "stalled", key: null, reason: `${target} has had no new event for 4 h 0 min (stall timeout 3 h)`, since: T0 - 4 * HOUR, act: "comment on the pull request", target });

/** A calls log of the writes the filer made to the tracker, beside the fake's own record. */
type Calls = { created: string[]; moved: string[]; links: string[] };

/** What a test needs of a board to run its passes. */
type Passes = Readonly<{ pass: () => Promise<void>; advance: (ms: number) => void }>;

/** What a test changes of its board: the filing settings, the keys of the runs on the queue, and the tracker's source. */
type Options = Readonly<{ filing?: Partial<{ afterHours: number; dailyCap: number }>; entries?: readonly string[]; over?: (tracker: ReturnType<typeof createFakeTracker>) => Partial<TicketSource> }>;

/**
 * A pass at the time the item is first seen, then one `hours` later: the pass a detector item is filed at.
 * @param board the board of the test
 * @param hours how long the item is held between the two passes
 */
async function seenThenAfter(board: Passes, hours: number): Promise<void> {
  await board.pass();
  board.advance(hours * HOUR);
  await board.pass();
}

/**
 * A board over a fake tracker holding A11-9 (a run's ticket) and A11-8, with a state directory of its own, a clock a test moves, the runs `entries` and every line said kept.
 * @param options the filing settings, the keys of the runs on the queue, and a change to the tracker's source
 */
function boardOf(options: Options = {}) {
  const stateDir = tmpDir("board-filing-");
  const tracker = createFakeTracker([fakeTicket("A11-9", { team: "A11", title: "The run's own ticket" }), fakeTicket("A11-8", { team: "A11", title: "An open defect" })]);
  tracker.setFiling({ teams: ["A11"], labels: { A11: ["Ticket mode"] } });
  const calls: Calls = { created: [], moved: [], links: [] };
  const source = { ...tracker, ...(options.over?.(tracker) ?? {}) } as TicketSource;
  const recorded: Partial<TicketSource> = {
    createTicket: async (input) => { calls.created.push(input.title); return source.createTicket!(input); },
    setState: async (key, state) => { calls.moved.push(`${key} ${state}`); return source.setState!(key, state); },
    link: async (key, other, kind) => { calls.links.push(`${key} ${kind} ${other}`); return source.link!(key, other, kind); },
  };
  const wrapped: TicketSource = { ...source, ...(source.createTicket === undefined ? { ...recorded, createTicket: undefined } : recorded) };
  const clock = { ms: T0 };
  const queueFile = join(stateDir, "queue.json");
  const entries = (options.entries ?? []).map((key) => ({ ticket: { key }, phase: "finished" }) as unknown as Entry);
  writeFileSync(queueFile, JSON.stringify({ entries: entries.map(({ ticket }) => ticket.key) }));
  const sets: unknown[] = [];
  const unreadable = { queue: false };
  const store = { get: () => { if (unreadable.queue) throw new Error("queue unreadable"); return { entries }; }, set: (queue: unknown) => { sets.push(queue); } };
  const settings = { stateDir, filing: { afterHours: 6, dailyCap: 10, ...options.filing } };
  const said: string[] = [];
  const ctx = { source: wrapped, store, settings, now: () => clock.ms } as unknown as PoolContext;
  const pass = (): Promise<void> => syncBoardFiling(ctx, (line) => { said.push(line); });
  const signal = (...signals: BoardSignal[]): void => setSignals(stateDir, "stalls", signals);
  const found = (key: string, findings: unknown): void => {
    mkdirSync(ticketDir(settings as never, key), { recursive: true });
    writeFileSync(join(ticketDir(settings as never, key), FOUND_FILE), JSON.stringify(findings));
  };
  return { stateDir, tracker, calls, unreadable, advance: (ms: number): void => { clock.ms += ms; }, now: () => clock.ms, pass, signal, found, said, sets, queueFile, filed: () => calls.created, held: () => loadSignals(stateDir).filter(({ kind }) => kind === "filing-held") };
}

test("A11-554: a workflow-not-starting item first seen 7 h ago with no ticket naming its target is filed once, with the label, the evidence line and a Decisions line naming the board", async () => {
  const board = boardOf();
  board.signal(workflowSignal());
  await seenThenAfter(board, 7);
  assert.deepEqual(board.filed(), [`workflow-not-starting: ${TARGET}`]);
  const ticket = board.tracker.ticketOf("FAKE-1");
  assert.deepEqual(ticket?.labels, [{ name: "Ticket mode", group: null }]);
  assert.equal(ticket?.priority, 0, "priority none");
  assert.equal(ticket?.parent, null);
  assert.match(ticket?.description ?? "", new RegExp(`^${REPOSITORY} dependabot-auto \\(.*startup_failure\n\nWhat acts on it: no board action: fix the workflow's trigger\n\nDetector target: workflow-not-starting ${TARGET.replace(/[.]/g, "\\.")}\n\n## Decisions \\(the board, 2026-12-06\\)\n\n\\* \\*\\*Decision:\\*\\* filed by the board from detector workflow-not-starting\n$`));
});

test("A11-554: an item held for less than N hours is not filed, and N is the setting's", async () => {
  const board = boardOf();
  board.signal(workflowSignal());
  await seenThenAfter(board, 5);
  assert.deepEqual(board.filed(), [], "5 h is not longer than 6");
  board.advance(HOUR);
  await board.pass();
  assert.deepEqual(board.filed(), [], "exactly 6 h is not longer than 6");
  board.advance(1);
  await board.pass();
  assert.equal(board.filed().length, 1, "longer than 6 h");
  const sooner = boardOf({ filing: { afterHours: 1 } });
  sooner.signal(workflowSignal());
  await seenThenAfter(sooner, 2);
  assert.equal(sooner.filed().length, 1);
});

test("A11-554: a second pass files nothing, and nor does one a day later while the item stands", async () => {
  const board = boardOf();
  board.signal(workflowSignal());
  await seenThenAfter(board, 7);
  await board.pass();
  board.advance(DAY);
  await board.pass();
  assert.equal(board.filed().length, 1);
});

test("A11-554: the ledger alone stops a second filing when the tracker's search cannot find the first, and lets the item be filed again once 7 days have passed", async () => {
  const board = boardOf({ over: () => ({ search: async () => [] }) });
  board.signal(workflowSignal());
  await seenThenAfter(board, 7);
  await board.pass();
  board.advance(6 * DAY);
  await board.pass();
  assert.equal(board.filed().length, 1, "inside the 7 days");
  board.advance(DAY);
  await board.pass();
  assert.equal(board.filed().length, 2, "after them, with the item still standing");
});

test("A11-554: an item that cleared and came back starts its hours again", async () => {
  const board = boardOf();
  board.signal(workflowSignal());
  await board.pass();
  board.advance(5 * HOUR);
  board.signal();
  await board.pass();
  board.advance(2 * HOUR);
  board.signal(workflowSignal());
  await board.pass();
  board.advance(5 * HOUR);
  await board.pass();
  assert.deepEqual(board.filed(), [], "7 h since the first sighting, but 5 h since the second");
  board.advance(2 * HOUR);
  await board.pass();
  assert.equal(board.filed().length, 1);
});

test("A11-554: a stalled item whose target an open ticket names is not filed, and the tracker is asked again only after the quiet time", async () => {
  const asked: string[] = [];
  const over = boardOf({ over: (tracker) => ({ search: async (text, options) => { asked.push(text); return tracker.search!(text, options); } }) });
  over.tracker.seed(fakeTicket("A11-20", { title: `Review ${PULL} by hand` }));
  over.signal(stalledSignal(PULL));
  await seenThenAfter(over, 7);
  assert.deepEqual(over.filed(), []);
  const searches = asked.length;
  over.advance(QUIET_MS - 1);
  await over.pass();
  assert.equal(asked.length, searches, "inside the quiet time");
  over.advance(2);
  await over.pass();
  assert.ok(asked.length > searches, "after it");
  assert.deepEqual(over.filed(), []);
});

test("A11-554: a ticket names a target only as a whole: A11-1 is not named by A11-10, and a pull request's address not by a longer one", async () => {
  const board = boardOf();
  board.tracker.seed(fakeTicket("A11-20", { title: `Pull ${PULL}1 and ${PULL}2` }));
  board.signal(stalledSignal(PULL));
  await seenThenAfter(board, 7);
  assert.equal(board.filed().length, 1, "another address that starts with it is no ticket for it");
});

test("A11-554: a ticket closed in the last 7 days that names the target covers it, and one closed 8 days ago does not", async () => {
  const recent = boardOf();
  recent.tracker.seed(fakeTicket("A11-21", { title: `Pull ${PULL}`, status: "Done", statusType: "completed" }));
  recent.tracker.closeAt("A11-21", "completed", T0 + 7 * HOUR - 2 * DAY);
  recent.signal(stalledSignal(PULL));
  await seenThenAfter(recent, 7);
  assert.deepEqual(recent.filed(), []);
  const old = boardOf();
  old.tracker.seed(fakeTicket("A11-21", { title: `Pull ${PULL}`, status: "Done", statusType: "completed" }));
  old.tracker.closeAt("A11-21", "completed", T0 + 7 * HOUR - 8 * DAY);
  old.signal(stalledSignal(PULL));
  await seenThenAfter(old, 7);
  assert.equal(old.filed().length, 1);
});

test("A11-554: a tracker that cannot date its closed tickets has none cover an item, however old: the item is filed", async () => {
  const board = boardOf({ over: (tracker) => ({ closedTickets: undefined, search: async (text, options) => tracker.search!(text, options) }) });
  board.tracker.seed(fakeTicket("A11-21", { title: `Pull ${PULL}`, status: "Done", statusType: "completed" }));
  board.tracker.closeAt("A11-21", "completed", T0 + 7 * HOUR - 400 * DAY);
  board.signal(stalledSignal(PULL));
  await seenThenAfter(board, 7);
  assert.equal(board.filed().length, 1, "a close of unknown age is no cover");
});

test("A11-554: a search that fails files nothing for that item, and the next pass asks again", async () => {
  let fails = true;
  const board = boardOf({ over: (tracker) => ({ search: async (text, options) => { if (fails) throw new Error("Linear answered 503"); return tracker.search!(text, options); } }) });
  board.signal(workflowSignal());
  await seenThenAfter(board, 7);
  assert.deepEqual(board.filed(), []);
  assert.match(board.said.join("\n"), /could not be searched for .*nothing is filed for it this pass: Linear answered 503/);
  fails = false;
  await board.pass();
  assert.equal(board.filed().length, 1);
});

test("A11-554: the 11th ticket of a UTC day is held and listed by needs_attention, and filed on the next day while it still holds", async () => {
  const board = boardOf();
  const targets = Array.from({ length: 11 }, (_, index) => `${REPOSITORY}:.github/workflows/w${index + 1}.yml`);
  board.signal(...targets.map((target) => workflowSignal(target)));
  await seenThenAfter(board, 7);
  assert.equal(board.filed().length, 10);
  const held = board.held();
  assert.equal(held.length, 1);
  assert.match(held[0].reason, /^held by the daily cap of 10 agent-filed tickets: would file workflow-not-starting: .*w11\.yml$/);
  const items = attentionItems({ asks: [], queue: { entries: [], paused: false, max: 3 }, health: null, signals: loadSignals(board.stateDir) }, board.now());
  assert.deepEqual(items.filter(({ kind }) => kind === "filing-held").map(({ reason }) => reason), [held[0].reason]);
  await board.pass();
  assert.equal(board.filed().length, 10, "still held the same day");
  board.advance(DAY);
  await board.pass();
  assert.equal(board.filed().length, 11);
  assert.deepEqual(board.held(), [], "the list is empty once it is filed");
});

test("A11-554: the cap is the setting's, and 0 files nothing", async () => {
  const board = boardOf({ filing: { dailyCap: 0 } });
  board.signal(workflowSignal());
  await seenThenAfter(board, 7);
  assert.deepEqual(board.filed(), []);
  assert.match(board.held()[0].reason, /^held by the daily cap of 0 agent-filed tickets/);
});

test("A11-554: a tracker-full signal files nothing and holds each candidate, and a refusal for the plan's limit holds the rest of the pass", async () => {
  const full = boardOf();
  full.signal(workflowSignal());
  setSignals(full.stateDir, "tracker-upkeep", [{ kind: "tracker-full", key: null, reason: "the tracker holds 249 of its 250 issues", since: null, act: "archive closed tickets" }]);
  await seenThenAfter(full, 7);
  assert.deepEqual(full.filed(), []);
  assert.match(full.held()[0].reason, /^held because the tracker is near or at its issue limit: would file workflow-not-starting/);
  const refusing = boardOf({ over: () => ({ createTicket: async () => { throw new Error("usage limit exceeded"); } }) });
  refusing.signal(workflowSignal(`${REPOSITORY}:.github/workflows/a.yml`), workflowSignal(`${REPOSITORY}:.github/workflows/b.yml`));
  await seenThenAfter(refusing, 7);
  assert.match(refusing.said.join("\n"), /was not filed: the tracker did not file the ticket: usage limit exceeded/);
  assert.equal(refusing.held().length, 1, "the second candidate is held once the first was refused for the limit");
});

test("A11-554: a worker's finding is filed with its worker named in the Decisions, and related to the worker's ticket", async () => {
  const board = boardOf({ entries: ["A11-9"] });
  board.found("A11-9", [{ title: "The nightly never reports a failure", description: "## What\n\nThe nightly step swallows the exit code.\n\nWhere: `nightly.yml:12`.", existing: null, escalation: null }]);
  await board.pass();
  assert.deepEqual(board.filed(), ["The nightly never reports a failure"]);
  assert.deepEqual(board.tracker.relations, [{ key: "FAKE-1", other: "A11-9", kind: "related" }]);
  const ticket = board.tracker.ticketOf("FAKE-1");
  assert.deepEqual(ticket?.labels, [{ name: "Ticket mode", group: null }]);
  assert.match(ticket?.description ?? "", /Found by A11-9's worker outside its ticket's Region\.\n\n## Decisions \(A11-9's worker, 2026-12-06\)\n\n\* \*\*Decision:\*\* filed by A11-9's worker: found outside its Region\n$/);
  await board.pass();
  board.advance(30 * DAY);
  await board.pass();
  assert.equal(board.filed().length, 1, "the same finding is never filed twice, whenever a pass reads it");
});

test("A11-554: a finding that names an existing ticket files nothing and relates the worker's ticket to it", async () => {
  const board = boardOf({ entries: ["A11-9"] });
  board.found("A11-9", [{ title: "The nightly never reports a failure", description: "see A11-8", existing: "A11-8", escalation: null }]);
  await board.pass();
  assert.deepEqual(board.filed(), []);
  assert.deepEqual(board.tracker.relations, [{ key: "A11-9", other: "A11-8", kind: "related" }]);
  await board.pass();
  assert.equal(board.tracker.relations.length, 1);
});

test("A11-554: a finding that an open ticket already covers is related to that ticket and not filed", async () => {
  const board = boardOf({ entries: ["A11-9"] });
  board.found("A11-9", [{ title: "An open defect", description: "the same one", existing: null, escalation: null }]);
  await board.pass();
  assert.deepEqual(board.filed(), []);
  assert.deepEqual(board.tracker.relations, [{ key: "A11-9", other: "A11-8", kind: "related" }]);
});

test("A11-554: a finding in an escalation item's area is held and listed, never filed", async () => {
  const board = boardOf({ entries: ["A11-9"] });
  board.found("A11-9", [{ title: "Rotate the deploy key", description: "It expires.", existing: null, escalation: "access" }]);
  await board.pass();
  assert.deepEqual(board.filed(), []);
  assert.deepEqual(board.tracker.relations, []);
  const [held] = board.held();
  assert.equal(held.key, null, "a held finding names no run, so it explains no stall of the run");
  assert.match(held.reason, /^A11-9's worker found "Rotate the deploy key" in the escalation list's access area: a person decides$/);
  const items = attentionItems({ asks: [], queue: { entries: [], paused: false, max: 3 }, health: null, signals: loadSignals(board.stateDir) }, board.now());
  assert.deepEqual(items.map(({ kind }) => kind), ["filing-held"]);
  const stalled = attentionItems({ asks: [], queue: { entries: [], paused: false, max: 3 }, health: null, signals: [...loadSignals(board.stateDir), { ...stalledSignal("A11-9"), key: "A11-9" }] }, board.now());
  assert.deepEqual(stalled.map(({ kind }) => kind), ["stalled", "filing-held"], "the held finding does not hide the run's stall");
});

test("A11-554: a worker's file is read strictly: a file that is no array, an entry over the limits and the fourth finding are dropped and said", async () => {
  const board = boardOf({ entries: ["A11-9", "A11-8", "A11-7"] });
  board.found("A11-9", { title: "not an array" });
  const ok = (title: string) => ({ title, description: "d", existing: null, escalation: null });
  board.found("A11-8", [ok("one"), { ...ok("two"), title: "two\nlines" }, { ...ok("three"), escalation: "nonsense" }, ok("four"), ok("five"), ok("six")]);
  board.found("A11-7", [{ ...ok("seven"), existing: "A11-7" }, { ...ok("eight"), description: "" }]);
  await board.pass();
  assert.deepEqual(board.filed(), ["one"], "only the first three of a run's are read, and two of them are invalid");
  const said = board.said.join("\n");
  assert.match(said, /found-on-path\.json of A11-9 is not an array of findings/);
  assert.match(said, /finding 2 of A11-8 has no title of one line/);
  assert.match(said, /finding 3 of A11-8 names an escalation that is not an item of the escalation list: dropped/);
  assert.match(said, /found-on-path\.json of A11-8 holds 6 findings: only the first 3 are read/);
  assert.match(said, /finding 1 of A11-7 names an existing ticket that is no key of another ticket/);
  assert.match(said, /finding 2 of A11-7 has no description/);
});

/**
 * Run `pass` while the folder `dir` cannot be entered, and leave the folder as it was.
 * @param pass the board's pass
 * @param dir the folder that is shut for the pass
 */
async function passWhileShut(pass: () => Promise<void>, dir: string): Promise<void> {
  try {
    chmodSync(dir, 0o000);
    await pass();
  } finally {
    chmodSync(dir, 0o755);
  }
}

test("A11-554: a findings file that exists but cannot be read is said and not filed, and a run with no file or no folder is not said, and the next pass files it once it can be read", async () => {
  const board = boardOf({ entries: ["A11-9", "A11-8", "A11-7"] });
  const finding = (title: string) => [{ title, description: "d", existing: null, escalation: null }];
  board.found("A11-9", finding("Unreadable"));
  board.found("A11-8", finding("Readable"));
  await passWhileShut(board.pass, join(board.stateDir, "tickets", "A11-9"));
  assert.deepEqual(board.filed(), ["Readable"]);
  assert.match(board.said.join("\n"), /A11-9[\\/]found-on-path\.json could not be read \(EACCES\): its findings are not filed/);
  assert.doesNotMatch(board.said.join("\n"), /A11-7/, "a run with no folder or no file is not a finding that was skipped");
  await board.pass();
  assert.deepEqual(board.filed(), ["Readable", "Unreadable"]);
});

test("A11-554: the board and the workers share the day's cap, and a run files at most three findings", async () => {
  const board = boardOf({ filing: { dailyCap: 2 }, entries: ["A11-9"] });
  board.signal(workflowSignal());
  await board.pass();
  board.advance(7 * HOUR);
  board.found("A11-9", [1, 2, 3].map((n) => ({ title: `Finding ${n}`, description: "d", existing: null, escalation: null })));
  await board.pass();
  assert.deepEqual(board.filed(), [`workflow-not-starting: ${TARGET}`, "Finding 1"]);
  assert.deepEqual(board.held().map(({ reason }) => reason.replace(/:.*would file /, ": ")), ["held by the daily cap of 2 agent-filed tickets: Finding 2 (found by A11-9's worker)", "held by the daily cap of 2 agent-filed tickets: Finding 3 (found by A11-9's worker)"]);
});

test("A11-554: a pass never queues or moves anything: the queue is unread-only and no ticket changes state", async () => {
  const board = boardOf({ entries: ["A11-9"] });
  board.signal(workflowSignal(), stalledSignal(PULL));
  board.found("A11-9", [{ title: "A defect", description: "d", existing: null, escalation: null }]);
  const before = readFileSync(board.queueFile, "utf8");
  await seenThenAfter(board, 7);
  assert.ok(board.filed().length >= 2, "something was filed");
  assert.equal(readFileSync(board.queueFile, "utf8"), before, "the queue file is byte-identical");
  assert.deepEqual(board.sets, [], "the queue store was never written");
  assert.deepEqual(board.calls.moved, [], "no ticket was moved to any state");
  assert.ok(board.tracker.ticketOf("FAKE-1")?.status === "Todo", "a filed ticket is in the default state");
});

test("A11-554: the items the board files are the detector kinds, and tracker-full, a run's kinds and held items are never filed, and a held item that no longer holds is cleared", async () => {
  const board = boardOf();
  const other = (kind: BoardSignal["kind"]): BoardSignal => ({ kind, key: "A11-9", reason: `${kind} of A11-9`, since: T0 - 9 * HOUR, act: "act" });
  board.signal(other("approval-not-covering-head"), other("unread-pull"), other("filing-held"));
  setSignals(board.stateDir, "tracker-upkeep", [{ ...other("tracker-full"), key: null }]);
  setSignals(board.stateDir, "board-filing", [other("filing-held")]);
  await seenThenAfter(board, 7);
  assert.deepEqual(board.filed(), []);
  assert.deepEqual(loadSignals(board.stateDir).filter(({ kind }) => kind === "filing-held").length, 1, "only the stalls source's own is left: the board's was cleared, and nothing was held");
});

test("A11-554: a stalled item that names a ticket is about a ticket that exists and is never filed, and a stalled pull request no ticket holds is", async () => {
  const board = boardOf();
  board.signal({ ...stalledSignal("A11-77"), key: "A11-77" }, { ...stalledSignal(PULL), key: "A11-9" }, stalledSignal("https://github.com/a11ign/a11ign/pull/5760"));
  await seenThenAfter(board, 7);
  assert.deepEqual(board.filed(), ["stalled: https://github.com/a11ign/a11ign/pull/5760"]);
});

test("A11-554: a pass that fails part way leaves the held signals of the last pass as they were", async () => {
  const board = boardOf({ filing: { dailyCap: 0 } });
  board.signal(workflowSignal());
  await seenThenAfter(board, 7);
  assert.equal(board.held().length, 1);
  board.signal();
  board.unreadable.queue = true;
  await board.pass();
  assert.equal(board.held().length, 1, "the pass failed reading the queue, so the list stands");
  assert.match(board.said.join("\n"), /board filing: the pass failed: queue unreadable/);
  board.unreadable.queue = false;
  await board.pass();
  assert.deepEqual(board.held(), [], "the next pass that completes clears it");
});

test("A11-554: a signal written before the target field is filed on its key, else the first line of its reason", async () => {
  const board = boardOf();
  board.signal({ kind: "ticketless-pull", key: null, reason: "a11ign/a11ign #5755 (no ticket holds it): changes requested\nsecond line", since: null, act: "act" });
  await seenThenAfter(board, 7);
  assert.deepEqual(board.filed(), ["ticketless-pull: a11ign/a11ign #5755 (no ticket holds it): changes requested"]);
});

test("A11-554: a tracker that cannot file or search is left alone, and a board whose ledger cannot be read files nothing", async () => {
  const cannot = boardOf({ over: () => ({ createTicket: undefined }) });
  cannot.signal(workflowSignal());
  await seenThenAfter(cannot, 7);
  assert.deepEqual(cannot.filed(), []);
  const unreadable = boardOf();
  unreadable.signal(workflowSignal());
  writeFileSync(join(unreadable.stateDir, "board-filing.json"), "{ not json");
  await seenThenAfter(unreadable, 7);
  assert.deepEqual(unreadable.filed(), []);
  assert.match(unreadable.said.join("\n"), /board filing: the pass failed/);
});

test("A11-554: findingHash is the title's hash, whatever the spaces around it", () => {
  assert.equal(findingHash("  A defect "), findingHash("A defect"));
  assert.notEqual(findingHash("A defect"), findingHash("Another defect"));
});
