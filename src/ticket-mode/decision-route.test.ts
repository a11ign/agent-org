// no-token: gh -- the tracker is a fake in memory and the board a real `createBoard` with a stand-in pool; nothing is spawned and no network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { testEach } from "../lib/test-each.ts";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { createFakeTracker } from "../plugins/fakes/tracker.ts";
import { withAnswer, withDecision } from "./answer-decision.ts";
import { decisionRoute } from "./decision-route.ts";
import { answerFixture } from "./pool-answer-fixture.ts";
import { createBoard } from "./server.ts";
import { parseTicketSettings } from "./settings.ts";
import type { Ticket, TicketSource } from "./source.ts";
import { decisionsOf } from "./ticket-decisions.ts";

const NOW = new Date(2026, 11, 4, 12).getTime();
const ENTRY = "## Decisions (the chairman, 2026-12-04)\n\n* **Decision:** Ship it behind a flag.\n";
const ticket = (key: string, description: string) => ({ key, title: key, description, url: `https://linear.app/x/${key}`, branch: key.toLowerCase(), status: "Backlog", statusOrder: 0, team: "A11", project: null, priority: 0 }) as Ticket;

/** A fake tracker holding A11-1 with `description`, and the route over it. */
function overTracker(description = "## Problem\n\nIt is red.\n", source: Partial<TicketSource> = {}) {
  const tracker = createFakeTracker([ticket("A11-1", description)]);
  const deps = { source: { ...tracker, ...source }, now: () => NOW };
  const held = async () => (await tracker.read("A11-1"))?.description;
  return { tracker, held, post: (body: Record<string, unknown>, key = "A11-1") => decisionRoute(deps, key, body) };
}

test("withDecision adds one Decision bullet under the dated heading, as a new last section, and decisionsOf reads it", () => {
  const written = withDecision("## Problem\n\nIt is red.\n", { text: "Ship it behind a flag.", who: "the chairman", date: "2026-12-04" });
  assert.deepEqual(written, { description: `## Problem\n\nIt is red.\n\n${ENTRY}`, added: true, heading: "## Decisions (the chairman, 2026-12-04)" });
  assert.equal(decisionsOf(written.description), ENTRY.trim());
});

test("withDecision places and de-duplicates as withAnswer does: under the same last heading, and not twice in a row", () => {
  const decision = { text: "Ship it behind a flag.", who: "the chairman", date: "2026-12-04" };
  const answered = withAnswer("Intro.\n", { question: "Which colour?", answer: "Blue.", who: "the chairman", date: "2026-12-04" }).description;
  const under = withDecision(answered, decision);
  assert.equal(under.description.match(/^## Decisions/gm)?.length, 1, "the same heading, last, is written under");
  assert.ok(under.description.endsWith("* **Answer:** Blue.\n\n* **Decision:** Ship it behind a flag.\n"));
  const again = withDecision(under.description, { ...decision, date: "2026-12-05" });
  assert.deepEqual([again.added, again.description, again.heading], [false, under.description, "## Decisions (the chairman, 2026-12-04)"]);
  assert.equal(withDecision(under.description, { ...decision, text: "Ship it without a flag." }).added, true, "a different decision is a new entry");
});

test("the route appends the decision to the ticket read fresh, headed with the tracker's name for the person when none is given", async () => {
  const { post, held } = overTracker();
  assert.deepEqual(await post({ text: "  Ship it behind a flag.  " }), [200, { key: "A11-1", added: true, heading: "## Decisions (Fake Person, 2026-12-04)" }]);
  assert.equal(await held(), "## Problem\n\nIt is red.\n\n## Decisions (Fake Person, 2026-12-04)\n\n* **Decision:** Ship it behind a flag.\n");
});

test("the route heads the entry with the name given, and the same decision sent again is not written twice", async () => {
  const { post, held, tracker } = overTracker();
  assert.equal((await post({ text: "Ship it behind a flag.", who: "the chairman" }))[0], 200);
  const reads = () => tracker.calls.filter((call) => call.startsWith("read")).length;
  const before = reads();
  assert.deepEqual(await post({ text: "Ship it behind a flag.", who: "the chairman" }), [200, { key: "A11-1", added: false, heading: "## Decisions (the chairman, 2026-12-04)" }]);
  assert.equal(reads(), before + 1, "it read the ticket again");
  assert.equal(await held(), `## Problem\n\nIt is red.\n\n${ENTRY}`);
});

testEach("the route refuses a malformed request with a 400, and writes nothing", [
  { name: "no text", body: {}, error: "text must be the decision, and it is empty" },
  { name: "empty text", body: { text: "   " }, error: "text must be the decision, and it is empty" },
  { name: "text that is not a string", body: { text: 7 }, error: "text must be the decision, and it is empty" },
  { name: "over-long text", body: { text: "x".repeat(4_001) }, error: "the decision is over 4000 characters" },
  { name: "a who over two lines", body: { text: "Yes.", who: "Dana\nBeck" }, error: "who is one line of at most 60 characters" },
  { name: "a who that is not a string", body: { text: "Yes.", who: 3 }, error: "who is one line of at most 60 characters" },
], async ({ body, error }) => {
  const { post, held } = overTracker();
  assert.deepEqual(await post(body), [400, { error }]);
  assert.equal(await held(), "## Problem\n\nIt is red.\n");
});

test("the route answers a ticket the tracker does not have with a 404", async () => {
  assert.deepEqual(await overTracker().post({ text: "Yes." }, "A11-404"), [404, { error: "the tracker has no ticket A11-404" }]);
});

test("the route answers a tracker that cannot edit a ticket's text with a 400, and reads nothing", async () => {
  const { post, tracker } = overTracker(undefined, { updateTicketText: undefined });
  assert.deepEqual(await post({ text: "Yes." }), [400, { error: "this tracker cannot edit A11-1's text, so the decision cannot be recorded" }]);
  assert.deepEqual(tracker.calls.filter((call) => call.startsWith("read")), []);
});

test("the route answers a tracker that cannot be read with a 503, and one that refuses the write with a 502, naming why", async () => {
  const unread = overTracker(undefined, { read: async () => { throw new Error("Linear answered 500\nstack"); } });
  assert.deepEqual(await unread.post({ text: "Yes." }), [503, { error: "could not read A11-1 from the tracker (Linear answered 500): nothing was recorded" }]);
  const refused = overTracker(undefined, { updateTicketText: async () => { throw new Error("rate limited"); } });
  assert.deepEqual(await refused.post({ text: "Yes." }), [502, { error: "A11-1's Decisions could not be written (rate limited): nothing was recorded" }]);
});

test("a second decision for a ticket whose first is still being written is a 409, and the ticket is free again once the first is written", async () => {
  const gate: { open?: () => void } = {};
  const { post, held } = overTracker(undefined, { viewer: () => new Promise<string>((done) => { gate.open = () => done("Fake Person"); }) });
  const first = post({ text: "First." });
  assert.deepEqual(await post({ text: "Second." }), [409, { error: "a decision or an answer for A11-1 is being written: send yours when it has been" }]);
  gate.open?.();
  assert.equal((await first)[0], 200);
  assert.equal((await post({ text: "Third.", who: "Dana" }))[0], 200);
  assert.ok((await held())?.includes("* **Decision:** First.") && !(await held())?.includes("Second."));
});

test("the lock holds a ticket whatever the case of its key: a decision for a11-1 waits while one for A11-1 is written", async () => {
  const gate: { open?: () => void } = {};
  const { post } = overTracker(undefined, { viewer: () => new Promise<string>((done) => { gate.open = () => done("Fake Person"); }) });
  const first = post({ text: "First." });
  assert.deepEqual(await post({ text: "Second." }, "a11-1"), [409, { error: "a decision or an answer for a11-1 is being written: send yours when it has been" }]);
  gate.open?.();
  assert.equal((await first)[0], 200);
});

test("an answer to a run is refused while a decision for its ticket is being written, so neither write drops the other's entry", async () => {
  const made = answerFixture();
  await made.endsOn({ kind: "needs-human", reason: "Which wording?" });
  const gate: { open?: () => void } = {};
  const tracker = createFakeTracker([ticket("NBF-1", "Fix the toast.")]);
  const deciding = decisionRoute({ source: { ...tracker, viewer: () => new Promise<string>((done) => { gate.open = () => done("Fake Person"); }) }, now: () => NOW }, "NBF-1", { text: "Yes." });
  await assert.rejects(made.pool.answer("NBF-1", { answer: "Keep it.", who: "the chairman" }), /a decision or an answer for NBF-1 is being written/);
  gate.open?.();
  assert.equal((await deciding)[0], 200);
  assert.deepEqual(await made.pool.answer("NBF-1", { answer: "Keep it.", who: "the chairman" }), { written: true, delivered: true }, "and taken once the decision is written");
});

test("a decision is refused while an answer for its ticket is being written, and taken once the answer's write is done or refused", async () => {
  const made = answerFixture();
  await made.endsOn({ kind: "needs-human", reason: "Which wording?" });
  const { post } = overTracker();
  const answering = made.pool.answer("NBF-1", { answer: "Keep it.", who: "the chairman" });
  assert.deepEqual(await post({ text: "Yes." }, "NBF-1"), [409, { error: "a decision or an answer for NBF-1 is being written: send yours when it has been" }]);
  await answering;
  assert.equal((await post({ text: "Yes." }, "NBF-1"))[0], 404, "free again: this tracker has no NBF-1, so the route went on to read it");
  const refused = answerFixture();
  await refused.endsOn({ kind: "needs-human", reason: "Which wording?" });
  refused.control.refuseWrite = "Linear refused the update";
  await assert.rejects(refused.pool.answer("NBF-1", { answer: "Keep it.", who: "the chairman" }));
  assert.equal((await post({ text: "Yes." }, "NBF-1"))[0], 404, "a refused write releases the ticket too");
});

test("the board serves the route under its queue actions, with no run of the ticket on the board", async () => {
  const dir = tmpDir("decision-route-");
  const tracker = createFakeTracker([ticket("A11-1", "Intro.\n")]);
  const noop = () => {};
  const pool = { tick: async () => {}, reviewNewHeads: noop, stopWriterRun: noop, stop: noop, close: async () => {}, dismiss: async () => {}, remove: async () => {}, reconcile: async () => {}, ensureSession: async () => {},
    refreshTracker: async () => {}, watchFeedback: noop, releaseReviewers: noop, retargetStacked: noop, rebaseStacked: async () => {}, applyEdit: async () => {}, discardEdit: noop, respond: async () => {} };
  const settings = parseTicketSettings({ clones: { "nbl-ui-netbox": "/r/netbox" }, stateDir: dir, tickets: { port: 4747 } });
  const board = createBoard({ settings, source: tracker, codeHost: createFakeCodeHost(), key: "a".repeat(48), queuePath: join(dir, "queue.json"), choicePath: join(dir, "choice.json"), pool, now: () => NOW, version: "v0.1.0", next: () => null });
  assert.deepEqual(await board.api("POST", "/api/queue/A11-1/decision", { text: "Ship it behind a flag.", who: "the chairman" }), [200, { key: "A11-1", added: true, heading: "## Decisions (the chairman, 2026-12-04)" }]);
  assert.equal((await tracker.read("A11-1"))?.description, `Intro.\n\n${ENTRY}`);
  assert.deepEqual(board.store.get().entries, [], "the queue is not touched");
});
