// @ts-check
/**
 * What the board's idle fill (A11-559) decides without asking anyone: whether free slots are idle, which tickets are ready, in what order they are taken, and which of them are taken for the room there is. PURE: the sweep (`sweep.ts`)
 * reads the tracker and the queue, calls these, and acts.
 */
import { overlapHits } from "../board-view/overlap-hold.ts";
import type { ViewEntry } from "../board-view/view-types-and-filters.ts";
import { repoOfProject } from "../project-repo.ts";
import { nextStarts } from "../queue.ts";
import { byIdentifier, type Entry, type Queue, type RunChoice } from "../queue/queue-entries-and-outcomes.ts";
import { slotsHeld } from "../queue/queue-transitions.ts";
import { regionClaimsOf } from "../region-claims.ts";
import type { Blocker, Ticket } from "../source.ts";

/** The label that keeps a ticket off the idle fill, matched whatever its case. */
export const DO_NOT_QUEUE = "do not queue";

/** How long free slots must have stayed free, with nothing queued able to start, before the board fills them: more than this, in ms. */
export const IDLE_AFTER_MS = 15 * 60 * 1000;

const STARTABLE_TYPES: ReadonlySet<string> = new Set(["backlog", "unstarted"]);
const FINISHED_TYPES: ReadonlySet<string> = new Set(["completed", "canceled", "duplicate"]);
const ACCEPTANCE = /^#{1,6}\s*Acceptance\b/im;
const DONE_WHEN = /^#{1,6}\s*Done[- ]when\b/im;

/** What the board knows of the host when it asks whether slots are idle: the queue, the load against the cores, and the time. */
export type IdleReading = Readonly<{ queue: Queue; load: number; cores: number; now: number }>;

/**
 * How many slots are idle: free, while the queue runs, the host is not loaded past its cores, and no queued run can start in them (`nextStarts`, which holds back a run that waits on an overlap or on a reservation). Zero otherwise. PURE.
 * @param reading the queue, the host's load and the time
 */
export function idleSlots(reading: IdleReading): number {
  const { queue, load, cores, now } = reading;
  if (queue.paused || load > cores) return 0;
  const free = queue.max - slotsHeld(queue);
  return free > 0 && nextStarts(queue, load, cores, now).length === 0 ? free : 0;
}

/**
 * Why the ticket is not ready from what the tracker says of it alone, or null when it is: it carries the ticket `label`, has not started (Backlog or Todo), has an Acceptance and a Done-when section, carries no `do not queue` label,
 * and is not a parent. What needs another read (blockers, claims) and what the board knows (its queue, its log) is the sweep's. PURE.
 * @param ticket the ticket as the tracker lists it
 * @param label the instance's ticket label
 */
export function notReadyReason(ticket: Ticket, label: string): string | null {
  const names = (ticket.labels ?? []).map(({ name }) => name.trim().toLowerCase());
  if (!names.includes(label.trim().toLowerCase())) return `it does not carry the label ${label}`;
  if (ticket.statusType === undefined || !STARTABLE_TYPES.has(ticket.statusType)) return `it is ${ticket.status}, not Backlog or Todo`;
  if (names.includes(DO_NOT_QUEUE)) return "it carries the label do not queue";
  if (!ACCEPTANCE.test(ticket.description) || !DONE_WHEN.test(ticket.description)) return "it has no Acceptance and Done-when sections";
  if ((ticket.children ?? []).length > 0) return "it is a parent with open sub-issues";
  return null;
}

/**
 * Whether a ticket blocks another while it is open: the tracker does not hold it completed, canceled or a duplicate. PURE.
 * @param blocker the blocking ticket as the tracker reports it, of which only the state is read
 */
export const isOpenBlocker = (blocker: Pick<Blocker, "state">): boolean => !FINISHED_TYPES.has(blocker.state);

/**
 * The rank of a priority in the order the fill takes tickets: urgent (1), high, medium, low, then none (0). PURE.
 * @param priority the tracker's priority number, 0 for none
 */
const priorityRank = (priority: number): number => (priority >= 1 && priority <= 4 ? priority : 5);

/**
 * The time a ticket was created (ms), or infinity when the tracker did not say, so such a ticket comes after those that have one. PURE.
 * @param ticket the ticket as the tracker lists it
 */
const createdMs = (ticket: Ticket): number => {
  const at = ticket.createdAt === undefined ? Number.NaN : Date.parse(ticket.createdAt);
  return Number.isNaN(at) ? Number.POSITIVE_INFINITY : at;
};

/**
 * The tickets in the order the fill takes them: priority first (urgent, high, medium, low, none), then the oldest first, then by key. PURE.
 * @param tickets the ready tickets
 */
export const inFillOrder = (tickets: readonly Ticket[]): Ticket[] =>
  [...tickets].sort((first, second) => priorityRank(first.priority) - priorityRank(second.priority) || compareAge(first, second) || byIdentifier(first.key, second.key));

/**
 * The older of two tickets first; equal ages (or neither known) tie. PURE.
 * @param first one ticket
 * @param second the other ticket
 */
function compareAge(first: Ticket, second: Ticket): number {
  const [left, right] = [createdMs(first), createdMs(second)];
  return left === right ? 0 : left < right ? -1 : 1;
}

/** What choosing needs: the ready tickets in fill order, how many may be taken, the queue they would join, the repositories this machine clones, and the choice they would be queued on. */
export type FillRequest = Readonly<{ ready: readonly Ticket[]; room: number; queue: Queue; clones: readonly string[]; choice: RunChoice; now: number }>;

/**
 * The tickets the fill takes: at most `room`, the ones whose repositories and files are disjoint from what runs first, each in fill order, and then, for any room that is left, the ones that overlap, in fill order. A ticket taken counts as
 * starting for the ones after it, so two that overlap are not both taken as disjoint. PURE.
 * @param request the ready tickets, the room, and what they would join
 */
export function chooseFill(request: FillRequest): Ticket[] {
  const disjoint = takeDisjoint(request);
  const overlapping = request.ready.filter((ticket) => !disjoint.includes(ticket));
  return [...disjoint, ...overlapping.slice(0, Math.max(0, request.room - disjoint.length))];
}

/**
 * The tickets, in order and up to the room, that overlap neither a run of the queue nor a ticket taken before them. PURE.
 * @param request the ready tickets, the room, and what they would join
 */
function takeDisjoint(request: FillRequest): Ticket[] {
  const holders = [...holdersOf(request.queue)];
  const taken: Ticket[] = [];
  for (const ticket of request.ready) {
    if (taken.length < request.room && overlapHits(candidateOf(ticket, request), holders).length === 0) {
      taken.push(ticket);
      holders.push({ ...candidateOf(ticket, request), phase: "starting" });
    }
  }
  return taken;
}

/**
 * The runs that hold files for the overlap rule: every entry of the queue, with a queued run that holds a reservation (A11-556) counted as starting, since runs that overlap its files wait behind it. PURE.
 * @param queue the board's queue, whose entries are the runs that hold files
 */
export const holdersOf = (queue: Queue): readonly ViewEntry[] => queue.entries.map((entry) => (entry.phase === "queued" && entry.reservedSince !== undefined ? { ...entry, phase: "starting" as const } : entry));

/**
 * The queued run the ticket would be, for the overlap rule to read its claim: the paths its Region names, and its project's repository. PURE.
 * @param ticket the ticket as the tracker lists it
 * @param request the repositories this machine clones, the choice, and the time the run would be queued
 */
function candidateOf(ticket: Ticket, request: Pick<FillRequest, "clones" | "choice" | "now">): Entry {
  const { clones, choice, now } = request;
  return { ticket, repos: [], ...choice, phase: "queued", queuedAt: now, regionPaths: regionClaimsOf(ticket.description, clones), projectRepo: repoOfProject(ticket.projectSummary, clones) };
}
