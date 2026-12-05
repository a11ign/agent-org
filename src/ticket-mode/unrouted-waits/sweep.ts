// @ts-check
// module: the board's sweep for the health signal `unrouted-human-wait` (A11-461) -- fire it, file a ticket for a kind of wait that has none open, and comment the new cases of one that has
//
// EACH TICK it reads the queue for the waits on a person that name no item of the escalation list (`detect.ts`), remembers when it first saw each one the board records no start for, and writes the ones that have lasted more than
// the limit as the signal's reading (`unrouted-waits.json`, which `GET /api/unrouted-waits` serves). Then, for each kind that has a case firing:
//  - with no ticket for the kind, it asks for one by the dependency sweep's writer path (`requests`, which that sweep takes each tick: it records the key `requested` before it queues the writer, so two ticks never ask twice, and
//    it queues the one ticket the run makes), keyed by kind and generation;
//  - with a ticket that is open, it posts a comment for each case the ticket has not been told of, and files no second ticket;
//  - with a ticket that is closed, the next generation's key is asked for with the cases that ticket was never told of, so the kind is filed again only when it recurs after its ticket was closed (A11-487): a case the closed
//    ticket already named stays on the reading and files nothing;
//  - but while a merged pull request of the closed ticket is not in the version the board runs, a new case is held: a ticket closes when its pull request merges, before the board runs the fix, and a case in that gap is
//    the cause the fix ended (A11-516). It stays on the reading, is logged once and files nothing, and is filed as the next generation once the board runs the fix and it still fires. A ticket with no merged pull
//    request holds nothing.
// A READ THAT FAILED IS A STATED UNKNOWN: a ticket that cannot be read is neither open nor closed, so nothing is filed or commented for its kind until the next tick reads it; a closed ticket whose fix cannot be told to
// be running or not files nothing until it can be told, and says why once.
import type { Entry as DependencyEntry } from "../dependency-updates/filed.ts";
import type { TicketRequest } from "../dependency-updates/request.ts";
import type { Queue } from "../queue/queue-entries-and-outcomes.ts";
import type { WaitingRun } from "../session-answers.ts";
import type { TicketSource } from "../source.ts";
import { firingWaits, KIND_WORDS, UNROUTED_WAIT_SIGNAL, unroutedWaits, WAIT_KINDS, type FiringWait, type WaitKind } from "./detect.ts";
import { waitedFor } from "./request.ts";
import { firstLine, kindSettler } from "./settle.ts";
import type { FixRunning } from "./running.ts";
import { loadWaitsState, saveWaitsState, type WaitsState } from "./state.ts";

export type WaitSweepDeps = Readonly<{
  store: Readonly<{ get: () => Queue }>;
  source: Pick<TicketSource, "read" | "comment" | "pullStates">;
  /** Whether the version of the tool the board runs contains the merged pull request at an address (`running.ts`). */
  fixRunning: (url: string) => Promise<FixRunning>;
  /** `unrouted-waits.json`. */
  statePath: string;
  /** `dependency-tickets.json`, where the writer path records what it was asked for. */
  dependencyPath: string;
  /** The asks of the person's session that have no answer. A file that cannot be read THROWS. */
  unanswered: () => readonly WaitingRun[];
  now: () => number;
  log: (line: string) => void;
}>;

/** The sweep and the requests it hands the dependency sweep. */
export type WaitSweep = Readonly<{ sweep: () => Promise<void>; requests: (tickets: Readonly<Record<string, DependencyEntry>>) => readonly TicketRequest[] }>;

/** The sweep over the queue's unrouted waits. Call it on the feedback cadence, and give `requests` to the dependency sweep. */
export function unroutedWaitSweep(deps: WaitSweepDeps): WaitSweep {
  // The requests the last tick found due, by key; the dependency sweep asks for each once.
  let pending: TicketRequest[] = [];
  const said = new Set<string>();
  const sayOnce = (line: string): void => {
    if (said.has(line)) return;
    said.add(line);
    deps.log(line);
  };
  const settleKind = kindSettler({ deps, ask: (request) => void pending.push(request), sayOnce });
  let running = false;

  async function sweepOnce(): Promise<void> {
    // What the last tick found due is dropped first, so a tick that cannot read leaves nothing stale to be asked for.
    pending = [];
    let loaded: WaitsState;
    try {
      loaded = loadWaitsState(deps.statePath);
    } catch (err) {
      sayOnce(`${UNROUTED_WAIT_SIGNAL}: ${deps.statePath} cannot be read (${firstLine(err)}), so no wait is read or filed: fix or delete it`);
      return;
    }
    let cases;
    try {
      cases = unroutedWaits(deps.store.get(), deps.unanswered());
    } catch (err) {
      sayOnce(`${UNROUTED_WAIT_SIGNAL}: the asks of the session cannot be read (${firstLine(err)}), so no wait is read until they can`);
      return;
    }
    const now = deps.now();
    // A case is remembered while it stands: its first sight is its clock where the board records no start, and a case that has ended forgets it.
    const seen = Object.fromEntries(cases.map(({ id }) => [id, loaded.seen[id] ?? now]));
    const firing = firingWaits(cases, seen, now);
    for (const each of firing) if (!loaded.firing.some(({ id }) => id === each.id)) deps.log(`${UNROUTED_WAIT_SIGNAL}: ${each.what} has waited ${waitedFor(each.since, now)} since ${new Date(each.since).toISOString()}: ${each.why}`);
    saveWaitsState(deps.statePath, { ...loaded, seen, firing, kinds: forgetEnded(loaded.kinds, firing) });
    for (const [kind, kindCases] of byKind(firing)) {
      try {
        await settleKind(kind, kindCases);
      } catch (err) {
        sayOnce(`${UNROUTED_WAIT_SIGNAL}: ${KIND_WORDS[kind]} could not be settled (${firstLine(err)}), so the next tick tries again`);
      }
    }
  }

  return {
    sweep: async () => {
      if (running) return;
      running = true;
      try {
        await sweepOnce();
      } finally {
        running = false;
      }
    },
    requests: () => pending,
  };
}

/** The kinds' records with each case that is no longer firing forgotten, so a case that comes back while its ticket is open is told again, and the lists do not grow without bound. PURE. */
function forgetEnded(kinds: WaitsState["kinds"], firing: readonly FiringWait[]): WaitsState["kinds"] {
  const ids = new Set(firing.map(({ id }) => id));
  return Object.fromEntries(Object.entries(kinds).map(([kind, record]) => [kind, { ...record, reported: record.reported.filter((id) => ids.has(id)) }]));
}

/** The cases of each kind, in the order of {@link WAIT_KINDS}, leaving out a kind with none. */
function byKind(firing: readonly FiringWait[]): [WaitKind, FiringWait[]][] {
  return WAIT_KINDS.flatMap((kind): [WaitKind, FiringWait[]][] => {
    const cases = firing.filter((each) => each.kind === kind);
    return cases.length === 0 ? [] : [[kind, cases]];
  });
}
