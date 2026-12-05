// @ts-check
// module: a run that crashed on a transient network error is started again by the board, after a back-off, twice at most (A11-345); past that, `pool-crash-recovery.ts` waits for the network (A11-399); any other crash once (A11-494)

import { isTransient, MS_PER_SECOND } from "./attach-retry.ts";
import { CRASH_RETRIES, type CrashRetry, crashRetryAfter, fallbackRetry, retryDue } from "./crash-retry.ts";
import { retryTime } from "./queue/start-reads.ts";
import { type Entry, find, replace, retry, type Queue } from "./queue/queue-entries-and-outcomes.ts";
import { FAILED_RETRY, fallbackLeft, withFallback } from "./fallback-once.ts";
import { finish } from "./queue/queue-transitions.ts";
import { type PoolContext } from "./pool-context.ts";
import { crashed, log, messageOf, update } from "./pool-state.ts";

/** End each of `keys` crashed on `err`, and say in the board's log why, and whether the board will try again. */
export function endCrashed(ctx: PoolContext, keys: readonly string[], err: unknown): void {
  const at = ctx.now();
  update(ctx, (queue) => keys.reduce((next, key) => finishCrashed(next, key, err, at), queue));
  for (const key of keys) {
    const { crashRetry } = find(ctx.store.get(), key) ?? {};
    log(`${key} crashed: ${messageOf(err).split("\n")[0]} (${againWords(crashRetry, at)})`);
  }
}

/** What the board says it does next about a run that crashed at `at`, given where its retries stand. PURE. */
function againWords(crashRetry: CrashRetry | undefined, at: number): string {
  if (crashRetry?.retryAt !== undefined) {
    const which = crashRetry.fallback === true ? "once, whatever the cause," : `${crashRetry.count} of ${CRASH_RETRIES}`;
    return `trying again ${which} in ${Math.round((crashRetry.retryAt - at) / MS_PER_SECOND)} s`;
  }
  if (crashRetry?.recovery?.notBefore !== undefined) return `trying again once its network calls succeed, not before ${retryTime(crashRetry.recovery.notBefore)}`;
  return "not trying again";
}

/**
 * Ticket `key` ends `crashed` at `now` on `err`, and, when `err` is a transient network error with a retry left, its entry carries the retry the board will make once the back-off has passed ({@link retryCrashed}).
 * A transient one after the retries are used carries a recovery instead (`recoverCrashed` starts it again once the board's network calls succeed, A11-399). A crash for any other reason carries the ticket's one automatic
 * retry when it has not used it (A11-494). A crash after that, and one of a run no longer starting, carry neither and read Failed with their reason. PURE.
 */
export function finishCrashed(queue: Queue, key: string, err: unknown, now: number): Queue {
  const entry = find(queue, key);
  // Only a run still starting is started again: one a person stopped, a drain queued again or a pane already opened is not the start that failed (and an opened pane would get a second workspace).
  const next = entry?.phase === "starting" ? retryAfterCrash(entry, err, now) : undefined;
  const ended = finish(queue, key, crashed(err), now);
  return next === undefined ? ended : replace(ended, key, (entry) => ({ ...entry, crashRetry: next }));
}

/**
 * Give each of `keys`, already ended crashed on `err`, the retry a failed start gets, and say so in the board's log. For a running run whose workspace the board itself closed to start it again (`pool-reseat.ts`), whose
 * start then failed: no pane is left, so a retry cannot open a second workspace beside the first, and a transient failure there must not leave the run for a person (A11-436). A failure that is not transient schedules the
 * ticket's one automatic retry when it has not used it (A11-494), and nothing after that.
 */
export function retryClosedRun(ctx: PoolContext, keys: readonly string[], err: unknown): void {
  const at = ctx.now();
  update(ctx, (queue) => keys.reduce((next, key) => {
    const entry = find(next, key);
    const retries = entry?.outcome?.kind === "crashed" ? retryAfterCrash(entry, err, at) : undefined;
    return retries === undefined ? next : replace(next, key, (ended) => ({ ...ended, crashRetry: retries }));
  }, queue));
  for (const key of keys) log(`${key}: ${againWords(find(ctx.store.get(), key)?.crashRetry, at)}`);
}

/** Where the retries of `entry`, which crashed on `err` at `now`, stand: the transient schedule, or the ticket's one automatic retry for any other crash while it has it left (A11-494). PURE. */
const retryAfterCrash = (entry: Entry, err: unknown, now: number): CrashRetry | undefined =>
  (isTransient(err) || !fallbackLeft(entry, FAILED_RETRY) ? crashRetryAfter(err, entry.crashRetry, now) : fallbackRetry(entry.crashRetry, now));

/** Whether a run ended crashed and has a retry scheduled whose back-off has passed at `now`. PURE. */
const isCrashRetryDue = ({ phase, outcome, crashRetry }: Entry, now: number): boolean =>
  phase === "finished" && outcome?.kind === "crashed" && crashRetry !== undefined && retryDue(crashRetry, now);

/**
 * Queue again each crashed run whose back-off has passed, as a person's Retry does, and log the retry on the run's log. The queued run keeps the count of its retries, so this pass makes no third retry: a third transient crash waits for `recoverCrashed` (A11-399). A run a person has
 * dismissed, removed or retried since has no retry left to make. The one automatic retry after a crash that was not transient (A11-494) is logged as a fallback and recorded on the ticket, so it is made once. Called each pass,
 * before the fill that starts it.
 */
export function retryCrashed(ctx: PoolContext): void {
  const { now, store } = ctx;
  for (const entry of store.get().entries.filter((due) => isCrashRetryDue(due, now()))) {
    update(ctx, (queue) => requeueCrashed(queue, entry, now()));
    log(retryLine(entry));
  }
}

/**
 * The crashed run `entry` queued again in `queue` at `now`: on the transient schedule, or as the ticket's one automatic retry, recorded as taken (A11-494). It keeps the count of its retries and loses the time, since a
 * run `retry` leaves as it is would be asked again every pass. PURE.
 */
function requeueCrashed(queue: Queue, entry: Entry, now: number): Queue {
  const { ticket: { key }, crashRetry } = entry;
  const fallback = crashRetry?.fallback === true;
  const queued = retry(queue, key, now, fallback ? "fallback" : "crash-retry");
  return replace(queued, key, (requeued) => ({ ...(fallback ? withFallback(requeued, FAILED_RETRY) : requeued), crashRetry: { count: crashRetry?.count ?? 0 } }));
}

/** What the board's log says when the crashed run `entry` is queued again: the network retry's number, or, for the one automatic retry, the first line of the crash's reason. PURE. */
function retryLine(entry: Entry): string {
  const { ticket: { key }, crashRetry, outcome } = entry;
  if (crashRetry?.fallback !== true) return `${key} is queued again after its crash on a network error (retry ${crashRetry?.count} of ${CRASH_RETRIES})`;
  return `${key} is queued again once after its crash, whatever the cause: ${outcome?.kind === "crashed" ? outcome.reason.split("\n")[0] : "it crashed"}`;
}
