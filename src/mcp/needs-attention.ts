// @ts-check
// module: `needs_attention`, everything an agent that manages the board should act on (A11-467) -- worked out from the board's own reads, in the board's own words
//
// THE CHAIRMAN'S SCRIPTS CAUGHT THESE LATE. A11-256 waited 14 hours on a session ask that only `GET /api/session-asks` showed. A11-231 sat crashed for two days, holding A11-232. #2017 sat approved and green but BLOCKED
// behind a cancelled `gate` run. `hourly.sh`, `crashed.py` and `stuck.sh` were bolted on after each. This is the one list in their place, most urgent first, each item with its reason and the tool that acts on it. `stuck.sh` also listed an approved pull request armed and BLOCKED
// on a check that never finished, which the card does not count; `outOfQueuePulls` does (A11-481).
//
// THE BOARD'S WORDS, NOT NEW ONES. A run's status is `runStatus`, a card's line `reasonOf`, a crash's hold `crashedHoldsNote`, a conflict `conflictingPulls`, a stuck merge `notMergingLine` and `mergeNote`, a cancelled gate
// `cancelledStopNote` -- the same pure functions the page runs over the same list view, so "Needs you" here is "Needs you" on the page, and a later change to a card changes this with it.
import { crashedHoldsNote, crashedRunOf } from "../ticket-mode/board-view/crashed-blockers.ts";
import { mergeNote, notMergingLine } from "../ticket-mode/board-view/not-merging.ts";
import { outOfQueuePulls, outOfQueueWords, type OutOfQueuePull } from "../ticket-mode/board-view/out-of-queue.ts";
import { conflictNote, conflictingPulls } from "../ticket-mode/board-view/pull-conflict.ts";
import { pullLabel } from "../ticket-mode/board-view/pull-label.ts";
import { runStatus, waitsOn } from "../ticket-mode/board-view/pull-status-and-notes.ts";
import { cancelledStopNote, reasonOf } from "../ticket-mode/board-view/run-reason.ts";
import { openPulls, type ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import type { HealthRead, QueueRead } from "./board-reads.ts";
import type { SessionAsk } from "../ticket-mode/session-asks.ts";
import { NO_START_MS } from "../ticket-mode/watchdog.ts";
import { isDefectSentence } from "../ticket-mode/trust-defect.ts";
import { queueStalledItems } from "./attention/queue-stalled.ts";
import { boardSignalItems } from "./attention/board-signal-items.ts";
import { explainedBy } from "../ticket-mode/stalls/detect.ts";
import type { BoardSignal } from "../ticket-mode/board-signals/store.ts";

/** How long a pull request may be approved and out of the merge queue, or the board may start nothing it could, before it is listed: the ticket's 20 minutes (A11-467, and `stuck.sh`'s, A11-481). */
export const STUCK_MINUTES = 20;
const MINUTE_MS = 60_000;

/** The kinds of item, most urgent first: the order the list is in. */
export const ATTENTION_KINDS = [
  "session-ask", "trust-defect", "needs-you", "tracker-full", "crashed", "not-merging", "approval-not-covering-head", "unread-pull", "workflow-not-starting", "not-starting", "queue-stalled", "target-missed", "ticketless-pull", "stalled", "idle-fill-cap", "filing-held", "pull-conflict", "pull-red",
] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

/**
 * One thing to act on: what kind, which ticket (null for the board itself), why in the board's words, since when (ms, or null when the board does not say), and the tool that acts on it or who does. `target` (A11-552) is what a board signal says
 * it is about, a pull request's address or a run's ticket key, which a stall is deduped against and which A11-554 files on.
 */
export type AttentionItem = Readonly<{ kind: AttentionKind; key: string | null; reason: string; since: number | null; act: string; target?: string }>;

/**
 * What the list is worked out from: the board's reads. `health` is null when `/api/health` could not be read: the not-starting check is then skipped, and the list says so. `signals` are the board's own (`/api/board-signals`,
 * A11-533), null when they could not be read, or left out by a caller that does not read them.
 */
export type AttentionReads = Readonly<{ asks: readonly SessionAsk[]; queue: QueueRead; health: HealthRead | null; signals?: readonly BoardSignal[] | null }>;

const ENDED_TICKET: ReadonlySet<string> = new Set(["completed", "canceled", "duplicate"]);

/** Each session ask the board lists: a run waits on something only the person's session can do. PURE. */
const askItems = (asks: readonly SessionAsk[]): AttentionItem[] =>
  asks.map((ask) => ({ kind: "session-ask", key: ask.key, reason: `waits on your session: ${ask.ask}`, since: ask.sentAt, act: `answer_session_ask(key: "${ask.key}", result: "<what you saw>") once you have run it` }));

/** Where a run that is not finished shows its dialog: `; pane <pane> in workspace <workspace>` when the board names both (A11-479), else nothing. PURE. */
const paneWords = (entry: ViewEntry): string =>
  (entry.phase === "finished" || entry.pane === undefined || entry.workspace === undefined ? "" : `; pane ${entry.pane} in workspace ${entry.workspace}`);

type RunFigures = NonNullable<NonNullable<HealthRead["figures"]>["runs"]>;

/** Whether no run has started for {@link STUCK_MINUTES}, or none ever has. PURE. */
const startedNothingLately = (runs: RunFigures): boolean => runs.sinceLastStartMs === null || runs.sinceLastStartMs > STUCK_MINUTES * MINUTE_MS;

/**
 * How long the board's hold has stood, in ms: the figure the board serves, or, from an instance older than A11-473 that does not serve it, the time since the last start, which a hold cannot outlast (null: no run
 * has started since the board began). PURE.
 */
const holdAgeMs = (runs: RunFigures): number | null => (typeof runs.holdingForMs === "number" ? runs.holdingForMs : runs.sinceLastStartMs);

/** Whether the board holds every queued run on purpose, and has for longer than the watchdog's no-start window. PURE. */
const heldPastWindow = (runs: RunFigures): boolean => {
  if (!runs.holding) return false;
  const held = holdAgeMs(runs);
  return held === null || held > NO_START_MS;
};

/** Whether the board has a run it would start and a slot for it, and has started nothing lately. PURE. */
const couldStartButDidNot = (runs: RunFigures): boolean => runs.startable > 0 && runs.freeSlots > 0 && startedNothingLately(runs);

/** Whether a paused board holds queued runs and has started nothing lately (or its figures are unread). PURE. */
const isPausedWithWork = (queue: QueueRead, queued: number, runs: RunFigures | undefined): boolean =>
  queue.paused === true && queued > 0 && (runs === undefined || startedNothingLately(runs));

/** Each finished run with an open pull request that conflicts with its base, in the card's words. PURE. */
const conflictItems = (entries: readonly ViewEntry[]): AttentionItem[] =>
  entries.filter((entry) => conflictingPulls(entry).length > 0).map((entry) => ({ kind: "pull-conflict", key: entry.ticket.key,
    reason: conflictNote(entry) ?? conflictingPulls(entry).map(({ url }) => `${pullLabel(url)} conflicts`).join("; "), since: entry.finishedAt ?? null, act: `respond(key: "${entry.ticket.key}")` }));

/** Everything to act on in the board's reads (`asks`, `queue`, `health`, `signals`) at `now`, most urgent kind first, and within a kind the oldest first. PURE. */
export function attentionItems({ asks, queue, health, signals = null }: AttentionReads, now: number): AttentionItem[] {
  const { entries } = queue;
  const items = [...askItems(asks), ...trustDefectItems(entries, now), ...needsYouItems(entries, now), ...boardSignalItems(signals), ...crashedItems(entries, now), ...notMergingItems(entries, now), ...notStartingItems(queue, health),
    ...(queue.paused === true ? [] : queueStalledItems(entries, now, STUCK_MINUTES * MINUTE_MS)), ...conflictItems(entries), ...redItems(entries)];
  const rank = (item: AttentionItem): number => rankOf(item.kind);
  return withoutExplainedStalls(items).sort((a, b) => rank(a) - rank(b) || (a.since ?? now) - (b.since ?? now));
}

/** `items` less each `stalled` item that another item already explains (A11-552): the specific detectors keep priority, and one stall is listed once. This catches what the board's own sweep cannot see, the items worked out here. PURE. */
const withoutExplainedStalls = (items: readonly AttentionItem[]): AttentionItem[] =>
  items.filter((item) => item.kind !== "stalled" || item.target === undefined || !explainedBy(item.target, items));

/** Where items of `kind` stand in the list: its place in {@link ATTENTION_KINDS}, or last for a kind a newer board serves that this version does not know (A11-542), never first. PURE. */
function rankOf(kind: string): number {
  const rank = ATTENTION_KINDS.indexOf(kind as AttentionKind);
  return rank === -1 ? ATTENTION_KINDS.length : rank;
}

/** Each finished run with an open pull request whose required checks failed at its head. PURE. */
function redItems(entries: readonly ViewEntry[]): AttentionItem[] {
  return entries.filter((entry) => entry.phase === "finished").flatMap((entry) => {
    const red = openPulls(entry).flatMap(({ url }) => {
      const checks = entry.pullHeads?.[url]?.red ?? [];
      return checks.length === 0 ? [] : [`${pullLabel(url)} is red: ${checks.join(", ")}`];
    });
    return red.length === 0 ? [] : [{ kind: "pull-red", key: entry.ticket.key, reason: red.join("; "), since: entry.finishedAt ?? null, act: `respond(key: "${entry.ticket.key}")` } as const];
  });
}

/**
 * The board itself when it starts nothing: a paused board with queued runs, since it starts nothing until it is unpaused; a board that holds every queued run on purpose for longer than the watchdog's no-start window
 * ({@link holdItems}, A11-473); or one that could start a run and has started none for {@link STUCK_MINUTES}: queued runs it would start, a slot free, and no start since. PURE.
 */
function notStartingItems(queue: QueueRead, health: HealthRead | null): AttentionItem[] {
  const runs = health?.figures?.runs;
  const queued = queue.entries.filter(({ phase }) => phase === "queued").length;
  if (isPausedWithWork(queue, queued, runs)) {
    return [{ kind: "not-starting", key: null, reason: `the board is paused with ${queued} queued run${queued === 1 ? "" : "s"}`, since: holdBegan(health), act: "unpause()" }];
  }
  if (runs === undefined) return [];
  // A paused queue is the paused item's alone (above, with its act `unpause()`), so it is never listed twice; a hold with nothing queued (an update draining an idle board) holds back no run.
  if (queue.paused !== true && queued > 0 && heldPastWindow(runs)) return holdItems(runs, health);
  if (!couldStartButDidNot(runs)) return [];
  const why = runs.holding ?? health?.figures?.fill.lastEarlyReturn?.reason ?? null;
  const last = runs.sinceLastStartMs === null ? "no run has started since it began" : `no run has started for ${Math.round(runs.sinceLastStartMs / MINUTE_MS)} min`;
  return [{ kind: "not-starting", key: null, reason: `${runs.startable} queued run${runs.startable === 1 ? "" : "s"} could start and ${runs.freeSlots} slot${runs.freeSlots === 1 ? " is" : "s are"} free, but ${last}`,
    since: null, act: `no board action: the watchdog restarts a board that starts nothing${why === null ? "" : `; it holds because ${why}`}` }];
}

/** When the board's hold began, in ms, when the board says how long it has stood; else null. PURE. */
function holdBegan(health: HealthRead | null): number | null {
  const figures = health?.figures;
  const held = figures?.runs.holdingForMs;
  return figures === undefined || figures === null || typeof held !== "number" ? null : figures.at - held;
}

/** The board's one item for a hold of every queued run that has lasted past the watchdog's window, with the hold's reason and how long. PURE. */
function holdItems(runs: RunFigures, health: HealthRead | null): AttentionItem[] {
  const held = holdAgeMs(runs);
  const minutes = held === null ? "since the board began" : `for ${Math.round(held / MINUTE_MS)} min`;
  return [{ kind: "not-starting", key: null, reason: `the board holds every queued run on purpose: ${runs.holding}, ${minutes}`, since: holdBegan(health),
    act: "no board action: the board starts them once this hold ends" }];
}

/**
 * Each finished run with an approved pull request out of the merge queue for more than {@link STUCK_MINUTES}: green and unqueued, held behind a cancelled run, armed and BLOCKED with checks that have not passed, or not armed (A11-481); in the
 * card's words where it has them. PURE.
 */
function notMergingItems(entries: readonly ViewEntry[], now: number): AttentionItem[] {
  return entries.filter((entry) => entry.phase === "finished").flatMap((entry) => {
    const stuck = openPulls(entry).filter(({ url }) => isStuckPull(entry, url, now));
    const outOfQueue = outOfQueuePulls(entry, now, STUCK_MINUTES).filter(({ url }) => !stuck.some((pull) => pull.url === url));
    if (stuck.length === 0 && outOfQueue.length === 0) return [];
    const key = entry.ticket.key;
    const note = entry.mergeNote ?? mergeNote(entry, now);
    const since = Math.min(...stuck.map(({ url }) => entry.pullHeads?.[url]?.unmergedSince ?? entry.finishedAt ?? now), ...outOfQueue.map((pull) => pull.since));
    return [{ kind: "not-merging", key, reason: notMergingWords(entry, stuck, outOfQueue), since, act: note === null ? `respond(key: "${key}") to start a round on it` : `no board action: ${note}` }];
  });
}

/** Whether an open pull request of a finished run is approved and stuck: out of the merge queue past the limit, or held behind a cancelled run the board stopped rerunning (A11-403). PURE. */
function isStuckPull(entry: ViewEntry, url: string, now: number): boolean {
  const head = entry.pullHeads?.[url];
  if (head === undefined || !(head.review === "approved" || head.approved)) return false;
  const unmergedLong = head.unmergedSince !== undefined && now - head.unmergedSince > STUCK_MINUTES * MINUTE_MS;
  return unmergedLong || entry.cancelledRerunStopped?.[url] !== undefined;
}

/** The words for the pull requests found the old way, the card's when it has them, joined to the out-of-queue words for each found only the new way (A11-481), so one pull request is named once. PURE. */
function notMergingWords(entry: ViewEntry, stuck: readonly Readonly<{ url: string }>[], outOfQueue: readonly OutOfQueuePull[]): string {
  const found = stuck.length === 0 ? [] : [cancelledStopNote(entry) ?? notMergingLine(entry) ?? stuck.map(({ url }) => `${pullLabel(url)} is approved and not merging`).join("; ")];
  return [...found, ...outOfQueue.map(outOfQueueWords)].join("; ");
}

/** Each run that crashed and whose ticket is not done, with no run of its ticket at work, and the queued tickets it holds, in `crashedHoldsNote`'s words. PURE. */
function crashedItems(entries: readonly ViewEntry[], now: number): AttentionItem[] {
  const crashed = entries.filter((entry) => entry.outcome?.kind === "crashed" && !ENDED_TICKET.has(entry.trackerState ?? "") && crashedRunOf(entry.ticket.key, entries) === entry);
  return crashed.map((entry) => {
    const key = entry.ticket.key;
    const waiting = entries.filter((other) => other.phase === "queued" && waitsOn(other, entries).some((blocker) => blocker.key === key)).map((other) => other.ticket.key);
    const held = crashedHoldsNote(entry, waiting, now);
    const reason = held ?? `${key} crashed${entry.outcome?.reason ? `: ${entry.outcome.reason}` : ""}`;
    return { kind: "crashed", key, reason, since: entry.finishedAt ?? null, act: `retry(key: "${key}")` };
  });
}

/** Does the card of `entry`, a run not finished, show a trust dialog the board's pre-trust should have prevented (A11-511, `trust-defect.ts`)? PURE. */
const showsTrustDefect = (entry: ViewEntry): boolean => entry.phase !== "finished" && entry.prompt !== undefined && isDefectSentence(entry.prompt);

/**
 * Each of `entries` whose card reads Needs you, at `now`, on a trust dialog for a folder the board made: a defect of the board's pre-trust (A11-511), listed once, here and not as
 * `needs-you`. It is still a person's answer in the run's terminal. PURE.
 */
function trustDefectItems(entries: readonly ViewEntry[], now: number): AttentionItem[] {
  return entries.filter((entry) => runStatus(entry, entries) === "needs-you" && showsTrustDefect(entry)).map((entry) => {
    const key = entry.ticket.key;
    const said = reasonOf(entry, now).line ?? entry.prompt ?? "";
    const act = `${paneShows(entry)}no board action: a person answers the dialog in the run's terminal, and the board's pre-trust (claude-trust.ts) is at fault`;
    return { kind: "trust-defect", key, reason: `${said}${paneWords(entry)}`, since: entry.finishedAt ?? null, act };
  });
}

/** Each run whose card reads Needs you, with the card's line, the question one click away, and the pane a running one shows its dialog in; a trust defect is listed as its own kind instead. PURE. */
function needsYouItems(entries: readonly ViewEntry[], now: number): AttentionItem[] {
  return entries.filter((entry) => runStatus(entry, entries) === "needs-you" && !showsTrustDefect(entry)).map((entry) => {
    const { line, question } = reasonOf(entry, now);
    const said = line ?? entry.outcome?.reason ?? entry.prompt ?? "the run asks a person";
    const reason = `${question === null ? said : `${said}; question: ${question}`}${paneWords(entry)}`;
    return { kind: "needs-you", key: entry.ticket.key, reason, since: entry.finishedAt ?? null, act: needsYouAct(entry) };
  });
}

/** What acts on a run that reads Needs you: a dialog is answered in its terminal, which `pane` shows while the run holds a workspace (A11-479); a merge note is a person's; anything else is answered on the ticket and the run sent back to work. PURE. */
function needsYouAct(entry: ViewEntry): string {
  const key = entry.ticket.key;
  if (entry.phase !== "finished") return `${paneShows(entry)}no board action: answer the dialog in the run's terminal`;
  if (entry.mergeNote !== undefined) return "no board action: a person merges it, or decides why it is not merging";
  return `record the person's decision in the ticket's Decisions, then retry(key: "${key}") or respond(key: "${key}")`;
}

/** Where the dialog of `entry`, a run not finished, can be read: `pane(key: …) shows it; ` while the run holds a workspace (A11-479), else nothing. PURE. */
const paneShows = (entry: ViewEntry): string => (entry.workspace === undefined ? "" : `pane(key: "${entry.ticket.key}") shows it; `);
