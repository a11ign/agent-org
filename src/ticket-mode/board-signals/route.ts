// @ts-check
/** `GET /api/board-signals` (A11-533): the board's signals, as `needs_attention` reads them. */
import { type BoardSignal, loadSignals } from "./store.ts";

/** What the route answers: the board's clock as it read them, and every source's signals. */
export type BoardSignalsView = Readonly<{ at: number; signals: readonly BoardSignal[] }>;

/** What the route needs of the board: where its state is, and its clock. */
export type BoardSignalsBoard = Readonly<{ stateDir: string; now: () => number }>;

/** `GET /api/board-signals` from `board`'s state, or undefined when `method` and `path` name another route. A file that cannot be read THROWS, which the board answers with a 500 and the sentence: an empty answer would say nothing needs attention. */
export function boardSignalsRoute(board: BoardSignalsBoard, method: string, path: string): [number, BoardSignalsView] | undefined {
  if (method !== "GET" || path !== "/api/board-signals") return undefined;
  return [200, { at: board.now(), signals: loadSignals(board.stateDir) }];
}
