// @ts-check
// module: which runs of the queue are live (starting or running), by one rule (A11-78, A11-504) -- PURE
//
// ONE RULE FOR "LIVE". `agent-org update` and the drain count the live runs to leave the instance alone while a worker is mid-turn (`liveRunCount`), and `agent-org mcp`'s `restart_board` names them to refuse a
// restart under one (`liveRunsOf`, which the queue view answers as `live`). Both read this module, so a writer run of any mode and the publish run count for both.
import { isLive, LIVE, type Phase, type Queue, writerLive, type WriterPhase } from "./queue-entries-and-outcomes.ts";

/** A live run, named for a person: a ticket's key (a batch by its tickets' keys), the publish run, or a writer run by its id, with its phase. */
export type LiveRun = Readonly<{ run: string; phase: Phase | WriterPhase }>;

/** How many runs are live, by {@link liveRunsOf}'s rule. `update` reads it to leave the instance alone while a worker is mid-turn (A11-78). PURE. */
export const liveRunCount = (queue: Queue): number => liveRunsOf(queue).length;

/**
 * The runs that are live (starting or running), each once: a batch's tickets are one run, the publish run counts while it is under way, and so does each writer run, whatever its mode. `agent-org mcp`'s
 * `restart_board` reads it to refuse a restart under a live run (A11-504). PURE.
 */
export function liveRunsOf(queue: Queue): LiveRun[] {
  const tickets = new Map<string, LiveRun>();
  for (const entry of queue.entries.filter(isLive)) {
    const id = entry.batch === undefined ? `ticket:${entry.ticket.key}` : `batch:${entry.batch}`;
    const held = tickets.get(id);
    tickets.set(id, { run: held === undefined ? entry.ticket.key : `${held.run}+${entry.ticket.key}`, phase: held?.phase ?? entry.phase });
  }
  const publish = queue.publish !== undefined && LIVE.has(queue.publish.phase) ? [{ run: `publish ${queue.publish.id}`, phase: queue.publish.phase }] : [];
  const writers = (queue.writers ?? []).filter(writerLive).map((writer) => ({ run: `writer ${writer.id}`, phase: writer.phase }));
  return [...tickets.values(), ...publish, ...writers];
}
