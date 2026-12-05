// @ts-check
/**
 * The one automatic retry a new-ticket run or a publish run gets when it ends Failed, whatever the cause (A11-494, F6 of `docs/human-waits.md`). PURE.
 *
 * A FAILED RUN WAITED FOR A PERSON'S RETRY, ALTHOUGH NOTHING ON THE ESCALATION LIST WAS INVOLVED. These runs are not queue entries, so the mark that they were retried is kept on their own records: a writer run's
 * copy carries `retryOf`, and a publish run carries `retried`. A retry never repeats an outward act or work already done: a writer run that made a ticket, or whose record of what it made could not be read, is not
 * retried (a second run would file them twice), and neither is a publish run that was seen working or wrote its links file (it may have posted). A grill run is a person's, and the board's check runs have their own
 * rules (`after-merge/verify.ts`), so only a `quick` writer run is retried.
 */
import { type PublishRun, type Queue, type WriterRun } from "./queue/queue-entries-and-outcomes.ts";
import { queueWriter, STOPPED_ON_THE_BOARD, writerOf } from "./queue.ts";

/** The id of the run that retries the writer run `id`. PURE. */
export const retryIdOf = (id: string): string => `${id}-retry`;

/**
 * Whether the finished writer run `run` may be retried once by the board: a `quick` run that failed for any reason but a person's stop, made no ticket, and is not itself a retry. A run with a `team` is the dependency
 * sweep's, which follows its run by id and asks again itself, so it is not retried either. The caller also checks that the record of the tickets it made was read: a run whose record cannot be read may have filed some. PURE.
 */
export function writerRetryable(run: WriterRun): boolean {
  const failed = run.failure !== undefined && !run.failure.startsWith(STOPPED_ON_THE_BOARD);
  return run.phase === "finished" && run.mode === "quick" && failed && run.tickets.length === 0 && run.retryOf === undefined && run.team === undefined;
}

/**
 * The failed writer run `id` of `queue` queued again at `now` as a new run with the same request, `<id>-retry`, which records what it retries. The failed run keeps its record, so its cause stays on the board. The cap on
 * unfinished requests still holds: when it refuses, the queue is returned unchanged with its words as `refused`. PURE.
 */
export function retryWriter(queue: Queue, id: string, now: number): Readonly<{ queue: Queue; refused?: string }> {
  const run = writerOf(queue, id);
  if (run === undefined || run.failure === undefined || writerOf(queue, retryIdOf(id)) !== undefined) return { queue };
  return queuedOrRefused(queue, retryRequestOf(run, run.failure), now);
}

/** `queue` with `request` queued at `now`, or `queue` as it is with the words of the cap that refused it. PURE. */
function queuedOrRefused(queue: Queue, request: Parameters<typeof queueWriter>[1], now: number): Readonly<{ queue: Queue; refused?: string }> {
  try {
    return { queue: queueWriter(queue, request, now) };
  } catch (err) {
    return { queue, refused: (err as Error).message };
  }
}

/** The request that retries the writer run `run`, which failed with `failure`: the same request, model and placement, under the id `<id>-retry`, naming what it retries. PURE. */
function retryRequestOf(run: WriterRun, failure: string): Parameters<typeof queueWriter>[1] {
  const { id, request, mode, placement, form, model, effort, team, ticket, startedFrom, queueAfter } = run;
  const copied = { ...(team === undefined ? {} : { team }), ...(ticket === undefined ? {} : { ticket }), ...(startedFrom === undefined ? {} : { startedFrom }), ...(queueAfter === undefined ? {} : { queueAfter }) };
  return { id: retryIdOf(id), request, mode, placement, form, model, effort, ...copied, retryOf: { id, failure } };
}

/**
 * Whether the finished publish run `publish` may be started again once by the board: it failed, has not been retried, and was never seen working. The caller also checks it wrote no links file: a run with one may have
 * posted. PURE.
 */
export const publishRetryable = (publish: PublishRun): boolean =>
  publish.phase === "finished" && publish.failure !== undefined && publish.retried === undefined && publish.seenWorking !== true;

/**
 * The failed publish run of `queue` queued again at `now`: the same run, with the same pull requests and checks, recording why it failed. What its last start and end recorded is not carried. A queue whose publish run
 * has not failed is returned as it is. PURE.
 */
export function retryPublish(queue: Queue, now: number): Queue {
  const { publish } = queue;
  if (publish?.failure === undefined) return queue;
  const { id, keys, prs, checks, failure } = publish;
  return { ...queue, publish: { id, keys, prs, ...(checks === undefined ? {} : { checks }), phase: "queued", queuedAt: now, retried: { failure, at: now } } };
}
