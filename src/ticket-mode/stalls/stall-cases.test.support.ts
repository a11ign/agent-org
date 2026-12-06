// @ts-check
/**
 * Fixture runs, queues and pull requests for the stall tests (A11-552), at a fixed `NOW` so each age is exact. A run is a queue entry with only the fields the stall reads; the rest of an entry is the pool's.
 */
import type { ReviewState } from "../../plugins/contracts/code-host.ts";
import type { Entry, Queue } from "../queue/queue-entries-and-outcomes.ts";
import type { RunEvent } from "../queue/run-log.ts";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
/** 12:00 UTC on 2026-12-06. */
export const NOW = Date.parse("2026-12-06T12:00:00Z");

/** A run of ticket `key` in `phase`, with the fields of `over` on top. */
export const run = (key: string, phase: "queued" | "starting" | "running" | "finished", over: Record<string, unknown> = {}): Entry =>
  ({ ticket: { key }, repos: [], model: "opus", effort: "high", phase, ...over }) as unknown as Entry;

/** A queued event of a run, `ago` ms before {@link NOW}. */
export const queuedEvent = (ago: number): RunEvent => ({ kind: "queued", model: "opus", effort: "high", planFirst: false, at: NOW - ago });

/** A round event, `ago` ms before {@link NOW}. */
export const roundEvent = (ago: number): RunEvent => ({ kind: "round", cause: "feedback", reason: null, at: NOW - ago });

/** The queue holding `entries`, with the run logs `logs` by ticket key. */
export const queueOf = (entries: readonly Entry[], logs: Readonly<Record<string, readonly RunEvent[]>> = {}): Queue =>
  ({ entries, max: 3, paused: false, runLog: logs }) as unknown as Queue;

/**
 * `queue` with the slots and the pause it names.
 * @param queue the runs of the board
 * @param held the number of slots, and whether the board is paused
 */
export const queueWith = (queue: Queue, held: Partial<Pick<Queue, "max" | "paused">>): Queue => ({ ...queue, ...held });

/** A time `ago` ms before {@link NOW}, as the host prints it. */
export const hostTime = (ago: number): string => new Date(NOW - ago).toISOString();

/**
 * A pull request's review state as the host reads it: updated `updatedAgo` ms before {@link NOW}, with `checkEvents` in its view, by an author `trust` says is or is not the org's own.
 * @param updatedAgo how long before {@link NOW} it was updated
 * @param over the fields of the state, and `checkEvents` and `isDraft` of its view, that differ from a pull request of the org's own that is ready
 */
export const pullState = (updatedAgo: number, over: Partial<ReviewState> & Readonly<{ checkEvents?: readonly Record<string, unknown>[]; isDraft?: boolean }> = {}): ReviewState => {
  const { checkEvents = [], isDraft = false, ...state } = over;
  return { head: "abcdef1234567890", trust: "inside", settled: true, reviews: [], view: { updatedAt: hostTime(updatedAgo), isDraft, checkEvents }, ...state };
};
