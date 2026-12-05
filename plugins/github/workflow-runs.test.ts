// no-token: none -- `gh` is a stub that answers from a table of runs and records each call: no network, and no run is touched
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCodeHost } from "./code-host.ts";
import { MAX_RUNS, recentWorkflowRuns, workflowRunsArgs } from "./workflow-runs.ts";
import type { AsyncGh } from "./gh.ts";
import { fakePluginDeps } from "../../src/plugins/fakes/deps.ts";

const REPOSITORY = "a11ign/agent-org";

/** One run as `gh api repos/<repo>/actions/runs` prints it, the fields the reader ignores included: run 47565719930, measured on 2026-12-05. */
const STARTUP_FAILURE = {
  id: 47565719930, name: "dependabot-auto", path: ".github/workflows/dependabot-auto.yml", event: "pull_request_target", status: "completed", conclusion: "startup_failure",
  html_url: "https://github.com/a11ign/agent-org/actions/runs/47565719930", created_at: "2026-12-05T20:29:45Z", head_branch: "admin/a11-534", check_suite_id: 128618233760,
};
const RUNNING = { ...STARTUP_FAILURE, id: 7, path: ".github/workflows/ci.yml", name: "ci", event: "pull_request", status: "in_progress", conclusion: null, html_url: "https://github.com/a11ign/agent-org/actions/runs/7" };

const answering = (answer: unknown): AsyncGh => async () => JSON.stringify(answer);

test("A11-534: each run is read with its workflow's path and name, its event, its conclusion and when it was created, newest first as GitHub lists them", async () => {
  assert.deepEqual(await recentWorkflowRuns(REPOSITORY, 100, answering({ total_count: 2, workflow_runs: [RUNNING, STARTUP_FAILURE] })), [
    { workflow: ".github/workflows/ci.yml", name: "ci", runId: 7, url: "https://github.com/a11ign/agent-org/actions/runs/7", event: "pull_request", conclusion: null, createdAt: Date.parse("2026-12-05T20:29:45Z") },
    { workflow: ".github/workflows/dependabot-auto.yml", name: "dependabot-auto", runId: 47565719930, url: "https://github.com/a11ign/agent-org/actions/runs/47565719930", event: "pull_request_target", conclusion: "startup_failure", createdAt: Date.parse("2026-12-05T20:29:45Z") },
  ]);
  assert.equal((await recentWorkflowRuns(REPOSITORY, 100, answering({ workflow_runs: [{ ...RUNNING, conclusion: "" }] })))?.[0]?.conclusion, null, "an empty conclusion is a run that has not ended");
  assert.deepEqual(await recentWorkflowRuns(REPOSITORY, 100, answering({ total_count: 0, workflow_runs: [] })), [], "a repository with no runs has none");
});

test("A11-534: one page of the repository's runs is asked for, held to GitHub's page size", async () => {
  const calls: string[][] = [];
  await recentWorkflowRuns(REPOSITORY, 30, async (args) => { calls.push(args); return JSON.stringify({ workflow_runs: [] }); });
  assert.deepEqual(calls, [["api", "repos/a11ign/agent-org/actions/runs?per_page=30"]]);
  assert.deepEqual([workflowRunsArgs(REPOSITORY, 500)[1], workflowRunsArgs(REPOSITORY, 0)[1]], [`repos/${REPOSITORY}/actions/runs?per_page=${MAX_RUNS}`, `repos/${REPOSITORY}/actions/runs?per_page=1`]);
});

test("A11-534: a refused gh, an answer that does not parse and one with no run list are null, never no runs", async () => {
  const refused: AsyncGh = async () => { throw new Error("HTTP 404: Not Found"); };
  assert.equal(await recentWorkflowRuns(REPOSITORY, 100, refused), null);
  assert.equal(await recentWorkflowRuns(REPOSITORY, 100, async () => "not json"), null);
  assert.equal(await recentWorkflowRuns(REPOSITORY, 100, answering({ message: "Not Found" })), null);
});

test("A11-534: a run that lacks a field the board reads is left out, and the page's other runs are still read", async () => {
  for (const broken of [{ path: undefined }, { id: "47" }, { html_url: null }, { event: 3 }, { conclusion: 1 }, { created_at: "yesterday" }]) {
    const runs = await recentWorkflowRuns(REPOSITORY, 100, answering({ workflow_runs: [RUNNING, { ...STARTUP_FAILURE, ...broken }, null] }));
    assert.deepEqual(runs?.map(({ runId }) => runId), [7], JSON.stringify(broken));
  }
});

test("A11-534: a run GitHub gives no name is named by its workflow's path", async () => {
  for (const name of [null, ""]) {
    const runs = await recentWorkflowRuns(REPOSITORY, 100, answering({ workflow_runs: [{ ...STARTUP_FAILURE, name }] }));
    assert.equal(runs?.[0]?.name, ".github/workflows/dependabot-auto.yml");
  }
});

test("A11-534: the GitHub code host serves the read through its own gh, as a conditional read of the repository's runs", async () => {
  const asked: string[][] = [];
  const reply = `HTTP/2.0 200 OK\r\nEtag: "w1"\r\n\r\n${JSON.stringify({ workflow_runs: [STARTUP_FAILURE] })}`;
  const host = createCodeHost(fakePluginDeps({ execAsync: async (_file, args) => { asked.push([...args]); return { status: 0, stdout: reply, stderr: "" }; } }));
  assert.deepEqual((await host.recentWorkflowRuns!(REPOSITORY, 100))?.map(({ runId, conclusion }) => [runId, conclusion]), [[47565719930, "startup_failure"]]);
  assert.equal(asked.at(-1)?.at(-1), "repos/a11ign/agent-org/actions/runs?per_page=100");
});
