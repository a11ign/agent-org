// @ts-check
// module: reading what each request came to, and queueing the ticket the writer made (A11-255)
//
// A run still going is left. One that made a ticket is `filed` and, when it made exactly one and ended well, that ticket is queued as a person's add would queue it. One that made none is `failed`, to be asked again later.
// A run that made several tickets, or one and a failure, and a ticket the queue refuses, record the refusal's words: the request is asked of the writer again with them, once (A11-498). The one exception is a run a person
// stopped on the board: its ticket is left unqueued as the person left it, since asking again would undo their stop.
import { STOPPED_ON_THE_BOARD, writerOf } from "../queue.ts";
import type { WriterRun } from "../queue/queue-entries-and-outcomes.ts";
import type { Ticket } from "../source.ts";
import { firstLine, sayOnce, type SweepContext } from "./context.ts";
import { reaskOf, type Filed, type Requested } from "./filed.ts";

/** Read the state of every request: the ones the writer has finished are filed or failed, and a filed ticket not yet queued is queued. */
export async function settleRequests(ctx: SweepContext): Promise<void> {
  for (const [key, entry] of Object.entries(ctx.state.tickets)) {
    if (entry.state === "filed" && entry.queue && !entry.queued) await queueFiled(ctx, key, entry);
    if (entry.state === "requested") await settleRun(ctx, key, entry);
  }
}

/** One request whose run may have ended. */
async function settleRun(ctx: SweepContext, key: string, entry: Requested): Promise<void> {
  const { deps, state, commit } = ctx;
  const run = writerOf(deps.store.get(), entry.writerRun);
  if (run === undefined && entry.refusal !== undefined) {
    // A re-ask whose run is gone keeps its refusal, so it is asked again with the same words and is still asked no third time (A11-498).
    state.tickets[key] = { state: "failed", attempts: entry.attempts, at: deps.now(), reason: "the run is not on the board", ...reaskOf(entry) };
    commit();
    deps.log(`dependency updates: the writer run ${entry.writerRun} for ${key} is not on the board, so it is asked again with the refusal later`);
  } else if (run === undefined) {
    // The run is not on the board (dismissed, or never saved): the request is taken back. The writer's own search for a duplicate is the guard against a ticket it made.
    delete state.tickets[key];
    commit();
    deps.log(`dependency updates: the writer run ${entry.writerRun} for ${key} is not on the board, so the next sweep asks again`);
  } else if (run.phase === "finished") {
    recordEnd(ctx, key, entry, run);
    commit();
    const filed = state.tickets[key];
    if (filed?.state === "filed" && filed.queue) await queueFiled(ctx, key, filed);
  }
}

/** Record how a finished run ended: with no ticket it is failed; with any it is filed, and queued only for exactly one ticket and no failure. Several tickets, or one and a failure, record the refusal, to be asked again with it (A11-498); a run a person stopped is left as they left it. */
function recordEnd(ctx: SweepContext, key: string, entry: Requested, run: WriterRun): void {
  const { deps, state } = ctx;
  if (run.tickets.length === 0) {
    const reason = run.failure ?? "the run made no ticket";
    state.tickets[key] = { state: "failed", attempts: entry.attempts + 1, at: deps.now(), reason, ...reaskOf(entry) };
    deps.log(`dependency updates: the writer run ${entry.writerRun} for ${key} made no ticket (${reason})`);
    return;
  }
  const ticket = run.tickets[0]!.key;
  if (run.tickets.length === 1 && run.failure === undefined) {
    state.tickets[key] = { state: "filed", ticket, queue: true, queued: false, ...(entry.reasked === true ? { reasked: true } : {}) };
    return;
  }
  if (run.failure?.startsWith(STOPPED_ON_THE_BOARD) === true) {
    state.tickets[key] = { state: "filed", ticket, queue: false, queued: false, ...(entry.reasked === true ? { reasked: true } : {}) };
    deps.log(`dependency updates: the writer run ${entry.writerRun} for ${key} was ${run.failure}, so ${ticket} is left unqueued as the person left it`);
    return;
  }
  const refusal = run.tickets.length > 1
    ? `the writer run made ${run.tickets.length} tickets (${run.tickets.map((made) => made.key).join(", ")}) for one request; the board queues a request's ticket only when the run makes exactly one`
    : `the writer run made ${ticket} and ended with a failure: ${firstLine(run.failure)}`;
  refuse(ctx, { key, ticket, refusal, reasked: entry.reasked === true });
}

/** Record that the board cannot queue `ticket`, and why. A first refusal is asked again at the next sweep; a refusal of a re-ask is said once and asked no third time. */
function refuse(ctx: SweepContext, refused: Readonly<{ key: string; ticket: string; refusal: string; reasked: boolean }>): void {
  const { key, ticket, refusal, reasked } = refused;
  const filed: Filed = { state: "filed", ticket, queue: false, queued: false, refusal, ...(reasked ? { reasked } : {}) };
  ctx.state.tickets[key] = filed;
  if (reasked) sayOnce(ctx, `dependency updates: ${key}: the writer was asked again with the refusal and the board still cannot queue ${ticket}: ${refusal}`);
  else ctx.deps.log(`dependency updates: ${ticket} is not queued for ${key} (${refusal}), so the writer is asked again with the refusal`);
}

/**
 * Put the ticket the writer made on the queue, as a person's add would. A ticket the tracker cannot be read for yet is tried again next sweep; one the queue refuses records the refusal, to be asked again with it. An add that threw
 * with the ticket on the queue all the same (its save failed) is queued, not refused: asking again would make a second of a ticket that is being worked.
 */
async function queueFiled(ctx: SweepContext, key: string, entry: Filed): Promise<void> {
  const { deps, state, commit } = ctx;
  const { ticket } = entry;
  let read: Ticket | null;
  try {
    read = await deps.source.read(ticket);
  } catch (err) {
    sayOnce(ctx, `dependency updates: ${ticket} could not be read from the tracker (${firstLine(err)}), so the next sweep queues it`);
    return;
  }
  if (read === null) {
    sayOnce(ctx, `dependency updates: ${ticket} is not in the tracker yet, so the next sweep queues it`);
    return;
  }
  try {
    deps.queueTickets([read], deps.runChoice(), { plan: false });
    state.tickets[key] = { ...entry, queued: true };
    deps.log(`dependency updates: queued ${ticket} for ${key}`);
  } catch (err) {
    if (deps.store.get().entries.some((queued) => queued.ticket.key === ticket)) {
      state.tickets[key] = { ...entry, queued: true };
      deps.log(`dependency updates: queued ${ticket} for ${key}, though the add said ${firstLine(err)}`);
    } else refuse(ctx, { key, ticket, refusal: `the queue refused ${ticket}: ${firstLine(err)}`, reasked: entry.reasked === true });
  }
  commit();
}
