import { enqueue, find, replace, type PlanFirst, type Queue, type RunChoice } from "./queue-entries-and-outcomes.ts";
import { logEvent } from "./run-log.ts";
import type { Ticket } from "../source.ts";

/**
 * What queuing a ticket already on the board did to its model and effort (A11-543):
 * `changed` for a queued run, which now starts on the new choice; `next-round` for a run that has started or finished, whose live round keeps the
 * choice it started on and whose next round takes the new one; `unchanged` when the choice was already the record's.
 */
export type RechooseOutcome = "changed" | "next-round" | "unchanged";

/** What `rechoose` did to one key: its outcome, and the choice the record held before. */
export type RechooseResult = Readonly<{ outcome: RechooseOutcome; from: RunChoice }>;

/** Ticket `key` is queued again on `choice` at `now`. */
export type Rechoice = Readonly<{ key: string; choice: RunChoice; now: number }>;

/** What the board holds for one key after a queue request, read back from the stored record: `queued` for a ticket the request added, otherwise what `rechoose` did. `from` is the choice the record held before, for `changed` and `next-round`. */
export type QueuedChoice = Readonly<{ key: string; outcome: "queued" | RechooseOutcome; model: string; effort: string; from?: RunChoice }>;

/**
 * The tickets a person's Queue sends, on `choice`, at `now`, and the plan-first choice the new ones are planned on, when they are. With `keepExisting`, a ticket already on
 * the queue keeps the choice it has: the request named none of its own, so `choice` is only the person's saved one, which is for new tickets.
 */
export type QueueRequest = Readonly<{ tickets: readonly Ticket[]; choice: RunChoice; now: number; planFirst: PlanFirst | null; keepExisting?: boolean }>;

/**
 * Queue the `request`'s tickets, as Queue does: each not on `queue` is added ({@link enqueue}, which throws, adding nothing, for a parent), and each already on it is
 * queued again on the request's choice ({@link rechoose}). The choices answer each ticket, read back from the queue they leave, never from the request. PURE.
 */
export function queueOnChoice(queue: Queue, request: QueueRequest): Readonly<{ queue: Queue; choices: readonly QueuedChoice[] }> {
  const { tickets, choice, now, planFirst, keepExisting = false } = request;
  const added = enqueue(queue, tickets, choice, now, planFirst);
  const again = tickets.filter(({ key }) => find(queue, key) !== undefined);
  const rechosen = again.reduce<Readonly<{ queue: Queue; results: ReadonlyMap<string, RechooseResult> }>>((so, { key }) => {
    const done = keepExisting ? kept(so.queue, key) : rechoose(so.queue, { key, choice, now });
    return done.result === undefined ? so : { queue: done.queue, results: new Map([...so.results, [key, done.result]]) };
  }, { queue: added, results: new Map() });
  return { queue: rechosen.queue, choices: tickets.flatMap(({ key }) => choiceRead(rechosen.queue, key, rechosen.results.get(key))) };
}

/** `queue` as it is, and the `unchanged` result for `key`, which is on it. PURE. */
function kept(queue: Queue, key: string): ReturnType<typeof rechoose> {
  const { model, effort } = find(queue, key)!;
  return { queue, result: { outcome: "unchanged", from: { model, effort } } };
}

/** The choice `queue` holds for `key`, with the `result` of `rechoose` on it (none for a key just added), or nothing when `key` is not on it. PURE. */
function choiceRead(queue: Queue, key: string, result: RechooseResult | undefined): QueuedChoice[] {
  const entry = find(queue, key);
  if (entry === undefined) return [];
  const { model, effort } = entry;
  const moved = result !== undefined && result.outcome !== "unchanged";
  return [{ key, outcome: result?.outcome ?? "queued", model, effort, ...(moved ? { from: result.from } : {}) }];
}

const sameChoice = (a: RunChoice, b: RunChoice): boolean => a.model === b.model && a.effort === b.effort;

/**
 * Queue the ticket of `again`, which is already on `queue`, on the choice it names. Only its `model` and `effort` change: its batch, blockers, plan, paths and every other
 * field stay. A run that has started or finished keeps its live round on what it started with, and every later round (a feedback round, a retry, the next step) reads the
 * entry's own fields, so the change is stored now and takes effect from its next round. A change is logged as `requeued` with `why: "choice"`, naming the old and the new; an
 * equal choice changes and logs nothing. A key not on the queue is left alone, and has no result. PURE.
 */
export function rechoose(queue: Queue, again: Rechoice): Readonly<{ queue: Queue; result: RechooseResult | undefined }> {
  const { key, choice, now } = again;
  const entry = find(queue, key);
  if (entry === undefined) return { queue, result: undefined };
  const from: RunChoice = { model: entry.model, effort: entry.effort };
  const to: RunChoice = { model: choice.model, effort: choice.effort };
  if (sameChoice(from, to)) return { queue, result: { outcome: "unchanged", from } };
  const started = entry.phase !== "queued";
  const logged = logEvent(replace(queue, key, (each) => ({ ...each, ...to })), key, now, { kind: "requeued", why: "choice", from, to, ...(started ? { next: true as const } : {}) });
  return { queue: logged, result: { outcome: started ? "next-round" : "changed", from } };
}
