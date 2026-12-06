// @ts-check
/**
 * The workflow-startups source of the board's signals (A11-534). Every {@link READ_EVERY_MS}, at a tracker refresh, it reads the newest {@link RUNS_READ} workflow runs of each repository the board serves through the code host
 * (`recentWorkflowRuns`, contract 4.7), finds the workflows stuck on an event (`detect.ts`), keeps them in its record (`state.ts`), and writes one `workflow-not-starting` signal for each (`../board-signals/store.ts`), which
 * `needs_attention` lists. A trigger that never starts ends `startup_failure` with no job and turns no check red, so without this nothing reports it. A code host without the read is left alone and given no signal.
 */
import type { CodeHost } from "../../plugins/contracts/code-host.ts";
import { type BoardSignal, setSignals } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import { log } from "../pool-state.ts";
import { type OriginReader, reviewedRepositoriesOf, warmOrigins } from "../reviewer-port.ts";
import { STARTUP_FAILURE, type StuckWorkflow, stillStuck, workflowTarget } from "./detect.ts";
import { loadStartups, saveStartups, type StartupsRecord } from "./state.ts";

/** How often the runs are read: one call per repository each time. The incident this answers went unseen for 20 hours. */
export const READ_EVERY_MS = 10 * 60 * 1000;
/** How many of a repository's newest runs are read: one page, which covers several runs of every workflow in agent-org's busiest hour. */
export const RUNS_READ = 100;

/** What a signal says of the error: GitHub serves the text the run page shows through no API (`plugins/github/workflow-runs.ts`). */
export const NO_ERROR_TEXT = "GitHub serves no error text for it; read it on the run page";
/** What acts on a signal: nothing the board does. */
export const ACT = "no board action: fix the workflow's trigger or the repository's Actions policy; see the run page";

/** What the sweep reads beside the code host: the repositories the board serves (`owner/name`), and where a line is said. A test gives its own. */
export type StartupReads = Readonly<{ repositories: (ctx: PoolContext) => Promise<readonly string[]>; say: (line: string) => void }>;

/** When each board last read its runs to the end: in memory, so a restarted board reads at its first refresh. */
const lastRead = new WeakMap<PoolContext, number>();
/** The boards whose read is under way: a refresh that starts meanwhile leaves it to finish. */
const running = new WeakSet<PoolContext>();

/**
 * Write the workflow-startups signals of `ctx`'s board, when a read is due and none is under way, from the repositories and through the log `reads` gives. A repository whose runs could not be read keeps what the record held of
 * it, and the log says so. A read that fails as a whole (the repositories could not be listed, the record could not be read) rejects, which the board-signals sweep logs, and is tried again at the next refresh.
 */
export async function syncWorkflowStartups(ctx: PoolContext, reads: StartupReads = { repositories: servedRepositories, say: log }): Promise<void> {
  if (ctx.codeHost.recentWorkflowRuns === undefined || running.has(ctx) || !isDue(lastRead.get(ctx), ctx.now())) return;
  running.add(ctx);
  await readAll(ctx, reads).finally(() => running.delete(ctx));
}

/** Whether a read is due at `now`, the last one having ended its read at `last` (ms, or undefined for none since the board started). PURE. */
const isDue = (last: number | undefined, now: number): boolean => last === undefined || now - last >= READ_EVERY_MS;

/** One read of every repository of `ctx`'s board, through `reads`: the record and the signals written from it, and the time of the read kept. */
async function readAll(ctx: PoolContext, reads: StartupReads): Promise<void> {
  const { settings: { stateDir }, now } = ctx;
  const at = now();
  const before = loadStartups(stateDir);
  const after: Record<string, readonly StuckWorkflow[]> = {};
  for (const repository of await reads.repositories(ctx)) after[repository] = await readRepository({ ctx, reads, before }, repository);
  saveStartups(stateDir, after);
  setSignals(stateDir, "workflow-startups", signalsOf(after));
  lastRead.set(ctx, at);
}

/** What one read takes a repository with: the board, the reads, and the record as it was `before` the read. */
type RepositoryRead = Readonly<{ ctx: PoolContext; reads: StartupReads; before: StartupsRecord }>;

/** The workflows of `repository` stuck after its runs are read through the code host of `ctx`'s board; when they could not be read, those the record held `before`, said through the log of `reads`. */
async function readRepository({ ctx, reads, before }: RepositoryRead, repository: string): Promise<readonly StuckWorkflow[]> {
  const previous = before[repository] ?? [];
  const runs = await ctx.codeHost.recentWorkflowRuns!(repository, RUNS_READ).catch(() => null);
  if (runs !== null) return stillStuck(previous, runs);
  reads.say(`workflow startups: the workflow runs of ${repository} could not be read, so what was found of it stands until the next read`);
  return previous;
}

/**
 * The repositories `ctx`'s board serves: those the reviewer gate names (`reviewedRepositoriesOf`), as the reviewers' sweeps read them. A board whose gate is not loaded (it starts no reviewer) or does not load still serves its
 * clones, which are then the repositories their `origin` remotes name, as the code host reads a remote.
 */
export async function servedRepositories(ctx: PoolContext): Promise<readonly string[]> {
  const { settings: { clones }, codeHost } = ctx;
  const remote = await warmOrigins(clones);
  try {
    return reviewedRepositoriesOf(clones, remote);
  } catch {
    return cloneRepositories(clones, remote, codeHost);
  }
}

/** The repositories (`owner/name`) of `clones` by their `origin`, read through `remote` and named by `codeHost`; a clone with none it knows is left out. PURE. */
export function cloneRepositories(clones: Readonly<Record<string, string>>, remote: OriginReader, codeHost: Pick<CodeHost, "repositories">): string[] {
  const named = Object.values(clones).map((path) => {
    const url = remote(path);
    return url === undefined ? undefined : codeHost.repositories?.repositoryOfRemote(url)?.fullName;
  });
  return [...new Set(named.filter((name): name is string => name !== undefined))];
}

/** One signal for each workflow `record` holds stuck, by repository. PURE. */
export const signalsOf = (record: StartupsRecord): BoardSignal[] => Object.entries(record).flatMap(([repository, stuck]) => stuck.map((each) => signalOf(repository, each)));

/** The signal for `stuck`, a workflow of `repository`, naming its path, name and event, its streak and first failing run, and dated from that run. PURE. */
function signalOf(repository: string, stuck: StuckWorkflow): BoardSignal {
  const { workflow, name, event, streak, first } = stuck;
  const reason = `${repository} ${name} (${workflow}, on ${event}): the last ${streak} runs ended ${STARTUP_FAILURE}, from ${first.url}: ${NO_ERROR_TEXT}`;
  return { kind: "workflow-not-starting", key: null, reason, since: first.createdAt, act: ACT, target: workflowTarget(repository, stuck) };
}
