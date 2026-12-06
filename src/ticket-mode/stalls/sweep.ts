// @ts-check
/**
 * The stalls source of the board's signals (A11-552). Each tracker refresh it takes every run of the queue that is not finished and every open pull request of the repositories the reviewer watches, works out the last event
 * of each (`detect.ts`), and writes a `stalled` signal (`../board-signals/store.ts`) for each one that has had none for longer than its kind's `tickets.stallTimeoutHours`. It is the catch-all: it asks only how long since anything
 * happened, so a stall of a shape no detector knows is listed too. A draft, and a pull request from an author outside the organisation, are left out as `ticketless-pulls` leaves them: each waits on its own author.
 *
 * SPECIFIC DETECTORS KEEP PRIORITY. It runs after the other sources and leaves out a target one of their signals already names, a run the queue already explains (a card that reads Needs you, a crashed run, a wait on a person, a
 * session ask), and a pull request whose run is itself a target or is explained, so A11-554 never files a second ticket for one stall.
 *
 * A READ THAT FAILED IS A STATED UNKNOWN, NOT A CLEAR: a repository whose list could not be read keeps the signals the last sweep wrote for its pull requests, and so does a pull request, or a run holding one, whose state could not
 * be read. A queue or an answers file that cannot be read THROWS before anything is written, which `syncBoardSignals` logs, and the last list stands.
 */
import type { ReviewState } from "../../plugins/contracts/code-host.ts";
import { waitsOnPerson } from "../board-view/person-wait.ts";
import { runStatus } from "../board-view/pull-status-and-notes.ts";
import { openPulls } from "../board-view/view-types-and-filters.ts";
import { loadSignals, setSignals, type BoardSignal } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import { log, messageOf } from "../pool-state.ts";
import { heldBy } from "../pool-standoff.ts";
import type { Entry, Queue } from "../queue/queue-entries-and-outcomes.ts";
import { loadAnswers, sessionAnswersPath } from "../session-answers.ts";
import { waitingRunAsks } from "../session-asks.ts";
import { reviewedRepositories, type WatchedRepositories } from "../ticketless-pulls/sweep.ts";
import { explainedBy, pullLastEvent, pullStall, runStall, type PullEvents } from "./detect.ts";

/** The pull requests of a sweep as read: each address to its state, null where it could not be read. */
type Reads = ReadonlyMap<string, ReviewState | null>;

/** One watched repository and its open pull requests, or null when its list could not be read. */
type Watch = Readonly<{ repository: string; urls: readonly string[] | null }>;

/** What one sweep reads: the board, the queue, the signals the last sweep wrote, the pull requests read, and the keys of the runs the queue already explains. */
type Sweep = Readonly<{ ctx: PoolContext; queue: Queue; last: readonly BoardSignal[]; reads: Reads; explained: ReadonlySet<string> }>;

/**
 * Write the stalls signals of `ctx`'s board. Only a board with a reviewer reads pull requests, as the reviewer's own sweep does (`reviewNewHeads`): no other loads the reviewer's gate, which names the repositories. With none,
 * the runs are still read, and the pull request signals kept from when there was one are dropped, since nothing reads them any more.
 * @param ctx the board
 * @param repositoriesOf the watched repositories, the reviewer's own by default
 */
export async function syncStalls(ctx: PoolContext, repositoriesOf: WatchedRepositories = reviewedRepositories): Promise<void> {
  const { stateDir } = ctx.settings;
  const signals = loadSignals(stateDir);
  const last = signals.filter(({ kind }) => kind === "stalled");
  const found = await stallSignals(ctx, last, repositoriesOf);
  const others = signals.filter(({ kind }) => kind !== "stalled");
  const written = found.filter((signal) => !explainedBy(signal.target ?? "", others));
  if (written.length > 0 || last.length > 0) setSignals(stateDir, "stalls", written);
}

/**
 * Every stall of `ctx`'s board: its runs', and, with a reviewer, its watched pull requests'.
 * @param ctx the board
 * @param last the stalled signals the last sweep wrote
 * @param repositoriesOf the watched repositories
 */
async function stallSignals(ctx: PoolContext, last: readonly BoardSignal[], repositoriesOf: WatchedRepositories): Promise<BoardSignal[]> {
  const queue = ctx.store.get();
  const asked = waitingRunAsks(queue, loadAnswers(sessionAnswersPath(ctx.settings.stateDir))).map(({ key }) => key);
  const watched = ctx.reviewer === undefined ? [] : await watchedPulls(ctx, repositoriesOf);
  const reads = await readPulls(ctx, queue.entries, (watched ?? []).flatMap(({ urls }) => urls ?? []));
  const sweep: Sweep = { ctx, queue, last, reads, explained: explainedKeys(queue.entries, new Set(asked)) };
  return [...runSignals(sweep), ...(watched === null ? keepPulls(last, () => true) : watched.flatMap((watch) => watchSignals(sweep, watch)))];
}

/**
 * The keys of the runs the queue already explains with an item of its own, which `needs_attention` lists: a card that reads Needs you, a crashed run, a run that waits on a person, and a run with a session ask. PURE.
 * @param entries the runs
 * @param asked the keys of the runs with a session ask
 */
function explainedKeys(entries: readonly Entry[], asked: ReadonlySet<string>): ReadonlySet<string> {
  const explained = entries.filter((entry) => asked.has(entry.ticket.key) || entry.outcome?.kind === "crashed" || waitsOnPerson(entry) || runStatus(entry, entries) === "needs-you");
  return new Set(explained.map(({ ticket }) => ticket.key));
}

/**
 * The open pull requests of each watched repository, or null (logged) when the repositories themselves could not be read, which keeps every last pull request signal. A repository whose own list could not be read is
 * one `Watch` with no urls, so only its signals are kept.
 * @param ctx the board
 * @param repositoriesOf the watched repositories
 */
async function watchedPulls(ctx: PoolContext, repositoriesOf: WatchedRepositories): Promise<readonly Watch[] | null> {
  try {
    return await Promise.all((await repositoriesOf(ctx)).map((repository) => watchOf(ctx, repository)));
  } catch (err) {
    log(`board signals: stalls could not read the watched repositories: ${messageOf(err)}`);
    return null;
  }
}

/**
 * One watched repository and its open pull requests, with no urls (logged) when its list could not be read, so that the failure stays that repository's.
 * @param ctx the board
 * @param repository the repository, as `owner/name`
 */
async function watchOf(ctx: PoolContext, repository: string): Promise<Watch> {
  try {
    return { repository, urls: await ctx.codeHost.openPullUrlsOf(repository) };
  } catch (err) {
    log(`board signals: stalls could not read the open pull requests of ${repository}: ${messageOf(err)}`);
    return { repository, urls: null };
  }
}

/**
 * The review state of each of `urls` and each open pull request a run of `entries` holds, read once each. A read that fails, as one of an unloaded gate does, is null.
 * @param ctx the board
 * @param entries the runs
 * @param urls the watched repositories' open pull requests
 */
async function readPulls(ctx: PoolContext, entries: readonly Entry[], urls: readonly string[]): Promise<Reads> {
  const wanted = [...new Set([...urls, ...entries.flatMap((entry) => openPulls(entry).map(({ url }) => url))])];
  const states = await Promise.all(wanted.map((url) => ctx.codeHost.readReviewState(url).catch(() => null)));
  return new Map(wanted.map((url, at) => [url, states[at]]));
}

/**
 * The last event of each pull request of `reads`, null where it was not read or says no time. PURE.
 * @param reads the pull requests as read
 */
const eventsOf = (reads: Reads): PullEvents => new Map([...reads].map(([url, state]) => [url, state === null ? null : pullLastEvent(state.view)] as const));

/**
 * The `stalled` signals of the runs of the sweep that are not finished and not explained; the last one written for a run whose pull request could not be read.
 * @param sweep what the sweep reads
 */
function runSignals(sweep: Sweep): BoardSignal[] {
  const { ctx, queue, last, reads, explained } = sweep;
  const stalls = { queue, pulls: eventsOf(reads), now: ctx.now(), timeouts: ctx.settings.stallTimeoutHours };
  return queue.entries.filter((entry) => entry.phase !== "finished" && !explained.has(entry.ticket.key)).flatMap((entry) => {
    const reading = runStall(entry, stalls);
    if (reading === "unknown") return last.filter(({ target }) => target === entry.ticket.key);
    return reading.signal === null ? [] : [reading.signal];
  });
}

/**
 * The signals the last sweep wrote for the pull requests whose address `belongs`: what a read that could not be made leaves standing. PURE.
 * @param last the stalled signals the last sweep wrote
 * @param belongs whether a pull request's address is one the read covered
 */
const keepPulls = (last: readonly BoardSignal[], belongs: (url: string) => boolean): BoardSignal[] =>
  last.filter(({ target }) => target !== undefined && target.startsWith("https://") && belongs(target));

/**
 * The `stalled` signals of one watched repository's open pull requests: none for a draft, an outside author's, or one whose run is itself a target; the last ones written where its list could not be read.
 * @param sweep what the sweep reads
 * @param watch the repository and its open pull requests
 */
function watchSignals(sweep: Sweep, watch: Watch): BoardSignal[] {
  const { repository, urls } = watch;
  if (urls === null) return keepPulls(sweep.last, (url) => url.startsWith(`https://github.com/${repository}/pull/`));
  return urls.flatMap((url) => pullSignalOf(sweep, url));
}

/**
 * The signal of the pull request at `url` as a list of one or none: the last one written for it when its state or its time could not be read.
 * @param sweep what the sweep reads
 * @param url the pull request's address
 */
function pullSignalOf(sweep: Sweep, url: string): BoardSignal[] {
  const { ctx, last, reads } = sweep;
  const state = reads.get(url) ?? null;
  const event = state === null ? null : pullLastEvent(state.view);
  if (state === null || event === null) return last.filter(({ target }) => target === url);
  const holder = heldBy(ctx, url);
  if (state.trust !== "inside" || state.view.isDraft === true || isCovered(sweep, holder)) return [];
  const signal = pullStall({ url, key: holder?.ticket.key ?? null, last: event }, { now: ctx.now(), hours: ctx.settings.stallTimeoutHours.pull });
  return signal === null ? [] : [signal];
}

/**
 * Whether the run that holds a pull request already stands for it: a run not finished is the target of the stall, its pull requests being part of it, and a run the queue explains is that item's.
 * @param sweep what the sweep reads
 * @param holder the run that holds the pull request, if one does
 */
const isCovered = (sweep: Sweep, holder: Entry | undefined): boolean =>
  holder !== undefined && (holder.phase !== "finished" || sweep.explained.has(holder.ticket.key));
