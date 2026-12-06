// @ts-check
/**
 * What `GET /api/queue` carries of the idle fill (A11-559): its count of the day beside the cap, read from the ledger each time, as the After-merge count is. The pool bar and `board_status` word it (`board-view/idle-fill-text.ts`).
 */
import type { IdleFillFigure } from "../board-view/idle-fill-text.ts";
import type { TicketSettings } from "../settings.ts";
import { fileLedger, queuedToday } from "./ledger.ts";

/**
 * The idle fill's field of the queue view: none when its ledger cannot be read, since a wrong 0 would look like a fill that has not run.
 * @param settings the board's settings: the idle fill's switch and cap, and the state directory the ledger is in
 * @param now the time (ms)
 */
export function idleFillQueueView(settings: Pick<TicketSettings, "idleFill" | "stateDir">, now: number): Readonly<{ idleFill?: IdleFillFigure }> {
  try {
    return { idleFill: { on: settings.idleFill.enabled, count: queuedToday(fileLedger(settings.stateDir).read(), now), cap: settings.idleFill.perDay } };
  } catch {
    return {};
  }
}
