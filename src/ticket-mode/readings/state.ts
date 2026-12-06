// @ts-check
/**
 * What the readings source remembers (A11-548): `readings-state.json` in the board's state directory, for each reading by `name` the last two periods the board saw, oldest first, with the targets each missed. A target missed in two
 * periods ONE CADENCE APART is a repeated miss, which `needs_attention` lists as a `target-missed` item. Written whole, beside the old file, then renamed over it.
 *
 * TWO IN A ROW IS JUDGED HERE, from the periods the board has seen, not by the project that made the readings: the rule is generic ("a reading lists its misses") and the targets stay the project's data. A period the board did not see
 * (it was down for a whole week, or the project published none) breaks the run, and the next miss starts counting again. A reading of the same period seen again (the three Monday slots of one week) replaces what was kept of it, and
 * one of an earlier period than the newest kept is left out.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BoardSignal } from "../board-signals/store.ts";
import { daysBetween, type Miss, periodStart, type Reading } from "./reading.ts";

/** What is kept of one period's reading: the period, how long a period lasts, and the targets it missed. */
export type SeenReading = Readonly<{ period: string; cadenceDays: number; misses: readonly Miss[] }>;

/** The last two periods seen of each reading, by its name, oldest first. */
export type ReadingsRecord = Readonly<Record<string, readonly SeenReading[]>>;

/** How many periods are kept of a reading: two is all the rule needs. */
export const PERIODS_KEPT = 2;
/** After how many cadences from the later period, plus {@link LATE_GRACE_DAYS}, with no newer reading a repeated miss is no longer listed: a period with no reading breaks the run, as a period the board did not see does, and a reading that stopped coming is not a target the chairman can be told is still missed. */
export const STALE_AFTER_CADENCES = 2;
/** The days past {@link STALE_AFTER_CADENCES} that the next reading may be late before its absence breaks the run: a Monday reading arrives within the day the next period begins. */
export const LATE_GRACE_DAYS = 1;

/** What a signal says acts on it: nothing the board does. */
export const ACT = "no board action: a target the chairman set; the reading is in the announcements channel";

const MS_PER_DAY = 86_400_000;

/** The file the record is kept in, in the board's state directory `stateDir`. */
export const readingsStatePath = (stateDir: string): string => join(stateDir, "readings-state.json");

/** The record in `stateDir`, or none when there is no file. A file that cannot be read THROWS, and the caller says so: it is not read as an empty record without a word. */
export function loadReadings(stateDir: string): ReadingsRecord {
  const path = readingsStatePath(stateDir);
  if (!existsSync(path)) return {};
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed)) throw new Error(`${path} is not a record of the readings seen`);
  return parsed;
}

/** Replace the record in `stateDir` with `record`: written beside the old file, then renamed over it. */
export function saveReadings(stateDir: string, record: ReadingsRecord): void {
  const path = readingsStatePath(stateDir);
  const next = `${path}.next`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(next, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(next, path);
}

/**
 * `record` with `reading` seen: kept as the newest period, its twin of the same period replaced, and only the last {@link PERIODS_KEPT} periods held. A reading of an earlier period than the newest kept changes nothing. PURE.
 */
export function recordReading(record: ReadingsRecord, reading: Reading): ReadingsRecord {
  const seen: SeenReading = { period: reading.period, cadenceDays: reading.cadenceDays, misses: reading.misses };
  const kept = record[reading.name] ?? [];
  const newest = kept.at(-1);
  if (newest !== undefined && reading.period < newest.period) return record;
  const earlier = kept.filter((each) => each.period < reading.period);
  return { ...record, [reading.name]: [...earlier, seen].slice(-PERIODS_KEPT) };
}

/**
 * One `target-missed` signal for each target missed in the last two periods of a reading, when they are one cadence apart and the later is still fresh at `now`: `<label> missed two readings running: <value earlier> (<period earlier>),
 * <value later> (<period later>); target <target>`, dated from the later period. A period with a gap before it, a single period, a target met in the later period, and a later period whose next period has ended with no reading give none. Each reading of `record` is judged on its own. PURE.
 */
export function repeatedMisses(record: ReadingsRecord, now: number): BoardSignal[] {
  return Object.keys(record).sort().flatMap((name) => repeatedIn(record[name], now));
}

/** The signals of one reading's `seen` periods at `now`: those of its last two, when they are consecutive and fresh. PURE. */
function repeatedIn(seen: readonly SeenReading[], now: number): BoardSignal[] {
  const [earlier, later] = seen.slice(-PERIODS_KEPT);
  return earlier !== undefined && later !== undefined && isFreshRun(earlier, later, now) ? missedBoth(earlier, later) : [];
}

/** Whether `later` follows `earlier` by one of its cadences and is not stale at `now`: the reading of the period after it has not yet failed to come. PURE. */
const isFreshRun = (earlier: SeenReading, later: SeenReading, now: number): boolean => areConsecutive(earlier, later) && !isStale(later, now);

/** The targets `later` missed that `earlier` missed too, each as a signal. PURE. */
function missedBoth(earlier: SeenReading, later: SeenReading): BoardSignal[] {
  return later.misses.flatMap((miss) => {
    const before = earlier.misses.find((each) => each.id === miss.id);
    return before === undefined ? [] : [signalOf(before, miss, { earlier: earlier.period, later: later.period })];
  });
}

/** Whether `later` follows `earlier` by exactly one of `later`'s cadences. PURE. */
const areConsecutive = (earlier: SeenReading, later: SeenReading): boolean => daysBetween(earlier.period, later.period) === later.cadenceDays;

/** Whether `later`'s period began more than {@link STALE_AFTER_CADENCES} cadences and {@link LATE_GRACE_DAYS} before `now`: the period after it has ended with no reading, so the run is broken. PURE. */
const isStale = (later: SeenReading, now: number): boolean => now - (periodStart(later.period) ?? 0) > (STALE_AFTER_CADENCES * later.cadenceDays + LATE_GRACE_DAYS) * MS_PER_DAY;

/** The signal for a target missed as `before` in the earlier period and as `miss` in the later, named by the later reading's words; `periods` are the two periods' dates. PURE. */
function signalOf(before: Miss, miss: Miss, periods: Readonly<{ earlier: string; later: string }>): BoardSignal {
  const reason = `${miss.label} missed two readings running: ${before.value} (${periods.earlier}), ${miss.value} (${periods.later}); target ${miss.target}`;
  return { kind: "target-missed", key: null, reason, since: periodStart(periods.later), act: ACT };
}

/** Whether `value` is what {@link saveReadings} writes: lists of the periods seen, by reading name. PURE. */
function isRecord(value: unknown): value is ReadingsRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((list) => Array.isArray(list) && list.length <= PERIODS_KEPT && list.every(isSeen));
}

/** Whether `value` is a {@link SeenReading}: a real period, a whole cadence, and misses that each carry their four words. PURE. */
function isSeen(value: unknown): value is SeenReading {
  if (typeof value !== "object" || value === null) return false;
  const { period, cadenceDays, misses } = value as Record<string, unknown>;
  return typeof period === "string" && periodStart(period) !== null && Number.isInteger(cadenceDays) && Array.isArray(misses) && misses.every(isMiss);
}

function isMiss(value: unknown): value is Miss {
  if (typeof value !== "object" || value === null) return false;
  return ["id", "label", "value", "target"].every((field) => typeof (value as Record<string, unknown>)[field] === "string");
}
