// @ts-check
/**
 * The operator run's ledger (A11-555): `operator-runs.json` in the board's state directory, one record for each session the operator started, kept for {@link KEEP_DAYS} days. It is the operator's clock (the last run's `at`, so a board
 * restart does not reset the 30 minutes), its day's count (the runs of this UTC day), its memory of what it did to an item (so an item is not acted on again before a round it started has had time, and is routed to the chairman after
 * two actings), and the record of what each run cost and how its answer stood. Written beside the old file and renamed over it, as `board-filing.json` is. THE BOARD'S ALONE: no run writes it (`hook.ts` lists its name among the board's files).
 *
 * A leaf: it imports only `node:fs` and `node:path`, so the ticket hook, started for every tool call of every run, can name the file without loading the operator.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The ledger's file name, the board's to write: a run that names it is refused by the ticket hook. */
export const OPERATOR_LEDGER_FILE = "operator-runs.json";

/** How many days of runs are kept. */
export const KEEP_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How a run's session ended: `ok` (an answer that was read and checked), `unreadable` (no JSON object in the reply), `schema-mismatch` (an object that breaks the answer's shape), `timeout`, `over-budget` (`claude` stopped at
 * `maxBudgetUsd`) and `exit-nonzero` (`claude` failed). `asking` is a run that was asked and has not ended: a board that stopped meanwhile leaves it, and it still counts toward the clock and the day's runs.
 */
export type OperatorState = "asking" | "ok" | "unreadable" | "schema-mismatch" | "timeout" | "over-budget" | "exit-nonzero";

/** An item as a record names it: its kind and its subject, the ticket's key or, for an item of no ticket, what it is about (a pull request's address), or null for the board itself. */
export type ItemRef = Readonly<{ kind: string; key: string | null }>;

/** An action the board carried out, or tried: the item and the verb. */
export type Taken = ItemRef & Readonly<{ do: string }>;

/** An entry of the answer the board refused, and why; `tried` when the board's own tool was called and refused it, which counts as an attempt on the item. */
export type Refused = Taken & Readonly<{ why: string; tried: boolean }>;

/** One item routed to someone, and where. */
export type Routed = ItemRef & Readonly<{ to: "chairman" | "deciding-agent" | "filer"; why: string }>;

/** One run of the operator. */
export type RunRecord = Readonly<{
  at: number; model: string;
  /** The items the session was offered. */
  offered: readonly ItemRef[];
  /** The items the board routed itself, and those the model left with a route. */
  routed: readonly Routed[];
  actions: readonly Taken[];
  refused: readonly Refused[];
  state: OperatorState;
  /** What the session cost, from `claude`'s own result (`total_cost_usd`), 0 when it gave none. */
  costUsd: number;
}>;

/** The ledger: the runs of the last {@link KEEP_DAYS} days, oldest first. */
export type OperatorLedger = Readonly<{ runs: readonly RunRecord[] }>;

/** A ledger that holds nothing. */
export const EMPTY_LEDGER: OperatorLedger = { runs: [] };

/**
 * The path of the ledger in `stateDir`.
 * @param stateDir the board's state directory
 */
export const ledgerPath = (stateDir: string): string => join(stateDir, OPERATOR_LEDGER_FILE);

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isLedger = (value: unknown): value is OperatorLedger =>
  isPlainObject(value) && Array.isArray(value.runs) && value.runs.every((run) => isPlainObject(run) && typeof run.at === "number" && Array.isArray(run.actions) && Array.isArray(run.refused) && Array.isArray(run.routed) && Array.isArray(run.offered));

/**
 * The ledger in `stateDir`, or an empty one when there is no file. A file that cannot be read THROWS: read as empty, it would start a session at every turn and lose the day's count.
 * @param stateDir the board's state directory
 */
export function loadLedger(stateDir: string): OperatorLedger {
  const path = ledgerPath(stateDir);
  if (!existsSync(path)) return EMPTY_LEDGER;
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isLedger(parsed)) throw new Error(`${path} is not the operator's ledger, so no operator run starts until it is repaired or removed`);
  return parsed;
}

/**
 * Write `ledger` in `stateDir`, less the runs older than {@link KEEP_DAYS} days at `now`: to a temporary file beside the ledger, then renamed over it.
 * @param stateDir the board's state directory
 * @param ledger the ledger as the sweep holds it
 * @param now the time (ms)
 */
export function saveLedger(stateDir: string, ledger: OperatorLedger, now: number): void {
  const path = ledgerPath(stateDir);
  const next = `${path}.next`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(next, `${JSON.stringify({ runs: ledger.runs.filter(({ at }) => now - at < KEEP_DAYS * DAY_MS) }, null, 2)}\n`);
  renameSync(next, path);
}

/**
 * `ledger` with `run` appended, or, when a run of the same start time is there, replacing it. PURE.
 * @param ledger the ledger as the sweep holds it
 * @param run the run's record
 */
export const withRun = (ledger: OperatorLedger, run: RunRecord): OperatorLedger => ({ runs: [...ledger.runs.filter(({ at }) => at !== run.at), run] });

/** The UTC date of `at` (ms), `YYYY-MM-DD`: the day the cap counts by. PURE. */
export const utcDay = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** When the newest run of `ledger` started (ms), or null when none has. PURE. */
export const lastRunAt = (ledger: OperatorLedger): number | null => ledger.runs.reduce<number | null>((newest, { at }) => (newest === null || at > newest ? at : newest), null);

/** How many runs of `ledger` started on the UTC day of `now`. PURE. */
export const runsOnDay = (ledger: OperatorLedger, now: number): number => ledger.runs.filter(({ at }) => utcDay(at) === utcDay(now)).length;

/** Which item, when and how far back a question about the ledger's memory of an item is asked: the item `ref`, the time `now` (ms) and `windowMs` before it. */
export type Lookback = Readonly<{ ref: ItemRef; now: number; windowMs: number }>;

/**
 * The starts of the runs of `ledger`, within `look`'s window before its time, that acted on, or tried an action on, its item: an action taken, or one the board's own tool refused. An entry the board refused before any tool was
 * called (an action the item did not allow, one over the cap) is no attempt. Oldest first. PURE.
 */
export function actingsOn(ledger: OperatorLedger, look: Lookback): number[] {
  const same = (each: ItemRef): boolean => each.kind === look.ref.kind && each.key === look.ref.key;
  const acted = (run: RunRecord): boolean => run.actions.some(same) || run.refused.some((each) => each.tried && same(each));
  return ledger.runs.filter((run) => look.now - run.at < look.windowMs && acted(run)).map(({ at }) => at);
}
