import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createFakeCodeHost, fakePullUrl } from "../../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../../plugins/fakes/tracker.ts";
import type { PoolContext } from "../pool-context.ts";
import { poolFixture } from "../pool-fixture.ts";
import { retargetStacked } from "../pool-tracker.ts";
import { ticketDir } from "../ticket-paths.ts";
import { stackDepthLine } from "../board-view/step-stack.ts";
import { reasonOf } from "../board-view/run-reason.ts";
import { finish, markStarting, planDone } from "./queue-transitions.ts";
import { stepBranchOf } from "../board-view/plan-steps.ts";
import { retry, type Entry, type Queue } from "./queue-entries-and-outcomes.ts";
import { queueNextStep } from "./queue-next-step.ts";
import { recordStepEnded, stackedStepRuns } from "./queue-stacked-step.ts";
import { logOf } from "./run-log.ts";

const REPO = "agent-org";
const STEP_ONE_PR = fakePullUrl(`a11ign/${REPO}`, 811);
const STEP_TWO_PR = fakePullUrl(`a11ign/${REPO}`, 812);
const BRANCH = "nbf-1-stack-it";
const HEAD = "a".repeat(40);
const GREEN = { head: HEAD, approved: false, review: "none", red: [], pending: [] } as const;

/** The finished run of step 1 of a two-step ticket: its pull request open at a green head, in the repository the plan names, with the fields of `over` set over it. */
const stepOne = (over: Record<string, unknown> = {}): Entry => ({
  ticket: { key: "NBF-1", branch: BRANCH }, repos: [REPO], model: "opus", effort: "high", planned: true, plannedRepo: REPO, projectRepo: REPO, paths: ["agent-org:src/a.ts"], phase: "finished", finishedAt: 100,
  outcome: { kind: "ready-pr", prs: [{ repo: REPO, url: STEP_ONE_PR }], partial: "step 1 of 2: the rest" }, partial: "step 1 of 2: the rest", pullStates: { [STEP_ONE_PR]: "open" }, pullHeads: { [STEP_ONE_PR]: GREEN }, ...over,
}) as unknown as Entry;

const queueOf = (...entries: Entry[]): Queue => ({ entries, max: 3, paused: false }) as unknown as Queue;
const only = (queue: Queue): Entry => queue.entries[0];

/** The queue `queue` once the sweep has queued each step it stacks, at `now`, as the pool applies it. */
function swept(queue: Queue, now = 200): Queue {
  return stackedStepRuns(queue).reduce((next, { entry, step, base }) => queueNextStep(next, entry.ticket.key, step, now, base), queue);
}

test("A11-557: a two-step ticket whose step 1 is open with green checks queues step 2 on step 1's pull request, before step 1 merges", () => {
  const queue = swept(queueOf(stepOne()));
  const next = only(queue);
  assert.equal(next.phase, "queued");
  assert.deepEqual(next.stepBase, { step: 1, repo: REPO, url: STEP_ONE_PR, branch: BRANCH, head: HEAD }, "built on step 1's pull request, its branch and the head the board read");
  assert.deepEqual(next.steps, [{ step: 1, of: 2, prs: [STEP_ONE_PR], open: true }], "step 1 is recorded as open, not merged");
  assert.equal(next.ticket.branch, `${BRANCH}-step-2`, "step 2 works on a branch of its own, so step 1's branch stays put");
  assert.deepEqual([next.outcome, next.partial, next.pullStates, next.session], [undefined, undefined, undefined, undefined], "a fresh worker: nothing of the finished run's outcome moves");
  assert.deepEqual(logOf(queue, "NBF-1").filter(({ kind }) => kind === "requeued").map((event) => (event as { why?: string }).why), ["next-step"], "and `requeued why=next-step` is logged");
  assert.equal(reasonOf(next as never).line, "Stacked on step 1 (#811); step 1 of 2 is open; step 2 queued");
});

test("A11-557: the same step queued once its pull request merged works on the earlier step's branch, as it always did", () => {
  const merged = stepOne({ pullStates: { [STEP_ONE_PR]: "merged" }, declared: { kind: "none", urls: [STEP_ONE_PR] } });
  const next = only(queueNextStep(queueOf(merged), "NBF-1", { step: 1, of: 2, prs: [STEP_ONE_PR] }, 200));
  assert.deepEqual([next.ticket.branch, next.stepBase, next.steps], [BRANCH, undefined, [{ step: 1, of: 2, prs: [STEP_ONE_PR] }]]);
});

test("A11-557: a step is stacked only on a pull request that is open and green at the head the board read", () => {
  assert.equal(stackedStepRuns(queueOf(stepOne())).length, 1, "POSITIVE CONTROL: the green one is selected");
  const not = (why: string, over: Record<string, unknown>): void => assert.deepEqual(stackedStepRuns(queueOf(stepOne(over))), [], why);
  not("a red check", { pullHeads: { [STEP_ONE_PR]: { ...GREEN, red: ["suite"] } } });
  not("a check still running", { pullHeads: { [STEP_ONE_PR]: { ...GREEN, pending: ["lint"] } } });
  not("a head the board has not read yet", { pullHeads: {} });
  not("a review asking for changes", { pullHeads: { [STEP_ONE_PR]: { ...GREEN, review: "changes-requested" } } });
  not("a pull request that merged", { pullStates: { [STEP_ONE_PR]: "merged" } });
  not("a pull request that closed", { pullStates: { [STEP_ONE_PR]: "closed" } });
  not("a run that is not finished", { phase: "running" });
  not("a run that waits on a person", { outcome: { kind: "needs-human", reason: "which?", prs: [{ repo: REPO, url: STEP_ONE_PR }] } });
  not("a ticket the tracker completed", { trackerState: "completed" });
  not("the last step, which closes the ticket", { partial: "step 2 of 2", outcome: { kind: "ready-pr", prs: [{ repo: REPO, url: STEP_ONE_PR }], partial: "step 2 of 2" }, steps: [{ step: 1, of: 2, prs: [STEP_TWO_PR] }] });
  not("a declaration that names no step, which the board counts after the merge", { partial: "the rest", outcome: { kind: "ready-pr", prs: [{ repo: REPO, url: STEP_ONE_PR }], partial: "the rest" } });
  not("a run that declared nothing remains", { partial: undefined });
  not("a pull request in another repository than the plan's", { plannedRepo: "other-repo" });
  not("a step with two pull requests", { outcome: { kind: "ready-pr", prs: [{ repo: REPO, url: STEP_ONE_PR }, { repo: "other", url: fakePullUrl("a11ign/other", 3) }], partial: "step 1 of 2" } });
  not("a ticket with no branch", { ticket: { key: "NBF-1" } });
});

test("A11-557: a third step waits for step 1 to merge: a step stacked on an open step queues nothing, and may stack on its own pull request once that step ended (depth 2)", () => {
  const stepTwo = (over: Record<string, unknown> = {}): Entry => stepOne({
    ticket: { key: "NBF-1", branch: `${BRANCH}-step-2` }, partial: "step 2 of 3: the rest", outcome: { kind: "ready-pr", prs: [{ repo: REPO, url: STEP_TWO_PR }], partial: "step 2 of 3: the rest" },
    pullStates: { [STEP_TWO_PR]: "open" }, pullHeads: { [STEP_TWO_PR]: GREEN }, steps: [{ step: 1, of: 3, prs: [STEP_ONE_PR], open: true }], planSteps: 3,
    stepBase: { step: 1, repo: REPO, url: STEP_ONE_PR, branch: BRANCH, head: HEAD }, ...over,
  });
  assert.deepEqual(stackedStepRuns(queueOf(stepTwo())), [], "step 2 is stacked on open step 1, so step 3 is not queued");
  assert.equal(stackDepthLine(stepTwo() as never), "Step 3 waits for step 1 (#811) to merge: a stack is at most 2 deep", "and the card says what holds it, and what ends the hold");
  assert.equal(reasonOf(stepTwo() as never).line, "Step 3 waits for step 1 (#811) to merge: a stack is at most 2 deep");
  const ended = recordStepEnded(queueOf(stepTwo({ phase: "finished" })), "NBF-1", "merged");
  assert.equal(only(ended).stepBase?.ended, "merged");
  assert.deepEqual(only(ended).steps, [{ step: 1, of: 3, prs: [STEP_ONE_PR] }], "step 1 is no longer open");
  const [third] = stackedStepRuns(ended);
  assert.deepEqual([third.step, third.base.url, third.base.branch], [{ step: 2, of: 3, prs: [STEP_TWO_PR], open: true }, STEP_TWO_PR, `${BRANCH}-step-2`], "once step 1 merged, step 3 stacks on step 2's pull request");
  const queued = only(queueNextStep(ended, "NBF-1", third.step, 300, third.base));
  assert.equal(queued.ticket.branch, `${BRANCH}-step-3`, "its branch carries one step suffix, not two");
  assert.equal(stackDepthLine(only(ended) as never), null, "an ended base holds nothing");
});

test("A11-557: a step whose own pull request is stacked on a blocker's open pull request is not stacked on again (it would be three deep), and is once that one merged", () => {
  const blocker = (state: string) => ({ key: "NBF-0", state: "started", status: "In Review", branch: "nbf-0", pulls: { [fakePullUrl(`a11ign/${REPO}`, 700)]: state } });
  assert.deepEqual(stackedStepRuns(queueOf(stepOne({ blockers: [blocker("open")] }))), []);
  assert.equal(stackedStepRuns(queueOf(stepOne({ blockers: [blocker("merged")] }))).length, 1);
  const overlapped = (below: Entry[]) => queueOf(stepOne({ overlapStack: { key: "NBF-9", repo: REPO, branch: "nbf-9", head: null, url: fakePullUrl(`a11ign/${REPO}`, 701), shared: null, others: [] } }), ...below);
  assert.deepEqual(stackedStepRuns(overlapped([{ ticket: { key: "NBF-9", branch: "nbf-9" }, phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: REPO, url: fakePullUrl(`a11ign/${REPO}`, 701) }] }, pullStates: { [fakePullUrl(`a11ign/${REPO}`, 701)]: "open" } } as unknown as Entry])), []);
  assert.equal(stackedStepRuns(overlapped([])).length, 1, "a base that is gone from the queue holds nothing");
});

test("A11-557: a stacked step that has not started when step 1 merges is the next step queued after a merge, and one that has started keeps its stack", () => {
  const queued = only(swept(queueOf(stepOne())));
  const unwound = only(recordStepEnded(queueOf(queued), "NBF-1", "merged"));
  assert.deepEqual([unwound.ticket.branch, unwound.stepBase, unwound.steps], [BRANCH, undefined, [{ step: 1, of: 2, prs: [STEP_ONE_PR] }]], "it works on the earlier step's branch, as the sequential flow does");
  const running = { ...queued, phase: "running" } as Entry;
  const kept = only(recordStepEnded(queueOf(running), "NBF-1", "merged"));
  assert.deepEqual([kept.ticket.branch, kept.stepBase?.ended, kept.steps], [`${BRANCH}-step-2`, "merged", [{ step: 1, of: 2, prs: [STEP_ONE_PR] }]], "its branch and its base's branch stay: its pull request is moved off them by the retarget");
  assert.deepEqual(recordStepEnded(queueOf(kept), "NBF-1", "closed"), queueOf(kept), "an ended base is not recorded again");
  assert.equal(only(recordStepEnded(queueOf(running), "NBF-1", "closed")).stepBase?.ended, "closed");
  const crashed = retry(finish(markStarting(queueOf(queued), "NBF-1", 210), "NBF-1", { kind: "crashed", reason: "gone" }, 220), "NBF-1", 230);
  assert.equal(only(crashed).stepBase?.started, true, "a step queued again after a crash has started: its worktree is on its own branch");
  assert.deepEqual(only(planDone(queueOf(queued), "NBF-1")).stepBase, queued.stepBase, "a plan written again for a queued step keeps what it is stacked on");
  const afterCrash = only(recordStepEnded(crashed, "NBF-1", "merged"));
  assert.deepEqual([afterCrash.ticket.branch, afterCrash.stepBase?.ended], [`${BRANCH}-step-2`, "merged"], "so step 1's merge does not move it back onto step 1's branch");
  assert.equal(reasonOf(queued as never).line, "Stacked on step 1 (#811); step 1 of 2 is open; step 2 queued");
});

test("A11-557: a step branch is the ticket's branch with one step suffix", () => {
  assert.deepEqual([stepBranchOf("a11-557-x", 2), stepBranchOf("a11-557-x-step-2", 3), stepBranchOf("a11-557-x-step-2", 2), stepBranchOf("step-2-x", 4)], ["a11-557-x-step-2", "a11-557-x-step-3", "a11-557-x-step-2", "step-2-x-step-4"]);
});

const TICKET = fakeTicket("NBF-1", { status: "In Progress", statusType: "started" });

/** NBF-1 finished on step 1 of 2, open at `STEP_ONE_PR` and green, over the fakes, with the fields of `over` set over its run. */
function pool(over: Record<string, unknown> = {}) {
  const tracker = createFakeTracker([TICKET]);
  const { assigned, read, download, keywords, stateTypes, pullStates, claim, claims, complete, comment, moveToWorkingState } = tracker;
  const source = { assigned, read, download, keywords, stateTypes, pullStates, claim, claims, complete, comment, moveToWorkingState };
  const codeHost = createFakeCodeHost();
  codeHost.seedPull(`a11ign/${REPO}`, 811, { head: BRANCH });
  const made = poolFixture({ keys: ["NBF-1"], source, clones: { [REPO]: `/repos/${REPO}` } });
  const [started] = made.store.get().entries;
  made.store.set({ ...made.store.get(), entries: [{ ...started, ...stepOne(), ticket: { ...started.ticket, branch: BRANCH }, ...over } as Entry] });
  return { ...made, tracker, codeHost, host: made.restart({ source, codeHost }) };
}

test("A11-557: the sweep queues step 2 while step 1 is in review, starts it on step 1's branch with a brief that says so, and tells it when step 1 merged", async () => {
  const { host, store, codeHost, settings } = pool();
  await host.refreshTracker();
  const [queued] = store.get().entries;
  assert.deepEqual([queued.phase, queued.stepBase?.url, queued.steps?.map(({ open }) => open)], ["queued", STEP_ONE_PR, [true]], "queued with step 1's pull request still open");
  assert.equal(codeHost.pullAt(STEP_ONE_PR)?.state, "open", "step 1 has not merged");
  await host.tick();
  const running = store.get().entries[0];
  assert.equal(running.phase, "running", "the next pass starts it");
  const brief = readFileSync(join(ticketDir(settings, "NBF-1"), "brief.md"), "utf8");
  assert.match(brief, /## Steps in review: you are stacked on step 1/);
  assert.ok(brief.includes(`ticket:worktree ${REPO} --from ${BRANCH} --step 2`), "it makes its worktree from step 1's branch as step 2");
  assert.ok(brief.includes(`gh stack link ${STEP_ONE_PR} <your pull request url>`) && brief.includes(`step 1's branch: \`gh pr create`), "its pull request is based on step 1's branch, and linked to step 1's");
  assert.doesNotMatch(brief, /## Steps already merged/, "it is not told step 1 merged");
  await host.refreshTracker();
  assert.equal(store.get().entries[0].stepBase?.ended, undefined, "step 1 is still open");
  codeHost.pullAt(STEP_ONE_PR)!.state = "merged";
  await host.refreshTracker();
  const after = store.get().entries[0];
  assert.deepEqual([after.phase, after.stepBase?.ended, after.steps?.map(({ open }) => open)], ["running", "merged", [undefined]], "step 1 merged: the run is told, its step is no longer open");
});

test("A11-557: the sweep queues nothing while step 1's checks are red, and queues step 2 once they pass", async () => {
  const { host, store } = pool({ pullHeads: { [STEP_ONE_PR]: { ...GREEN, red: ["suite"] } } });
  await host.refreshTracker();
  assert.deepEqual([store.get().entries[0].phase, store.get().entries[0].stepBase], ["finished", undefined]);
  store.set({ ...store.get(), entries: [{ ...store.get().entries[0], pullHeads: { [STEP_ONE_PR]: GREEN } }] });
  await host.refreshTracker();
  assert.equal(store.get().entries[0].phase, "queued");
});

const STEP_2_BRANCH = `${BRANCH}-step-2`;
const MOVED = "b".repeat(40);

/** Step 1's pull request (#1) merged, step 2's (#2) based on step 1's branch, and step 2's finished run, which records `stepBase` of what it is built on, when it does. `over` sets fields of that run over those, such as a run that is still running. */
function retargetWorld(stepBase: Record<string, unknown> | undefined, over: Record<string, unknown> = {}) {
  const host = createFakeCodeHost();
  host.seedPull(`a11ign/${REPO}`, 811, { head: BRANCH, state: "merged" });
  host.seedPull(`a11ign/${REPO}`, 812, { head: STEP_2_BRANCH, base: BRANCH, files: ["src/step-two.ts"] });
  host.pullAt(STEP_TWO_PR)!.head = MOVED;
  const run = {
    ticket: { key: "NBF-1", branch: STEP_2_BRANCH }, phase: "finished", plannedRepo: REPO, outcome: { kind: "ready-pr", prs: [{ repo: REPO, url: STEP_TWO_PR }] }, pullStates: { [STEP_TWO_PR]: "open" },
    ...(stepBase === undefined ? {} : { stepBase }), ...over,
  } as unknown as Entry;
  let queue = queueOf(run);
  const ctx = { settings: { planner: null }, codeHost: host, store: { get: () => queue, set: (next: Queue) => { queue = next; } }, now: () => 1_000_000, stackMergeAsked: new Map(), restacked: new Map(), restackSaid: new Set<string>(), rebasing: new Set<string>() } as unknown as PoolContext;
  return { host, sweep: () => retargetStacked(ctx), run: () => queue.entries[0] };
}

test("A11-557: when step 1 merges, step 2's pull request is retargeted to the default branch, which it was not without the step base", async () => {
  const without = retargetWorld(undefined);
  await without.sweep();
  assert.equal(without.host.pullAt(STEP_TWO_PR)!.base, BRANCH, "BASE: a run that records no step base is left on step 1's branch");
  const { host, sweep } = retargetWorld({ step: 1, repo: REPO, url: STEP_ONE_PR, branch: BRANCH, head: HEAD, ended: "merged" });
  await sweep();
  assert.equal(host.pullAt(STEP_TWO_PR)!.base, "main", "its base moved to the default branch");
});

test("A11-557: a step that is still running when step 1 merges has its pull request retargeted, a run with no step base does not", async () => {
  const running = { phase: "running", outcome: undefined, opened: [{ repo: REPO, url: STEP_TWO_PR }] };
  const ended = { step: 1, repo: REPO, url: STEP_ONE_PR, branch: BRANCH, head: HEAD, ended: "merged" };
  const without = retargetWorld(undefined, running);
  await without.sweep();
  assert.equal(without.host.pullAt(STEP_TWO_PR)!.base, BRANCH, "BASE: a running run that records no step base is left alone");
  const { host, sweep, run } = retargetWorld(ended, running);
  await sweep();
  assert.equal(host.pullAt(STEP_TWO_PR)!.base, "main", "a running step's pull request is moved to the default branch");
  assert.equal(run().phase, "running", "and the run itself is not touched");
});
