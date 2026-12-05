// no-token: none -- herdr is an injected function that records its calls; nothing is spawned
// A11-479: the pool reads the end of a run's pane with one `agent read --source recent --lines N`, never another herdr verb, and asks herdr nothing for a run with no workspace
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PoolContext } from "./pool-context.ts";
import { PaneReadFailure, readPaneTail } from "./pool-pane-read.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";
import type { TicketSettings } from "./settings.ts";
import type { Ticket } from "./source.ts";
import { paneFixture } from "./fixtures/pane/pane-fixtures.ts";

const ticket = (key: string): Ticket => ({ parent: null, key, title: key, description: "", url: `https://linear.app/x/${key}`, branch: key.toLowerCase(), status: "In Progress", statusOrder: 0, team: "A11", project: null, priority: 0 });

const RUNNING: Entry = { ticket: ticket("A11-467"), repos: [], model: "opus", effort: "high", phase: "running", queuedAt: 1, startedAt: 2, workspace: "w7", pane: "w7-1" };
const QUEUED: Entry = { ticket: ticket("A11-500"), repos: [], model: "opus", effort: "high", phase: "queued", queuedAt: 1 };
const ENDED: Entry = { ticket: ticket("A11-501"), repos: [], model: "opus", effort: "high", phase: "finished", queuedAt: 1, finishedAt: 3, lastTerminal: { workspace: "w2", pane: "w2-1" } };

/** A pool context over `entries`, whose herdr answers `answer` and records every call. */
function contextOf(entries: readonly Entry[], answer: (args: string[]) => Promise<string>) {
  const calls: string[][] = [];
  const ctx = {
    store: { get: () => ({ entries }), set: () => undefined },
    settings: { herdrSession: "agent-org", stateDir: "/state", worktreeRoot: "/work" } as TicketSettings,
    session: { session: "agent-org" },
    herdrCall: (args: string[]) => { calls.push(args); return answer(args); },
  } as unknown as PoolContext;
  return { ctx, calls };
}

test("a running run's pane is read with agent read --source recent --lines N, and nothing else is asked of herdr", async () => {
  const { ctx, calls } = contextOf([RUNNING], async () => paneFixture("trust"));
  const tail = await readPaneTail(ctx, "A11-467", 40);
  assert.deepEqual(calls, [["--session", "agent-org", "agent", "read", "w7-1", "--source", "recent", "--lines", "40"]]);
  assert.deepEqual(tail, { key: "A11-467", phase: "running", workspace: "w7", pane: "w7-1", text: paneFixture("trust") });
});

test("a queued run, and an ended run whose workspace is closed, answer no text with why, and ask herdr nothing", async () => {
  const { ctx, calls } = contextOf([QUEUED, ENDED], async () => { throw new Error("herdr was asked"); });
  assert.deepEqual(await readPaneTail(ctx, "A11-500", 40), { key: "A11-500", phase: "queued", workspace: null, pane: null, text: null, why: "A11-500 is queued: its run has no terminal yet" });
  assert.deepEqual(await readPaneTail(ctx, "A11-501", 40),
    { key: "A11-501", phase: "finished", workspace: null, pane: null, text: null, why: "A11-501's run has ended and its workspace is closed, so there is no terminal to read" });
  assert.deepEqual(calls, []);
});

test("a key with no run on the board is null, and asks herdr nothing", async () => {
  const { ctx, calls } = contextOf([RUNNING], async () => "");
  assert.equal(await readPaneTail(ctx, "A11-999", 40), null);
  assert.deepEqual(calls, []);
});

test("herdr's refusal is thrown on as a PaneReadFailure that names herdr, with a token in its reason redacted", async () => {
  const token = "ghp_0123456789abcdefghijklmnopqrstuvwxyz";
  const { ctx } = contextOf([RUNNING], async () => { throw Object.assign(new Error("exit 1"), { stderr: `pane_not_found: w7-1 (auth ${token})\n` }); });
  await assert.rejects(readPaneTail(ctx, "A11-467", 40), (err: unknown) => {
    assert.ok(err instanceof PaneReadFailure);
    assert.equal(err.message, "herdr could not read A11-467's pane: pane_not_found: w7-1 (auth [redacted])");
    return true;
  });
});
