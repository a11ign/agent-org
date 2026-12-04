// @ts-check
// module: how much an `agent-org mcp` answer may say (A11-467) -- PURE
//
// AN AGENT READS EVERY BYTE IT IS SENT. `GET /api/queue` was 1.1 MB on the agents host, and an hourly check that read it raw spent its context on it. So a tool's concise answer is at most
// `CONCISE_BYTES` of UTF-8, and a list longer than fits says how many it left out and that `detail: true` lists them all. `detail: true` answers the full record, cut at `DETAIL_BYTES` with a line
// that says so, so even the full read cannot flood a session.

/** The most a concise answer says, in UTF-8 bytes. */
export const CONCISE_BYTES = 2048;

/** The most a `detail: true` answer says, in UTF-8 bytes. */
export const DETAIL_BYTES = 200 * 1024;

const bytesOf = (text: string): number => Buffer.byteLength(text, "utf8");

/** `text` cut to `limit` UTF-8 bytes, never inside a character, with a closing line that says it was cut and by how much; `text` itself when it fits. PURE. */
export function capText(text: string, limit: number): string {
  const size = bytesOf(text);
  if (size <= limit) return text;
  const closing = `\n[cut: ${size} bytes, shown up to ${limit}]`;
  let kept = text.slice(0, Math.max(0, limit - bytesOf(closing)));
  while (bytesOf(kept) + bytesOf(closing) > limit) kept = kept.slice(0, -1);
  return `${kept}${closing}`;
}

/**
 * A head line and as many of `lines` as fit in `limit` bytes, one per line, then "and N more" with the way to all of them when some are left out. `fromEnd` keeps the last lines rather than the first, for a log read
 * newest last. The head is always kept; a head over the limit is cut by {@link capText}. PURE.
 */
export function fitLines(head: string, lines: readonly string[], limit: number = CONCISE_BYTES, { fromEnd = false }: { fromEnd?: boolean } = {}): string {
  const ordered = fromEnd ? [...lines].reverse() : [...lines];
  const kept: string[] = [];
  let used = bytesOf(head);
  for (const [index, line] of ordered.entries()) {
    const left = ordered.length - index - 1;
    const more = left === 0 ? 0 : bytesOf(moreLine(left + 1));
    if (used + 1 + bytesOf(line) + more > limit) break;
    kept.push(line);
    used += 1 + bytesOf(line);
  }
  const dropped = ordered.length - kept.length;
  const shown = fromEnd ? kept.reverse() : kept;
  const tail = dropped === 0 ? [] : [moreLine(dropped)];
  const parts = fromEnd ? [head, ...tail, ...shown] : [head, ...shown, ...tail];
  return capText(parts.join("\n"), limit);
}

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

/** The full record as a `detail: true` answer: pretty JSON, cut at {@link DETAIL_BYTES}. PURE. */
export const detailText = (record: unknown): string => capText(JSON.stringify(record, null, 2), DETAIL_BYTES);
