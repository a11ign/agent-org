// @ts-check
/**
 * Whether a run waits on a person (A11-533): a run in a declared `session` wait, which only the person's session answers. A run that sits on a dialog is mid-turn and may hold uncommitted edits, and a fleet job, a CI run, a
 * pull request or a ticket is machine work that ends by itself: none of them is a wait on a person. PURE. Like the rest of `board-view/`, it is sent to the browser as one script with its relative imports dropped.
 */
import type { ViewEntry } from "./view-types-and-filters.ts";

/** Whether `entry` is running and idle in a declared wait that names at least one ask for the person's session. PURE. */
export const waitsOnPerson = (entry: ViewEntry): boolean =>
  entry.phase === "running" && entry.working?.waiting === true && (entry.working.waits ?? []).some(({ kind }) => kind === "session");
