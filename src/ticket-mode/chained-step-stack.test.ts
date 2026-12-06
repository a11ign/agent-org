import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeCodeHost, fakePullUrl } from "../plugins/fakes/code-host.ts";
import type { PoolContext } from "./pool-context.ts";
import { retargetStacked } from "./pool-tracker.ts";
import { nextStarts } from "./queue.ts";
import { recordBlockers, recordHeads } from "./queue/queue-transitions.ts";
import { recordStepBranches } from "./queue/queue-step-branches.ts";
import type { Entry, Queue } from "./queue/queue-entries-and-outcomes.ts";
import { stackNote, stackedOn, waitNote } from "./board-view/pull-status-and-notes.ts";
import type { Blocker } from "./source.ts";

const REPO = "agent-org";
const SLUG = `a11ign/${REPO}`;
const MERGED_STEP_PR = fakePullUrl(SLUG, 811);
const CURRENT_STEP_PR = fakePullUrl(SLUG, 812);
const FIRST_BRANCH = "a11-523-the-first-branch";
const STEP_11_BRANCH = `${FIRST_BRANCH}-step-11`;
const STEP_12_BRANCH = `${FIRST_BRANCH}-step-12`;
const HEAD = "a".repeat(40);

/** The merged steps 1 to 11 of A11-523's plan of 13, which a run on step 12 records. */
const MERGED_STEPS = Array.from({ length: 11 }, (_, at) => ({ step: at + 1, of: 13, prs: [fakePullUrl(SLUG, 800 + at)] }));

/** A11-523's run, on step 12 of 13 and at work, on the branch of step 12, with the fields of `over` set over it. */
const blockerRun = (over: Record<string, unknown> = {}): Entry => ({
  ticket: { key: "A11-523", branch: STEP_12_BRANCH }, repos: [REPO], model: "opus", effort: "high", plannedRepo: REPO, phase: "running", steps: MERGED_STEPS, planSteps: 13, ...over,
}) as unknown as Entry;

/** A11-528, queued behind A11-523 in the repository, with nothing of the blocker read yet, and the fields of `over` set over it. */
const chained = (over: Record<string, unknown> = {}): Entry => ({
  ticket: { key: "A11-528", branch: "a11-528-the-chained-ticket" }, repos: [REPO], model: "opus", effort: "high", plannedRepo: REPO, phase: "queued", ...over,
}) as unknown as Entry;

/** The tracker's word of A11-523: the one branch it names for a ticket, and the pull requests it lists, step 11's merged, with the fields of `over` set over it. */
const trackerBlocker = (over: Partial<Blocker> = {}): Blocker => ({ key: "A11-523", state: "started", status: "In Progress", branch: FIRST_BRANCH, pulls: { [MERGED_STEP_PR]: "merged" }, ...over }) as Blocker;

/** The queue of `entries` once the pool recorded the tracker's blockers `read` for A11-528, as it does when it reads them. */
function readBy(read: readonly Blocker[], ...entries: Entry[]): Queue {
  const queue = { entries, max: 3, paused: false } as unknown as Queue;
  return recordBlockers(queue, new Map([["A11-528", read]]));
}

const chainedOf = (queue: Queue): Entry => queue.entries.find((entry) => entry.ticket.key === "A11-528")!;
const startedKeys = (queue: Queue): string[] => nextStarts(queue, 0, 4).map((entry) => entry.ticket.key);
const baseOf = (queue: Queue) => stackedOn(chainedOf(queue), queue.entries).map(({ key, url, branch }) => ({ key, url, branch }));

test("A11-557: a ticket chained on a blocker between steps starts on the blocker's step branch, with the pull request that step has open", () => {
  const queue = readBy([trackerBlocker({ pulls: { [MERGED_STEP_PR]: "merged", [CURRENT_STEP_PR]: "open" } })], blockerRun(), chained());
  assert.equal(chainedOf(queue).blockers?.[0].branch, STEP_12_BRANCH, "the board stacks on the branch of the step the blocker is on, and not the one branch the tracker names");
  assert.deepEqual(startedKeys(queue), ["A11-528"], "it starts at once, while the blocker's step 12 is in review");
  assert.deepEqual(baseOf(queue), [{ key: "A11-523", url: CURRENT_STEP_PR, branch: STEP_12_BRANCH }]);
  assert.equal(stackNote(stackedOn(chainedOf(queue), queue.entries)), "Stacked on A11-523 #812");
  assert.equal(waitNote(chainedOf(queue), queue.entries), null, "and nothing holds it");
});

test("A11-557: a blocker between steps whose step branch is pushed with no pull request yet is stacked on at the branch alone; one with neither is waited for, and the card says what ends the wait", () => {
  const read = [trackerBlocker()];
  const unpushed = readBy(read, blockerRun(), chained());
  assert.deepEqual([startedKeys(unpushed), baseOf(unpushed)], [[], []], "no branch of step 12 is pushed: nothing to build on");
  assert.equal(waitNote(chainedOf(unpushed), unpushed.entries), "Waits for A11-523 to push step 12's branch", "said as what the run waits for, in place of `(running)`");
  const pushed = recordHeads(unpushed, new Map([["A11-528", new Map([["A11-523", HEAD]])]]));
  assert.deepEqual(baseOf(pushed), [{ key: "A11-523", url: null, branch: STEP_12_BRANCH }], "the pushed branch is built on");
  assert.deepEqual(startedKeys(pushed), ["A11-528"]);
  assert.equal(waitNote(chainedOf(pushed), pushed.entries), null);
});

test("A11-557: a blocker that is no step of a plan is stacked on as before: its tracker branch, and its merged pull requests let it go", () => {
  const single = { ticket: { key: "A11-523", branch: FIRST_BRANCH }, phase: "running", plannedRepo: REPO } as unknown as Entry;
  const open = readBy([trackerBlocker({ pulls: { [CURRENT_STEP_PR]: "open" } })], single, chained());
  assert.deepEqual(baseOf(open), [{ key: "A11-523", url: CURRENT_STEP_PR, branch: FIRST_BRANCH }], "the branch the tracker names");
  const merged = readBy([trackerBlocker({ pulls: { [CURRENT_STEP_PR]: "merged" } })], { ...single, phase: "finished" } as Entry, chained({ blockersDeclared: { [CURRENT_STEP_PR]: [{ kind: "closes" }] } }));
  assert.deepEqual([baseOf(merged), waitNote(chainedOf(merged), merged.entries)], [[], null], "its work is on the default branch: it is no base, and no wait");
});

test("A11-557: the last step of a plan is stacked on at its own branch, and a run whose steps are all merged is between none", () => {
  const last = readBy([trackerBlocker({ pulls: { [MERGED_STEP_PR]: "merged" } })], blockerRun({ steps: [...MERGED_STEPS, { step: 12, of: 13, prs: [CURRENT_STEP_PR] }], ticket: { key: "A11-523", branch: `${FIRST_BRANCH}-step-13` } }), chained());
  assert.equal(chainedOf(last).blockers?.[0].branch, `${FIRST_BRANCH}-step-13`, "the last step of a plan is still a step: it is stacked on at its own branch");
  const past = readBy([trackerBlocker()], blockerRun({ steps: [...MERGED_STEPS, { step: 12, of: 13, prs: [CURRENT_STEP_PR] }, { step: 13, of: 13, prs: [CURRENT_STEP_PR] }] }), chained());
  assert.equal(chainedOf(past).blockers?.[0].branch, FIRST_BRANCH, "a run whose steps are all merged is between none");
});

test("A11-557: a ticket the planner said to wait for to merge still waits for the blocker's merge, between steps or not", () => {
  const queue = readBy([trackerBlocker({ pulls: { [MERGED_STEP_PR]: "merged", [CURRENT_STEP_PR]: "open" } })], blockerRun(), chained({ waitMerged: ["A11-523"] }));
  assert.deepEqual([startedKeys(queue), baseOf(queue)], [[], []]);
  assert.equal(waitNote(chainedOf(queue), queue.entries), "Waits for A11-523 (running) to merge");
});

test("A11-557: a ticket chained on a blocker whose open pull request is itself stacked on an unmerged one waits for the stack to shorten (depth 2), and stacks once that merged", () => {
  const read = [trackerBlocker({ pulls: { [MERGED_STEP_PR]: "merged", [CURRENT_STEP_PR]: "open" } })];
  const stackedOnStep = { step: 11, repo: REPO, url: MERGED_STEP_PR, branch: STEP_11_BRANCH, head: HEAD };
  const full = readBy(read, blockerRun({ stepBase: stackedOnStep }), chained());
  assert.deepEqual([startedKeys(full), baseOf(full)], [[], []], "three deep: not built");
  assert.equal(waitNote(chainedOf(full), full.entries), "Waits for A11-523's stack to shorten: a stack is at most 2 deep");
  const shortened = readBy(read, blockerRun({ stepBase: { ...stackedOnStep, ended: "merged" } }), chained());
  assert.deepEqual(startedKeys(shortened), ["A11-528"], "step 11 merged: the blocker's pull request is on the default branch, and a stack on it is two deep");
  assert.equal(waitNote(chainedOf(shortened), shortened.entries), null);
  const below = { key: "A11-519", state: "started", status: "In Progress", branch: "a11-519-x", pulls: { [fakePullUrl(SLUG, 700)]: "open" } };
  const onBlocker = readBy(read, blockerRun({ blockers: [below] }), chained());
  assert.equal(waitNote(chainedOf(onBlocker), onBlocker.entries), "Waits for A11-523's stack to shorten: a stack is at most 2 deep", "a blocker stacked on another ticket's open pull request is as deep");
  const merged = readBy(read, blockerRun({ blockers: [{ ...below, pulls: { [fakePullUrl(SLUG, 700)]: "merged" } }] }), chained());
  assert.equal(waitNote(chainedOf(merged), merged.entries), null, "that one merged");
});

test("A11-557: the blockers of a queued run follow the blocker's run to its next step, and the head read of the earlier branch is dropped", () => {
  const pushed = recordHeads(readBy([trackerBlocker()], blockerRun(), chained()), new Map([["A11-528", new Map([["A11-523", HEAD]])]]));
  assert.equal(chainedOf(pushed).blockers?.[0].head, HEAD, "POSITIVE CONTROL: the head of step 12's branch is read");
  assert.equal(recordStepBranches(pushed), pushed, "nothing moved: the same queue");
  const next = { ...pushed, entries: pushed.entries.map((entry) => (entry.ticket.key === "A11-523" ? blockerRun({ ticket: { key: "A11-523", branch: `${FIRST_BRANCH}-step-13` }, steps: [...MERGED_STEPS, { step: 12, of: 13, prs: [CURRENT_STEP_PR] }] }) : entry)) } as Queue;
  const moved = chainedOf(recordStepBranches(next)).blockers?.[0];
  assert.deepEqual([moved?.branch, moved?.head], [`${FIRST_BRANCH}-step-13`, undefined], "the blocker is on step 13's branch, with no head until it is read");
  const started = { ...chainedOf(pushed), phase: "running" } as Entry;
  assert.equal(recordStepBranches({ ...next, entries: next.entries.map((entry) => (entry.ticket.key === "A11-528" ? started : entry)) } as Queue).entries.find((entry) => entry.ticket.key === "A11-528")?.blockers?.[0].branch, STEP_12_BRANCH, "a run that started keeps what it started with");
});

/** A11-528's finished run, whose pull request #812 is based on A11-523's step 11 branch, which merged, and which was started on it; A11-523 is on step 12's branch since. `base` is what the run records of its stack. */
function retargetWorld(base: Record<string, unknown> | undefined) {
  const host = createFakeCodeHost();
  host.seedPull(SLUG, 811, { head: STEP_11_BRANCH, state: "merged" });
  host.seedPull(SLUG, 812, { head: "a11-528-the-chained-ticket", base: STEP_11_BRANCH, files: ["src/chained.ts"] });
  const run = { ...chained({ phase: "finished" }), outcome: { kind: "ready-pr", prs: [{ repo: REPO, url: CURRENT_STEP_PR }] }, pullStates: { [CURRENT_STEP_PR]: "open" }, blockers: [trackerBlocker({ branch: STEP_12_BRANCH, pulls: { [MERGED_STEP_PR]: "merged" } })], ...(base === undefined ? {} : { stackBase: base }) } as unknown as Entry;
  let queue = { entries: [run], max: 3, paused: false } as unknown as Queue;
  const ctx = { settings: { planner: null }, codeHost: host, store: { get: () => queue, set: (next: Queue) => { queue = next; } }, now: () => 1_000_000, stackMergeAsked: new Map(), restacked: new Map(), restackSaid: new Set<string>(), rebasing: new Set<string>() } as unknown as PoolContext;
  return { host, sweep: () => retargetStacked(ctx) };
}

test("A11-557: a chained ticket's pull request, built on the blocker's step branch, is retargeted to the default branch when that step merges, though the blocker has moved to its next step", async () => {
  const without = retargetWorld(undefined);
  await without.sweep();
  assert.equal(without.host.pullAt(CURRENT_STEP_PR)!.base, STEP_11_BRANCH, "BASE: a run that records no base, with its blocker on step 12's branch, is left on the merged step 11's branch");
  const { host, sweep } = retargetWorld({ key: "A11-523", repo: REPO, branch: STEP_11_BRANCH, sha: HEAD });
  await sweep();
  assert.equal(host.pullAt(CURRENT_STEP_PR)!.base, "main", "the branch it was started on merged: its base moved to the default branch");
});

test("A11-557: the depth limit holds a run not stacked on the blocker yet, and keeps a stack the run was started on, or overlaps", () => {
  const read = [trackerBlocker({ pulls: { [MERGED_STEP_PR]: "merged", [CURRENT_STEP_PR]: "open" } })];
  const stackedOnStep = { step: 11, repo: REPO, url: MERGED_STEP_PR, branch: STEP_11_BRANCH, head: HEAD };
  const blocker = blockerRun({ stepBase: stackedOnStep });
  const unstarted = readBy(read, blocker, chained());
  assert.deepEqual(baseOf(unstarted), [], "POSITIVE CONTROL: a run not stacked on it yet waits");
  const started = readBy(read, blocker, chained({ stackBase: { key: "A11-523", repo: REPO, branch: STEP_12_BRANCH, sha: HEAD } }));
  assert.deepEqual(baseOf(started).map(({ key }) => key), ["A11-523"], "a run started on the blocker's branch stays stacked on it when the blocker is stacked in turn");
  const overlapping = readBy(read, blocker, chained({ overlapStack: { key: "A11-523", repo: REPO, branch: STEP_12_BRANCH, head: HEAD, url: CURRENT_STEP_PR, shared: null, others: [] } }));
  assert.deepEqual(baseOf(overlapping).map(({ key }) => key), ["A11-523"], "and so does a run that overlaps it, as the overlap decided");
});

test("A11-557: a blocker that is no step of a plan is held by the depth limit as well, and says its own hold first when its merged pull requests are unread", () => {
  const below = { key: "A11-519", state: "started", status: "In Progress", branch: "a11-519-x", pulls: { [fakePullUrl(SLUG, 700)]: "open" } };
  const single = { ticket: { key: "A11-523", branch: FIRST_BRANCH }, phase: "finished", plannedRepo: REPO, blockers: [below] } as unknown as Entry;
  const open = readBy([trackerBlocker({ pulls: { [CURRENT_STEP_PR]: "open" } })], single, chained());
  assert.equal(waitNote(chainedOf(open), open.entries), "Waits for A11-523's stack to shorten: a stack is at most 2 deep", "three tickets deep: the third waits");
  const merged = recordHeads(readBy([trackerBlocker({ pulls: { [CURRENT_STEP_PR]: "merged" } })], single, chained()), new Map([["A11-528", new Map([["A11-523", HEAD]])]]));
  assert.equal(waitNote(chainedOf(merged), merged.entries), "Waits for A11-523 (its merged pull requests are not read yet)", "a merged blocker is no base: the card says what holds it, not the stack");
});
