// no-token: none -- the code host is the fake in memory, and the state is a temporary directory; nothing is spawned and no network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { boardSignalItems } from "../../mcp/attention/board-signal-items.ts";
import type { WorkflowRunBrief } from "../../plugins/contracts/code-host.ts";
import { createFakeCodeHost } from "../../plugins/fakes/code-host.ts";
import { boardSignalsPath, loadSignals, setSignals, type BoardSignal } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import { ACT, cloneRepositories, NO_ERROR_TEXT, READ_EVERY_MS, RUNS_READ, syncWorkflowStartups } from "./sweep.ts";
import { workflowStartupsPath } from "./state.ts";
import { writeFileSync } from "node:fs";

const NOW = Date.parse("2026-12-05T12:00:00.000Z");
const AGENT_ORG = "a11ign/agent-org";
const TOOLCHAIN = "a11ign/toolchain";
const WORKFLOW = ".github/workflows/dependabot-auto.yml";

/** Run `runId` of dependabot-auto on `pull_request_target`, created `minutes` before NOW, ended `conclusion`. */
const run = (runId: number, minutes: number, conclusion: string | null): WorkflowRunBrief => ({
  workflow: WORKFLOW, name: "dependabot-auto", runId, url: `https://github.com/a11ign/agent-org/actions/runs/${runId}`, event: "pull_request_target", conclusion, createdAt: NOW - minutes * 60 * 1000,
});
const THREE_FAILED = [run(3, 10, "startup_failure"), run(2, 20, "startup_failure"), run(1, 30, "startup_failure")];

/** A board over a fake code host serving `repositories`, with its state in a fresh directory, on a clock a test moves; every line the sweep says is kept. */
function boardOver(repositories: readonly string[] | (() => Promise<readonly string[]>) = [AGENT_ORG]) {
  const host = createFakeCodeHost();
  const dir = tmpDir("workflow-startups-");
  const clock = { ms: NOW };
  const said: string[] = [];
  const ctx = { codeHost: host, settings: { stateDir: dir }, now: () => clock.ms } as unknown as PoolContext;
  const reads = { repositories: typeof repositories === "function" ? repositories : async () => repositories, say: (line: string) => { said.push(line); } };
  return { host, dir, clock, said, ctx, sweep: () => syncWorkflowStartups(ctx, reads) };
}

test("A11-534: three startup_failure runs served for agent-org are one workflow-not-starting signal in board-signals.json, and needs_attention lists it", async () => {
  const board = boardOver();
  board.host.workflowRuns.runs.set(AGENT_ORG, THREE_FAILED);
  await board.sweep();
  const signals = loadSignals(board.dir);
  assert.deepEqual(signals, [{
    kind: "workflow-not-starting", key: null, since: NOW - 30 * 60 * 1000, act: ACT, target: `${AGENT_ORG}:${WORKFLOW}`,
    reason: `a11ign/agent-org dependabot-auto (${WORKFLOW}, on pull_request_target): the last 3 runs ended startup_failure, from https://github.com/a11ign/agent-org/actions/runs/1: ${NO_ERROR_TEXT}`,
  }]);
  assert.deepEqual(boardSignalItems(signals).map(({ kind, reason }) => [kind, reason]), [["workflow-not-starting", signals[0].reason]]);
  assert.deepEqual(board.host.workflowRuns.asked, [{ repository: AGENT_ORG, limit: RUNS_READ }]);
});

test("A11-534: with one success among the newest three, the sweep writes no signal, and one written before is cleared", async () => {
  const board = boardOver();
  board.host.workflowRuns.runs.set(AGENT_ORG, THREE_FAILED);
  await board.sweep();
  board.host.workflowRuns.runs.set(AGENT_ORG, [run(4, 5, "success"), ...THREE_FAILED.slice(0, 2)]);
  board.clock.ms += READ_EVERY_MS;
  await board.sweep();
  assert.deepEqual(loadSignals(board.dir), []);
});

test("A11-534: the runs are read once every 10 minutes, not at every refresh", async () => {
  const board = boardOver();
  board.host.workflowRuns.runs.set(AGENT_ORG, []);
  await board.sweep();
  board.clock.ms += READ_EVERY_MS - 1;
  await board.sweep();
  assert.equal(board.host.workflowRuns.asked.length, 1);
  board.clock.ms += 1;
  await board.sweep();
  assert.equal(board.host.workflowRuns.asked.length, 2);
});

test("A11-534: a repository whose runs could not be read keeps its signal and the log says so, while another repository's is written from its read", async () => {
  const board = boardOver([AGENT_ORG, TOOLCHAIN]);
  board.host.workflowRuns.runs.set(AGENT_ORG, THREE_FAILED);
  board.host.workflowRuns.runs.set(TOOLCHAIN, THREE_FAILED.map((each) => ({ ...each, url: each.url.replace("agent-org", "toolchain") })));
  await board.sweep();
  assert.equal(loadSignals(board.dir).length, 2);
  board.host.workflowRuns.runs.delete(AGENT_ORG);
  board.host.workflowRuns.runs.set(TOOLCHAIN, [{ ...run(4, 5, "success"), url: "https://github.com/a11ign/toolchain/actions/runs/4" }]);
  board.clock.ms += READ_EVERY_MS;
  await board.sweep();
  assert.deepEqual(loadSignals(board.dir).map(({ reason }) => reason.split(" ")[0]), [AGENT_ORG]);
  assert.deepEqual(board.said, ["workflow startups: the workflow runs of a11ign/agent-org could not be read, so what was found of it stands until the next read"]);
});

test("A11-534: a read that rejects is read as could not ask, and another source's signals are left as they were", async () => {
  const board = boardOver();
  const full: BoardSignal = { kind: "tracker-full", key: null, reason: "the tracker holds 248 of its 250 issues", since: 1, act: "archive closed issues" };
  setSignals(board.dir, "tracker-upkeep", [full]);
  board.host.recentWorkflowRuns = () => Promise.reject(new Error("gh: HTTP 502"));
  await board.sweep();
  assert.deepEqual(loadSignals(board.dir), [full]);
  assert.equal(board.said.length, 1);
});

test("A11-534: a code host without the read is not asked, and no signal file is written", async () => {
  const board = boardOver();
  board.host.recentWorkflowRuns = undefined;
  await board.sweep();
  assert.equal(existsSync(boardSignalsPath(board.dir)), false);
});

test("A11-534: a stuck trigger whose failures have left the newest runs read keeps its signal until a run on it starts", async () => {
  const board = boardOver();
  board.host.workflowRuns.runs.set(AGENT_ORG, THREE_FAILED);
  await board.sweep();
  const busy = Array.from({ length: RUNS_READ }, (_, i) => ({ ...run(100 + i, 5, "success"), workflow: ".github/workflows/ci.yml", name: "ci", event: "push" }));
  board.host.workflowRuns.runs.set(AGENT_ORG, busy);
  board.clock.ms += READ_EVERY_MS;
  await board.sweep();
  assert.match(loadSignals(board.dir)[0]?.reason ?? "", /the last 3 runs ended startup_failure, from https:\/\/github\.com\/a11ign\/agent-org\/actions\/runs\/1:/);
  board.host.workflowRuns.runs.set(AGENT_ORG, [run(9, 1, "success"), ...busy.slice(1)]);
  board.clock.ms += READ_EVERY_MS;
  await board.sweep();
  assert.deepEqual(loadSignals(board.dir), [], "a run on it that started clears it");
});

test("A11-534: a read that fails as a whole is tried again at the next refresh, not 10 minutes later", async () => {
  let listed = 0;
  const board = boardOver(async () => { listed += 1; if (listed === 1) throw new Error("git could not be read"); return [AGENT_ORG]; });
  board.host.workflowRuns.runs.set(AGENT_ORG, THREE_FAILED);
  await assert.rejects(board.sweep(), /git could not be read/);
  await board.sweep();
  assert.equal(loadSignals(board.dir).length, 1);
});

test("A11-534: a record that cannot be read rejects, rather than forget a stuck workflow", async () => {
  const board = boardOver();
  board.host.workflowRuns.runs.set(AGENT_ORG, []);
  writeFileSync(workflowStartupsPath(board.dir), "{ not json");
  await assert.rejects(board.sweep());
});

test("A11-534: a board with no reviewer gate serves the repositories its clones' origins name, each once, and leaves out a clone with none", () => {
  const host = createFakeCodeHost();
  const origins: Record<string, string> = { "/r/agent-org": "https://github.com/a11ign/agent-org.git", "/r/github": "git@github.com:a11ign/.github.git", "/r/copy": "https://github.com/a11ign/agent-org" };
  const clones = { "agent-org": "/r/agent-org", github: "/r/github", copy: "/r/copy", gone: "/r/gone" };
  assert.deepEqual(cloneRepositories(clones, (path) => origins[path], host), [AGENT_ORG, "a11ign/.github"]);
});
