// @ts-check
// module: asking the ticket writer for one ticket, and recording that it was asked (A11-255)
import { queueWriter } from "../queue.ts";
import { MAX_WRITER_RUNS, type WriterForm } from "../queue/queue-entries-and-outcomes.ts";
import { isTicketWriter } from "../queue/writer-modes.ts";
import { WRITER_REQUEST_CHARS } from "../writer-limits.ts";
import { placementOf } from "../writer-placement.ts";
import { firstLine, sayOnce, type SweepContext } from "./context.ts";
import { reaskOf } from "./filed.ts";
import { quotableWithin } from "./ticket-request.ts";

/** The new-ticket places a person keeps: the sweep takes no more than the rest, so "New ticket" is never refused for the sweep's requests. */
export const PLACES_KEPT_FOR_PEOPLE = 1;

/** What one request is: the key it is recorded under, the repository it concerns and the text the writer is given, which is written once the team it is filed in is known (A11-267). */
export type TicketRequest = Readonly<{ key: string; repository: string; request: (team: string) => string | Promise<string> }>;

/** The form of a request: the repository's clone when the host has one, else none and the writer places the ticket. */
const formOf = (repository: string, { clones, cloneKeyOf }: Pick<SweepContext["deps"], "clones" | "cloneKeyOf">): WriterForm => {
  const name = repository.split("/")[1] ?? "";
  const key = cloneKeyOf?.(repository) ?? (Object.hasOwn(clones, name) ? name : undefined);
  return key === undefined ? {} : { repo: key };
};

/** The longest refusal quoted: room for every key of a run that made `MAX_CREATED` (`writer-limits.ts`) tickets, so none is cut from "the tickets named above". */
export const MAX_REFUSAL_CHARS = 1000;

/**
 * The request's text, followed by the refusal of the last one, quoted as data, when there was one (A11-498). The refusal is the board's own line (ticket keys, a count, the queue's or the run's error line), still passed through
 * {@link quotableWithin}. The request is cut, not the section, so the whole stays within {@link WRITER_REQUEST_CHARS}. PURE.
 */
export function withRefusal(text: string, refusal: string | undefined): string {
  if (refusal === undefined) return text;
  const section = `

## The last request was refused

The board asked for this ticket before, and could not queue what came back:

> ${quotableWithin(refusal, MAX_REFUSAL_CHARS)}

File exactly one ticket this request can be queued with. The tickets named above already exist: relate the new one to them, and do not file them again.
`;
  const room = WRITER_REQUEST_CHARS - section.length;
  const body = text.length <= room ? text : `${text.slice(0, room - 40)}\n\n(the request was cut short)`;
  return `${body.trimEnd()}${section}`;
}

/**
 * Ask the writer for one ticket, filed in the team the sweep read (A11-267). The key is recorded `requested` first, then the run is queued, and a run the queue refuses (the writer is off or its three places are taken) takes the record back. Answers false when nothing
 * more can be asked this sweep. A request the board could not queue the ticket of is asked again with the refusal's words (A11-498).
 */
export async function requestTicket(ctx: SweepContext, { key, repository, request }: TicketRequest, team: string): Promise<boolean> {
  const { deps, state, commit, memory } = ctx;
  const writer = deps.writer();
  if (writer === null) {
    sayOnce(ctx, "dependency updates: this machine names no tickets.writer, so no dependency ticket is asked for");
    return false;
  }
  const unfinished = (deps.store.get().writers ?? []).filter((run) => isTicketWriter(run) && run.phase !== "finished").length;
  if (unfinished >= MAX_WRITER_RUNS - PLACES_KEPT_FOR_PEOPLE) {
    sayOnce(ctx, `dependency updates: ${unfinished} new-ticket requests are unfinished, so the sweep leaves the last place for a person and asks again when one ends`);
    return false;
  }
  const before = state.tickets[key];
  const id = `wdep-${deps.now().toString(36)}-${memory.sequence++}`;
  const reask = reaskOf(before);
  state.tickets[key] = { state: "requested", writerRun: id, at: deps.now(), attempts: before?.state === "failed" ? before.attempts : 0, ...reask };
  commit();
  const form = formOf(repository, deps);
  try {
    // The text may read logs from the code host (a red group's failing jobs), so it is made before the queue is read: the queue the run is added to is the one as it is then.
    const text = withRefusal(await request(team), reask.refusal);
    deps.store.set(queueWriter(deps.store.get(), { id, request: text, mode: "quick", placement: placementOf(form), form, team, model: writer.model, effort: writer.effort }, deps.now()));
  } catch (err) {
    if (before === undefined) delete state.tickets[key];
    else state.tickets[key] = before;
    commit();
    deps.log(`dependency updates: ${key} was not asked for (${firstLine(err)}), so the next sweep asks again`);
    return false;
  }
  deps.log(`dependency updates: asked the ticket writer for ${key} (run ${id})`);
  deps.wake();
  return true;
}
