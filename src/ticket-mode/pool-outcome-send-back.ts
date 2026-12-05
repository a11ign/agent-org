// @ts-check
/**
 * An outcome the board cannot end a run on goes back to the run's live worker once, before the run parks for a person (A11-489, F1 of `docs/human-waits.md`).
 *
 * A WRONG-KIND OR REFUSED OUTCOME IS THE WORKER'S TO FIX. A worker that wrote `published` on a ticket run, `reviewed` outside a review round, `planned` outside a planning run, a `done` that completes nothing, or an `edit`
 * the board does not take, used to park its run Off the escalation list at once: a person was asked to fix what the worker could. The board now tells the live worker what was wrong and which kinds its run can end on, marks
 * the outcome stale so the stop hook asks for a new one, and leaves the run running. The second refused outcome of the same run parks it, with the reason the board always gave.
 *
 * ONCE PER RUN. The count is a file in the run's folder ({@link OUTCOME_SENT_BACK_FILE}), which `clearRunDir` removes when a run starts, as it removes the plan send-back's count. It is written before the prompt goes, so a
 * restart in the middle of a send-back never sends it twice. A talk session, whose stop waits in a person's terminal anyway, and a prompt herdr refuses, park as they always did.
 */
import { existsSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type OutcomeKind } from "./outcome.ts";
import { markOutcomeStale } from "./pool-outcome.ts";
import { type PoolContext } from "./pool-context.ts";
import { type RunPlace } from "./pool-paths.ts";
import { sendToAgentAsync } from "./pool-resume.ts";
import { isPlanning, log, runMembers, runPlace, sameRun, updateEach } from "./pool-state.ts";
import { isCapPlanner } from "./queue/queue-cap.ts";
import { type Entry, type Queue, replace } from "./queue/queue-entries-and-outcomes.ts";
import { OUTCOME_FILE } from "./worker-files.ts";

/** The file in a run's folder that says the board has sent a refused outcome back to the run's worker: the refusal's words and when. */
export const OUTCOME_SENT_BACK_FILE = "outcome-sent-back.json";

/** What the board refused: its words, as the run's end would give them, and whether it is a proposed `edit` it does not take. */
export type RefusedOutcome = Readonly<{ refusal: string; edit?: boolean }>;

/** A refused outcome and `park`, which ends the run as the board always has, given the run as the queue holds it then. */
export type ParkedUnlessSentBack = RefusedOutcome & Readonly<{ park: (current: Entry) => void }>;

/** One send-back under way: the run, where it lives, the kinds it can end on, and what was refused. */
type SendBack = Readonly<{ entry: Entry; place: RunPlace; kinds: readonly OutcomeKind[]; refused: ParkedUnlessSentBack }>;

/** The kinds a planning brief offers, a batch's and a wait cycle's planner round's too. */
const PLANNING_KINDS: readonly OutcomeKind[] = ["planned", "needs-human"];

/** The kinds a review round's brief offers, the round-cap and stand-off planners' too. */
const REVIEW_KINDS: readonly OutcomeKind[] = ["reviewed", "needs-human"];

/** The kinds a work run's brief offers, after its pull request kind. */
const WORK_KINDS: readonly OutcomeKind[] = ["wrong-repo", "done", "checked", "needs-human", "working"];

/**
 * Send `refused` back to `entry`'s live worker once, before the run parks, for the pool `ctx`: `refused.park` is called instead when the run gets no send-back (a run that is not running, such as a finished one whose
 * unreadable outcome file was corrected, a talk session, a second refused outcome of the same run) or herdr refuses the prompt. The run is held in `attaching` until herdr has answered, so a pass that reads the same outcome file meanwhile settles nothing twice: it finds the run held before it looks for the
 * send-back's file, which the send-back in flight has written already, so it never parks the run. A run stopped or started again meanwhile is left as the
 * person left it.
 */
export async function sendBackBeforeParking(ctx: PoolContext, entry: Entry, refused: ParkedUnlessSentBack): Promise<void> {
  const place = runPlace(ctx, entry);
  if (!sameRun(ctx, entry)) return refused.park(entry);
  if (ctx.attaching.has(place.name)) return;
  const kinds = outcomeKindsOf(ctx, entry);
  if (kinds === null || existsSync(join(place.dir, OUTCOME_SENT_BACK_FILE))) return refused.park(entry);
  await whileHeld(ctx, place.name, () => sendOnce(ctx, { entry, place, kinds, refused }));
}

/**
 * The outcome kinds `entry`'s brief tells its worker it can end on, as the brief's own `outcomeExamples` list them, or null for a talk session, which gets no send-back. The cap and stand-off planners are review rounds
 * whose brief offers what a review round's does. `ctx` gives the machine's settings: whether it keeps drafts, and whether it plans. PURE over the entry and the settings.
 */
export function outcomeKindsOf(ctx: PoolContext, entry: Entry): readonly OutcomeKind[] | null {
  if (entry.talk === true) return null;
  if (isPlanning(ctx, entry) || entry.cycleRound !== undefined) return PLANNING_KINDS;
  if (entry.review !== undefined || isCapPlanner(entry)) return REVIEW_KINDS;
  return [ctx.settings.drafts ? "draft-pr" : "ready-pr", ...WORK_KINDS];
}

/** Run `work` while the run `name` holds its place in the pool `ctx`'s `attaching`. Does nothing when it is held already. */
async function whileHeld(ctx: PoolContext, name: string, work: () => Promise<void>): Promise<void> {
  if (ctx.attaching.has(name)) return;
  ctx.attaching.add(name);
  await releasedAfter(ctx, name, work);
}

/** Run `work`, then release the run `name` from the pool `ctx`'s `attaching`, whatever `work` did. */
async function releasedAfter(ctx: PoolContext, name: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } finally {
    ctx.attaching.delete(name);
  }
}

/**
 * Record the send-back `send`, then prompt the worker of its run over the pool `ctx`'s herdr. The outcome file is read before the prompt goes, so one the worker writes in answer is never taken for the stale one; once herdr
 * took the prompt, that file is marked stale, and the run is not yet seen working on the answer, so an idle pane with no new outcome is not read as a run that stopped. A prompt herdr refuses parks the run.
 */
async function sendOnce(ctx: PoolContext, send: SendBack): Promise<void> {
  const { entry, place, kinds, refused } = send;
  const stale = writtenAt(place.dir, ctx.now());
  writeFileSync(join(place.dir, OUTCOME_SENT_BACK_FILE), `${JSON.stringify({ refusal: refused.refusal, at: ctx.now() })}\n`);
  const unsent = await sendToAgentAsync(ctx, place, refusedOutcomePrompt(refused, kinds));
  if (!sameRun(ctx, entry)) return;
  if (unsent !== null) return parkUnsent(ctx, send, unsent);
  markOutcomeStale(place.dir, stale);
  updateEach(ctx, runMembers(ctx, entry), notSeenWorking);
  log(`${entry.ticket.key}: its outcome was sent back once: ${refused.refusal}`);
}

/** The one line that sends `refused` back to its worker: what the board refused, the `kinds` the run can end on, and, for an `edit`, to drop it. PURE. */
export function refusedOutcomePrompt(refused: RefusedOutcome, kinds: readonly OutcomeKind[]): string {
  const without = refused.edit === true ? " Write it again without \"edit\": propose a change to the ticket's text in your pull request body instead." : "";
  return `The board cannot end this run on the outcome you wrote: ${oneLine(refused.refusal)}. This run can end on: ${kinds.join(", ")}. Decide which fits, write the outcome file again in the shape your brief shows, as the last thing you do.${without}`;
}

/** Park the run of `send` in the pool `ctx` because herdr would not take its prompt, saying `unsent`, herdr's words, on the board's log. */
function parkUnsent(ctx: PoolContext, send: SendBack, unsent: string): void {
  log(`${send.entry.ticket.key}: its refused outcome could not be sent back (${unsent}), so it waits on a person`);
  send.refused.park(latest(ctx, send.entry));
}

/** The run `key` in `queue`, not seen working since its worker was told: until it is, its idle pane is no stop. PURE. */
export const notSeenWorking = (queue: Queue, key: string): Queue => replace(queue, key, (entry) => ({ ...entry, seenWorking: false }));

/** When the outcome file in `dir` was written, or `fallback` when it is gone. */
function writtenAt(dir: string, fallback: number): number {
  const path = join(dir, OUTCOME_FILE);
  return existsSync(path) ? statSync(path).mtimeMs : fallback;
}

/** `text` on one line, as herdr's prompt takes it. PURE. */
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The run `entry` as the pool `ctx`'s queue holds it now, or `entry` when it is gone. */
const latest = (ctx: PoolContext, entry: Entry): Entry => ctx.store.get().entries.find((each) => each.ticket.key === entry.ticket.key) ?? entry;
