// @ts-check
/**
 * One fresh planning run before the board parks a plan that could not be attached (A11-492, F4 of `docs/human-waits.md`).
 *
 * A PLANNING RUN WHOSE PLAN NEVER REACHED THE TICKET PARKED FOR A PERSON ALTHOUGH NOTHING ON THE ESCALATION LIST WAS INVOLVED: the tracker refused the attach or it ran out of tries, the planner wrote nothing, or the board
 * refused the plan for a reason the planner could not fix, past the send-backs, or when the planner could not be prompted. Each of those sites now asks here first: the plan the run left is copied for the planner, the run's
 * agent is closed, and the ticket is queued again as a planning run of its own, whose brief quotes the board's or the tracker's words (`planRefused`). Once per ticket (`fresh-planner` in `fallback-once.ts`); the second time,
 * the caller parks the run as it always did. A plan that states a conflict with a person's decision is never re-planned: it names the `contradicts` item instead.
 */
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { PREVIOUS_PLAN_DIR } from "./brief-ticket-text.ts";
import { fallbackLeft, withFallback } from "./fallback-once.ts";
import { type PoolContext } from "./pool-context.ts";
import { answeredByPerson, boardsOwnRun, closeReplaced, replaceable } from "./pool-fresh-agent.ts";
import { PLAN_FILE_BYTES } from "./pool-outcome.ts";
import { recordReplacedRound } from "./pool-settle.ts";
import { forgetRun, log, messageOf, runPlace, update } from "./pool-state.ts";
import { find, replace, retry, type Entry, type Queue } from "./queue/queue-entries-and-outcomes.ts";
import { requeueStopped } from "./queue/queue-pins.ts";
import { unpark } from "./queue/queue-transitions.ts";
import { ticketDir } from "./ticket-paths.ts";
import { PLAN_DIR, QUESTION_FILE } from "./worker-files.ts";

/** What a fresh planning run is queued with: the `copies` of the plan it replaces, the `refusal` its brief quotes, and the time `at` which it is queued. */
export type FreshPlanner = Readonly<{ copies: readonly string[]; refusal: string; at: number }>;

/**
 * Queue a fresh planning run of the single-ticket planning run `entry` in its place, once per ticket (A11-492): the plan it left is copied for the new planner, its agent's round is recorded and its workspace closed, and the
 * ticket is queued again as a planning run with no session to resume, briefed with `refusal`. `ctx` is the pool's; the run is judged as the store holds it now. True when it was; false when the ticket has used its fresh
 * planner, or the run is not one the board may replace, and the caller parks it as it did.
 */
export function replanOnce(ctx: PoolContext, entry: Entry, refusal: string): boolean {
  const key = entry.ticket.key;
  const live = find(ctx.store.get(), key);
  if (live === undefined || !replannable(live)) return false;
  const copies = copyRefusedPlan(ctx, key);
  endReplaced(ctx, live);
  update(ctx, (queue) => requeueFreshPlanner(queue, key, { copies, refusal, at: ctx.now() }));
  log(`${key}: ${refusal}, so a fresh planning run is queued with that in its brief, once, instead of parking it for a person`);
  ctx.wake.run();
  return true;
}

/** The planning run `live`, which a fresh planner replaces, ended in the pool `ctx`: a live agent's round recorded, as any round's end is, its workspace closed and the pool's record of the run forgotten. */
function endReplaced(ctx: PoolContext, live: Entry): void {
  if (live.phase === "running") recordReplacedRound(ctx, live);
  closeReplaced(ctx, live);
  forgetRun(ctx, runPlace(ctx, live).name);
}

/**
 * Whether the single-ticket planning run `entry` may be re-planned: its ticket has its fresh planner left, and it is a live run the board may replace (`replaceable`), or a finished one of the board's own, such as a run whose
 * unreadable outcome was corrected to `planned`, which has no planner to replace. PURE.
 */
const replannable = (entry: Entry): boolean =>
  fallbackLeft(entry, "fresh-planner") && (entry.phase === "running" ? replaceable(entry) : entry.phase === "finished" && boardsOwnRun(entry));

/**
 * Whether the batch member `member`, whose plan its batch's run could not attach, gets a fresh planning run of its own (A11-492): its ticket has its fresh planner left, and the run is no talk session, no wait cycle's planner
 * round, and no run a person answered. PURE.
 */
export const freshPlannerLeft = (member: Entry): boolean => fallbackLeft(member, "fresh-planner") && member.talk !== true && member.cycleRound === undefined && !answeredByPerson(member);

/**
 * Ticket `key` in `queue` queued again as a planning run of its own with a fresh planner (A11-492), at `at`: with no session to resume, the fresh planner's fallback recorded as taken, and `copies` and `refusal` for its
 * brief. A live run is stopped and queued where it was, out of any batch, so a batch member is planned alone; a finished one is retried, which plans it alone too. A ticket that has used its fresh planner, or a run that
 * cannot be queued again, is left as it is. PURE.
 */
export function requeueFreshPlanner(queue: Queue, key: string, { copies, refusal, at }: FreshPlanner): Queue {
  const entry = find(queue, key);
  if (entry === undefined || !fallbackLeft(entry, "fresh-planner")) return queue;
  const record: Partial<Entry> = { ...withFallback({ fallbacks: entry.fallbacks }, "fresh-planner"), previousPlan: copies, planRefused: refusal };
  if (entry.phase !== "finished") return requeueStopped(queue, key, at, { why: "fallback", record, drops: ["session", "batch"] });
  const retried = retry(unpark(queue, key), key, at, "fallback");
  return find(retried, key)?.phase === "queued" ? replace(retried, key, (each) => ({ ...each, ...record })) : queue;
}

/**
 * The plan files in `from` (ticket `key`'s plan folder, under the pool `ctx`'s state, when not given), copied into the ticket's `previous-plan` folder (emptied first), where a fresh planner reads them: its own plan folder
 * is emptied as it starts. Returns the copies. The unattended planner made `from` and everything in it, so only a plain folder is read, and only its plain markdown files of 1 MB or less are copied: a link is never followed.
 * A planner that wrote nothing has nothing copied.
 */
export function copyRefusedPlan(ctx: PoolContext, key: string, from: string = join(ticketDir(ctx.settings, key), PLAN_DIR)): string[] {
  return copyPlainFiles({ key, from, to: join(ticketDir(ctx.settings, key), PREVIOUS_PLAN_DIR) });
}

/** Where a refused plan is copied: from ticket `key`'s plan folder `from` to its `previous-plan` folder `to`. */
type PlanCopy = Readonly<{ key: string; from: string; to: string }>;

/**
 * The plain plan files of the folder `copy` names as `from`, when it is a plain folder, copied into its `to`, which is emptied first. Returns the copies. A folder the board cannot read or write, or a file it cannot copy,
 * gives the copies made before it failed, and the log says so: the fresh planner is still briefed with the board's words, which name the folder, and the run is never left settling the same plan on every pass.
 */
function copyPlainFiles(copy: PlanCopy): string[] {
  const copies: string[] = [];
  try {
    for (const name of planFilesIn(copy)) copies.push(copied(copy, name));
    return copies;
  } catch (err) {
    return partOf(copy, copies, err);
  }
}

/** The file `name` of the folder `from`, copied into the folder `to`; returns the copy's path. */
function copied({ from, to }: PlanCopy, name: string): string {
  copyFileSync(join(from, name), join(to, name));
  return join(to, name);
}

/** The `copies` made of the folder `from` before `err` stopped the copy, said on the log for ticket `key`. */
function partOf({ key, from }: PlanCopy, copies: string[], err: unknown): string[] {
  log(`${key}: the plan in ${from} could not be copied for its fresh planner (${messageOf(err)}), so it is briefed with ${copies.length === 0 ? "none of it" : "what was copied"}`);
  return copies;
}

/** The names of the plain plan files in the folder `from`, none when it is no plain folder, with the folder `to` emptied for their copies. */
function planFilesIn({ from, to }: PlanCopy): string[] {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  return plainFolder(from) ? readdirSync(from).sort().filter((name) => plainPlanFile(join(from, name))) : [];
}

/** Whether `path` is a folder that is no link. */
const plainFolder = (path: string): boolean => existsSync(path) && lstatSync(path).isDirectory();

/** Whether `path` is a plain markdown file of 1 MB or less, as a plan's files must be, and no planner's question (`QUESTION.md`), which is a person's and no plan. */
function plainPlanFile(path: string): boolean {
  const info = lstatSync(path);
  return info.isFile() && path.endsWith(".md") && basename(path) !== QUESTION_FILE && info.size <= PLAN_FILE_BYTES;
}
