// @ts-check
// module: what kind each of the board's own log lines is (A11-478) -- DATA and one PURE classifier, with no import, so `agent-org mcp` reads the kinds without loading the log reader
//
// THE LINES ARE CLASSIFIED AS THEY ARE WRITTEN. The board's 180-odd `log(` calls carry no kind, so a kind is read from the fixed prefixes the code has (`fill: `, `watchdog: `, `ERROR`, `start: `) and, for the
// reviewer and error lines that have none, from their words. One line may be several kinds (`ERROR watchdog: …` is a watchdog and an error line); a line no rule names has no kind, and is still read when no kind is asked for.

/** The kinds `board_log` filters by. */
export const LOG_KINDS = ["fill", "watchdog", "reviewer", "start", "error", "operator"] as const;
export type LogKind = (typeof LOG_KINDS)[number];

/** Whose log a line is: the instance (`ticket:serve`) or the watchdog (`ticket:watchdog`). */
export type LogUnit = "instance" | "watchdog";

/** Whether `word` is one of {@link LOG_KINDS}. PURE. */
export const isLogKind = (word: unknown): word is LogKind => typeof word === "string" && (LOG_KINDS as readonly string[]).includes(word);

/** The rule of each kind, over the line's unit and its text with the unit's own prefix taken off. */
const RULES: Readonly<Record<LogKind, (unit: LogUnit, text: string) => boolean>> = {
  // `saidWhyIdle` (pool-start.ts): the reason fill starts nothing, said when it changes.
  fill: (_unit, text) => text.startsWith("fill: "),
  watchdog: (unit, text) => unit === "watchdog" || /^(?:ERROR )?watchdog: /.test(text),
  // pool-reviewers.ts, pool-standoff.ts and pool-equal-patch.ts name a review in their words, with no prefix.
  reviewer: (_unit, text) => /\b(?:reviewer|re-review|review|verdict)\b/i.test(text),
  // `openRun` (pool-start.ts) says a run started; pool-reseat.ts says one was started again.
  start: (_unit, text) => text.startsWith("start: ") || text.includes("was started again in"),
  operator: (_unit, text) => text.startsWith("operator: "),
  // systemd's own lines when the unit fails are errors too: `Failed with result 'exit-code'`, `Main process exited, code=exited`.
  error: (_unit, text) => /^ERROR\b/.test(text) || /\b(?:failed|could not)\b/i.test(text) || /Main process exited, code=/.test(text),
};

/** Every kind `text`, a line of `unit`'s log, is, in {@link LOG_KINDS}'s order; none when no rule names it. A line of the operator run is that kind alone: its words are a model's and a tool's, not the board's own reviewer or error state. PURE. */
export function kindsOf(unit: LogUnit, text: string): LogKind[] {
  if (RULES.operator(unit, text)) return ["operator"];
  return LOG_KINDS.filter((kind) => RULES[kind](unit, text));
}
