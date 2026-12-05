// @ts-check
// module: the waits on a person that name no item of the escalation list (A11-461) -- what waits, since when and why. PURE.
//
// ON 2026-11-16 WORK SAT WAITING FOR A PERSON WITH NOTHING TELLING ANYONE: two pull requests with green checks and no review for ten hours, a run on a person's decision for eight hours with nine tickets behind it, and two approved pull
// requests that were never queued. `/api/interventions` counts the times a person stepped in, but only for the kinds of wait the board already knows; these were silent. This reads the queue for the kinds a person is waited on in
// without the escalation list naming them, and a wait of more than {@link WAIT_LIMIT_MS} is the health signal {@link UNROUTED_WAIT_SIGNAL} (`sweep.ts`). Fixing each kind is its own ticket: this makes them visible and filed.
//
// A CASE HAS A STABLE `id`, so the sweep can remember when it first saw one. Where the board already records when a wait began (`waitSince`, `unmergedSince`, a working note's `at`) that is `since`; for the rest `since` is null
// and the sweep's own first sight stands in for it.
import { escalationItem, type EscalationItem } from "../escalation.ts";
import { verdictNote, workStatus } from "../board-view/pull-status-and-notes.ts";
import { holderMove, waitTarget } from "../board-view/long-waits.ts";
import { openPulls } from "../board-view/view-types-and-filters.ts";
import type { Entry, Queue } from "../queue/queue-entries-and-outcomes.ts";
import type { WaitingRun } from "../session-answers.ts";

/** The health signal's name: one name, so the pool bar and the health page show the same thing. */
export const UNROUTED_WAIT_SIGNAL = "unrouted-human-wait";

/** How long a wait on a person may last, with no escalation item named, before the signal fires: thirty minutes. */
export const WAIT_LIMIT_MS = 30 * 60_000;

/** The kinds of wait the signal covers. A ticket is filed for each kind that has none open. */
export const WAIT_KINDS = ["verdict-not-posted", "session-wait", "approved-unqueued", "held-by-unpushed-run", "needs-you-off-list"] as const;
export type WaitKind = (typeof WAIT_KINDS)[number];

/** What each kind is, in a sentence a ticket and the health page quote. */
export const KIND_WORDS: Readonly<Record<WaitKind, string>> = {
  "verdict-not-posted": "a reviewer that ended with no verdict on its pull request (\"verdict not posted\")",
  "session-wait": "a run that waits on the person's session and has had no answer",
  "approved-unqueued": "an approved pull request with green checks that is not in the merge queue and has no auto-merge",
  "held-by-unpushed-run": "a queued ticket held by a run that has no pushed branch and cannot move by itself",
  "needs-you-off-list": "a Needs-you card whose question names no item of the escalation list",
};

/** One wait on a person: its kind, a stable id, the ticket it is on, what waits, why, and since when (null when the board records no start). */
export type WaitCase = Readonly<{ kind: WaitKind; id: string; ticket: string; what: string; why: string; since: number | null }>;

/** A case that has lasted past the limit, with the time it began. */
export type FiringWait = WaitCase & Readonly<{ since: number }>;

const keyOf = (entry: Entry): string => entry.ticket.key;

/** Whether the run `entry` is a finished Needs-you card for a `needs-human` stop, as the board reads its status among `entries`. */
const isNeedsYouStop = (entry: Entry, entries: readonly Entry[]): boolean => entry.phase === "finished" && entry.outcome?.kind === "needs-human" && workStatus(entry, entries) === "needs-you";

/** The item of the list the `needs-human` stop of the run `entry` names; undefined for any other outcome, and for a stop that names none or an id not on the list. */
const stopItem = (entry: Entry): EscalationItem | undefined => entry.outcome?.kind === "needs-human" ? escalationItem(entry.outcome.escalation) : undefined;

/** Whether the run `entry` is a Needs-you card among `entries` whose `needs-human` stop names an item of the list: the card routes it to the person. */
const isRoutedStop = (entry: Entry, entries: readonly Entry[]): boolean => isNeedsYouStop(entry, entries) && stopItem(entry) !== undefined;

/** Whether the run `entry` is a Needs-you card among `entries` whose `needs-human` stop names no item of the list. */
const isUnroutedStop = (entry: Entry, entries: readonly Entry[]): boolean => isNeedsYouStop(entry, entries) && stopItem(entry) === undefined;

/** Whether the unanswered ask `run` of the person's session names an item of the list: the session's queue and `needs_attention` list it for the person (A11-520). */
const isRoutedAsk = (run: WaitingRun): boolean => escalationItem(run.escalation) !== undefined;

/** Every wait on a person the board's `queue` holds that names no item of the escalation list, whatever its age: the sweep decides which have lasted. `unanswered` is the asks of the person's session with no answer. PURE. */
export function unroutedWaits(queue: Queue, unanswered: readonly WaitingRun[]): WaitCase[] {
  return [...verdictsNotPosted(queue.entries), ...sessionWaits(unanswered), ...approvedUnqueued(queue.entries), ...heldByUnpushedRun(queue.entries, unanswered), ...needsYouOffList(queue.entries)];
}

/** The Needs-you cards among the queue's `entries` whose stop names no item of the escalation list: the card is for a person, and no list item says why. */
function needsYouOffList(entries: readonly Entry[]): WaitCase[] {
  return entries.flatMap((entry): WaitCase[] => {
    const { outcome } = entry;
    if (outcome?.kind !== "needs-human" || !isUnroutedStop(entry, entries)) return [];
    return [{ kind: "needs-you-off-list", id: `needs-you-off-list:${keyOf(entry)}`, ticket: keyOf(entry), what: `${keyOf(entry)}'s Needs-you card`, why: outcome.reason, since: entry.finishedAt ?? null }];
  });
}

/**
 * The queued runs among the queue's `entries` held on the files of a run that has no pushed branch and cannot move by itself. A holder that can move (its worker is at work, or it waits only on GitHub) owns the wait: its push or pull request
 * releases or narrows the files, so nothing waits on a person (A11-486). Whether it can move is the board's own reading, {@link holderMove}, so the long-wait list, `doctor` and this signal never disagree. A holder that
 * cannot move but waits on a person through an item of the escalation list owns the wait too: that wait is routed ({@link waitsRouted}, A11-521), whether by an ask among `unanswered` or by its Needs-you stop.
 */
function heldByUnpushedRun(entries: readonly Entry[], unanswered: readonly WaitingRun[]): WaitCase[] {
  return entries.flatMap((entry): WaitCase[] => {
    const target = waitTarget(entry, entries);
    if (target === null || target.kind !== "files" || entry.waitSince?.on !== target.key) return [];
    const holder = entries.find((each) => each.ticket.key === target.key && each.phase !== "queued");
    if (holder === undefined || holder.pushed !== undefined) return [];
    const move = holderMove(target.key, entries);
    if (move.moves || waitsRouted(target.key, entries, unanswered)) return [];
    return [{ kind: "held-by-unpushed-run", id: `held-by-unpushed-run:${keyOf(entry)}:${target.key}`, ticket: keyOf(entry), what: `${keyOf(entry)}, queued behind ${target.key}'s files`, why: `${target.key}'s run holds the files and has no pushed branch: ${move.words}`, since: entry.waitSince.since }];
  });
}

/**
 * Whether the ticket `holder`'s run among `entries` waits on a person through an item of the escalation list: an ask among `unanswered` that names one, or a Needs-you stop that names one. That routed wait owns the tickets
 * queued behind the run's files, since the answer that moves the run releases them (A11-521). The run still cannot move by itself, so {@link holderMove} keeps saying so; the stop read is of the run it reads.
 */
function waitsRouted(holder: string, entries: readonly Entry[], unanswered: readonly WaitingRun[]): boolean {
  const runs = entries.filter((entry) => keyOf(entry) === holder);
  const current = runs.find(({ phase }) => phase !== "finished") ?? runs[0];
  return unanswered.some((run) => run.keys.includes(holder) && isRoutedAsk(run)) || (current !== undefined && isRoutedStop(current, entries));
}

/** The open pull requests of the queue's `entries` approved with green checks that nothing merges, unless auto-merge is on and the queue is about to take them. */
function approvedUnqueued(entries: readonly Entry[]): WaitCase[] {
  return entries.filter((entry) => entry.phase === "finished").flatMap((entry) => openPulls(entry).flatMap(({ url }): WaitCase[] => {
    const head = entry.pullHeads?.[url];
    if (head?.unmergedSince === undefined || head.notMerging?.startsWith("auto-merge is on") === true) return [];
    return [{ kind: "approved-unqueued", id: `approved-unqueued:${url}`, ticket: keyOf(entry), what: `${url}, approved with green checks`, why: head.notMerging ?? "it is not in the merge queue, and no auto-merge puts it there", since: head.unmergedSince }];
  }));
}

/**
 * The runs that wait on the person's session for an ask among `unanswered` (nobody has answered it) that names no item of the escalation list. An ask that names one is routed: the session's queue and `needs_attention` list it for the person,
 * and the worker's `until` wakes it again (A11-520). {@link escalationItem} decides what is on the list, as it does for a stop.
 */
function sessionWaits(unanswered: readonly WaitingRun[]): WaitCase[] {
  return unanswered.filter((run) => !isRoutedAsk(run)).map((run) => ({ kind: "session-wait", id: `session-wait:${run.key}`, ticket: run.key, what: `${run.key} waits on the person's session`, why: run.ask, since: run.at }));
}

/**
 * The finished runs among the queue's `entries` whose reviewer's verdict is not on their pull request, as the board's card says it ({@link verdictNote}): a run whose pull requests have all merged or closed owes none (A11-488). One with a retry
 * scheduled (`verdictRetryAt`, A11-485) is being moved on by the pool, which starts a fresh reviewer then: its wait is counted from that time, so it fires only when the retry is overdue by the limit, which a pool that retries never lets happen.
 */
function verdictsNotPosted(entries: readonly Entry[]): WaitCase[] {
  return entries.flatMap((entry): WaitCase[] => {
    const why = verdictNote(entry);
    return why === null ? [] : [{ kind: "verdict-not-posted", id: `verdict-not-posted:${keyOf(entry)}`, ticket: keyOf(entry), what: `the reviewer of ${keyOf(entry)}'s pull request`, why, since: entry.verdictRetryAt ?? null }];
  });
}

/** The `cases` that have lasted more than {@link WAIT_LIMIT_MS} at `now`, as they began: `since` is the board's own record, else `firstSeen` (when the sweep first saw the case), else the case is too new to count. PURE. */
export function firingWaits(cases: readonly WaitCase[], firstSeen: Readonly<Record<string, number>>, now: number): FiringWait[] {
  return cases.flatMap((each): FiringWait[] => {
    const since = each.since ?? firstSeen[each.id];
    return since !== undefined && now - since > WAIT_LIMIT_MS ? [{ ...each, since }] : [];
  });
}
