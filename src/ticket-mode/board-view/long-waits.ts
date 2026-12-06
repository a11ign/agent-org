// @ts-check
// module: a queued run that has waited a long time on the same ticket (A11-298) -- what it waits on, and whether that ticket can move. PURE.
//
// ON 2026-10-25 EVERY TICKET OF A REPOSITORY WAITED 30 HOURS on the files of a pull request that had merged, and nothing on the board said a wait was long. A queued run is held by a ticket that blocks it or by the files of
// a run that holds them. The pool records which ticket and since when (`waitSince`, `recordWaits` in `queue/queue-long-waits.ts`); a wait on the same ticket for more than {@link LONG_WAIT_MS} is listed on the board's
// Runs page and by `doctor`, with the state of the ticket waited on and whether it can move by itself. Like the rest of `board-view/`, it is sent to the browser as one script with its relative imports dropped.
import { idleBlockerOf, idleWords } from "./idle-blocker.ts";
import { overlapWait } from "./overlap-hold.ts";
import { reservedBy } from "./overlap-reserve.ts";
import { waitsOn, workStatus } from "./pull-status-and-notes.ts";
import { untilOf } from "./wait-deadline.ts";
import { clockOf } from "./update-banner.ts";
import { dayOf } from "./run-reason.ts";
import { openPulls, RUN_STATUSES, type RunStatus, type ViewEntry } from "./view-types-and-filters.ts";

/** One wait a run's worker declared, as the board reads it. */
type DeclaredWait = NonNullable<NonNullable<ViewEntry["working"]>["waits"]>[number];

/** How long a queued run may wait on the same ticket before the board and `doctor` list the wait: two hours. */
export const LONG_WAIT_MS = 2 * 60 * 60_000;

/** The ticket a queued run waits on and why: a `blocker` that holds it back, or the `files` of a run that holds paths it needs. */
export type WaitTarget = Readonly<{ key: string; kind: "blocker" | "files" }>;

/** The statuses of a run that moves on its own, or when a pull request is reviewed or merged: something is at work on it, or it is only waiting for GitHub. Waiting is read by why it waits ({@link waitingMove}). Any other status needs a person or another ticket first. */
const MOVES: ReadonlySet<RunStatus> = new Set(["working", "planning", "reviewing", "queued", "awaiting-review", "ready-to-merge", "publishing"]);

/** Whether a ticket's run can move by itself, and the sentence that says why: the status the board shows for it, and what it waits on when it is Blocked or Waiting. */
export type HolderMove = Readonly<{ moves: boolean; words: string }>;

/** Whether a run moves with no person, and what the sentence names after its status: what it waits on, or what a queued one waits behind. */
type RunMove = Readonly<{ moves: boolean; on: string }>;

/** The label the board shows for a status. */
const labelOf = (status: RunStatus): string => RUN_STATUSES.find((each) => each.status === status)?.label ?? status;

/** A queued run that has waited longer than {@link LONG_WAIT_MS} on the same ticket. */
export type LongWait = Readonly<{ key: string; on: string; kind: WaitTarget["kind"]; since: number; holder: HolderMove }>;

/** Whether a run has waited on `target` for longer than {@link LONG_WAIT_MS} at `now`: the board recorded the start of a wait on that ticket (`waitSince`), not on another one. PURE. */
const waitedLong = (since: ViewEntry["waitSince"], target: WaitTarget, now: number): since is NonNullable<ViewEntry["waitSince"]> =>
  since !== undefined && since.on === target.key && now - since.since > LONG_WAIT_MS;

/** The queued runs that have waited more than {@link LONG_WAIT_MS} at `now` on the ticket they wait on now, longest first. A wait the board has not recorded the start of is not counted. PURE. */
export function longWaits(entries: readonly ViewEntry[], now: number): LongWait[] {
  return entries.flatMap((entry): LongWait[] => {
    const target = waitTarget(entry, entries);
    const since = entry.waitSince;
    if (target === null || !waitedLong(since, target, now)) return [];
    return [{ key: entry.ticket.key, on: target.key, kind: target.kind, since: since.since, holder: holderMove(target.key, entries) }];
  }).sort((a, b) => a.since - b.since || (a.key < b.key ? -1 : 1));
}

/** What a queued run waits on right now: its first blocker that holds it, else the run whose files it contests or whose reservation holds it (A11-556); null for a run that is not queued or waits on neither. PURE. */
export function waitTarget(entry: ViewEntry, entries: readonly ViewEntry[]): WaitTarget | null {
  if (entry.phase !== "queued") return null;
  const blocker = waitsOn(entry, entries)[0];
  if (blocker !== undefined) return { key: blocker.key, kind: "blocker" };
  const holder = overlapWait(entry, entries) ?? reservedBy(entry, entries);
  return holder === null ? null : { key: holder.key, kind: "files" };
}

/** Where the ticket `on` stands on the board and whether it can move: a ticket with no run is worked by nobody, so the sentence says what the board does about it (A11-347); a Blocked one waits on another ticket itself, and a Waiting one is read by what it waits on. PURE. */
export function holderMove(on: string, entries: readonly ViewEntry[]): HolderMove {
  const runs = entries.filter(({ ticket }) => ticket.key === on);
  const run = runs.find(({ phase }) => phase !== "finished") ?? runs[0];
  if (run === undefined) {
    const idle = idleBlockerOf(on, entries);
    return { moves: idle !== null, words: idleWords(on, idle) };
  }
  const status = workStatus(run, entries);
  const move = runMove(run, status, entries);
  return { moves: move.moves, words: `${on} is ${labelOf(status)}${move.on}, so it ${move.moves ? "can" : "cannot"} move by itself` };
}

/** Whether a run with the status the board shows can move by itself, and what the sentence names after the status: what it waits on, or the files or ticket a queued one waits behind. PURE. */
function runMove(run: ViewEntry, status: RunStatus, entries: readonly ViewEntry[]): RunMove {
  if (status === "waiting") return waitingMove(run, entries);
  const itself = waitTarget(run, entries);
  return { moves: MOVES.has(status), on: itself === null ? "" : `, waiting on ${itself.key}${itself.kind === "files" ? "'s files" : ""}` };
}

/**
 * Why a Waiting run waits, read as {@link workStatus} reads it (A11-510): a running run out of Claude allowance resumes at the reset (A11-434), and one parked on background work, a fleet job or a CI run its worker declared is
 * woken by the pool, at the deadline at the latest (A11-272), so both move by themselves, past their deadline too, which is the stall detection's case. A declared wait on the person's session waits on a person, and one on
 * another ticket or a pull request, like a finished run the planner marked as waiting on a ticket (`waitingOnTicket`, A11-343), moves only when that ticket does, as a Blocked run does. PURE.
 */
function waitingMove(run: ViewEntry, entries: readonly ViewEntry[]): RunMove {
  const held = run.allowance;
  if (run.phase !== "finished" && held !== undefined) return { moves: true, on: ` for its Claude allowance, until ${dayOf(held.until, held.since)}${clockOf(held.until)}` };
  const note = run.working;
  if (run.phase !== "finished" && note?.waiting === true) {
    const others = waitedOnOthers(note.waits ?? [], entries);
    return others === null ? { moves: true, on: ` on background work${untilOf(note)}` } : { moves: false, on: ` on ${others}` };
  }
  return { moves: false, on: run.waitingOnTicket === undefined ? "" : ` on ${run.waitingOnTicket.key}` };
}

/** What a declared wait the run's worker sits in waits on that only a person or another ticket ends: the person's session, a ticket, or a pull request (named by the ticket whose run has it open, else by its address); null when nothing does. PURE. */
function waitedOnOthers(waits: readonly DeclaredWait[], entries: readonly ViewEntry[]): string | null {
  if (waits.some(({ kind }) => kind === "session")) return "the person's session";
  for (const wait of waits) {
    if (wait.kind === "ticket") return wait.key;
    if (wait.kind === "pullRequest") return entries.find((entry) => openPulls(entry).some(({ url }) => url === wait.url))?.ticket.key ?? wait.url;
  }
  return null;
}

/** The sentence the board and `doctor` say of a long wait: `A11-229 has waited 31 h 20 min on A11-232's files: A11-232 is Blocked, waiting on A11-231, so it cannot move by itself.` PURE. */
export const longWaitSentence = (wait: LongWait, now: number): string =>
  `${wait.key} has waited ${waitedWords(now - wait.since)} on ${wait.on}${wait.kind === "files" ? "'s files" : ", which blocks it"}: ${wait.holder.words}.`;

/** How long a wait has run, as the board says a duration: `45 min`, `31 h 20 min`. PURE. */
export function waitedWords(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
