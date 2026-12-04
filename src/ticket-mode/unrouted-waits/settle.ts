// @ts-check
// module: what the unrouted-wait sweep does for one kind of wait that is firing (A11-461) -- ask for its ticket, comment its new cases on the open one, or move to the next generation after a closed one
import { loadState as loadDependencyState } from "../dependency-updates/filed.ts";
import type { TicketRequest } from "../dependency-updates/request.ts";
import type { Ticket } from "../source.ts";
import { KIND_WORDS, UNROUTED_WAIT_SIGNAL, type FiringWait, type WaitKind } from "./detect.ts";
import { caseComment, waitTicketRequest } from "./request.ts";
import { loadWaitsState, saveWaitsState, type KindRecord } from "./state.ts";
import type { WaitSweepDeps } from "./sweep.ts";

/** The key a kind's ticket is recorded under in the dependency sweep's file, for its generation. */
export const waitKey = (kind: WaitKind, generation: number): string => `unrouted-wait:${kind}:${generation}`;

/** The state types a tracker names for a ticket that is over. */
const OVER = new Set(["completed", "canceled"]);

/** Whether a read ticket is over: gone from the tracker, or in a completed or canceled state. */
const isOver = (ticket: Ticket | null): boolean => ticket === null || OVER.has(ticket.statusType ?? "");

/** The first line of an error's message, for a log line. */
export const firstLine = (err: unknown): string => String((err as Error)?.message ?? err).split("\n")[0] ?? "";

/** What settling a kind needs: the sweep's dependencies, where it puts the requests due, and how it says a line once. */
export type Settling = Readonly<{ deps: WaitSweepDeps; ask: (request: TicketRequest) => void; sayOnce: (line: string) => void }>;

/** The settler of a kind: `settleKind(kind, cases)`. */
export function kindSettler({ deps, ask, sayOnce }: Settling): (kind: WaitKind, cases: readonly FiringWait[]) => Promise<void> {
  /** The record of `kind`, as the file holds it now. */
  const recordOf = (kind: WaitKind): KindRecord => loadWaitsState(deps.statePath).kinds[kind] ?? { generation: 1, reported: [] };

  /** Writes `record` as `kind`'s, over the file as it is now: a request built after the tick that made it has ended changes nothing else. */
  const setRecord = (kind: WaitKind, record: KindRecord): void => {
    const current = loadWaitsState(deps.statePath);
    saveWaitsState(deps.statePath, { ...current, kinds: { ...current.kinds, [kind]: record } });
  };

  /** The request for `kind` at `generation`, which records the cases its text names when the text is built. */
  const requestFor = (kind: WaitKind, generation: number, cases: readonly FiringWait[]): TicketRequest =>
    waitTicketRequest(waitKey(kind, generation), kind, cases, deps.now, (ids) => { if (recordOf(kind).generation === generation) setRecord(kind, { generation, reported: ids }); });

  async function settleKind(kind: WaitKind, cases: readonly FiringWait[]): Promise<void> {
    const record = recordOf(kind);
    const entry = loadDependencyState(deps.dependencyPath).tickets[waitKey(kind, record.generation)];
    if (entry === undefined || entry.state === "failed") {
      ask(requestFor(kind, record.generation, cases));
    } else if (entry.state === "filed") {
      let ticket: Ticket | null;
      try {
        ticket = await deps.source.read(entry.ticket);
      } catch (err) {
        sayOnce(`${UNROUTED_WAIT_SIGNAL}: ${entry.ticket} cannot be read (${firstLine(err)}), so ${KIND_WORDS[kind]} is neither filed nor commented on until the next tick`);
        return;
      }
      if (isOver(ticket)) {
        // The kind recurred after its ticket was closed: the next generation's key is asked for, with the cases that fire now.
        setRecord(kind, { generation: record.generation + 1, reported: [] });
        ask(requestFor(kind, record.generation + 1, cases));
      } else {
        await commentNew(kind, record, entry.ticket, cases);
      }
    }
  }

  /** The cases the open ticket has not been told of, as one comment. A comment that fails is not recorded, so the next tick posts it. */
  async function commentNew(kind: WaitKind, record: KindRecord, ticket: string, cases: readonly FiringWait[]): Promise<void> {
    const fresh = cases.filter(({ id }) => !record.reported.includes(id));
    if (fresh.length === 0) return;
    if (deps.source.comment === undefined) {
      sayOnce(`${UNROUTED_WAIT_SIGNAL}: this tracker cannot post a comment, so ${ticket} is not told of ${fresh.length} new case(s) of ${KIND_WORDS[kind]}`);
      return;
    }
    try {
      await deps.source.comment(ticket, caseComment(kind, fresh, deps.now()));
    } catch (err) {
      deps.log(`${UNROUTED_WAIT_SIGNAL}: the comment on ${ticket} was not posted (${firstLine(err)}), so the next tick posts it again`);
      return;
    }
    setRecord(kind, { ...record, reported: [...record.reported, ...fresh.map(({ id }) => id)] });
    deps.log(`${UNROUTED_WAIT_SIGNAL}: told ${ticket} of ${fresh.length} new case(s) of ${KIND_WORDS[kind]}`);
  }


  return settleKind;
}
