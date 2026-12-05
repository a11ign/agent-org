// @ts-check
// module: taking a live pane back, and losing a run to a restart (A11-240) -- the queue's side of what the pool does when herdr is asked who is still there
//
// HERDR, NOT THE QUEUE FILE, SAYS WHETHER A RUN SURVIVED A RESTART. A run caught `starting` has no workspace on record yet, but its herdr name is fixed before it opens anything, so the pool finds it by that name and
// these record what it found. A run whose pane is gone is lost in the restart, and is queued again ONCE when the board has no pull request on record for it: the mark `lostInRestart` rides the entry through a start and a second end, which
// all spread it, and is dropped only by a rebuild (a person's Retry, a review round). A second loss in the same chain is queued again once more, as the ticket's one automatic retry after a failure (A11-494), and a third is the run's end.
//
// A RUN THAT HAD NOT OPENED ITS AGENT YET LOST NOTHING (A11-294). One caught `starting`, or `running` with no workspace on record, that herdr does not list has no work to lose: it is put back on the queue as it was, round
// and all (`requeueStarting`), and is neither ended `crashed` nor marked `lostInRestart`.
import { listedOpenPulls } from "../board-view/listed-pulls.ts";
import { find, replace, retry, type Entry, type Outcome, type Queue } from "./queue-entries-and-outcomes.ts";
import { requeueStopped } from "./queue-pins.ts";
import { FAILED_RETRY, fallbackLeft, replacedThisStart, withFallback } from "../fallback-once.ts";
import { finish, markRunning } from "./queue-transitions.ts";

/** How a run is ended when its herdr workspace is gone after a restart. */
export const LOST_IN_RESTART: Outcome = { kind: "crashed", reason: "lost in a restart: its herdr workspace is gone" };

/**
 * Whether a lost run goes back on the queue: a work or planning run (a review round has its pull requests, a talk session is a person's) with no pull request ON RECORD, which was not queued again by a restart already.
 * A live run records its pull requests only when it ends, so one the worker opened before the restart is not seen here: the brief of the run queued again lists the ticket's pull requests (A11-240, step 2). PURE.
 */
export const requeuesOnLoss = (entry: Entry): boolean =>
  entry.review === undefined && entry.talk !== true && entry.lostInRestart === undefined && listedOpenPulls(entry).length === 0;

/** A run caught `starting` by a restart, whose pane herdr lists: it is running in that workspace and pane, and the card says it was taken back. A run that is no longer starting is left alone. PURE. */
export function adoptStarting(queue: Queue, key: string, workspace: string, pane: string, now: number): Queue {
  if (find(queue, key)?.phase !== "starting") return queue;
  return replace(markRunning(queue, key, workspace, pane), key, (entry) => ({ ...entry, readopted: { at: now, from: "starting" } }));
}

/**
 * A run the board marked crashed whose worker herdr lists working: it is running again in that workspace and pane, and the card says what it had been marked. Its outcome and end time go, since it did not end; its
 * pull requests and the rest of its record stay. Only a finished run that ended `crashed` and holds no workspace is taken back. PURE.
 */
export function adoptCrashed(queue: Queue, key: string, workspace: string, pane: string, now: number): Queue {
  return replace(queue, key, (entry) => {
    if (entry.phase !== "finished" || entry.outcome?.kind !== "crashed" || entry.workspace !== undefined) return entry;
    // What the end recorded goes as it does when a person answers a parked run (`markResumed`): the tracker state, the pull request states and heads, and a hand-back belong to the outcome it replaces.
    const { outcome, finishedAt: _ended, lastTerminal: _closed, trackerState: _tracked, pullStates: _pulls, outcomeHeads: _outcomeHeads, outcomeBlocks: _outcomeBlocks, pullHeads: _heads, handedBack: _handed, crashRetry: _scheduled, ...rest } = entry;
    return { ...rest, phase: "running", workspace, pane, seenWorking: true, readopted: { at: now, from: "crashed", reason: outcome.reason } };
  });
}

/** What a start records before its agent is open, and which a new start records again. A talk session keeps its pin of the version folder: its resumed session's hooks name that folder (A11-169). */
const startRecords = (entry: Entry): readonly (keyof Entry)[] =>
  [...(entry.talk === true ? [] : ["worker", "toolRoot", "toolVersion", "pluginCopy"] as const), "readopted", "plannedSteps", "currentStep"];

/** Whether a restart that finds no agent of the run in herdr has nothing to lose: the run was starting, or running with no workspace on record, so its agent was never open. PURE. */
export const agentNotOpened = (entry: Entry): boolean => entry.phase === "starting" || (entry.phase === "running" && entry.workspace === undefined);

/**
 * A run caught `starting` by a restart, or `running` with no workspace yet, whose agent herdr does not list: it had opened nothing, so it goes back on the queue as it was (A11-294) -- the same ticket, plan and round (`review`, `feedback`,
 * `asked`), without what its start recorded -- and the log says a restart queued it again. Any other run is left alone. PURE.
 */
export function requeueStarting(queue: Queue, key: string, now: number): Queue {
  const entry = find(queue, key);
  if (entry === undefined || !agentNotOpened(entry)) return queue;
  // A run lost in a restart before keeps its mark at this queueing, so its brief still says its worktree holds the earlier run's work (`lostBeforeThisStart`, A11-279).
  const record = { ...(entry.lostInRestart === undefined ? {} : { lostInRestart: { at: now } }), ...freshAgentAgain(entry, now) };
  return requeueStopped(queue, key, now, { why: "restart", record, drops: startRecords(entry) });
}

/** The run `entry`, a fresh agent the board put in place of a stuck one (A11-490), caught by a restart before it opened, keeps its mark at this queueing (`now`), so the start that opens it resumes no session and its brief says why. PURE. */
const freshAgentAgain = (entry: Entry, now: number): Pick<Entry, "freshAgent"> => {
  const why = replacedThisStart(entry);
  return why === undefined ? {} : { freshAgent: { why, at: now } };
};

/**
 * A live run's herdr workspace is gone after a restart: it ends `crashed`, "lost in a restart", and goes back on the queue once when {@link requeuesOnLoss}, at its FRONT (A11-279): it was running, so it starts again before
 * any run that was only waiting, and its brief says its worktree holds the earlier run's work. The fallbacks the ticket has taken stay taken (A11-494): only a person's Retry gives them back. A run lost a second time is
 * queued again the same way once more, as the ticket's one automatic retry after a failure ({@link requeuesOnSecondLoss}), and a third loss ends it. PURE.
 */
export function loseInRestart(queue: Queue, key: string, now: number): Queue {
  const entry = find(queue, key);
  if (entry === undefined) return queue;
  const ended = finish(queue, key, LOST_IN_RESTART, now);
  if (requeuesOnLoss(entry)) return requeueLost(ended, { key, now, why: "retry", fallbacks: entry.fallbacks });
  if (requeuesOnSecondLoss(entry)) return requeueLost(ended, { key, now, why: "fallback", fallbacks: withFallback({ fallbacks: entry.fallbacks }, FAILED_RETRY).fallbacks });
  return ended;
}

/** Whether the run of `entry`, lost in a restart a second time, is queued again as the ticket's one automatic retry after a failure (A11-494): it would have been on its first loss, and the ticket has not used that retry. PURE. */
export const requeuesOnSecondLoss = (entry: Entry): boolean =>
  entry.lostInRestart !== undefined && requeuesOnLoss({ ...entry, lostInRestart: undefined }) && fallbackLeft(entry, FAILED_RETRY);

/** How a lost run is queued again: ticket `key`, at `now`, for `why`, keeping the `fallbacks` the ticket has taken. */
type LostRequeue = Readonly<{ key: string; now: number; why: "retry" | "fallback"; fallbacks: Entry["fallbacks"] }>;

/** The `ended` queue with the run `lost` names queued again at the front, marked lost at its time, with the fallbacks it keeps. PURE. */
function requeueLost(ended: Queue, lost: LostRequeue): Queue {
  const { key, now, why, fallbacks } = lost;
  const queued = replace(retry(ended, key, now, why), key, (entry) => (entry.phase === "queued" ? { ...entry, ...(fallbacks === undefined ? {} : { fallbacks }), lostInRestart: { at: now } } : entry));
  return toFront(queued, key, now);
}

/**
 * The queue with ticket `key`'s entry moved to the front, which is the order runs start in: behind the runs this same restart (`now`) already lost and moved there, so the runs it lost start in the order the queue held
 * them, a batch's tickets included. PURE.
 */
function toFront(queue: Queue, key: string, now: number): Queue {
  const entry = find(queue, key);
  if (entry === undefined) return queue;
  const others = queue.entries.filter((e) => e.ticket.key !== key);
  const lostNow = others.findIndex((e) => !(e.phase === "queued" && e.lostInRestart?.at === now));
  const at = lostNow === -1 ? others.length : lostNow;
  return { ...queue, entries: [...others.slice(0, at), entry, ...others.slice(at)] };
}

/**
 * When a restart lost the run this queued entry starts again, or undefined: only while it is still the queueing the loss made (its `queuedAt` is the loss's), so a run lost once and later stopped and queued again for
 * another reason is not told of the old loss in its next brief (A11-279). PURE.
 */
export const lostBeforeThisStart = ({ lostInRestart, queuedAt }: Entry): number | undefined => (lostInRestart?.at === queuedAt ? lostInRestart?.at : undefined);

/**
 * How many runs are still `starting` (A11-294): their agent is not open yet, so a restart of the board in this moment finds nothing of them in herdr. A batch's tickets are one run, and the publish run and the new-ticket runs
 * count while they start. `update` reads it to hold a restart back for a moment. PURE.
 */
export function startingRunCount(queue: Queue): number {
  const runs = new Set(queue.entries.filter((entry) => entry.phase === "starting").map((entry) => entry.batch === undefined ? `ticket:${entry.ticket.key}` : `batch:${entry.batch}`));
  return runs.size + (queue.publish?.phase === "starting" ? 1 : 0) + (queue.writers ?? []).filter((run) => run.phase === "starting").length;
}
