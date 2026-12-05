// @ts-check
/**
 * A repository's newest workflow runs, as the board reads them to report a workflow whose trigger never starts (contract 4.7, A11-534). Read with `gh api repos/<repository>/actions/runs?per_page=<limit>` through the plugin's own
 * `gh`, so this stays the one place a call to GitHub is made on ticket mode's behalf. One page is read: the board asks for the newest runs, never the whole history. Null is "could not ask", as `readCiRun` has it: a refused `gh`,
 * and an answer that does not parse or lists no runs as GitHub does are null, never "no runs". A run in the list that lacks a field the board reads is left out, rather than making the whole page unreadable.
 *
 * A RUN THAT ENDS `startup_failure` HAS NO JOB, NO CHECK RUN AND NO LOG: measured on 2026-12-05 against run 47565719930 of agent-org's `dependabot-auto.yml`, its jobs list, its check suite's check runs and the check suite read
 * through GraphQL were all empty, and its logs answered 404. The error the run page shows is served by no API, so this reads none.
 */
import type { WorkflowRunBrief } from "../../src/plugins/contracts/code-host.ts";
import type { AsyncGh } from "./gh.ts";

/** The most runs GitHub answers in one page. */
export const MAX_RUNS = 100;

/** The `gh` arguments that read the newest `limit` runs of `repository`, `limit` held to one page. */
export const workflowRunsArgs = (repository: string, limit: number): string[] =>
  ["api", `repos/${repository}/actions/runs?per_page=${Math.min(Math.max(Math.trunc(limit), 1), MAX_RUNS)}`];

/** The newest `limit` workflow runs of `repository` (`owner/name`), newest first, read through `gh`, or null for "could not ask": a refusal or an answer that is not a list of runs. */
export function recentWorkflowRuns(repository: string, limit: number, gh: AsyncGh): Promise<readonly WorkflowRunBrief[] | null> {
  return gh(workflowRunsArgs(repository, limit)).then(runsIn).catch(() => null);
}

/** The runs in `text`, as `gh` printed it, each one the board can read, or null when it lists none as GitHub does. */
function runsIn(text: string): readonly WorkflowRunBrief[] | null {
  const listed: unknown = JSON.parse(text)?.workflow_runs;
  return Array.isArray(listed) ? listed.map(runOf).filter((run): run is WorkflowRunBrief => run !== null) : null;
}

/**
 * `run`, one run of GitHub's answer, as the board reads it, or null for one that lacks a field the board reads. A run GitHub gives no name is named by its workflow's path. GitHub's `conclusion` is null, or empty, until the run
 * has ended.
 */
function runOf(run: unknown): WorkflowRunBrief | null {
  if (typeof run !== "object" || run === null) return null;
  const { path, name, id, html_url: url, event, conclusion, created_at: created } = run as Record<string, unknown>;
  const createdAt = typeof created === "string" ? Date.parse(created) : Number.NaN;
  if (!isReadable({ texts: [path, url, event], id, createdAt, conclusion })) return null;
  return { workflow: path as string, name: typeof name === "string" && name !== "" ? name : path as string, runId: id as number, url: url as string, event: event as string, conclusion: conclusion === "" ? null : conclusion as string | null, createdAt };
}

/** Whether a run's fields are what the board reads: its `texts` (path, page and event) each a word or more, its `id` a number, its `createdAt` a time, and its `conclusion` text or null. */
function isReadable({ texts, id, createdAt, conclusion }: Readonly<{ texts: readonly unknown[]; id: unknown; createdAt: number; conclusion: unknown }>): boolean {
  const named = texts.every((value) => typeof value === "string" && value !== "");
  return named && typeof id === "number" && !Number.isNaN(createdAt) && (conclusion === null || typeof conclusion === "string");
}
