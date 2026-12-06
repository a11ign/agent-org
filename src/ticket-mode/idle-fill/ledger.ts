// @ts-check
/**
 * The idle fill's ledger (A11-559): `idle-fill.json` in the board's state directory, `{ day, keys }`: the UTC day (`YYYY-MM-DD`) and the ticket of each run the fill queued that day, in order. The count against `tickets.idleFill.perDay` is
 * the length of `keys`, so a board restart keeps it, and a new UTC day starts at 0. THE BOARD'S ALONE: no run writes it (`hook.ts` lists its name among the board's files).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { utcDay } from "../board-filing/ledger.ts";

/** The ledger's file name, the board's to write: a run that names it is refused by the ticket hook. */
export const IDLE_FILL_FILE = "idle-fill.json";

/** The UTC day and the tickets queued on it, one key for each run queued. */
export type IdleFillLedger = Readonly<{ day: string; keys: readonly string[] }>;

/** Where the ledger is read and written: the file in the board's state directory, or a test's memory. */
export type LedgerStore = Readonly<{ read: () => IdleFillLedger; write: (ledger: IdleFillLedger) => void }>;

/**
 * How many runs the fill queued on the UTC day of `now`. PURE.
 * @param ledger the ledger as it stands
 * @param now the time (ms)
 */
export const queuedToday = (ledger: IdleFillLedger, now: number): number => (ledger.day === utcDay(now) ? ledger.keys.length : 0);

/**
 * The ledger once the fill queued `keys` at `now`: today's keys with them added, or only them when the ledger is of an earlier day. PURE.
 * @param ledger the ledger as it stands
 * @param added the tickets queued and the time (ms)
 */
export function withQueued(ledger: IdleFillLedger, added: Readonly<{ keys: readonly string[]; now: number }>): IdleFillLedger {
  const day = utcDay(added.now);
  return { day, keys: [...(ledger.day === day ? ledger.keys : []), ...added.keys] };
}

const isLedger = (value: unknown): value is IdleFillLedger => typeof value === "object" && value !== null && !Array.isArray(value)
  && typeof (value as IdleFillLedger).day === "string" && Array.isArray((value as IdleFillLedger).keys) && (value as IdleFillLedger).keys.every((key) => typeof key === "string");

/**
 * The ledger kept in `stateDir`: an empty one when there is no file, and a THROW for a file that cannot be read, since read as empty it would let the fill queue past its cap. Written beside the old file and renamed over it.
 * @param stateDir the board's state directory
 */
export function fileLedger(stateDir: string): LedgerStore {
  const path = join(stateDir, IDLE_FILL_FILE);
  return { read: () => readLedger(path), write: (ledger) => writeLedger(path, ledger) };
}

/**
 * The ledger in the file at `path`, an empty one when there is none; a file that is not a ledger THROWS.
 * @param path the ledger's file
 */
function readLedger(path: string): IdleFillLedger {
  if (!existsSync(path)) return { day: "", keys: [] };
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isLedger(parsed)) throw new Error(`${path} is not the idle fill's ledger`);
  return parsed;
}

/**
 * Write `ledger` beside the file at `path` and rename it over the file, so a reader never sees half of it.
 * @param path the ledger's file
 * @param ledger what the file holds from now on
 */
function writeLedger(path: string, ledger: IdleFillLedger): void {
  const next = `${path}.next`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(next, `${JSON.stringify(ledger, null, 2)}\n`);
  renameSync(next, path);
}
