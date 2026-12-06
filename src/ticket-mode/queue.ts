// @ts-check
// module: ticket mode's queue -- what you queued, what is running, and how each run ended; pure transitions plus one file
//
// THE PERSON CHOOSES EVERY ENTRY. Nothing is added by a filter or a label: an entry exists because someone selected the ticket on the board (or
// named it to `ticket:serve`'s API) with the model and effort it runs with. The queue runs in the order entries were added. Which repositories a
// ticket is worked in is the worker's call, made from the ticket itself, and is recorded here as the worker makes its worktrees.
//
// EVERY TRANSITION IS A PURE FUNCTION of the queue and returns a new one, so the board, the pool and the tests share one set of rules. The server is
// the only writer of the file, which it replaces whole by rename, so a reader never sees half of one.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { overlapWait } from "./board-view/overlap-hold.ts";
import { reservedBy } from "./board-view/overlap-reserve.ts";
import { overlapRecordOf, overlapStackOf } from "./board-view/overlap-stack.ts";
import { waitsOn } from "./board-view/pull-status-and-notes.ts";
import { keysWithStackAbove } from "./board-view/stack-wait.ts";
import { MAX_WRITER_RUNS, replace, type Entry, type Queue, type WriterPhase, type WriterRun, type WriterTicket } from "./queue/queue-entries-and-outcomes.ts";
import { placementOf } from "./writer-placement.ts";
import { notQueued, type AfterWriting } from "./queue/queue-after-writing.ts";
import { isCheckRun } from "./after-merge/verify.ts";
import { isCiHeld } from "./ci-spend/hold.ts";
import { startReadHold } from "./queue/start-reads.ts";
import { isCyclePlanner } from "./queue/queue-cycle.ts";
import { stepPaused } from "./queue/queue-stacked-step.ts";
import { runOf, slotsHeld } from "./queue/queue-transitions.ts";
import type { ToolPin } from "./queue/queue-pins.ts";
import { withoutKeys } from "../lib/without-keys.ts";

/** Record that the board completed the ticket of the finished run `key`, so it is not completed again. */
export const recordClosedByBoard = (queue: Queue, key: string): Queue => replace(queue, key, (entry) => ({ ...entry, closedByBoard: true }));

/**
 * The queued entries to start now, in queue order: none while the queue is paused, the host is loaded past its cores (`wake.ts`'s `hostLoadRefusal` rule, where
 * exactly equal does not refuse), and otherwise as many as the free slots allow. An entry still waiting on a blocker, or on a path another run holds
 * ({@link overlapWait}), or is held back by the reservation of an older run that has waited on overlap for long ({@link reservedBy}, A11-556), is passed over, and holds no slot. So is one whose plan could not be downloaded (`pathsFailure`): it takes no slot another
 * run could use (A11-125). And so is a review round or talk session that a working agent's session holds back (`sessionWait`, A11-154). A batch is one run, so its tickets take one slot between them, live or starting.
 * An entry this call starts holds its paths against the entries after it, as a live run would, so overlapping runs never start in the same pass: the later one waits for the first to push a branch, and is stacked on it in a later pass.
 * OVERLAP MEANS STACK, NOT WAIT (A11-374): a queued run that overlaps a run it can stack on is not passed over. It is returned with the run it stacks on as its `overlapStack`, and starts on that run's branch.
 * A run whose blockers or plan paths are not known holds back like the rest, and takes no slot (A11-364): `startReadHold` says which (never read; or read longer ago than `BLOCKERS_MAX_AGE_MS` before `now`), so a run left unread never
 * takes a slot from one that can start. So is every run but a talk session while the Claude allowance is spent until a reset still ahead of `now` ({@link allowanceHolds}, A11-434). The pool gives `now`; without it nothing about what was read is judged, and a run is held back for the other reasons alone.
 * A STEP STACKED ON THE OPEN PULL REQUEST OF THE STEP BELOW IT IS PAUSED while that pull request reads changes requested at its head (A11-557, {@link stepPaused}): it, and the next round of a run that has started, is passed over and holds no slot, until the head no longer reads so. A talk session is a person's, and is not held. A worker already running is not stopped.
 * A STACK IS A PRIORITY (A11-370): a queued run whose pull request has another stacked on it ({@link keysWithStackAbove}) starts before the other queued runs of its model, since that run is waiting for it. The queue order holds among the runs that are equal in this.
 */
export function nextStarts(queue: Queue, load: number, cores: number, now?: number): Entry[] {
  if (queue.paused || load > cores) return [];
  const free = queue.max - slotsHeld(queue);
  const runs = new Set<string>();
  const started: Entry[] = [];
  const stacks = new Map<string, Entry["overlapStack"]>();
  for (const entry of stackedFirst(queue.entries)) {
    if (!startable(entry, queue, now)) continue;
    if (!runs.has(runOf(entry)) && runs.size >= free) continue;
    const holders = [...queue.entries, ...started.map(asStarting)];
    if (overlapWait(entry, holders) !== null || reservedBy(entry, holders) !== null) continue;
    const stack = overlapStackOf(entry, holders);
    if (stack !== null) stacks.set(entry.ticket.key, overlapRecordOf(stack));
    runs.add(runOf(entry));
    started.push(entry);
  }
  // Chosen in the stack's order, returned in queue order: the caller starts a batch under its first member, and that is the queue's, not the stack's.
  return queue.entries.filter((entry) => started.includes(entry)).map((entry) => (stacks.has(entry.ticket.key) ? { ...entry, overlapStack: stacks.get(entry.ticket.key) } : entry));
}

/**
 * The entries with the queued runs that have a stack above them moved ahead of the other queued runs of their model (A11-370): the queued runs of each model keep the places they hold in the queue, and are taken in the order stack first, then queue order. A run of
 * another model, and a run that is not queued, keep their places. A run with no model of its own is of the model that no run names. PURE.
 */
function stackedFirst(entries: readonly Entry[]): readonly Entry[] {
  const stacked = keysWithStackAbove(entries);
  const places = new Map<string, number[]>();
  entries.forEach((entry, index) => {
    if (entry.phase === "queued") places.set(entry.model ?? "", [...(places.get(entry.model ?? "") ?? []), index]);
  });
  const ordered = [...entries];
  for (const indexes of places.values()) {
    const taken = indexes.map((index) => entries[index]);
    const promoted = (entry: Entry): boolean => stacked.has(entry.ticket.key);
    [...taken.filter(promoted), ...taken.filter((entry) => !promoted(entry))].forEach((entry, at) => { ordered[indexes[at]] = entry; });
  }
  return ordered;
}

/** Whether a queued entry is held back for a reason of its own: its blockers or plan are not known (A11-364), its plan could not be downloaded, a session holds it, a blocker has not let go, or the board holds it for its ticket's CI spend (A11-261). PURE. */
const isHeldBack = (entry: Entry, entries: readonly Entry[], now?: number): boolean =>
  !isCyclePlanner(entry) && heldForItsOwnReasons(entry, entries, now);

/** Whether a queued entry is held back for its own reasons ({@link isHeldBack}). The planner's round for a wait cycle (A11-497) has none: it is there because the run it replaced waits on its blockers, and it plans, so it needs neither its blockers nor its plan read. PURE. */
const heldForItsOwnReasons = (entry: Entry, entries: readonly Entry[], now?: number): boolean =>
  entry.pathsFailure !== undefined || (now !== undefined && startReadHold(entry, now) !== null) || entry.sessionWait !== undefined || isCiHeld(entry) || waitsOn(entry, entries).length > 0;

/**
 * Whether a queued entry may start on what holds it alone: nothing holds it back, and the spent Claude allowance does not hold it (A11-434). A talk session is a person at the run's terminal, who
 * can see the limit and act on it, so the allowance holds every start but that one. PURE.
 */
const startable = (entry: Entry, queue: Queue, now: number | undefined): boolean =>
  entry.phase === "queued" && (entry.talk === true || !stepPaused(entry)) && !isHeldBack(entry, queue.entries, now) && (entry.talk === true || !allowanceHolds(queue, now));

/** The entry as it is once a start is recorded: starting, so it holds what a live run holds. */
const asStarting = (entry: Entry): Entry => ({ ...entry, phase: "starting" });

/** The queue on disk, or an empty one with `max` when there is no file yet. */
export function loadQueue(path: string, max: number): Queue {
  if (!existsSync(path)) return emptyQueue(max);
  const parsed = JSON.parse(readFileSync(path, "utf8")) as Omit<Queue, "writers"> & { writers?: readonly LegacyRun[] };
  return { entries: parsed.entries ?? [], max: parsed.max ?? max, paused: parsed.paused ?? true, ...(parsed.publish ? { publish: parsed.publish } : {}),
    ...(parsed.writers ? { writers: parsed.writers.map(writerAsRead) } : {}), ...(parsed.runLog ? { runLog: parsed.runLog } : {}), ...(parsed.ciSpend ? { ciSpend: parsed.ciSpend } : {}),
    ...(parsed.interventions ? { interventions: parsed.interventions } : {}), ...(parsed.allowance ? { allowance: parsed.allowance } : {}) };
}

export function emptyQueue(max: number): Queue {
  return { entries: [], max, paused: true };
}

/** Replace the file whole: write beside it, then rename over it. */
export function saveQueue(path: string, queue: Queue): void {
  mkdirSync(dirname(path), { recursive: true });
  const next = `${path}.next`;
  writeFileSync(next, `${JSON.stringify(queue, null, 2)}\n`);
  renameSync(next, path);
}

/*
 * WRITER RUNS. A new-ticket request is a run of the ticket-writing skill, which files its own ticket and attaches its plan (A11-135). These transitions
 * keep each run's phase, slot, tickets and failure, as the publish run's do for its own.
 */

/** Change the writer run `id`, if there is one. */
const replaceWriter = (queue: Queue, id: string, change: (run: WriterRun) => WriterRun): Queue =>
  ({ ...queue, writers: (queue.writers ?? []).map((run) => (run.id === id ? change(run) : run)) });

const findWriter = (queue: Queue, id: string): WriterRun | undefined => (queue.writers ?? []).find((run) => run.id === id);

/** The run without its wait: the agent it waited on has ended, or has its answer (A11-129). PURE. */
const notWaiting = ({ waiting: _answered, ...run }: WriterRun): WriterRun => run;

/** The failure an older board's review left, which this board no longer offers: the request is failed, and nothing is created from its drafts. */
export const LEGACY_REVIEW_FAILURE = "this request was left for review by an older board, and the review screen is gone: dismiss it and ask again";
/** The failure of a run an older board was making tickets for: this board files none from drafts, so the tracker is checked before the request is asked again. */
export const LEGACY_CREATING_FAILURE = "the board no longer makes tickets from drafts: check the tracker before you ask again";

/** A draft as an older board wrote it: only the fields this reading needs, with the statuses an older board had. */
type LegacyDraft = Readonly<{ file: string; status: "creating" | "created" | "failed" | "pending" | "discarded";
  created?: Readonly<{ key: string; url: string; inPick?: boolean }> }>;

/** A writer run as an older board wrote it: a grill run may be `waiting` on its question, and its drafts may be for review or being made. */
type LegacyRun = Omit<WriterRun, "tickets" | "phase" | "placement"> & Readonly<{ phase: WriterPhase | "waiting" | "creating"; tickets?: readonly WriterTicket[]; placement?: WriterRun["placement"];
  drafts?: readonly LegacyDraft[]; rejected?: readonly unknown[] }>;

/**
 * A writer run as this board reads it (A11-135). The tickets an older board made from its drafts are kept, as made. A run with a draft an older board left
 * for review is failed, so no ticket is made from it. A run an older board was making tickets for is failed too, saying to check the tracker. A grill
 * run `waiting` on its question is running again: its agent is still in its terminal, and its clock starts again, since the grill limit counts from the
 * resume. PURE.
 */
export function writerAsRead(run: LegacyRun): WriterRun {
  const { drafts = [], tickets: filed = [], placement = placementOf(run.form), ...others } = withoutKeys(run, "rejected");
  const rest = { ...others, placement };
  const tickets: WriterTicket[] = [...filed, ...drafts.flatMap(({ status, created }) => (status === "created" && created !== undefined
    ? [{ key: created.key, url: created.url, inPick: created.inPick !== false }] : []))];
  if (drafts.some(({ status }) => status === "pending" || status === "discarded")) {
    return { ...rest, phase: "finished", tickets, failure: LEGACY_REVIEW_FAILURE, finishedAt: run.finishedAt ?? run.queuedAt };
  }
  if (run.phase === "creating") {
    const unmade = drafts.some(({ status }) => status !== "created");
    return { ...rest, phase: "finished", tickets, ...(unmade ? { failure: LEGACY_CREATING_FAILURE } : {}), finishedAt: run.finishedAt ?? run.queuedAt };
  }
  if (run.phase === "waiting") return { ...rest, phase: "running", tickets, startedAt: undefined };
  return { ...rest, phase: run.phase, tickets };
}

/**
 * Add a new-ticket request, queued, with the model and effort it runs on. At most {@link MAX_WRITER_RUNS} are unfinished at once: a fourth is refused,
 * naming why, so a person clears one first. PURE.
 */
export function queueWriter(queue: Queue, request: Pick<WriterRun, "id" | "request" | "mode" | "placement" | "form" | "model" | "effort"> & Partial<Pick<WriterRun, "ticket" | "startedFrom" | "team" | "checks" | "queueAfter" | "retryOf">>, now: number): Queue {
  // The board's own runs for its After-merge checks (A11-302) are not new-ticket requests: they neither count toward the cap nor are held by it.
  const open = (queue.writers ?? []).filter((run) => run.phase !== "finished" && !isCheckRun(run.mode)).length;
  if (!isCheckRun(request.mode) && open >= MAX_WRITER_RUNS) throw new Error(`${MAX_WRITER_RUNS} new-ticket requests are unfinished already: finish or stop one before you add another`);
  const run: WriterRun = { ...request, phase: "queued", queuedAt: now, tickets: [] };
  return { ...queue, writers: [...(queue.writers ?? []), run] };
}

/** The writer run that starts now: the first queued one, when a worker slot is free. A person's request waits for no Pause: they just asked for it. The board's own check runs (A11-302) and its retries of a failed request (A11-494) do wait for it. */
export function writerToStart(queue: Queue, now?: number): WriterRun | undefined {
  if (slotsHeld(queue) >= queue.max) return undefined;
  // A check run waits on what holds the queue's runs, a pause or a spent allowance (A11-434); a request a person made in the form is theirs to start, as it is while paused.
  return (queue.writers ?? []).find((run) => run.phase === "queued" && !((queue.paused || allowanceHolds(queue, now)) && (isCheckRun(run.mode) || run.retryOf !== undefined)));
}

/**
 * How long after the reset a message names the board still treats the allowance as spent: the reset is named to the minute, and a run started or told to carry on a moment early is refused
 * again with the same words, which then name the next day's reset (A11-434).
 */
export const ALLOWANCE_GRACE_MS = 2 * 60_000;

/** Whether the allowance is still spent at `now` on a hold that names the reset `until`: until {@link ALLOWANCE_GRACE_MS} after it. PURE. */
export const stillSpent = (until: number, now: number): boolean => now < until + ALLOWANCE_GRACE_MS;

/**
 * Whether the spent Claude allowance holds starts at `now` (A11-434): the board saw a run refused with a reset still ahead. Without `now` it holds nothing, as a caller with no clock judges
 * nothing by time. PURE.
 */
export const allowanceHolds = (queue: Queue, now?: number): boolean => now !== undefined && queue.allowance !== undefined && stillSpent(queue.allowance.until, now);

/** The queue with no hold on starts: a run held on the allowance answered again, so the allowance is back before its reset (credits, or an early reset). PURE. */
export const releaseStarts = (queue: Queue): Queue => {
  if (queue.allowance === undefined) return queue;
  return withoutKeys(queue, "allowance");
};

/** The queue with the allowance seen spent until `spent.until`, unless it already holds starts as long or longer: one run's earlier reset never shortens another's. PURE. */
export const holdStarts = (queue: Queue, spent: Readonly<{ text: string; until: number }>): Queue =>
  queue.allowance !== undefined && queue.allowance.until >= spent.until ? queue : { ...queue, allowance: { text: spent.text, until: spent.until } };

export const markWriterStarting = (queue: Queue, id: string, now: number): Queue =>
  replaceWriter(queue, id, (run) => ({ ...run, phase: "starting", startedAt: now }));

/** The copy of agent-org a new-ticket run is started with (A11-169), recorded as `recordToolPin` records a ticket run's. */
export const recordWriterPin = (queue: Queue, id: string, pin: ToolPin): Queue =>
  replaceWriter(queue, id, (run) => ({ ...run, toolRoot: pin.toolRoot, ...(pin.toolVersion === undefined ? {} : { toolVersion: pin.toolVersion }) }));

export const markWriterRunning = (queue: Queue, id: string, workspace: string, pane: string): Queue =>
  replaceWriter(queue, id, (run) => ({ ...run, phase: "running", workspace, pane }));

/** The agent was seen working: a quick run is under way, so one that then goes idle with no outcome has stopped. */
export const observeWriter = (queue: Queue, id: string): Queue =>
  replaceWriter(queue, id, (run) => (run.seenWorking === true ? run : { ...run, seenWorking: true }));

/**
 * A grill run's agent has ended its turn with no outcome, so it waits for the person to answer in its terminal, with `question` as the question. A
 * run already waiting keeps its question and its time: the same question is no change, so the file is not rewritten each pass. PURE.
 */
export const writerWaiting = (queue: Queue, id: string, question: string, now: number): Queue =>
  replaceWriter(queue, id, (run) => (run.waiting?.question === question ? run : { ...run, waiting: { question, since: now } }));

/**
 * The person answered a grill run's question and its agent works again: the run is no longer waiting, and its working clock starts again, so the grill
 * limit counts from the answer. A run that is not waiting is unchanged. PURE.
 */
export const writerResumed = (queue: Queue, id: string, now: number): Queue =>
  replaceWriter(queue, id, (run) => (run.waiting === undefined ? run : { ...notWaiting(run), startedAt: now }));

/**
 * The writer run ended (A11-135): it finished, with the tickets it created, shown as links, and why it failed when it did. A ticket made before a failure
 * stays made and is shown with it. A run that asked for its tickets to be queued records how that went (A11-420). PURE.
 */
export function writerEnded(queue: Queue, id: string, ended: Readonly<{ tickets: readonly WriterTicket[]; failure?: string; afterWriting?: AfterWriting }>, now: number): Queue {
  return replaceWriter(queue, id, (run) => ({ ...notWaiting(run), phase: "finished", finishedAt: now, tickets: ended.tickets, failure: ended.failure,
    ...(ended.afterWriting === undefined ? {} : { afterWriting: ended.afterWriting }) }));
}

/** The writer run failed: it holds no slot, and the tickets it had made are kept as they are. */
export function writerFailed(queue: Queue, id: string, failure: string, now: number): Queue {
  return replaceWriter(queue, id, (run) => ({ ...notWaiting(run), phase: "finished", finishedAt: now, failure }));
}

/** The failure a writer run the person stopped begins with: a sweep that reads it leaves the run's tickets as the person left them (A11-498). */
export const STOPPED_ON_THE_BOARD = "stopped on the board";

/** The person stopped the writer run. Its workspace is closed by the caller, and the tickets it already made stay, unqueued (A11-420). */
export const stopWriter = (queue: Queue, id: string, now: number, stopped: Readonly<{ tickets: readonly WriterTicket[]; problem: string | null }> = { tickets: [], problem: null }): Queue =>
  replaceWriter(queue, id, (run) => (run.phase === "finished" ? run : { ...notWaiting(run), phase: "finished", finishedAt: now, tickets: stopped.tickets, failure: joined(STOPPED_ON_THE_BOARD, stopped.problem),
    ...(run.queueAfter === undefined ? {} : { afterWriting: notQueued("the request was stopped on the board") }) }));

/** The failure text from its parts, with the empty ones left out, or undefined when none is left. PURE. */
export const joined = (...parts: readonly (string | null)[]): string | undefined => {
  const text = parts.filter((part): part is string => part !== null).join("; ");
  return text === "" ? undefined : text;
};

/** Remove a finished writer run from the board. A run still under way is stopped first. */
export function dismissWriter(queue: Queue, id: string): Queue {
  const run = findWriter(queue, id);
  if (run === undefined) return queue;
  if (run.phase !== "finished") throw new Error("stop the new-ticket request before you dismiss it");
  return { ...queue, writers: (queue.writers ?? []).filter((other) => other.id !== id) };
}

/**
 * Remove finished new-ticket requests from the board in one step (the notification centre's Clear all): the ones in `ids`, which are the ones the person was shown, or every one when no ids are
 * named. A run still under way, one the person was not shown (it finished after the page last read), and the board's own check runs, stay. PURE.
 */
export function dismissFinishedWriters(queue: Queue, ids?: readonly string[]): Queue {
  const named = (run: WriterRun): boolean => ids === undefined || ids.includes(run.id);
  const kept = (queue.writers ?? []).filter((run) => run.phase !== "finished" || isCheckRun(run.mode) || !named(run));
  return { ...queue, writers: kept };
}

/** The writer run `id`, or undefined. */
export const writerOf = (queue: Queue, id: string): WriterRun | undefined => findWriter(queue, id);
