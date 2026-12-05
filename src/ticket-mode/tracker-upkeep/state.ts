// @ts-check
/**
 * The tracker upkeep's record (A11-535): `tracker-upkeep.json` in the board's state directory. It holds the last count of the tickets the tracker holds against its plan's limit, when the last archive pass ran, and the
 * tracker's refusal of a new ticket, until a count reads below the limit or a ticket is filed. Written whole, beside the old file, then renamed over it.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The tracker's refusal of a new ticket: when (ms), and the first line of its words. */
export type Refusal = Readonly<{ at: number; message: string }>;

/**
 * What the upkeep recorded: when it last counted (ms, null before the first count), how many tickets the tracker held then and its plan's limit (null for none, or before the first count), when the last archive pass ran
 * (ms, null before the first), and the refusal of a new ticket, while it stands.
 */
export type TrackerUpkeep = Readonly<{ countedAt: number | null; active: number | null; limit: number | null; archivedAt: number | null; refused?: Refusal }>;

/** The record before anything was counted, archived or refused. */
export const NO_UPKEEP: TrackerUpkeep = Object.freeze({ countedAt: null, active: null, limit: null, archivedAt: null });

/** The file the record is kept in, in the board's state directory `stateDir`. */
export const trackerUpkeepPath = (stateDir: string): string => join(stateDir, "tracker-upkeep.json");

/**
 * Read the record in `stateDir`, give it to `change`, and write back what `change` answers, with nothing awaited in between, so a refusal the write route records and a count the sweep records do not lose each other.
 * Returns the record as it now is.
 */
export function changeUpkeep(stateDir: string, change: (upkeep: TrackerUpkeep) => TrackerUpkeep): TrackerUpkeep {
  const after = change(loadUpkeep(stateDir));
  saveUpkeep(stateDir, after);
  return after;
}

/** The record in `stateDir`, or {@link NO_UPKEEP} when there is none. A file that cannot be read THROWS: read as empty, a refusal in it would be lost, and the board would say nothing needs attention. */
export function loadUpkeep(stateDir: string): TrackerUpkeep {
  const path = trackerUpkeepPath(stateDir);
  if (!existsSync(path)) return NO_UPKEEP;
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isUpkeep(parsed)) throw new Error(`${path} is not a record of the tracker's upkeep`);
  return parsed;
}

/** Replace the record in `stateDir` with `upkeep`: written beside the old file, then renamed over it. */
export function saveUpkeep(stateDir: string, upkeep: TrackerUpkeep): void {
  const path = trackerUpkeepPath(stateDir);
  const next = `${path}.next`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(next, `${JSON.stringify(upkeep, null, 2)}\n`);
  renameSync(next, path);
}

/** Whether `value` is what {@link saveUpkeep} writes. PURE. */
function isUpkeep(value: unknown): value is TrackerUpkeep {
  if (typeof value !== "object" || value === null) return false;
  const { countedAt, active, limit, archivedAt, refused } = value as Record<string, unknown>;
  return [countedAt, active, limit, archivedAt].every(isNumberOrNull) && (refused === undefined || isRefusal(refused));
}

/** Whether `value` is a number or null. PURE. */
const isNumberOrNull = (value: unknown): boolean => value === null || typeof value === "number";

/** Whether `value` is a {@link Refusal}. PURE. */
const isRefusal = (value: unknown): value is Refusal => typeof value === "object" && value !== null
  && typeof (value as Refusal).at === "number" && typeof (value as Refusal).message === "string";
