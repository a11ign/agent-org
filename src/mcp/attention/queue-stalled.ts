// @ts-check
/**
 * `needs_attention`'s queue-stalled item (A11-533): queued tickets that would start but for the files of a run that waits on a person. On 2026-12-05 A11-508's run sat for 2 hours in a session wait with no file known, and
 * every queued agent-org ticket waited on it "same repository, files not known". The board's "starts nothing it could" item missed it, because the overlap made every queued ticket count as not startable. A run waiting on
 * a person no longer holds files it has not named (`holderClaimOf`), so this mostly fires for one that holds named files; it also catches any return of the repository-wide hold. PURE.
 */
import { overlapWait } from "../../ticket-mode/board-view/overlap-hold.ts";
import { waitsOnPerson } from "../../ticket-mode/board-view/person-wait.ts";
import { waitsOn } from "../../ticket-mode/board-view/pull-status-and-notes.ts";
import type { ViewEntry } from "../../ticket-mode/board-view/view-types-and-filters.ts";
import type { AttentionItem } from "../needs-attention.ts";

/**
 * One item for each run of `entries` that has waited on a person for longer than `stuckMs` at `now` (counted from when it declared the wait) and holds queued tickets that nothing else holds: no blocker (`waitsOn` is empty),
 * and the run is the one their overlap waits on (`overlapWait`). PURE.
 */
export function queueStalledItems(entries: readonly ViewEntry[], now: number, stuckMs: number): AttentionItem[] {
  const queued = entries.filter(({ phase }) => phase === "queued");
  return entries.filter((holder) => waitsOnPerson(holder) && now - (holder.working?.at ?? now) > stuckMs).flatMap((holder) => {
    const key = holder.ticket.key;
    const held = queued.filter((entry) => waitsOn(entry, entries).length === 0 && overlapWait(entry, entries)?.key === key).length;
    if (held === 0) return [];
    const tickets = `${held} startable-but-for-overlap ticket${held === 1 ? "" : "s"}`;
    return [{ kind: "queue-stalled", key, reason: `board starts nothing: ${tickets} wait on ${key}, which is waiting on a person`, since: holder.working?.at ?? null,
      act: `answer_session_ask(key: "${key}", result: "<what you saw>") or stop the run; the tickets start once it releases its hold` } as const];
  });
}
