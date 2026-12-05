// @ts-check
/**
 * Whether a session ask asks the person's session to watch something over time (A11-533). PURE. A11-508's run declared a session ask that needed 24 hours of hourly observations, and its wait held every agent-org ticket
 * for 2 hours. A session ask is for something the session does now; an observation over time is an After-merge check, which the org runs itself after release. The outcome check refuses a `working` outcome that declares
 * such an ask (`longAskRefusal`), which the Stop hook sends back; the board's own reread of an outcome already declared does not, so a run that waits on one when this ships keeps waiting.
 */
import type { Wait } from "./wait-types.ts";

/** The longest watch a session ask may ask for: an hour, above `needs_attention`'s 20 minutes stuck and well above a command, a read of the board or a live check. */
export const MAX_SESSION_WATCH_MS = 60 * 60_000;

const MINUTE_MS = 60_000;
const UNIT_MS: Readonly<Record<string, number>> = { minute: MINUTE_MS, hour: 60 * MINUTE_MS, day: 24 * 60 * MINUTE_MS, week: 7 * 24 * 60 * MINUTE_MS };
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

/** A duration after a word that makes it a span: "for the next 24 hours", "over 2 days", "for a week", "for the next day". */
const SPAN = /\b(?:for|over|during|throughout|across)\s+(?:(?:the\s+)?(?:next|following)\s+)?(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)?\s*(minute|hour|day|week)s?\b/giu;

/**
 * Words that ask for a repeated or an overnight observation, whatever its length. "Hourly", "daily" and "overnight" count only as an adverb (at the end, before punctuation, or before a word such as "for" or "until"): as an
 * adjective they name a thing ("the daily retro", `daily-digest`, "the overnight build"), which an ask may read once now.
 */
const REPEATED = /\b(?:(?:hourly|daily|overnight)(?![\w-])(?=\s*(?:$|[.,;:!?)]|(?:for|over|until|during|throughout|across|and|from|between|starting|beginning)\b))|every\s+(?:hour|day)\b|until\s+tomorrow\b)/iu;

/** The length of a span `count` `unit`s long, in ms; a span with no count ("for the next day") is one unit. PURE. */
const spanMs = (count: string | undefined, unit: string): number => {
  const word = count?.toLowerCase();
  const number = word === undefined ? 1 : (NUMBER_WORDS[word] ?? Number(word));
  return number * (UNIT_MS[unit.toLowerCase()] ?? 0);
};

/**
 * Why a `working` outcome declaring `waits` is refused for an ask that watches over time, or null when none does: the first `session` ask {@link longObservation} finds a watch in, named by its place in the list, with the phrase
 * and where such an observation goes. PURE.
 */
export function longAskRefusal(waits: readonly Wait[]): string | null {
  const watches = waits.map((wait) => (wait.kind === "session" ? longObservation(wait.ask) : null));
  const index = watches.findIndex((watch) => watch !== null);
  return index < 0 ? null : `waitingOn[${index}] session asks the person's session to watch for ${watches[index]}: a session ask is for something the session does now. `
    + "An observation over time is an After-merge check (a `board` check with `Pass:` and `Window:`, or an `agent` check), which the org runs itself after release";
}

/** The phrase of `ask` that asks the person's session to watch for longer than {@link MAX_SESSION_WATCH_MS}, or null when it asks for none. PURE. */
export function longObservation(ask: string): string | null {
  const repeated = REPEATED.exec(ask);
  if (repeated !== null) return repeated[0];
  for (const match of ask.matchAll(SPAN)) {
    if (spanMs(match[1], match[2]) > MAX_SESSION_WATCH_MS) return match[0];
  }
  return null;
}

