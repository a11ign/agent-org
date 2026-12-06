// @ts-check
/**
 * The board's signals (A11-533): what the board's own reads found that needs attention, one list per source, in one file. THE SHARED POINT FOR A11-535 AND A11-534: a tracker near its issue limit (A11-535) and a workflow
 * whose runs never start (A11-534) are each found by a read on the board's side, not in the queue. Each source writes its own list here (`setSignals`), `GET /api/board-signals` serves them all, and `needs_attention` lists
 * each as an item. A new source adds its kind and its source name, and edits nothing else.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The kinds of signal, each one item kind of `needs_attention`. */
export const BOARD_SIGNAL_KINDS = ["tracker-full", "workflow-not-starting", "ticketless-pull", "approval-not-covering-head", "unread-pull", "stalled", "target-missed", "filing-held", "idle-fill-cap"] as const;
export type BoardSignalKind = (typeof BOARD_SIGNAL_KINDS)[number];

/** The sources that write signals, each replacing its own list. */
export const BOARD_SIGNAL_SOURCES = ["tracker-upkeep", "workflow-startups", "ticketless-pulls", "approval-coverage", "unread-pulls", "stalls", "readings", "board-filing", "idle-fill"] as const;
export type BoardSignalSource = (typeof BOARD_SIGNAL_SOURCES)[number];

/**
 * One signal: its kind, the ticket it is about (null for the board itself), why in the board's words, since when (ms, or null), and what acts on it. `target` (A11-552, shared with A11-554) is what the signal is about, for a source to
 * dedupe on: a pull request's address, or a run's ticket key. A source that sets none is matched on its key and its words; a file written before the field existed reads as one that sets none.
 */
export type BoardSignal = Readonly<{ kind: BoardSignalKind; key: string | null; reason: string; since: number | null; act: string; target?: string }>;

/** The file: each source's signals. */
export type BoardSignalsFile = Readonly<Partial<Record<BoardSignalSource, readonly BoardSignal[]>>>;

/** The file the signals are kept in, in the board's state directory `stateDir`. */
export const boardSignalsPath = (stateDir: string): string => join(stateDir, "board-signals.json");

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const isSignal = (value: unknown): value is BoardSignal => isPlainObject(value) && BOARD_SIGNAL_KINDS.includes(value.kind as BoardSignalKind) && (value.key === null || typeof value.key === "string")
  && typeof value.reason === "string" && (value.since === null || typeof value.since === "number") && typeof value.act === "string" && (value.target === undefined || typeof value.target === "string");

/**
 * Whether `value` is what {@link setSignals} writes: each known source a list of signals. A source this version does not know (one a newer release wrote, before a roll back) is left unread rather than refused: refused,
 * it would stop every source's signals being read or written until the file was deleted (A11-542).
 */
const isSignalsFile = (value: unknown): value is BoardSignalsFile => isPlainObject(value)
  && BOARD_SIGNAL_SOURCES.every((source) => value[source] === undefined || (Array.isArray(value[source]) && value[source].every(isSignal)));

/** Every source's signals in `stateDir`, in the order of {@link BOARD_SIGNAL_SOURCES}; none for a missing file. A file that cannot be read THROWS. */
export const loadSignals = (stateDir: string): BoardSignal[] => {
  const file = loadFile(stateDir);
  return BOARD_SIGNAL_SOURCES.flatMap((source) => file[source] ?? []);
};

/**
 * Replace `source`'s signals in `stateDir` with `signals`, leaving the other sources' as they are: the whole file is written beside the old one, to a temporary file of the source's own, then renamed over it. The read, the write and
 * the rename are one synchronous step, and the sweep runs its sources one at a time (`syncBoardSignals`), so no source's list is lost to another's write.
 */
export function setSignals(stateDir: string, source: BoardSignalSource, signals: readonly BoardSignal[]): void {
  const path = boardSignalsPath(stateDir);
  const next = `${path}.${source}.next`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(next, `${JSON.stringify({ ...loadFile(stateDir), [source]: signals }, null, 2)}\n`);
  renameSync(next, path);
}

/** The file in `stateDir` as written, or none when there is no file. One that cannot be read THROWS: read as empty it would say nothing needs attention. */
function loadFile(stateDir: string): BoardSignalsFile {
  const path = boardSignalsPath(stateDir);
  if (!existsSync(path)) return {};
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isSignalsFile(parsed)) throw new Error(`${path} is not a record of the board's signals`);
  return parsed;
}
