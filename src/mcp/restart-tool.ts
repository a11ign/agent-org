// @ts-check
// module: `agent-org mcp`'s restart_board (A11-504) -- the board's instance and page services restarted from this process, once no run is live, and waited for until the board answers again
//
// FROM HERE, NEVER FROM INSIDE THE INSTANCE. An instance that restarts itself is killed before it can answer the call. This server runs on the host as the same user (`ssh <host> agent-org mcp`), outside the
// instance's service, so it restarts the instance as the watchdog does (`restartService`), and then waits, bounded, for `GET /api/health` to answer again. A key read only when the board starts
// (`config` names it) is in force once this answers.
//
// NEVER UNDER A LIVE RUN. A restart while a run starts or runs breaks it, so the queue is read first, and any run `starting` or `running` refuses the restart, naming each: the board's `live` list, by the rule
// `agent-org update` counts live runs by, so a writer run of any mode and the publish run count too. A queue that cannot be read, or lists no `live` (an older board), refuses it: nothing then shows that no run is live. `pause` keeps new runs from starting until the live ones finish.
//
// A RUN THAT BEGINS BETWEEN THE CHECK AND THE RESTART IS NOT CUT OFF: the instance's own stop holds it. The restart sends the instance SIGTERM, and from that moment its pool starts nothing (`endStarts`;
// every start, a ticket run's, a round's, a publish run's and a writer run's, asks `fillState.isStopping()` after each wait, A11-504), and it waits up to `STARTS_WAIT_MS` for the runs already starting before it
// exits (A11-363). A run that had started lives on in herdr's own service and the next instance adopts it (`pool-readopt.ts`); one not yet recorded as starting stays queued for the next instance.
//
// THE INSTANCE, THEN THE PAGE: `ticket:serve` and `ticket:ui` both read a `board` key when they start. The page is restarted only when its service is running. herdr is never restarted, so the workers' panes
// survive. No Decisions entry: the restart changes the board itself, as `pause` does, and needs only `confirm: true`.
import { defaultServiceDeps, restartService, type ServiceName, type ServiceState, serviceState } from "../install/service.ts";
import { actionTool } from "./action-tools.ts";
import { type Args, CONFIRM_SCHEMA, confirmRefusal, objectSchema } from "./args.ts";
import { type BoardClient, failureText } from "./board-client.ts";
import { type QueueRead, readHealth, readQueue } from "./board-reads.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";

/** The board's services as this tool restarts them: `instance` and `ui`. */
type BoardService = Extract<ServiceName, "instance" | "ui">;

/** How this tool reaches the host's services: restart one (THROWS the service manager's sentence), and read whether one runs. */
export type ServiceControl = Readonly<{ restart: (name: BoardService) => void; state: (name: BoardService) => ServiceState }>;

/** What `restart_board` needs: the board, the host's services, a wait and the clock. */
export type RestartDeps = Readonly<{ board: BoardClient; services: ServiceControl; sleep: (ms: number) => Promise<void>; now: () => number }>;

/** How long the board is waited for after the restart, and how often it is asked. */
export const HEALTH_WAIT_MS = 90_000;
export const HEALTH_EVERY_MS = 3_000;

/** This host's services, as the watchdog restarts them. */
export function hostServices(): ServiceControl {
  return { restart: (name) => restartService(name, defaultServiceDeps()), state: (name) => serviceState(name, defaultServiceDeps()) };
}

const refused = (text: string): ToolAnswer => ({ text, isError: true });

/** The restart_board tool, over `deps`. */
export function restartTools(deps: RestartDeps): Tool[] {
  return [
    actionTool({ name: "restart_board", title: "Restart the board", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: objectSchema({ confirm: CONFIRM_SCHEMA }, ["confirm"]),
      description: "Restart the board's instance service, and its page's when that runs, so a setting read only when the board starts is in force; then wait up to 90 s for the board to answer again. "
        + "Refused while any run is starting or running, naming each: pause first and wait for them. herdr and the workers' panes are left alone. Needs confirm: true." }, (args) => restartBoard(deps, args)),
  ];
}

/** `restart_board(confirm)`: refused while a run is live; else the instance restarted, then the page when it runs, then the board waited for. */
async function restartBoard(deps: RestartDeps, args: Args): Promise<ToolAnswer> {
  const refusal = confirmRefusal(args, "restarting the board") ?? (await liveRefusal(deps.board));
  if (refusal !== null) return refusal;
  const since = deps.now();
  const failed = instanceRestartRefusal(deps.services);
  if (failed !== null) return failed;
  const restarted = restartPage(deps.services);
  const seconds = await secondsUntilAnswering(deps, since);
  return seconds === null
    ? refused(`${restarted}, but the board has not answered for ${HEALTH_WAIT_MS / 1000} s: board_log(kind: "error") says why`)
    : { text: `${restarted}; the board answers again after ${seconds} s` };
}

/** The refusal while runs are live, naming each with its phase, or null when none is. A queue that cannot be read, or that does not list its live runs (an older board), refuses: nothing shows that none is live. */
async function liveRefusal(board: BoardClient): Promise<ToolAnswer | null> {
  const queue = await queueOrRefusal(board);
  return "text" in queue ? queue : listedLiveRefusal(queue.live);
}

/** The queue's `live` list, or the refusal when `board`'s queue cannot be read. */
async function queueOrRefusal(board: BoardClient): Promise<Pick<QueueRead, "live"> | ToolAnswer> {
  try {
    return { live: (await readQueue(board)).live };
  } catch (error) {
    return unknownLiveRefusal(`the board's queue cannot be read (${failureText(error)})`);
  }
}

/** The refusal when nothing shows that no run is live, for the reason `why`. */
const unknownLiveRefusal = (why: string): ToolAnswer => refused(`refused: ${why}, so it cannot be told that no run is live. Nothing was restarted.`);

/** The refusal for the queue's `live` list: it is not sent, or it names a run. Null when it is empty. */
function listedLiveRefusal(live: QueueRead["live"]): ToolAnswer | null {
  if (live === undefined) return unknownLiveRefusal("the board's queue does not list its live runs (it runs an agent-org older than this one)");
  if (live.length === 0) return null;
  const named = live.map(({ run, phase }) => `${run} (${phase})`).join(", ");
  return refused(`refused: ${live.length} run${live.length === 1 ? " is" : "s are"} live: ${named}. Nothing was restarted. pause stops new starts; call restart_board again once they finish.`);
}

/** The instance restarted through `services`: null, or the refusal when it did not restart. */
function instanceRestartRefusal(services: ServiceControl): ToolAnswer | null {
  try {
    services.restart("instance");
    return null;
  } catch (error) {
    return refused(`the instance did not restart: ${failureText(error)}. Nothing else was restarted.`);
  }
}

/** The seconds until the board answers again, asked every {@link HEALTH_EVERY_MS} for at most {@link HEALTH_WAIT_MS}, or null when it has not by then. */
async function secondsUntilAnswering(deps: RestartDeps, since: number): Promise<number | null> {
  while (deps.now() - since <= HEALTH_WAIT_MS) {
    if (await answers(deps.board)) return Math.round((deps.now() - since) / 1000);
    await deps.sleep(HEALTH_EVERY_MS);
  }
  return null;
}

/** Whether the board answers `GET /api/health`. */
async function answers(board: BoardClient): Promise<boolean> {
  try {
    await readHealth(board);
    return true;
  } catch {
    return false;
  }
}

/** The page restarted when its service runs: what was done to it, in words. A page that does not restart is said, and the board is still waited for. */
function restartPage(services: ServiceControl): string {
  try {
    return restartPageIfRunning(services);
  } catch (error) {
    return `restarted the instance, but not the page (${failureText(error)})`;
  }
}

/** The page restarted through `services` when its service runs, in words. THROWS the service manager's sentence. */
function restartPageIfRunning(services: ServiceControl): string {
  if (services.state("ui") !== "running") return "restarted the instance (the page's service is not running, so it was left as it is)";
  services.restart("ui");
  return "restarted the instance and the page";
}
