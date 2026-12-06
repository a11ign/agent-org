#!/usr/bin/env node
// @ts-check
// command: ticket:serve -- ticket mode's instance on 127.0.0.1: the queue, the pool of workers and their API, with no page. `ticket:ui` is the page
//
// THE INSTANCE IS THE QUEUE'S ONE WRITER. The page's service, and anything else that talks to this API, asks the server to change the queue;
// the server applies the pure transition (`queue.ts`), saves the file and wakes the pool. The pool runs in this process.
//
// IT SERVES NO PAGE, AND ANSWERS ONLY TO ITS KEY. It binds 127.0.0.1, and nothing secret goes in a URL. A script on this machine reads the
// instance's key from its mode-600 file (`board-key.ts`) and sends it as `x-ticket-token`. So does the page's service (`ui-server.ts`), which a
// browser pairs with, for this machine or for another one it reaches over SSH or https. A browser's cookie opens nothing here. A `Host` that
// is not this server's is refused, which stops a DNS-rebinding page from reaching it, and a write from another origin is refused. The Linear
// key never leaves this process.
import { existsSync, realpathSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { availableParallelism, constants, homedir, loadavg } from "node:os";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { refuseUnknownFlags } from "../lib/cli-flags.ts";
import { boardKey, boardKeyPath } from "./board-key.ts";
import { hasPlan } from "./board-view/view-types-and-filters.ts";
import { readOrNull } from "../install/paths.ts";
import { effectiveTerminal, localTerminalPort } from "../install/terminal.ts";
import { mintTerminalCode, type TerminalMint } from "./terminal-pair.ts";
import { activatePlugins, realPluginDeps } from "../plugins/active.ts";
import { defaultCatalog } from "../plugins/registry.ts";
import { AnswerNotDelivered, createPool, startsReviewers, type PoolDeps } from "./pool.ts";
import { decisionRoute } from "./decision-route.ts";
import { type McpRouteDeps, mcpRoutes } from "./mcp-routes.ts";
import type { QueuedWritten } from "./pool-context.ts";
import { gateReviewJudge, loadReviewerGate, reviewedRepositoriesOf, warmOrigins } from "./reviewer-port.ts";
import { reviewingBeforeActivation } from "../plugins/reviewing-helpers.ts";
import { defaultHerdr } from "./pool-herdr.ts";
import { defaultDrainStore, updateNoteOf } from "./pool-drain.ts";
import { runningToolVersion, toolDir } from "../install/tool-versions.ts";
import { nextVersion, toolFolderReads } from "./update-next.ts";
import { inWork, takenRefusal, takenState } from "./pick-taken.ts";
import { countFix, interventionsView, type InterventionsView } from "./queue/interventions.ts";
import { queueOnChoice, type QueuedChoice } from "./queue/queue-rechoose.ts";
import { markQueuedBy, type QueuedOrigin } from "./queue/run-log.ts";
import { amend, childOrder, enqueue, find, type PlanFirst, type Queue, type RunChoice, type WriterRun } from "./queue/queue-entries-and-outcomes.ts";
import type { QueueAfter } from "./queue/queue-after-writing.ts";
import { WRITER_REQUEST_CHARS } from "./writer-limits.ts";
import { type Placement, placementOf } from "./writer-placement.ts";
import { approve, queuePublish, setMax, pauseQueue, resumeQueue, startAnyway } from "./queue/queue-transitions.ts";
import { dismissFinishedWriters, dismissWriter, loadQueue, queueWriter, saveQueue, writerOf } from "./queue.ts";
import { claimantOf, hostFilePath, plansInBatches, readTicketSettings, type TicketSettings } from "./settings.ts";
import { EFFORTS, MODELS } from "./settings-read.ts";
import type { View } from "./settings-view.ts";
import { type Change, type EditFile, previewEdit, restoreBackup, saveEdit } from "./settings-edit.ts";
import { type PluginsApi, pluginsApi, type PluginsSeam } from "./plugins-api.ts";
import { PluginCommandRefusal } from "../plugins/manage.ts";
import { SecretRefusal } from "./secrets.ts";
import { isObject } from "./json-value.ts";
import type { Json } from "./local-http.ts";
import type { Ticket, TicketSource } from "./source.ts";
import type { CodeHost } from "../plugins/contracts/code-host.ts";
import type { Exposure } from "../plugins/contracts/exposure.ts";
import { liveServeCheck } from "./pool-exposure.ts";
import { pageAddressOf } from "./page-address-route.ts";
import { liveHostAlertReads } from "./host-alerts.ts";
import { privateBase } from "../private-tmp.ts";
import { LEGACY_TMP_ROOT } from "./legacy-tmp.ts";
import { PRIORITIES } from "./writer.ts";
import { sectionsNeeded } from "./open-decisions.ts";
import { boardDependencySweep } from "./dependency-updates/board.ts";
import { idleBlockerSweep } from "./idle-blockers.ts";
import { idleFillSweep } from "./idle-fill/sweep.ts";
import { fileLedger } from "./idle-fill/ledger.ts";
import { setSignals } from "./board-signals/store.ts";
import { askClaude, retroSweep } from "./retro/retro-job.ts";
import { lessonsRoute } from "./retro/lessons-route.ts";
import { operatorOf } from "./operator/sweep.ts";
import { realExecAsync } from "../plugins/real-seams.ts";
import { afterMergeRoute } from "./after-merge/route.ts";
import { sessionAnswerRoute } from "./session-answers.ts";
import { sessionAsksRoute } from "./session-asks.ts";
import { boardSignalsRoute } from "./board-signals/route.ts";
import { noteFiled, noteRefused } from "./tracker-upkeep/sweep.ts";
import { boardUnroutedWaits, type WaitSweep } from "./unrouted-waits/board.ts";
import { startHealth } from "./health-route.ts";
import { CLOSES_WAIT_MS, STARTS_WAIT_MS, untilNoneStarting } from "./shutdown-wait.ts";
import { startingRunCount } from "./queue/queue-readopt.ts";
import { instanceReadiness, type Readiness, type ReadinessDeps } from "./readiness.ts";
import { answerKeyed, holdsRun, plansOf, readChoice, type ReadBoard, readinessAnswer, readRoute, type SavedChoice, terminalRunFor, trackerReads, writersViewOf } from "./read-routes.ts";
import { queueView, type QueueView } from "./queue-view.ts";
import { startBoardThread } from "./board-thread.ts";
import { REQUEST_THREAD } from "./thread-messages.ts";
import { toolVersionOf } from "../plugins/health-read.ts";
import { agentOrgVersionDefault } from "./plugin-contract.ts";
import { servedFigures } from "./reliability/served.ts";

// The reads moved to `read-routes.ts` (A11-282); the UI's client and the tests name them here.
export type { QueueEntryView, QueueListEntry, QueueView, RunDetailEntry } from "./queue-view.ts";
export { holdsKey, type ConfigView, type PickView, type ProjectView, type SavedChoice, type TicketsPageView, type TicketView, type WritersView } from "./read-routes.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const BIN = join(HERE, "..", "bin.ts");
const TICK_MS = 30_000;
/** How often the tracker is asked whether finished runs' tickets are done. A merge is not urgent news, and every read is a Linear request. */
export const TRACKER_MS = 120_000;
/** How often the open pull requests of runs Ready to merge are read for new feedback. Each is one GitHub request per pull request. */
export const FEEDBACK_MS = 180_000;
/**
 * How often the open pull requests are looked at for a head whose checks have gone green and that has no review (A11-306). The first review starts at the first look that reads the head's checks green, so this is the longest
 * the board leaves a green head unreviewed: well inside the 2 minutes it is to start within (`REVIEW_START_LIMIT_MS`), where the feedback cadence above left up to 3 minutes. `AGENT_ORG_REVIEW_START_MS` shortens it for the load script, as `AGENT_ORG_FEEDBACK_MS` does the rest.
 */
export const REVIEW_START_MS = 60_000;

/** How long herdr web ui may take to mint a terminal pairing code before the link goes out plain (A11-93). */
const TERMINAL_PAIR_MS = 5_000;

export type BoardDeps = Readonly<{
  settings: TicketSettings;
  source: TicketSource;
  /** The enabled code host plugin's implementation, which the pool reads every pull request through (A11-160). */
  codeHost: CodeHost;
  key: string;
  /** The host file the Settings page reads, fresh on each request: `AGENT_ORG_HOST`'s file when unset. */
  hostPath?: string;
  queuePath: string;
  choicePath: string;
  pool?: Sweeping<Pick<ReturnType<typeof createPool>, "tick" | "stop" | "close" | "dismiss" | "remove" | "respond" | "reconcile" | "ensureSession" | "refreshTracker" | "watchFeedback" | "releaseReviewers" | "retargetStacked" | "rebaseStacked" | "applyEdit" | "discardEdit" | "stopWriterRun" | "reviewNewHeads"> & Partial<Pick<ReturnType<typeof createPool>, "retry" | "cloneMissing" | "startGreenReviewers" | "held" | "figures" | "endStarts" | "settleCloses" | "hostAlerts" | "pullReviews" | "claimWarning" | "talk" | "reviewerState" | "answer" | "readPane">>>;
  poolDeps?: Omit<PoolDeps, "settings" | "source" | "codeHost" | "hook">;
  now?: () => number;
  /**
   * The enabled exposure plugin (A11-162), which says the name this machine answers to and the terminal's address under it. Only the terminal's address and its pairing ask, and an
   * exposure that serves nothing (`local`) is never asked for a name.
   */
  exposure?: Exposure;
  /** The worker terminal's pairing code, minted for a paired browser following a worker link (A11-93). Default: herdr web ui's own, on loopback. */
  mintTerminal?: () => Promise<TerminalMint>;
  /** The repositories (`owner/name`) whose Dependabot pull requests become tickets (A11-255): the ones the reviewer gate names, unless a test names its own. */
  repositories?: () => readonly string[];
  /** The version this instance runs (A11-169): `TOOL_ROOT`'s own when absent, and null for a test that names none. */
  version?: string | null;
  /** The version an `agent-org update` is moving this instance to, while it is moving (A11-217): the tool folder's own when absent, and null for a test that names none. */
  next?: () => string | null;
  /** What the Settings page's Plugins section reads and runs through (A11-163): the real catalog, loader and programs unless a test replaces them. */
  plugins?: PluginsSeam;
  /** Whether the plugins' checks start when the board is made, so the first page read finds them (A11-270): `serve` sets it; a test's board starts none. */
  warmPlugins?: boolean;
  /** What `/api/health` answers (A11-282): the loop's delay and the spawns that held it, or the request thread's view of both threads. Absent, the route is not served, as on an instance from before it. */
  health?: () => unknown;
  /** Told the queue after every change to it: the board thread posts the request thread a snapshot (A11-282). */
  queueChanged?: (queue: Queue) => void;
  /** How a ticket's readiness is asked of the model (A11-443): a headless `claude` on the cheap model unless a test names its own. */
  askReadiness?: ReadinessDeps["ask"];
}>;

/** A rule that also accepts "", which clears the part: the host file's value is in force again. */
const clearable = (check: (value: string) => void) => (value: string) => { if (value !== "") check(value); };

/** Each part of the saved choice, with the rule its value is held to. The writer's parts may be cleared. */
const CHOICE_PARTS: Readonly<Record<keyof SavedChoice, (value: string) => void>> = {
  model: checkModel, effort: checkEffort, planModel: checkModel, planEffort: checkEffort,
  writerModel: clearable(checkModel), writerEffort: clearable(checkEffort),
};

const TICKET_KEY = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

/** What the routes act on: the reads' board (`read-routes.ts`), with the seams, the queue's store and pool as the writes take them, and the functions that make a queue change. */
type Board = ReadBoard & Readonly<{
  deps: BoardDeps;
  store: { get: () => Queue; set: (next: Queue) => void };
  pool: NonNullable<BoardDeps["pool"]>;
  now: () => number;
  wake: () => void;
  queueTickets: (tickets: readonly Ticket[], choice: RunChoice, options: { plan: boolean; again?: boolean; keepExisting?: boolean }) => readonly QueuedChoice[];
  plugins: PluginsApi;
  readiness: Readiness;
}>;

/** What `/api/choice` answers: the choice as saved. */
export type ChoiceView = Readonly<{ choice: SavedChoice }>;

/** What `/api/queue-children` answers: the queue after, the keys it queued, and a note on any it left out or ordered by identifier, or null. */
export type QueueChildrenView = Readonly<{ queue: QueueView; keys: readonly string[]; note: string | null }>;

/** A queue route's answer when it refuses: the status and the sentence. */
type Refusal = Readonly<{ status: number; error: string }>;

/** What {@link refuseTaken} found: the refusal, or null, and the tickets to queue, each the tracker's copy where the check read it again. */
type TakenCheck = Readonly<{ refusal: Refusal | null; tickets: readonly Ticket[] }>;

/** The 503 a queue route answers with when the tracker cannot say who holds a ticket. */
const unreadable = (key: string, err: unknown): Refusal => ({ status: 503, error: `could not ask the tracker who holds ${key}: ${String((err as Error)?.message ?? err)}` });

/** What a stopped request's queueing answers (A11-420): it queues nothing. */
export const STOPPED_BEFORE_QUEUEING = "the request was stopped on the board before its tickets were queued";

/** What `POST /api/writer`'s `after` may be (A11-420): leave the tickets in the backlog, the default, or queue them once the run ends cleanly. */
const AFTER_WRITING = ["backlog", "queue"] as const;

/**
 * The child's program (A11-84): activate the code host plugin (the wrapper is its), load the host module and run the start-up check of the routing wrapper. A process boundary keeps the gate's closure out of this instance, as
 * `work-gate.ts` does for `host:check`, and a host the module cannot load on (no declaration of its project) is one line on stderr, never a stack: the instance starts anyway.
 */
const STARTUP_PROGRAM = `import(${JSON.stringify(new URL("../plugins/activate-host.ts", import.meta.url).href)})`
  + ".then((activation) => activation.activateCodeHost())"
  + `.then(() => import(${JSON.stringify(new URL("../host-units/gh-wrapper-and-notes.ts", import.meta.url).href)}))`
  + ".then((host) => host.startupGhWrapper())"
  + ".catch((cause) => { process.stderr.write(`ERROR gh wrapper: cannot be checked (${String(cause?.message ?? cause).split(\"\\n\")[0]})\\n`); });";

const runStartupProgram = (program: string): Promise<{ status: number | null; error?: Error }> => runNodeProgram(program, 120_000);

/** Runs `program` as a module in a child of this Node, and answers how it ended. Not a synchronous spawn, so the board thread's loop is not held while the child works (A11-282). Never rejects. */
export function runNodeProgram(program: string, timeoutMs: number): Promise<{ status: number | null; error?: Error }> {
  return new Promise((done) => {
    try {
      const child = spawn(process.execPath, ["--input-type=module", "-e", program], { stdio: ["ignore", "inherit", "inherit"], timeout: timeoutMs });
      child.once("error", (error) => done({ status: null, error }));
      // A child ended by a signal, such as the timeout's, has no status: it is said with what ended it, as `spawnSync` said it.
      child.once("close", (status, signal) => done(signal === null ? { status } : { status: null, error: new Error(`the check was ended by ${signal} (it is given ${timeoutMs / 1000} s)`) }));
    } catch (error) {
      done({ status: null, error: error instanceof Error ? error : new Error(String(error)) });
    }
  });
}

/** The pool's sweeps answer a promise (A11-356: they wait on the code host's reads), and a stand-in that does the work at once answers none: the server waits for whichever it is given. */
export type Sweeping<P> = { [K in keyof P]: K extends "watchFeedback" | "releaseReviewers" | "retargetStacked" | "reviewNewHeads" | "startGreenReviewers" ? (() => void | Promise<void>) | Extract<P[K], undefined> : P[K] };

async function serve(): Promise<void> {
  // `--no-open` opened no browser when the instance served the page. It is still taken, so a script that passes it keeps working.
  refuseUnknownFlags(["--no-open"], { entry: import.meta.url, command: "agent-org ticket:serve" });
  // First, so every synchronous spawn from start-up on is in `/api/health`'s ledger (A11-282).
  const health = startHealth("ticket:serve");
  const settings = readTicketSettings();
  // The gate's modules load only for an instance that starts reviewers or must say its open pull requests wait on one (reviews required), and before its pool is made, which reads them
  // (`reviewer-port.ts`). A reviewer plugin's own `load()` is asked below, which reads the same gate.
  if (startsReviewers(settings) || settings.reviewerRequired) await loadReviewerGate();
  // A11-84: the routing wrapper is checked, and re-rendered when it has diverged, before the pool is made (see `checkGhWrapperAtStart`).
  await checkGhWrapperAtStart();
  // The tracker and the code host are the enabled plugins' (`plugins/linear` and `plugins/github`, unless the host file names others): a plugin the loader refuses refuses the start, by name.
  // The reviewer plugin is given the board's collaborators: its herdr session, the code host it reads every pull request through (activated beside it, so asked when used) and the heads the pool
  // remembers its reviewers by.
  const reviewerHeads = new Map<string, string>();
  const reviewerSeen = new Map<string, number>();
  const { reviewing, activated } = reviewingBeforeActivation({ session: settings.herdrSession, run: defaultHerdr, clones: settings.clones, instance: claimantOf(settings), heads: reviewerHeads, seen: reviewerSeen, tmpBase: privateBase() });
  const active = await activatePlugins(settings.providers, defaultCatalog(), realPluginDeps({ env: process.env, stateDir: settings.stateDir, pick: settings.pick, clones: settings.clones, review: gateReviewJudge, reviewing, recordCalls: true }));
  activated(active);
  const source = active.tracker();
  const codeHost = active.codeHost();
  const publisher = active.publisher() ?? undefined;
  const reviewer = active.reviewer() ?? undefined;
  // The reviewer reads the gate before the pool is made, which asks it why it cannot start here (a host with no `primary`): `load` keeps that refusal rather than throwing it.
  if (reviewer !== undefined && startsReviewers(settings)) await reviewer.load();
  const key = boardKey(boardKeyPath(settings.stateDir));
  const dir = join(settings.stateDir, "tickets");
  const paths = { queuePath: join(dir, "queue.json"), choicePath: join(dir, "choice.json") };
  // The request thread is told of every queue change once it runs; a change before it starts is in its first snapshot.
  let thread: ReturnType<typeof startBoardThread> | null = null;
  // The reliability watches read the figures `/api/health` serves (A11-366), which are worked out from the board once it is made: the pool is made inside it, so it is given a reader that is pointed at them below.
  const served = servedFigures();
  const savedChoice = (): RunChoice => { const { model, effort } = readChoice(paths.choicePath); return { model, effort }; };
  const boardDeps: BoardDeps = { settings, source, codeHost, key, ...paths, exposure: active.exposure(), queueChanged: () => thread?.queueChanged(),
    poolDeps: { ...(publisher === undefined ? {} : { publisher }), ...(reviewer === undefined ? {} : { reviewer }), reviewerHeads, reviewerSeen, serveCheck: liveServeCheck, hostAlertReads: liveHostAlertReads(), privateTmpBase: privateBase(), legacyTmp: { root: LEGACY_TMP_ROOT },
      healthFigures: served.read, runChoice: savedChoice } };
  const board = createBoard(boardDeps);
  served.pointAt(board, health.view, Date.now() - process.uptime() * 1000);
  // The request thread kills the checks it started before the instance ends: its own exit handlers do not run when this thread exits.
  // The runs that are still starting are waited for first (A11-363): an instance that ends while a run's agent is not open yet leaves herdr nothing to list, and the next one queues the run again. No run starts
  // meanwhile. A second signal is a person who will not wait, and stops at once.
  let stopping = false;
  const endNow = (signal: "SIGINT" | "SIGTERM" | "SIGHUP"): Promise<void> => (thread?.stop() ?? Promise.resolve()).finally(() => process.exit(128 + constants.signals[signal]));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      if (stopping) return void endNow(signal);
      stopping = true;
      board.pool.endStarts?.();
      void untilNoneStarting({ starting: () => startingRunCount(board.store.get()) })
        .then((left) => { if (left > 0) process.stderr.write(`ticket:serve: ${left} run${left === 1 ? " was" : "s were"} still starting after ${STARTS_WAIT_MS / 1000} s, so the instance stops anyway\n`); })
        .then(() => board.pool.settleCloses?.(CLOSES_WAIT_MS))
        .finally(() => endNow(signal));
    });
  }
  await board.pool.ensureSession();
  await board.pool.reconcile();
  // The HTTP server runs on the request thread (A11-282), so the pool's synchronous calls below hold no request. This thread stays the queue's one writer.
  health.counting(() => codeHost.readCallCounts?.() ?? null);
  thread = startBoardThread({ board, health: health.view, terminal: settings.terminal,
    data: { role: REQUEST_THREAD, settings, key, claimant: claimantOf(settings), paths, toolVersion: toolVersionOf(), agentOrgVersion: agentOrgVersionDefault() },
    start: (workerData) => new Worker(new URL("./request-thread.ts", import.meta.url), { workerData }),
    listening: (port) => {
      process.stdout.write(`ticket mode instance: 127.0.0.1:${port}, which serves no page\n  open the board: agent-org ticket:ui\n`
        + `  watch the workers: herdr session attach ${settings.herdrSession}\n  worktrees under ${settings.worktreeRoot}\n`);
    } });
  setInterval(() => { void board.pool.tick(); }, intervalMs(process.env, "TICK_MS", TICK_MS));
  void board.pool.refreshTracker();
  setInterval(() => { void board.pool.refreshTracker(); }, intervalMs(process.env, "TRACKER_MS", TRACKER_MS));
  const unroutedWaits = unroutedWaitsOf(board, boardDeps);
  startFeedbackSweeps(board.pool, (run, ms) => { setInterval(run, intervalMs(process.env, ms === REVIEW_START_MS ? "REVIEW_START_MS" : "FEEDBACK_MS", ms)); }, { dependencyUpdates: dependencyUpdatesOf(board, boardDeps, unroutedWaits), unroutedWaits: unroutedWaits.sweep, idleBlockers: idleBlockersOf(board, boardDeps), idleFill: idleFillOf(board, boardDeps), retro: retroOf(board, boardDeps), operator: operatorOf(boardDeps) });
}

/**
 * An interval the load script and its tests shorten (A11-282): `AGENT_ORG_<name>`, a whole number of ms, or `fallback` when it is absent or is not one. Not a host setting,
 * so the Settings page does not name it.
 */
export function intervalMs(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = Number(env[`AGENT_ORG_${name}`]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * The sweeps the server runs on the feedback cadence, each on its own timer (A11-106): one that throws is said, and the others still run on theirs. `every` is
 * what schedules a sweep, which `serve` passes `setInterval` for, so a test sees each sweep and its interval without a timer.
 */
export function startFeedbackSweeps(pool: Sweeping<Pick<ReturnType<typeof createPool>, "watchFeedback" | "releaseReviewers" | "retargetStacked" | "rebaseStacked" | "reviewNewHeads"> & Partial<Pick<ReturnType<typeof createPool>, "startGreenReviewers" | "cloneMissing">>>,
  every: (run: () => void, ms: number) => unknown, board: { dependencyUpdates?: () => void | Promise<void>; unroutedWaits?: () => void | Promise<void>; idleBlockers?: () => void | Promise<void>; idleFill?: () => void | Promise<void>; retro?: () => void | Promise<void>; operator?: () => void | Promise<void> } = {}): void {
  const sweeps: { sweep: () => unknown; failure: string; ms?: number }[] = [
    { sweep: () => pool.watchFeedback(), failure: "the pull requests' feedback could not be read" },
    // Its own sweep, not `watchFeedback`'s: that one returns early when no run is watched, and a merged run is no longer watched.
    { sweep: () => pool.releaseReviewers(), failure: "the reviewers of merged or closed pull requests could not be released" },
    // A stacked pull request is retargeted when its base merges, whether or not a run is watched.
    { sweep: () => pool.retargetStacked(), failure: "the stacked pull requests' bases could not be checked" },
    // The stacked branches are rebased when their blocker's branch moves (A11-116). Asynchronous, so a failure is said when it settles.
    { sweep: () => pool.rebaseStacked(), failure: "the stacked branches could not be rebased" },
    // A reviewer on each new head of every open pull request, whatever its run is in (A11-119): not the watched runs' only.
    { sweep: () => pool.reviewNewHeads(), failure: "the reviewers of open pull requests could not be started" },
    // A repository of the organisation this machine has no clone of is cloned (A11-355), so a plan or a worker that names one finds it. Asynchronous, so a failure is said when it settles.
    ...(pool.cloneMissing === undefined ? [] : [{ sweep: () => pool.cloneMissing?.(), failure: "the organisation's repositories could not be cloned" }]),
    // The first review of a green head, on its own minute: the idle time between a green head and its review is its reviewer's start waiting for a sweep (A11-306).
    ...(pool.startGreenReviewers === undefined ? [] : [{ sweep: () => pool.startGreenReviewers?.(), failure: "the reviewers of green pull requests could not be started", ms: REVIEW_START_MS }]),
    // A Dependabot major, or a group whose gate stays red, is asked of the ticket writer once (A11-255). Asynchronous, so a failure is said when it settles.
    ...(board.dependencyUpdates === undefined ? [] : [{ sweep: board.dependencyUpdates, failure: "the dependency updates could not be turned into tickets" }]),
    // A wait on a person that names no item of the escalation list fires `unrouted-human-wait` after 30 minutes, and its kind is filed once (A11-461). Asynchronous, so a failure is said when it settles.
    ...(board.unroutedWaits === undefined ? [] : [{ sweep: board.unroutedWaits, failure: "the waits on a person that no item of the escalation list names could not be read" }]),
    // A ticket In Progress with no run that holds queued runs back is completed or queued (A11-347). Asynchronous, so a failure is said when it settles.
    ...(board.idleBlockers === undefined ? [] : [{ sweep: board.idleBlockers, failure: "the tickets that hold queued runs back with no run could not be completed or queued" }]),
    ...(board.idleFill === undefined ? [] : [{ sweep: board.idleFill, failure: "the idle slots could not be filled from the ready backlog" }]),
    // The daily ticket-mode retro writes each repository's lessons (A11-432): it does nothing unless tickets.lessons is on and today's has not run. Asynchronous, so a failure is said when it settles.
    ...(board.retro === undefined ? [] : [{ sweep: board.retro, failure: "the daily retro could not write the lessons" }]),
    ...(board.operator === undefined ? [] : [{ sweep: board.operator, failure: "the operator run could not read the board or its ledger" }]),
  ];
  const said = (failure: string, err: unknown) => process.stderr.write(`ticket:serve: ${failure}: ${String((err as Error)?.message ?? err)}\n`);
  for (const { sweep, failure, ms = FEEDBACK_MS } of sweeps) {
    // A sweep waits on the code host's reads (A11-356), so one can still be running when its next turn comes: it is not started over itself, and the next turn after it settles runs it again.
    let running = false;
    every(() => {
      if (running) return;
      try {
        const done = sweep();
        if (done instanceof Promise) {
          running = true;
          done.catch((err: unknown) => said(failure, err)).finally(() => { running = false; });
        }
      } catch (err) {
        said(failure, err);
      }
    }, ms);
  }
}

/**
 * THE `gh` WRAPPER AT START-UP (A11-84): the installed wrapper is checked before the pool is made, because every worker's `gh` and the reviewer's token mint depend on
 * it. The check logs a divergence LOUDLY and re-renders the wrapper through the one guarded writer, and a refused re-render is logged and the instance starts anyway.
 * A child that cannot be run at all is logged here, so the instance never runs silent.
 */
export async function checkGhWrapperAtStart({ err = (line: string) => process.stderr.write(line), run = runStartupProgram }:
    { err?: (line: string) => void; run?: (program: string) => Promise<{ status: number | null; error?: Error }> | { status: number | null; error?: Error } } = {}): Promise<void> {
  const child = await run(STARTUP_PROGRAM);
  if (child.error === undefined && child.status === 0) return;
  const why = child.error?.message ?? `the check exited ${child.status}`;
  err(`ERROR gh wrapper: cannot be checked (${why.split("\n")[0]}), so the instance does not know its App identity is in place\n`);
}

/** The request handler, with every dependency named, so a test drives it without a socket. */
export function createBoard(deps: BoardDeps) {
  const { settings, source, codeHost, key } = deps;
  const now = deps.now ?? Date.now;
  let queue: Queue = loadQueue(deps.queuePath, settings.max);
  const store = { get: () => queue, set: (next: Queue) => { queue = next; saveQueue(deps.queuePath, next); deps.queueChanged?.(next); } };
  // A new-ticket run queues its tickets through the board's own checks (A11-420), which exist once the board does: the pool calls this only as a run ends.
  const queueWritten = (keys: readonly string[], after: QueueAfter, stillWanted: () => boolean): Promise<QueuedWritten> => queueWrittenOf(board, keys, after, stillWanted);
  const pool = deps.pool ?? createPool(store, { queueWritten, ...deps.poolDeps, settings, source, codeHost, hook: { node: process.execPath, bin: BIN } });
  const known = { tickets: new Map<string, Ticket>(), claims: new Map<string, string>() };
  let claimantName: string | undefined;
  const claimant = (): string => (claimantName ??= claimantOf(settings));
  let warnedNoName = false;

  /**
   * The terminal address the page is handed. Served under a name by the exposure, it is the exposure's address unless the stored one names another machine. When the exposure serves
   * the terminal and cannot name this machine, the stored address is handed over, and the reason is logged once.
   */
  async function terminalAddress(): Promise<string | null> {
    const ports = deps.exposure?.ports() ?? null;
    if (deps.exposure === undefined || ports === null) return settings.terminal;
    const name = await deps.exposure.machineName();
    if (name === null && !warnedNoName) {
      warnedNoName = true;
      process.stderr.write("ticket:serve: the exposure cannot name this machine (is it running?), so the board is handed the stored terminal address\n");
    }
    return effectiveTerminal(settings.terminal, name === null ? null : deps.exposure.terminal({ name, port: ports.terminal }));
  }

  const wake = () => { void pool.tick(); };
  /**
   * Add tickets to the queue as Queue does, with `choice`, and planned first when `plan` is on, then wake the pool. The one place a queue add is made. A ticket already on the
   * queue is left as it is, unless `again` is set, which is a person's Queue: it is queued again on `choice` (A11-543), unless `keepExisting` is set, which leaves it on the choice it has. The choices answer each ticket as the queue holds it now.
   * With an `origin` (the idle fill, A11-559) the `queued` event of each ticket this adds says the board queued it, and why.
   */
  function queueTickets(tickets: readonly Ticket[], choice: RunChoice, { plan, again = false, keepExisting = false, origin }: { plan: boolean; again?: boolean; keepExisting?: boolean; origin?: QueuedOrigin }): readonly QueuedChoice[] {
    const first = plan ? planFirst(tickets) : null;
    const queued = again ? queueOnChoice(queue, { tickets, choice, now: now(), planFirst: first, keepExisting }) : { queue: enqueue(queue, tickets, choice, now(), first), choices: [] };
    const added = tickets.filter((ticket) => find(queue, ticket.key) === undefined).map(({ key }) => key);
    store.set(origin === undefined ? queued.queue : markQueuedBy(queued.queue, added, origin));
    wake();
    return queued.choices;
  }
  const plans = plansOf(settings, source);

  /**
   * Which of `tickets` to plan before they are worked, and on what: each without a plan of its own, when this board plans at all. They are
   * planned together when the planner plans batches.
   */
  function planFirst(tickets: readonly Ticket[]): PlanFirst | null {
    if (!plans || settings.plan === null) return null;
    const pattern = new RegExp(settings.plan);
    const { planModel, planEffort } = readChoice(deps.choicePath);
    return { keys: new Set(tickets.filter((ticket) => !hasPlan(ticket, pattern)).map((ticket) => ticket.key)), choice: { model: planModel, effort: planEffort },
      batch: plansInBatches(settings.planner) };
  }

  const plugins = pluginsApi({ hostPath: deps.hostPath ?? hostFilePath(), settings, seam: deps.plugins, warm: deps.warmPlugins });
  const update = updateReader(deps, store);
  const paths = { hostPath: deps.hostPath, queuePath: deps.queuePath, choicePath: deps.choicePath, pluginRecord: deps.poolDeps?.pluginRecord };
  const readiness = instanceReadiness(settings.stateDir, deps.askReadiness);
  const board: Board = { deps, settings, source, store, pool, now, known, claimant, plans, paths, update, wake, queueTickets, terminalAddress, plugins, readiness, health: deps.health, ...trackerReads(source, settings) };

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    return answerKeyed(request, response, { port: settings.port, key, api });
  }

  async function api(method: string, path: string, body: Json, query = new URLSearchParams()): Promise<[number, unknown]> {
    return routeApi(board, method, path, body, query);
  }

  // `known`, `terminalAddress` and `update` are what the board thread's snapshot reads, and where a forwarded write's copies of the page's tickets are kept (`board-thread.ts`).
  // `queueWritten` is the pool's way to queue a new-ticket run's tickets (A11-420), returned so a test of the board drives it as the pool does.
  // `readiness` is returned so a test of the board can wait for its background scoring (A11-443).
  return { handle, api, pool, store, queueTickets, queueWritten, wake, plugins, known, terminalAddress, update, readiness };
}

/**
 * A new-ticket run's tickets queued as the run ends (A11-420): checked as `POST /api/queue` checks them, and added by `queueTickets` on the choice the request was stamped with. A
 * refusal, `refuseTaken`'s or the one `enqueue` throws (`refuseParents` and the rest), is answered as its sentence. A ticket that cannot be read throws. `stillWanted` is asked once the
 * tracker has been read, just before the add, which nothing can come between: a request stopped while its tickets were being read queues none.
 */
async function queueWrittenOf(board: Board, keys: readonly string[], { model, effort, plan }: QueueAfter, stillWanted: () => boolean): Promise<QueuedWritten> {
  const taken = await checkedForQueue(board, keys);
  if (taken.refusal !== null) return { refused: taken.refusal.error };
  if (!stillWanted()) return { refused: STOPPED_BEFORE_QUEUEING };
  try {
    board.queueTickets(taken.tickets, { model, effort }, { plan });
  } catch (err) {
    return { refused: String((err as Error)?.message ?? err) };
  }
  return { queued: taken.tickets.length };
}

/**
 * The tickets `keys` name, read as a queue route reads them, and the refusal {@link refuseTaken} gives, if any: what `POST /api/queue` and a writer run's queueing (A11-420) check alike.
 *
 * A PARENT IS QUEUED AS ITS OPEN SUB-ISSUES, never itself (A11-76, `refuseParents`). A page whose list was read before a parent's sub-issues existed still offers the parent's
 * checkbox, so Select all sends it, and a writer run that files an epic hands its parent over with its children: refusing the whole batch for that one key queued nothing (A11-429).
 * Each parent is replaced by its open sub-issues in the order `POST /api/queue-children` gives them, a sub-issue that is itself a parent by its own, and a key named twice is queued once.
 */
async function checkedForQueue(board: Pick<Board, "settings" | "source" | "store" | "known" | "claimant">, keys: readonly string[]): Promise<TakenCheck> {
  const tickets: Ticket[] = [];
  const seen = new Set<string>();
  const add = async (key: string, of?: string): Promise<void> => {
    if (seen.has(key)) return;
    seen.add(key);
    const ticket = await queuedTicket(board, key, of);
    const children = ticket.children ?? [];
    if (children.length === 0) {
      tickets.push(ticket);
      return;
    }
    const order = childOrder(children, board.source.blockers ? await board.source.blockers(children) : null);
    for (const child of order.keys) await add(child, key);
  };
  for (const key of keys) await add(key);
  return refuseTaken(board, tickets);
}

/**
 * The first of `tickets` another instance holds, as the answer a queue route refuses with (A11-144, A11-168). A ticket in work with no run here is read again, with
 * its claim, and decided on what the tracker says now: one moved to Todo since the list was read, or claimed by this instance, is queued, with the copy just read. A tracker
 * that cannot be asked is a 503, never "taken": the board does not say another instance holds a ticket it could not read.
 */
async function refuseTaken(board: Pick<Board, "settings" | "source" | "store" | "known" | "claimant">, tickets: readonly Ticket[]): Promise<TakenCheck> {
  const checked: Ticket[] = [];
  for (const listed of tickets) {
    // Every ticket in work with no run here is read again, not only one the list marked taken: a list whose claims could not be read marked nothing, and the board does not
    // queue a ticket another instance may hold on a read that failed.
    if (holdsRun(board, listed.key) || !inWork(listed, board.settings.takenStates)) {
      checked.push(listed);
      continue;
    }
    const read = await readHolder(board.source, listed.key);
    if ("status" in read) return { refusal: read, tickets };
    rememberHolder(board, read.ticket, read.claimant);
    const state = takenState(read.ticket, board.settings.takenStates, read.claimant, board.claimant());
    if (state !== null && read.claimant !== undefined) return { refusal: { status: 409, error: takenRefusal(read.ticket.key, state, read.claimant) }, tickets };
    checked.push(read.ticket);
  }
  return { refusal: null, tickets: checked };
}

/**
 * The ticket and its latest claim as the tracker says them now, or the 503 a queue route answers with when it cannot be asked. A ticket the tracker has none of throws as
 * `queuedTicket` does, so a route's own error handling words it.
 */
async function readHolder(source: TicketSource, key: string): Promise<Readonly<{ ticket: Ticket; claimant: string | undefined }> | Refusal> {
  let ticket: Ticket | null;
  try {
    ticket = await source.read(key);
  } catch (err) {
    return unreadable(key, err);
  }
  if (ticket === null) throw new Error(`no ticket ${key}`);
  try {
    return { ticket, claimant: source.claims === undefined ? undefined : (await source.claims([key])).get(key) };
  } catch (err) {
    return unreadable(key, err);
  }
}

/** Keep what the tracker just said of `ticket` and its latest claim, so the list and the queue routes after it decide on the same copy. */
function rememberHolder({ known }: Pick<Board, "known">, ticket: Ticket, claimant: string | undefined): void {
  known.tickets.set(ticket.key, ticket);
  if (claimant === undefined) known.claims.delete(ticket.key);
  else known.claims.set(ticket.key, claimant);
}

/**
 * The ticket a queue route adds: the page's copy, else the tracker's. A ticket with an open decision is queued like any other, and its planner settles it (A11-257).
 * Throws when the tracker has no such ticket: `of` names the parent it is a sub-issue of, when it is one.
 */
async function queuedTicket({ known, source }: Pick<Board, "known" | "source">, key: string, of?: string): Promise<Ticket> {
  const copy = known.tickets.get(key);
  if (copy !== undefined) return copy;
  const fresh = await source.read(key);
  if (fresh === null) throw new Error(of === undefined ? `no ticket ${key}` : `no ticket ${key}, a sub-issue of ${of}`);
  return fresh;
}

/** The route table: each request is answered by the first group that names its method and path, and a path none names is a 404. */
async function routeApi(board: Board, method: string, path: string, body: Json, query: URLSearchParams): Promise<[number, unknown]> {
  return (await readRoute(board, method, path, query))
    ?? (await postRoute(board, method, path, body))
    ?? (await writerRoute(board, method, path, body))
    ?? (await settingsEditRoute(board, method, path, body))
    ?? (await pluginActionRoute(board, method, path, body))
    ?? (await queueActionRoute(board, method, path, body))
    ?? (await mcpRoutes(mcpDepsOf(board), method, path, body, query))
    ?? readinessAnswer(board, method, path, body)
    ?? afterMergeRoute({ stateDir: board.settings.stateDir, now: board.now }, method, path, body)
    ?? lessonsRoute({ stateDir: board.settings.stateDir, on: board.settings.lessons === true }, method, path, body)
    ?? sessionAsksRoute({ stateDir: board.settings.stateDir, now: board.now, queue: board.store.get }, method, path, query)
    ?? sessionAnswerRoute({ stateDir: board.settings.stateDir, now: board.now, queue: board.store.get }, method, path, body)
    ?? boardSignalsRoute({ stateDir: board.settings.stateDir, now: board.now }, method, path)
    ?? [404, { error: `no route ${method} ${path}` }];
}

/**
 * What the MCP routes act on (A11-476, A11-477): the tracker, the clock, the code host, and the repositories a bare `repo#n` is resolved against, the dependency sweep's when a test names them, else the reviewer gate's;
 * the pool's read of a run's terminal (A11-479), when the pool has one; the address of the board's page (A11-480), from the exposure, as the terminal's is; and the host file a setting is read and set in (A11-504).
 */
function mcpDepsOf(board: Board): McpRouteDeps {
  const { deps } = board;
  const { readPane } = board.pool;
  return { source: board.source, now: board.now, codeHost: deps.codeHost, repositories: async () => deps.repositories?.() ?? gateRepositories(deps.settings.clones),
    pageAddress: () => pageAddressOf(deps.exposure, deps.settings.uiPort), ...(readPane === undefined ? {} : { pane: readPane }), settings: settingKeysOf(board), ...limitNotesOf(board) };
}

/** What the write route tells of the tracker's plan limit (A11-535), into `stateDir`'s record at `now`: a refused new ticket is reported in `needs_attention` at once, and a filed one ends the report. */
function limitNotesOf({ settings: { stateDir }, now }: Pick<Board, "settings" | "now">): Pick<McpRouteDeps, "noteRefused" | "noteFiled"> {
  return { noteRefused: (message) => noteRefused(stateDir, message, now()), noteFiled: () => noteFiled(stateDir) };
}

/** The repositories the board works in, as the reviewer gate names them (the clones' origins read first), or none when the gate does not load: a bare `repo#n` then names no repository, and the refusal says so. */
async function gateRepositories(clones: TicketSettings["clones"]): Promise<readonly string[]> {
  try {
    return reviewedRepositoriesOf(clones, await warmOrigins(clones));
  } catch (err) {
    void err; // a host without a loadable gate names its repositories nowhere else
    return [];
  }
}

/** What `agent-org mcp`'s `config` reads and sets a host setting through (A11-504): the host file and the queue file this board reads, and the Settings page's own view of them, read by the page's own `GET /api/settings`. */
function settingKeysOf(board: Board): NonNullable<McpRouteDeps["settings"]> {
  const { paths } = board;
  return { hostPath: paths.hostPath ?? hostFilePath(), ...(paths.queuePath === undefined ? {} : { queuePath: paths.queuePath }), exists: existsSync,
    view: async () => ((await readRoute(board, "GET", "/api/settings", new URLSearchParams())) as [number, View])[1] };
}

/** The routes that act on one queued run: amend, remove, retry, approve, respond, answer, start anyway, stop, close, dismiss, and apply or discard its edit; and a decision for its ticket, which needs no run. */
async function queueActionRoute(board: Board, method: string, path: string, body: Json): Promise<[number, unknown] | undefined> {
  const { store, pool, now, wake } = board;
  const action = /^\/api\/queue\/([A-Za-z0-9_-]+)\/(amend|remove|retry|approve|respond|talk|start-anyway|stop|close|dismiss|apply-edit|discard-edit|answer|decision)$/.exec(path);
  if (method === "POST" && action) {
    const [, key, verb] = action;
    if (verb === "answer") return answerRoute(board, key, body);
    // A person's decision appended to the ticket's Decisions with no run waiting on one (A11-467): the tracker is written, and the queue is not.
    if (verb === "decision") return decisionRoute({ source: board.source, now }, key, body);
    if (verb === "amend") store.set(amend(store.get(), key, validChange(body, ["model", "effort"])));
    // The pool's, like Dismiss: a queued run's ticket is put back before the run leaves the queue.
    if (verb === "remove") await pool.remove(key);
    // The pool's, like Respond: a parked run's workspace is closed first, a `wrong-repo` naming the organisation's repository is queued there, and a run that cannot be retried is a 409 that says why, not a 200 (A11-355).
    if (verb === "retry") {
      if (pool.retry === undefined) throw new Error("this board takes no retry");
      try {
        await pool.retry(key);
      } catch (error) {
        return [409, { error: String((error as Error)?.message ?? error) }];
      }
    }
    if (verb === "approve") store.set(approve(store.get(), key, now()));
    // The pool's, like Close: a parked run's workspace is closed before its round is queued, and a refusal is named (A11-154).
    if (verb === "respond") await pool.respond(key);
    // The pool's: a talk session needs a saved session to resume, and says so when there is none.
    if (verb === "talk") pool.talk?.(key);
    // A person's override of the overlap wait, which the board records on the run and logs (A11-125).
    if (verb === "start-anyway") {
      store.set(startAnyway(store.get(), key, now()));
      process.stderr.write(`ticket:serve: ${key} starts anyway: a person overrode its overlap with ${store.get().entries.find((e) => e.ticket.key === key)?.overlapOverride?.holder ?? "a run"}\n`);
    }
    if (verb === "stop") pool.stop(key);
    if (verb === "close") await pool.close(key);
    // The pool's, like Close: a parked run's workspace is closed before the run leaves the board.
    if (verb === "dismiss") await pool.dismiss(key);
    // The pool's: Apply re-reads the ticket before it writes, and Discard drops the proposal the queue holds (A11-91). Only a person's request does either.
    if (verb === "apply-edit") await pool.applyEdit(key);
    if (verb === "discard-edit") pool.discardEdit(key);
    wake();
    return [200, queueView(board)];
  }
  return undefined;
}

/**
 * A person's answer to the run waiting on them (A11-250): `{ answer, who? }`. The pool writes it into the ticket's Decisions and then sends it to the run. The answer is the queue and what the pool did: `written`, `delivered`
 * and, when the run was not told, `why`. A refusal is a 400 with its reason; an answer in the ticket that herdr would not take to the run is a 502, which says so.
 */
async function answerRoute(board: Board, key: string, body: Json): Promise<[number, unknown]> {
  const { pool, wake } = board;
  if (pool.answer === undefined) throw new Error("this board takes no answers");
  if (typeof body.answer !== "string") throw new Error("answer must be the text of the person's answer");
  if (body.who !== undefined && typeof body.who !== "string") throw new Error("who must be the name the answer is recorded under");
  try {
    const answered = await pool.answer(key, { answer: body.answer, ...(body.who === undefined ? {} : { who: body.who }) });
    wake();
    return [200, { ...queueView(board), ...answered }];
  } catch (error) {
    if (!(error instanceof AnswerNotDelivered)) throw error;
    wake();
    return [502, { error: error.message, written: true, delivered: false }];
  }
}

/**
 * A change to a run's model or effort, or to the settings', names only what it changes, and each part is held to the rules queueing uses.
 * `parts` are the ones this change may name: a queued run has no planning choice of its own to change.
 */
function validChange<P extends keyof SavedChoice>(body: Json, parts: readonly P[]): Partial<Pick<SavedChoice, P>> {
  const named = parts.filter((part) => body[part] !== undefined).map((part) => [part, String(body[part])] as const);
  for (const [part, value] of named) CHOICE_PARTS[part](value);
  return Object.fromEntries(named) as Partial<Pick<SavedChoice, P>>;
}

/**
 * The Plugins section's actions (A11-163): install, enable, disable and uninstall a plugin, written as `agent-org plugin` writes them, through the one writer. A refusal is the CLI's sentence and
 * nothing is written. The change takes effect when the board restarts, which the answer says. `/api/plugins/secret` stores a secret typed on the page (A11-445): its answer and its refusals never
 * carry the value, and nothing on this route logs the body.
 */
async function pluginActionRoute(board: Board, method: string, path: string, body: Json): Promise<[number, unknown] | undefined> {
  if (method !== "POST" || (path !== "/api/plugins/action" && path !== "/api/plugins/secret")) return undefined;
  try {
    return [200, path === "/api/plugins/secret" ? await board.plugins.secret(body) : await board.plugins.act(body)];
  } catch (error) {
    if (!(error instanceof PluginCommandRefusal) && !(error instanceof SecretRefusal)) throw error;
    return [400, { error: error.message }];
  }
}

/**
 * The Settings page's edits: a preview, a save and a restore of one file, each checked by the readers (`settings-edit.ts`). They sit beside the other
 * writes, so they are behind the instance's key and its same-origin refusal, and a file is named here by its kind, never by a path a request gives.
 */
async function settingsEditRoute(board: Board, method: string, path: string, body: Json): Promise<[number, unknown] | undefined> {
  const edit = /^\/api\/settings\/(preview|save|restore)$/.exec(path);
  if (method !== "POST" || !edit) return undefined;
  const options = { hostPath: board.deps.hostPath ?? hostFilePath(), queuePath: board.deps.queuePath };
  const file = editFileOf(body.file);
  if (edit[1] === "restore") return [200, await restoreBackup(options, file)];
  const changes = changesOf(body.changes);
  if (edit[1] === "preview") return [200, await previewEdit(options, file, changes)];
  const confirmed = Array.isArray(body.confirmed) ? body.confirmed.map(String) : [];
  return [200, await saveEdit(options, file, changes, { base: String(body.base ?? ""), confirmed })];
}

/** The file a Settings edit names: the host file or the primary project's declaration, and no other. */
function editFileOf(value: unknown): EditFile {
  if (value === "host.json" || value === "project.json") return value;
  throw new Error("file must be host.json or project.json");
}

/** The changes a Settings edit names: each a key with its value, or with `remove: true`. */
function changesOf(value: unknown): Change[] {
  if (!Array.isArray(value)) throw new Error("changes must be a list of { key, value } or { key, remove: true }");
  return value.map((change): Change => {
    if (!isObject(change) || typeof change.key !== "string") throw new Error("each change names a key");
    if (change.remove === true) return { key: change.key, remove: true };
    if (change.value === undefined) throw new Error(`${change.key} names no value, and is not removed`);
    return { key: change.key, value: change.value };
  });
}

/** The new-ticket request routes: a request is queued, and a run is stopped or dismissed. The board makes the tickets when a run's drafts are read. */
async function writerRoute(board: Board, method: string, path: string, body: Json): Promise<[number, unknown] | undefined> {
  const { deps, settings, source, store, pool, now, wake } = board;
  if (method === "POST" && path === "/api/writer") {
    // A new-ticket request: a run of the ticket writer, which leaves drafts, and the board makes a ticket from each one when the run ends.
    if (settings.writer === null) throw new Error("this machine names no tickets.writer, so it writes no tickets: name one in the host file");
    const request = typeof body.request === "string" ? body.request.trim() : "";
    if (request === "" || request.length > WRITER_REQUEST_CHARS) throw new Error(`a request is 1 to ${WRITER_REQUEST_CHARS} characters`);
    const mode = body.mode === undefined ? "quick" : body.mode;
    if (mode !== "quick" && mode !== "grill") throw new Error("mode must be \"quick\" or \"grill\"");
    if (mode === "grill" && settings.terminal === null) throw new Error("grill needs tickets.terminal, where the run's terminal opens: name it in the host file, or choose quick");
    const form = writerForm(body, settings);
    const placement = writerPlacement(body, form);
    // The model and effort are read now and stamped on the request, so a change in Settings reaches the next request, and this one keeps its own.
    const saved = readChoice(deps.choicePath);
    const queueAfter = queueAfterOf(body, saved);
    if (form.parent !== undefined && (await source.read(form.parent)) === null) throw new Error(`no ticket ${form.parent}`);
    const model = saved.writerModel ?? settings.writer.model;
    const effort = saved.writerEffort ?? settings.writer.effort;
    store.set(queueWriter(store.get(), { id: `w${now().toString(36)}`, request, mode, placement, form, model, effort, ...(queueAfter === undefined ? {} : { queueAfter }) }, now()));
    wake();
    return [200, writersViewOf(store.get())];
  }
  if (method === "POST" && path === "/api/grill-ticket") {
    // A Grill on a ticket that holds an open decision, or a screen's behaviour to grill (A11-134), is a person's own choice (A11-257): the New ticket Grill in a terminal, with the ticket on the run.
    // The run files nothing; its answers are written into the ticket when it ends decided (`pool-board-runs.ts`).
    if (settings.writer === null) throw new Error("this machine names no tickets.writer, so it writes no tickets: name one in the host file");
    if (settings.terminal === null) throw new Error("Grill needs a terminal: name tickets.terminal in the host file");
    const key = String(body.key ?? "");
    if (!TICKET_KEY.test(key)) throw new Error(`key must be a ticket's key, such as A11-12, not ${key}`);
    const ticket = await source.read(key);
    if (ticket === null) throw new Error(`no ticket ${key}`);
    if (sectionsNeeded(ticket).length === 0) throw new Error(`${key} has no open decision and no screen behaviour to grill`);
    const saved = readChoice(deps.choicePath);
    const model = saved.writerModel ?? settings.writer.model;
    const effort = saved.writerEffort ?? settings.writer.effort;
    store.set(queueWriter(store.get(), { id: `w${now().toString(36)}`, request: `Grill ${key}`, mode: "grill", placement: "auto", form: {}, model, effort, ticket: key,
      startedFrom: ticket.description }, now()));
    wake();
    return [200, writersViewOf(store.get())];
  }
  if (method === "POST" && path === "/api/writer/dismiss-finished") {
    // The notification centre's Clear all: the finished requests the page lists (`ids`; all of them when it names none) go in one write, and a request still under way is left as it is.
    // Ids that are present but not a list of strings are refused, never read as "none named", which would clear work the caller did not name.
    if (body.ids !== undefined && !(Array.isArray(body.ids) && body.ids.every((id) => typeof id === "string"))) throw new Error("ids must be a list of new-ticket request ids");
    store.set(dismissFinishedWriters(store.get(), body.ids as string[] | undefined));
    wake();
    return [200, writersViewOf(store.get())];
  }
  const writer = /^\/api\/writer\/([A-Za-z0-9_-]+)\/(stop|dismiss)$/.exec(path);
  if (method === "POST" && writer) {
    const [, run, verb] = writer;
    if (writerOf(store.get(), run) === undefined) throw new Error(`no new-ticket request ${run}`);
    if (verb === "stop") pool.stopWriterRun(run);
    if (verb === "dismiss") store.set(dismissWriter(store.get(), run));
    wake();
    return [200, writersViewOf(store.get())];
  }
  return undefined;
}

/**
 * The choices a new-ticket request's form made, each one checked: a repository the machine has, a priority the drafts may name, a ticket's key. The
 * fields left out are not requirements. Throws naming the field at fault.
 */
function writerForm(body: Json, settings: TicketSettings): Readonly<Record<string, string | undefined>> {
  const text = (name: string): string | undefined => {
    if (body[name] === undefined || body[name] === "") return undefined;
    if (typeof body[name] !== "string") throw new Error(`${name} must be text`);
    return String(body[name]).trim() || undefined;
  };
  const repo = text("repo");
  if (repo !== undefined && !(repo in settings.clones)) throw new Error(`repo must be one of ${Object.keys(settings.clones).join(", ")}, not ${repo}`);
  const priority = text("priority");
  if (priority !== undefined && !(PRIORITIES as readonly string[]).includes(priority)) throw new Error(`priority must be one of ${PRIORITIES.join(", ")}, not ${priority}`);
  const parent = text("parent");
  if (parent !== undefined && !TICKET_KEY.test(parent)) throw new Error(`parent must be a ticket's key, such as A11-12, not ${parent}`);
  return Object.fromEntries(Object.entries({ project: text("project"), repo, goal: text("goal"), priority, parent }).filter(([, value]) => value !== undefined));
}

/**
 * Who places a new-ticket request's ticket (A11-199), from the body's `placement` and the choices `writerForm` read. A body that names no placement is read as
 * the form implies, so a caller from before placement keeps its behaviour. An `auto` request that names a choice is refused rather than dropped, so a caller
 * that thinks it placed a ticket learns it did not. Throws naming the fault.
 */
function writerPlacement(body: Json, form: WriterRun["form"]): Placement {
  if (body.placement === undefined) return placementOf(form);
  if (body.placement !== "auto" && body.placement !== "manual") throw new Error("placement must be \"auto\" or \"manual\"");
  if (body.placement === "auto" && placementOf(form) === "manual") {
    throw new Error("auto placement names no project, repository, goal, priority or parent: send placement manual to name them");
  }
  return body.placement;
}

/**
 * The queue defaults a request that asked "Queue them" is stamped with (A11-420): the saved choice's `model` and `effort`, read now, so a Settings change reaches the next request and
 * this one keeps its own, and planned first. Undefined for a request that keeps its tickets in the backlog. Throws naming the allowed values for any other `after`.
 */
function queueAfterOf(body: Json, saved: SavedChoice): QueueAfter | undefined {
  const after = body.after === undefined ? "backlog" : body.after;
  if (!(AFTER_WRITING as readonly unknown[]).includes(after)) throw new Error(`after must be ${AFTER_WRITING.map((value) => `"${value}"`).join(" or ")}, not ${JSON.stringify(after)}`);
  return after === "queue" ? { model: saved.model, effort: saved.effort, plan: true } : undefined;
}

/** The POST routes that queue tickets, save the choice and settings, change the queue's pause and cap, and mint the terminal's pairing code. */
async function postRoute(board: Board, method: string, path: string, body: Json): Promise<[number, unknown] | undefined> {
  const { deps, settings, source, store, now, wake, queueTickets } = board;
  if (method === "POST" && path === "/api/terminal-pair") {
    // Minted here, on the terminal's own machine, and handed to the page's service only for a paired browser that follows a worker link (A11-93).
    if (deps.mintTerminal !== undefined) return [200, await deps.mintTerminal()];
    const machineName = await servedName(deps.exposure);
    return [200, await mintTerminalCode(settings, localTerminalPort(settings.terminal, machineName), { home: homedir(), read: readOrNull, request: fetch, timeoutMs: TERMINAL_PAIR_MS })];
  }
  if (method === "POST" && path === "/api/terminal-run") return [200, await terminalRunFor(board, body)];
  if (method === "POST" && path === "/api/queue") {
    const choice = validRunChoice(body);
    const keys = Array.isArray(body.keys) ? body.keys.map(String) : [];
    const taken = await checkedForQueue(board, keys);
    if (taken.refusal !== null) return [taken.refusal.status, { error: taken.refusal.error }];
    const choices = queueTickets(taken.tickets, choice, { plan: body.plan === true, again: true, keepExisting: body.keepExisting === true });
    return [200, { ...queueView(board), choices }];
  }
  if (method === "POST" && path === "/api/queue-children") {
    // A parent is never queued itself (`queue.ts`'s `refuseParents`): this queues its open sub-issues in its place (A11-76). The parent is
    // read afresh, so a sub-issue finished since the list was read is not queued; one the list holds is not read again. The order is the
    // tracker's blocking relations among them where it can say, or identifier order, which the answer's note then names. A sub-issue that
    // is itself a parent is left out, and named: its own row offers its children. One already on the queue keeps its place.
    const choice = validRunChoice(body);
    const key = String(body.key ?? "");
    const parent = await source.read(key);
    if (parent === null) throw new Error(`no ticket ${key}`);
    const children = parent.children ?? [];
    if (children.length === 0) throw new Error(`${key} has no open sub-issues: queue it as it is`);
    const order = childOrder(children, source.blockers ? await source.blockers(children) : null);
    const read: Ticket[] = [];
    for (const child of order.keys) read.push(await queuedTicket(board, child, key));
    const nested = read.filter((ticket) => (ticket.children?.length ?? 0) > 0).map((ticket) => ticket.key);
    const tickets = read.filter((ticket) => !nested.includes(ticket.key));
    const taken = await refuseTaken(board, tickets);
    if (taken.refusal !== null) return [taken.refusal.status, { error: taken.refusal.error }];
    queueTickets(taken.tickets, choice, { plan: body.plan === true });
    const left = nested.length === 0 ? null : `${nested.join(", ")} ${nested.length === 1 ? "is itself a parent" : "are themselves parents"}, so not queued: queue ${nested.length === 1 ? "its" : "their"} children from ${nested.length === 1 ? "its" : "their"} own row`;
    const note = [order.note, left].filter((part) => part !== null).join("; ") || null;
    const view: QueueChildrenView = { queue: queueView(board), keys: taken.tickets.map((ticket) => ticket.key), note };
    return [200, view];
  }
  if (method === "POST" && path === "/api/choice") {
    // Only the part named is changed, so two pages open at once cannot undo each other's other half.
    const change = validChange(body, ["model", "effort", "planModel", "planEffort", "writerModel", "writerEffort"]);
    if (Object.keys(change).length === 0) throw new Error("name a model or an effort to change");
    const choice = applyChange(readChoice(deps.choicePath), change);
    writeChoice(deps.choicePath, choice);
    const view: ChoiceView = { choice };
    return [200, view];
  }
  if (method === "POST" && path === "/api/publish") {
    if (settings.publish === null) throw new Error("this machine names no tickets.publish (or its publisher is disabled), so it publishes nothing");
    store.set(queuePublish(store.get(), Array.isArray(body.keys) ? body.keys.map(String) : [], now(), settings.publishWhen));
    wake();
    return [200, queueView(board)];
  }
  if (method === "POST" && path === "/api/paused") {
    if (typeof body.paused !== "boolean") throw new Error("paused must be true or false");
    store.set(body.paused ? pauseQueue(store.get()) : resumeQueue(store.get()));
    wake();
    return [200, queueView(board)];
  }
  if (method === "POST" && path === "/api/interventions") return [200, recordFix(board, body)];
  if (method === "POST" && path === "/api/max") {
    store.set(setMax(store.get(), Number(body.max)));
    wake();
    return [200, queueView(board)];
  }
  return undefined;
}

/** The name the exposure answers to on this machine, or null when it has none: an exposure that serves nothing is not asked. */
async function servedName(exposure: Exposure | undefined): Promise<string | null> {
  return exposure === undefined || exposure.ports() === null ? null : exposure.machineName();
}

/** The choice with `change` made to it. A writer part changed to "" is cleared, so the file names no value for it again. */
function applyChange(choice: SavedChoice, change: Partial<SavedChoice>): SavedChoice {
  const { writerModel, writerEffort, ...kept } = { ...choice, ...change };
  return { ...kept, ...(writerModel ? { writerModel } : {}), ...(writerEffort ? { writerEffort } : {}) };
}

/** Written beside the file and renamed over it, so the request thread, which reads it for `/api/config`, never reads half of it (A11-282). */
function writeChoice(path: string, choice: SavedChoice): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.next`, `${JSON.stringify(choice)}\n`);
  renameSync(`${path}.next`, path);
}

function validRunChoice(body: Json): RunChoice {
  const model = String(body.model ?? "");
  const effort = String(body.effort ?? "");
  checkModel(model);
  checkEffort(effort);
  return { model, effort };
}

function checkEffort(effort: string): void {
  if (!EFFORTS.includes(effort)) throw new Error(`effort must be one of ${EFFORTS.join(", ")}`);
}

function checkModel(model: string): void {
  if (!MODELS.includes(model)) throw new Error(`model must be one of ${MODELS.join(", ")}`);
}

/**
 * A chairman session's fix made by hand, counted with the Needs-you cards in the health number (A11-257). The tally is a count: what was fixed is required, so a fix is never recorded blind, and `key` is the ticket
 * it was for, when it was for one. The board's log keeps both words, since the tally keeps neither. Answers the view after it.
 */
function recordFix({ store, now }: Pick<Board, "store" | "now">, body: Json): InterventionsView {
  if (typeof body.what !== "string" || body.what.trim() === "") throw new Error("say what was fixed by hand: { \"what\": \"<what>\", \"key\": \"<ticket, optional>\" }");
  if (body.key !== undefined && typeof body.key !== "string") throw new Error("key must be a ticket key, or left out");
  store.set(countFix(store.get(), now()));
  process.stderr.write(`ticket:serve: a fix made by hand is counted${body.key === undefined ? "" : ` for ${body.key}`}: ${body.what.trim()}\n`);
  return interventionsView(store.get(), now());
}

/**
 * What the board is told of the update: the version this instance runs, the breaking update that drains, read from the drain record each time it is asked (A11-169), and `next`, the version a
 * normal or breaking update is moving to while `agent-org update` holds its lock (A11-217), which the page reads to know a restart is an update's. A checkout install has no tool folder, so no `next`.
 */
function updateReader(deps: BoardDeps, store: Pick<Board["store"], "get">): Board["update"] {
  const drainStore = deps.poolDeps?.drain ?? defaultDrainStore();
  const version = deps.version === undefined ? runningToolVersion() : deps.version;
  const reads = toolFolderReads(toolDir(process.env, homedir()));
  const next = deps.next ?? (() => nextVersion(version, reads));
  // A folder that cannot be read while an update builds is no reason to fail the queue read: the page then has no target, as before.
  const nextOrNull = (): string | null => {
    try {
      return next();
    } catch {
      return null;
    }
  };
  return () => ({ version, note: updateNoteOf(drainStore.read(), store.get()), next: nextOrNull() });
}

/** The daily retro's sweep over a board made by {@link createBoard} (A11-432): it reads the queue's run logs and asks `claude` without holding the loop. `serve` schedules it with the feedback sweeps. */
export function retroOf(board: Pick<ReturnType<typeof createBoard>, "store">, deps: BoardDeps): () => Promise<void> {
  const { settings } = deps;
  return retroSweep({
    on: () => settings.lessons === true, stateDir: settings.stateDir, runLog: () => board.store.get().runLog ?? {}, ask: askClaude(realExecAsync, settings.stateDir),
    now: deps.now ?? Date.now, log: (line) => process.stderr.write(`ticket:serve: ${line}\n`),
  });
}

/**
 * The sweep over a ticket that holds queued runs back, is In Progress and has no run (A11-347), over a board made by {@link createBoard}: it completes the ticket whose pull requests all merged, one of them closing it, and queues
 * any other on the saved choice. `serve` schedules it with the feedback sweeps (`startFeedbackSweeps`).
 */
export function idleBlockersOf(board: Pick<ReturnType<typeof createBoard>, "store" | "queueTickets">, deps: BoardDeps): () => Promise<void> {
  const { settings, source } = deps;
  return idleBlockerSweep({
    source, store: board.store, queueTickets: board.queueTickets, takenStates: settings.takenStates, claimant: () => claimantOf(settings),
    runChoice: () => { const { model, effort } = readChoice(deps.choicePath); return { model, effort }; }, log: (line) => process.stderr.write(`ticket:serve: ${line}\n`),
  });
}

/**
 * The idle fill's sweep (A11-559), over a board made by {@link createBoard}: free slots that have stayed free for more than 15 minutes with nothing queued able to start are filled from the tracker's ready tickets, by priority then age,
 * on the saved choice, within `tickets.idleFill.perDay` a UTC day. `serve` schedules it with the feedback sweeps (`startFeedbackSweeps`).
 * @param board the board's store, its one queue add and its pool
 * @param deps what the board was made with: the tracker, the settings, the clock, the saved choice's file and the pool's host reading
 */
export function idleFillOf(board: Pick<ReturnType<typeof createBoard>, "store" | "queueTickets" | "pool">, deps: BoardDeps): () => Promise<void> {
  const { settings, source } = deps;
  const host = deps.poolDeps?.load ?? (() => ({ load: loadavg()[0], cores: availableParallelism() }));
  return idleFillSweep({
    source, store: board.store, queueTickets: board.queueTickets, settings: () => settings.idleFill, ticketLabel: () => trackerLabelOf(settings), clones: () => Object.keys(settings.clones),
    takenStates: settings.takenStates, claimant: () => claimantOf(settings), host, held: () => (board.pool.held?.() ?? null) !== null, now: deps.now ?? Date.now, ledger: fileLedger(settings.stateDir),
    runChoice: () => { const { model, effort } = readChoice(deps.choicePath); return { model, effort }; },
    signals: (signals) => setSignals(settings.stateDir, "idle-fill", signals), log: (line) => process.stderr.write(`ticket:serve: ${line}\n`),
  });
}

/**
 * The label the tracker block names the instance's tickets by (`tickets.providers.tracker.ticketLabel`), or null when it names none.
 * @param settings the board's settings
 */
function trackerLabelOf(settings: TicketSettings): string | null {
  const label = settings.providers.blocks.tracker.settings.ticketLabel?.value;
  return typeof label === "string" && label.trim() !== "" ? label.trim() : null;
}

/**
 * The sweep for the health signal `unrouted-human-wait` (A11-461), over a board made by {@link createBoard}: it fires the signal for a wait on a person that names no item of the escalation list, and files, or comments on, the ticket of its kind. Its `requests`
 * go to the dependency sweep ({@link dependencyUpdatesOf}), which asks the writer for them. `serve` schedules `sweep` with the feedback sweeps.
 */
export function unroutedWaitsOf(board: Pick<ReturnType<typeof createBoard>, "store">, deps: BoardDeps): WaitSweep {
  return boardUnroutedWaits({ store: board.store, source: deps.source, queuePath: deps.queuePath, stateDir: deps.settings.stateDir, now: deps.now ?? Date.now });
}

/**
 * The sweep that turns a Dependabot major, or a group that stays red, into a ticket by the writer path (A11-255), over a board made by {@link createBoard}. `serve` schedules it with the feedback sweeps
 * (`startFeedbackSweeps`).
 */
export function dependencyUpdatesOf(board: Pick<ReturnType<typeof createBoard>, "store" | "queueTickets" | "wake">, deps: BoardDeps, waits?: Pick<WaitSweep, "requests">): () => Promise<void> {
  const { settings, source, codeHost, queuePath, repositories } = deps;
  return boardDependencySweep({ settings, source, codeHost, queuePath, repositories, store: board.store, queueTickets: board.queueTickets, wake: board.wake, choice: () => readChoice(deps.choicePath), now: deps.now ?? Date.now, ...(waits === undefined ? {} : { moreRequests: waits.requests }) });
}

if (import.meta.url === pathToFileURL(process.argv[1] ? realpathSync(process.argv[1]) : "").href) {
  serve().catch((err) => {
    process.stderr.write(`ticket:serve: ${String((err as Error)?.message ?? err)}\n`);
    process.exit(1);
  });
}
