// @ts-check
// module: the runs the board starts for itself -- how a new-ticket run and a publish run finish

import { type PublishRun, type WriterRun, type WriterTicket } from "./queue/queue-entries-and-outcomes.ts";
import { notQueued, type AfterWriting } from "./queue/queue-after-writing.ts";
import { type RunPlace } from "./pool-paths.ts";
import { CREATED_FILE, DECISIONS_FILE, parseWriterOutcome, readCreatedKeys } from "./writer.ts";
import { sectionsNeeded, settledDescription } from "./open-decisions.ts";
import { type Ticket } from "./source.ts";
import { inPickScope } from "./pick-scope.ts";
import { joined, writerOf } from "./queue.ts";
import { forgetRun, log, messageOf, publishPlace, update, writerPlace, writerAgentRunning } from "./pool-state.ts";
import { writerEnded, writerWaiting } from "./queue.ts";
import { QUESTION_CHARS } from "./pool-outcome.ts";
import { closeWorkspaceLater } from "./pool-close.ts";
import { publishDone, publishFailed } from "./queue/queue-transitions.ts";
import { type PoolContext } from "./pool-context.ts";
import { hasPlan } from "./board-view/view-types-and-filters.ts";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ASKED_FILE, OUTCOME_FILE, PUBLISHED_FILE, STOP_ACTIVE_FILE, STOP_ACTIVE_MS, WAITING_FILE } from "./worker-files.ts";
import { publishRetryable, retryIdOf, retryPublish, retryWriter, writerRetryable } from "./failed-retry.ts";

/**
 * The run's outcome, read once its agent is idle (A11-135). The run filed its own tickets, so the outcome names the keys it made: each is checked against
 * the record the hook kept, read back from the tracker, and shown, and the run ends with them. A quick run's `needs-human` ends it failed, with its reason,
 * and keeps the tickets it made. A grill run's `needs-human` is its question, which it waits on (`askPerson`). A run whose request asked for it queues its tickets as it ends (A11-420).
 */
export async function finishWriter(ctx: PoolContext, run: WriterRun, place: RunPlace, text: string): Promise<void> {
  const { finishing, now } = ctx;
  finishing.add(run.id);
  try {
    const outcome = parseWriterOutcome(text);
    if (typeof outcome === "string") return endWriter(ctx, run, outcome);
    if (outcome.kind === "decided") return await settleGrill(ctx, run, place, outcome.ticket);
    if (outcome.kind === "needs-human" && run.mode === "grill" && outcome.created.length === 0) return askPerson(ctx, run, place, outcome.reason);
    const made = await ticketsMade(ctx, place, outcome.created);
    const reason = outcome.kind === "needs-human" ? outcome.reason.slice(0, QUESTION_CHARS) : undefined;
    const failure = [reason, ...made.problems].filter((part): part is string => part !== undefined).join("; ");
    // Queued before the run is closed, so the run's record says how it went. A run stopped while its tickets are read queues none (`queueAfterWriting`).
    const afterWriting = await queueAfterWriting(ctx, run, made.tickets, failure);
    if (!writerAgentRunning(ctx, run.id)) return;
    closeWriter(ctx, run);
    update(ctx, (queue) => writerEnded(queue, run.id, { tickets: made.tickets, failure: failure === "" ? undefined : failure, afterWriting }, now()));
    retryWriterOnce(ctx, run.id, made.problems.length === 0 ? null : made.problems.join("; "));
  } catch (err) {
    endWriter(ctx, run, messageOf(err).split("\n")[0]);
  } finally {
    finishing.delete(run.id);
  }
}

/**
 * Queue the tickets a run filed, when its request asked for that (A11-420), all or nothing: a run that did not end cleanly, or filed a ticket the board could not read back, queues
 * none, and the record says why. The queue's refusal, or its throw, is recorded the same way, since the tickets are filed whatever happens here: the run still ends done. Undefined
 * for a run whose request did not ask, which keeps its tickets in the backlog, and for one stopped already, whose stop recorded it. `tickets` are in the order the run made them. A
 * stop that arrives while the tracker is read is asked again just before the add, so a stopped run queues none.
 */
async function queueAfterWriting(ctx: PoolContext, run: WriterRun, tickets: readonly WriterTicket[], failure: string): Promise<AfterWriting | undefined> {
  const after = run.queueAfter;
  if (after === undefined) return undefined;
  if (failure !== "") return notQueued(`the run ended with a problem (${failure})`);
  const unread = tickets.find(({ url }) => url === null);
  if (unread !== undefined) return notQueued(`${unread.key} could not be read back from the tracker`);
  if (tickets.length === 0) return { queued: 0 };
  const { queueWritten } = ctx.deps;
  if (queueWritten === undefined) return notQueued("this board cannot queue a request's tickets");
  const stillRunning = (): boolean => writerAgentRunning(ctx, run.id);
  if (!stillRunning()) return undefined;
  try {
    const result = await queueWritten(tickets.map(({ key }) => key), after, stillRunning);
    return "refused" in result ? notQueued(result.refused) : { queued: result.queued };
  } catch (err) {
    return notQueued(`could not add them to the queue: ${messageOf(err).split("\n")[0]}`);
  }
}

/**
 * The tickets a new-ticket run made, as the board shows them (A11-135). The run's record names each ticket the hook saw it create, and each is read back
 * from the tracker for its address, title, priority and project. When `tickets.plan` is set, each must have a plan attached. A key the outcome names that the record does not hold is
 * a problem, and is not shown: the run named a ticket it did not create. A record that cannot be read shows nothing and is the problem.
 */
async function ticketsMade(ctx: PoolContext, place: RunPlace, named: readonly string[]): Promise<Readonly<{ tickets: WriterTicket[]; problems: string[] }>> {
  const recorded = readCreatedKeys(place.dir);
  if (recorded === null) return { tickets: [], problems: [`${CREATED_FILE} cannot be read, so the tickets it made cannot be checked`] };
  const unrecorded = named.filter((key) => !recorded.includes(key)).map((key) => `it names ${key}, a ticket it did not create`);
  const checked = await Promise.all([...new Set(recorded)].map((key) => madeTicket(ctx, key)));
  return { tickets: checked.map(({ ticket }) => ticket), problems: [...unrecorded, ...checked.flatMap(({ problem }) => (problem === null ? [] : [problem]))] };
}

/** How long the read-back waits before each new try when the tracker cannot be read (A11-361): four reads in all, the last 20 seconds after the first. */
export const READ_BACK_BACKOFF_MS: readonly number[] = [1_000, 4_000, 15_000];

/**
 * One ticket the run made, read back from the tracker, and the problem with it, if it has one. A ticket the run filed is filed whether or not it can be read back (A11-359, A11-361): when every try of the read-back fails the ticket is shown by
 * its key alone and is no problem, so its card reads Done naming the key the writer reported. A tracker that answers it holds no such ticket, or one with no plan, is a problem.
 */
async function madeTicket(ctx: PoolContext, key: string): Promise<Readonly<{ ticket: WriterTicket; problem: string | null }>> {
  const { settings } = ctx;
  const unread: WriterTicket = { key, url: null, inPick: false };
  let found;
  try {
    found = await readBack(ctx, key);
  } catch (err) {
    log(`${key}: the writer reported it filed, and it could not be read back from the tracker, so its card shows the key alone: ${messageOf(err).split("\n")[0]}`);
    return { ticket: unread, problem: null };
  }
  if (found === null) return { ticket: unread, problem: `${key} is not in the tracker` };
  const ticket: WriterTicket = { key, url: found.url, inPick: inPickScope(settings.pick, found), title: found.title, priority: found.priority, project: found.project };
  if (settings.plan !== null && !hasPlan(found, new RegExp(settings.plan))) return { ticket, problem: `${key} has no plan attached` };
  return { ticket, problem: null };
}

/**
 * The ticket `key` read from the tracker, tried again after each of {@link READ_BACK_BACKOFF_MS} when the read throws (a fetch that failed says nothing about the ticket). Null when the tracker does not hold it. THROWS the last
 * error when every try failed.
 */
async function readBack({ source, wait }: PoolContext, key: string): Promise<Ticket | null> {
  for (const delay of READ_BACK_BACKOFF_MS) {
    try {
      return await source.read(key);
    } catch {
      await wait(delay);
    }
  }
  return source.read(key);
}

/**
 * A Grill run's answers, written into the ticket it grilled (A11-134). The ticket is read again, and its description must still be the one the Grill started
 * from: otherwise nothing is written and the run fails with that reason. The answers go under the old text, with the marker of each section they answer, so the
 * ticket can then be queued. The run files no ticket, so it ends with none.
 */
async function settleGrill(ctx: PoolContext, run: WriterRun, place: RunPlace, key: string): Promise<void> {
  const { now, source } = ctx;
  if (run.ticket !== key) return endWriter(ctx, run, `the outcome names ${key}, which is not the ticket this run grills (${run.ticket ?? "none"})`);
  const answersPath = join(place.dir, DECISIONS_FILE);
  const answers = existsSync(answersPath) ? readFileSync(answersPath, "utf8") : "";
  let fresh: Ticket | null;
  try {
    fresh = await source.read(key);
  } catch (err) {
    return endWriter(ctx, run, `${key} could not be read from the tracker: ${messageOf(err).split("\n")[0]}`);
  }
  if (fresh === null) return endWriter(ctx, run, `${key} is not in the tracker`);
  const needed = sectionsNeeded(fresh);
  // Settled already, by an edit made while the Grill ran: nothing is left to write, and the run ends with none.
  if (needed.length === 0) {
    if (!writerAgentRunning(ctx, run.id)) return;
    closeWriter(ctx, run);
    return update(ctx, (queue) => writerEnded(queue, run.id, { tickets: [] }, now()));
  }
  const missing = needed.filter((section) => !new RegExp(`^## ${section}\\s*$`, "m").test(answers));
  if (missing.length > 0) return endWriter(ctx, run, `${DECISIONS_FILE} has no ${missing.map((section) => `## ${section}`).join(" or ")} section, which ${key} still needs`);
  if (run.startedFrom === undefined || fresh.description !== run.startedFrom) return endWriter(ctx, run, `${key} changed while it was grilled, so nothing was written: Grill it again`);
  if (source.updateTicketText === undefined) return endWriter(ctx, run, `this tracker cannot edit ${key}'s text`);
  if (!writerAgentRunning(ctx, run.id)) return;
  await source.updateTicketText(key, { description: settledDescription(fresh.description, answers) });
  closeWriter(ctx, run);
  update(ctx, (queue) => writerEnded(queue, run.id, { tickets: [] }, now()));
}

/**
 * A grill run's `needs-human` is its question, not a failure (A11-129): the run waits for the person to answer in its terminal, with the reason as the
 * question. The question is written beside the outcome and the outcome moved aside, so the answer is not met by the same outcome read again. The move
 * waits while a stop hook reads the outcome (A11-152), and the next pass asks again.
 */
function askPerson(ctx: PoolContext, run: WriterRun, place: RunPlace, reason: string): void {
  const { now } = ctx;
  if (!writerAgentRunning(ctx, run.id)) return;
  if (stopHookRunning(place.dir, now())) return;
  const question = reason.slice(0, QUESTION_CHARS);
  writeFileSync(join(place.dir, WAITING_FILE), `${JSON.stringify({ question, at: now() })}\n`);
  renameSync(join(place.dir, OUTCOME_FILE), join(place.dir, ASKED_FILE));
  update(ctx, (queue) => writerWaiting(queue, run.id, question, now()));
}

/**
 * Whether a stop hook is reading the outcome beside `dir` now: its `stop-active` mark holds the time the stop began. A mark older than
 * {@link STOP_ACTIVE_MS} is a hook that crashed before it removed it, and the board does not wait for it (A11-152). A mark that is there but cannot be
 * read, or holds no time, is not known to be old, so it holds the move as a fresh one does; no mark at all is no hook.
 */
function stopHookRunning(dir: string, now: number): boolean {
  let began: number;
  try {
    began = Number.parseFloat(readFileSync(join(dir, STOP_ACTIVE_FILE), "utf8"));
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ENOENT";
  }
  return !Number.isFinite(began) || now - began < STOP_ACTIVE_MS;
}

/** Close a new-ticket run's workspace, and forget its run. */
function closeWriter(ctx: PoolContext, run: WriterRun): void {
  const { name } = writerPlace(ctx, run);
  if (run.workspace) closeWorkspaceLater(ctx, run.workspace);
  forgetRun(ctx, name);
}

/** Close a new-ticket run's workspace and record why it failed. The tickets it filed before it failed stay, and are shown, unqueued (A11-420). */
export function endWriter(ctx: PoolContext, run: WriterRun, failure: string): void {
  const { now } = ctx;
  if (!writerAgentRunning(ctx, run.id)) return;
  const filed = filedOf(ctx, run);
  closeWriter(ctx, run);
  const afterWriting = run.queueAfter === undefined ? undefined : notQueued(`the run failed (${failure})`);
  update(ctx, (queue) => writerEnded(queue, run.id, { tickets: filed.tickets, failure: joined(failure, filed.problem), afterWriting }, now()));
  retryWriterOnce(ctx, run.id, filed.problem);
}

/**
 * Queue the finished writer run `id` of the pool `ctx` again once, as `<id>-retry`, when it failed and {@link writerRetryable} holds (A11-494): the board's one automatic retry, whatever the cause. `filedProblem` is why
 * the record of the tickets it made could not be read, or null. The failed run keeps its record, and the log says why it failed, or why the retry was refused.
 */
export function retryWriterOnce(ctx: PoolContext, id: string, filedProblem: string | null): void {
  const run = writerOf(ctx.store.get(), id);
  if (run === undefined || filedProblem !== null || !writerRetryable(run)) return;
  let refused: string | undefined;
  update(ctx, (queue) => {
    const retried = retryWriter(queue, id, ctx.now());
    refused = retried.refused;
    return retried.queue;
  });
  log(refused === undefined ? `new-ticket run ${id} failed (${run.failure}): queued again once as ${retryIdOf(id)}` : `new-ticket run ${id} failed (${run.failure}), and was not queued again: ${refused}`);
}

/**
 * The tickets a run's record holds, for a run that ends without its outcome read (A11-135): the agent filed them before it ended, so they are shown as
 * made. No tracker call is made on this path, so each is shown by key, without its address, and without a Pick claim (`inPick` is null). A record that
 * cannot be read is named as the problem, since the tickets it made cannot then be shown.
 */
export function filedOf(ctx: PoolContext, run: WriterRun): Readonly<{ tickets: WriterTicket[]; problem: string | null }> {
  const keys = readCreatedKeys(writerPlace(ctx, run).dir);
  if (keys === null) return { tickets: [], problem: `${CREATED_FILE} cannot be read, so the tickets it filed cannot be shown` };
  return { tickets: keys.map((key) => ({ key, url: null, inPick: null })), problem: null };
}

/** Close the publish run's workspace and record how it ended: each of its runs Published, or why it failed. */
export function endPublish(ctx: PoolContext, publish: PublishRun, result: Readonly<{ links: readonly string[] } | { failure: string }>): void {
  const { now } = ctx;
  const { name } = publishPlace(ctx, publish);
  if (publish.workspace) closeWorkspaceLater(ctx, publish.workspace);
  forgetRun(ctx, name);
  update(ctx, (queue) => ("links" in result ? publishDone(queue, result.links, now()) : publishFailed(queue, result.failure, now())));
  retryPublishOnce(ctx);
}

/**
 * Start the failed publish run of the pool `ctx` again once, when {@link publishRetryable} holds (A11-494): it was never seen working and wrote no links file, so it posted nothing. The run records why it failed, and the
 * log says it.
 */
export function retryPublishOnce(ctx: PoolContext): void {
  const { publish } = ctx.store.get();
  if (publish === undefined || !publishRetryable(publish) || existsSync(join(publishPlace(ctx, publish).dir, PUBLISHED_FILE))) return;
  update(ctx, (queue) => retryPublish(queue, ctx.now()));
  log(`the publish run failed (${publish.failure}): started again once`);
}
