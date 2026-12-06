// @ts-check
/**
 * Which workflows never start (A11-534). A run that GitHub refuses to start ends `startup_failure` with no job, so no check goes red on any pull request, and a trigger that never starts was silent for 20 hours (agent-org's
 * `dependabot-auto.yml` on `pull_request_target`, 2026-12-04). A workflow is stuck on an event when its newest {@link STUCK_AFTER} completed runs on that event all ended `startup_failure`. The runs are taken apart by event, because
 * one workflow can have a trigger that starts and one that never does: `dependabot-auto.yml` ran on `workflow_run` beside its failing `pull_request_target`, and the runs of the one hid the other's. PURE.
 */
import type { WorkflowRunBrief } from "../../plugins/contracts/code-host.ts";

/** How many newest completed runs on one event must all have ended `startup_failure`: the ticket's "N≈3". One run that started among them clears it. */
export const STUCK_AFTER = 3;

/** The conclusion of a run GitHub refused to start. */
export const STARTUP_FAILURE = "startup_failure";

/**
 * A workflow stuck on an event: its path and name, the event, how many of its newest runs on it ended `startup_failure` in a row (`streak`, at least {@link STUCK_AFTER}), the oldest of them (`first`, the first failing run the
 * reads saw) and the newest.
 */
export type StuckWorkflow = Readonly<{ workflow: string; name: string; event: string; streak: number; first: WorkflowRunBrief; newest: WorkflowRunBrief }>;

/**
 * The workflows stuck after a read of `runs`, given those found stuck before (`previous`). A trigger found stuck before stays stuck until a run on it is read that started: one read sees only the newest runs, and a stuck trigger
 * whose failures left that window has not started since. It keeps its first failing run, and its streak grows by the failures read since its newest. A trigger not stuck before is stuck as {@link stuckWorkflows} finds it, after `atLeast` failures. PURE.
 */
export function stillStuck(previous: readonly StuckWorkflow[], runs: readonly WorkflowRunBrief[], atLeast: number = STUCK_AFTER): StuckWorkflow[] {
  const triggers = byTrigger(runs.filter(({ conclusion }) => conclusion !== null));
  const found = new Map(stuckWorkflows(runs, atLeast).map((stuck) => [triggerKey(stuck), stuck]));
  for (const before of previous) {
    const read = triggers.get(triggerKey(before)) ?? [];
    if (read.every(({ conclusion }) => conclusion === STARTUP_FAILURE)) found.set(triggerKey(before), extended(before, read));
  }
  return [...found.values()].sort((a, b) => b.newest.createdAt - a.newest.createdAt);
}

/**
 * The workflows of `runs` stuck on an event: those whose newest `atLeast` completed runs on that event all ended `startup_failure`. A run that has not ended (null conclusion) is left out, since it says nothing yet. The streak goes back to the
 * newest run on the event that did not end `startup_failure`, or to the oldest run read. Listed in the order of their newest failing run, newest first. PURE.
 */
export function stuckWorkflows(runs: readonly WorkflowRunBrief[], atLeast: number = STUCK_AFTER): StuckWorkflow[] {
  return [...byTrigger(runs.filter(({ conclusion }) => conclusion !== null)).values()].flatMap((trigger) => {
    const streak = leadingFailures(trigger);
    return streak >= atLeast ? [{ workflow: trigger[0].workflow, name: trigger[0].name, event: trigger[0].event, streak, first: trigger[streak - 1], newest: trigger[0] }] : [];
  }).sort((a, b) => b.newest.createdAt - a.newest.createdAt);
}

/** `before`, a trigger stuck at an earlier read, with the failures of `read` (its runs now, newest first, none of which started) that are newer than its newest run added. PURE. */
function extended(before: StuckWorkflow, read: readonly WorkflowRunBrief[]): StuckWorkflow {
  const newer = read.filter(({ createdAt }) => createdAt > before.newest.createdAt);
  return newer.length === 0 ? before : { ...before, name: newer[0].name, streak: before.streak + newer.length, newest: newer[0] };
}

/**
 * What a stuck workflow's signal is about (A11-554): its repository and its workflow file, `<repo>:<workflow file>`. Two events of one workflow are one target, so one ticket covers the workflow and a filing is deduped on it. PURE.
 * @param repository the repository, `owner/name`
 * @param stuck the stuck workflow
 */
export const workflowTarget = (repository: string, stuck: Pick<StuckWorkflow, "workflow">): string => `${repository}:${stuck.workflow}`;

/** The key of the trigger a run or a stuck workflow is of: its `workflow` and its `event`. PURE. */
const triggerKey = ({ workflow, event }: Readonly<{ workflow: string; event: string }>): string => `${workflow}\n${event}`;

/** `runs` by workflow and event, each list newest first. PURE. */
function byTrigger(runs: readonly WorkflowRunBrief[]): Map<string, WorkflowRunBrief[]> {
  const groups = new Map<string, WorkflowRunBrief[]>();
  for (const run of [...runs].sort((a, b) => b.createdAt - a.createdAt)) {
    const key = triggerKey(run);
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }
  return groups;
}

/** How many of `runs`, newest first, ended `startup_failure` before the first that did not. PURE. */
function leadingFailures(runs: readonly WorkflowRunBrief[]): number {
  const started = runs.findIndex(({ conclusion }) => conclusion !== STARTUP_FAILURE);
  return started === -1 ? runs.length : started;
}
