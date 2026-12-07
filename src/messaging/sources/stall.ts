// THE HELPERS THE WATCH'S SOURCES SHARE (a11ign/a11ign#2904, design #2899): `observe`, `instant`, `span`, `requireReader` and `withMeaning`.
// The file kept its name when its own two kinds went: A11-503 removed `stall:all-idle` and `stall:no-merge`, an ask to the chairman that only the
// disabled `messaging:watch` sent (ADR 0019). Ticket mode reports an idle board itself (`deliberateHold`, A11-472; `board_status` and
// `needs_attention`, A11-473).
//
// A LEAF, LIKE THE CORE: it imports siblings in `src/messaging/` and node's own, never the tool. THE READS ARE INJECTED (`readers`), so a test
// hands a fixture to the same code the host hands `gh` to, and nothing here waits, spawns or touches the network.
//
// **A READ THAT FAILS PRODUCES NO EVENT, AND SAYS SO.** `observe` turns a thrown reader into `cannot-ask` in the result and one log
// line. It never returns `resolved: true` for it (a false "all clear" would ONE-message the chairman "cleared" about something nobody
// looked at) and never an event (a false alarm). Absence is not proof: "could not ask" and "asked, and it is fine" are different values.

import { describeError } from "../ledger.ts";

const MINUTE_MS = 60_000;
/** The measured work-tick period (2.1 minutes), the unit "a tick is old" is counted in. */
export const TICK_INTERVAL_MS = 126_000;
const MINUTES_PER_HOUR = 60;

export type CannotAsk = { source: string; reason: string };
export type Observation = { events: Record<string, unknown>[]; cannotAsk: CannotAsk[] };

/**
 * Run ONE reader. A throw is `cannot-ask`: no event, one log line, and the result says which source and why.
 */
export async function observe(source: string, read: () => Promise<Record<string, unknown>[]> | Record<string, unknown>[], log: (line: string) => void): Promise<Observation> {
  try {
    return { events: await read(), cannotAsk: [] };
  } catch (error) {
    return unreadSource(source, error, log);
  }
}

function unreadSource(source: string, error: unknown, log: (line: string) => void): Observation {
  const reason = describeError(error);
  log(`cannot-ask ${source}: ${reason}`);
  return { events: [], cannotAsk: [{ source, reason }] };
}

export function requireReader(readers: Record<string, unknown>, name: string): Function {
  const read = readers[name];
  if (typeof read !== "function") throw new TypeError(`no reader named \`${name}\` is wired`);
  return read;
}

/**
 * WHAT A SENT INCIDENT MEANS, as a fixed table keyed by the event's own key (chairman point 2, #3424): the chairman who reads "main is red"
 * should not have to open anything to learn whether he must act. A TABLE AND NOT A COMPUTATION so the sentence cannot drift into a guess, and a key
 * with no entry says `not known` rather than a plausible sentence.
 */
export const IMPACT = Object.freeze({
  "incident:trunk-red": "Nothing can merge.",
  "incident:gate-crash": "No worker can be woken.",
  "incident:fleet-down": "Captures are paused.",
  "incident:fleet-drift": "A box off the pins manifest is out of capture until it reads as the manifest again.",
  "incident:ci-permission": "Pull requests waiting on the named workflows cannot get a passing check.",
});

const NOT_KNOWN = "not known";
const QUOTE_LIMIT = 200;

/** The open row that holds the fix, and the newest comment an org account left on it (absent: the org has said nothing there yet). */
export type FixRow = { number: number; comment?: { author: string; at: number | string; text: string } };
/** By the event's key; `null` is "no row is open", a throw is "could not ask". */
export type FixRowReader = (key: string) => Promise<FixRow | null> | FixRow | null;
export type FixReading = { status: "row"; row: FixRow } | { status: "none" } | { status: "unknown" };

/**
 * Append Impact and Being done to every event that says something STARTED, and Lasted to every one that says it ENDED. The key, `firstSeenAt` and
 * everything else the core reads are not touched, so the hold-down and the dedupe see the same event as before. A failed read is said on its own line
 * (`I could not read it`, `not known`) and never costs the event.
 */
export async function withMeaning(events: Record<string, unknown>[], readers: Record<string, unknown>, log: (line: string) => void, now: number): Promise<Record<string, unknown>[]> {
  return Promise.all(events.map(async (event) => {
    const key = String(event.key);
    const more = event.resolved === true ? await lastedLine(readers, key, now, log) : meaningLines(key, await readFix(readers, key, log), now);
    return { ...event, text: `${event.text}\n${more}` };
  }));
}

/**
 * How long a sent event stood. `readEpisodeStart(key)` answers with when the chairman was TOLD (the ledger's first send of the open episode), because the
 * source keeps no state of its own and a resolved reading no longer holds when the thing began. So it is a floor, and the line says `at least`.
 * `null` or a throw is `not known`: a duration nobody could read is never a short one.
 */
async function lastedLine(readers: Record<string, unknown>, key: string, now: number, log: (line: string) => void): Promise<string> {
  try {
    return await readLastedLine(readers, key, now);
  } catch (error) {
    log(`cannot-ask episode-start ${key}: ${describeError(error)}`);
    return `Lasted: ${NOT_KNOWN}.`;
  }
}

async function readLastedLine(readers: Record<string, unknown>, key: string, now: number): Promise<string> {
  if (typeof readers.readEpisodeStart !== "function") return `Lasted: ${NOT_KNOWN}.`;
  const told = await readers.readEpisodeStart(key);
  if (told === null) return `Lasted: ${NOT_KNOWN}.`;
  return `Lasted: at least ${span(now - instant(told, "episode start"))} (counted from the message that told you).`;
}

/**
 * Anything a reader hands over as a time, as epoch milliseconds. A reader that cannot give one is a reader that could not ask.
 */
export function instant(value: unknown, field: string): number {
  const ms = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) throw new TypeError(`${field}: ${JSON.stringify(value)} is not a time (epoch ms or an ISO string)`);
  return ms;
}

/** `6h 01m`, `42m`: how long a thing has stood, for a line a person reads. */
export function span(ms: number): string {
  const minutes = Math.floor(ms / MINUTE_MS);
  return minutes < MINUTES_PER_HOUR ? `${minutes}m` : `${Math.floor(minutes / MINUTES_PER_HOUR)}h ${String(minutes % MINUTES_PER_HOUR).padStart(2, "0")}m`;
}

/**
 * The two lines a SENT event carries beyond what started. A pure function of the key, one reading and the clock, so a test hands it a fixture.
 */
export function meaningLines(key: string, fix: FixReading, now: number): string {
  return `Impact: ${IMPACT[key as keyof typeof IMPACT] ?? NOT_KNOWN}\nBeing done: ${beingDoneLine(fix, now)}.`;
}

function beingDoneLine(fix: FixReading, now: number): string {
  if (fix.status === "none") return "nobody has picked this up yet";
  if (fix.status === "unknown") return "I could not read it";
  const { number, comment } = fix.row;
  if (comment === undefined) return `row #${number} is open for this and the org has not commented on it yet`;
  return `row #${number}, ${comment.author} ${span(now - (comment.at as number))} ago: "${quoted(comment.text)}"`;
}

/** The comment on one line, cut where a message must stop: a quote, not the comment. */
function quoted(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= QUOTE_LIMIT ? line : `${line.slice(0, QUOTE_LIMIT - 1)}\u2026`;
}

/**
 * What the org has done about an event, read once from the row the incident points at. `null` from the reader is the ONLY thing that says no row is
 * open: a reader that is not wired, throws or hands back something that is not a row is `unknown`, because absence is not proof.
 *
 * `readers.readFixRow(key)` is optional.
 */
async function readFix(readers: Record<string, unknown>, key: string, log: (line: string) => void): Promise<FixReading> {
  try {
    return await fixRowReading(readers, key);
  } catch (error) {
    log(`cannot-ask fix-row ${key}: ${describeError(error)}`);
    return { status: "unknown" };
  }
}

async function fixRowReading(readers: Record<string, unknown>, key: string): Promise<FixReading> {
  if (typeof readers.readFixRow !== "function") return { status: "unknown" };
  const row = await readers.readFixRow(key);
  if (row === null) return { status: "none" };
  const isMalformedRow = row === undefined || typeof row !== "object" || !Number.isInteger(row.number) || row.number <= 0;
  if (isMalformedRow) throw new TypeError(`not a row: ${JSON.stringify(row)?.slice(0, 80)}`);
  if (row.comment === undefined) return { status: "row", row: { number: row.number } };
  const { author, at, text } = row.comment;
  return { status: "row", row: { number: row.number, comment: { author: String(author), at: instant(at, "comment.at"), text: String(text) } } };
}
