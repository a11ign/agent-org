// @ts-check
/**
 * Which closed tickets the board archives (A11-535). A ticket is archived some days after it closed, once nothing on the board or in the tracker still needs it: no open sub-issue, no open pull request, no run on the
 * board that is not settled, no board-reliability watch that may still reopen it, and every After-merge check of it passed or superseded, or none at all. PURE.
 */
import type { ChecksFile } from "../after-merge/checks.ts";
import type { ClosedTicket } from "../source.ts";

/** How many days after it closed a ticket is archived: the longest window an After-merge check is given (`7d`), and what the chairman's archive of 2026-12-05 kept. */
export const ARCHIVE_AFTER_DAYS = 7;
/** The days, in ms. */
export const ARCHIVE_AFTER_MS = ARCHIVE_AFTER_DAYS * 24 * 60 * 60 * 1000;
/** The most tickets one pass archives, so a backlog costs the tracker a bounded number of calls each pass. */
export const MAX_ARCHIVES_PER_PASS = 50;

/**
 * What the board knows of the closed tickets: the keys with an open pull request, the keys the board still needs for its own reasons (a run on the board that is not settled, a board-reliability watch that may still reopen
 * the ticket), and the After-merge checks.
 */
export type ArchiveFacts = Readonly<{ openPulls: ReadonlySet<string>; kept: ReadonlySet<string>; checks: ChecksFile }>;

/** The checks that leave a ticket archivable once closed: passed, or superseded by another. */
const CLOSED_CHECKS: ReadonlySet<string> = new Set(["passed", "superseded"]);

/**
 * The tickets of `closed` to archive this pass at `now`, oldest first, at most {@link MAX_ARCHIVES_PER_PASS}: closed long enough, with no open sub-issue, and, by `facts`, no open pull request, nothing the board keeps it for,
 * and every check done. PURE.
 */
export function toArchive(closed: readonly ClosedTicket[], facts: ArchiveFacts, now: number): ClosedTicket[] {
  return oldEnough(closed, now)
    .filter(({ key }) => !facts.openPulls.has(key) && !facts.kept.has(key) && checksDone(facts.checks, key))
    .slice(0, MAX_ARCHIVES_PER_PASS);
}

/** The tickets of `closed` that closed more than {@link ARCHIVE_AFTER_DAYS} before `now`, with no open sub-issue: those worth asking the tracker about pull requests for, oldest first. PURE. */
export function oldEnough(closed: readonly ClosedTicket[], now: number): ClosedTicket[] {
  return closed.filter(({ closedAt, openChildren }) => closedAt < now - ARCHIVE_AFTER_MS && openChildren === 0).sort((a, b) => a.closedAt - b.closedAt);
}

/** Whether every After-merge check of `key` in `checks` is passed or superseded; a ticket with none has nothing to wait for. PURE. */
export function checksDone(checks: ChecksFile, key: string): boolean {
  return Object.values(checks.checks).filter((check) => check.key === key).every(({ state }) => CLOSED_CHECKS.has(state));
}
