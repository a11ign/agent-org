// no-token: gh -- the board's list view, in memory; nothing is read or spawned
import { test } from "node:test";
import assert from "node:assert/strict";
import { ATTENTION_KINDS, attentionItems } from "../needs-attention.ts";
import type { ViewEntry } from "../../ticket-mode/board-view/view-types-and-filters.ts";

const REPO = "agent-org";
const NOW = Date.parse("2026-12-05T13:00:00Z");
const MINUTE = 60_000;
const queuedRun = (key: string, over: Record<string, unknown> = {}) => ({ ticket: { key }, phase: "queued", projectRepo: REPO, paths: [`${REPO}:src/${key}.ts`], ...over }) as unknown as ViewEntry;
/** A run waiting on a person since `minutesAgo`, whose plan names the whole `src/` folder, with `over` laid on it. */
const personWaiting = (minutesAgo: number, over: Record<string, unknown> = {}) => ({ ticket: { key: "A11-508" }, phase: "running", projectRepo: REPO, paths: [`${REPO}:src/`],
  working: { reason: "waits on the session", at: NOW - minutesAgo * MINUTE, waiting: true, waits: [{ kind: "session" }] }, ...over }) as unknown as ViewEntry;
const itemsFor = (entries: readonly ViewEntry[]) => attentionItems({ asks: [], queue: { entries, max: 10 }, health: null }, NOW).filter(({ kind }) => kind === "queue-stalled");

test("A11-533: a run waiting on a person for 30 minutes, holding 3 queued tickets by overlap alone, is one queue-stalled item that names it and the count", () => {
  const entries = [personWaiting(30), queuedRun("A11-601"), queuedRun("A11-602"), queuedRun("A11-603")];
  assert.deepEqual(itemsFor(entries), [{
    kind: "queue-stalled", key: "A11-508", reason: "board starts nothing: 3 startable-but-for-overlap tickets wait on A11-508, which is waiting on a person", since: NOW - 30 * MINUTE,
    act: "answer_session_ask(key: \"A11-508\", result: \"<what you saw>\") or stop the run; the tickets start once it releases its hold",
  }]);
});

test("A11-533: a queued ticket held by a blocker, or not by the run, is not counted, and a run with none to count is not listed", () => {
  const blocked = queuedRun("A11-602", { blockers: [{ key: "A11-100", state: "started", status: "In Progress" }] });
  const elsewhere = queuedRun("A11-603", { paths: [`${REPO}:docs/x.md`] });
  assert.match(itemsFor([personWaiting(30), queuedRun("A11-601"), blocked, elsewhere])[0]?.reason ?? "", /: 1 startable-but-for-overlap ticket wait on A11-508/);
  assert.deepEqual(itemsFor([personWaiting(30), blocked, elsewhere]), [], "no ticket waits on it by overlap alone");
});

test("A11-533: the item waits the 20 minutes the list gives a stuck board, and only a run waiting on a person makes one", () => {
  assert.deepEqual(itemsFor([personWaiting(10), queuedRun("A11-601")]), [], "10 minutes is not yet stuck");
  assert.deepEqual(itemsFor([personWaiting(30, { working: { at: NOW - 30 * MINUTE, reason: "r", waiting: true, waits: [{ kind: "ciRun" }] } }), queuedRun("A11-601")]), [], "a CI wait ends by itself");
});

test("A11-533: a paused board lists no queue-stalled item: its paused item says why nothing starts", () => {
  const entries = [personWaiting(30), queuedRun("A11-601")];
  const items = attentionItems({ asks: [], queue: { entries, max: 10, paused: true }, health: null }, NOW);
  assert.deepEqual(items.map(({ kind }) => kind), ["not-starting"]);
});

test("A11-533: the queue-stalled item ranks after the board's not-starting item and before a pull request's conflict", () => {
  assert.ok(ATTENTION_KINDS.indexOf("not-starting") < ATTENTION_KINDS.indexOf("queue-stalled") && ATTENTION_KINDS.indexOf("queue-stalled") < ATTENTION_KINDS.indexOf("pull-conflict"));
});
