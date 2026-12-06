// @ts-check
/**
 * The board's idle fill (A11-559): once free slots have stayed free for more than 15 minutes with no queued run able to start, the board queues ready tickets from the tracker on the saved model and effort, within a daily cap.
 * The tracker is asked only then (`labelled`, one paged read), never on each sweep. Each run it queues is logged `queued by=board reason=idle-fill`, counted in the ledger (`ledger.ts`), and, at the cap, listed by
 * `needs_attention` as `idle-fill-cap`. THE DECISIONS ARE `detect.ts`'s: this file reads the tracker and the queue, asks them, and acts.
 */
import type { BoardSignal } from "../board-signals/store.ts";
import { firstLine } from "../dependency-updates/context.ts";
import { inWork, takenState } from "../pick-taken.ts";
import { find, type Queue, type RunChoice } from "../queue/queue-entries-and-outcomes.ts";
import type { QueuedOrigin } from "../queue/run-log.ts";
import { logOf } from "../queue/run-log.ts";
import type { Blocker, Ticket, TicketSource } from "../source.ts";
import { chooseFill, IDLE_AFTER_MS, idleSlots, inFillOrder, isOpenBlocker, notReadyReason } from "./detect.ts";
import { queuedToday, withQueued, type LedgerStore } from "./ledger.ts";

/** Who the board says queued a run the fill added. */
export const IDLE_FILL_ORIGIN: QueuedOrigin = { by: "board", reason: "idle-fill" };

/** The most ready tickets a cap signal names. */
const SIGNAL_KEYS = 5;

/** How long the fill leaves the tracker alone after a read that queued nothing, in ms: the sweep runs each minute, and the tracker is not asked as often. */
const READ_EVERY_MS = 5 * 60 * 1000;

/** What the sweep needs of the board: the tracker's reads, the queue and its one add, the saved choice, the settings, the host's load, the ledger, the signals file, and who this instance is. */
export type IdleFillDeps = Readonly<{
  source: Pick<TicketSource, "labelled" | "blockers" | "claims">;
  store: Readonly<{ get: () => Queue }>;
  /** The board's one queue add: the fill passes the origin that marks each run it adds as the board's. */
  queueTickets: (tickets: readonly Ticket[], choice: RunChoice, options: { plan: boolean; origin: QueuedOrigin }) => void;
  runChoice: () => RunChoice;
  /** The settings of `tickets.idleFill` as the board holds them. */
  settings: () => Readonly<{ enabled: boolean; perDay: number }>;
  /** The instance's ticket label, or null when the tracker block sets none. */
  ticketLabel: () => string | null;
  /** The keys of the repositories this machine clones, which a ticket's Region and project are read against. */
  clones: () => readonly string[];
  takenStates: readonly string[];
  claimant: () => string;
  host: () => Readonly<{ load: number; cores: number }>;
  /** Whether the pool holds every run back on purpose (the preflight command failed): nothing starts, so no slot is idle. */
  held: () => boolean;
  now: () => number;
  ledger: LedgerStore;
  /** Replace the idle fill's board signals. */
  signals: (signals: readonly BoardSignal[]) => void;
  log: (line: string) => void;
}>;

/** What the sweep remembers between its passes, in memory: when slots were first seen idle, when the tracker was last read, when the cap signal began, the signal last written, and what it has already said. */
type Memory = { idleSince: number | null; readAt: number | null; capSince: number | null; written: string | undefined; said: Set<string> };

/** The idle fill's settings as one pass reads them. */
type FillSettings = Readonly<{ enabled: boolean; perDay: number }>;

/** What one pass knows once its slots have been idle long enough: the settings as read and the time it began. */
type Round = Readonly<{ settings: FillSettings; at: number }>;

/** A round with the ready tickets the tracker listed for it. */
type ReadRound = Round & Readonly<{ ready: readonly Ticket[] }>;

/** A round that has queued what it could: how many the fill has queued today, and the ready tickets that were left waiting. */
type CappedRound = Round & Readonly<{ used: number; waiting: readonly Ticket[] }>;

/** What queuing the chosen tickets needs: them, how many the fill had queued today before, the cap, and the time. */
type Queuing = Readonly<{ chosen: readonly Ticket[]; before: number; perDay: number; at: number }>;

/** What reading the ready tickets needs: the instance's ticket label and the queue they would join. */
type ReadyRead = Readonly<{ label: string; queue: Queue }>;

/**
 * The sweep: call it on a cadence of about a minute; the feedback sweeps do not start it over itself. It never throws for a read that failed; it says why once and tries again at the next sweep, and a failed read does not count toward the cap.
 * @param deps what the sweep needs of the board
 */
export function idleFillSweep(deps: IdleFillDeps): () => Promise<void> {
  const memory: Memory = { idleSince: null, readAt: null, capSince: null, written: undefined, said: new Set() };
  return async () => {
    try {
      await pass(deps, memory);
    } catch (err) {
      sayOnce(deps, memory, `idle fill: it could not run (${firstLine(err)}); it tries again at the next sweep`);
    }
  };
}

/**
 * One pass: the cap signal kept true, the time the slots have been idle kept, and, once they have been idle long enough, the fill.
 * @param deps what the sweep needs of the board
 * @param memory what the sweep remembers between passes
 */
async function pass(deps: IdleFillDeps, memory: Memory): Promise<void> {
  const settings = deps.settings();
  const at = deps.now();
  if (!settings.enabled || queuedToday(deps.ledger.read(), at) < settings.perDay) clearSignal(deps, memory);
  const idle = settings.enabled && !deps.held() ? idleSlots({ queue: deps.store.get(), ...deps.host(), now: at }) : 0;
  remember(memory, { idleSince: idle === 0 ? null : memory.idleSince ?? at });
  if (memory.idleSince !== null && at - memory.idleSince > IDLE_AFTER_MS) await fill(deps, memory, { settings, at });
}

/**
 * The idle fill: read the ready tickets and place them, unless the tracker cannot be asked or was asked a moment ago.
 * @param deps what the sweep needs of the board
 * @param memory what the sweep remembers between passes
 * @param round the settings as the pass read them and the time it began
 */
async function fill(deps: IdleFillDeps, memory: Memory, round: Round): Promise<void> {
  const label = deps.ticketLabel();
  if (label === null) return sayOnce(deps, memory, "idle fill: tickets.providers.tracker.ticketLabel is not set, so the board has no label to fill from");
  if (deps.source.labelled === undefined) return sayOnce(deps, memory, "idle fill: this tracker cannot list the tickets that carry a label (tracker contract 1.13), so the board fills no idle slot");
  if (memory.readAt !== null && round.at - memory.readAt < READ_EVERY_MS) return;
  const ready = await readyTickets(deps, { label, queue: deps.store.get() });
  remember(memory, { readAt: round.at });
  place(deps, memory, { ...round, ready });
}

/**
 * Take as many of the ready tickets as the free slots and the day's room allow, queue and count them, and keep the cap signal true. The queue is read again, since a person may have queued a ticket while the tracker was read.
 * @param deps what the sweep needs of the board
 * @param memory what the sweep remembers between passes
 * @param round the settings, the time, and the ready tickets
 */
function place(deps: IdleFillDeps, memory: Memory, round: ReadRound): void {
  const queue = deps.store.get();
  const free = idleSlots({ queue, ...deps.host(), now: deps.now() });
  if (free === 0 || deps.held()) return;
  const open = round.ready.filter((ticket) => find(queue, ticket.key) === undefined);
  const before = queuedToday(deps.ledger.read(), round.at);
  const room = Math.min(free, Math.max(0, round.settings.perDay - before));
  const chosen = chooseFill({ ready: open, room, queue, clones: deps.clones(), choice: deps.runChoice(), now: round.at });
  if (chosen.length > 0) queueAll(deps, { chosen, before, perDay: round.settings.perDay, at: round.at });
  keepCapSignal(deps, memory, { ...round, used: before + chosen.length, waiting: open.filter((ticket) => !chosen.includes(ticket)) });
  if (chosen.length > 0) remember(memory, { idleSince: null });
}

/**
 * Count the tickets in the ledger, then queue them on the saved choice, plan first where they have no plan, as the page's Queue does, mark each run as the board's, and say so. The count comes first, so a ledger that cannot be written
 * queues nothing, where a count that failed after the queuing would let the next pass queue past the cap.
 * @param deps what the sweep needs of the board
 * @param queuing the tickets chosen, how many were queued before them today, the cap, and the time
 */
function queueAll(deps: IdleFillDeps, queuing: Queuing): void {
  const choice = deps.runChoice();
  deps.ledger.write(withQueued(deps.ledger.read(), { keys: queuing.chosen.map(({ key }) => key), now: queuing.at }));
  deps.queueTickets(queuing.chosen, choice, { plan: true, origin: IDLE_FILL_ORIGIN });
  queuing.chosen.forEach((ticket, index) => deps.log(`${ticket.key}: queued by=${IDLE_FILL_ORIGIN.by} reason=${IDLE_FILL_ORIGIN.reason} on ${choice.model} at ${choice.effort} (priority ${ticket.priority}, ${queuing.before + index + 1} of ${queuing.perDay} today)`));
}

/**
 * The tickets the fill may queue, in the order it takes them: those the tracker lists with the label that are ready by their own text ({@link notReadyReason}), not on the queue, not handed to a person by their last run, with no open blocker,
 * and not held by another instance. THROWS when the tracker cannot be asked, which fills nothing this pass.
 * @param deps what the sweep needs of the board
 * @param read the instance's ticket label and the queue the tickets would join
 */
async function readyTickets(deps: IdleFillDeps, read: ReadyRead): Promise<Ticket[]> {
  const listed = (await deps.source.labelled?.(read.label)) ?? [];
  const own = listed.filter((ticket) => notReadyReason(ticket, read.label) === null && find(read.queue, ticket.key) === undefined && !leftToAPerson(read.queue, ticket.key));
  const keys = own.map(({ key }) => key);
  const blockers: ReadonlyMap<string, readonly Blocker[]> = deps.source.blockers === undefined || keys.length === 0 ? new Map() : await deps.source.blockers(keys);
  const unblocked = own.filter((ticket) => !(blockers.get(ticket.key) ?? []).some(isOpenBlocker));
  return inFillOrder(await notTaken(deps, unblocked));
}

/**
 * Whether the last thing that happened to the ticket's run on this board left the ticket to a person: the run ended with a `needs-human` outcome (the run log does not keep which item of the escalation list it named, so every such end counts),
 * or a person took the queued run off the board. PURE.
 * @param queue the queue, whose run log is read
 * @param key the ticket's key
 */
function leftToAPerson(queue: Queue, key: string): boolean {
  const last = logOf(queue, key).findLast(({ kind }) => kind === "finished" || kind === "queued" || kind === "started" || kind === "removed");
  return last?.kind === "removed" || (last?.kind === "finished" && last.outcome === "needs-human");
}

/**
 * The tickets another instance does not hold: one in a taken state whose latest claim names another instance is left out. A claim that cannot be read THROWS, and fills nothing.
 * @param deps what the sweep needs of the board
 * @param tickets the tickets to check
 */
async function notTaken(deps: IdleFillDeps, tickets: readonly Ticket[]): Promise<Ticket[]> {
  const inProgress = tickets.filter((ticket) => inWork(ticket, deps.takenStates));
  const claims = deps.source.claims === undefined || inProgress.length === 0 ? new Map<string, string>() : await deps.source.claims(inProgress.map(({ key }) => key));
  return tickets.filter((ticket) => takenState(ticket, deps.takenStates, claims.get(ticket.key), deps.claimant()) === null);
}

/**
 * The cap signal for the ready tickets that wait at the cap: written while any does, and cleared when none does. Nothing below the cap.
 * @param deps what the sweep needs of the board
 * @param memory what the sweep remembers between passes
 * @param round the settings, the time, how many the fill has queued today, and the ready tickets left waiting
 */
function keepCapSignal(deps: IdleFillDeps, memory: Memory, round: CappedRound): void {
  if (round.used < round.settings.perDay) return;
  if (round.waiting.length > 0) holdSignal(deps, memory, round);
  else clearSignal(deps, memory);
}

/**
 * Write the cap signal naming the ready tickets that wait, unless it is the one already written.
 * @param deps what the sweep needs of the board
 * @param memory what the sweep remembers between passes
 * @param round the settings, the time, how many the fill has queued today, and the ready tickets left waiting
 */
function holdSignal(deps: IdleFillDeps, memory: Memory, round: CappedRound): void {
  remember(memory, { capSince: memory.capSince ?? round.at });
  const named = round.waiting.slice(0, SIGNAL_KEYS).map(({ key }) => key).join(", ");
  const count = round.waiting.length;
  const reason = `Idle fill reached its cap of ${round.settings.perDay} runs today (UTC); ${count} ready ticket${count === 1 ? " waits" : "s wait"}: ${named}`;
  write(deps, memory, [{ kind: "idle-fill-cap", key: null, since: memory.capSince ?? round.at, reason, act: `queue(keys: [${named}]) to queue them yourself, or raise tickets.idleFill.perDay` }]);
}

/**
 * Write no idle fill signal, unless none is the one already written.
 * @param deps what the sweep needs of the board
 * @param memory what the sweep remembers between passes
 */
function clearSignal(deps: IdleFillDeps, memory: Memory): void {
  remember(memory, { capSince: null });
  write(deps, memory, []);
}

/**
 * Replace the idle fill's signals with `signals` when they are not the ones last written.
 * @param deps what the sweep needs of the board
 * @param memory what the sweep remembers between passes
 * @param signals the signals the idle fill holds now
 */
function write(deps: IdleFillDeps, memory: Memory, signals: readonly BoardSignal[]): void {
  const json = JSON.stringify(signals);
  if (memory.written === json) return;
  deps.signals(signals);
  remember(memory, { written: json });
}

/**
 * Say `line` once for as long as the board runs: a failure that lasts is not repeated at each sweep.
 * @param deps what the sweep needs of the board
 * @param memory what the sweep remembers between passes
 * @param line what to say
 */
function sayOnce(deps: IdleFillDeps, memory: Memory, line: string): void {
  if (memory.said.has(line)) return;
  memory.said.add(line);
  deps.log(line);
}

/**
 * Keep `changes` in what the sweep remembers.
 * @param memory what the sweep remembers between passes
 * @param changes the fields that change, with their new values
 */
function remember(memory: Memory, changes: Partial<Memory>): void {
  Object.assign(memory, changes);
}
