// @ts-check
// module: when a run's wait ends (A11-245, A11-272) -- the one rule the board's wake and the card's "until 16:30" both read. PURE. Like the rest of `board-view/`, it is sent to the browser as one script with its relative imports dropped.
import { clockOf } from "./update-banner.ts";

/** How long a run waiting on background work may sit idle past its `working` outcome, when the outcome gives no `until`: three hours. */
export const BACKGROUND_WAIT_MS = 3 * 60 * 60_000;

/** The time (ms) a waiting note's wait ends: the `until` its outcome gave, whatever it is, or {@link BACKGROUND_WAIT_MS} after the outcome file was written, so a newer outcome starts it again. PURE. */
export const deadlineOf = ({ at, until }: Readonly<{ at: number; until?: number }>): number => until ?? at + BACKGROUND_WAIT_MS;

/** When a waiting note's wait ends, as the card says it, `, until 16:30` (A11-272): the `until` its outcome gave, else three hours after it ({@link deadlineOf}); nothing when the note has no time. A wait past its deadline still says when it was due. PURE. */
export function untilOf(note: Readonly<{ at?: number; until?: number }>): string {
  if (note.at === undefined && note.until === undefined) return "";
  return `, until ${clockOf(deadlineOf({ at: note.at ?? 0, until: note.until }))}`;
}
