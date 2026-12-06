// @ts-check
/**
 * A recorded pull request the board cannot read for several watches running is a board signal, not only a log line (A11-550).
 *
 * A RECORDED ADDRESS THE BOARD COULD NOT READ WAS LOGGED EVERY 3 MINUTES FOR 13 HOURS (A11-495, 2026-12-05) while the run's real pull request sat red and unreviewed. The feedback watch tells this module, on each pass, which of a finished run's
 * pull requests it could not read (`noteUnreadPulls`). A run whose pull request stays unread for {@link UNREAD_WATCHES} watches running is written as an `unread-pull` signal (`board-signals/store.ts`, source `unread-pulls`), which `needs_attention`
 * lists. The counts are in memory: a read that works, a run that leaves `finished` and a restart each clear them.
 */
import { setSignals, type BoardSignal } from "./board-signals/store.ts";
import { pullLabel } from "./board-view/pull-label.ts";
import { openPulls } from "./board-view/view-types-and-filters.ts";
import type { PoolContext } from "./pool-context.ts";
import { log, messageOf } from "./pool-state.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";

/** How many watches in a row a pull request may be unread before it is a signal: about 21 minutes at the 3-minute watch, in line with `needs_attention`'s 20 minutes for a run that is stuck. */
export const UNREAD_WATCHES = 7;

/** How long one address has been unread: the watches running, and the time of the first. */
type Run = Readonly<{ watches: number; since: number }>;

type Tracked = { runs: Map<string, Map<string, Run>>; written: string | undefined };

const TRACKED = new WeakMap<PoolContext, Tracked>();

const trackedOf = (ctx: PoolContext): Tracked => {
  const held = TRACKED.get(ctx);
  if (held !== undefined) return held;
  const fresh: Tracked = { runs: new Map(), written: undefined };
  TRACKED.set(ctx, fresh);
  return fresh;
};

/**
 * Record one watch's read of `entry`'s pull requests: `unread` are the addresses it could not read (none when every one was read, which clears the run's counts). An address that was unread before and is not now loses its count. Then the signals
 * are brought up to date ({@link syncUnreadPulls}). `ctx` is the pool's.
 */
export function noteUnreadPulls(ctx: PoolContext, entry: Entry, unread: readonly string[]): void {
  const { runs } = trackedOf(ctx);
  const before = runs.get(entry.ticket.key);
  const next = new Map(unread.map((url) => {
    const was = before?.get(url);
    return [url, { watches: (was?.watches ?? 0) + 1, since: was?.since ?? ctx.now() }] as const;
  }));
  if (next.size === 0) runs.delete(entry.ticket.key);
  else runs.set(entry.ticket.key, next);
  syncUnreadPulls(ctx);
}

/**
 * Write the `unread-pulls` signals of `ctx`'s board: one for each finished run with an address unread for {@link UNREAD_WATCHES} watches running or more. A run that is no longer finished, or has no open pull request left, loses its counts. The file
 * is written only when the signals changed since this board last wrote them, and the first call after a start writes, so a signal left by an earlier start is cleared.
 */
export function syncUnreadPulls(ctx: PoolContext): void {
  const tracked = trackedOf(ctx);
  const watched = new Set(ctx.store.get().entries.filter((entry) => entry.phase === "finished" && openPulls(entry).length > 0).map(({ ticket }) => ticket.key));
  for (const key of tracked.runs.keys()) if (!watched.has(key)) tracked.runs.delete(key);
  const signals = [...tracked.runs].flatMap(([key, urls]) => signalOf(key, urls));
  if (JSON.stringify(signals) !== tracked.written) tracked.written = writeSignals(ctx, signals);
}

/** Write `signals` as the `unread-pulls` source's list in `ctx`'s state directory, and answer what was written, or undefined for a failed write, which is logged: nothing is then kept as written, so the next call tries again. */
function writeSignals(ctx: PoolContext, signals: readonly BoardSignal[]): string | undefined {
  try {
    setSignals(ctx.settings.stateDir, "unread-pulls", signals);
    return JSON.stringify(signals);
  } catch (err) {
    log(`board signals: the pull requests the board cannot read could not be written (${messageOf(err).split("\n")[0]}); the next watch tries again`);
    return undefined;
  }
}

/** The signal for the run `key`'s unread addresses `urls`, as a list of none or one: none until an address has been unread for {@link UNREAD_WATCHES} watches. PURE. */
function signalOf(key: string, urls: ReadonlyMap<string, Run>): readonly BoardSignal[] {
  const stale = [...urls].filter(([, { watches }]) => watches >= UNREAD_WATCHES);
  if (stale.length === 0) return [];
  const watches = Math.max(...stale.map(([, run]) => run.watches));
  const labels = stale.map(([url]) => pullLabel(url)).join(", ");
  return [{
    kind: "unread-pull", key,
    reason: `${key}: ${labels} could not be read for ${watches} watches running; the board cannot see its reviews or checks`,
    since: Math.min(...stale.map(([, run]) => run.since)),
    act: `no board action: check the address in the run's record of opened pull requests and in its outcome; remove it if it is not the run's, then retry(key: "${key}")`,
  }];
}
