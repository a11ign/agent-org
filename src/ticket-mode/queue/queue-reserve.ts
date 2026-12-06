// @ts-check
import { runActions } from "../board-view/pull-status-and-notes.ts";
import type { Entry, Queue } from "./queue-entries-and-outcomes.ts";
import { withoutKeys } from "../../lib/without-keys.ts";

/** When a pass runs and how long a run waits on files before it holds a reservation (`tickets.overlapReserveMinutes`), both in milliseconds. */
type Clock = Readonly<{ now: number; reserveAfterMs: number }>;

/**
 * The queue with each queued run's `overlapSince` and `reservedSince` as of `clock.now` (A11-556): a run that waits on files keeps the time it began to (`overlapSince`, whichever run it waits on, so a change of holder does not begin it
 * again), and holds a reservation (`reservedSince`) once that has lasted `clock.reserveAfterMs`. A run that waits on no files, or is not queued, has neither. Every run is judged against the queue as the pass found it, so two runs that reach
 * the limit together are told apart by when they were queued. The same queue, not a copy, when nothing changed, so a pass that finds the same waits writes nothing. PURE.
 * @param queue the queue as the pass left it
 * @param now the time of this pass
 * @param reserveAfterMs how long a run waits on files before it holds a reservation
 */
export function recordReservations(queue: Queue, now: number, reserveAfterMs: number): Queue {
  let changed = false;
  const entries = queue.entries.map((entry) => {
    const next = recordedAt(entry, queue.entries, { now, reserveAfterMs });
    if (next.overlapSince === entry.overlapSince && next.reservedSince === entry.reservedSince) return entry;
    changed = true;
    return next;
  });
  return changed ? { ...queue, entries } : queue;
}

/** `entry` with the times of a run that waits on files as of `clock`, judged against the queue `entries`, or without them when it waits on none. PURE. */
function recordedAt(entry: Entry, entries: readonly Entry[], clock: Clock): Entry {
  if (!waitsOnFiles(entry, entries)) return withoutKeys(entry, "overlapSince", "reservedSince");
  const since = entry.overlapSince ?? clock.now;
  const reserved = entry.reservedSince ?? (clock.now - since >= clock.reserveAfterMs ? clock.now : undefined);
  return { ...withoutKeys(entry, "reservedSince"), overlapSince: since, ...(reserved === undefined ? {} : { reservedSince: reserved }) };
}

/** Whether the queued run `entry` waits on files alone: Blocked on an overlap, or held by a reservation, and on no ticket that blocks it nor on its plan, which is what Start anyway can pass. `entries` is the queue. PURE. */
const waitsOnFiles = (entry: Entry, entries: readonly Entry[]): boolean => entry.phase === "queued" && runActions(entry, undefined, entries).includes("start-anyway");
