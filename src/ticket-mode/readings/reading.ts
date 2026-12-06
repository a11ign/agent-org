// @ts-check
/**
 * The reading contract, version 1 (A11-548): a small JSON document a project produces each period, which the board announces to the chairman once and turns a miss seen in two periods running into a board signal. THE ONE PLACE THE
 * SHAPE IS WRITTEN: a project that makes a reading (a11ign's CI-health table and its calls-and-dollars figures) restates it as a fixture in its own tests, naming this file, because no repository imports another's code (ADR 0045).
 *
 * ```json
 * { "schema": 1, "name": "ci-health", "title": "CI health", "period": "2026-11-30", "cadenceDays": 7, "text": "<plain text>",
 *   "misses": [ { "id": "a11ign/a11ign firstRunPassRate", "label": "a11ign/a11ign: First-run pass rate", "value": "72%", "target": "at least 80%" } ] }
 * ```
 *
 * `name` is `[a-z0-9-]+` of at most {@link MAX_NAME} characters and names the reading for good: the announcement's key and the run of misses are both kept by it. `title` (optional) heads the announcement; without it the name is the title. `period` is the UTC date the period
 * starts, and `cadenceDays` how many days one period lasts. `text` is plain text of at most {@link MAX_TEXT} characters, with no markdown table (Telegram shows the pipes as pipes). `misses` lists only the targets MISSED in this
 * period, never one that could not be read or was not read here: a target that was not measured is not a miss, and must not start or continue a run.
 */

/** The only `schema` this reads: a reading of another is refused, and a project's newer reading is then not announced until the board is updated. */
export const READING_SCHEMA = 1;
/** The artifact a project publishes its reading as, and the file in it: what the board looks for in each repository it serves. */
export const READING_ARTIFACT = "board-reading";
export const READING_FILE = "reading.json";
/** The directory of `<name>.json` readings that `reading:put` writes, under the board's state directory, which the board reads. */
export const READINGS_DIRECTORY = "readings";
/** The most characters of `text`: the announcement adds a title and a closing line, and stays under a Telegram message's 4,096. */
export const MAX_TEXT = 3500;
/** The most misses one reading lists, and the most characters of each of a miss's words and of the title: a reading is a few lines, so a larger one is a mistake and is refused rather than cut. */
export const MAX_MISSES = 100;
export const MAX_WORD = 300;
/** The longest cadence read: a year. A cadence past it is a typo for a period no board would wait on. */
export const MAX_CADENCE_DAYS = 366;
/** The most characters of `name`: it is part of the announcement's ledger key, which the messenger holds to 200, and of a file name. */
export const MAX_NAME = 64;

const MS_PER_DAY = 86_400_000;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PERIOD = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A line of a markdown table: pipes at both ends. A reading's text has none, because a chat shows the pipes as they are. */
const TABLE_ROW = /^\s*\|.*\|\s*$/m;
const MISS_FIELDS = ["id", "label", "value", "target"] as const;

/** One target missed in a reading's period. `id` names the target for good, so the same target in two periods is found by it; `label`, `value` and `target` are the words the chairman reads. */
export type Miss = Readonly<{ id: string; label: string; value: string; target: string }>;

export type Reading = Readonly<{
  schema: typeof READING_SCHEMA;
  name: string;
  title?: string;
  period: string;
  cadenceDays: number;
  text: string;
  misses: readonly Miss[];
}>;

/** A reading that was read, or why it was not: one sentence, naming the field, which the board logs beside the reading's source. */
export type ReadingParse = Readonly<{ ok: true; reading: Reading }> | Readonly<{ ok: false; reason: string }>;

type Fields = Readonly<Record<string, unknown>>;

const refuse = (reason: string): ReadingParse => ({ ok: false, reason });
const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isWord = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && value.length <= MAX_WORD;

/** The reading in `text`, as a file or an artifact held it, or why it is not one. A text that is not JSON is refused with the parser's own reason. PURE. */
export function parseReadingText(text: string): ReadingParse {
  try {
    return parseReading(JSON.parse(text));
  } catch (error) {
    return refuse(`it is not valid JSON (${error instanceof Error ? error.message : "unreadable"})`);
  }
}

/** The reading `value` is, or the one reason it is not. Only the contract's own fields are kept: an extra one in a newer reading is left unread, not refused. PURE. */
export function parseReading(value: unknown): ReadingParse {
  if (!isObject(value)) return refuse("it is not a JSON object");
  const problem = problemWith(value);
  return problem === null ? { ok: true, reading: readingOf(value) } : refuse(problem);
}

/** The first thing wrong with the `fields` of a reading, or null when each is what the contract says. PURE. */
function problemWith(fields: Fields): string | null {
  return problemWithHeader(fields) ?? problemWithText(fields.text) ?? problemWithMisses(fields.misses);
}

/** What is wrong with the `schema`, `name`, `title`, `period` or `cadenceDays` of a reading, or null. PURE. */
function problemWithHeader({ schema, name, title, period, cadenceDays }: Fields): string | null {
  return problemWithSchema(schema) ?? problemWithName(name) ?? problemWithTitle(title) ?? problemWithPeriod(period) ?? problemWithCadence(cadenceDays);
}

function problemWithSchema(schema: unknown): string | null {
  return schema === READING_SCHEMA ? null : `schema is ${JSON.stringify(schema)}, and this board reads only ${READING_SCHEMA}`;
}

function problemWithName(name: unknown): string | null {
  return typeof name === "string" && name.length <= MAX_NAME && NAME.test(name) ? null : `name must be lower-case words of letters and digits joined by hyphens, at most ${MAX_NAME} characters`;
}

function problemWithTitle(title: unknown): string | null {
  return title === undefined || isWord(title) ? null : `title must be text of 1 to ${MAX_WORD} characters when it is given`;
}

function problemWithPeriod(period: unknown): string | null {
  return typeof period === "string" && periodStart(period) !== null ? null : "period must be a UTC date written YYYY-MM-DD";
}

function problemWithCadence(cadenceDays: unknown): string | null {
  const whole = Number.isInteger(cadenceDays) && (cadenceDays as number) >= 1 && (cadenceDays as number) <= MAX_CADENCE_DAYS;
  return whole ? null : `cadenceDays must be a whole number of days from 1 to ${MAX_CADENCE_DAYS}`;
}

/** What is wrong with `text`, or null when it is a reading's text. PURE. */
function problemWithText(text: unknown): string | null {
  if (typeof text !== "string" || text.trim() === "") return "text must be non-empty text";
  if (text.length > MAX_TEXT) return `text is ${text.length} characters, and at most ${MAX_TEXT} are read`;
  return TABLE_ROW.test(text) ? "text must be plain text with no markdown table" : null;
}

/** What is wrong with `misses`, the first miss that is not one or the first that repeats an `id`, or null for a list of misses. PURE. */
function problemWithMisses(misses: unknown): string | null {
  if (!Array.isArray(misses)) return "misses must be a list, empty when no target was missed";
  if (misses.length > MAX_MISSES) return `misses lists ${misses.length}, and at most ${MAX_MISSES} are read`;
  return misses.map((miss, at) => problemWithMiss(miss, at, misses.slice(0, at))).find((problem) => problem !== null) ?? null;
}

/** What is wrong with `miss`, the `at`th of the list, given the misses `earlier` in it, or null. PURE. */
function problemWithMiss(miss: unknown, at: number, earlier: readonly unknown[]): string | null {
  if (!isMiss(miss)) return `misses[${at}] must have an id, a label, a value and a target, each text of 1 to ${MAX_WORD} characters`;
  return earlier.some((before) => isObject(before) && before.id === miss.id) ? `misses[${at}] repeats the id ${JSON.stringify(miss.id)}` : null;
}

const isMiss = (value: unknown): value is Miss => isObject(value) && MISS_FIELDS.every((field) => isWord(value[field]));

/** The reading of `fields`, which {@link problemWith} found nothing wrong with: the contract's own fields and no others. PURE. */
function readingOf(fields: Fields): Reading {
  const { name, title, period, cadenceDays, text, misses } = fields as Record<string, any>;
  return { schema: READING_SCHEMA, name, ...(title === undefined ? {} : { title }), period, cadenceDays, text, misses: misses.map(({ id, label, value, target }: Miss) => ({ id, label, value, target })) };
}

/** How many whole days `later` comes after `earlier` (two periods), or null when either is not a date. PURE. */
export function daysBetween(earlier: string, later: string): number | null {
  const [from, to] = [periodStart(earlier), periodStart(later)];
  return from === null || to === null ? null : Math.round((to - from) / MS_PER_DAY);
}

/** The time `period` starts (ms, UTC), or null when it is not a real calendar date written `YYYY-MM-DD`. PURE. */
export function periodStart(period: string): number | null {
  const parts = PERIOD.exec(period);
  if (parts === null) return null;
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const at = Date.UTC(year, month - 1, day);
  const back = new Date(at);
  return back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === day ? at : null;
}
