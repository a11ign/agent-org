// @ts-check
// module: how much an `agent-org mcp` answer may say (A11-467) -- PURE
//
// AN AGENT READS EVERY BYTE IT IS SENT. `GET /api/queue` was 1.1 MB on the agents host, and an hourly check that read it raw spent its context on it. So a tool's concise answer is at most
// `CONCISE_BYTES` of UTF-8, and a list longer than fits says how many it left out and that `detail: true` lists them all. `detail: true` answers the full record as JSON of at most `DETAIL_BYTES`: a record
// over that is trimmed to fit by dropping whole items of the lists its tool names, and says under `omitted` how many it dropped and how to read them (A11-474). JSON text is never cut, since a cut lands
// inside a string and no parser reads the rest.

/** The most a concise answer says, in UTF-8 bytes. */
export const CONCISE_BYTES = 2048;

/** The most a `detail: true` answer says, in UTF-8 bytes. */
export const DETAIL_BYTES = 200 * 1024;

/** How many finished runs one page of `board_status`'s detail lists. A finished run on the host is a few KB, so a page stays well under {@link DETAIL_BYTES}. */
export const FINISHED_PAGE = 50;

const bytesOf = (text: string): number => Buffer.byteLength(text, "utf8");

/**
 * A head line and as many of `lines` as fit in `limit` bytes, one per line, then "and N more" with the way to all of them when some are left out. `fromEnd` keeps the last lines rather than the first, for a log read
 * newest last. The head is always kept; a head over the limit is cut by {@link capText}. PURE.
 */
export function fitLines(head: string, lines: readonly string[], limit: number = CONCISE_BYTES, { fromEnd = false }: { fromEnd?: boolean } = {}): string {
  const ordered = fromEnd ? [...lines].reverse() : [...lines];
  const kept = leadingLinesWithin(ordered, limit - bytesOf(head));
  const dropped = ordered.length - kept.length;
  const shown = fromEnd ? kept.reverse() : kept;
  const tail = dropped === 0 ? [] : [moreLine(dropped)];
  const parts = fromEnd ? [head, ...tail, ...shown] : [head, ...shown, ...tail];
  return capText(parts.join("\n"), limit);
}

/** The first of `lines` that fit in `room` bytes, each after a newline, keeping room for the "and N more" line while any line follows. PURE. */
function leadingLinesWithin(lines: readonly string[], room: number): string[] {
  let used = 0;
  for (const [index, line] of lines.entries()) {
    used += 1 + bytesOf(line);
    if (used + moreLineRoom(lines.length - index - 1) > room) return lines.slice(0, index);
  }
  return [...lines];
}

/** The bytes held back for the "and N more" line while `left` lines follow the one being placed. PURE. */
const moreLineRoom = (left: number): number => (left === 0 ? 0 : bytesOf(moreLine(left + 1)));

/** `text` cut to `limit` UTF-8 bytes, never inside a character, with a closing line that says it was cut and by how much; `text` itself when it fits. A `limit` too small for that line is answered with the line alone. PURE. */
export function capText(text: string, limit: number): string {
  const size = bytesOf(text);
  if (size <= limit) return text;
  const closing = `\n[cut: ${size} bytes, shown up to ${limit}]`;
  const room = limit - bytesOf(closing);
  let kept = text.slice(0, Math.max(0, room));
  while (kept !== "" && !isWholeWithin(kept, room)) kept = kept.slice(0, -1);
  return `${kept}${closing}`;
}

/** Whether `text` fits in `room` bytes and does not end in the first half of a surrogate pair. PURE. */
const isWholeWithin = (text: string, room: number): boolean => bytesOf(text) <= room && !/[\uD800-\uDBFF]$/u.test(text);

const moreLine = (count: number): string => `and ${count} more: call again with detail: true for all of them`;

/** One line of free text, its first line trimmed and cut to `chars` with an ellipsis, so a long reason does not take a whole answer. PURE. */
export function oneLine(text: string, chars = 160): string {
  const line = text.split("\n").map((part) => part.trim()).find((part) => part !== "") ?? "";
  return line.length > chars ? `${line.slice(0, chars - 1)}…` : line;
}

/** How long ago `at` was from `now`, as the board says a duration: `5 min`, `3 h 10 min`, `2 d 4 h`. PURE. */
export function agoWords(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/**
 * A list of a record that a `detail: true` answer may trim to fit: where it is (`path`, empty for a record that is itself the list), which items go first (`drop`: from the `front` of a list read oldest
 * first, from the `back` of a list ranked best first, or by a comparator that sorts the first to drop first), and the sentence that says how to read what was dropped (`get`, given the dropped items).
 * `keyOf` names a dropped item's ticket key, listed under `keys` so the caller can read each one.
 */
export type TrimmableList = Readonly<{
  path: readonly string[];
  drop: "front" | "back" | ((first: unknown, second: unknown) => number);
  get: (dropped: readonly unknown[]) => string;
  keyOf?: (item: unknown) => string | undefined;
}>;

/** What a `detail: true` answer says it left out of one list: how many, how to read them, and their keys when the list names them. */
export type OmittedList = Readonly<{ dropped: number; get: string; keys?: readonly string[] }>;

type Trimmed = Readonly<{ record: unknown; omitted: Readonly<Record<string, OmittedList>> }>;

const ITEMS = "items";
const pretty = (value: unknown): string => JSON.stringify(value, null, 2);
const fits = (text: string): boolean => bytesOf(text) <= DETAIL_BYTES;

/** The value at `path` in `record`. PURE. */
const valueAt = (record: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>((value, name) => (value !== null && typeof value === "object" ? (value as Record<string, unknown>)[name] : undefined), record);

/** The answer's text: the record with its `omitted` note when anything was dropped. PURE. */
const answerOf = ({ record, omitted }: Trimmed): string =>
  pretty(Object.keys(omitted).length === 0 ? record : { ...(record as Readonly<Record<string, unknown>>), omitted });

/**
 * The full record as a `detail: true` answer: pretty JSON of at most {@link DETAIL_BYTES}, which always parses. A record over the cap drops whole items of `lists`, in their order, as few as fit, and says
 * under a top-level `omitted` how many each lost and how to read them. A record that is itself a list is answered `{ items, omitted }` when it is trimmed. A record still over the cap with every list empty
 * is answered `{ omitted: { record: { bytes, limit, get: whole } } }`. PURE.
 */
export function detailText(record: unknown, lists: readonly TrimmableList[] = [], whole = "the same tool without detail: true"): string {
  const full = pretty(record);
  if (fits(full)) return full;
  const rooted = Array.isArray(record);
  const start: Trimmed = { record: rooted ? { [ITEMS]: record } : record, omitted: {} };
  let trimmed = start;
  for (const list of lists) {
    trimmed = trimList(trimmed, rooted && list.path.length === 0 ? { ...list, path: [ITEMS] } : list);
    if (fits(answerOf(trimmed))) return answerOf(trimmed);
  }
  return pretty({ omitted: { record: { bytes: bytesOf(full), limit: DETAIL_BYTES, get: whole } } });
}

/** `trimmed` with the fewest items of `list` dropped that bring its answer within the cap, found by a binary search over the count; every item dropped when none does. PURE. */
function trimList(trimmed: Trimmed, list: TrimmableList): Trimmed {
  const items = valueAt(trimmed.record, list.path);
  if (!Array.isArray(items) || items.length === 0) return trimmed;
  let [low, high] = [1, items.length];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(answerOf(dropping(trimmed, list, middle)))) high = middle;
    else low = middle + 1;
  }
  return dropping(trimmed, list, low);
}

/** `trimmed` with `count` items dropped from `list`, noted under the list's name. PURE. */
function dropping(trimmed: Trimmed, list: TrimmableList, count: number): Trimmed {
  const { kept, dropped } = splitDropped(valueAt(trimmed.record, list.path) as readonly unknown[], count, list.drop);
  const omitted = count === 0 ? trimmed.omitted : { ...trimmed.omitted, [list.path.join(".")]: omittedOf(list, dropped) };
  return { record: withValueAt(trimmed.record, list.path, kept), omitted };
}

/** What one list's note says of `dropped`. PURE. */
function omittedOf(list: TrimmableList, dropped: readonly unknown[]): OmittedList {
  const keys = list.keyOf === undefined ? [] : dropped.map(list.keyOf).filter((key): key is string => key !== undefined);
  return { dropped: dropped.length, get: list.get(dropped), ...(keys.length === 0 ? {} : { keys }) };
}

/** `items` split into what is kept, in its own order, and the first `count` to drop by `drop`. PURE. */
function splitDropped(items: readonly unknown[], count: number, drop: TrimmableList["drop"]): Readonly<{ kept: unknown[]; dropped: unknown[] }> {
  if (drop === "front") return { kept: items.slice(count), dropped: items.slice(0, count) };
  if (drop === "back") return { kept: items.slice(0, items.length - count), dropped: items.slice(items.length - count) };
  const order = items.map((item, index) => ({ item, index })).sort((first, second) => drop(first.item, second.item) || first.index - second.index);
  const droppedAt = new Set(order.slice(0, count).map(({ index }) => index));
  return { kept: items.filter((_, index) => !droppedAt.has(index)), dropped: order.slice(0, count).map(({ item }) => item) };
}

/** `record` with `value` at `path`, copying each object on the way so `record` is unchanged. PURE. */
function withValueAt(record: unknown, path: readonly string[], value: unknown): unknown {
  if (path.length === 0) return value;
  const [name, ...rest] = path;
  const object = record as Readonly<Record<string, unknown>>;
  return { ...object, [name]: withValueAt(object[name], rest, value) };
}
