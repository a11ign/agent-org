// @ts-check
/**
 * The board's automatic fallbacks, each taken once per ticket before a run parks for a person (A11-490, F2 of `docs/human-waits.md`). PURE.
 *
 * A PATH THAT PARKS A RUN FOR A PERSON, ALTHOUGH NOTHING ON THE ESCALATION LIST IS INVOLVED, FIRST TRIES ONE FALLBACK OF THE BOARD'S OWN. Which fallbacks a ticket has used is kept on its entry (`Entry.fallbacks`), not
 * looked up in the run log, which is cut to its last events and would forget one. The record is carried by every requeue the board makes, so a run's rounds and fresh agents share it and a fallback never loops; a person's
 * Retry starts the ticket with none, so their Retry gets each fallback again.
 */
import { find, type Entry, type Queue } from "./queue/queue-entries-and-outcomes.ts";
import { requeueStopped } from "./queue/queue-pins.ts";

/**
 * Where the board took a fallback instead of parking: an idle run after its one resume (`idle-after-resume`), a changes-requested review that stood an hour with the worker idle (`standing-block`), a stacked round whose
 * blocker branch the board could not merge (`blocker-merge`), a planner's round that left no usable decision (`planner-no-decision`), an agent that stopped with no outcome file (`no-outcome`), and a planning run whose plan could not be attached: the tracker refused it or ran out of tries,
 * the planner wrote nothing, or the board refused it past the send-backs (`fresh-planner`, A11-492), and a run that ended Failed for a reason that is not a transient network error: a crash while starting, a reseat that
 * could not start Claude again, or a second loss in a restart (`failed-retry`, A11-494), and a worker's pane stopped on a dialog the board cannot classify (`unknown-dialog`, A11-496).
 */
export type FallbackSite = "idle-after-resume" | "standing-block" | "blocker-merge" | "planner-no-decision" | "no-outcome" | "fresh-planner" | "failed-retry" | "unknown-dialog";

/** The site of the one automatic retry a run that ended Failed gets, whatever the cause (A11-494). */
export const FAILED_RETRY: FallbackSite = "failed-retry";

/** What the board recorded of the agent it replaced with a fresh one (A11-490): why, and when the fresh run was queued. */
export type FreshAgent = Readonly<{ why: string; at: number }>;

/** What a ticket records of its fallbacks: the sites it has used, in the order it used them. */
type Fallbacks = Readonly<{ fallbacks?: readonly FallbackSite[] }>;

/** What a fresh agent is queued with: the `site` it is the fallback of, `why` its brief gives, and the time `at` which it is queued. */
export type FreshRun = Readonly<{ site: FallbackSite; why: string; at: number }>;

/** Whether the ticket of `entry` still has the fallback of `site` to take: it has not taken it since the person last pressed Retry. PURE. */
export const fallbackLeft = (entry: Fallbacks, site: FallbackSite): boolean => !(entry.fallbacks ?? []).includes(site);

/**
 * The live run of ticket `key` in `queue` stopped and queued again as the same kind of run, with a `fresh` agent (A11-490): the same ticket, plan, review round, branch records and worktrees, with no Claude session to
 * resume, the fallback of `fresh.site` recorded as taken and `freshAgent` saying `fresh.why`, for its brief, at `fresh.at`. Only a live entry is changed, and only once for each site. PURE.
 */
export function requeueFresh(queue: Queue, key: string, fresh: FreshRun): Queue {
  const entry = find(queue, key);
  if (entry === undefined || !fallbackLeft(entry, fresh.site)) return queue;
  const record = { ...withFallback({ fallbacks: entry.fallbacks }, fresh.site), freshAgent: { why: fresh.why, at: fresh.at } };
  return requeueStopped(queue, key, fresh.at, { why: "fallback", record, drops: ["session"] });
}

/** `entry` with the fallback of `site` recorded as taken. An entry that has taken it already is returned as it is. PURE. */
export function withFallback<T extends Fallbacks>(entry: T, site: FallbackSite): T {
  if (!fallbackLeft(entry, site)) return entry;
  return { ...entry, fallbacks: [...(entry.fallbacks ?? []), site] };
}

/**
 * Why the board replaced this run's agent with a fresh one, when it did so for the start now queued (its `freshAgent` was recorded at its `queuedAt`): the fresh run's brief says it. Undefined for any other start. PURE.
 */
export const replacedThisStart = ({ freshAgent, queuedAt }: Pick<Entry, "freshAgent" | "queuedAt">): string | undefined => (freshAgent !== undefined && freshAgent.at === queuedAt ? freshAgent.why : undefined);

/** The line a fresh agent's brief, or a fresh planner round's feedback, starts with (A11-490): `why` the agent before it was replaced, and where its work is. PURE. */
export const replacedLine = (why: string): string =>
  `The agent before you on this run was replaced by the board: ${why}. Your worktree holds its work; read git status and the run's notes before you go on.`;

/** `feedback` as a fresh planner's round reads it: after the line that says the agent before it was replaced, when `entry` is that fresh round (A11-490). PURE. */
export const feedbackAfterReplaced = (entry: Pick<Entry, "freshAgent" | "queuedAt">, feedback: string): string => {
  const why = replacedThisStart(entry);
  return why === undefined ? feedback : `${replacedLine(why)}\n\n${feedback}`;
};
