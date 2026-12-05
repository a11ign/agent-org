// @ts-check
/**
 * The tracker-upkeep source of the board's signals (A11-535). Each tracker refresh it counts the tickets the tracker holds against its plan's limit, every {@link COUNT_EVERY_MS}, and archives the closed tickets
 * nothing needs any more, every {@link ARCHIVE_EVERY_MS}, so a tracker on a plan with a limit (Linear's free plan, 250) keeps taking new tickets. Last, it writes a `tracker-full` signal for a tracker near or at its
 * limit, or one that refused a new ticket (`../board-signals/store.ts`), which `needs_attention` lists. A tracker that implements none of contract 1.11's upkeep is left alone and given no signal.
 *
 * A refused create reaches the signal at once, not at the next count: the write route calls {@link noteRefused}, and a ticket filed afterwards calls {@link noteFiled}.
 */
import type { ChecksFile } from "../after-merge/checks.ts";
import { afterMergeChecksPath, loadChecks } from "../after-merge/store.ts";
import { setSignals } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import { log, messageOf } from "../pool-state.ts";
import { unsettledKeys } from "../queue/queue-transitions.ts";
import type { Queue } from "../queue/queue-entries-and-outcomes.ts";
import { loadWatches, reliabilityWatchesPath } from "../reliability/store.ts";
import type { ClosedTicket, PullState, TicketSource } from "../source.ts";
import { ARCHIVE_AFTER_MS, oldEnough, toArchive } from "./archive-choice.ts";
import { limitSignals } from "./limit.ts";
import { changeUpkeep, loadUpkeep, type TrackerUpkeep } from "./state.ts";

/** How often the tracker's tickets are counted: a count costs one or two calls. */
export const COUNT_EVERY_MS = 15 * 60 * 1000;
/** How often closed tickets are archived: nothing is urgent once a tracker near its limit is reported. */
export const ARCHIVE_EVERY_MS = 6 * 60 * 60 * 1000;

/** Where a line of the upkeep is said: the board's log. */
type Say = (line: string) => void;

/** The boards whose upkeep is running now: a refresh that starts while the last one's upkeep is still archiving leaves it to finish, rather than count and archive a second time beside it. */
const running = new WeakSet<PoolContext>();

/**
 * Count, archive and write the tracker-upkeep signals of `ctx`'s board, unless its upkeep is running already. A count or an archive pass that fails is said through `say`, the board's log unless a test replaces it, and
 * the signals are still written from what the record holds; each is tried again at the next refresh it is due.
 */
export async function syncTrackerUpkeep(ctx: PoolContext, say: Say = log): Promise<void> {
  if (!keepsUp(ctx.source) || running.has(ctx)) return;
  running.add(ctx);
  await upkeep(ctx, say).finally(() => running.delete(ctx));
}

/** Whether `source` implements any of contract 1.11's upkeep: a count, or the closed list with the archive. PURE. */
const keepsUp = (source: TicketSource): boolean => source.activeTicketCount !== undefined || archives(source);

/** Whether `source` can list its closed tickets and archive one. PURE. */
const archives = (source: TicketSource): boolean => source.closedTickets !== undefined && source.archive !== undefined;

/** The count and the archive pass of `ctx`'s board that are due, each failure said through `say`, then its signals written. */
async function upkeep(ctx: PoolContext, say: Say): Promise<void> {
  const { source, settings: { stateDir }, now } = ctx;
  const before = loadUpkeep(stateDir);
  if (source.activeTicketCount !== undefined && isDue(before.countedAt, COUNT_EVERY_MS, now())) {
    await countTickets(source, stateDir, now()).catch((err: unknown) => say(`tracker upkeep: could not count the tracker's tickets: ${messageOf(err)}`));
  }
  if (archives(source) && isDue(before.archivedAt, ARCHIVE_EVERY_MS, now())) {
    await archivePass(ctx, say).catch((err: unknown) => say(`tracker upkeep: the archive pass could not read what it needs: ${messageOf(err)}`));
  }
  writeSignals(stateDir, loadUpkeep(stateDir));
}

/** Whether the time `last` (ms, or null for never) is `every` or more before `now`. PURE. */
const isDue = (last: number | null, every: number, now: number): boolean => last === null || now - last >= every;

/**
 * Record the count `source` answers, asked for at `at`, in `stateDir`, and drop a refusal of a new ticket once the count is below the limit. A refusal recorded while the count was being read is newer than the count, and
 * is kept.
 */
async function countTickets(source: TicketSource, stateDir: string, at: number): Promise<void> {
  const { active, limit } = await source.activeTicketCount!();
  const roomNow = limit === null || active < limit;
  changeUpkeep(stateDir, ({ refused, ...kept }) => {
    const keep = refused !== undefined && (!roomNow || refused.at > at);
    return { ...kept, countedAt: at, active, limit, ...(keep ? { refused } : {}) };
  });
}

/**
 * One archive pass of `ctx`'s board: the closed tickets old enough, then {@link toArchive}'s choice of them archived one at a time, each said through `say`. A source that cannot tell its tickets' pull requests archives
 * nothing, since an open one would not be seen. The pass is recorded as run, whatever it archived.
 */
async function archivePass(ctx: PoolContext, say: Say): Promise<void> {
  const { source, settings: { stateDir }, now } = ctx;
  const at = now();
  const closed = oldEnough(await source.closedTickets!(at - ARCHIVE_AFTER_MS), at);
  changeUpkeep(stateDir, (record) => ({ ...record, archivedAt: at }));
  if (closed.length === 0) return;
  if (source.pullStates === undefined) {
    say(`tracker upkeep: ${closed.length} closed tickets were not archived: the tracker cannot say whether their pull requests are open`);
    return;
  }
  await archiveEach(ctx, await chosen(ctx, closed, at), say);
}

/** The tickets chosen to archive, oldest first, and the After-merge checks they were chosen by. */
type Chosen = Readonly<{ tickets: readonly ClosedTicket[]; checks: ChecksFile }>;

/** The tickets of `closed` that `ctx`'s board archives at `at`, with the After-merge checks they were chosen by: their pull requests are read from the tracker, and the rest from the board's own files. */
async function chosen(ctx: PoolContext, closed: readonly ClosedTicket[], at: number): Promise<Chosen> {
  const { source, settings: { stateDir }, store } = ctx;
  const openPulls = openPullKeys(await source.pullStates!(closed.map(({ key }) => key)));
  const checks = loadChecks(afterMergeChecksPath(stateDir));
  const kept = new Set([...unsettledOnBoard(store.get()), ...watchedKeys(stateDir)]);
  return { tickets: toArchive(closed, { openPulls, kept, checks }, at), checks };
}

/** The keys of `pulls` (each key's pull requests by address) with a pull request still open. PURE. */
const openPullKeys = (pulls: ReadonlyMap<string, Readonly<Record<string, PullState>>>): Set<string> =>
  new Set([...pulls].filter(([, states]) => Object.values(states).includes("open")).map(([key]) => key));

/** The keys of `queue`'s runs that are not settled: every run not finished, and each finished one neither the tracker nor its pull requests have settled. PURE. */
export function unsettledOnBoard(queue: Queue): Set<string> {
  return new Set([...queue.entries.filter(({ phase }) => phase !== "finished").map(({ ticket }) => ticket.key), ...unsettledKeys(queue)]);
}

/** The keys of `stateDir`'s board-reliability watches (A11-366) that have not held yet: a watch may still reopen its ticket, which the board does not do to an archived one. */
function watchedKeys(stateDir: string): string[] {
  return Object.values(loadWatches(reliabilityWatchesPath(stateDir)).watches).filter(({ state }) => state !== "held").map(({ key }) => key);
}

/** Archive each of `tickets` through `ctx`'s tracker, in order, saying each through `say` with whether `checks` held its After-merge checks. A refused archive ends the pass; the next pass tries it again. */
async function archiveEach(ctx: PoolContext, { tickets, checks }: Chosen, say: Say): Promise<void> {
  for (const ticket of tickets) if (!(await archiveOne(ctx.source, { ticket, checks }, say))) return;
}

/** Archive `ticket` through `source`, and say through `say` that it was, with whether `checks` held its After-merge checks, or that the tracker refused. Answers whether it was archived. */
async function archiveOne(source: TicketSource, { ticket, checks }: Readonly<{ ticket: ClosedTicket; checks: ChecksFile }>, say: Say): Promise<boolean> {
  const refused = await source.archive!(ticket.key).then(() => null, (err: unknown) => messageOf(err));
  say(refused === null ? archivedLine(ticket, checks) : `tracker upkeep: the tracker did not archive ${ticket.key}, so this pass stops: ${refused}`);
  return refused === null;
}

/** The log's line for the archived `ticket`: its key, the day it closed, and whether `checks` held any of its After-merge checks. PURE. */
function archivedLine(ticket: ClosedTicket, checks: ChecksFile): string {
  const checked = Object.values(checks.checks).some((check) => check.key === ticket.key) ? "its After-merge checks passed" : "it has no After-merge checks";
  return `archived ${ticket.key}: closed ${new Date(ticket.closedAt).toISOString().slice(0, 10)}, ${checked}`;
}

/**
 * Record in `stateDir` the tracker's refusal of a new ticket, `message`, at `at`, and write the signal at once, so `needs_attention` lists it before the next count. Answers null once it is written, else the sentence
 * that says why it is not, which the write route adds to its answer: the answer is still the tracker's.
 */
export function noteRefused(stateDir: string, message: string, at: number): string | null {
  return recorded(() => writeSignals(stateDir, changeUpkeep(stateDir, (record) => ({ ...record, refused: { at, message } }))));
}

/** Drop the refusal recorded in `stateDir` now that the tracker filed a ticket, and write the signals again; nothing is written when there was none. Answers as {@link noteRefused} does. */
export function noteFiled(stateDir: string): string | null {
  return recorded(() => {
    const { refused, ...after } = loadUpkeep(stateDir);
    if (refused !== undefined) writeSignals(stateDir, changeUpkeep(stateDir, () => after));
  });
}

/** Run `write`, and answer null when it ended, else the sentence that the record of the tracker's plan limit could not be written, with why. */
function recorded(write: () => void): string | null {
  try {
    write();
    return null;
  } catch (err) {
    return `the board could not record it in tracker-upkeep.json: ${messageOf(err)}`;
  }
}

/** Write `stateDir`'s tracker-upkeep signals from its record `record`. */
function writeSignals(stateDir: string, record: TrackerUpkeep): void {
  setSignals(stateDir, "tracker-upkeep", limitSignals(record));
}
