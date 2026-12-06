// @ts-check
/**
 * What a stall is (A11-552): a run of the board that is not finished, or an open pull request, that has had no new event for longer than its kind's stall timeout, WHATEVER THE CAUSE. PURE.
 *
 * On 2026-12-05 four stalls each sat for 10 hours or more (an approval deadlock, a fixture pull request in live state, #5755 and a session ask), and each needed a detector of its own. This asks the one general question those share: how
 * long since anything happened? It keys on the time since the last event and on nothing else, so a stall of a shape no detector knows is listed too. Specific detectors keep priority: what another item already explains is left out
 * (`explainedBy`), so one stall is listed once.
 */
import { pullLabel } from "../board-view/pull-label.ts";
import { overlapWait } from "../board-view/overlap-hold.ts";
import { reservedBy } from "../board-view/overlap-reserve.ts";
import { waitsOn } from "../board-view/pull-status-and-notes.ts";
import { openPulls } from "../board-view/view-types-and-filters.ts";
import type { BoardSignal } from "../board-signals/store.ts";
import type { Entry, Queue } from "../queue/queue-entries-and-outcomes.ts";
import { logOf, type RunEvent } from "../queue/run-log.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** The kinds of target a stall is found on, each with a timeout of its own: a run of the queue, and an open pull request. */
export type StallKind = "run" | "pull";

/** The hours with no new event after which each kind of target is stalled: `tickets.stallTimeoutHours`. */
export type StallTimeouts = Readonly<Record<StallKind, number>>;

/** The newest thing that happened to a target: when, and in words what it was. */
export type LastEvent = Readonly<{ at: number; what: string }>;

/**
 * The last event of each open pull request a run holds, by its address. A pull request the map does not hold is not counted (a board with no reviewer reads none); one it holds as null could not be read, which says nothing of it
 * (a stated unknown, never "nothing happened").
 */
export type PullEvents = ReadonlyMap<string, LastEvent | null>;

/** What a run's stall is read from: the queue, the pull requests' last events, the time now and each kind's timeout. */
export type StallReads = Readonly<{ queue: Queue; pulls: PullEvents; now: number; timeouts: StallTimeouts }>;

/** The time now and the timeout in hours that a last event is held against. */
export type Limit = Readonly<{ now: number; hours: number }>;

/** A pull request a stall is looked for on: its address, the ticket whose run holds it (null for none), and its last event. */
export type PullTarget = Readonly<{ url: string; key: string | null; last: LastEvent }>;

/** What another item says of what it is about, which is enough to tell whether it explains a stall: a board signal and an item of `needs_attention` both have this shape. */
export type Named = Readonly<{ kind: string; key: string | null; reason: string; target?: string }>;

/** What one run came to: its signal (null when it is not stalled), or unknown when a pull request of it could not be read. */
export type RunReading = Readonly<{ signal: BoardSignal | null }> | "unknown";

/**
 * Whether `others`, the items that are not stalls, already explain a stall of `target`: a pull request's address is explained by an item that has it as its `target` or names its label in its reason, and a run's ticket key by an
 * item about that key. A stalled item never explains another stalled item. PURE.
 * @param target the address of a pull request, or the key of a run's ticket
 * @param others the items of the list, or the board's other signals
 */
export function explainedBy(target: string, others: readonly Named[]): boolean {
  const isPull = target.startsWith("https://");
  return others.some((other) => other.kind !== "stalled" && (isPull ? other.target === target || namesPull(other.reason, target) : other.key === target));
}

/**
 * The `stalled` signal of `pull`, or null when its last event is not older than the timeout `limit` names. The signal's target is its address; what acts on it is a round on its ticket when one holds it, else a person's comment, a
 * close, or a ticket for it. PURE.
 * @param pull the pull request, its holder and its last event
 * @param limit the time now and the pull requests' timeout in hours
 */
export function pullStall(pull: PullTarget, limit: Limit): BoardSignal | null {
  if (!isPast(pull.last, limit)) return null;
  return { kind: "stalled", key: pull.key, target: pull.url, reason: stalledReason(pullLabel(pull.url), pull.last, limit), since: pull.last.at, act: pullAct(pull) };
}

/**
 * The last event of a pull request, from the host's view of it (`ReviewState.view`): the newer of its `updatedAt` (which moves on a push, a review, a comment and a label) and each check's start and end (`checkEvents`, which the code host's view carries), the rule `lastActivityMs` of
 * the work gate uses. Null when the view has no `updatedAt` that reads as a time: then nothing is known of it. PURE.
 * @param view the host's view of the pull request
 */
export function pullLastEvent(view: Readonly<Record<string, unknown>>): LastEvent | null {
  const updated = timeOf(view.updatedAt);
  if (updated === null) return null;
  const checks = Array.isArray(view.checkEvents) ? (view.checkEvents as readonly Record<string, unknown>[]) : [];
  const events = checks.flatMap(({ name, event, at }) => (typeof at === "number" ? [{ at, what: `check ${String(name)} ${String(event)}` }] : []));
  return newest([{ at: updated, what: "pull request updated" }, ...events]);
}

/**
 * The reading of `entry`, a run, at the time `reads` names: its `stalled` signal when its last event is older than the run timeout, null when it is not stalled, is finished or is owned (`isOwned`), unknown when its last event cannot
 * be said. The signal's target is its ticket key. PURE.
 * @param entry the run
 * @param reads the queue, the pull requests' last events, the time now and the timeouts
 */
export function runStall(entry: Entry, reads: StallReads): RunReading {
  if (entry.phase === "finished" || isOwned(entry, reads)) return { signal: null };
  const last = runLastEvent(entry, reads);
  if (last === null) return "unknown";
  const limit = runLimit(reads);
  if (!isPast(last, limit)) return { signal: null };
  const key = entry.ticket.key;
  return { signal: { kind: "stalled", key, target: key, reason: stalledReason(key, last, limit), since: last.at, act: runAct(entry) } };
}

/**
 * The last event of `entry` at the time `reads` names, or null when it cannot be said because a pull request of it could not be read. It is the newest of: the last entry of the run's log (`logOf`); when it was queued, started, last
 * wrote a `working` note and was last sent the board's resume prompt; for a running run its pane (busy now, unless the pool has marked it idle at `idleSince`, which is when it last worked); and the last event of each of its open pull
 * requests. PURE.
 * @param entry the run
 * @param reads the queue, the pull requests' last events and the time now
 */
export function runLastEvent(entry: Entry, reads: StallReads): LastEvent | null {
  const logged = logOf(reads.queue, entry.ticket.key).at(-1);
  const pulls = openPulls(entry).flatMap(({ url }) => (reads.pulls.has(url) ? [reads.pulls.get(url) ?? null] : []));
  if (pulls.includes(null)) return null;
  return newest([...stampsOf(entry, logged, reads.now), ...pulls.filter((event): event is LastEvent => event !== null)]);
}

/**
 * Whether `reason` names the pull request at `url` by its label (`owner/repo #12`), and not another whose number it starts (`#123`). PURE.
 * @param reason the words of an item
 * @param url the pull request's address
 */
function namesPull(reason: string, url: string): boolean {
  const label = pullLabel(url);
  for (let from = reason.indexOf(label); from !== -1; from = reason.indexOf(label, from + 1)) {
    if (!/[0-9]/.test(reason[from + label.length] ?? "")) return true;
  }
  return false;
}

/** Whether `last` is older than the timeout `limit` names at its time now: stalled only once longer than the timeout. PURE. */
const isPast = (last: LastEvent, limit: Limit): boolean => limit.now - last.at > limit.hours * HOUR_MS;

/** The limit for a run at the time `reads` names: its kind's timeout. PURE. */
const runLimit = (reads: StallReads): Limit => ({ now: reads.now, hours: reads.timeouts.run });

/**
 * The first words of a stalled item, up to the last event: `<label> has had no new event for 4 h 0 min (stall timeout 3 h): last <what> at <hh:mm>Z`. PURE.
 * @param label what the item is about: a run's ticket key, or a pull request's label
 * @param last its last event
 * @param limit the time now and the timeout in hours
 */
const stalledReason = (label: string, last: LastEvent, limit: Limit): string =>
  `${label} has had no new event for ${ageWords(limit.now - last.at)} (stall timeout ${limit.hours} h): last ${last.what} at ${new Date(last.at).toISOString().slice(11, 16)}Z`;

/**
 * What acts on a stalled pull request: a round on its ticket when one holds it, else a person's comment, a close or a ticket for it. PURE.
 * @param pull the pull request, its holder and its last event
 */
const pullAct = (pull: PullTarget): string => (pull.key === null
  ? `no board action: comment on it, close it with close_pr(url: "${pull.url}"), or file a ticket for it with file_ticket`
  : `respond(key: "${pull.key}") to start a round on it`);

/**
 * The time the host printed, in ms, or null when it is no time: the host prints year 1 for a check that has not started or finished, which is no event. PURE.
 * @param value what the host printed
 */
const timeOf = (value: unknown): number | null => {
  const at = Date.parse(String(value ?? ""));
  return Number.isFinite(at) && at > 0 ? at : null;
};

/** The newest of `events`, the first of those that tie; null for none. PURE. */
const newest = (events: readonly LastEvent[]): LastEvent | null => events.reduce<LastEvent | null>((last, event) => (last === null || event.at > last.at ? event : last), null);

/**
 * Whether the board itself will act on a run before it is stalled: a run with a declared wait whose `until` is still ahead, which the board wakes at `until`, or a queued run held behind a ticket of the queue (a blocker, or the run
 * whose files it overlaps) that is itself moving, or any queued run while the board holds them all on purpose (`isHeldOnPurpose`). A blocker that is not on the queue cannot be seen to move, so it exempts nothing; one whose pull requests could not be read is taken as moving, since nothing is known against it. PURE.
 * @param entry the run
 * @param reads the queue, the pull requests' last events, the time now and the timeouts
 */
function isOwned(entry: Entry, reads: StallReads): boolean {
  if (entry.working?.until !== undefined && entry.working.until > reads.now) return true;
  return entry.phase === "queued" && (isHeldOnPurpose(reads.queue) || holdersOf(entry, reads.queue).some((held) => isMoving(held, reads)) || isBehindOwnedReservation(entry, reads));
}

/**
 * Whether the queued `entry` is held by the reservation of an older queued run (A11-556) that is moving or is itself owned (`isOwned`): the reserving run waits behind a run that works, so `entry` waits its turn behind both. PURE.
 * @param entry the queued run
 * @param reads the queue, the pull requests' last events, the time now and the timeouts
 */
function isBehindOwnedReservation(entry: Entry, reads: StallReads): boolean {
  const key = reservedBy(entry, reads.queue.entries)?.key;
  const reserving = reads.queue.entries.find(({ ticket }) => ticket.key === key);
  return reserving !== undefined && (isMoving(reserving, reads) || isOwned(reserving, reads));
}

/**
 * Whether the board holds every queued run back on purpose: it is paused (`not-starting` lists that), or every slot is taken by a run that starts or works, each of which is a target of its own while it stalls. A queued run behind
 * a full board is waiting its turn, and listed as a stall it would crowd the item list. PURE.
 * @param queue the runs, the number of slots and whether the board is paused
 */
function isHeldOnPurpose(queue: Queue): boolean {
  const occupied = queue.entries.filter(({ phase }) => phase === "starting" || phase === "running").length;
  return queue.paused || occupied >= queue.max;
}

/**
 * The runs of `queue` that hold the queued `entry` back: the tickets it waits on, and the run whose files it overlaps, each as it is on the queue (one that is not on it is not here). PURE.
 * @param entry the queued run
 * @param queue the queue the runs are on
 */
function holdersOf(entry: Entry, queue: Queue): Entry[] {
  const { entries } = queue;
  const keys = [...waitsOn(entry, entries).map(({ key }) => key), ...[overlapWait(entry, entries)?.key].filter((key): key is string => key !== undefined)];
  return keys.flatMap((key) => entries.filter(({ ticket }) => ticket.key === key));
}

/**
 * Whether `held` is moving: its last event is within the run timeout, or cannot be said. PURE.
 * @param held the run that holds another back
 * @param reads the queue, the pull requests' last events, the time now and the timeouts
 */
function isMoving(held: Entry, reads: StallReads): boolean {
  const last = runLastEvent(held, reads);
  return last === null || !isPast(last, runLimit(reads));
}

/**
 * What acts on a stalled run: a queued one is read on the board and retried or removed, a running one is looked at in its pane and nudged or stopped. PURE.
 * @param entry the run
 */
function runAct(entry: Entry): string {
  const key = entry.ticket.key;
  if (entry.phase === "queued") return `board_status(detail: true) names what holds it; retry(key: "${key}") once it is free, or remove it`;
  return `pane(key: "${key}") shows where it sits; respond(key: "${key}") to nudge it, or stop it`;
}

/**
 * The moments of a run other than its pull requests, each with its words: its last log entry, when it was queued, started, last wrote a `working` note and was resumed, and its pane. PURE.
 * @param entry the run
 * @param logged the last entry of its log, if it has one
 * @param now the time now
 */
function stampsOf(entry: Entry, logged: RunEvent | undefined, now: number): LastEvent[] {
  const stamps: readonly (LastEvent | null)[] = [
    logged === undefined ? null : { at: logged.at, what: eventWords(logged) },
    entry.queuedAt === undefined ? null : { at: entry.queuedAt, what: "queued" },
    entry.startedAt === undefined ? null : { at: entry.startedAt, what: "start" },
    entry.working === undefined ? null : { at: entry.working.at, what: "working note" },
    entry.resume === undefined ? null : { at: entry.resume.at, what: "resume prompt" },
    entry.phase === "running" ? { at: entry.idleSince ?? now, what: "pane active" } : null,
  ];
  return stamps.filter((stamp): stamp is LastEvent => stamp !== null);
}

/**
 * A run-log event in words: its kind, and the cause, step or pull request it names where it has one (`round (feedback)`, `pr-opened owner/repo #12`). PURE.
 * @param event one entry of a run's log
 */
export function eventWords(event: RunEvent): string {
  if (event.kind === "round") return `round (${event.cause})`;
  if (event.kind === "requeued") return `requeued (${event.why})`;
  if (event.kind === "finished") return `finished (${event.outcome})`;
  if ("step" in event) return `${event.kind} (${event.step})`;
  if ("url" in event) return `${event.kind} ${pullLabel(event.url)}`;
  return event.kind;
}

/**
 * The words for an age in ms: `4 h 0 min`. PURE.
 * @param ageMs the age
 */
export function ageWords(ageMs: number): string {
  const minutes = Math.floor(ageMs / MINUTE_MS);
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
