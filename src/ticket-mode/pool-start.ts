// @ts-check
// module: starting a run -- its workspace and agent, the start dialogs it may answer, and the fill of the free slots

import { stepPausedLine } from "./board-view/step-stack.ts";
import { type Entry, leaveBatch, type Queue, recordMove, replace, SETTLED } from "./queue/queue-entries-and-outcomes.ts";
import { fallbackLeft, withFallback } from "./fallback-once.ts";
import { isCapPlanner } from "./queue/queue-cap.ts";
import type { TicketWriterMode } from "./queue/writer-modes.ts";
import { recordPlannedAgainst } from "./queue/queue-ticket-text.ts";
import { earlyCompletionComment, recordCompletedByPerson, recordReopenFailure, recordReopened } from "./queue/queue-next-step.ts";
import { plannedAgainstIn, planFiles, replanStale } from "./pool-ticket-text.ts";
import { runEnvOf } from "./run-env.ts";
import { withRunTmpMade } from "./run-isolation.ts";
import { isPlanning, log, messageOf, phaseOf, publishPlace, runChoice, runPlace, update, updateEach, writerPlace } from "./pool-state.ts";
import { BRIEF_FILE, firstPrompt, OUTCOME_FILE, PLANNING_DENY, STALE_OUTCOME_FILE, STOP_COUNT_FILE, PUBLISH_FILE, PUBLISHED_FILE, reviewPrompt, talkPrompt, workerFlags, WRITER_FILE, writerBriefText, writerPrompt, writerTools } from "./worker-files.ts";
import { type RunPlace } from "./pool-paths.ts";
import { agentTargetAsync } from "./pool-resume.ts";
import { closesOut, closesSettled, closeWorkspaceLater } from "./pool-close.ts";
import { plannedStepsOf } from "./pool-plan-steps.ts";
import { recordPlannedSteps, type RunWorker } from "./queue/queue-run-detail.ts";
import { hostname } from "node:os";
import { agentStartArgs, closedNoteAsync, openPaneAsync, readAgentsAsync } from "../herdr-agents.ts";
import { defaultStartServer, herdrRefusal, herdrServiceOf } from "./pool-herdr.ts";
import { defaultServiceDeps } from "../install/service.ts";
import { finish, markPublishRunning, markPublishStarting, markRunning, markStarting, planDone, publishFailed, publishStarts, recordBlockers, recordHeads, recordPaths, recordPathsFailure, recordProjectRepos, recordStackBase, slotsHeld } from "./queue/queue-transitions.ts";
import { READ_RETRY_MS, retryTime, SAID_ONCE, startReadHold } from "./queue/start-reads.ts";
import { type Blocker, type Ticket, type TicketSource } from "./source.ts";
import { repoOfProject } from "./project-repo.ts";
import { generatedOf } from "./generated-files/read.ts";
import { afterMerge, conflictFeedback, mergeBaseIn, remoteHead, stackBaseIn } from "./stack-rebase.ts";
import { isParked, repoOf, waitNote } from "./board-view/pull-status-and-notes.ts";
import { withinTime } from "../install/time-limit.ts";
import { worktreePath } from "./worktree.ts";
import { claimantOf, type TicketSettings } from "./settings.ts";
import { followOverlaps, recordStacks } from "./pool-overlap.ts";
import { basename, join } from "node:path";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { markOutcomeStale, mergeCommand, PLAN_FILE_BYTES } from "./pool-outcome.ts";
import { parsePaths } from "./overlap.ts";
import { stepPathsOf } from "./plan-step-sections.ts";
import { availableParallelism, loadavg } from "node:os";
import { talk, talkFailed } from "./queue/talk.ts";
import { retryPublishOnce, retryWriterOnce } from "./pool-board-runs.ts";
import { allowanceHolds, markWriterRunning, markWriterStarting, nextStarts, recordWriterPin, writerFailed, writerOf, writerToStart } from "./queue.ts";
import { toolPinOf } from "./pool-pin.ts";
import { recordPublishPin, recordToolPin } from "./queue/queue-pins.ts";
import { isDraining } from "./pool-drain.ts";
import { heldRuns, noteFillCompleted, noteFillEarly, noteFillHeld, noteFillHolding, noteRunStarted } from "./pool-figures.ts";
import { clearRunDir, current, prepare, prepareBatch, talkSession, writeBoardRunFiles, writeRunFiles } from "./pool-prepare.ts";
import { hasPlan, openPulls } from "./board-view/view-types-and-filters.ts";
import { pickTeamOf } from "./pick-scope.ts";
import { type PoolContext } from "./pool-context.ts";
import { trackerWritingOf } from "../plugins/registry.ts";
import { checkRunBrief } from "./pool-check-runs.ts";
import { isCheckRun, VERIFIER_EFFORT, VERIFIER_MODEL } from "./after-merge/verify.ts";
import { settleSessions } from "./pool-sessions.ts";
import { endCrashed } from "./pool-crash-retry.ts";
import { ATTACH_WAITS_MS, isTransient, MS_PER_SECOND } from "./attach-retry.ts";
import { withoutKeys } from "../lib/without-keys.ts";

/** herdr waits on Claude's start; a slow one has been measured past 30 s (`wake.ts`'s start budget), so a start gets 90. */
const START_TIMEOUT_MS = 90_000;

/** How long a start waits for one of herdr's other calls (the pane, the listing, a close), in ms: the cut a synchronous call had, which holds no loop now (A11-282). */
const START_READ_MS = 30_000;

/** herdr's async runner for the calls a start and its settling make besides `agent start`. */
const readRunner = (ctx: PoolContext) => (args: string[]): Promise<string> => ctx.herdrCall(args, START_READ_MS);

// A new pane's shell is not at its prompt for a moment, longer on a loaded host, and herdr refuses an agent start until it is (`agent_pane_busy`).
const SHELL_TRY_MS = 500;
const SHELL_TRIES = 30;

/**
 * THE TWO DIALOGS CLAUDE CODE RAISES ON A FOLDER IT HAS NOT SEEN, and the only screens the pool answers. `--dangerously-skip-permissions` does not
 * skip them (measured 2026-10-13): a new git worktree asks whether its folder is trusted, and one under a directory whose `CLAUDE.md` imports a
 * file above it (`@AGENTS.md`) asks whether to allow that import. The pool made the worktree and the person declared where worktrees go, so it
 * answers yes to these two, for its own worktree only, a bounded number of times. Any other screen is left for the person, as waiting, except a Claude Code safety prompt, which the pool answers No (`pool-decline.ts`).
 */
const START_DIALOGS: readonly Readonly<{ heading: string; ownFolder: boolean }>[] = [
  { heading: "Is this a project you created or one you trust?", ownFolder: true },
  { heading: "Allow external CLAUDE.md file imports?", ownFolder: false },
];

const MAX_DIALOG_ANSWERS = 4;

const squash = (text: string): string => text.replace(/\s+/g, "");

/** The runs whose start dialog is being answered, by pool. */
const dialogsBeingAnswered = new WeakMap<PoolContext, Set<string>>();

/**
 * Ask the tracker which tickets block each of `keys`, and which project each is in, and record both on each queued run: the project's repository is the
 * run's default (`project-repo.ts`), so it is read here too, from the summary the tracker holds now. Then the commit each stacked blocker's branch is at
 * is read (`readHeads`). A source that cannot say records none, so nothing waits; a key the tracker has no ticket for is recorded with none, so it starts
 * and fails on its own. Each is stamped with when it was read (`blockersReadAt`, A11-364).
 *
 * NEVER WAITS PAST `ctx.readMs`, AND NEVER THROWS FOR A FAILED OR LATE ANSWER (A11-359, A11-364). A run whose blockers have never been read is asked for on its own when the batch fails, so one ticket the tracker cannot read, or
 * cannot read in time, is the one that fails and the runs beside it are read. The runs whose blockers were read before are asked in one batch, and a batch that fails changes nothing: their last good read stands. Returns why each
 * key that could not be read could not, by key: the caller records it with when the board asks again (`pool-start-reads.ts`).
 */
export async function readBlockers(ctx: PoolContext, keys: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const { source, settings, store } = ctx;
  if (keys.length === 0) return new Map();
  // Started first, so the project read goes on beside the blocker reads: it holds no start, and a failure of it keeps the repository each run last had.
  const projects = source.projectSummaries === undefined ? undefined : summariesOf(ctx, keys);
  const entries = store.get().entries;
  const unread = keys.filter((key) => entries.find((entry) => entry.ticket.key === key)?.blockers === undefined);
  // Awaited only when the source can say: an extra turn here would delay a start that waits on nothing (see `headsToRead`).
  const answers = source.blockers === undefined ? [{ keys, found: new Map<string, readonly Blocker[]>() }]
    : await Promise.all([askEach(ctx, unread), askBlockers(ctx, keys.filter((key) => !unread.includes(key)))]).then((groups) => groups.flat());
  const { found, failed } = settled(answers);
  const summaries = projects === undefined ? undefined : await projects;
  const clones = Object.keys(settings.clones);
  // Without the tracker's summaries a repository is decided from the summary the ticket was queued with, which only a run with none yet needs: the one it was given before stays.
  const repoKeys = summaries !== undefined || source.projectSummaries === undefined ? keys : keys.filter((key) => store.get().entries.find((e) => e.ticket.key === key)?.projectRepo === undefined);
  update(ctx, (queue) => recordProjectRepos(queue, projectRepos(store.get().entries, repoKeys, summaries, clones)));
  update(ctx, (queue) => recordBlockers(queue, found, ctx.now()));
  return failed;
}

/** What one ask of the tracker for the blockers of `keys` came back with: the blockers it found, or the reason it failed. */
type BlockerAnswer = Readonly<{ keys: readonly string[]; found: ReadonlyMap<string, readonly Blocker[]> }> | Readonly<{ keys: readonly string[]; failure: string }>;

/** The blockers each answer found, by key (a key the tracker has no ticket for has none), and the reason each key of a failed answer could not be read. PURE. */
function settled(answers: readonly BlockerAnswer[]): { found: Map<string, readonly Blocker[]>; failed: Map<string, string> } {
  const found = new Map<string, readonly Blocker[]>();
  const failed = new Map<string, string>();
  for (const answer of answers) {
    if ("failure" in answer) answer.keys.forEach((key) => failed.set(key, answer.failure));
    else answer.keys.forEach((key) => found.set(key, answer.found.get(key) ?? []));
  }
  return { found, failed };
}

/** `keys`' blockers asked of the tracker in one call that is given `ctx.readMs`. No key is no call. A source that cannot say finds none. Never throws. */
async function askBlockers(ctx: PoolContext, keys: readonly string[]): Promise<BlockerAnswer[]> {
  const { source } = ctx;
  if (keys.length === 0) return [];
  if (source.blockers === undefined) return [{ keys, found: new Map() }];
  const ask = source.blockers.bind(source);
  try {
    return [{ keys, found: await withinTime(ctx.readMs, `the tracker's read of the blockers of ${keys.join(", ")}`, ask(keys)) }];
  } catch (err) {
    return [{ keys, failure: messageOf(err) }];
  }
}

/**
 * The blockers of the runs that have none read, in one call. A call that fails, or does not finish in time, is asked again one run at a time, at once, each given `ctx.readMs`: a ticket the tracker cannot read, or cannot read in time, is
 * the one that fails, and the runs beside it are read (A11-359). A single run's failure is its own.
 */
async function askEach(ctx: PoolContext, keys: readonly string[]): Promise<BlockerAnswer[]> {
  const together = await askBlockers(ctx, keys);
  if (keys.length < 2 || together.every((answer) => !("failure" in answer))) return together;
  return (await Promise.all(keys.map((key) => askBlockers(ctx, [key])))).flat();
}

/**
 * The project summaries the tracker gives for `keys`, or undefined when it cannot say within `ctx.readMs`: the repositories then come from the ones the runs have, or the summaries the tickets were queued with, and the
 * failure is logged. A failed summary read never stops a start, as it is not a blocker, so a run is not held back by it (A11-116).
 */
async function summariesOf(ctx: PoolContext, keys: readonly string[]): Promise<ReadonlyMap<string, string | null> | undefined> {
  const { source } = ctx;
  if (source.projectSummaries === undefined) return undefined;
  const ask = source.projectSummaries.bind(source);
  try {
    return await withinTime(ctx.readMs, "the tracker's read of the projects", ask(keys));
  } catch (err) {
    log(`the tracker could not say which projects the queued tickets are in: ${messageOf(err)}`);
    return undefined;
  }
}

/** Whether a blocker's branch is to be read: it has one, and the blocker is not done, canceled or a duplicate (`readHeads`). PURE. */
const branchToRead = (blocker: Blocker): blocker is Blocker & Readonly<{ branch: string }> => blocker.branch !== undefined && !SETTLED.has(blocker.state);

/** The summary a run's project names: the tracker's now, or, where the source cannot say, the one the ticket was queued with. A project the tracker gives none has none. PURE. */
const summaryOf = (summaries: ReadonlyMap<string, string | null> | undefined, entry: Entry | undefined, key: string): string | null | undefined =>
  summaries === undefined ? entry?.ticket.projectSummary : summaries.get(key) ?? null;

/** Whether a queued run among `keys` has a blocker whose branch is to be read (`readHeads`). PURE. */
const isReadable = (entry: Entry, keys: readonly string[]): boolean => entry.phase === "queued" && keys.includes(entry.ticket.key) && (entry.blockers ?? []).some(branchToRead);

/** The repository each of `keys`' projects names, among `clones`, by key (`project-repo.ts`), read from the summaries the tracker gave or each ticket's own. PURE. */
function projectRepos(entries: readonly Entry[], keys: readonly string[], summaries: ReadonlyMap<string, string | null> | undefined, clones: readonly string[]): Map<string, string | null> {
  return new Map(keys.map((key) => [key, repoOfProject(summaryOf(summaries, entries.find((e) => e.ticket.key === key), key), clones)]));
}

/** Whether any run `isReadable` names has a clone to read in, so the heads are read this pass. */
export function headsToRead(ctx: PoolContext, keys: readonly string[]): boolean {
  const { settings, store } = ctx;
  return store.get().entries.some((entry) => isReadable(entry, keys) && cloneOfRun(settings, entry) !== undefined);
}

/** The clone a run's blockers' branches are read in: the one of its planned or project's repository, when this machine has it (`readHeads`). */
function cloneOfRun(settings: TicketSettings, entry: Entry): string | undefined {
  const repo = repoOf(entry);
  const clone = repo === null ? undefined : settings.clones[repo];
  return clone !== undefined && existsSync(clone) ? clone : undefined;
}

/**
 * Record the commit each stacked blocker's branch is at on the remote of the repository its blocked run works in, as `head` (A11-116): a branch that is not
 * pushed there has none, and is not stackable. Only the blockers a run could stack on are asked: those with a branch that are not completed, canceled or a
 * duplicate. The branches are asked at once, each given `ctx.readMs` (A11-359), so a remote that never answers costs the pass one wait and not one for each. A failed or late `ls-remote` keeps the head the blocker last had
 * and is logged once per pass, so the pass is never thrown out of.
 */
export async function readHeads(ctx: PoolContext, keys: readonly string[]): Promise<void> {
  const { git, settings, store } = ctx;
  let logged = false;
  const reads = store.get().entries.flatMap((entry) => {
    // A repository this machine does not have is no place a branch can be read from, so its blockers carry no head and none of them stacks.
    const clone = cloneOfRun(settings, entry);
    if (!isReadable(entry, keys) || clone === undefined) return [];
    return [{ entry, reads: (entry.blockers ?? []).filter(branchToRead).map(async (blocker) => {
      try {
        return [blocker.key, await withinTime(ctx.readMs, `the remote's read of ${blocker.branch}`, remoteHead(git, clone, blocker.branch))] as const;
      } catch (err) {
        if (!logged) log(`${entry.ticket.key}: the remote could not say where ${blocker.branch} is: ${messageOf(err)}`);
        logged = true;
        return [blocker.key, blocker.head ?? null] as const;
      }
    }) }];
  });
  const heads = new Map<string, Map<string, string>>();
  for (const { entry, reads: read } of reads) {
    const found = new Map<string, string>();
    for (const [blocker, head] of await Promise.all(read)) if (head !== null) found.set(blocker, head);
    heads.set(entry.ticket.key, found);
  }
  update(ctx, (queue) => recordHeads(queue, heads));
}

/** A stacked review round's merge before it starts, when there is nothing to merge in, or none could be made (A11-150). */
const NO_MERGE = { held: null, feedback: null } as const;

/**
 * The run as its round starts on it, when its merge of the blocker's branch conflicted (A11-150): an asked round is given the conflict as its feedback, and a
 * round the board started keeps its own feedback, with the conflict line after it. An approval round keeps its brief as it is: `approvedRound` already has the
 * worker merge a conflicting base first, and the feedback it would take here would replace its instruction to mark the draft ready. PURE.
 */
const withConflict = (entry: Entry, feedback: string): Entry => {
  if (entry.asked === true) return { ...entry, feedback };
  if (entry.feedback === undefined) return entry;
  return { ...entry, feedback: `${entry.feedback}\n${feedback}` };
};

/**
 * Read the paths each of `entries`' plans declares, and record them on the runs, all at once and each as its own read ends, so a plan that is slow to download holds no other. A plan the tracker refuses to give, or does not give
 * within `ctx.readMs` (A11-359, A11-364), or one the board cannot parse, is recorded as that run's failure, with when it is asked again, and said in the log; each other plan is read as it would be: one ticket's plan does not hold the
 * others, since a run whose plan is unread is never started, so a failing one is not started beside a run it may overlap (A11-125). A download that outlives its timeout is not cancelled, and its late files are read by the next try.
 */
export async function readPaths(ctx: PoolContext, entries: readonly Entry[]): Promise<void> {
  const reading = entries.map(({ ticket }) => readPathsOf(ctx, ticket));
  // A machine that names no plan has nothing to download: every read has ended already, so the paths are recorded in the pass that asks.
  if (ctx.settings.plan !== null) await Promise.all(reading);
}

/** Read one ticket's plan and record its paths and stamp, or why it could not be read. Never throws. */
async function readPathsOf(ctx: PoolContext, ticket: Ticket): Promise<void> {
  const retryAt = ctx.now() + READ_RETRY_MS;
  try {
    const files = ctx.settings.plan === null ? [] : await withinTime(ctx.readMs, `the download of ${ticket.key}'s plan`, planFiles(ctx, ticket));
    const declared = pathsIn(files, ctx.settings.plan);
    // The plan's stamp is read with its paths, from the same download: it says which text of the ticket the plan was written against (A11-167).
    const stamp = plannedAgainstIn(files, ctx.settings.plan);
    update(ctx, (queue) => recordPlannedAgainst(recordPaths(queue, new Map([[ticket.key, declared.paths]]), new Map([[ticket.key, declared.stepPaths]])), new Map([[ticket.key, stamp]])));
  } catch (err) {
    const why = messageOf(err).split("\n")[0];
    update(ctx, (queue) => recordPathsFailure(queue, new Map([[ticket.key, why]]), retryAt));
    log(`${ticket.key}: its plan could not be read (${why}); the board asks again at ${retryTime(retryAt)}`);
  }
}

/**
 * What a ticket's plan files declare of the files its work touches: the repository-prefixed paths of their `## Paths` sections, each once, and the paths each step section lists, by step number
 * (A11-175, see `plan-step-sections.ts`). A file that is not a plan, or is too large, declares none. The first plan file to list a step's paths gives them.
 */
function pathsIn(files: readonly string[], plan: string | null): { paths: string[]; stepPaths: Record<string, string[]> } {
  const found = { paths: [] as string[], stepPaths: {} as Record<string, string[]> };
  if (plan === null) return found;
  const pattern = new RegExp(plan);
  for (const file of files) {
    if (!pattern.test(basename(file)) || statSync(file).size > PLAN_FILE_BYTES) continue;
    const text = readFileSync(file, "utf8");
    for (const path of parsePaths(text)) {
      if (!found.paths.includes(path)) found.paths.push(path);
    }
    for (const [step, paths] of Object.entries(stepPathsOf(text))) found.stepPaths[step] ??= paths;
  }
  return found;
}

/** Why a pass starts nothing on purpose (`holding` in the health figures): a restart does not mend either. */
const DRAINING = "an update is draining, so no run starts until it has applied";
const STOPPING = "the instance is stopping, so no run starts";
const PREFLIGHT_FAILING = "a command of tickets.preflight fails, so no run starts";

/** The most queued runs a line says the reason of. */
const WHY_LISTED = 8;

/**
 * Start what there is room for, from what the board knows now (A11-364). It awaits no read of the tracker, the code host or a remote: those are made beside the pass (`pool-start-reads.ts`), and what they last recorded
 * is what a start is decided on. A run whose blockers or plan have never been read, or whose blockers are too old to start on, is held with the reason on the board and takes no slot; every other run starts. Each start is
 * recorded before it begins, so a second tick cannot start it again. A pass that starts nothing says why, once for each reason (A11-359), and keeps the runs it held and why for `/api/health` (A11-363's fill figures).
 */
export async function fill(ctx: PoolContext): Promise<void> {
  const { batches, deps, store } = ctx;
  // A stopping instance starts nothing: it is waiting for the runs that are starting to finish (A11-363).
  if (ctx.fillState.isStopping()) return holdForStop(ctx);
  // One turn first: a pass asked for by code that is still running (a watch that queued a round and asked for a tick) decides after that code has finished, as it did when this awaited the reads.
  await Promise.resolve();
  // The workspaces the watch just asked herdr to close are closed first, so the listing below never reads one that is closing as a leftover or an agent that holds a name (A11-282).
  if (closesOut(ctx)) await closesSettled(ctx);
  // A round or a talk session never starts beside an agent that holds its Claude session or its name (A11-154): one that works holds it back, a leftover is closed.
  const settling = settleSessions(ctx);
  if (settling !== null) await settling;
  // What the overlap hold decides on is brought up to date from the queue alone, and a stack whose base is done is cleared (A11-374).
  followOverlaps(ctx);
  // A batch is planned together only while this machine's planner plans batches: otherwise each of its tickets is planned alone.
  if (!batches) updateEach(ctx, store.get().entries.filter((e) => e.phase === "queued" && e.batch !== undefined && !e.talk), leaveBatch);
  const { load, cores } = (deps.load ?? (() => ({ load: loadavg()[0], cores: availableParallelism() })))();
  const at = ctx.now();
  // The instance may have been told to stop during the waits above (A11-504): the stop counted the runs starting then, so a run this pass recorded now would be cut off by the exit.
  if (ctx.fillState.isStopping()) return holdForStop(ctx);
  noteFillHeld(ctx, heldRuns(store.get(), at));
  // A breaking update that is draining (A11-169) starts nothing: no run, no round, no talk session, no publish run and no new-ticket run, until the update has applied and the record is gone.
  if (isDraining(ctx)) {
    // The pass did what a draining board does, which is start nothing: it is a completed pass that ended early on purpose, so a drain that lasts is not a stalled board (A11-363).
    noteFillHolding(ctx, DRAINING);
    noteFillCompleted(ctx);
    noteFillEarly(ctx, DRAINING);
    return saidWhyIdle(ctx, "an update is draining, so nothing starts until it has applied");
  }
  const starts = nextStarts(store.get(), load, cores, at);
  // A pass that starts nothing because the board holds on purpose says so in `holding` (A11-472): the figures then read nothing startable, as this pass decided, and not what a fresh load sample between passes would.
  // A pass that would start runs ends any other hold before it asks the preflight, so the figures never show an ended hold while it is asked; a failing preflight's own hold stands until the answer, so a hold that
  // lasts keeps when it began (A11-473).
  noteFillHolding(ctx, starts.length === 0 ? deliberateHold(store.get(), load, cores, at) : ctx.fillState.holdReason() === PREFLIGHT_FAILING ? PREFLIGHT_FAILING : null);
  // A host's own condition for starting work (`tickets.preflight`): while one fails, no ticket run starts and every queued one stays Queued, with the reason on the board.
  // Publishing and the new-ticket writer need none of it, so they go on.
  const held = starts.length === 0 || ctx.settings.preflight.length === 0 ? null : await preflightHold(ctx);
  if (starts.length > 0) noteFillHolding(ctx, held === null ? null : PREFLIGHT_FAILING);
  saidWhyIdle(ctx, starts.length === 0 ? whyNothingStarts(store.get(), load, cores, at) : held === null ? null : `${held}, so no ticket run starts`);
  // Each start below follows a wait (the preflight, the runs opening, the publish run), so each asks again whether the instance is stopping, and a stop that came during one starts nothing after it (A11-504).
  if (held === null && !ctx.fillState.isStopping()) {
    recordStacks(ctx, starts);
    await openChosen(ctx, starts);
  }
  if (!ctx.fillState.isStopping() && publishStarts(store.get())) await startPublish(ctx);
  if (!ctx.fillState.isStopping() && writerToStart(store.get(), at) !== undefined) await startWriter(ctx);
  noteFillCompleted(ctx);
}

/**
 * Why the board holds every queued run on purpose, or null: the queue is paused, the host is loaded past its cores, or the Claude allowance is spent until its reset (A11-434). A restart mends none of these, so `fill()`
 * records it in `holding` and the watchdog does not restart for `no-start` while it stands (A11-472). Null, like {@link whyNothingStarts}, when no run is queued or every slot is held. The load is left out of the text,
 * so a hold that lasts reads the same on every pass. PURE.
 */
export function deliberateHold(queue: Queue, load: number, cores: number, now: number): string | null {
  const queued = queuedWithFreeSlots(queue);
  if (queued.length === 0) return null;
  if (queue.paused) return `${queued.length} queued, and the queue is paused`;
  if (load > cores) return `${queued.length} queued, and the host's load is past its ${cores} cores`;
  if (allowanceHolds(queue, now)) return `${queued.length} queued, and the Claude allowance is spent until ${new Date(queue.allowance?.until ?? now).toISOString()}`;
  return null;
}

/** The queued runs, or none when every slot is held: a full board starts nothing and says nothing. PURE. */
function queuedWithFreeSlots(queue: Queue): Entry[] {
  return queue.max - slotsHeld(queue) <= 0 ? [] : queue.entries.filter((entry) => entry.phase === "queued");
}

/**
 * Why no queued run starts now, or null when there is nothing the pass can explain: no run is queued, or every slot is held (a full board starts nothing and says nothing). The queue is paused, the host is loaded past its
 * cores, the Claude allowance is spent until its reset (A11-434), or each queued run is held, with the reason the board shows on its card (`now` is the pool's clock, which the age of what was read is judged by, A11-364). The reasons leave out the time a retry is at, so a read that
 * keeps failing is said once. PURE.
 */
export function whyNothingStarts(queue: Queue, load: number, cores: number, now: number): string | null {
  const queued = queuedWithFreeSlots(queue);
  if (queued.length === 0) return null;
  const deliberate = deliberateHold(queue, load, cores, now);
  if (deliberate !== null) return deliberate;
  const held = queued.map((entry) => `${entry.ticket.key} (${heldNote(entry, queue.entries, now)})`);
  return `${queued.length} queued with free slots, and none starts: ${held.slice(0, WHY_LISTED).join("; ")}${held.length > WHY_LISTED ? `; and ${held.length - WHY_LISTED} more` : ""}`;
}

/** What holds a queued run now, as the board says it: its blockers or plan not read (or read too long ago), or the wait its card shows. PURE. */
function heldNote(entry: Entry, entries: readonly Entry[], now: number): string {
  return startReadHold(entry, now, SAID_ONCE) ?? waitNote(entry, entries) ?? (entry.talk === true ? null : stepPausedLine(entry)) ?? "nothing holds it";
}

/** Say why `fill` starts nothing, when it is not what it said last (`ctx.idleSaid`). `null` is a pass that has no reason to give, and makes the next reason new. */
function saidWhyIdle(ctx: PoolContext, reason: string | null): void {
  if (ctx.idleSaid.isRepeat(reason)) return;
  ctx.idleSaid.keep(reason);
  if (reason !== null) log(`fill: ${reason}`);
}

/**
 * Why the host's preflight holds the starts, or null when it passes. It is asked within `ctx.readMs`: a check that throws or does not answer holds the starts as a failed one does (A11-359). The reason is `fill`'s to say, once
 * (`saidWhyIdle`), so a gate that keeps failing is not logged on every pass.
 */
async function preflightHold(ctx: PoolContext): Promise<string | null> {
  try {
    const result = await withinTime(ctx.readMs, "the host's preflight", ctx.gate.check());
    return result.ok ? null : `the host's preflight ${result.name} does not pass (${result.reason})`;
  } catch (err) {
    return `the host's preflight could not be asked (${messageOf(err)})`;
  }
}

/** A pass of a stopping instance: it starts nothing, and is a completed pass that ended early on purpose, saying why (A11-363). */
function holdForStop(ctx: PoolContext): void {
  noteFillHolding(ctx, STOPPING);
  noteFillCompleted(ctx);
  noteFillEarly(ctx, STOPPING);
}

/**
 * Open every run a pass chose ({@link nextStarts}), side by side (A11-442), and wait until each has opened or failed. A batch's tickets open as its one run, and a batch's talk sessions as their one session. Stacked review
 * rounds open one after another ({@link mergesBaseFirst}), beside the rest.
 */
async function openChosen(ctx: PoolContext, starts: readonly Entry[]): Promise<void> {
  const { removing, rebasing, store } = ctx;
  const begun = new Set<string>();
  const opening: Promise<void>[] = [];
  // Stacked review rounds fetch and merge their base in clones they may share before they open, so they keep starting one after another, beside the rest.
  let rounds: Promise<void> = Promise.resolve();
  for (const entry of starts) {
    // A talk session resumes a finished run's own session where it ran: no brief is written, and no plan or worktree is touched. A batch's tickets share that session: one pane (A11-171).
    if (entry.talk) {
      if (begun.has(entry.ticket.key)) continue;
      // Every queued talk session of the batch starts with the one that is let start: the run is one, in one slot, and a member left behind would open a second pane.
      const together = entry.batch === undefined ? [entry] : store.get().entries.filter((e) => e.batch === entry.batch && e.talk === true && e.phase === "queued");
      for (const member of together) begun.add(member.ticket.key);
      opening.push(startTalk(ctx, together));
      continue;
    }
    if (begun.has(entry.ticket.key) || removing.has(entry.ticket.key) || rebasing.has(entry.ticket.key)) continue;
    const batch = entry.batch === undefined ? [entry] : starts.filter((e) => e.batch === entry.batch && !e.talk);
    for (const member of batch) begun.add(member.ticket.key);
    // A chained round starts after the rounds before it have opened, so it asks again whether the instance is stopping (A11-504).
    if (mergesBaseFirst(entry)) rounds = rounds.then(() => (ctx.fillState.isStopping() ? undefined : startOne(ctx, entry)));
    else opening.push(batch.length > 1 ? startBatch(ctx, batch) : startOne(ctx, entry));
  }
  await allStarted([...opening, rounds]);
}

/**
 * Wait for every start a pass chose, opened side by side (A11-442): a planned epic's independent tickets start at once, and the third does not wait for the first two to read the tracker, open their panes and settle.
 * Who starts was decided before any opened ({@link nextStarts}, overlap and slots included), so opening them together changes no choice. Each start records its own failure on its run; one that throws anyway is
 * thrown on once every other start has ended, so the pass never ends with a start still under way.
 */
async function allStarted(opening: readonly Promise<void>[]): Promise<void> {
  const thrown = (await Promise.allSettled(opening)).flatMap((result) => (result.status === "rejected" ? [result.reason as unknown] : []));
  for (const later of thrown.slice(1)) log(`a start of this pass failed beside another (${messageOf(later)})`);
  if (thrown.length > 0) throw thrown[0];
}

/**
 * Whether a queued run merges its stacked base into its branch before it opens ({@link mergeBeforeRound}): a review round on a stack. Its `git fetch` and merge run in a clone another such round may share, where two at
 * once can fail on the remote branch's lock, so these start one after another as before A11-442. PURE.
 */
const mergesBaseFirst = (entry: Entry): boolean => entry.review !== undefined && entry.stackBase !== undefined;

/** Where a run starts (A11-219): this instance's name and this machine's host name. Over an SSH connection the page reads the remote instance's own queue, so the instance there is the remote's. */
const workerOf = ({ settings }: PoolContext): RunWorker => ({ instance: settings.instance, host: hostname() });

/**
 * Open a finished run's saved session in a new pane, for a person to talk to its agent. The outcome it ended on is marked stale, as when a person answers a
 * parked run, so the stop hook asks for a new one. A batch's tickets share the one session, so their talk sessions start together, in one pane (A11-171): `members` are
 * them, and the first leads. A session that cannot start puts the finished runs back on the board as they were, and says why in the log.
 */
async function startTalk(ctx: PoolContext, members: readonly Entry[]): Promise<void> {
  const { now } = ctx;
  const [entry] = members;
  const { key } = entry.ticket;
  const keys = members.map(({ ticket }) => ticket.key);
  updateEach(ctx, members, (queue, member) => markStarting(queue, member, now(), workerOf(ctx)));
  noteRunStarted(ctx);
  try {
    recordPlan(ctx, keys);
    const place = runPlace(ctx, entry);
    const resume = talkSession(ctx, entry);
    if (resume === undefined) throw new Error(`${key} has no saved session to resume`);
    // The session resumes the run's own settings, which name its pinned version folder. A finished run holds no folder (A11-169), so one pruned since has its hooks written again, naming this instance's.
    if (entry.toolRoot !== undefined && !existsSync(entry.toolRoot)) {
      await writeRunFiles(ctx, entry, place.folder, place.dir);
      update(ctx, (queue) => recordToolPin(queue, keys, toolPinOf(ctx)));
    }
    const outcome = join(place.dir, OUTCOME_FILE);
    if (existsSync(outcome)) markOutcomeStale(place.dir, statSync(outcome).mtimeMs);
    rmSync(join(place.dir, STOP_COUNT_FILE), { force: true });
    if (await openRun(ctx, entry, place.folder, place.dir, resume, members)) await settleStart(ctx, place);
  } catch (err) {
    // A failure after the pane opened leaves a run that is live: only one still starting goes back, and its outcome mark is taken off with it.
    if (phaseOf(ctx, key) !== "starting") return log(`${key}: the talk session failed after it started (${messageOf(err)})`);
    const { dir } = runPlace(ctx, entry);
    rmSync(join(dir, STALE_OUTCOME_FILE), { force: true });
    log(`${keys.join(", ")}: the talk session could not start (${messageOf(err)}), so the run is back on the board as it was`);
    updateEach(ctx, members.filter(({ ticket }) => phaseOf(ctx, ticket.key) === "starting"), talkFailed);
  }
}

/**
 * Open the run's workspace and start its agent there, and record the run as running: every one of `members`, the tickets that share the one pane (`entry` alone, unless it is
 * a batch's talk session). False when a person stopped it while it started.
 */
async function openRun(ctx: PoolContext, entry: Entry, folder: string, dir: string, resume?: string, members: readonly Entry[] = [entry]): Promise<boolean> {
  const { workspace, pane } = await start(ctx, entry, folder, dir, resume);
  if (stoppedWhileStarting(ctx, entry.ticket.key, workspace)) return false;
  updateEach(ctx, members, (queue, key) => markRunning(queue, key, workspace, pane));
  // The one line that says a run started (A11-478): `board_log`'s `start` kind reads it, and every work, planning, review and batch run is marked running here.
  log(`start: ${members.map(({ ticket }) => ticket.key).join(", ")} started in ${workspace}`);
  return true;
}

/**
 * Open the workspace and start Claude in it. Returns the workspace and its pane, or throws with herdr's reason after closing anything it opened. `first` is the prompt Claude starts with when the run's own first
 * prompt is not the one: the resume prompt of a run started again where it was (A11-279).
 */
export async function start(ctx: PoolContext, entry: Entry, folder: string, dir: string, resume?: string, first?: string): Promise<{ workspace: string; pane: string }> {
  const runId = entry.batch ?? entry.ticket.key;
  // The worker's shell carries its ticket, its branch and the host file, which `ticket:worktree` reads. A batch's run has no one ticket, and makes no worktree.
  const env = withRunTmpMade(ctx, runEnvOf(ctx, entry), runId);
  const { model, effort } = runChoice(ctx, entry);
  const cause = entry.asked ? "asked" : entry.feedback !== undefined ? "feedback" : entry.decisions ? "decisions" : "approved";
  const prompt = first ?? (entry.talk ? talkPrompt(dir) : entry.review === undefined ? firstPrompt(dir) : reviewPrompt(dir, cause));
  return startAgent(ctx, { ...runPlace(ctx, entry), folder, dir }, env, [prompt, ...workerFlags({ name: runId, model, effort, addDirs: [dir], resume })], runId);
}

/**
 * Open a workspace named `place.name` in `place.folder`, with `env` in its shell, and start Claude in it with `tail` after the command. Returns
 * the workspace and its pane, or throws with herdr's reason, naming `what`, after closing anything it opened. The folder and `place.dir`, the one `--add-dir` names, must be
 * trusted in Claude Code's config first ({@link pretrust}): when they are not, it throws before opening anything.
 */
async function startAgent(ctx: PoolContext, place: RunPlace, env: Record<string, string>, tail: readonly string[], what: string): Promise<{ workspace: string; pane: string }> {
  const { session, startedHere } = ctx;
  pretrust(ctx, place, what);
  // A run queued again at once opens its workspace after the close of the one it replaces, as when that close held the loop (A11-282).
  if (closesOut(ctx)) await closesSettled(ctx);
  const run = readRunner(ctx);
  const opened = await openPaneAsync(run, place.name, env, place.folder, { ...session, tmpBase: ctx.runTmpBase });
  if ("refusal" in opened) throw new Error(opened.refusal, { cause: opened.cause });
  try {
    await startOnceShellReady(ctx, agentStartArgs(place.name, "claude", opened.pane, [...tail], session));
  } catch (err) {
    // A start can outlast its timeout and still succeed: ask the listing before calling it a failure.
    const listed = (await readAgentsAsync(run, session))?.find((agent) => agent.label === place.name);
    if (listed === undefined || listed.status === "unknown") {
      // herdr's failure is the cause, so the one rule classes the crash by it (A11-436): a herdr that never answered is transient, and the board starts the run again by itself.
      throw new Error(`herdr could not start Claude for ${what} (${herdrRefusal(err)})${await closedNoteAsync(run, opened.workspace, session)}`, { cause: err });
    }
  }
  startedHere.add(place.name);
  ctx.envLost.delete(place.name);
  return { workspace: opened.workspace, pane: opened.pane };
}

/** Run herdr's `agent start` for `args`, trying again while herdr says the pane's shell is not ready, and throw whatever else it refuses with. */
async function startOnceShellReady(ctx: PoolContext, args: string[]): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await ctx.herdrAsync(args, START_TIMEOUT_MS);
      return;
    } catch (err) {
      if (!paneShellNotReady(err) || attempt >= SHELL_TRIES) throw err;
      await ctx.wait(SHELL_TRY_MS);
    }
  }
}

/** Did herdr refuse because the pane's shell is not ready yet? PURE. */
export function paneShellNotReady(err: unknown): boolean {
  const stderr = (err as { stderr?: unknown } | null)?.stderr;
  return (typeof stderr === "string" || Buffer.isBuffer(stderr)) && String(stderr).includes('"agent_pane_busy"');
}

/**
 * Make sure Claude Code's config trusts the run's folders (A11-468, A11-511): since 2.1.326 `--add-dir` asks about a directory with no record, even with permissions bypassed, and nobody answers
 * an unattended run. The board's roots are re-asserted and the config read back (`ensureTrusted`). When the folders are still not trusted, or the config cannot be written, this is said and
 * thrown before any workspace is opened: Claude is never launched into a dialog nobody will answer, and the run fails to start like any refused start.
 */
function pretrust(ctx: PoolContext, place: RunPlace, what: string): void {
  try {
    ctx.trustDirs([place.folder, place.dir]);
  } catch (err) {
    log(`${what}: ${refusedStart(err)}`);
    throw new Error(refusedStart(err), { cause: err });
  }
}

/** What a start refused for a failed pre-trust says, with `err`, the failure. PURE. */
const refusedStart = (err: unknown): string => `Claude was not started: ${messageOf(err)} (A11-511)`;

/**
 * Whether the run `key` is in was stopped while it was starting. The stop is the person's last word, so the workspace its start raced is closed
 * and the run stays stopped.
 */
function stoppedWhileStarting(ctx: PoolContext, key: string, workspace: string): boolean {
  if (phaseOf(ctx, key) === "starting") return false;
  closeWorkspaceLater(ctx, workspace);
  return true;
}

/** Record the numbered steps of the plan each of `keys` starts with, read from the plan files the run was queued with, before its brief is written (A11-219). A planning run has no plan yet and records none. Throws when a plan file cannot be read, so the run does not start as if it had no plan. */
function recordPlan(ctx: PoolContext, keys: readonly string[]): void {
  for (const key of keys) {
    const steps = plannedStepsOf(ctx, key);
    update(ctx, (queue) => recordPlannedSteps(queue, key, steps));
  }
}

/**
 * Just after a start, answer the start dialogs as they appear, rather than one per tick: a few short waits, then the tick takes over. The pane is the one just opened, which herdr lists under the run's label: a pane
 * the entry held before this start is not it.
 */
export async function settleStart(ctx: PoolContext, started: RunPlace): Promise<void> {
  const { session, startedHere, wait } = ctx;
  const place = withoutKeys(started, "pane");
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await wait(1500);
    const status = (await readAgentsAsync(readRunner(ctx), session))?.find((agent) => agent.label === place.name)?.status;
    if (status === "working" || status === "idle" || status === "done") {
      startedHere.delete(place.name);
      return;
    }
    await answerStartDialog(ctx, place);
  }
}

/** Answer a start dialog on this run's pane, if one is showing and the run has answers left. True when it answered. The agent is reached by its pane, never its name (A11-279). */
export async function answerStartDialog(ctx: PoolContext, place: RunPlace): Promise<boolean> {
  const { name } = place;
  const answering = dialogsBeingAnswered.get(ctx) ?? new Set<string>();
  dialogsBeingAnswered.set(ctx, answering);
  // One answer at a time for a run: the settling after a start and the watch can both reach its dialog, and the pane is read and the keys sent without holding the loop (A11-282).
  if (answering.has(name)) return false;
  answering.add(name);
  try {
    return await answerOnce(ctx, place);
  } finally {
    answering.delete(name);
  }
}

async function answerOnce(ctx: PoolContext, place: RunPlace): Promise<boolean> {
  const { answered, herdrCall, settings, startedHere } = ctx;
  const { name, folder } = place;
  if (!startedHere.has(name)) return false;
  const count = answered.get(name) ?? 0;
  if (count >= MAX_DIALOG_ANSWERS) return false;
  let screen: string;
  let target: string;
  try {
    target = await agentTargetAsync(ctx, place);
    screen = await herdrCall(["--session", settings.herdrSession, "agent", "read", target, "--source", "visible"], START_READ_MS);
  } catch {
    return false;
  }
  if (!isStartDialog(screen, folder)) return false;
  // The pane was read without holding the loop (A11-282), so the settling after a start and the watch can both have read this dialog: only the one that still finds the count it started from answers.
  if ((answered.get(name) ?? 0) !== count) return false;
  answered.set(name, count + 1);
  try {
    await herdrCall(["--session", settings.herdrSession, "agent", "send-keys", target, "down", "enter"], START_READ_MS);
  } catch (err) {
    answered.set(name, count);
    throw err;
  }
  return true;
}

/** Is the pane showing one of {@link START_DIALOGS} for `worktree`? A trust dialog must name the worktree, which a pane may wrap across lines. PURE. */
export function isStartDialog(screen: string, worktree: string): boolean {
  return START_DIALOGS.some(({ heading, ownFolder }) => screen.includes(heading) && (!ownFolder || squash(screen).includes(squash(worktree))));
}

/** Whether a run has a talk session that is queued, starting or running, or parked: waiting for the person in its terminal. */
const hasTalkSession = (entry: Entry): boolean => entry.talk === true && (entry.phase !== "finished" || isParked(entry));

/**
 * A person asks to talk to a run's agent. Nothing changes, and nothing is refused, when the run already has a talk session that is queued, starting, running or parked,
 * or another ticket of its batch has (a batch is one run, with one session and one pane): the second press finds the first (A11-171). Otherwise it is refused, naming why,
 * when there is no session to resume, and while a review round of the run is queued or running, since the round and the talk session would share the run's Claude
 * session (A11-154). Else the session is queued, and starts on the next pass.
 */
export function talkTo(ctx: PoolContext, key: string): void {
  const { now, store } = ctx;
  const entry = store.get().entries.find((e) => e.ticket.key === key);
  const sharing = entry === undefined ? [] : entry.batch === undefined ? [entry] : store.get().entries.filter((e) => e.batch === entry.batch);
  if (sharing.some(hasTalkSession)) return;
  if (entry?.review !== undefined && entry.talk !== true && entry.phase !== "finished") throw new Error(`${key} has a review round ${entry.phase === "queued" ? "queued" : "running"}: talk to it once the round has ended, as the round and a talk session would share one session`);
  if (entry === undefined || entry.phase !== "finished") throw new Error(`${key} has no finished run to talk to`);
  if (talkSession(ctx, entry) === undefined) throw new Error(`${key} has no saved session to resume: its transcript is gone`);
  update(ctx, (queue) => talk(queue, key, now()));
}

/** Start one run for one ticket, the rest of its batch, if it had one, being started already or waiting on a blocker. */
async function startOne(ctx: PoolContext, queued: Entry): Promise<void> {
  const { now } = ctx;
  // The sweep is merging this run's branch in its worktree: the run waits, still queued, for a later tick (A11-150).
  if (ctx.rebasing.has(queued.ticket.key)) return;
  if (queued.batch !== undefined) update(ctx, (queue) => leaveBatch(queue, queued.ticket.key));
  const entry = withoutKeys(queued, "batch");
  // The copy of agent-org this start writes its hooks and commands for is recorded as the start is, before any file names it (A11-169).
  update(ctx, (queue) => recordToolPin(markStarting(queue, entry.ticket.key, now(), workerOf(ctx)), [entry.ticket.key], toolPinOf(ctx)));
  noteRunStarted(ctx);
  try {
    if (!isPlanning(ctx, entry)) recordPlan(ctx, [entry.ticket.key]);
    // The planner's round for a wait cycle plans no ticket, so a plan its ticket already has does not end it (A11-497).
    if (isPlanning(ctx, entry) && entry.cycleRound === undefined && await planReached(ctx, entry.ticket)) {
      // A plan reached the ticket since it was queued, such as one a person attached or an earlier attempt left: it is worked from that.
      update(ctx, (queue) => planDone(queue, entry.ticket.key, { unattended: false, now: now() }));
      return;
    }
    // A work run no longer waits for a person to settle an open decision (A11-257): its planner settled it, and a worker decides the rest. A review round may wait on its stacked base instead. Only a work run
    // reads the tracker here, so a planning run or a review round starts as it did before.
    const isWork = !isPlanning(ctx, entry) && entry.review === undefined;
    const fresh = isWork ? await current(ctx, entry.ticket) : undefined;
    // A work run whose plan was stamped with a description the ticket no longer has, or that a blocker's findings reached after the plan was written, plans again before it starts (A11-167).
    const queuedRun = fresh !== undefined ? await replanStale(ctx, entry, fresh) : entry;
    const merge = queuedRun.review !== undefined && queuedRun.stackBase !== undefined ? await mergeBeforeRound(ctx, queuedRun) : NO_MERGE;
    const blocked = merge.held;
    const feedback = blocked === null ? merge.feedback : heldMergeOnce(ctx, queuedRun, blocked);
    if (blocked !== null && feedback === null) {
      update(ctx, (queue) => finish(queue, entry.ticket.key, { kind: "needs-human", reason: blocked }, now()));
      return;
    }
    const round = feedback === null ? queuedRun : withConflict(queuedRun, feedback);
    const { folder, dir, resume } = await prepare(ctx, round);
    if (!(await openRun(ctx, round, folder, dir, resume))) return;
    await takeTicket(ctx, queuedRun);
    await settleStart(ctx, runPlace(ctx, queuedRun));
  } catch (err) {
    endCrashed(ctx, [entry.ticket.key], err);
  }
}

/** Whether the round `entry` would carry a note of the held merge: a worker's round with feedback of its own, or one a person asked for. An approval round keeps its brief as it is, and a planner's round changes no code. PURE. */
const carriesMergeNote = (entry: Entry): boolean => withConflict(entry, "") !== entry && !isCapPlanner(entry) && entry.standoff?.stage !== "planner";

/**
 * A stacked review round `entry` whose blocker branch the board could not merge, for a reason other than a conflict, starts anyway, once (A11-490): the fallback is recorded as taken on the pool's queue (`ctx`), and the
 * round's feedback says the board's merge failed, why (`held`), and the command that makes it. Null once the fallback is spent: the run then parks as it did.
 */
function heldMergeOnce(ctx: PoolContext, entry: Entry, held: string): string | null {
  const base = entry.stackBase;
  if (base === undefined || !fallbackLeft(entry, "blocker-merge") || !carriesMergeNote(entry)) return null;
  update(ctx, (queue) => replace(queue, entry.ticket.key, (each) => withFallback(each, "blocker-merge")));
  log(`${entry.ticket.key}: ${held}, so its round starts anyway, once, with the merge left to its worker, instead of parking it for a person`);
  return `The board could not merge ${base.key}'s branch into yours before this round: ${held}. Merge it first in \`${base.repo}\` with \`${mergeCommand(base.branch)}\`, resolve what it reports and push, then answer the rest of this round.`;
}

/**
 * Merge a stacked review round's blocker branch in before it starts, so the round begins on the merged branch (A11-116, A11-150). Returns why the run cannot
 * start on it, and, when the merge conflicted, the feedback the round starts with: the conflict lines, so that the round merges the base in first. A merge that
 * fails for another reason is `held`: its round starts once with the merge left to the worker ({@link heldMergeOnce}, A11-490), and after that ends the run needing a person's look.
 */
async function mergeBeforeRound(ctx: PoolContext, entry: Entry): Promise<{ held: string | null; feedback: string | null }> {
  const { git, now, settings, store } = ctx;
  const key = entry.ticket.key;
  const record = entry.stackBase;
  const clone = record === undefined ? undefined : settings.clones[record.repo];
  if (record === undefined || clone === undefined) return NO_MERGE;
  // The lock is taken before the first await, in the same turn as the sweep's check (`rebaseOneStack`), so no merge runs in this worktree beside this one.
  ctx.rebasing.add(key);
  try {
    const head = await remoteHead(git, clone, record.branch);
    if (head === null || head === record.sha) return NO_MERGE;
    const result = await mergeBaseIn({ git, worktree: worktreePath(settings.worktreeRoot, key, record.repo), own: entry.ticket.branch, base: record });
    update(ctx, (queue) => recordStackBase(queue, key, afterMerge(stackBaseIn(queue, key, record), head, result, now())));
    if (result.ok) return NO_MERGE;
    if (result.conflict === undefined) return { held: `Merging ${record.key} into the branch ${result.reason}`, feedback: null };
    const pulls = openPulls(store.get().entries.find((e) => e.ticket.key === key) ?? entry);
    return { held: null, feedback: conflictFeedback(pulls.filter((pr) => pr.repo === record.repo).map((pr) => pr.url), record, { files: result.conflict, generated: generatedOf(ctx, record.repo) }) };
  } finally {
    ctx.rebasing.delete(key);
  }
}

/**
 * What a run does in the tracker once its agent is open: a work run puts the ticket back first when the tracker's integration completed it between plan steps, then moves it to the working state, and a
 * work or planning run claims it for this instance. A review round moves nothing it has not moved and claims nothing, and a talk session does neither. Every step is idempotent, so a run adopted after a
 * restart (A11-240) takes the steps its start was cut short of.
 */
export async function takeTicket(ctx: PoolContext, run: Entry): Promise<void> {
  if (!isPlanning(ctx, run)) {
    // A later step may be queued before the tracker's integration completes the ticket on the merge of the step before it (A11-178): put back first, so the move below finds it started.
    if (run.review === undefined && (run.steps ?? []).length > 0) await undoEarlyCompletion(ctx, run);
    moveTicketToWorkingState(ctx, run.ticket.key);
  }
  if (run.review === undefined && run.talk !== true) claimTicket(ctx, run.ticket.key);
}

/**
 * Start one planning run for the tickets of a batch that are ready, in queue order. A ticket whose plan reached it since it was queued is
 * worked from that plan, and leaves the batch. Fewer than two left are each planned alone. A start that fails, such as a tracker that cannot
 * be read for one ticket, crashes every ticket of the batch, and a retry plans each one alone.
 */
async function startBatch(ctx: PoolContext, batch: readonly Entry[]): Promise<void> {
  const { now } = ctx;
  updateEach(ctx, batch, (queue, key) => recordToolPin(markStarting(queue, key, now(), workerOf(ctx)), [key], toolPinOf(ctx)));
  noteRunStarted(ctx);
  try {
    const members: Entry[] = [];
    for (const entry of batch) {
      if (await planReached(ctx, entry.ticket)) update(ctx, (queue) => planDone(queue, entry.ticket.key, { unattended: false, now: now() }));
      else members.push(entry);
    }
    if (members.length < 2) {
      for (const member of members) await startOne(ctx, member);
      return;
    }
    const [lead] = members;
    const { folder, dir } = await prepareBatch(ctx, members);
    const { workspace, pane } = await start(ctx, lead, folder, dir);
    // A stop of any ticket while it was starting stopped the whole batch.
    if (stoppedWhileStarting(ctx, lead.ticket.key, workspace)) return;
    updateEach(ctx, members, (queue, key) => markRunning(queue, key, workspace, pane));
    for (const member of members) claimTicket(ctx, member.ticket.key);
    await settleStart(ctx, runPlace(ctx, lead));
  } catch (err) {
    endCrashed(ctx, batch.filter(({ ticket }) => phaseOf(ctx, ticket.key) === "starting").map(({ ticket }) => ticket.key), err);
  }
}

/**
 * Ask the tracker to put back a ticket its own integration completed while the run's work was partial (A11-178), and record what it said. The integration completes a ticket on the merge of a pull request whose
 * body carries a closing word beside the ticket's key, whatever the rest of the body declares. The tracker moves such a ticket back and posts the comment ({@link earlyCompletionComment}) naming the merged pull
 * requests and what remains, and the run reads the tracker's state again on the next sweep, so its next step is queued like that of any partial run. A ticket a person completed is left alone, and the run reads
 * Completed. A refusal, a tracker that cannot undo a completion, and a completion it cannot attribute are recorded on the run, which the card flags, and the next sweep asks again. Never throws.
 * A run that has not finished reads no Completed from the tracker, so for it only the move back is recorded: a person's completion, or a failure, is the sweep's to find when the run finishes.
 */
export async function undoEarlyCompletion(ctx: PoolContext, entry: Entry): Promise<void> {
  const { source } = ctx;
  const key = entry.ticket.key;
  const undo = source.undoAutomaticCompletion?.bind(source);
  if (undo === undefined) {
    if (entry.phase === "finished") update(ctx, (queue) => recordReopenFailure(queue, key, "the tracker cannot put a ticket back"));
    return;
  }
  try {
    const { reopened, by, note } = await undo(key, earlyCompletionComment(entry));
    if (reopened !== null) log(`${key}: the tracker's integration completed it while its work was partial; moved it back to ${reopened.from}`);
    if (reopened !== null || by === "none") update(ctx, (queue) => recordReopened(queue, key));
    else if (entry.phase !== "finished") return;
    else if (by === "person") update(ctx, (queue) => recordCompletedByPerson(queue, key));
    else update(ctx, (queue) => recordReopenFailure(queue, key, note ?? "the tracker did not say why"));
  } catch (err) {
    if (entry.phase === "finished") update(ctx, (queue) => recordReopenFailure(queue, key, messageOf(err)));
    else log(`${key}: the tracker could not be asked whether its integration completed it: ${messageOf(err)}`);
  }
}

const START_WRITE_WAITS_MS = ATTACH_WAITS_MS.slice(0, 2);

/**
 * Tell the tracker a worker has started on the ticket, by moving it to this machine's working state, and keep the state it moved it out of on
 * the run, so the board can put it back. Nothing waits on the move and nothing turns on it, so a failure is written to the board's log rather
 * than stopping the run. The move is kept in `pendingMoves` until it has resolved, so a restore that comes first waits for it.
 */
function moveTicketToWorkingState(ctx: PoolContext, key: string): void {
  const { pendingMoves, settings, source } = ctx;
  const { workingState } = settings;
  const move = source.moveToWorkingState?.bind(source);
  if (workingState === null || move === undefined) return;
  // Started inside a promise, so even a source that throws before it answers cannot reach the run.
  const pending: Promise<void> = Promise.resolve().then(() => bestEffort(ctx, () => move(key, workingState)))
    .then(({ moved, note }) => {
      if (moved !== null) update(ctx, (queue) => recordMove(queue, key, moved));
      if (note !== null) log(note);
    }, (err) => log(`${key} could not be moved to ${workingState}: ${messageOf(err)}`));
  pendingMoves.set(key, pending);
  void pending.then(() => { if (pendingMoves.get(key) === pending) pendingMoves.delete(key); });
}

/**
 * A tracker write a run makes as it starts, which nothing waits on and nothing turns on (A11-345): a failure of the network or a 5xx is tried again after the first two waits of a plan attach ({@link ATTACH_WAITS_MS}: 5 s and 30 s, so a move that
 * keeps failing holds a restore of the ticket's state no longer than that), and the write that still fails throws to the caller, which writes it to the board's log. The run itself never waits on it and never crashes on it.
 */
async function bestEffort<T>(ctx: PoolContext, write: () => Promise<T>): Promise<T> {
  for (let tried = 0; ; tried += 1) {
    try {
      return await write();
    } catch (err) {
      if (!isTransient(err) || tried >= START_WRITE_WAITS_MS.length) throw err;
      log(`a tracker write at a run's start failed (${messageOf(err)}); trying again in ${START_WRITE_WAITS_MS[tried] / MS_PER_SECOND} s`);
      await ctx.wait(START_WRITE_WAITS_MS[tried]);
    }
  }
}

/**
 * Tell the tracker this instance holds the ticket, as a run starts on it to plan or to implement it (A11-168): another instance's queue reads the claim and does not queue the
 * ticket, and this instance's own finished run is not taken for another's. The tracker writes nothing when this instance's claim is already the latest. As with the move to the
 * working state, nothing waits on it and nothing turns on it: a failure goes to the board's log, and the run goes on.
 */
function claimTicket(ctx: PoolContext, key: string): void {
  const { settings, source } = ctx;
  const claim = source.claim?.bind(source);
  if (claim === undefined) return;
  // Started inside a promise, so even a source that throws before it answers cannot reach the run.
  void Promise.resolve().then(() => bestEffort(ctx, () => claim(key, claimantOf(settings))))
    .catch((err) => log(`${key} could not be claimed in the tracker: ${messageOf(err)}`));
}

/** Whether the ticket has a plan of its own in the tracker now. */
async function planReached(ctx: PoolContext, queued: Ticket): Promise<boolean> {
  const { settings, source } = ctx;
  const fresh = await source.read(queued.key);
  return fresh !== null && settings.plan !== null && hasPlan(fresh, new RegExp(settings.plan));
}

/**
 * Start the first queued new-ticket run: its brief (with its mode), its mark, which lets the run read the tracker and file the one ticket it creates (A11-135), and its settings, then its agent,
 * on the model and effort it was queued with (the writer's, when it has none of its own: a run queued before the choice was stamped). A run stopped
 * while it starts is closed, as a ticket run stopped while it starts is. A start that fails ends the run failed, saying why, and is queued again once (A11-494) when it was still starting: a run a person stopped or a
 * drain ended meanwhile has had its last word, and one whose agent is already open must not get a second.
 */
async function startWriter(ctx: PoolContext): Promise<void> {
  const { now, settings, source, store } = ctx;
  const queued = writerToStart(store.get(), now());
  const writer = settings.writer;
  if (queued === undefined) return;
  update(ctx, (queue) => recordWriterPin(markWriterStarting(queue, queued.id, now()), queued.id, toolPinOf(ctx)));
  try {
    const checkRun = isCheckRun(queued.mode);
    // A verifier run and a migration pass (A11-302) file no ticket, so they need no `tickets.writer`: they run on the verifier's model and effort, and may read the tracker and nothing else.
    if (writer === null && !checkRun) throw new Error("this machine names no tickets.writer");
    const model = checkRun ? VERIFIER_MODEL : queued.model ?? writer!.model;
    const effort = checkRun ? VERIFIER_EFFORT : queued.effort ?? writer!.effort;
    const place = writerPlace(ctx, queued);
    const writing = checkRun ? null : trackerWritingOf(settings.providers);
    // A Grill run's ticket is read as it is now: its brief is the grill of that text, and the run may file nothing (A11-134).
    const grilled = queued.ticket === undefined ? undefined : await readGrilled(source, queued.ticket);
    clearRunDir(ctx, place.folder, place.dir);
    const brief = checkRun ? checkRunBrief(ctx, queued, place.dir) : writerBriefText({ run: writer!.run, request: queued.request, mode: queued.mode as TicketWriterMode, placement: queued.placement, form: queued.form, clones: settings.clones,
      dir: place.dir, team: queued.team ?? null, pickTeam: pickTeamOf(settings.pick), writing: writing!, ...(grilled === undefined ? {} : { ticket: grilled }) });
    writeFileSync(join(place.dir, BRIEF_FILE), brief);
    writeFileSync(join(place.dir, WRITER_FILE), `${JSON.stringify({ mode: queued.mode, tools: grilled === undefined && writing !== null ? writerTools(writing) : [] })}\n`);
    writeBoardRunFiles(ctx, place, { deny: [...settings.deny, ...PLANNING_DENY], readDirs: Object.values(settings.clones), model, writer: writing });
    const tail = [writerPrompt(place.dir, queued.mode), ...workerFlags({ name: `${checkRun ? queued.mode : "writer"}-${queued.id}`, model, effort, addDirs: [place.dir] })];
    const { workspace, pane } = await startAgent(ctx, place, {}, tail, checkRun ? "the After-merge check run" : "the new-ticket run");
    if (writerOf(store.get(), queued.id)?.phase !== "starting") {
      closeWorkspaceLater(ctx, workspace);
      return;
    }
    update(ctx, (queue) => markWriterRunning(queue, queued.id, workspace, pane));
    await settleStart(ctx, place);
  } catch (err) {
    failWriterStart(ctx, queued.id, err);
  }
}

/** The new-ticket run `id` of the pool `ctx` failed to start on `err`: it ends failed, saying why, and is queued again once when it was still starting (A11-494). */
function failWriterStart(ctx: PoolContext, id: string, err: unknown): void {
  const starting = writerOf(ctx.store.get(), id)?.phase === "starting";
  update(ctx, (queue) => writerFailed(queue, id, messageOf(err).split("\n")[0], ctx.now()));
  if (starting) retryWriterOnce(ctx, id, null);
}

/** The ticket a Grill run grills, as the tracker has it now. Throws when the tracker has no such ticket: the run fails, and says so (A11-134). */
async function readGrilled(source: Pick<TicketSource, "read">, key: string): Promise<Ticket> {
  const found = await source.read(key);
  if (found === null) throw new Error(`${key} is not in the tracker`);
  return found;
}

/**
 * Start the queued publish run: its brief, its mark for the hook naming the connectors only it may call, and its settings file, then its agent, on the publish model and effort. The brief, the
 * connectors and the agent are the enabled publisher plugin's (A11-161); the run's instruction is the host file's, which the reader validated. A start that fails ends it failed, saying why (started again once while it
 * was still starting, A11-494),
 * and its runs stay as they were.
 */
async function startPublish(ctx: PoolContext): Promise<void> {
  const { now, publisher, settings, store } = ctx;
  const queued = store.get().publish;
  if (queued === undefined) return;
  update(ctx, (queue) => recordPublishPin(markPublishStarting(queue, now()), toolPinOf(ctx)));
  try {
    if (publisher === undefined || settings.publish === null) throw new Error("this machine names no tickets.publish");
    const place = publishPlace(ctx, queued);
    const { model, effort } = publisher.agent();
    clearRunDir(ctx, place.folder, place.dir);
    rmSync(join(place.dir, PUBLISHED_FILE), { force: true });
    writeFileSync(join(place.dir, BRIEF_FILE), publisher.briefText({ dir: place.dir, prs: queued.prs, run: settings.publish.run }));
    writeFileSync(join(place.dir, PUBLISH_FILE), `${JSON.stringify({ connectors: publisher.connectors() })}\n`);
    writeBoardRunFiles(ctx, place, { deny: settings.deny, readDirs: [], model });
    const tail = [firstPrompt(place.dir), ...workerFlags({ name: `publish-${queued.id}`, model, effort, addDirs: [place.dir] })];
    const { workspace, pane } = await startAgent(ctx, place, {}, tail, "the publish run");
    update(ctx, (queue) => markPublishRunning(queue, workspace, pane));
    await settleStart(ctx, place);
  } catch (err) {
    failPublishStart(ctx, err);
  }
}

/** The publish run of the pool `ctx` failed to start on `err`: it ends failed, saying why, and is started again once when it was still starting (A11-494). */
function failPublishStart(ctx: PoolContext, err: unknown): void {
  const starting = ctx.store.get().publish?.phase === "starting";
  update(ctx, (queue) => publishFailed(queue, messageOf(err).split("\n")[0], ctx.now()));
  if (starting) retryPublishOnce(ctx);
}

/**
 * The session's herdr server answers, starting it when it does not. herdr has a service of its own (A11-169), and when it is registered the unit is started, so the server is never the instance's child
 * and survives every restart of it. Only a machine with no herdr service (a hand-run `ticket:serve`) spawns the server itself.
 */
export async function ensureSession(ctx: PoolContext): Promise<void> {
  const { deps, herdrProbe, session, settings, wait } = ctx;
  // The listing is asked without holding the loop (A11-282): an instance checks the session at every start, and a herdr that is slow to answer held the board thread for each of up to twenty tries.
  // It is asked directly, not through the board's client (A11-436): twenty tries while a server starts would open herdr's breaker, which would then refuse the try that finds it up.
  const run = (args: string[]): Promise<string> => herdrProbe(args, START_READ_MS);
  if (await readAgentsAsync(run, session) !== null) return;
  const service = deps.herdrService ?? (deps.startServer === undefined ? herdrServiceOf(defaultServiceDeps()) : undefined);
  if (service?.registered()) service.start();
  else (deps.startServer ?? defaultStartServer)(settings.herdrSession);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await wait(250);
    if (await readAgentsAsync(run, session) !== null) return;
  }
  throw new Error(`herdr's ${settings.herdrSession} session did not start; start it with: herdr --session ${settings.herdrSession} server`);
}
