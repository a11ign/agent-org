// @ts-check
/**
 * What the board says of its idle fill (A11-559), in one place: the Runs page's pool bar and `board_status` read these words. PURE, and without a Node import, since the page runs this folder.
 */

/** The idle fill as the board shows it: whether it is on, the runs it queued on this UTC day, and the cap `tickets.idleFill.perDay` sets. */
export type IdleFillFigure = Readonly<{ on: boolean; count: number; cap: number }>;

/**
 * The words for the idle fill: `Idle fill: off` when it is off, `Idle fill: cap reached` at the cap, and otherwise `Idle fill: <n> of <cap> today`. PURE.
 * @param figure the idle fill's count and cap
 */
export function idleFillText(figure: IdleFillFigure): string {
  if (!figure.on) return "Idle fill: off";
  return figure.count >= figure.cap ? "Idle fill: cap reached" : `Idle fill: ${figure.count} of ${figure.cap} today`;
}
