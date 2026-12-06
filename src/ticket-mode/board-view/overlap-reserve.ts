// @ts-check
import { claimOf, pathsOverlap, repoPath, sequenced, type Claim } from "./overlap-hold.ts";
import type { ViewEntry } from "./view-types-and-filters.ts";

/**
 * The reservation that holds a queued run back (A11-556): the run that holds it (`key`), since when (`since`), and the files both claim, each the narrower path within its repository (`overlaps`), or the repository both name when one of the two
 * claims all of it (`repoWide`, with no `overlaps`).
 */
export type Reservation = Readonly<{ key: string; since: number; overlaps: readonly string[]; repoWide?: string }>;

/** A queued run that holds a reservation: it has `reservedSince`, which `recordReservations` (`queue/queue-reserve.ts`) sets once the run has waited on overlap for `tickets.overlapReserveMinutes`. */
type Reserving = ViewEntry & { reservedSince: number };

/**
 * The reservation that holds the queued run `entry`, or null when none does (A11-556). A run R holds one while it is queued with `reservedSince`. It holds `entry` back when all of these hold: R is another run, the two are not sequenced on
 * purpose (neither blocks the other), their claims share a file or a repository ({@link claimOf}, which leaves out scaffolding and declared generated files and gives none to a run started anyway), and `entry` is the newer of the two. Reservations go
 * oldest first: of the runs that hold `entry` back, the one that has held a reservation longest is named. A run at work is never stopped by one, and a run that touches none of the reserved files is never held. `entries` is the whole queue. PURE.
 */
export function reservedBy(entry: ViewEntry, entries: readonly ViewEntry[]): Reservation | null {
  if (entry.phase !== "queued") return null;
  const mine = claimOf(entry);
  const holding = entries.flatMap((other): Reservation[] => {
    if (!isReserving(other) || !holdsBackNewer(other, entry, entries)) return [];
    const shared = sharedBetween(mine, claimOf(other));
    return shared === null ? [] : [{ key: other.ticket.key, since: other.reservedSince, ...shared }];
  });
  return holding.reduce<Reservation | null>((oldest, each) => (oldest === null || each.since < oldest.since ? each : oldest), null);
}

/** Whether `reserving` is a run other than `entry`, not sequenced with it on purpose, and older than it, so that its reservation may hold `entry` back. `entries` is the queue. PURE. */
const holdsBackNewer = (reserving: Reserving, entry: ViewEntry, entries: readonly ViewEntry[]): boolean =>
  reserving.ticket.key !== entry.ticket.key && !sequenced(entry, reserving) && isNewerThan(entry, reserving, entries);

/** Whether `run` is queued and holds a reservation. PURE. */
const isReserving = (run: ViewEntry): run is Reserving => run.phase === "queued" && run.reservedSince !== undefined;

/**
 * Whether `entry` is newer than `reserving`, which holds a reservation: `entry` has none and was queued later, or its own began later. Two reservations that began together, and two runs queued together, are told apart by their place in
 * `entries`, so no two runs hold each other. PURE.
 */
function isNewerThan(entry: ViewEntry, reserving: Reserving, entries: readonly ViewEntry[]): boolean {
  const queuedLater = queuedAfter(entry, reserving, entries);
  if (entry.reservedSince === undefined || entry.reservedSince === reserving.reservedSince) return queuedLater;
  return entry.reservedSince > reserving.reservedSince;
}

/** Whether `entry` was queued after `other`: later, or at the same moment (runs queued together share it) and later in `entries`. PURE. */
function queuedAfter(entry: ViewEntry, other: ViewEntry, entries: readonly ViewEntry[]): boolean {
  const queuedAt = (run: ViewEntry): number => run.queuedAt ?? 0;
  const place = (run: ViewEntry): number => entries.findIndex(({ ticket }) => ticket.key === run.ticket.key);
  return queuedAt(entry) === queuedAt(other) ? place(entry) > place(other) : queuedAt(entry) > queuedAt(other);
}

/**
 * What the claims `mine` and `theirs` share, or null when they share nothing: the paths both name (each narrow path once), or the repository when either claims all of it and the other names it. It is the overlap hold's rule (A11-374)
 * for two claims that are both of queued runs. PURE.
 */
function sharedBetween(mine: Claim, theirs: Claim): Pick<Reservation, "overlaps" | "repoWide"> | null {
  const repoWide = mine.repoWide ?? theirs.repoWide;
  if (repoWide !== null) return touches(mine, repoWide) && touches(theirs, repoWide) ? { overlaps: [], repoWide } : null;
  const shared = mine.paths.flatMap((own) => theirs.paths.filter((held) => pathsOverlap(own, held)).map((held) => narrower(own, held)));
  return shared.length === 0 ? null : { overlaps: [...new Set(shared)] };
}

/** Whether `claim` names a file in `repo`, or all of it. PURE. */
const touches = (claim: Claim, repo: string): boolean => claim.repoWide === repo || claim.paths.some((path) => repoPath(path)[0] === repo);

/** The narrower of the overlapping paths `own` and `other`, within its repository: the file a directory claim holds, or either when they are equal. PURE. */
const narrower = (own: string, other: string): string => repoPath(own.length >= other.length ? own : other)[1];

/**
 * What the card of a run held back by a reservation says: "Reserved by A11-523 since 23:36 UTC: both touch src/pool-cap.ts". It names at most five files, then how many more, and says the repository when no file is known. `reservation` is
 * what {@link reservedBy} found. PURE.
 */
export function reservationNote(reservation: Reservation): string {
  const lead = `Reserved by ${reservation.key} since ${utcClock(reservation.since)} UTC`;
  return reservation.repoWide === undefined ? `${lead}: both touch ${namedPaths(reservation.overlaps)}` : `${lead}: same repository, files not known`;
}

/** What the card of the queued run `entry` says of the reservation it holds, or null when it holds none. PURE. */
export function holdsNote(entry: ViewEntry): string | null {
  return isReserving(entry) ? `Holds a reservation since ${utcClock(entry.reservedSince)} UTC: newer runs that touch its files wait for it` : null;
}

/** `ms` as the time of day in UTC, `23:36`. PURE. */
const utcClock = (ms: number): string => new Date(ms).toISOString().slice(11, 16);

/** The most paths a note names. */
const MAX_PATHS_NAMED = 5;

/** The `paths` as a note lists them: the first {@link MAX_PATHS_NAMED}, then how many more there are. PURE. */
const namedPaths = (paths: readonly string[]): string =>
  (paths.length <= MAX_PATHS_NAMED ? paths : [...paths.slice(0, MAX_PATHS_NAMED), `and ${paths.length - MAX_PATHS_NAMED} more`]).join(", ");
