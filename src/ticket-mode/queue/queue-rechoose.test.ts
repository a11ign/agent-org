/** A11-543: queuing a ticket already on the board changes its model and effort, or says plainly that it did not. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { finishedWith, ticketOf } from "../kept-pulls-fixture.ts";
import { emptyQueue } from "../queue.ts";
import { enqueue, find, replace, reviewRound, type Queue } from "./queue-entries-and-outcomes.ts";
import { queueOnChoice, rechoose, type QueueRequest } from "./queue-rechoose.ts";
import type { Ticket } from "../source.ts";
import { markRunning, markStarting } from "./queue-transitions.ts";
import { logOf } from "./run-log.ts";

const KEY = "A11-528";
const OPUS = { model: "opus", effort: "medium" };
const SONNET = { model: "sonnet", effort: "high" };
const NOW = 5_000;

/** A queue request for `tickets` on `SONNET`, with no plan first. */
const request = (tickets: readonly Ticket[]): QueueRequest => ({ tickets, choice: SONNET, now: NOW, planFirst: null });

/** `KEY` queued on `OPUS`, in a batch, behind a blocker, with a plan and paths: everything a re-queue must keep. */
const queued = (): Queue => replace(enqueue(emptyQueue(3), [ticketOf(KEY)], OPUS, 1_000), KEY, (entry) => ({
  ...entry, batch: "b1000-0", plan: { model: "opus", effort: "high" }, paths: ["src/a.ts"], waitsOn: [{ key: "A11-500", state: "started", status: "In Progress" }],
}) as typeof entry);

test("a queued ticket queued again on another model reads the new one, keeps its batch, blockers, plan and paths, and logs the old and the new", () => {
  const before = find(queued(), KEY)!;
  const { queue, result } = rechoose(queued(), { key: KEY, choice: SONNET, now: NOW });
  const entry = find(queue, KEY)!;
  assert.deepEqual([entry.model, entry.effort, result?.outcome, result?.from], ["sonnet", "high", "changed", OPUS]);
  assert.deepEqual({ ...entry, model: before.model, effort: before.effort }, before, "only the model and effort differ");
  assert.deepEqual(logOf(queue, KEY).at(-1), { kind: "requeued", why: "choice", from: OPUS, to: SONNET, at: NOW });
});

test("a running ticket queued again keeps the record's new choice for its next round, and says so", () => {
  const running = markRunning(markStarting(queued(), KEY, 2_000), KEY, "w1", "w1:p1");
  const { queue, result } = rechoose(running, { key: KEY, choice: SONNET, now: NOW });
  const entry = find(queue, KEY)!;
  assert.deepEqual([result?.outcome, entry.model, entry.effort, entry.phase], ["next-round", "sonnet", "high", "running"]);
  assert.deepEqual(logOf(queue, KEY).at(-1), { kind: "requeued", why: "choice", from: OPUS, to: SONNET, next: true, at: NOW });
  const round = reviewRound(entry, [], NOW);
  assert.deepEqual([round.model, round.effort], ["sonnet", "high"]);
});

test("a finished ticket queued again takes the new choice from its next round", () => {
  const finished = finishedWith(KEY, { kind: "checked", reason: "r" }, 3_000);
  const { queue, result } = rechoose(finished, { key: KEY, choice: { model: "opus", effort: "max" }, now: NOW });
  assert.deepEqual([result?.outcome, find(queue, KEY)!.model, find(queue, KEY)!.effort, logOf(queue, KEY).at(-1)?.kind === "requeued" && logOf(queue, KEY).at(-1)], ["next-round", "opus", "max",
    { kind: "requeued", why: "choice", from: SONNET, to: { model: "opus", effort: "max" }, next: true, at: NOW }]);
});

test("a ticket queued again on the choice it already has is unchanged, and logs nothing", () => {
  const same = replace(queued(), KEY, (entry) => ({ ...entry, ...SONNET }));
  const { queue, result } = rechoose(same, { key: KEY, choice: SONNET, now: NOW });
  assert.deepEqual([result?.outcome, queue === same, logOf(queue, KEY).length], ["unchanged", true, 1]);
});

test("a changed effort alone is a change, and a key not on the queue is left alone", () => {
  const { queue, result } = rechoose(queued(), { key: KEY, choice: { model: "opus", effort: "high" }, now: NOW });
  assert.deepEqual([result?.outcome, find(queue, KEY)!.model, find(queue, KEY)!.effort], ["changed", "opus", "high"]);
  assert.deepEqual(rechoose(queued(), { key: "A11-1", choice: SONNET, now: NOW }), { queue: queued(), result: undefined });
});

test("queueOnChoice adds a new ticket, changes one that is queued, and answers each from the queue it leaves", () => {
  const { queue, choices } = queueOnChoice(queued(), request([ticketOf(KEY), ticketOf("A11-529")]));
  assert.deepEqual(choices, [{ key: KEY, outcome: "changed", ...SONNET, from: OPUS }, { key: "A11-529", outcome: "queued", ...SONNET }]);
  assert.deepEqual(queue.entries.map(({ ticket, model, effort }) => [ticket.key, model, effort]), [[KEY, "sonnet", "high"], ["A11-529", "sonnet", "high"]]);
  assert.deepEqual(queueOnChoice(queue, request([ticketOf(KEY)])).choices, [{ key: KEY, outcome: "unchanged", ...SONNET }]);
});

test("queueOnChoice refuses a parent whole, so a ticket already queued is not changed either", () => {
  const parent = { ...ticketOf("A11-600"), children: ["A11-601"] };
  assert.throws(() => queueOnChoice(queued(), request([ticketOf(KEY), parent])), /A11-600 has 1 open sub-issue/);
});

test("queueOnChoice with keepExisting leaves a ticket already queued on its own choice and says it is unchanged, while a new ticket takes the choice", () => {
  const { queue, choices } = queueOnChoice(queued(), { ...request([ticketOf(KEY), ticketOf("A11-529")]), keepExisting: true });
  assert.deepEqual(choices, [{ key: KEY, outcome: "unchanged", ...OPUS }, { key: "A11-529", outcome: "queued", ...SONNET }]);
  assert.deepEqual([find(queue, KEY)!.model, logOf(queue, KEY).length], ["opus", 1]);
});
