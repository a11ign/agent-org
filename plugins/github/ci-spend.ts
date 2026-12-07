// module: the workflow runs on a branch and the billable facts of their jobs, as the board reads them to add up what a ticket's pushes cost in CI (contract 1.22, A11-261)
//
// Read with `gh api repos/<repository>/actions/runs?branch=<branch>` and, for each run the caller does not hold as settled, `gh api repos/<repository>/actions/runs/<id>/jobs?filter=all` through the plugin's own `gh`, so this stays
// the one place a call to GitHub is made on ticket mode's behalf. `filter=all` is the point of the jobs read: the default, `latest`, leaves out the attempts a re-run replaced, and those ran (and were billed) too.
// Null is "could not ask", as `readCiRun` has it: a refused `gh`, an answer that does not parse, and a list cut short at the page cap are all null, never "no runs".
import type { BranchCiRun } from "../../src/plugins/contracts/code-host.ts";
import type { AsyncGh } from "./gh.ts";

/** The runs or jobs GitHub is asked for in one page: its largest. */
const PAGE_SIZE = 100;

/** The most pages read of the runs of a branch, and of the jobs of a run. A list that goes on past them is cut short, so it is no reading. */
export const MAX_PAGES = 5;

/** The statuses GitHub reports for a run that has not started: all are read as `queued`, as `readCiRun` reads them. */
const NOT_STARTED: readonly string[] = ["queued", "requested", "waiting", "pending"];

/** What the jobs of a run are asked of: the `repository`, the `settled` runs whose jobs are not asked for, and the `gh` that asks. */
type JobSource = { repository: string; settled: ReadonlySet<number>; gh: AsyncGh };

/** A job's time as the board reads it: null for one not yet set, undefined for one that is no time. */
const timeOrNull = (value: unknown): string | null | undefined => (value === null || value === undefined ? null : isTime(value) ? value : undefined);

/** Whether `labels` is a list of runner labels. */
const areLabels = (labels: unknown): labels is string[] => Array.isArray(labels) && labels.every((label) => typeof label === "string");

/** Whether `value` is a string that reads as a time. */
const isTime = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));

/**
 * The workflow runs of `repository` (`owner/name`) on `branch`, newest first, each with its jobs, or null for "could not ask". Only runs whose `head_branch` is `branch` are kept: the query's filter also matches a fork's branch of that name.
 * A run in `settled` is answered with no jobs, and its jobs are not asked for.
 */
export async function readBranchCi(repository: string, branch: string, settled: ReadonlySet<number>, gh: AsyncGh): Promise<readonly BranchCiRun[] | null> {
  try {
    const listed = await readBranchRuns(repository, branch, gh);
    return listed === null ? null : await attachJobs(listed, { repository, settled, gh });
  } catch (error) {
    void error; // a branch the host will not say anything of is "could not ask", and the board asks again on its next sweep
    return null;
  }
}

/** The runs `gh` lists of `branch` in `repository`, only those whose `head_branch` is `branch`, or null when the list could not be read. */
async function readBranchRuns(repository: string, branch: string, gh: AsyncGh): Promise<any[] | null> {
  const listed = await readPages(gh, `repos/${repository}/actions/runs?branch=${encodeURIComponent(branch)}`, (page) => ({ items: page?.workflow_runs, total: page?.total_count }));
  return listed === null ? null : listed.filter((run) => run?.head_branch === branch);
}

/** The `listed` runs, each with its jobs from `source`, or null at the first run that is unknown or whose jobs could not be read: the runs after it are not asked about. */
async function attachJobs(listed: any[], source: JobSource): Promise<BranchCiRun[] | null> {
  const runs: BranchCiRun[] = [];
  for (const each of listed) if (!(await addRunWithJobs(runs, each, source))) return null;
  return runs;
}

/** Adds the run `each` to `runs` with the jobs `gh` reads of its `repository` (none for a run in `settled`), and says whether it could: false for a run whose shape is unknown or whose jobs could not be read. */
async function addRunWithJobs(runs: BranchCiRun[], each: any, { repository, settled, gh }: JobSource): Promise<boolean> {
  const run = runOf(each);
  if (run === null) return false;
  const jobs = settled.has(run.id) ? [] : await jobsOfRun(repository, run.id, gh);
  if (jobs === null) return false;
  runs.push({ ...run, jobs });
  return true;
}

/** One run of the list, without its jobs, or null for a run whose shape this does not know. */
function runOf(run: any): Omit<BranchCiRun, "jobs"> | null {
  const status = NOT_STARTED.includes(run?.status) ? "queued" : run?.status;
  const known = typeof run?.id === "number" && typeof run?.head_sha === "string" && isTime(run?.created_at);
  return known && ["queued", "in_progress", "completed"].includes(status) ? { id: run.id, headSha: run.head_sha, createdAt: run.created_at, status } : null;
}

/** Every item of a paged answer, or null when a page is refused or unreadable or the list goes on past {@link MAX_PAGES} pages. `itemsOf` picks the page's items and the total the host says exist from the parsed answer. */
async function readPages(gh: AsyncGh, path: string, itemsOf: (page: any) => { items: unknown; total: unknown }): Promise<any[] | null> {
  const found: any[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const outcome = takePage(found, itemsOf(JSON.parse(await gh(["api", `${path}${path.includes("?") ? "&" : "?"}per_page=${PAGE_SIZE}&page=${page}`]))));
    if (outcome !== undefined) return outcome;
  }
  return null;
}

/** Adds the `items` of a page, of which the host says `total` exist, to `found`, and answers `found` when the list is complete, null when it cannot be completed, and undefined when more pages are to be read. An empty page while the host says more exist is a list that cannot be completed. */
function takePage(found: any[], { items, total }: { items: unknown; total: unknown }): any[] | null | undefined {
  if (!Array.isArray(items) || !Number.isInteger(total)) return null;
  found.push(...items);
  if (found.length >= (total as number)) return found;
  if (items.length === 0) return null;
  return undefined;
}

/** The jobs of run `id`, every attempt included, or null when they could not be read. */
async function jobsOfRun(repository: string, id: number, gh: AsyncGh): Promise<BranchCiRun["jobs"] | null> {
  const read = await readPages(gh, `repos/${repository}/actions/runs/${id}/jobs?filter=all`, (page) => ({ items: page?.jobs, total: page?.total_count }));
  const jobs = read?.map(jobOf);
  return jobs === undefined || jobs.some((job) => job === null) ? null : (jobs as BranchCiRun["jobs"]);
}

/** One job as the board bills it: its runner's labels and its times, or null for a job whose shape this does not know. */
function jobOf(job: any): BranchCiRun["jobs"][number] | null {
  const startedAt = timeOrNull(job?.started_at);
  const completedAt = timeOrNull(job?.completed_at);
  return areLabels(job?.labels) && startedAt !== undefined && completedAt !== undefined ? { labels: job.labels, startedAt, completedAt } : null;
}
