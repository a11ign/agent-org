// @ts-check
// module: what the unrouted-wait sweep does for one kind of wait that is firing (A11-461) -- ask for its ticket, comment its new cases on the open one, or move to the next generation when a case the closed one was never told of fires
// once the closed one's fix is running on the board (A11-516)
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

/**
 * Why a recurrence after `closed` is held, or null when it is not (A11-516). A ticket closes when its pull request merges, before the board runs the fix: a case in that gap is the cause the fix ended, not a
 * recurrence. Held while a merged pull request of the board's own repository is not in the version the board runs, and while that cannot be told, which is a stated unknown and files nothing this tick. A
 * ticket with no merged pull request of the board's (closed by hand, canceled, a duplicate), or on a tracker that cannot list its pull requests, holds nothing.
 */
async function heldBy(deps: WaitSweepDeps, closed: string): Promise<string | null> {
  const cannotTell = (why: string): string => `whether the board runs ${closed}'s fix cannot be told (${why}), and until it can`;
  // A tracker that cannot list a ticket's pull requests leaves the kind to its ticket's state, as the contract says of every reader of it: the next generation is filed, as before.
  if (deps.source.pullStates === undefined) return null;
  let pulls: Readonly<Record<string, string>>;
  try {
    pulls = (await deps.source.pullStates([closed])).get(closed) ?? {};
  } catch (err) {
    return cannotTell(`its pull requests cannot be read: ${firstLine(err)}`);
  }
  for (const url of Object.keys(pulls).filter((each) => pulls[each] === "merged").sort()) {
    const running = await deps.fixRunning(url);
    if (typeof running === "object") return cannotTell(running.unknown);
    if (running === "not-running") return `${closed} is closed by ${url}, which the version the board runs does not contain yet`;
  }
  return null;
}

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

  /** The request for `kind` at `generation`, which records the cases its text names when the text is built, after `told`: the cases a closed ticket of the kind was told of, which the new one is not told of again (A11-487). */
  const requestFor = (kind: WaitKind, generation: number, cases: readonly FiringWait[], told: readonly string[] = []): TicketRequest =>
    waitTicketRequest(waitKey(kind, generation), kind, cases, deps.now, (ids) => { if (recordOf(kind).generation === generation) setRecord(kind, { generation, reported: [...told, ...ids] }); });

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
        await recurAfter(kind, record, entry.ticket, cases);
      } else {
        await commentNew(kind, record, entry.ticket, cases);
      }
    }
  }

  /**
   * After `kind`'s ticket is over, only a case that ticket was never told of is a recurrence (A11-487), and only once the board runs the closed ticket's fix (A11-516): the next generation's key is asked for, naming only
   * those cases, and the generation carries the cases already told, so the new ticket is not told of them again. A case the closed ticket named, or one that fires while its fix is not running yet, stays on the
   * signal's reading and is logged once, but files nothing.
   */
  async function recurAfter(kind: WaitKind, record: KindRecord, closed: string, cases: readonly FiringWait[]): Promise<void> {
    const fresh = cases.filter(({ id }) => !record.reported.includes(id));
    if (fresh.length === 0) {
      sayOnce(`${UNROUTED_WAIT_SIGNAL}: ${closed} is closed and was told of every case of ${KIND_WORDS[kind]} that fires now (${cases.map(({ id }) => id).join(", ")}), so no new ticket is filed for them`);
      return;
    }
    const held = await heldBy(deps, closed);
    if (held !== null) {
      sayOnce(`${UNROUTED_WAIT_SIGNAL}: ${held}, so no new ticket is filed for ${fresh.map(({ id }) => id).join(", ")} of ${KIND_WORDS[kind]}`);
      return;
    }
    const next = record.generation + 1;
    setRecord(kind, { generation: next, reported: record.reported });
    ask(requestFor(kind, next, fresh, record.reported));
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
