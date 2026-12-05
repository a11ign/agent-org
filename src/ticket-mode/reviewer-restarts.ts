// @ts-check
/**
 * One reviewer start the pool made (A11-519): its `url@head`, when (epoch ms), and whether it was a restart. A FALSE "THE REVIEWER ENDED" STARTS A SECOND REVIEWER AT THE SAME HEAD, and spends a whole review's tokens again for a
 * verdict that was already coming; on 2026-12-05 about ten such restarts in three hours were found only by reading the log. So the pool records each start it makes (`ReviewerMemory.starts`), marking a restart: a fresh reviewer
 * for a head whose reviewer ended with no verdict (A11-459), or the retry of a head the pool gave up on (A11-485). A first review and a re-review (A11-156) are not restarts. The figures are worked out here, PURE, and
 * `health-flags.ts` flags their rate (`RESTART_RATE_WARN`).
 */
export type ReviewerStart = Readonly<{ key: string; at: number; restart: boolean }>;

/** How far back the restart figures look, in ms. */
export const RESTART_WINDOW_MS = 3_600_000;

/** The reviewer figures over the last hour: the starts, how many were restarts, and the heads restarted, most restarts first. */
export type ReviewerFigures = Readonly<{ starts: number; restarts: number; heads: readonly Readonly<{ key: string; restarts: number }>[] }>;

/** Adds `start` to `starts`, the pool's record, in place, and drops from it every start the window has passed by `start.at`, so the record never holds more than an hour of starts. */
export function recordStart(starts: ReviewerStart[], start: ReviewerStart): void {
  const kept = inWindow(starts, start.at);
  starts.splice(0, starts.length, ...kept, start);
}

/** The reviewer figures of `starts` at `now`, over the last {@link RESTART_WINDOW_MS}. PURE. */
export function reviewerRestartFigures(starts: readonly ReviewerStart[], now: number): ReviewerFigures {
  const recent = inWindow(starts, now);
  const heads = restartsPerHead(recent);
  return { starts: recent.length, restarts: heads.reduce((sum, { restarts }) => sum + restarts, 0), heads };
}

/** The `starts` still inside the window at `now`. PURE. */
const inWindow = (starts: readonly ReviewerStart[], now: number): ReviewerStart[] => starts.filter(({ at }) => now - at < RESTART_WINDOW_MS);

/** How many of `starts` were restarts, by head, for the heads with any: the most restarted first, then by key. PURE. */
function restartsPerHead(starts: readonly ReviewerStart[]): { key: string; restarts: number }[] {
  const perHead = new Map<string, number>();
  for (const { key, restart } of starts) if (restart) perHead.set(key, (perHead.get(key) ?? 0) + 1);
  return [...perHead].map(([key, restarts]) => ({ key, restarts })).sort((a, b) => b.restarts - a.restarts || a.key.localeCompare(b.key));
}

/** Whether `value`, as read back from the memory file, is a well-formed start. PURE. */
export function isReviewerStart(value: unknown): value is ReviewerStart {
  const start = value as ReviewerStart;
  return value !== null && typeof value === "object" && typeof start.key === "string" && Number.isFinite(start.at) && typeof start.restart === "boolean";
}
