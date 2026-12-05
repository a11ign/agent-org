// @ts-check
// module: a wait cycle of blockers alone goes to the planner, which names the blocker the board stops waiting on (A11-497) -- PURE
//
// A WAIT CYCLE IS NOT ON THE ESCALATION LIST. A cycle made only of `blocked-by` edges between queued runs has nothing live the board can release (`pool-ticket-wait.ts`), and it used to say "a person must remove one blocker
// relation in the tracker" and leave every run of it queued. Now the cycle goes to the PLANNER, as a run at its round cap does (A11-343): a planner round seated on the cycle's smallest key, whose brief names the cycle's
// blocker relations, decides which one the board stops waiting on. The break is the board's own record (`brokenBlockers` on the run that waited), not a change in the tracker, whose contract has no remove: the tracker still
// lists the relation, and the board's comment says why it no longer waits on it. After the decision the seat goes back on the queue as the run it was, and the run the break freed starts.
import { find, replace, type Entry, type Queue } from "./queue-entries-and-outcomes.ts";
import { logEvent, shortReason } from "./run-log.ts";

/** One blocker relation of a cycle: `from` is blocked by `to`. */
export type CycleEdge = Readonly<{ from: string; to: string }>;

/**
 * Set on the run that is the planner's round for a wait cycle (A11-497): the cycle's id, the board's sentence for it, its blocker relations, which are the only ones the planner may break, and the queued run the round replaced (`before`), which goes back on
 * the queue as it was once the planner has decided. Dropped when the round is decided.
 */
export type CycleRound = Readonly<{ id: string; sentence: string; edges: readonly CycleEdge[]; before: Omit<Entry, "cycleRound"> }>;

/** A blocker the board no longer waits on (A11-497): the planner broke the wait cycle it was part of here, for `reason`, at `since`. The tracker still lists it. */
export type BrokenBlocker = Readonly<{ key: string; reason: string; since: number }>;

/** What the planner decided about a wait cycle (A11-497): the run `from` no longer waits on its blocker `blocker`, for `reason`. */
export type CycleDecision = Readonly<{ from: string; blocker: string; reason: string }>;

/** Whether `entry` is the planner's round for a wait cycle. PURE. */
export const isCyclePlanner = (entry: Entry): boolean => entry.cycleRound !== undefined;

/** Whether `decision` breaks one of `edges`: the planner may break a blocker relation of its cycle, and no other. PURE. */
export const breaksAnEdgeOf = (edges: readonly CycleEdge[], { from, blocker }: Pick<CycleDecision, "from" | "blocker">): boolean => edges.some((edge) => edge.from === from && edge.to === blocker);

/**
 * The cycle `id`, whose blocker relations are `edges`, goes to the planner (A11-497): the queued run of `seat` is replaced by the planner's round, a planning run on the model the ticket is planned with, which keeps the run it
 * replaced. A run that is not queued, or is already a cycle round, is left alone, so a cycle is asked about once. PURE.
 */
export function cycleRoundStarted(queue: Queue, seat: string, { id, sentence, edges }: Pick<CycleRound, "id" | "sentence" | "edges">, now: number): Queue {
  const entry = find(queue, seat);
  if (entry === undefined || entry.phase !== "queued" || isCyclePlanner(entry)) return queue;
  const { ticket, repos } = entry;
  const { model, effort } = entry.plan ?? entry.plannedWith ?? entry;
  // A planning run in every check that tells one (`plan`): it moves no ticket, holds no files, waits for no plan paths, and may not complete, reroute or push.
  const round: Entry = { ticket, repos, model, effort, plan: { model, effort }, cycleRound: { id, sentence, edges, before: entry }, phase: "queued", queuedAt: now };
  return logEvent(replace(queue, seat, () => round), seat, now, { kind: "round", cause: "cycle-planner", reason: shortReason(id) });
}

/** `entry` with `blocker` among the blockers it no longer waits on, in place of an earlier break of the same blocker. PURE. */
const withBroken = (entry: Entry, broken: BrokenBlocker): Entry => ({ ...entry, brokenBlockers: [...(entry.brokenBlockers ?? []).filter(({ key }) => key !== broken.key), broken] });

/**
 * The planner's round for a wait cycle decided (A11-497): the seat goes back on the queue as the run it was, at the place it held, and the run the decision names no longer waits on the blocker it names. A run that is not a
 * cycle round is left alone, and so is a decision that breaks no blocker relation of the cycle. PURE.
 */
export function cycleDecided(queue: Queue, seat: string, decision: CycleDecision, now: number): Queue {
  const round = find(queue, seat)?.cycleRound;
  if (round === undefined || !breaksAnEdgeOf(round.edges, decision)) return queue;
  const restored = replace(queue, seat, () => round.before);
  const broken = replace(restored, decision.from, (entry) => withBroken(entry, { key: decision.blocker, reason: decision.reason, since: now }));
  return logEvent(broken, decision.from, now, { kind: "requeued", why: "cycle-broken" });
}
