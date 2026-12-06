// no-token: none -- pure functions over runs in memory
import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkflowRunBrief } from "../../plugins/contracts/code-host.ts";
import { STUCK_AFTER, stillStuck, stuckWorkflows, workflowTarget } from "./detect.ts";

const MINUTE = 60 * 1000;
const T0 = Date.parse("2026-12-04T18:29:00.000Z");
const WORKFLOW = ".github/workflows/dependabot-auto.yml";

/** Run `runId` of dependabot-auto on `pull_request_target`, created `minutes` after T0, ended `conclusion`. */
const run = (runId: number, minutes: number, conclusion: string | null): WorkflowRunBrief => ({
  workflow: WORKFLOW, name: "dependabot-auto", runId, url: `https://github.com/a11ign/agent-org/actions/runs/${runId}`, event: "pull_request_target", conclusion, createdAt: T0 + minutes * MINUTE,
});

/** Three runs of one workflow, newest first, all `startup_failure`: the ticket's fixture. */
const THREE_FAILED = [run(3, 20, "startup_failure"), run(2, 10, "startup_failure"), run(1, 0, "startup_failure")];

test("A11-534: three startup_failure runs of one workflow are one stuck workflow, naming it, its event, the oldest of the three as the first failing run, and the streak", () => {
  assert.equal(STUCK_AFTER, 3);
  const stuck = stuckWorkflows(THREE_FAILED);
  assert.equal(stuck.length, 1);
  const [only] = stuck;
  assert.deepEqual([only.workflow, only.name, only.event, only.streak, only.first.runId, only.newest.runId], [WORKFLOW, "dependabot-auto", "pull_request_target", 3, 1, 3]);
});

test("A11-534: one success among the newest three is nothing to report, wherever it is", () => {
  for (const at of [0, 1, 2]) {
    const runs = THREE_FAILED.map((each, index) => (index === at ? { ...each, conclusion: "success" } : each));
    assert.deepEqual(stuckWorkflows(runs), [], `the success at ${at}`);
  }
  assert.deepEqual(stuckWorkflows([run(3, 20, "skipped"), ...THREE_FAILED.slice(1)]), [], "a run that started and skipped its jobs started");
});

test("A11-534: two failures are not yet stuck, and a longer streak counts back to the newest run that started", () => {
  assert.deepEqual(stuckWorkflows(THREE_FAILED.slice(0, 2)), []);
  const stuck = stuckWorkflows([run(5, 40, "startup_failure"), run(4, 30, "startup_failure"), ...THREE_FAILED, run(0, -10, "success"), run(-1, -20, "startup_failure")]);
  assert.deepEqual(stuck.map(({ streak, first }) => [streak, first.runId]), [[5, 1]]);
});

test("A11-534: a run still going says nothing and is passed over, and the runs are ordered by when they were created, not as listed", () => {
  assert.deepEqual(stuckWorkflows([run(4, 30, null), ...THREE_FAILED]).map(({ streak, newest }) => [streak, newest.runId]), [[3, 3]]);
  assert.deepEqual(stuckWorkflows([...THREE_FAILED].reverse()).map(({ first, newest }) => [first.runId, newest.runId]), [[1, 3]]);
});

test("A11-534: a trigger that never starts is found beside one of the same workflow that does, as dependabot-auto's pull_request_target was beside its workflow_run", () => {
  const started = [{ ...run(13, 25, "skipped"), event: "workflow_run" }, { ...run(12, 15, "success"), event: "workflow_run" }, { ...run(11, 5, "skipped"), event: "workflow_run" }];
  const stuck = stuckWorkflows([...started, ...THREE_FAILED]);
  assert.deepEqual(stuck.map(({ event, streak }) => [event, streak]), [["pull_request_target", 3]]);
});

test("A11-534: each stuck workflow of a repository is reported once, the most recently failing first, and a healthy one is not", () => {
  const ci = (runId: number, minutes: number, conclusion: string) => ({ ...run(runId, minutes, conclusion), workflow: ".github/workflows/ci.yml", name: "ci", event: "pull_request" });
  const arm = (runId: number, minutes: number) => ({ ...run(runId, minutes, "startup_failure"), workflow: ".github/workflows/auto-arm.yml", name: "auto-arm" });
  const stuck = stuckWorkflows([arm(23, 50), ci(32, 45, "success"), arm(22, 40), ci(31, 35, "failure"), arm(21, 30), ...THREE_FAILED, ci(30, 5, "startup_failure")]);
  assert.deepEqual(stuck.map(({ workflow }) => workflow), [".github/workflows/auto-arm.yml", WORKFLOW]);
});

test("A11-534: a trigger stuck before stays stuck when its failures have left the runs read, and keeps its first failing run", () => {
  const [before] = stuckWorkflows(THREE_FAILED);
  const others = [{ ...run(40, 60, "success"), workflow: ".github/workflows/ci.yml", event: "push" }];
  assert.deepEqual(stillStuck([before], others).map(({ streak, first }) => [streak, first.runId]), [[3, 1]]);
  assert.deepEqual(stillStuck([before], [run(5, 40, "startup_failure"), run(4, 30, "startup_failure"), THREE_FAILED[0]]).map(({ streak, first, newest }) => [streak, first.runId, newest.runId]), [[5, 1, 5]],
    "the failures read since its newest run are added to the streak");
});

test("A11-534: a run on the stuck trigger that started clears it, and a trigger not stuck before needs three failures of its own", () => {
  const [before] = stuckWorkflows(THREE_FAILED);
  assert.deepEqual(stillStuck([before], [run(4, 30, "success")]), []);
  assert.deepEqual(stillStuck([before], [run(5, 40, "startup_failure"), run(4, 30, "success")]), [], "a failure after it is a new streak, too short yet");
  assert.deepEqual(stillStuck([], THREE_FAILED.slice(0, 2)), []);
});

test("A11-554: a stuck workflow's target is its repository and its workflow file, whatever its event, so one ticket covers it", () => {
  const [stuck] = stuckWorkflows(THREE_FAILED);
  assert.equal(workflowTarget("a11ign/agent-org", stuck), `a11ign/agent-org:${WORKFLOW}`);
  const [onAnotherEvent] = stuckWorkflows(THREE_FAILED.map((each) => ({ ...each, event: "workflow_run" })));
  assert.equal(onAnotherEvent.event, "workflow_run");
  assert.equal(workflowTarget("a11ign/agent-org", onAnotherEvent), workflowTarget("a11ign/agent-org", stuck));
});
