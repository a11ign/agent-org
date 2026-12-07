// module: the rerun of whole workflow runs (A11-342, code host contract 1.28)
//
// A cancelled run has no failed job, so `rerunFailedChecks` (`gh run rerun <id> --failed`) leaves it alone; the board reruns it whole, asked for by the address a check reports (`FailingCheck.detailsUrl`) as `rerunFailedChecks` is.
import type { AsyncGh, Gh } from "./gh.ts";
import { refusalLine, runsOf } from "./check-runs.ts";

/**
 * Reruns the WHOLE runs `detailsUrls` name (contract 1.28), `gh run rerun <id>` without `--failed`: a cancelled run has no failed job to rerun, and the cancelled job is the one that has to run again. Answers why GitHub refused (the first line it gave), or null once
 * they are rerun.
 */
export function rerunRuns(detailsUrls: readonly string[], gh: Gh): string | null {
  try {
    for (const { repo, runId } of runsOf(detailsUrls)) gh(["run", "rerun", String(runId), "-R", repo]);
    return null;
  } catch (err) {
    return refusalLine(err);
  }
}

/** {@link rerunRuns} without holding the process still (A11-395): the runs are rerun one at a time, in order, and the first refusal stops the rest. */
export async function rerunRunsAsync(detailsUrls: readonly string[], gh: AsyncGh): Promise<string | null> {
  try {
    for (const { repo, runId } of runsOf(detailsUrls)) await gh(["run", "rerun", String(runId), "-R", repo]);
    return null;
  } catch (err) {
    return refusalLine(err);
  }
}

/** How many runs of one head one read of the run list holds: a head with more is not read past this, and a cancelled run it does not list reads as "cannot tell". */
const RUNS_PER_PAGE = 100;

/** The `gh` arguments that list the runs at `head` of `repo`, each as its id, workflow and status, read fresh: a list served from a cache could still say a rerun has completed. */
const headRunsArgs = (repo: string, head: string): string[] => ["api", "-H", "Cache-Control: no-cache", `repos/${repo}/actions/runs?head_sha=${encodeURIComponent(head)}&per_page=${RUNS_PER_PAGE}`, "--jq", "[.workflow_runs[] | {id, workflow_id, status}]"];

/** A run of the list `headRunsArgs` reads. */
type ListedRun = Readonly<{ id: number; workflow_id: number; status: string }>;

/** Whether `value` is a list of runs that each name an id, a workflow and a status. */
const isRunList = (value: unknown): value is readonly ListedRun[] =>
  Array.isArray(value) && value.every((run) => Number.isInteger(run?.id) && Number.isInteger(run?.workflow_id) && typeof run?.status === "string");

/**
 * Whether a run of the workflow of any cancelled run `detailsUrls` name has not completed at `head` (contract 4.1): its status is anything but `completed`, so a run that is queued with no job yet counts, and a `gate` that `needs` other jobs and has no check run
 * until they finish is still seen. Only runs of the same workflow count. Null when a list cannot be read, or does not hold a run the address names, since the workflow of that run is then unknown, and when no address names a run.
 */
export async function runsInProgressAsync(detailsUrls: readonly string[], head: string, gh: AsyncGh): Promise<boolean | null> {
  const wanted = new Map<string, number[]>();
  for (const { repo, runId } of runsOf(detailsUrls)) wanted.set(repo, [...(wanted.get(repo) ?? []), runId]);
  if (wanted.size === 0) return null;
  let running = false;
  for await (const found of inProgressByRepo(wanted, head, gh)) {
    if (found === null) return null;
    running = running || found;
  }
  return running;
}

/** What {@link repoRunsInProgress} answers for each repository of `wanted` (each with its cancelled run ids) at `head` with `gh`, in order and one at a time: a repository is read only once the answer for the one before it has been taken. */
async function* inProgressByRepo(wanted: ReadonlyMap<string, readonly number[]>, head: string, gh: AsyncGh): AsyncGenerator<boolean | null> {
  for (const entry of wanted) yield await repoRunsInProgress(entry, head, gh);
}

/** Whether a run of the workflow of any cancelled run in `entry` (a repository and its cancelled run ids) has not completed at `head`, read with `gh`, or null when the answer is not known. */
async function repoRunsInProgress(entry: readonly [string, readonly number[]], head: string, gh: AsyncGh): Promise<boolean | null> {
  const [repo, cancelled] = entry;
  const listed = await listedRunsOrNull(repo, head, gh);
  if (listed === null) return null;
  const workflows = workflowsOf(listed, cancelled);
  if (workflows === null) return null;
  return listed.some(({ workflow_id, status }) => workflows.has(workflow_id) && status !== "completed");
}

/** The runs listed at `head` of `repo` as `gh` reads them, or null when the read is refused or the answer is not a list of runs. */
async function listedRunsOrNull(repo: string, head: string, gh: AsyncGh): Promise<readonly ListedRun[] | null> {
  try {
    return parseRuns(await gh(headRunsArgs(repo, head)));
  } catch {
    return null;
  }
}

/** The workflows of the `cancelled` runs among `listed`, or null when `listed` does not hold every one of them. */
function workflowsOf(listed: readonly ListedRun[], cancelled: readonly number[]): Set<number> | null {
  const found = cancelled.flatMap((runId) => listed.find(({ id }) => id === runId) ?? []);
  return found.length === cancelled.length ? new Set(found.map(({ workflow_id }) => workflow_id)) : null;
}

/** The runs listed at `head`, or null when the answer is not a list of runs. */
function parseRuns(text: string): readonly ListedRun[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isRunList(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
