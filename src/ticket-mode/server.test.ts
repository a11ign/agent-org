// no-token: gh -- Linear and the pool are injected; the one server listens on 127.0.0.1 for the length of a test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { claimantOf, parseTicketSettings } from "./settings.ts";
import { runStatus } from "./board-view/pull-status-and-notes.ts";
import { markPublishRunning, markPublishStarting, respond as respondQueued } from "./queue/queue-transitions.ts";
import { markWriterRunning, markWriterStarting, queueWriter, writerFailed } from "./queue.ts";
import { dismiss as dismissRun, remove as removeQueued, retry as retryQueued } from "./queue/queue-entries-and-outcomes.ts";
import { retryRefusal } from "./queue/queue-retry-refusal.ts";
import { refusal } from "./local-http.ts";
import { logEvent, logOf } from "./queue/run-log.ts";
import { checkGhWrapperAtStart, STOPPED_BEFORE_QUEUEING, createBoard, runNodeProgram, dependencyUpdatesOf, FEEDBACK_MS, holdsKey, idleBlockersOf, REVIEW_START_MS, retroOf, startFeedbackSweeps, type BoardDeps } from "./server.ts";
import type { Outcome } from "./queue/queue-entries-and-outcomes.ts";
import { DEPENDENCY_PULL_AUTHOR } from "../plugins/contracts/code-host.ts";
import type { Ticket, TicketSource } from "./source.ts";
import { createFakeExposure } from "../plugins/fakes/exposure.ts";
import { createFakeTracker } from "../plugins/fakes/tracker.ts";
import type { View } from "./settings-view.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { flakesPath, recordFlakes } from "./flakes.ts";

const ticket = (key: string, title = key) => ({ key, title, description: "", url: "", branch: key.toLowerCase(), status: "Backlog", statusOrder: 0, team: "NBF", project: null, priority: 0 }) as Ticket;
const KEY = "a".repeat(48);

/** Queues NBF-1 on board `served`, then sets its run finished with `outcome`. */
async function queueFinished(served: ReturnType<typeof board>, outcome: Outcome): Promise<void> {
  await served.api("GET", "/api/tickets", {});
  await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" });
  // The pull requests read as ready to merge at their head: a reviewed outcome alone does not make a run Ready to merge (A11-179).
  const pullHeads = Object.fromEntries(("prs" in outcome ? outcome.prs : []).map(({ url }) => [url, { head: "h1", approved: true, review: "approved" as const, red: [], pending: [] }]));
  served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((e) => ({ ...e, phase: "finished" as const, outcome, pullHeads })) });
}

function board(port = 4747, ticketSettings: Record<string, unknown> = {}, extra: Partial<BoardDeps> = {}, tracker?: TicketSource) {
  const dir = tmpDir("ticket-server-");
  const settings = parseTicketSettings({ clones: { "nbl-ui-netbox": "/r/netbox", "platform-monorepo": "/r/pm" }, stateDir: dir, tickets: { port, ...ticketSettings } });
  const source: TicketSource = tracker ?? createFakeTracker([ticket("NBF-1"), ticket("NBF-2"), { ...ticket("VE-9"), statusType: "completed" }]);
  const ticks: string[] = [];
  const held: { now: { name: string; reason: string; since: number } | null } = { now: null };
  const pool = {
    held: () => held.now,
    tick: async () => { ticks.push("tick"); }, stop: (key: string) => { ticks.push(`stop ${key}`); }, close: async (key: string) => { ticks.push(`close ${key}`); },
    dismiss: async (key: string) => { ticks.push(`dismiss ${key}`); },
    applyEdit: async (key: string) => { ticks.push(`apply-edit ${key}`); },
    discardEdit: (key: string) => { ticks.push(`discard-edit ${key}`); },
    // The pool takes Respond, closing a parked run's workspace first: here only the queue's part, which can refuse.
    respond: async (key: string) => { ticks.push(`respond ${key}`); made.store.set(respondQueued(made.store.get(), key, 7)); },
    stopWriterRun: (id: string) => { ticks.push(`stop-writer ${id}`); },
    // The pool takes Retry (A11-355), and refuses, naming why, a run that cannot be retried: here the queue's part, which says why.
    retry: async (key: string) => {
      ticks.push(`retry ${key}`);
      const run = made.store.get().entries.find((e) => e.ticket.key === key);
      const refusal = run === undefined ? `${key} is not on the board` : retryRefusal(run);
      if (refusal !== null) throw new Error(`${refusal}, so it was not retried`);
      made.store.set(retryQueued(made.store.get(), key, 7));
    },
    // The pool takes a queued run off, after putting its ticket back: here only the queue's part, which the board's store is asked for.
    remove: async (key: string) => { ticks.push(`remove ${key}`); made.store.set(removeQueued(made.store.get(), key)); },
    reconcile: async () => {}, ensureSession: async () => {}, refreshTracker: async () => {}, watchFeedback: () => {}, releaseReviewers: () => {}, retargetStacked: () => {}, rebaseStacked: async () => {}, reviewNewHeads: () => {},
  };
  const made = createBoard({ settings, source, codeHost: createFakeCodeHost(), key: KEY, queuePath: join(dir, "queue.json"), choicePath: join(dir, "choice.json"), pool, now: () => 7, ...extra });
  return { ...made, ticks, dir, settings, hold: (now: typeof held.now) => { held.now = now; } };
}

test("A11-219: /api/queue sends a run's worker, and its own read sends its planned steps, current step and event log, which the server's own queueing began", async () => {
  const served = board();
  await served.api("GET", "/api/tickets", {});
  await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" });
  const plannedSteps = [{ n: 1, title: "Read the queue" }, { n: 2, title: "Record it" }];
  const worker = { instance: "agents", host: "agents-host" };
  served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((entry) => ({ ...entry, plannedSteps, currentStep: 2, worker })) });
  const [status, queue] = await served.api("GET", "/api/queue", {}) as [number, any];
  assert.equal(status, 200);
  assert.deepEqual([queue.entries[0].plannedSteps, queue.entries[0].currentStep, queue.entries[0].worker, queue.runLog], [undefined, undefined, worker, undefined], "the list sends the worker and leaves the rest to the run's own read (A11-270)");
  const [ownStatus, own] = await served.api("GET", "/api/queue/NBF-1", {}) as [number, any];
  assert.equal(ownStatus, 200);
  assert.deepEqual([own.entry.plannedSteps, own.entry.currentStep, own.entry.worker], [plannedSteps, 2, worker]);
  assert.deepEqual(own.runLog, [{ at: 7, kind: "queued", model: "sonnet", effort: "high", planFirst: false }]);
});

test("A11-543: queuing a ticket again on another model changes its record, keeps its place, and the answer reads what the record holds", async () => {
  const ticketBoard = board();
  await ticketBoard.api("GET", "/api/tickets", {});
  await ticketBoard.api("POST", "/api/queue", { keys: ["NBF-1"], model: "opus", effort: "medium" });
  const batch = { ...ticketBoard.store.get().entries[0], batch: "b7-0" };
  ticketBoard.store.set({ ...ticketBoard.store.get(), entries: [batch] });
  const [status, answer] = await ticketBoard.api("POST", "/api/queue", { keys: ["NBF-1", "NBF-2"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(status, 200);
  assert.deepEqual(answer.choices, [{ key: "NBF-1", outcome: "changed", model: "sonnet", effort: "high", from: { model: "opus", effort: "medium" } }, { key: "NBF-2", outcome: "queued", model: "sonnet", effort: "high" }]);
  const [one, two] = ticketBoard.store.get().entries;
  assert.deepEqual([one.ticket.key, one.model, one.effort, one.batch, two.model, two.effort], ["NBF-1", "sonnet", "high", "b7-0", "sonnet", "high"]);
  const [, own] = await ticketBoard.api("GET", "/api/queue/NBF-1", {}) as [number, any];
  const requeued = own.runLog.filter((event: any) => event.kind === "requeued");
  assert.deepEqual(requeued, [{ kind: "requeued", why: "choice", from: { model: "opus", effort: "medium" }, to: { model: "sonnet", effort: "high" }, at: 7 }]);
  const [, again] = await ticketBoard.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  assert.deepEqual(again.choices, [{ key: "NBF-1", outcome: "unchanged", model: "sonnet", effort: "high" }]);
});

test("A11-543: a queue request that says keepExisting leaves a ticket already queued on its own model, and answers that nothing changed", async () => {
  const ticketBoard = board();
  await ticketBoard.api("GET", "/api/tickets", {});
  await ticketBoard.api("POST", "/api/queue", { keys: ["NBF-1"], model: "opus", effort: "medium" });
  const [, answer] = await ticketBoard.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high", keepExisting: true }) as [number, any];
  assert.deepEqual(answer.choices, [{ key: "NBF-1", outcome: "unchanged", model: "opus", effort: "medium" }]);
  assert.deepEqual([ticketBoard.store.get().entries[0].model, ticketBoard.store.get().entries[0].effort], ["opus", "medium"]);
});

test("A11-543: the board's own queueing (a sweep, a writer run, queue-children) leaves a ticket already on the queue on its own model", async () => {
  const ticketBoard = board();
  await ticketBoard.api("GET", "/api/tickets", {});
  await ticketBoard.api("POST", "/api/queue", { keys: ["NBF-1"], model: "opus", effort: "medium" });
  const choices = ticketBoard.queueTickets([ticket("NBF-1")], { model: "sonnet", effort: "high" }, { plan: false });
  assert.deepEqual([choices, ticketBoard.store.get().entries.map(({ model, effort }) => [model, effort]), ticketBoard.store.get().runLog?.["NBF-1"]?.length], [[], [["opus", "medium"]], 1]);
});

test("A11-543: a ticket queued again while it runs answers that the change applies from its next round", async () => {
  const ticketBoard = board();
  await ticketBoard.api("GET", "/api/tickets", {});
  await ticketBoard.api("POST", "/api/queue", { keys: ["NBF-1"], model: "opus", effort: "medium" });
  ticketBoard.store.set({ ...ticketBoard.store.get(), entries: ticketBoard.store.get().entries.map((entry) => ({ ...entry, phase: "running" as const })) });
  const [, answer] = await ticketBoard.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  assert.deepEqual(answer.choices, [{ key: "NBF-1", outcome: "next-round", model: "sonnet", effort: "high", from: { model: "opus", effort: "medium" } }]);
  assert.deepEqual([ticketBoard.store.get().entries[0].phase, ticketBoard.store.get().entries[0].model], ["running", "sonnet"]);
});

test("/api/parents reads the parents of the person's tickets that are not the person's own, and leaves out one it cannot read", async () => {
  const dir = tmpDir("ticket-server-parents-");
  const settings = parseTicketSettings({ clones: { "nbl-ui-netbox": "/r/netbox" }, stateDir: dir });
  const reads: string[] = [];
  const child = (key: string, parent: string | null) => ({ ...ticket(key), parent });
  const source: TicketSource = {
    assigned: async () => [child("VE-65", "NBF-1917"), child("NBF-1936", "NBF-1917"), child("NBF-1", null), child("NBF-2", "NBF-1"), child("VAL-11", "NBF-404"), child("X-1", "NBF-500")],
    read: async (key) => {
      reads.push(key);
      if (key === "NBF-500") throw new Error("Linear answered 500");
      return key === "NBF-1917" ? child("NBF-1917", null) : null;
    },
    download: async () => [],
  };
  const pool = { tick: async () => {}, reviewNewHeads: () => {}, stopWriterRun: () => {}, stop: () => {}, close: async () => {}, dismiss: async () => {}, remove: async () => {}, reconcile: async () => {}, ensureSession: async () => {}, refreshTracker: async () => {}, watchFeedback: () => {}, releaseReviewers: () => {}, retargetStacked: () => {}, rebaseStacked: async () => {}, applyEdit: async () => {}, discardEdit: () => {}, respond: async () => {} };
  const { api } = createBoard({ settings, source, codeHost: createFakeCodeHost(), key: KEY, queuePath: join(dir, "queue.json"), choicePath: join(dir, "choice.json"), pool, now: () => 7 });
  await api("GET", "/api/tickets", {});
  const [status, parents] = await api("GET", "/api/parents", {}) as [number, Ticket[]];
  assert.equal(status, 200);
  assert.deepEqual(parents.map((p) => p.key), ["NBF-1917"]);
  assert.deepEqual(reads, ["NBF-1917", "NBF-404", "NBF-500"], "each missing parent once, and never NBF-1, which is the person's own");
});

test("a request to another host is refused, and so is a write from another origin", () => {
  assert.equal(refusal({ headers: { host: "127.0.0.1:4747" }, method: "GET" }, 4747), null);
  assert.equal(refusal({ headers: { host: "localhost:4747" }, method: "POST", origin: undefined } as any, 4747), null);
  assert.match(String(refusal({ headers: { host: "evil.example:4747" }, method: "GET" }, 4747)), /own host/, "a DNS-rebound name is refused");
  assert.match(String(refusal({ headers: { host: "127.0.0.1:4747", origin: "https://evil.example" }, method: "POST" }, 4747)), /another origin/);
  assert.equal(refusal({ headers: { host: "127.0.0.1:4747", origin: "http://127.0.0.1:4747" }, method: "POST" }, 4747), null);
});

test("queueing takes the tickets you selected with the model and effort sent, no repository until the worker chooses one, and wakes the pool", async () => {
  const served = board();
  await served.api("GET", "/api/tickets", {});
  const [status, queue] = await served.api("POST", "/api/queue", { keys: ["NBF-2", "VE-9"], model: "opus", effort: "max" }) as [number, any];
  assert.equal(status, 200);
  assert.deepEqual(queue.entries.map((e: any) => [e.ticket.key, e.repos, e.model, e.effort]), [
    ["NBF-2", [], "opus", "max"],
    ["VE-9", [], "opus", "max"],
  ], "VE-9 was not in the assigned list, so it was read by key");
  assert.ok(existsSync(join(served.dir, "queue.json")));
  assert.deepEqual(served.ticks, ["tick"]);
  const [, config] = await served.api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual(config.choice, { model: "opus", effort: "high", planModel: "opus", planEffort: "high" }, "the settings decide new runs; queueing does not change them");
});

test("the settings save the part of the choice they name, keep the other part, refuse an unknown or empty change, and wake nothing", async () => {
  const served = board();
  const [, model] = await served.api("POST", "/api/choice", { model: "sonnet" }) as [number, any];
  assert.deepEqual(model, { choice: { model: "sonnet", effort: "high", planModel: "opus", planEffort: "high" } });
  const [, effort] = await served.api("POST", "/api/choice", { effort: "max" }) as [number, any];
  assert.deepEqual(effort, { choice: { model: "sonnet", effort: "max", planModel: "opus", planEffort: "high" } }, "a change to the effort keeps the model saved before it");
  await assert.rejects(served.api("POST", "/api/choice", { model: "gpt" }), /model must be one of/);
  await assert.rejects(served.api("POST", "/api/choice", { effort: "huge" }), /effort must be one of/);
  await assert.rejects(served.api("POST", "/api/choice", {}), /name a model or an effort/);
  const [, config] = await served.api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual(config.choice, { model: "sonnet", effort: "max", planModel: "opus", planEffort: "high" });
  assert.deepEqual(served.ticks, [], "a setting for new runs wakes nothing");
});

test("a saved model or effort the board no longer offers falls back, so queueing with the settings is never refused", async () => {
  const served = board();
  writeFileSync(join(served.dir, "choice.json"), JSON.stringify({ model: "gpt-9", effort: "max", planModel: "sonnet", planEffort: "huge" }));
  const [, config] = await served.api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual(config.choice, { model: "opus", effort: "max", planModel: "sonnet", planEffort: "high" });
});

test("planning has its own model and effort in the settings, opus at high until changed, and changing it leaves the run's alone", async () => {
  const served = board();
  const [, before] = await served.api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual([before.choice.planModel, before.choice.planEffort], ["opus", "high"]);
  await served.api("POST", "/api/choice", { model: "sonnet" });
  const [, saved] = await served.api("POST", "/api/choice", { planEffort: "max" }) as [number, any];
  assert.deepEqual(saved.choice, { model: "sonnet", effort: "high", planModel: "opus", planEffort: "max" });
  await assert.rejects(served.api("POST", "/api/choice", { planModel: "gpt" }), /model must be one of/);
});

/** A board whose machine plans, over a tracker that takes plans: NBF-1 has a plan of its own and NBF-2 has none. */
function planningBoard(attachPlan: TicketSource["attachPlan"] | null = async () => null, run = "plan {key} into {dir}") {
  const dir = tmpDir("ticket-server-planning-");
  const settings = parseTicketSettings({ clones: { "nbl-ui-netbox": "/r/netbox" }, stateDir: dir,
    tickets: { plan: "-plan-[^/]*\\.md$", planner: { run, state: "Planned" } } });
  const planned = { ...ticket("NBF-1"), uploads: ["NBF-1-0001-plan-x.md"] };
  const source: TicketSource = { assigned: async () => [planned, ticket("NBF-2"), ticket("NBF-3")], read: async () => null, download: async () => [], ...(attachPlan ? { attachPlan } : {}) };
  const pool = { tick: async () => {}, reviewNewHeads: () => {}, stopWriterRun: () => {}, stop: () => {}, close: async () => {}, dismiss: async () => {}, remove: async () => {}, reconcile: async () => {}, ensureSession: async () => {}, refreshTracker: async () => {}, watchFeedback: () => {}, releaseReviewers: () => {}, retargetStacked: () => {}, rebaseStacked: async () => {}, applyEdit: async () => {}, discardEdit: () => {}, respond: async () => {} };
  return createBoard({ settings, source, codeHost: createFakeCodeHost(), key: KEY, queuePath: join(dir, "queue.json"), choicePath: join(dir, "choice.json"), pool, now: () => 7 });
}

test("queueing with plan first plans each ticket without a plan of its own, on the planning model and effort, and leaves the others to be worked", async () => {
  const served = planningBoard();
  await served.api("GET", "/api/tickets", {});
  await served.api("POST", "/api/choice", { planModel: "opus", planEffort: "max" });
  const [, queue] = await served.api("POST", "/api/queue", { keys: ["NBF-1", "NBF-2"], model: "sonnet", effort: "high", plan: true }) as [number, any];
  assert.deepEqual(queue.entries.map((e: any) => [e.ticket.key, e.model, e.plan ?? null]), [["NBF-1", "sonnet", null], ["NBF-2", "sonnet", { model: "opus", effort: "max" }]]);
  const [, config] = await served.api("GET", "/api/config", {}) as [number, any];
  assert.equal(config.planner, true, "the page is told this board plans");
});

test("the tickets one press of Queue plans first are one batch when the planner names {keys}, and each is planned alone when it names only {key}", async () => {
  for (const [run, batches] of [["plan {keys} into {dir}", ["b7-0", "b7-0"]], ["plan {key} into {dir}", [null, null]]] as const) {
    const served = planningBoard(async () => null, run);
    await served.api("GET", "/api/tickets", {});
    const [, queue] = await served.api("POST", "/api/queue", { keys: ["NBF-1", "NBF-2", "NBF-3"], model: "sonnet", effort: "high", plan: true }) as [number, any];
    assert.deepEqual(queue.entries.slice(1).map((e: any) => e.batch ?? null), batches, run);
    assert.equal(queue.entries[0].batch, undefined, "a ticket with a plan of its own is in no batch");
  }
});

/** A tracker of the tickets given, with another instance's claim (`desk.99999999`) on each key `claimed` names. */
function trackerClaimedBy(claimed: readonly string[], tickets: readonly Ticket[]) {
  const tracker = createFakeTracker(tickets);
  for (const key of claimed) tracker.setClaimant(key, "desk.99999999");
  return tracker;
}

/** Queues NBF-1 on board `served`: the answer's status, and its refusal's sentence, when it has one. */
async function queueNbf1(served: ReturnType<typeof board>): Promise<[number, string | undefined]> {
  const [status, answer] = await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  return [status, answer.error];
}

/** The tickets the page lists on board `served`, each with `taken` where another instance holds it. */
async function listedTickets(served: ReturnType<typeof board>): Promise<any[]> {
  const [, listed] = await served.api("GET", "/api/tickets", {}) as [number, any[]];
  return listed;
}

const inProgress = (key: string) => ({ ...ticket(key), status: "In Progress", statusType: "started" }) as Ticket;

test("A11-144: a ticket another instance holds is marked taken in the list, and queueing it is refused with 409 naming its state and the claimant", async () => {
  const tracker = trackerClaimedBy(["NBF-1"], [inProgress("NBF-1"), ticket("NBF-2")]);
  const served = board(4747, {}, {}, tracker);
  const [, listed] = await served.api("GET", "/api/tickets", {}) as [number, any];
  assert.equal(listed.find((t: any) => t.key === "NBF-1").taken, "In Progress");
  assert.equal(listed.find((t: any) => t.key === "NBF-2").taken, undefined, "a ticket no state marks is not taken");
  const [status, refused] = await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(status, 409);
  assert.equal(refused.error, "NBF-1 is In Progress in the tracker and desk.99999999 claimed it, so another instance holds it");
  const [queuedStatus] = await served.api("POST", "/api/queue", { keys: ["NBF-2"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(queuedStatus, 200, "a ticket that is not taken queues as before");
});

test("A11-144: a state the team's takenStates names marks its claimed tickets taken, even without the started type", async () => {
  const planned = { ...ticket("NBF-2"), status: "Planned" } as Ticket;
  const tracker = trackerClaimedBy(["NBF-2"], [planned]);
  const served = board(4747, { providers: { tracker: { provider: "linear", takenStates: ["Planned"] } } }, {}, tracker);
  const [, listed] = await served.api("GET", "/api/tickets", {}) as [number, any];
  assert.equal(listed[0].taken, "Planned");
  const other = board(4747, { providers: { tracker: { provider: "linear", takenStates: [] } } }, {}, tracker);
  const [, unlisted] = await other.api("GET", "/api/tickets", {}) as [number, any];
  assert.equal(unlisted[0].taken, undefined, "an empty list takes no state that is not started");
});

test("A11-144: a ticket this instance holds a run for is not marked taken, though the tracker now shows it In Progress under another instance's claim", async () => {
  const tracker = createFakeTracker([ticket("NBF-1")]);
  const served = board(4747, {}, {}, tracker);
  await served.api("GET", "/api/tickets", {});
  const [queued] = await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(queued, 200);
  tracker.seed({ ...tracker.ticketOf("NBF-1")!, status: "In Progress", statusType: "started" });
  tracker.setClaimant("NBF-1", "desk.99999999");
  const [, listed] = await served.api("GET", "/api/tickets", {}) as [number, any];
  assert.equal(listed[0].taken, undefined, "this instance's own run holds it");
});

test("A11-168: a ticket In Progress from this instance's own dismissed run, claimed by this instance, is listed free and is queued", async () => {
  const tracker = createFakeTracker([inProgress("NBF-1")]);
  const served = board(4747, {}, {}, tracker);
  tracker.setClaimant("NBF-1", claimantOf(served.settings));
  const [, listed] = await served.api("GET", "/api/tickets", {}) as [number, any];
  assert.equal(listed[0].taken, undefined, "its latest claim names this instance");
  const [status, queue] = await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(status, 200);
  assert.deepEqual(queue.entries.map((e: any) => e.ticket.key), ["NBF-1"]);
});

test("A11-173: a stopped partial run on a plan with no remaining step is dismissed and its In Progress ticket, claimed by this instance, is queued again with no state move", async () => {
  const tracker = createFakeTracker([inProgress("NBF-1")]);
  const served = board(4747, {}, {}, tracker);
  tracker.setClaimant("NBF-1", claimantOf(served.settings));
  const url = "https://github.com/a11ign/agent-org/pull/1816";
  await queueFinished(served, { kind: "ready-pr", prs: [{ repo: "agent-org", url }], partial: "the docs" });
  served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((e) => ({ ...e, pullStates: { [url]: "merged" as const }, partial: "the docs", planSteps: 0 })) });
  assert.equal(runStatus(served.store.get().entries[0]), "needs-you", "the plan has no remaining step, so the run stops for a person");
  served.store.set(dismissRun(served.store.get(), "NBF-1"));
  assert.deepEqual(served.store.get().entries, [], "Dismiss takes it off the board");
  const before = tracker.ticketOf("NBF-1");
  const [status, queue] = await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(status, 200, "queued again with no one moving the ticket in the tracker");
  assert.deepEqual(queue.entries.map((e: any) => [e.ticket.key, e.phase]), [["NBF-1", "queued"]]);
  assert.deepEqual(tracker.ticketOf("NBF-1"), before, "and the ticket is in the state it was in");
});

test("A11-168: a ticket In Progress with no claim at all, moved there by hand, is not taken and is queued", async () => {
  const served = board(4747, {}, {}, createFakeTracker([inProgress("NBF-1")]));
  const [, listed] = await served.api("GET", "/api/tickets", {}) as [number, any];
  assert.equal(listed[0].taken, undefined);
  const [status] = await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(status, 200);
});

test("A11-168: a ticket the list read as In Progress under another's claim, moved to Todo since, is read again and queued", async () => {
  const tracker = trackerClaimedBy(["NBF-1"], [inProgress("NBF-1")]);
  const served = board(4747, {}, {}, tracker);
  const [, listed] = await served.api("GET", "/api/tickets", {}) as [number, any];
  assert.equal(listed[0].taken, "In Progress");
  tracker.seed({ ...ticket("NBF-1") });
  const [status, queue] = await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(status, 200, "the tracker says Todo now, so the page's old copy does not refuse it");
  assert.deepEqual(queue.entries.map((e: any) => e.ticket.key), ["NBF-1"]);
  const [, own] = await served.api("GET", "/api/queue/NBF-1", {}) as [number, any];
  assert.equal(own.entry.ticket.status, "Backlog", "and the entry holds the fresh copy");
});

test("A11-168: a ticket the list read as claimed by another instance, claimed by this one since, is read again and queued", async () => {
  const tracker = trackerClaimedBy(["NBF-1"], [inProgress("NBF-1")]);
  const served = board(4747, {}, {}, tracker);
  await served.api("GET", "/api/tickets", {});
  tracker.setClaimant("NBF-1", claimantOf(served.settings));
  const [status] = await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(status, 200);
});

test("A11-168: a tracker that cannot be asked who holds a ticket answers 503 naming why, never taken, and a list whose claims cannot be read marks nothing taken", async () => {
  const tracker = trackerClaimedBy(["NBF-1"], [inProgress("NBF-1")]);
  const served = board(4747, {}, {}, tracker);
  assert.equal((await listedTickets(served))[0].taken, "In Progress");
  tracker.claims = async () => { throw new Error("Linear answered 502"); };
  assert.deepEqual(await queueNbf1(served), [503, "could not ask the tracker who holds NBF-1: Linear answered 502"]);
  assert.deepEqual(served.store.get().entries, [], "nothing was queued");
  assert.equal((await listedTickets(served))[0].taken, undefined, "a claim that could not be read is not another instance's");
  assert.deepEqual(await queueNbf1(served), [503, "could not ask the tracker who holds NBF-1: Linear answered 502"], "and the queue does not take the empty answer for a free ticket: it asks again, and says it could not");
});

test("A11-168: a ticket in work the list never read a claim for is read again before it is queued, and one the tracker has none of is not a 503", async () => {
  const tracker = trackerClaimedBy(["NBF-1"], [inProgress("NBF-1")]);
  const served = board(4747, {}, {}, tracker);
  assert.deepEqual(await queueNbf1(served), [409, "NBF-1 is In Progress in the tracker and desk.99999999 claimed it, so another instance holds it"], "no list was read, so the board's copy knew nothing");
  const vanishing: TicketSource = { assigned: async () => [inProgress("NBF-1")], read: async () => null, download: async () => [] };
  const gone = board(4747, {}, {}, vanishing);
  await listedTickets(gone);
  await assert.rejects(gone.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" }), /no ticket NBF-1/);
});

test("A11-168: a tracker whose ticket read fails answers 503 too, and a tracker with no claims takes no ticket", async () => {
  const tracker = trackerClaimedBy(["NBF-1"], [inProgress("NBF-1")]);
  const served = board(4747, {}, {}, tracker);
  await served.api("GET", "/api/tickets", {});
  tracker.read = async () => { throw new Error("Linear is down"); };
  assert.deepEqual(await queueNbf1(served), [503, "could not ask the tracker who holds NBF-1: Linear is down"]);
  const bare: TicketSource = { assigned: async () => [inProgress("NBF-2")], read: async () => inProgress("NBF-2"), download: async () => [] };
  const bareServed = board(4747, {}, {}, bare);
  const [, listed] = await bareServed.api("GET", "/api/tickets", {}) as [number, any];
  assert.equal(listed[0].taken, undefined, "a source that cannot name a claimant takes nothing");
});

test("queueing without plan first, or on a board that does not plan, plans nothing", async () => {
  const served = planningBoard();
  await served.api("GET", "/api/tickets", {});
  const [, queue] = await served.api("POST", "/api/queue", { keys: ["NBF-2"], model: "sonnet", effort: "high" }) as [number, any];
  assert.equal(queue.entries[0].plan, undefined);
  const plain = board();
  await plain.api("GET", "/api/tickets", {});
  const [, unplanned] = await plain.api("POST", "/api/queue", { keys: ["NBF-2"], model: "opus", effort: "high", plan: true }) as [number, any];
  assert.equal(unplanned.entries[0].plan, undefined, "a machine with no planner plans nothing, whatever the page asks");
  const [, config] = await plain.api("GET", "/api/config", {}) as [number, any];
  assert.equal(config.planner, false);
  const noAttach = planningBoard(null);
  const [, told] = await noAttach.api("GET", "/api/config", {}) as [number, any];
  assert.equal(told.planner, false, "a tracker that cannot take a plan is not offered planning");
});

test("an unknown model or an unknown ticket is refused, and nothing is queued", async () => {
  const served = board();
  await assert.rejects(served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "gpt", effort: "high" }), /model must be one of/);
  await assert.rejects(served.api("POST", "/api/queue", { keys: ["NOPE-1"], model: "opus", effort: "high" }), /no ticket NOPE-1/);
  assert.deepEqual(served.store.get().entries, []);
});

test("an amend is held to the rules queueing uses: an unknown model or effort is refused and the entry is unchanged", async () => {
  const served = board();
  await served.api("GET", "/api/tickets", {});
  await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "opus", effort: "high" });
  const before = JSON.stringify(served.store.get());
  await assert.rejects(served.api("POST", "/api/queue/NBF-1/amend", { model: "gpt" }), /model must be one of/);
  await assert.rejects(served.api("POST", "/api/queue/NBF-1/amend", { effort: "extreme" }), /effort must be one of/);
  assert.equal(JSON.stringify(served.store.get()), before);
  await served.api("POST", "/api/queue/NBF-1/amend", { model: "sonnet" });
  assert.deepEqual(served.store.get().entries.map((e) => [e.model, e.effort]), [["sonnet", "high"]]);
});

test("the board's queue starts paused, and Start and Pause go through the API", async () => {
  const served = board();
  const [, queue] = await served.api("GET", "/api/queue", {}) as [number, any];
  assert.equal(queue.paused, true);
  await served.api("POST", "/api/paused", { paused: false });
  assert.equal(served.store.get().paused, false);
  assert.deepEqual(served.ticks, ["tick"], "starting wakes the pool");
  await assert.rejects(served.api("POST", "/api/paused", { paused: "no" }), /true or false/);
  await served.api("POST", "/api/paused", { paused: true });
  assert.equal(served.store.get().paused, true);
});

test("A11-257: /api/interventions answers the last 7 days and today's total, from the Needs-you cards and the fixes recorded", async () => {
  const noon = Date.UTC(2026, 9, 26, 12);
  const served = board(4747, {}, { now: () => noon });
  const [status, empty] = await served.api("GET", "/api/interventions", {}) as [number, any];
  assert.equal(status, 200);
  assert.equal(empty.today, 0);
  assert.deepEqual(empty.days.map((day: { date: string }) => day.date), ["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25", "2026-10-26"]);
  assert.deepEqual(empty.days.map((day: { total: number }) => day.total), [0, 0, 0, 0, 0, 0, 0]);
  served.store.set(logEvent(served.store.get(), "NBF-1", noon - 86_400_000, { kind: "needs-you", reason: "outward-facing: post the note?" }));
  const [fixed, after] = await served.api("POST", "/api/interventions", { what: "restarted the stuck pool by hand", key: "NBF-1" }) as [number, any];
  assert.equal(fixed, 200);
  assert.equal(after.today, 1, "the answer to a record is the view after it");
  const [, read] = await served.api("GET", "/api/interventions", {}) as [number, any];
  assert.deepEqual(read.days.slice(-2), [{ date: "2026-10-25", needsYou: 1, fixes: 0, total: 1, standoffs: 0, autoAnswers: 0, personAnswers: 0 }, { date: "2026-10-26", needsYou: 0, fixes: 1, total: 1, standoffs: 0, autoAnswers: 0, personAnswers: 0 }]);
  assert.equal("interventions" in ((await served.api("GET", "/api/queue", {}))[1] as object), false, "the queue's own answer does not carry the tally");
});

test("A11-300: /api/flakes lists the tests that flaked three times in seven days, from flakes.json in the board's state, and no other", async () => {
  const noon = Date.UTC(2026, 9, 26, 12);
  const served = board(4747, {}, { now: () => noon });
  const [status, empty] = await served.api("GET", "/api/flakes", {}) as [number, any];
  assert.deepEqual([status, empty], [200, { limit: 3, days: 7, tests: [] }], "no log: nothing to fix");
  const flake = (test: string, days: number) => ({ test, check: "suite (2)", run: `https://github.com/a11ign/agent-org/actions/runs/${days}/job/1`, head: "fc707690".padEnd(40, "0"), pull: "https://github.com/a11ign/agent-org/pull/1946", at: noon - days * 86_400_000 });
  recordFlakes(flakesPath(served.settings.stateDir), [flake("a.test.ts > three", 0), flake("a.test.ts > three", 2), flake("a.test.ts > three", 4), flake("b.test.ts > two", 0), flake("b.test.ts > two", 1)], noon);
  const [, listed] = await served.api("GET", "/api/flakes", {}) as [number, any];
  assert.deepEqual(listed.tests.map(({ test, count }: { test: string; count: number }) => [test, count]), [["a.test.ts > three", 3]]);
});

test("A11-300: /api/flakes says when flakes.json cannot be read, and does not read it as no flaky test", async () => {
  const served = board(4747, {}, { now: () => Date.UTC(2026, 9, 26, 12) });
  mkdirSync(join(served.settings.stateDir, "tickets"), { recursive: true });
  writeFileSync(flakesPath(served.settings.stateDir), "{ not a list");
  const [status, view] = await served.api("GET", "/api/flakes", {}) as [number, any];
  assert.deepEqual([status, view.tests, /is not JSON/.test(view.unreadable)], [200, [], true]);
});

test("A11-257: /api/interventions refuses a fix with no `what`, and counts nothing", async () => {
  const served = board();
  await assert.rejects(served.api("POST", "/api/interventions", {}), /say what was fixed by hand/);
  await assert.rejects(served.api("POST", "/api/interventions", { what: "   " }), /say what was fixed by hand/);
  await assert.rejects(served.api("POST", "/api/interventions", { what: "x", key: 7 }), /key must be a ticket key/);
  assert.equal(served.store.get().interventions, undefined);
});

test("approve queues a finished run's draft pull requests again as a review run", async () => {
  const served = board();
  const pr = { repo: "app", url: "https://github.com/x/app/pull/1" };
  await queueFinished(served, { kind: "draft-pr", prs: [pr] });
  await served.api("POST", "/api/queue/NBF-1/approve", {});
  const [entry] = served.store.get().entries;
  assert.deepEqual([entry.phase, entry.review], ["queued", [pr]]);
  assert.ok(served.ticks.includes("tick"), "approving wakes the pool");
});

const READY_PR = { repo: "app", url: "https://github.com/x/app/pull/1" };

test("Respond to review queues a review round of a run whose pull requests are ready, through the board", async () => {
  const served = board();
  await queueFinished(served, { kind: "reviewed", prs: [READY_PR] });
  await served.api("POST", "/api/queue/NBF-1/respond", {});
  const [entry] = served.store.get().entries;
  assert.deepEqual([entry.phase, entry.review, entry.asked], ["queued", [READY_PR], true]);
  assert.ok(served.ticks.includes("tick"), "responding wakes the pool");
});

test("A11-154: Respond to review goes through the pool: a run that ended needs-human with a pull request open gets its round, and a press that cannot act answers why", async () => {
  const served = board();
  await queueFinished(served, { kind: "needs-human", reason: "which colour?" });
  const before = served.ticks.length;
  const press = () => served.api("POST", "/api/queue/NBF-1/respond", {});
  await assert.rejects(press(), /NBF-1 has no pull request open, so there is no feedback to answer/, "the refusal reaches the response");
  assert.deepEqual(served.ticks.slice(before), ["respond NBF-1"], "the pool was asked, and nothing was woken for a refusal");
  assert.equal(served.store.get().entries[0].phase, "finished");
  served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((e) => ({ ...e, review: [READY_PR], pullStates: { [READY_PR.url]: "open" } })) });
  await press();
  const [entry] = served.store.get().entries;
  assert.deepEqual([entry.phase, entry.review, entry.asked], ["queued", [READY_PR], true]);
  assert.ok(served.ticks.includes("tick"), "responding wakes the pool");
  await assert.rejects(press(), /a round is already queued for NBF-1/, "a second press says a round is queued");
});

// A11-125: Start anyway, through the board, passes a queued run's overlap, records it, logs it and wakes the pool; a refusal is named.
test("A11-125: Start anyway, through the board, records the overlap it passes and wakes the pool, and refuses a run that overlaps nothing", async () => {
  const served = board();
  const holder = { ticket: { key: "NBF-1", title: "t", url: "" }, repos: [], model: "opus", effort: "high", queuedAt: 1, phase: "running", paths: ["nbl-ui-netbox:src/pool.ts"] };
  const waiting = { ...holder, ticket: { key: "NBF-2", title: "t", url: "" }, phase: "queued", paths: ["nbl-ui-netbox:src/"] };
  const free = { ...holder, ticket: { key: "NBF-3", title: "t", url: "" }, phase: "queued", paths: ["nbl-ui-netbox:docs/"] };
  served.store.set({ ...served.store.get(), entries: [holder, waiting, free] as never });
  await assert.rejects(served.api("POST", "/api/queue/NBF-3/start-anyway", {}), /nothing overlaps NBF-3 now, so there is no overlap to start past/);
  assert.equal(served.ticks.length, 0, "a refusal wakes nothing");
  await served.api("POST", "/api/queue/NBF-2/start-anyway", {});
  const [, passed] = served.store.get().entries;
  assert.deepEqual([passed.overlapOverride?.holder, passed.overlapOverride?.path], ["NBF-1", "src/"], "the overlap it passed is recorded on the run");
  assert.ok(served.ticks.includes("tick"), "starting anyway wakes the pool");
});

test("Publish queues one publish run for the ticked runs Ready to merge on a machine that publishes, and is refused on one that does not", async () => {
  const run = "Post {prs}, then write {dir}/published.json";
  for (const [publish, expected] of [[{ run }, true], [undefined, false]] as const) {
    const served = board(4747, publish ? { publish } : {});
    const [, config] = await served.api("GET", "/api/config", {}) as [number, { publish: boolean }];
    assert.equal(config.publish, expected);
    const pr = { repo: "app", url: "https://github.com/x/app/pull/1" };
    await queueFinished(served, { kind: "reviewed", prs: [pr] });
    if (!expected) {
      await assert.rejects(served.api("POST", "/api/publish", { keys: ["NBF-1"] }), /names no tickets.publish/);
      continue;
    }
    await served.api("POST", "/api/publish", { keys: ["NBF-1"] });
    assert.deepEqual([served.store.get().publish?.keys, served.store.get().publish?.prs], [["NBF-1"], [pr]]);
    assert.ok(served.ticks.includes("tick"), "publishing wakes the pool");
    await assert.rejects(served.api("POST", "/api/publish", { keys: ["NBF-1"] }), /a publish run is under way/);
  }
});

test("A11-161: /api/config says whether the publisher is on, off (installed and switched off) or none, and the reviewer is on, off-required or none; with no publisher Publish is refused", async () => {
  const publishing = { run: "Post {prs}, then write {dir}/published.json", connectors: ["^mcp__chat__send"] };
  const states = async (tickets: Record<string, unknown>) => {
    const served = board(4747, tickets);
    const [, config] = await served.api("GET", "/api/config", {}) as [number, { publish: boolean; publisher: string; reviewer: string }];
    return { served, said: [config.publish, config.publisher, config.reviewer] };
  };
  assert.deepEqual((await states({})).said, [false, "none", "none"], "no publisher and no reviewer: nothing extra is said");
  assert.deepEqual((await states({ providers: { publish: { provider: "slack", ...publishing } } })).said, [true, "on", "none"]);
  const off = await states({ providers: { publish: { provider: "slack", enabled: false, ...publishing } } });
  assert.deepEqual(off.said, [false, "off", "none"], "installed and switched off: the Publish buttons are hidden, and the page says publishing is off");
  await queueFinished(off.served, { kind: "reviewed", prs: [{ repo: "app", url: "https://github.com/x/app/pull/1" }] });
  await assert.rejects(off.served.api("POST", "/api/publish", { keys: ["NBF-1"] }), /names no tickets.publish/, "and nothing can be queued to publish");
  assert.deepEqual((await states({ providers: { reviewer: { provider: "atomic" } } })).said, [false, "none", "on"]);
  assert.deepEqual((await states({ providers: { reviewer: { provider: "atomic", enabled: false } } })).said, [false, "none", "off-required"], "required, since the block names a reviewer plugin: the banner is the page's");
  assert.deepEqual((await states({ providers: { reviewer: { provider: "atomic", enabled: false, required: false } } })).said, [false, "none", "none"], "not required: people review here, and nothing extra is said");
  assert.deepEqual((await states({ providers: { reviewer: { provider: "none", required: true } } })).said, [false, "none", "off-required"]);
});

test("Publish follows the machine's tickets.providers.publish.when: a run awaiting only its review is queued where it is awaiting-review and refused by default, and /api/queue says which", async () => {
  const publishing = { provider: "slack", run: "Post {prs}, then write {dir}/published.json" };
  const pr = { repo: "app", url: "https://github.com/x/app/pull/1" };
  for (const [when, queued] of [[undefined, false], ["awaiting-review", true]] as const) {
    const served = board(4747, { providers: { publish: { ...publishing, ...(when === undefined ? {} : { when }) } } });
    await queueFinished(served, { kind: "reviewed", prs: [pr] });
    served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((e) => ({ ...e, pullHeads: { [pr.url]: { head: "h1", approved: false, review: "none" as const, red: [], pending: [] } } })) });
    const [, view] = await served.api("GET", "/api/queue", {}) as [number, { publishWhen: string }];
    assert.equal(view.publishWhen, when ?? "ready-to-merge");
    if (queued) {
      await served.api("POST", "/api/publish", { keys: ["NBF-1"] });
      assert.deepEqual(served.store.get().publish?.keys, ["NBF-1"]);
    } else {
      await assert.rejects(served.api("POST", "/api/publish", { keys: ["NBF-1"] }), /NBF-1 is not Ready to merge, so it cannot be published/);
    }
  }
});

test("the queue the page reads carries the running publish run's workspace and pane, so each run it posts can link its terminal", async () => {
  const served = board(4747, { publish: { run: "Post {prs}, then write {dir}/published.json" } });
  const pr = { repo: "app", url: "https://github.com/x/app/pull/1" };
  await queueFinished(served, { kind: "reviewed", prs: [pr] });
  await served.api("POST", "/api/publish", { keys: ["NBF-1"] });
  const read = async () => (await served.api("GET", "/api/queue", {}) as [number, { publish: { phase: string; workspace?: string; pane?: string } }])[1].publish;
  const queued = await read();
  assert.deepEqual([queued.phase, queued.workspace, queued.pane], ["queued", undefined, undefined], "queued, it has no pane yet");
  served.store.set(markPublishRunning(markPublishStarting(served.store.get(), 8), "w9", "w9:p1"));
  const running = await read();
  assert.deepEqual([running.phase, running.workspace, running.pane], ["running", "w9", "w9:p1"]);
});

test("A11-355: Retry is the pool's: a run it retries answers 200 with the run queued, and one it cannot retry answers 409 saying why, not a 200 over an unchanged run", async () => {
  const served = board();
  // A run parked on a question: its agent may still be answered, so the pool refuses to retry it until Close has ended it.
  await queueFinished(served, { kind: "needs-human", reason: "which colour?" });
  served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((e) => ({ ...e, workspace: "w1", pane: "w1:p1" })) });
  const [refused, refusal] = await served.api("POST", "/api/queue/NBF-1/retry", {}) as [number, { error: string }];
  assert.equal(refused, 409);
  assert.equal(refusal.error, "NBF-1 still holds its workspace: close it first, so it was not retried");
  assert.equal(served.store.get().entries[0].phase, "finished", "and the run is as it was");
  const [absent, nobody] = await served.api("POST", "/api/queue/NBF-9/retry", {}) as [number, { error: string }];
  assert.deepEqual([absent, nobody.error], [409, "NBF-9 is not on the board, so it was not retried"]);
  served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((e) => ({ ...e, workspace: undefined, pane: undefined })) });
  const [ok, view] = await served.api("POST", "/api/queue/NBF-1/retry", {}) as [number, { entries: { phase: string }[] }];
  assert.deepEqual([ok, view.entries[0].phase, served.ticks.filter((tick) => tick.startsWith("retry"))], [200, "queued", ["retry NBF-1", "retry NBF-9", "retry NBF-1"]]);
});

test("remove, stop, close, dismiss and max go through the board", async () => {
  const served = board();
  await served.api("GET", "/api/tickets", {});
  await served.api("POST", "/api/queue", { keys: ["NBF-1", "NBF-2"], model: "sonnet", effort: "high" });
  await served.api("POST", "/api/queue/NBF-1/remove", {});
  await served.api("POST", "/api/queue/NBF-2/stop", {});
  await served.api("POST", "/api/queue/NBF-2/close", {});
  await served.api("POST", "/api/queue/NBF-2/dismiss", {});
  await served.api("POST", "/api/max", { max: 5 });
  assert.deepEqual(served.store.get().entries.map((e) => e.ticket.key), ["NBF-2"]);
  assert.ok(served.ticks.includes("remove NBF-1"), "Remove is the pool's, which puts a queued run's ticket back before the run leaves the queue");
  assert.ok(served.ticks.includes("stop NBF-2"));
  assert.ok(served.ticks.includes("close NBF-2"), "a parked run's workspace is the pool's to close");
  assert.ok(served.ticks.includes("dismiss NBF-2"), "Dismiss is the pool's, which closes a parked run's workspace before the run leaves the board");
  assert.equal(served.store.get().max, 5);
});

test("A11-91: Apply and Discard edit go through the pool, and only as a person's POST", async () => {
  const served = board();
  await served.api("POST", "/api/queue/NBF-1/apply-edit", {});
  await served.api("POST", "/api/queue/NBF-1/discard-edit", {});
  assert.deepEqual(served.ticks.filter((tick) => tick !== "tick"), ["apply-edit NBF-1", "discard-edit NBF-1"], "the pool applies and discards, in the order asked");
});

test("the page is given the machine's terminal address, or null when it serves none", async () => {
  const [, config] = await board().api("GET", "/api/config", {}) as [number, any];
  assert.equal(config.terminal, null);
});

test("the page is given the pattern a ticket's plan is named by, or null when the machine names none", async () => {
  const [, none] = await board().api("GET", "/api/config", {}) as [number, any];
  assert.equal(none.plan, null);
  const [, named] = await board(4747, { plan: "-plan-[^/]*\\.md$" }).api("GET", "/api/config", {}) as [number, any];
  assert.equal(named.plan, "-plan-[^/]*\\.md$");
});

/** A board listening on a free port on 127.0.0.1, for `run`, then closed. */
async function overHttp(run: (base: string) => Promise<void>, extra: Partial<BoardDeps> = {}) {
  const port = await freePort();
  const served = board(port, {}, extra);
  const server = createServer((req, res) => { void served.handle(req, res); });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
}

/** A port on 127.0.0.1 that nothing listens on: one a probe server had, and gave back. */
async function freePort(): Promise<number> {
  const probe: Server = createServer();
  await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((done) => probe.close(() => done()));
  return port;
}
const keyed = { "x-ticket-token": KEY };

test("over HTTP: the instance serves no page and no pairing: a request without its key is refused, and with it the page's paths are not found", async () => {
  await overHttp(async (base) => {
    for (const path of ["/", "/board-view.js", "/api/queue"]) {
      const refused = await fetch(`${base}${path}`);
      assert.equal(refused.status, 401, path);
      assert.equal(refused.headers.get("content-type"), "application/json");
      assert.match((await refused.json() as { error: string }).error, /an agent-org instance, which serves no page and answers only to its key: open the board with agent-org ticket:ui/);
    }
    for (const [method, path] of [["GET", "/"], ["GET", "/board-view.js"], ["POST", "/api/pair-code"], ["POST", "/pair"], ["GET", "/api/connections"]]) {
      const answer = await fetch(`${base}${path}`, { method, headers: keyed });
      assert.equal(answer.status, 404, `${method} ${path}`);
      assert.equal(answer.headers.get("content-type"), "application/json");
    }
    assert.equal((await fetch(`${base}/api/queue`, { headers: keyed })).status, 200);
  });
});

test("over HTTP: a browser's session cookie opens nothing on the instance", async () => {
  await overHttp(async (base) => {
    assert.equal((await fetch(`${base}/api/queue`, { headers: { cookie: `ticket_session=${"s".repeat(48)}` } })).status, 401);
    assert.equal((await fetch(`${base}/api/queue`, { headers: { cookie: `ticket_session=${KEY}` } })).status, 401, "not even the key as a cookie");
  });
});

test("the instance is paired by its key in the header alone, compared whole", () => {
  assert.equal(holdsKey({ headers: { "x-ticket-token": KEY } }, KEY), true);
  assert.equal(holdsKey({ headers: { "x-ticket-token": "wrong" } }, KEY), false);
  assert.equal(holdsKey({ headers: { "x-ticket-token": `${"a".repeat(47)}\u00e9` } }, KEY), false, "a header of the key's length but more bytes is refused, not thrown");
  assert.equal(holdsKey({ headers: {} }, KEY), false);
});

test("A11-257: over HTTP, recording a fix needs the board's key as every other POST does", async () => {
  await overHttp(async (base) => {
    const unkeyed = await fetch(`${base}/api/interventions`, { method: "POST", body: JSON.stringify({ what: "x" }) });
    assert.equal(unkeyed.status, 401);
    const recorded = await fetch(`${base}/api/interventions`, { method: "POST", headers: keyed, body: JSON.stringify({ what: "x" }) });
    assert.equal(recorded.status, 200);
    assert.equal(((await (await fetch(`${base}/api/interventions`, { headers: keyed })).json()) as { today: number }).today, 1);
  });
});

test("over HTTP: a body that is not JSON is a 400, and the instance keeps answering", async () => {
  await overHttp(async (base) => {
    const bad = await fetch(`${base}/api/paused`, { method: "POST", headers: keyed, body: "{" });
    assert.equal(bad.status, 400);
    assert.equal((await fetch(`${base}/api/queue`, { headers: keyed })).status, 200);
  });
});

test("over HTTP: a request body over 64 KB is refused, even with the key", async () => {
  await overHttp(async (base) => {
    const big = await fetch(`${base}/api/queue`, { method: "POST", headers: keyed, body: JSON.stringify({ keys: ["x".repeat(70_000)] }) });
    assert.equal(big.status, 400);
    assert.match((await big.json() as { error: string }).error, /over 65536 bytes/);
  });
});

test("A11-69: the board says which tickets the Pick view lists, and why it is empty, naming the key's person only when it lists theirs", async () => {
  const [, config] = await board().api("GET", "/api/config", {}) as [number, { pick: string }];
  assert.equal(config.pick, "assigned to you");
  let asked = 0;
  const named = board(4747, {}, { source: { assigned: async () => [], read: async () => null, download: async () => [], viewer: async () => { asked += 1; return "Dan Beck"; } } });
  const [status, pick] = await named.api("GET", "/api/pick", {}) as [number, { empty: string }];
  assert.equal(status, 200);
  assert.match(pick.empty, /^No open tickets are assigned to Dan Beck,.*tickets\.pick/);
  const failing = board(4747, {}, { source: { assigned: async () => [], read: async () => null, download: async () => [], viewer: async () => { throw new Error("Linear answered 500"); } } });
  assert.match((await failing.api("GET", "/api/pick", {}) as [number, { empty: string }])[1].empty, /^No open tickets are assigned to you,/, "a tracker that cannot say whose key it is reads as you");
  const team = board(4747, { pick: { team: "A11" } }, { source: { assigned: async () => [], read: async () => null, download: async () => [], viewer: async () => { asked += 1; return "x"; } } });
  const [, teamConfig] = await team.api("GET", "/api/config", {}) as [number, { pick: string }];
  assert.equal(teamConfig.pick, "open in team A11");
  assert.match((await team.api("GET", "/api/pick", {}) as [number, { empty: string }])[1].empty, /^Team A11 has no open tickets/);
  assert.equal(asked, 1, "a team's list names no person, so none is asked for");
});

test("A11-108: the config names the Assignee filter's default and the key's person, read once and kept; a failed read is null and is asked again", async () => {
  let asked = 0;
  let down = true;
  const tracker: TicketSource = {
    assigned: async () => [{ ...ticket("NBF-1"), assignee: { id: "dan", name: "Dan Beck" } }, { ...ticket("NBF-2"), assignee: null }], read: async () => null, download: async () => [],
    me: async () => { asked += 1; if (down) throw new Error("Linear answered 500"); return { id: "dan", name: "Dan Beck" }; },
  };
  const served = board(4747, {}, {}, tracker);
  const [, failed] = await served.api("GET", "/api/config", {}) as [number, any];
  assert.equal(failed.viewer, null, "a tracker that cannot say whose key it is gives null, and the page lists every ticket");
  assert.deepEqual([failed.pickDefault, failed.pickOpen], ["you", "open"]);
  down = false;
  const [, config] = await served.api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual(config.viewer, { id: "dan", name: "Dan Beck" });
  await served.api("GET", "/api/config", {});
  assert.equal(asked, 2, "the failed read is asked again, and the one that worked is kept");
  const [, list] = await served.api("GET", "/api/tickets", {}) as [number, any[]];
  assert.deepEqual(list.map((t) => t.assignee), [{ id: "dan", name: "Dan Beck" }, null], "each ticket carries its assignee, unassigned as null");
});

test("A11-108: a team or a project names Anyone as the default and its own words for it, and reads no person", async () => {
  const [, config] = await board(4747, { pick: { team: "A11" } }).api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual([config.pickDefault, config.pickOpen], ["anyone", "open in team A11"]);
  const [, mine] = await board().api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual([mine.pickDefault, mine.pickOpen], ["you", "open"]);
});

/** A board over a tracker with an epic, A11-24, whose open sub-issues are A11-27, A11-25 and A11-26, and an epic of epics, A11-40. */
function epicBoard(blockers: TicketSource["blockers"] | null) {
  const reads: string[] = [];
  const tickets = new Map<string, Ticket>([
    ["A11-24", { ...ticket("A11-24"), children: ["A11-27", "A11-25", "A11-26"] }],
    ["A11-25", ticket("A11-25")], ["A11-26", ticket("A11-26")], ["A11-27", ticket("A11-27")],
    ["A11-30", { ...ticket("A11-30"), children: [] }],
    ["A11-40", { ...ticket("A11-40"), children: ["A11-24", "A11-41"] }], ["A11-41", ticket("A11-41")],
  ]);
  const source: TicketSource = {
    assigned: async () => [tickets.get("A11-24")!, tickets.get("A11-25")!, tickets.get("A11-30")!],
    read: async (key) => { reads.push(key); return tickets.get(key) ?? null; },
    download: async () => [],
    ...(blockers ? { blockers } : {}),
  };
  return { ...board(4747, {}, { source }), reads };
}

test("A11-429: a parent sent to /api/queue is queued as its open sub-issues, never itself, beside the ordinary tickets with it, and an epic of epics down to its leaves", async () => {
  const served = epicBoard(null);
  await served.api("GET", "/api/tickets", {});
  const [, queue] = await served.api("POST", "/api/queue", { keys: ["A11-30", "A11-24", "A11-25"], model: "opus", effort: "high" }) as [number, any];
  assert.deepEqual(queue.entries.map((e: any) => e.ticket.key), ["A11-30", "A11-25", "A11-26", "A11-27"],
    "the ordinary ticket, then A11-24's sub-issues in identifier order; A11-25, named twice, is queued once, and A11-24 is not queued");
  const nested = epicBoard(null);
  const [, deep] = await nested.api("POST", "/api/queue", { keys: ["A11-40"], model: "opus", effort: "high" }) as [number, any];
  assert.deepEqual(deep.entries.map((e: any) => e.ticket.key), ["A11-25", "A11-26", "A11-27", "A11-41"], "A11-40's sub-issue A11-24 is itself a parent, so its own sub-issues are queued");
  const source: TicketSource = createFakeTracker([{ ...ticket("A11-24"), children: ["A11-25"] }, ticket("A11-25")]);
  await overHttp(async (base) => {
    const answer = await fetch(`${base}/api/queue`, { method: "POST", headers: keyed, body: JSON.stringify({ keys: ["A11-24"], model: "opus", effort: "high" }) });
    assert.equal(answer.status, 200, "not the 400 that queued nothing (A11-429)");
    assert.deepEqual(((await answer.json()) as any).entries.map((e: any) => e.ticket.key), ["A11-25"]);
  }, { source });
});

test("A11-76: Queue its children queues a parent's open sub-issues in their blocking order, read afresh, and wakes the pool", async () => {
  const asked: string[][] = [];
  const served = epicBoard(async (keys) => {
    asked.push([...keys]);
    return new Map([["A11-25", [{ key: "A11-27", state: "started", status: "In Progress", pulls: {} }]], ["A11-26", []], ["A11-27", [{ key: "A11-26", state: "unstarted", status: "Todo", pulls: {} }]]]);
  });
  await served.api("GET", "/api/tickets", {});
  const [status, answer] = await served.api("POST", "/api/queue-children", { key: "A11-24", model: "sonnet", effort: "max" }) as [number, any];
  assert.equal(status, 200);
  assert.deepEqual(answer.keys, ["A11-26", "A11-27", "A11-25"]);
  assert.equal(answer.note, null, "the order is the tracker's, so nothing needs saying");
  assert.deepEqual(answer.queue.entries.map((e: any) => [e.ticket.key, e.model, e.effort]), [["A11-26", "sonnet", "max"], ["A11-27", "sonnet", "max"], ["A11-25", "sonnet", "max"]]);
  assert.deepEqual(asked, [["A11-27", "A11-25", "A11-26"]], "the blockers of every child, in one read");
  assert.deepEqual(served.reads, ["A11-24", "A11-26", "A11-27"], "the parent is read afresh, and a child the list holds (A11-25) is not read again");
  assert.deepEqual(served.ticks, ["tick"]);
});

test("A11-76: Queue its children goes by identifier where the tracker gives no order, says so, leaves out a child that is itself a parent, and refuses a ticket with none open", async () => {
  const served = epicBoard(null);
  const [, plain] = await served.api("POST", "/api/queue-children", { key: "A11-24", model: "opus", effort: "high" }) as [number, any];
  assert.deepEqual(plain.keys, ["A11-25", "A11-26", "A11-27"]);
  assert.equal(plain.note, "the tracker gives no blocking order, so they are queued in identifier order");
  const [, nested] = await served.api("POST", "/api/queue-children", { key: "A11-40", model: "opus", effort: "high" }) as [number, any];
  assert.deepEqual(nested.keys, ["A11-41"]);
  assert.match(nested.note, /A11-24 is itself a parent, so not queued: queue its children from its own row/);
  await assert.rejects(served.api("POST", "/api/queue-children", { key: "A11-30", model: "opus", effort: "high" }), /^Error: A11-30 has no open sub-issues: queue it as it is$/);
  await assert.rejects(served.api("POST", "/api/queue-children", { key: "A11-404", model: "opus", effort: "high" }), /no ticket A11-404/);
  await assert.rejects(served.api("POST", "/api/queue-children", { key: "A11-24", model: "gpt", effort: "high" }), /model must be one of/);
});

const LOOPBACK_TERMINAL = "http://127.0.0.1:7318/?ws={workspace}&pane={pane}&view=terminal";
const tailnetTerminalOf = (port: number) => `https://agents.tail1234.ts.net:${port}/?ws={workspace}&pane={pane}&view=terminal`;
const terminalOf = async (b: ReturnType<typeof board>) => ((await b.api("GET", "/api/config", {}))[1] as { terminal: string | null }).terminal;
/** The exposure the board is given (A11-162): a named one serves the page and the terminal on ports of its own; the default fake serves nothing. */
const exposureOf = (name: string | null, ports?: { ui: number; terminal: number }) => ({ exposure: createFakeExposure(name, ports) });

test("with an exposure that serves the terminal under a name, the page is handed its address, unless the stored one names another machine", async () => {
  assert.equal(await terminalOf(board(4747, { terminal: LOOPBACK_TERMINAL }, exposureOf("agents.tail1234.ts.net"))), tailnetTerminalOf(9444), "a loopback address is replaced");
  assert.equal(await terminalOf(board(4747, {}, exposureOf("agents.tail1234.ts.net"))), tailnetTerminalOf(9444), "an absent address is the exposure's");
  assert.equal(await terminalOf(board(4747, {}, exposureOf("agents.tail1234.ts.net", { ui: 9443, terminal: 9555 }))), tailnetTerminalOf(9555), "the terminal's port is the exposure's");
  const other = "https://other.example.ts.net/?ws={workspace}&pane={pane}&view=terminal";
  assert.equal(await terminalOf(board(4747, { terminal: other }, exposureOf("agents.tail1234.ts.net"))), other, "another machine's address is kept");
  const nameless = Object.assign(createFakeExposure("agents.tail1234.ts.net"), { machineName: async () => null });
  assert.equal(await terminalOf(board(4747, { terminal: LOOPBACK_TERMINAL }, { exposure: nameless })), LOOPBACK_TERMINAL, "a name that cannot be read hands over the stored address");
  assert.equal(await terminalOf(board(4747, { terminal: LOOPBACK_TERMINAL }, exposureOf(null))), LOOPBACK_TERMINAL, "an exposure that serves nothing changes nothing");
  assert.equal(await terminalOf(board(4747, { terminal: LOOPBACK_TERMINAL })), LOOPBACK_TERMINAL, "and a board given none serves on loopback");
});

test("A11-480: the board answers its page's address from its exposure: the tailnet address for the page's port, else the loopback one", async () => {
  const pageOf = async (b: ReturnType<typeof board>) => (await b.api("GET", "/api/page-address", {}))[1];
  assert.deepEqual(await pageOf(board(4747, {}, exposureOf("agents.tail1234.ts.net"))), { page: "https://agents.tail1234.ts.net:9443/", reach: "tailnet" });
  assert.deepEqual(await pageOf(board(4747, { uiPort: 4800 }, exposureOf(null))), { page: "http://127.0.0.1:4800/", reach: "loopback" });
});

test("an exposure that serves nothing is never asked for a name, and the name that cannot be read is said once", async () => {
  const local = createFakeExposure();
  await terminalOf(board(4747, { terminal: LOOPBACK_TERMINAL }, { exposure: local }));
  assert.deepEqual(local.calls, [], "loopback needs no name");
  const said: string[] = [];
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((line: string) => { said.push(String(line)); return true; }) as typeof process.stderr.write;
  try {
    const served = board(4747, { terminal: LOOPBACK_TERMINAL }, { exposure: Object.assign(createFakeExposure("agents.tail1234.ts.net"), { machineName: async () => null }) });
    await terminalOf(served);
    await terminalOf(served);
  } finally {
    process.stderr.write = write;
  }
  assert.deepEqual(said, ["ticket:serve: the exposure cannot name this machine (is it running?), so the board is handed the stored terminal address\n"]);
});

test("the instance answers no tailnet Host: it is reached on its loopback alone", () => {
  assert.match(refusal({ headers: { host: "agents.tail1234.ts.net:4747" }, method: "GET" }, 4747) ?? "", /answers only to its own host/);
});
// A11-84: THE INSTANCE CHECKS THE ROUTING WRAPPER AT START-UP IN A CHILD PROCESS, LOUDLY, AND STARTS ANYWAY. The child runs the host module's check, which these
// tests stub: what the check finds and re-renders is the host module's, tested in `packaging/gh-wrapper-guard.test.ts`.

test("A11-84: the start-up runs the host module's check in a child process, and a clean run says nothing", async () => {
  const said: string[] = [];
  const asked: string[] = [];
  await checkGhWrapperAtStart({ err: (line) => said.push(line), run: (program) => { asked.push(program); return { status: 0 }; } });
  assert.equal(asked.length, 1);
  assert.match(asked[0], /host-units\/gh-wrapper-and-notes\.ts".*\.then\(\(host\) => host\.startupGhWrapper\(\)\)/s, "the child loads the host module and runs its check");
  assert.equal(said.join(""), "", "the child logs its own findings, so a clean start adds nothing");
});

test("A11-84: a child that exits non-zero is an ERROR line, and the instance is not stopped: the check returns", async () => {
  const said: string[] = [];
  await assert.doesNotReject(checkGhWrapperAtStart({ err: (line) => said.push(line), run: () => ({ status: 1 }) }));
  assert.equal(said.join(""), "ERROR gh wrapper: cannot be checked (the check exited 1), so the instance does not know its App identity is in place\n");
});

test("A11-84: a child that cannot be started is an ERROR line, first line only, and the instance still starts", async () => {
  const said: string[] = [];
  await assert.doesNotReject(checkGhWrapperAtStart({ err: (line) => said.push(line), run: () => Promise.resolve({ status: null, error: new Error("spawn node ENOENT\nmore") }) }));
  assert.equal(said.join(""), "ERROR gh wrapper: cannot be checked (spawn node ENOENT), so the instance does not know its App identity is in place\n");
});

test("A11-282: the start-up child runs without holding this thread's loop, and its exit status is the check's", async () => {
  let turns = 0;
  const timer = setInterval(() => { turns += 1; }, 20);
  try {
    const ended = await runNodeProgram("setTimeout(() => process.exit(3), 600)", 30_000);
    assert.equal(ended.status, 3);
    assert.ok(turns >= 10, `the loop turned ${turns} times while the child ran: a synchronous spawn would have turned it none`);
  } finally {
    clearInterval(timer);
  }
});

test("A11-282: a start-up child ended by a signal is a failed check that says so, and a program that cannot be run is an answer and not a throw", async () => {
  const cut = await runNodeProgram("setTimeout(() => {}, 60_000)", 300);
  assert.equal(cut.status, null);
  assert.match(cut.error?.message ?? "", /ended by SIGTERM/);
});

test("the instance mints a worker terminal's code for its key only, and says why there is none when the terminal is not set", async () => {
  const port = await freePort();
  const made = board(port, {}, { mintTerminal: async () => ({ code: "123456" }) });
  const server = createServer((request, response) => { void made.handle(request, response); });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  try {
    const wrong = await fetch(`http://127.0.0.1:${port}/api/terminal-pair`, { method: "POST", headers: { "x-ticket-token": "b".repeat(48) } });
    assert.equal(wrong.status, 401, "a request without the key is refused");
    const minted = await fetch(`http://127.0.0.1:${port}/api/terminal-pair`, { method: "POST", headers: { "x-ticket-token": KEY } });
    assert.deepEqual(await minted.json(), { code: "123456" });
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
  const unset = board();
  assert.deepEqual(await unset.api("POST", "/api/terminal-pair", {}), [200, { code: null, note: "tickets.terminal is not set" }]);
});

test("A11-129: /api/terminal-run says whether a worker link's terminal is a run's now, a run that has ended, or none the board holds", async () => {
  const served = board(4747, WRITER);
  served.store.set(queueWriter(served.store.get(), { id: "w1", request: "Show the requests", mode: "grill", placement: "auto", form: {} }, 1));
  served.store.set(markWriterRunning(markWriterStarting(served.store.get(), "w1", 2), "w1", "w1", "w1:p1"));
  const link = "http://127.0.0.1:7318/?ws=w1&pane=w1%3Ap1&view=terminal";
  assert.deepEqual(await served.api("POST", "/api/terminal-run", { link }), [200, { state: "live" }], "a waiting or working run's terminal is live");
  served.store.set(writerFailed(served.store.get(), "w1", "its agent exited: its herdr workspace is gone", 3));
  assert.deepEqual(await served.api("POST", "/api/terminal-run", { link }), [200, { state: "ended", outcome: "failed", run: "w1", kind: "writer", reason: "its agent exited: its herdr workspace is gone" }]);
  assert.deepEqual(await served.api("POST", "/api/terminal-run", { link: "http://127.0.0.1:7318/?ws=w9&pane=w9%3Ap1&view=terminal" }), [200, { state: "unknown" }], "a terminal no run holds");
  assert.deepEqual(await served.api("POST", "/api/terminal-run", {}), [200, { state: "unknown" }], "a request that names no link holds none");
  const unset = board();
  assert.deepEqual(await unset.api("POST", "/api/terminal-run", { link }), [200, { state: "unknown" }], "a board with no terminal names none");
});

/*
 * New-ticket requests (A11-94): the routes queue a run of the writer, and only the approve route creates a ticket, in the tracker, with the person's approval.
 */

const WRITER = { writer: { run: "Run the a11ign:create-ticket skill for this request: {request}, in {dir}." }, terminal: "http://127.0.0.1:7318/?ws={workspace}&pane={pane}&view=terminal" };

/** The writer's board, on a tracker that holds the tickets its runs file. */
function writerBoard() {
  return board(4747, WRITER, {}, creating());
}

/** A tracker that answers reads: it holds NBF-1, A11-12 and the tickets a run files. */
function creating(): TicketSource {
  return {
    assigned: async () => [ticket("NBF-1")],
    read: async (key) => (key === "NBF-1" || key === "A11-12" || key.startsWith("NBF-10") ? { ...ticket(key), team: key.split("-")[0] } as Ticket : null),
    download: async () => [],
  };
}

/** The writer run `w7`, as the pool leaves it once its agent has filed the tickets its outcome names: finished, with each ticket shown (A11-135). */
function filedBy(b: ReturnType<typeof board>, tickets: readonly { key: string; url: string | null; inPick: boolean }[]) {
  b.store.set({ ...b.store.get(), writers: b.store.get().writers!.map((run) => ({ ...run, phase: "finished" as const, finishedAt: 4, tickets })) });
}


test("a new-ticket request is queued as a run of the writer and shown with its status, and is refused by name when it cannot be", async () => {
  const tracker = creating();
  const served = board(4747, WRITER, {}, tracker);
  const [status, writers] = await served.api("POST", "/api/writer", { request: "Show requests a person made", repo: "nbl-ui-netbox", priority: "high" }) as [number, any];
  assert.equal(status, 200);
  assert.deepEqual(writers.runs.map((r: any) => [r.request, r.mode, r.status, r.form]), [["Show requests a person made", "quick", "queued", { repo: "nbl-ui-netbox", priority: "high" }]]);
  assert.deepEqual(served.ticks, ["tick"], "the pool is woken to start it");
  await assert.rejects(served.api("POST", "/api/writer", { request: "" }), /a request is 1 to 8000 characters/);
  await assert.rejects(served.api("POST", "/api/writer", { request: "x".repeat(8001) }), /a request is 1 to 8000 characters/);
  await assert.rejects(served.api("POST", "/api/writer", { request: "a", repo: "elsewhere" }), /repo must be one of nbl-ui-netbox, platform-monorepo, not elsewhere/);
  await assert.rejects(served.api("POST", "/api/writer", { request: "a", priority: "hi" }), /priority must be one of urgent, high, medium, low, none, not hi/);
  await assert.rejects(served.api("POST", "/api/writer", { request: "a", parent: "NBF-404" }), /no ticket NBF-404/);
  const [graceful] = await served.api("POST", "/api/writer", { request: "a", mode: "grill" }) as [number, unknown];
  assert.equal(graceful, 200, "grill is allowed with a terminal to open in");
});

/** The placement and form of the one run a body queued, as `/api/writer` shows them. */
async function placedBy(body: Record<string, unknown>): Promise<{ placement: string; form: unknown; mode: string }> {
  const served = board(4747, WRITER, {}, creating());
  const [status, writers] = await served.api("POST", "/api/writer", { request: "Show requests", ...body }) as [number, any];
  assert.equal(status, 200);
  const [run] = writers.runs;
  return { placement: run.placement, form: run.form, mode: run.mode };
}

test("A11-199: an auto request queues a run that places nothing, and a manual one queues the choices as given", async () => {
  assert.deepEqual(await placedBy({ placement: "auto" }), { placement: "auto", form: {}, mode: "quick" });
  assert.deepEqual(await placedBy({ placement: "manual", project: "Board", repo: "nbl-ui-netbox", goal: "Speed", priority: "none", parent: "NBF-1" }),
    { placement: "manual", form: { project: "Board", repo: "nbl-ui-netbox", goal: "Speed", priority: "none", parent: "NBF-1" }, mode: "quick" }, "'No priority' is a choice");
  assert.deepEqual(await placedBy({ placement: "manual", priority: "low", project: "" }), { placement: "manual", form: { priority: "low" }, mode: "quick" },
    "an empty field is not set, and the writer chooses it");
  assert.deepEqual(await placedBy({ placement: "manual" }), { placement: "manual", form: {}, mode: "quick" }, "manual with every choice unset is allowed");
});

test("A11-199: a body that names no placement is read as its choices imply, so a caller from before placement behaves as it did", async () => {
  assert.equal((await placedBy({})).placement, "auto");
  assert.deepEqual(await placedBy({ repo: "nbl-ui-netbox", priority: "high" }), { placement: "manual", form: { repo: "nbl-ui-netbox", priority: "high" }, mode: "quick" });
  assert.equal((await placedBy({ priority: "none" })).placement, "manual", "ui.html always sends a priority, even 'No priority', and that is a choice");
});

test("A11-199: a choice that is only spaces is not set, so an auto request naming one is not refused for it and a manual one leaves it to the writer", async () => {
  assert.deepEqual(await placedBy({ placement: "auto", project: "   ", goal: " " }), { placement: "auto", form: {}, mode: "quick" });
  assert.deepEqual(await placedBy({ placement: "manual", project: "  ", priority: "low" }), { placement: "manual", form: { priority: "low" }, mode: "quick" });
  assert.equal((await placedBy({ goal: "  " })).placement, "auto", "and with no placement it implies none");
});

test("A11-199: a placement that is not auto or manual is refused, and so is an auto request that names a choice", async () => {
  const served = board(4747, WRITER, {}, creating());
  await assert.rejects(served.api("POST", "/api/writer", { request: "a", placement: "random" }), /placement must be "auto" or "manual"/);
  await assert.rejects(served.api("POST", "/api/writer", { request: "a", placement: "Auto" }), /placement must be "auto" or "manual"/);
  await assert.rejects(served.api("POST", "/api/writer", { request: "a", placement: null }), /placement must be "auto" or "manual"/);
  for (const choice of [{ project: "Board" }, { repo: "nbl-ui-netbox" }, { goal: "Speed" }, { priority: "none" }, { parent: "NBF-1" }]) {
    await assert.rejects(served.api("POST", "/api/writer", { request: "a", placement: "auto", ...choice }),
      /auto placement names no project, repository, goal, priority or parent: send placement manual to name them/, JSON.stringify(choice));
  }
  await assert.rejects(served.api("POST", "/api/writer", { request: "a", placement: "manual", repo: "elsewhere" }), /repo must be one of nbl-ui-netbox, platform-monorepo, not elsewhere/, "manual checks each choice");
  await assert.rejects(served.api("POST", "/api/writer", { request: "a", placement: "manual", parent: "NBF-404" }), /no ticket NBF-404/);
  assert.deepEqual(served.store.get().writers ?? [], [], "a refused request queues nothing");
  assert.deepEqual(served.ticks, [], "and wakes nothing");
});

test("A11-443: POST /api/readiness scores the page's listed tickets through the board, once per description, and /api/config says whether the page asks; off, the model is never asked", async () => {
  const asked: string[] = [];
  const askReadiness = async (prompt: string) => { asked.push(prompt); return { status: 0, stdout: JSON.stringify({ result: '{"score": 15, "reasons": ["No acceptance criteria."]}' }), stderr: "" }; };
  const vague = () => createFakeTracker([{ ...ticket("NBF-1"), description: "Make the board nicer." }]);
  const on = board(4747, { readiness: true }, { askReadiness }, vague());
  await on.api("GET", "/api/tickets", {});
  const [, config] = await on.api("GET", "/api/config", {}) as [number, any];
  assert.equal(config.readiness, true);
  assert.deepEqual(await on.api("POST", "/api/readiness", { keys: ["NBF-1"] }), [200, { on: true, scores: { "NBF-1": { state: "pending" } } }]);
  await on.readiness.idle();
  assert.deepEqual(await on.api("POST", "/api/readiness", { keys: ["NBF-1"] }), [200, { on: true, scores: { "NBF-1": { state: "scored", score: 15, reasons: ["No acceptance criteria."], low: true } } }]);
  assert.equal(asked.length, 1);
  const off = board(4747, {}, { askReadiness }, vague());
  await off.api("GET", "/api/tickets", {});
  assert.equal(((await off.api("GET", "/api/config", {})) as [number, any])[1].readiness, false);
  assert.deepEqual(await off.api("POST", "/api/readiness", { keys: ["NBF-1"] }), [200, { on: false, scores: {} }]);
  assert.equal(asked.length, 1);
});

test("grill is refused without a terminal, and a machine with no writer writes no tickets", async () => {
  const tracker = creating();
  const plain = board(4747, { writer: WRITER.writer }, {}, tracker);
  await assert.rejects(plain.api("POST", "/api/writer", { request: "a", mode: "grill" }), /grill needs tickets.terminal/);
  const none = board(4747, {}, {}, tracker);
  await assert.rejects(none.api("POST", "/api/writer", { request: "a" }), /this machine names no tickets.writer, so it writes no tickets/);
  const [, config] = await none.api("GET", "/api/config", {}) as [number, any];
  assert.equal(config.writer, false, "the board hides New ticket");
  const [, configured] = await board(4747, WRITER, {}, tracker).api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual([configured.writer, configured.writerGrill, configured.repos], [true, true, ["nbl-ui-netbox", "platform-monorepo"]]);
  assert.ok(configured.priorities.includes("urgent"));
});

test("the settings save the ticket writer's model and effort apart from the others, and an empty value clears each", async () => {
  const served = board(4747, WRITER);
  const [, saved] = await served.api("POST", "/api/choice", { writerModel: "sonnet", writerEffort: "max" }) as [number, any];
  assert.deepEqual(saved.choice, { model: "opus", effort: "high", planModel: "opus", planEffort: "high", writerModel: "sonnet", writerEffort: "max" });
  const [, cleared] = await served.api("POST", "/api/choice", { writerEffort: "" }) as [number, any];
  assert.deepEqual(cleared.choice, { model: "opus", effort: "high", planModel: "opus", planEffort: "high", writerModel: "sonnet" }, "an empty effort clears the writer's effort alone");
  assert.equal("writerEffort" in JSON.parse(readFileSync(join(served.dir, "choice.json"), "utf8")), false, "and the file names no value for it");
  await assert.rejects(served.api("POST", "/api/choice", { writerModel: "gpt" }), /model must be one of/);
  await assert.rejects(served.api("POST", "/api/choice", { writerEffort: "huge" }), /effort must be one of/);
  assert.deepEqual(served.ticks, [], "a setting for new runs wakes nothing");
  writeFileSync(join(served.dir, "choice.json"), JSON.stringify({ writerModel: "gpt-9", writerEffort: "max" }));
  const [, config] = await served.api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual(config.choice, { model: "opus", effort: "high", planModel: "opus", planEffort: "high", writerEffort: "max" }, "a saved writer model the board no longer offers reads as not chosen");
});

test("a new-ticket request is stamped with the writer's model and effort in force: the host file's, then the one chosen, then the host file's once cleared", async () => {
  const tracker = creating();
  let tick = 0;
  // The board is built once, and the choice changes between the requests: the next request takes the change, with no restart.
  const served = board(4747, { ...WRITER, writer: { run: WRITER.writer.run, model: "sonnet", effort: "medium" } }, { now: () => (tick += 1) }, tracker);
  const requestRun = async (request: string) => {
    const [, writers] = await served.api("POST", "/api/writer", { request }) as [number, any];
    return writers.runs.at(-1);
  };
  const host = await requestRun("Show requests");
  assert.deepEqual([host.model, host.effort], ["sonnet", "medium"], "with no choice, the host file's");
  await served.api("POST", "/api/choice", { writerModel: "opus", writerEffort: "max" });
  const chosen = await requestRun("Show more requests");
  assert.deepEqual([chosen.model, chosen.effort], ["opus", "max"], "the choice in force for the next request");
  await served.api("POST", "/api/choice", { writerModel: "", writerEffort: "" });
  await requestRun("Show the last requests");
  assert.deepEqual(served.store.get().writers?.map((run) => [run.model, run.effort]), [["sonnet", "medium"], ["opus", "max"], ["sonnet", "medium"]], "each request keeps the choice it was queued with");
});

/*
 * Queue after writing (A11-420): a request that asks "Queue them" is stamped with the queue defaults, and its run queues its tickets through the board's own checks as it ends.
 */

test("A11-420: a request is stamped with the saved queue defaults only when it asks to queue its tickets, and a Settings change reaches the next request alone", async () => {
  let tick = 0;
  const served = board(4747, WRITER, { now: () => (tick += 1) }, creating());
  await served.api("POST", "/api/choice", { model: "sonnet", effort: "high", planModel: "opus", planEffort: "max", writerModel: "haiku", writerEffort: "low" });
  await served.api("POST", "/api/writer", { request: "Queue these", after: "queue" });
  await served.api("POST", "/api/choice", { model: "opus", effort: "max" });
  await served.api("POST", "/api/writer", { request: "Queue these too", after: "queue" });
  await served.api("POST", "/api/writer", { request: "Keep these", after: "backlog" });
  // Three requests are the most under way at once: the first ends, as a run does, so a fourth may be made, and keeps its stamp.
  served.store.set({ ...served.store.get(), writers: served.store.get().writers!.map((run, at) => (at === 0 ? { ...run, phase: "finished" as const, finishedAt: 4 } : run)) });
  const [, view] = await served.api("POST", "/api/writer", { request: "Keep these too" }) as [number, any];
  assert.deepEqual(served.store.get().writers?.map((run) => run.queueAfter ?? null), [{ model: "sonnet", effort: "high", plan: true }, { model: "opus", effort: "max", plan: true }, null, null],
    "the queue's model and effort, not the planner's or the writer's, read when each request was made; backlog, or no choice, stamps nothing");
  assert.deepEqual(view.runs[0].queueAfter, { model: "sonnet", effort: "high", plan: true }, "the page is shown what each run will queue on");
});

test("A11-420: an after that is not backlog or queue is refused with a sentence naming both, and no run is queued", async () => {
  const served = writerBoard();
  for (const after of ["later", "Queue", null, true]) {
    await assert.rejects(served.api("POST", "/api/writer", { request: "a", after }), new RegExp(`after must be "backlog" or "queue", not ${JSON.stringify(after)}$`), String(after));
  }
  assert.deepEqual(served.store.get().writers ?? [], [], "a refused request queues nothing");
  assert.deepEqual(served.ticks, [], "and wakes nothing");
});

test("A11-420: a run's tickets are queued in the order given, on the choice it was stamped with and planned first, through the checks POST /api/queue makes", async () => {
  const served = planningBoard();
  await served.api("POST", "/api/choice", { planModel: "opus", planEffort: "max" });
  const known = [{ ...ticket("NBF-1"), uploads: ["NBF-1-0001-plan-x.md"] }, ticket("NBF-2")];
  for (const listed of known) served.known.tickets.set(listed.key, listed);
  assert.deepEqual(await served.queueWritten(["NBF-2", "NBF-1"], { model: "sonnet", effort: "high", plan: true }, () => true), { queued: 2 });
  assert.deepEqual(served.store.get().entries.map((e) => [e.ticket.key, e.model, e.effort, e.plan ?? null]),
    [["NBF-2", "sonnet", "high", { model: "opus", effort: "max" }], ["NBF-1", "sonnet", "high", null]], "the order the run made them, each without a plan planned first");
});

test("A11-420: a request stopped while its tickets are read queues none: the stop is asked after the tracker's reads, just before the add", async () => {
  const asked: string[] = [];
  const tracker = createFakeTracker([ticket("NBF-1"), ticket("NBF-2")]);
  const reading = { ...tracker, read: async (key: string) => { asked.push(`read ${key}`); return tracker.read(key); } };
  const served = board(4747, {}, {}, reading);
  const stopped = await served.queueWritten(["NBF-1", "NBF-2"], { model: "sonnet", effort: "high", plan: false }, () => { asked.push("still wanted?"); return false; });
  assert.deepEqual(stopped, { refused: STOPPED_BEFORE_QUEUEING });
  assert.deepEqual(asked, ["read NBF-1", "read NBF-2", "still wanted?"], "asked once both tickets are read, before anything is added");
  assert.deepEqual(served.store.get().entries, [], "nothing is queued");
  assert.deepEqual(await served.queueWritten(["NBF-1", "NBF-2"], { model: "sonnet", effort: "high", plan: false }, () => true), { queued: 2 }, "POSITIVE CONTROL: a run still running queues them");
});

test("A11-420: a run's queueing is refused with the queue's own sentence when another instance holds a ticket, and nothing is queued; a parent it filed is queued as its sub-issues", async () => {
  const taken = board(4747, {}, {}, trackerClaimedBy(["NBF-1"], [inProgress("NBF-1"), ticket("NBF-2")]));
  assert.deepEqual(await taken.queueWritten(["NBF-2", "NBF-1"], { model: "sonnet", effort: "high", plan: true }, () => true),
    { refused: "NBF-1 is In Progress in the tracker and desk.99999999 claimed it, so another instance holds it" }, "refuseTaken's sentence, as /api/queue answers it");
  assert.deepEqual(taken.store.get().entries, [], "not even the ticket that is free");
  const parent = board(4747, {}, {}, createFakeTracker([{ ...ticket("A11-24"), children: ["A11-25"] }, ticket("A11-25"), ticket("A11-30")]));
  const queued = await parent.queueWritten(["A11-24", "A11-25", "A11-30"], { model: "sonnet", effort: "high", plan: false }, () => true);
  assert.deepEqual(queued, { queued: 2 }, "an epic a writer run filed, with its sub-issue, queues the sub-issue once and not the epic (A11-429)");
  assert.deepEqual(parent.store.get().entries.map((e) => e.ticket.key), ["A11-25", "A11-30"]);
  await assert.rejects(parent.queueWritten(["NBF-404"], { model: "sonnet", effort: "high", plan: false }, () => true), /no ticket NBF-404/, "a ticket that cannot be read throws, as the route's read does");
});

test("/api/config gives the ticket writer's host default, which is null on a machine that names no writer", async () => {
  const [, configured] = await board(4747, { ...WRITER, writer: { run: WRITER.writer.run, model: "sonnet", effort: "medium" } }).api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual(configured.writerDefault, { model: "sonnet", effort: "medium" });
  const [, none] = await board(4747).api("GET", "/api/config", {}) as [number, any];
  assert.equal(none.writerDefault, null);
  assert.equal(none.choice.writerModel, undefined, "nothing chosen: the choice names no writer model");
});




test("the run files its own tickets, so there is no approve or discard route: a ticket's path is not a route, and a request's stop and dismiss are as before", async () => {
  const served = writerBoard();
  await served.api("POST", "/api/writer", { request: "Show requests" });
  const [approve] = await served.api("POST", "/api/writer/w7/drafts/d1/approve", { draft: {} }) as [number, any];
  const [discard] = await served.api("POST", "/api/writer/w7/drafts/d1/discard", {}) as [number, any];
  assert.deepEqual([approve, discard], [404, 404], "POSITIVE CONTROL: the review's routes are gone");
  await served.api("POST", "/api/writer/w7/stop", {});
  await assert.rejects(served.api("POST", "/api/writer/w7/dismiss", {}), /stop the new-ticket request before you dismiss it/, "a run still under way is not dismissed");
});

test("POST /api/writer/dismiss-finished clears every finished request in one write, answers with the requests left, and leaves one still under way", async () => {
  const served = writerBoard();
  await served.api("POST", "/api/writer", { request: "First" });
  await served.api("POST", "/api/writer", { request: "Second", ...{} });
  served.store.set({ ...served.store.get(), writers: served.store.get().writers!.map((run, at) => (at === 0 ? { ...run, id: "wdone", phase: "finished" as const, finishedAt: 4, tickets: [] } : run)) });
  const [status, left] = await served.api("POST", "/api/writer/dismiss-finished", {}) as [number, any];
  assert.equal(status, 200);
  assert.equal(left.runs.length, 1, "the answer is the writers view after the clear");
  assert.deepEqual(served.store.get().writers?.map((run) => run.phase), ["queued"], "the finished one is gone from the persisted queue, the queued one stays");
  const [, again] = await served.api("POST", "/api/writer/dismiss-finished", {}) as [number, any];
  await served.api("POST", "/api/writer", { request: "Third" });
  served.store.set({ ...served.store.get(), writers: served.store.get().writers!.map((run, at) => ({ ...run, id: `wf${at}`, phase: "finished" as const, finishedAt: 5, tickets: [] })) });
  const [, named] = await served.api("POST", "/api/writer/dismiss-finished", { ids: ["wf0"] }) as [number, any];
  assert.deepEqual(named.runs.map((run: any) => run.id), ["wf1"], "a body naming ids clears those finished runs only, so one the page was not shown stays");
  assert.equal(again.runs.length, 1, "clearing with nothing finished is no error and changes nothing");
  const before = served.store.get().writers?.length;
  for (const ids of [7, "wf1", { 0: "wf1" }, [1], ["wf1", 2], null]) {
    await assert.rejects(served.api("POST", "/api/writer/dismiss-finished", { ids }), /ids must be a list of new-ticket request ids/, `ids ${JSON.stringify(ids)} is refused, not read as none named`);
  }
  assert.equal(served.store.get().writers?.length, before, "a refused body clears nothing");
});

test("a run's filed tickets show on the run as links, with their key and address, and the page's view holds no draft to review", async () => {
  const served = writerBoard();
  await served.api("POST", "/api/writer", { request: "Show requests" });
  const [, filing] = await served.api("GET", "/api/writer", {}) as [number, any];
  assert.deepEqual(filing.runs[0].tickets, [], "no ticket while the run is filing");
  assert.equal("drafts" in filing.runs[0], false, "the page is not sent drafts to review");
  filedBy(served, [{ key: "NBF-101", url: "https://linear.app/x/NBF-101", inPick: true }]);
  const [, after] = await served.api("GET", "/api/writer", {}) as [number, any];
  assert.deepEqual([after.runs[0].status, after.runs[0].tickets], ["done", [{ key: "NBF-101", url: "https://linear.app/x/NBF-101", inPick: true }]]);
  filedBy(served, [{ key: "NBF-102", url: null, inPick: false }]);
  const [, unaddressed] = await served.api("GET", "/api/writer", {}) as [number, any];
  assert.deepEqual(unaddressed.runs[0].tickets, [{ key: "NBF-102", url: null, inPick: false }], "a ticket the tracker has no address for is shown by its key");
});

test("stopping a run keeps what it wrote, and a request whose run is not known is refused by name", async () => {
  const served = board(4747, WRITER, {}, creating());
  await served.api("POST", "/api/writer", { request: "Show requests" });
  const [, stopped] = await served.api("POST", "/api/writer/w7/stop", {}) as [number, any];
  assert.deepEqual(served.ticks.filter((t) => t.startsWith("stop-writer")), ["stop-writer w7"], "the pool stops the run");
  assert.equal(stopped.runs.length, 1);
  await assert.rejects(served.api("POST", "/api/writer/nope/stop", {}), /no new-ticket request nope/);
});

test("A11-106: the feedback sweeps are each scheduled on the feedback cadence, and a sweep that throws does not stop the others", () => {
  const calls: string[] = [];
  const pool = {
    watchFeedback: () => { calls.push("watchFeedback"); throw new Error("the feed is down"); },
    releaseReviewers: () => { calls.push("releaseReviewers"); },
    retargetStacked: () => { calls.push("retargetStacked"); },
    rebaseStacked: async () => { calls.push("rebaseStacked"); },
    reviewNewHeads: () => { calls.push("reviewNewHeads"); },
  };
  const scheduled: { run: () => void; ms: number }[] = [];
  startFeedbackSweeps(pool, (run, ms) => { scheduled.push({ run, ms }); });
  assert.deepEqual(scheduled.map(({ ms }) => ms), [FEEDBACK_MS, FEEDBACK_MS, FEEDBACK_MS, FEEDBACK_MS, FEEDBACK_MS], "each sweep is on the feedback cadence");
  const stderr = process.stderr.write;
  const said: string[] = [];
  process.stderr.write = ((line: string) => { said.push(line); return true; }) as typeof process.stderr.write;
  try {
    for (const { run } of scheduled) run();
  } finally {
    process.stderr.write = stderr;
  }
  assert.deepEqual(calls, ["watchFeedback", "releaseReviewers", "retargetStacked", "rebaseStacked", "reviewNewHeads"], "the failing sweep is said, and the others still run");
  assert.deepEqual(said, ["ticket:serve: the pull requests' feedback could not be read: the feed is down\n"]);
});

test("A11-106: the stacked pull requests' sweep is the one scheduled with retargetStacked, not another", () => {
  const retargeted: string[] = [];
  const scheduled: (() => void)[] = [];
  startFeedbackSweeps({ watchFeedback: () => {}, releaseReviewers: () => {}, retargetStacked: () => { retargeted.push("retargetStacked"); }, rebaseStacked: async () => {}, reviewNewHeads: () => {} },
    (run) => { scheduled.push(run); });
  scheduled[2]();
  assert.deepEqual(retargeted, ["retargetStacked"], "the third sweep is retargetStacked");
});

test("A11-116: the stacked branches' sweep is scheduled on the feedback cadence, and a rebase that fails asynchronously is said, not lost", async () => {
  const scheduled: (() => void)[] = [];
  const ms: number[] = [];
  startFeedbackSweeps({ watchFeedback: () => {}, releaseReviewers: () => {}, retargetStacked: () => {}, rebaseStacked: () => Promise.reject(new Error("git is gone")), reviewNewHeads: () => {} },
    (run, every) => { scheduled.push(run); ms.push(every); });
  assert.equal(ms[3], FEEDBACK_MS, "the fourth sweep is the stacked branches'");
  const stderr = process.stderr.write;
  const said: string[] = [];
  process.stderr.write = ((line: string) => { said.push(line); return true; }) as typeof process.stderr.write;
  try {
    scheduled[3]();
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.stderr.write = stderr;
  }
  assert.deepEqual(said, ["ticket:serve: the stacked branches could not be rebased: git is gone\n"]);
});

// A board whose list is the key's own reads the rest one scope at a time (the key's workspace holds thousands of open tickets, past what one answer carries).
const HOLDS = { people: [{ id: "dan", name: "Dan Beck", count: 1 }, { id: "ana", name: "Ana Ruiz", count: 2 }], unassigned: 3, total: 6 };
const onDemand = (over: Partial<TicketSource> = {}): TicketSource => ({
  assigned: async () => [ticket("NBF-1")], read: async () => null, download: async () => [], people: async () => HOLDS,
  scoped: async (scope, after) => ({ tickets: [ticket(`${scope}-${after ?? "first"}`)], next: after === null ? "c1" : null }), ...over,
});

test("on demand: the config says the scopes are read one at a time, only where the list is the key's own and the source can read them", async () => {
  const [, own] = await board(4747, {}, {}, onDemand()).api("GET", "/api/config", {}) as [number, any];
  assert.equal(own.scopes, true);
  const [, team] = await board(4747, { pick: { team: "A11" } }, {}, onDemand()).api("GET", "/api/config", {}) as [number, any];
  assert.equal(team.scopes, false, "a team's list holds every ticket of it already");
  const [, bare] = await board(4747, {}, {}, onDemand({ people: undefined })).api("GET", "/api/config", {}) as [number, any];
  assert.equal(bare.scopes, false, "a source that cannot count who holds the tickets lists what it has");
});

test("on demand: /api/people answers who holds the tickets, read once and kept for the next asks, and never twice at once", async () => {
  let asked = 0;
  const served = board(4747, {}, {}, onDemand({ people: async () => { asked += 1; await new Promise((resolve) => setImmediate(resolve)); return HOLDS; } }));
  const [first, second] = await Promise.all([served.api("GET", "/api/people", {}), served.api("GET", "/api/people", {})]);
  assert.deepEqual([first, second], [[200, HOLDS], [200, HOLDS]]);
  await served.api("GET", "/api/people", {});
  assert.equal(asked, 1, "one read serves the asks that come while it runs and after it");
});

/** The status, keys and next cursor of the first page of `/api/tickets?<list>`, and the keys and next cursor of the page after `c1`. */
async function twoPages(served: ReturnType<typeof board>, list: string): Promise<unknown[]> {
  const [status, page] = await served.api("GET", "/api/tickets", {}, new URLSearchParams(list)) as [number, any];
  const [, after] = await served.api("GET", "/api/tickets", {}, new URLSearchParams(`${list}&after=c1`)) as [number, any];
  return [status, page.tickets.map((t: any) => t.key), page.next, after.tickets.map((t: any) => t.key), after.next];
}

test("on demand: /api/tickets?assignee= answers a page of that scope with the next cursor, and the tickets join those the parents are read for", async () => {
  assert.deepEqual(await twoPages(board(4747, {}, {}, onDemand()), "assignee=ana"), [200, ["ana-first"], "c1", ["ana-c1"], null]);
});

test("on demand: an instance that lists everything at once answers neither /api/people nor a scope, and /api/tickets without a scope is the list as before", async () => {
  const served = board(4747, { pick: { team: "A11" } }, {}, onDemand());
  assert.equal((await served.api("GET", "/api/people", {}))[0], 404);
  assert.equal((await served.api("GET", "/api/tickets", {}, new URLSearchParams("assignee=ana")))[0], 404);
  const [, list] = await served.api("GET", "/api/tickets", {}) as [number, any[]];
  assert.deepEqual(list.map((t) => t.key), ["NBF-1"]);
});

test("on demand: the parents of a scope's tickets are read, as those of the first list are, so the Pick view can nest them", async () => {
  const read: string[] = [];
  const served = board(4747, {}, {}, onDemand({ scoped: async () => ({ tickets: [{ ...ticket("NBF-9"), parent: "NBF-8" }], next: null }), read: async (key) => { read.push(key); return ticket(key); } }));
  await served.api("GET", "/api/tickets", {}, new URLSearchParams("assignee=ana"));
  const [, parents] = await served.api("GET", "/api/parents", {}) as [number, any[]];
  assert.deepEqual([read, parents.map((t) => t.key)], [["NBF-8"], ["NBF-8"]]);
});

/** A source that reads a project at a time and searches (A11-378), beside the scopes it could read too. */
const byProject = (over: Partial<TicketSource> = {}): TicketSource => onDemand({
  projects: async () => [{ id: "p-web", name: "web" }],
  projectPage: async (project, after) => ({ tickets: [ticket(`${project}-${after ?? "first"}`)], next: after === null ? "c1" : null }),
  search: async (text) => [ticket(`found-${text}`)],
  ...over,
});

test("A11-378: a source that reads a project at a time is offered no whole-workspace scope: the config says projects and search, and neither /api/people nor a scope is answered", async () => {
  const served = board(4747, {}, {}, byProject());
  const [, config] = await served.api("GET", "/api/config", {}) as [number, any];
  assert.deepEqual([config.projects, config.search, config.scopes], [true, true, false]);
  assert.equal((await served.api("GET", "/api/people", {}))[0], 404);
  assert.equal((await served.api("GET", "/api/tickets", {}, new URLSearchParams("assignee=anyone")))[0], 404);
  const [, team] = await board(4747, { pick: { team: "A11" } }, {}, byProject()).api("GET", "/api/config", {}) as [number, any];
  assert.equal(team.projects, false, "a team's list holds every ticket of it already");
});

test("A11-378: /api/projects lists the tracker's projects, and /api/tickets?project= answers a page of one with the next cursor", async () => {
  const served = board(4747, {}, {}, byProject());
  assert.deepEqual(await served.api("GET", "/api/projects", {}), [200, [{ id: "p-web", name: "web" }]]);
  assert.deepEqual(await twoPages(served, "project=web"), [200, ["web-first"], "c1", ["web-c1"], null]);
  const older = board(4747, {}, {}, onDemand());
  assert.equal((await older.api("GET", "/api/projects", {}))[0], 404);
  assert.equal((await older.api("GET", "/api/tickets", {}, new URLSearchParams("project=web")))[0], 404);
});

test("A11-378: /api/search answers the tracker's matches, and a match can be queued as a listed ticket can", async () => {
  const served = board(4747, {}, {}, byProject());
  const [status, found] = await served.api("GET", "/api/search", {}, new URLSearchParams("q=VE-9")) as [number, any[]];
  assert.deepEqual([status, found.map((t) => t.key)], [200, ["found-VE-9"]]);
  const [queued] = await served.api("POST", "/api/queue", { keys: ["found-VE-9"], model: "opus", effort: "high" }) as [number, any];
  assert.equal(queued, 200);
  assert.equal((await board(4747, {}, {}, onDemand()).api("GET", "/api/search", {}, new URLSearchParams("q=x")))[0], 404, "a tracker that cannot search is not asked");
});

test("A11-476: /api/search with closed=1 asks the tracker for closed tickets too, and without it for open ones only", async () => {
  const asked: unknown[] = [];
  const served = board(4747, {}, {}, byProject({ search: async (text, options) => { asked.push(options); return [ticket(`found-${text}`)]; } }));
  assert.equal((await served.api("GET", "/api/search", {}, new URLSearchParams("q=x&closed=1")))[0], 200);
  assert.equal((await served.api("GET", "/api/search", {}, new URLSearchParams("q=x")))[0], 200);
  assert.deepEqual(asked, [{ closed: true }, {}]);
});

test("A11-476: the board serves the tracker write routes through its tracker source, and refuses one without confirm", async () => {
  const tracker = createFakeTracker([ticket("NBF-1")]);
  const served = board(4747, {}, {}, tracker);
  assert.deepEqual(await served.api("POST", "/api/tracker/NBF-1/comment", { body: "Checked.", confirm: true }), [200, { key: "NBF-1" }]);
  assert.deepEqual(tracker.comments, [{ key: "NBF-1", text: "Checked." }]);
  assert.equal((await served.api("POST", "/api/tracker/NBF-1/comment", { body: "Again." }))[0], 400);
  assert.equal(tracker.comments.length, 1);
});

test("preflight: the queue the page reads says why runs are held, in every answer that carries the queue, and null while none is", async () => {
  const served = board();
  const [, calm] = await served.api("GET", "/api/queue", {}) as [number, any];
  assert.equal(calm.held, null);
  served.hold({ name: "fontawesome login", reason: "EXPIRED: run assume repo-resources", since: 5 });
  const [, held] = await served.api("GET", "/api/queue", {}) as [number, any];
  assert.deepEqual(held.held, { name: "fontawesome login", reason: "EXPIRED: run assume repo-resources", since: 5 });
  assert.ok(Array.isArray(held.entries), "the queue itself is still there");
  const [, queued] = await served.api("POST", "/api/queue", { keys: ["VE-9"], model: "opus", effort: "high" }) as [number, any];
  assert.equal(queued.held?.name, "fontawesome login", "an answer to a queue change carries it too, so the banner does not flicker");
});

test("preflight: the answer to Queue its children carries why runs are held, as every other answer with the queue does", async () => {
  const served = epicBoard(async () => new Map());
  await served.api("GET", "/api/tickets", {});
  const [, calm] = await served.api("POST", "/api/queue-children", { key: "A11-24", model: "opus", effort: "high" }) as [number, any];
  assert.equal(calm.queue.held, null);
  served.hold({ name: "fontawesome login", reason: "EXPIRED: run assume repo-resources", since: 5 });
  const [, held] = await served.api("POST", "/api/queue-children", { key: "A11-24", model: "opus", effort: "high" }) as [number, any];
  assert.deepEqual(held.queue.held, { name: "fontawesome login", reason: "EXPIRED: run assume repo-resources", since: 5 });
  assert.ok(Array.isArray(held.queue.entries), "the queue itself is still there");
});

test("preflight: every answer that carries the queue carries the held state, so the notice cannot flicker off after an action", async () => {
  const served = epicBoard(async () => new Map());
  served.hold({ name: "disk", reason: "only 2 GB free", since: 5 });
  await served.api("GET", "/api/tickets", {});
  const answers: [string, string, Record<string, unknown>][] = [
    ["GET", "/api/queue", {}],
    ["POST", "/api/paused", { paused: false }],
    ["POST", "/api/max", { max: 2 }],
    ["POST", "/api/queue", { keys: ["A11-25"], model: "opus", effort: "high" }],
  ];
  for (const [method, path, body] of answers) {
    const [, answer] = await served.api(method, path, body) as [number, any];
    assert.equal(answer.held?.name, "disk", `${method} ${path}`);
  }
});

test("/api/settings reads the host file fresh on each request: a refused key shows its message, and an edit shows on the next read", async () => {
  const dir = tmpDir("ticket-server-settings-");
  const hostPath = join(dir, "host.json");
  const host = (tickets: Record<string, unknown>) => JSON.stringify({ clones: { "nbl-ui-netbox": "/r/netbox" }, stateDir: dir, tickets });
  writeFileSync(hostPath, host({ drafts: "yes", max: 2 }));
  const served = board(4747, {}, { hostPath });
  const [status, view] = await served.api("GET", "/api/settings", {}) as [number, View];
  assert.equal(status, 200);
  assert.equal(view.refusals.length, 1, "one refusal: the tickets block");
  assert.match(view.refusals[0].message, /`tickets\.drafts`/, "the refusal names the field");
  assert.equal(view.groups.flatMap((group) => group.rows).some((candidate) => candidate.key === "tickets.max"), false, "the refused block draws none of its keys");
  assert.ok(view.notes.some((note) => /declares no project/.test(note)), "a board-only machine says it declares no project");
  writeFileSync(hostPath, host({ drafts: false, max: 2 }));
  const [, again] = await served.api("GET", "/api/settings", {}) as [number, View];
  assert.deepEqual(again.refusals, [], "the edit is read at once, with no restart");
  const drafts = again.groups.flatMap((group) => group.rows).find((candidate) => candidate.key === "tickets.drafts");
  assert.deepEqual([drafts?.state, drafts?.value], ["disabled", "false"]);
});

test("/api/settings says a host file that cannot be read by its path, and is refused for a POST", async () => {
  const dir = tmpDir("ticket-server-settings-missing-");
  const hostPath = join(dir, "absent.json");
  const served = board(4747, {}, { hostPath });
  const [status, view] = await served.api("GET", "/api/settings", {}) as [number, View];
  assert.equal(status, 200);
  assert.deepEqual(view.refusals.map((r) => r.message), [`ticket mode: \`AGENT_ORG_HOST\` names ${hostPath}, which cannot be read`]);
  const [posted] = await served.api("POST", "/api/settings", { drafts: false });
  assert.equal(posted, 404, "the settings page is read-only: no route takes a POST");
});

test("A11-132: the Settings edit routes preview, save and restore one file through the readers: a refused value is the reader's message, and a file is named by its kind only", async () => {
  const dir = tmpDir("ticket-server-edit-");
  const hostPath = join(dir, "host.json");
  writeFileSync(hostPath, JSON.stringify({ clones: { "nbl-ui-netbox": "/r/netbox" }, stateDir: dir, tickets: { drafts: true, max: 2 } }, null, 2));
  const before = readFileSync(hostPath, "utf8");
  const served = board(4747, {}, { hostPath });
  await assert.rejects(served.api("POST", "/api/settings/preview", { file: "host.json", changes: [{ key: "tickets.port", value: "x" }] }), /tickets\.port/);
  await assert.rejects(served.api("POST", "/api/settings/preview", { file: join(dir, "elsewhere.json"), changes: [] }), /file must be host\.json or project\.json/);
  assert.equal(readFileSync(hostPath, "utf8"), before, "a refused preview writes nothing");
  const [, preview] = await served.api("POST", "/api/settings/preview", { file: "host.json", changes: [{ key: "tickets.drafts", value: false }] }) as [number, { base: string; changes: { old: string; new: string }[] }];
  assert.deepEqual(preview.changes.map(({ old, new: now }) => [old, now]), [["true", "false"]]);
  await assert.rejects(served.api("POST", "/api/settings/save", { file: "host.json", changes: [{ key: "tickets.drafts", value: false }], base: preview.base }), /second confirmation/);
  const [saved] = await served.api("POST", "/api/settings/save", { file: "host.json", changes: [{ key: "tickets.drafts", value: false }], base: preview.base, confirmed: ["tickets.drafts"] }) as [number, unknown];
  assert.equal(saved, 200);
  assert.match(readFileSync(hostPath, "utf8"), /"drafts": false/);
  const [restored] = await served.api("POST", "/api/settings/restore", { file: "host.json" }) as [number, unknown];
  assert.equal(restored, 200);
  assert.equal(readFileSync(hostPath, "utf8"), before, "the restore puts the file back");
  const [posted] = await served.api("POST", "/api/settings", { drafts: false });
  assert.equal(posted, 404, "the read-only route takes no POST, and the edits have their own paths");
});

test("/api/settings reads the project of the host file the suite runs against, through the real project reader, and draws its keys", { skip: process.env.AGENT_ORG_HOST ? false : "needs AGENT_ORG_HOST, as the suite sets it" }, async () => {
  const served = board(4747, {}, { hostPath: process.env.AGENT_ORG_HOST! });
  const [status, view] = await served.api("GET", "/api/settings", {}) as [number, View];
  assert.equal(status, 200);
  assert.equal(view.notes.some((note) => /declares no project/.test(note)), false, "a machine with a project declared is not a board-only one");
  assert.ok(view.groups.flatMap((group) => group.rows).some((candidate) => candidate.file === "project.json"), "the project's keys are drawn from its file");
});

/** A ticket the tracker holds with an open decision in its Acceptance: it is queued like any other, and its planner settles it (A11-257, which replaced A11-134's hold). */
const DECIDING = { ...ticket("A11-50"), description: "## Acceptance\n\n- Decide whether the list sorts.\n" } as Ticket;

test("A11-257: the page is sent no needsDecision for a ticket with an open decision, and the queue takes the ticket", async () => {
  const tracker: TicketSource = createFakeTracker([DECIDING, ticket("NBF-2")]);
  const served = board(4747, {}, {}, tracker);
  const [, tickets] = await served.api("GET", "/api/tickets", {}) as [number, any[]];
  assert.equal(tickets[0].needsDecision, undefined);
  const [status, queue] = await served.api("POST", "/api/queue", { keys: ["A11-50"], model: "opus", effort: "high" }) as [number, any];
  assert.equal(status, 200);
  assert.deepEqual(queue.entries.map((e: any) => e.ticket.key), ["A11-50"], "a ticket with an open decision is queued, not refused");
});

test("A11-257: Queue its children takes a sub-issue with an open decision with the rest", async () => {
  const sub = { ...ticket("A11-51"), description: "" } as Ticket;
  const tracker: TicketSource = {
    assigned: async () => [DECIDING],
    read: async (key) => (key === "A11-24" ? { ...ticket(key), children: ["A11-50", "A11-51"] } : key === "A11-50" ? DECIDING : key === "A11-51" ? sub : null),
    download: async () => [],
  };
  const served = board(4747, {}, {}, tracker);
  await served.api("GET", "/api/tickets", {});
  const [, answer] = await served.api("POST", "/api/queue-children", { key: "A11-24", model: "opus", effort: "high" }) as [number, any];
  assert.deepEqual([...answer.keys].sort(), ["A11-50", "A11-51"]);
  assert.doesNotMatch(String(answer.note), /open decision/);
});

test("A11-257: Grill, a person's own choice, still takes a ticket with an open decision: it queues a grill run on it that files nothing and keeps the text it started from, and is refused without a terminal or a settled ticket", async () => {
  const tracker: TicketSource = createFakeTracker([DECIDING, ticket("NBF-1")]);
  const served = board(4747, WRITER, {}, tracker);
  const [status, writers] = await served.api("POST", "/api/grill-ticket", { key: "A11-50" }) as [number, any];
  assert.equal(status, 200);
  assert.deepEqual(writers.runs.map((r: any) => [r.request, r.mode, r.status, r.ticket]), [["Grill A11-50", "grill", "queued", "A11-50"]]);
  assert.equal(writers.runs[0].startedFrom, undefined, "the text it started from is kept on the board, not sent to the page");
  assert.deepEqual([writers.runs[0].placement, writers.runs[0].form], ["auto", {}], "A11-199: a Grill on a ticket places nothing");
  const [, view] = await served.api("GET", "/api/queue", {}) as [number, any];
  assert.equal(view.writers[0].startedFrom, undefined, "the queue the page reads holds no Grill run's ticket text either");
  assert.deepEqual(served.ticks, ["tick"], "the pool is woken to start it");
  await assert.rejects(served.api("POST", "/api/grill-ticket", { key: "NBF-1" }), /NBF-1 has no open decision and no screen behaviour to grill/);
  await assert.rejects(served.api("POST", "/api/grill-ticket", { key: "A11-404" }), /no ticket A11-404/);
  const plain = board(4747, { writer: WRITER.writer }, {}, tracker);
  await assert.rejects(plain.api("POST", "/api/grill-ticket", { key: "A11-50" }), /Grill needs a terminal: name tickets.terminal in the host file/);
});

// ---- A11-163: the Settings page's Plugins section

type PluginsView = Awaited<ReturnType<import("./plugins-api.ts").PluginsApi["read"]>>;
type Acted = { said: string; changed: boolean; inForce: string[] };

const FRESH_BLOCKS = { tracker: { provider: "linear", enabled: true }, codeHost: { provider: "github", enabled: true }, exposure: { provider: "tailscale", port: 5000 } };
/** What the page reads of the plugins, and what it sends an action. */
const readPlugins = async (b: ReturnType<typeof pluginsBoard>) => (await b.api("GET", "/api/plugins", {}) as [number, PluginsView])[1];
/** A board over a scratch host file, with the plugins' seam replaced so no plugin module is imported and no program runs. */
function pluginsBoard(providers: Record<string, unknown>) {
  const dir = tmpDir("ticket-server-plugins-");
  const hostPath = join(dir, "host.json");
  const text = (blocks: Record<string, unknown>) => `${JSON.stringify({ clones: { "nbl-ui-netbox": "/r/netbox" }, stateDir: dir, tickets: { providers: blocks } }, null, 2)}\n`;
  writeFileSync(hostPath, text(providers));
  const released: string[] = [];
  const plugins = {
    load: async () => ({ loaded: [], unbuilt: [], refusals: [] }),
    messaging: { state: async () => ({ provider: null, why: "this machine declares no project, so messaging is not configured" }) as const, checks: async () => [] },
    version: "v1.2.3",
    outgoing: async (plugin: { name: string }) => ({ machineName: null, release: () => { released.push(plugin.name); return { ok: true, detail: "" }; } }),
  };
  return { ...board(4747, {}, { hostPath, plugins }), hostPath, released, text, plugins };
}
const actOn = async <T = Acted>(b: ReturnType<typeof pluginsBoard>, body: Record<string, unknown>) => await b.api("POST", "/api/plugins/action", body) as [number, T];
/** What an action the instance refuses answers: a 400, and the sentence. */
async function refusalOf(served: ReturnType<typeof pluginsBoard>, body: Record<string, unknown>): Promise<string> {
  const [status, answer] = await actOn<{ error: string }>(served, body);
  assert.equal(status, 400);
  return answer.error;
}
/** What an action the instance carries out says it did: a 200, and the sentence. */
async function saidBy(served: ReturnType<typeof pluginsBoard>, body: Record<string, unknown>): Promise<string> {
  const [status, done] = await actOn(served, body);
  assert.equal(status, 200);
  return done.said;
}
/** A board over the fresh blocks, with the plugins read once and the base of the host file the page would send back. */
async function opened() {
  const served = pluginsBoard(FRESH_BLOCKS);
  const view = await readPlugins(served);
  return { served, view, base: view.bases["host.json"] };
}
const entryOf = (view: PluginsView, name: string) => view.concerns.flatMap((concern) => concern.plugins).find((plugin) => plugin.name === name)!;

test("A11-163: GET /api/plugins answers every concern in order with each plugin's name, version, contract and state, from the block that names it", async () => {
  const served = pluginsBoard(FRESH_BLOCKS);
  const [status, view] = await served.api("GET", "/api/plugins", {}) as [number, PluginsView];
  assert.equal(status, 200);
  assert.deepEqual(view.concerns.map(({ concern }) => concern), ["tracker", "codeHost", "publisher", "reviewer", "exposure", "messaging"]);
  assert.deepEqual(["linear", "github", "tailscale", "local", "slack"].map((name) => { const e = entryOf(view, name); return [name, e.version, e.contract, e.state]; }),
    [["linear", "v1.2.3", "1.13", "enabled"], ["github", "v1.2.3", "4.8", "enabled"], ["tailscale", "v1.2.3", "1.2", "enabled"], ["local", "v1.2.3", "1.1", "not installed"], ["slack", "v1.2.3", "1.1", "not installed"]]);
  assert.equal(view.concerns.find(({ concern }) => concern === "publisher")?.empty?.text, "None");
  assert.deepEqual(Object.keys(view.bases).sort(), ["host.json"], "this machine declares no project, so only the host file has a base");
  assert.equal(view.note, null);
  assert.doesNotMatch(JSON.stringify(view), /lin_api_|BEGIN .*PRIVATE KEY/, "no secret is in the answer, only the commands that set one");
});

test("A11-163: the Plugins call does not wait on the rest of the page: /api/settings answers while the plugins are still loading, and fails alone", async () => {
  const served = pluginsBoard(FRESH_BLOCKS);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((done) => { release = done; });
  const stuck = board(4747, {}, { hostPath: served.hostPath, plugins: { ...served.plugins, load: async () => { await gate; return { loaded: [], unbuilt: [], refusals: [] }; } } });
  const pending = stuck.api("GET", "/api/plugins", {});
  const [status] = await stuck.api("GET", "/api/settings", {}) as [number, unknown];
  assert.equal(status, 200, "the settings are read while the plugins are not");
  release();
  assert.equal((await pending)[0], 200);
  const broken = board(4747, {}, { hostPath: served.hostPath, plugins: { ...served.plugins, load: async () => { throw new Error("loader down"); } } });
  await assert.rejects(broken.api("GET", "/api/plugins", {}), /loader down/);
  assert.equal((await broken.api("GET", "/api/settings", {}))[0], 200, "a failed Plugins call leaves the settings readable");
});

test("A11-163: Disable and Enable round trip through the host file, keep the person's notes, and say the change is in force when the board restarts", async () => {
  const served = pluginsBoard(FRESH_BLOCKS);
  const view = await readPlugins(served);
  const [status, off] = await actOn(served, { action: "disable", name: "tailscale", base: view.bases["host.json"] });
  assert.equal(status, 200);
  assert.match(off.said, /^disabled tailscale: the board is served on loopback only, and its settings are kept for `enable`$/);
  assert.match(off.inForce.join(" "), /^in force after the instance, the page and the terminal restart/, "the exposure says what must restart");
  assert.equal(JSON.parse(readFileSync(served.hostPath, "utf8")).tickets.providers.exposure.enabled, false);
  assert.equal(JSON.parse(readFileSync(served.hostPath, "utf8")).tickets.providers.exposure.port, 5000, "its settings are kept");
  assert.ok(existsSync(`${served.hostPath}.bak`), "the file before the change is kept beside it");
  assert.deepEqual(served.released, ["tailscale"], "the plugin was released while it was still the enabled one");
  const after = await readPlugins(served);
  assert.equal(entryOf(after, "tailscale").state, "disabled");
  const [, on] = await actOn(served, { action: "enable", name: "tailscale", base: after.bases["host.json"] });
  assert.match(on.said, /^enabled tailscale/);
  assert.equal(JSON.parse(readFileSync(served.hostPath, "utf8")).tickets.providers.exposure.enabled, true);
});

test("A11-161: the Settings page lists slack and atomic with their folders and states, and Disable and Enable of each round trip through the host file, with the settings kept: no core change", async () => {
  const publish = { provider: "slack", run: "post {prs} into {dir}", connectors: ["^mcp__chat__send"] };
  const served = pluginsBoard({ ...FRESH_BLOCKS, publish, reviewer: { provider: "atomic" } });
  const view = await readPlugins(served);
  assert.deepEqual(["slack", "atomic"].map((name) => { const e = entryOf(view, name); return [name, e.where, e.contract, e.state]; }),
    [["slack", "plugins/slack", "1.1", "enabled"], ["atomic", "plugins/atomic-reviewer", "2.2", "enabled"]]);
  const hostBlock = (block: string) => JSON.parse(readFileSync(served.hostPath, "utf8")).tickets.providers[block];
  const off = await saidBy(served, { action: "disable", name: "slack", base: view.bases["host.json"] });
  assert.match(off, /^disabled slack: the board publishes nothing, and its settings are kept for `enable`$/);
  assert.deepEqual(hostBlock("publish"), { ...publish, enabled: false }, "disabled, with its run and connectors kept");
  const after = await readPlugins(served);
  assert.equal(entryOf(after, "slack").state, "disabled");
  assert.match(await saidBy(served, { action: "enable", name: "slack", base: after.bases["host.json"] }), /^enabled slack: it is the publisher again, with the settings it kept$/);
  assert.deepEqual(hostBlock("publish"), { ...publish, enabled: true });
  const reviewer = await readPlugins(served);
  assert.match(await saidBy(served, { action: "disable", name: "atomic", base: reviewer.bases["host.json"] }), /^disabled atomic: the board starts no reviewer, and its settings are kept for `enable`$/);
  assert.deepEqual(hostBlock("reviewer"), { provider: "atomic", enabled: false });
  assert.equal(entryOf(await readPlugins(served), "atomic").state, "disabled");
});

test("A11-163: disabling the only tracker is refused with the CLI's sentence naming it, and nothing is written", async () => {
  const served = pluginsBoard(FRESH_BLOCKS);
  const before = readFileSync(served.hostPath, "utf8");
  const view = await readPlugins(served);
  const refused = await refusalOf(served, { action: "disable", name: "linear", base: view.bases["host.json"] });
  assert.equal(refused, "linear is the only tracker, and exactly one tracker must be enabled: it cannot be disabled");
  assert.equal(readFileSync(served.hostPath, "utf8"), before);
  assert.equal(existsSync(`${served.hostPath}.bak`), false, "no backup either: nothing was written");
  assert.equal(entryOf(view, "linear").controls.refused.disable, refused, "and the page was told the same sentence beforehand");
});

test("A11-163: Install of a plugin that takes a block another holds is the switch, asks to be confirmed, keeps the settings both declare and releases the plugin it leaves", async () => {
  const { served, view, base } = await opened();
  assert.match(await refusalOf(served, { action: "install", name: "local", base }), /^install local needs the person's confirmation first/);
  assert.equal(JSON.parse(readFileSync(served.hostPath, "utf8")).tickets.providers.exposure.provider, "tailscale", "nothing changed");
  assert.match(entryOf(view, "local").controls.confirm.install ?? "", /^Install local\? It replaces tailscale as the exposure: no setting is lost\.$/);
  assert.match(await saidBy(served, { action: "install", name: "local", base, confirmed: true }), /^switched the exposure from tailscale to local, keeping port/);
  const block = JSON.parse(readFileSync(served.hostPath, "utf8")).tickets.providers.exposure;
  assert.deepEqual([block.provider, block.enabled, block.port], ["local", true, 5000]);
  assert.deepEqual(served.released, ["tailscale"]);
});

test("A11-163: Uninstall is confirmed first, then removes the block so the concern takes its default", async () => {
  const { served, view, base } = await opened();
  assert.match(await refusalOf(served, { action: "uninstall", name: "tailscale", base }), /needs the person's confirmation first/);
  assert.match(entryOf(view, "tailscale").controls.confirm.uninstall ?? "", /^Uninstall tailscale\? Its block is removed, with its settings/);
  assert.match(await saidBy(served, { action: "uninstall", name: "tailscale", base, confirmed: true }), /^uninstalled tailscale: the exposure falls back to its default, local/);
  assert.equal("exposure" in JSON.parse(readFileSync(served.hostPath, "utf8")).tickets.providers, false);
  assert.equal(entryOf(await readPlugins(served), "tailscale").state, "not installed");
});

test("A11-163: an action sent for a file that changed since the page read it is refused, and nothing is written or released", async () => {
  const { served, base } = await opened();
  writeFileSync(served.hostPath, served.text({ ...FRESH_BLOCKS, exposure: { provider: "tailscale", port: 5001 } }));
  const changed = readFileSync(served.hostPath, "utf8");
  assert.equal(await refusalOf(served, { action: "disable", name: "tailscale", base }), "the file changed since you looked: read it again");
  assert.equal(readFileSync(served.hostPath, "utf8"), changed);
  assert.deepEqual(served.released, [], "the plugin was not released for a change that was refused");
});

test("A11-163: an action is refused by name when its words are wrong: an unknown action, a plugin that does not exist, a missing base", async () => {
  const { served, base } = await opened();
  const answer = (body: Record<string, unknown>) => actOn<{ error: string }>(served, body);
  assert.match((await answer({ action: "delete", name: "linear", base }))[1].error, /^action must be one of install, enable, disable, uninstall/);
  assert.match((await answer({ action: "enable", name: "nope", base }))[1].error, /^no plugin is named nope/);
  assert.match((await answer({ action: "enable", name: "tailscale" }))[1].error, /^base must be the hash of the file as you read it/);
  assert.match((await answer({ action: "install", name: "fake-exposure", base }))[1].error, /fake-exposure is an in-memory exposure for core's tests/);
});

test("A11-163: a host file the reader refuses is said in the plugins' answer, which then shows the defaults and carries no settings of the messaging key", async () => {
  const served = pluginsBoard(FRESH_BLOCKS);
  writeFileSync(served.hostPath, JSON.stringify({ clones: {}, tickets: { providers: { tracker: { provider: "jira" } } } }));
  const refusing = await readPlugins(served);
  assert.match(refusing.note ?? "", /^the host file is refused, so the plugins are shown as their defaults: /);
  const pasted = board(4747, {}, { hostPath: served.hostPath, plugins: { ...served.plugins, messaging: { state: async () => ({ provider: "telegram", enabled: true, settings: { pasted: "123:SECRET-TOKEN" } }), checks: async () => [] } } });
  const [, answer] = await pasted.api("GET", "/api/plugins", {}) as [number, PluginsView];
  assert.doesNotMatch(JSON.stringify(answer), /SECRET-TOKEN/, "a key pasted into the messaging key is never sent to the page");
});

test("A11-167: the queue is sent to the page without the copies of the ticket's text the board keeps to tell a change by, and with the change it shows", async () => {
  const served = board();
  await served.api("GET", "/api/tickets", {});
  await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" });
  const read = { updatedAt: "2026-10-21T09:00:00.000Z", hash: "0".repeat(64), description: "The ticket as it was.", readAt: 1 };
  const change = { at: 5, from: "The ticket as it was.", to: "The ticket now." };
  served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((e) => ({ ...e, briefedAgainst: read, plannedAgainst: { ...read, files: [], named: [] }, ticketChange: change })) });
  const [, queue] = await served.api("GET", "/api/queue", {}) as [number, { entries: Record<string, unknown>[] }];
  assert.deepEqual([queue.entries[0].briefedAgainst, queue.entries[0].plannedAgainst], [undefined, undefined]);
  assert.deepEqual(queue.entries[0].ticketChange, change, "the page draws What changed from the change");
  assert.ok(served.store.get().entries[0].briefedAgainst !== undefined, "the board's own copy is kept");
  const more = [change, { ...change, at: 6, to: "The ticket later." }];
  served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((e) => ({ ...e, ticketChanges: more, talkFrom: { ...e, briefedAgainst: read } })) });
  const [, again] = await served.api("GET", "/api/queue", {}) as [number, { entries: { ticketChanges: unknown[]; talkFrom: Record<string, unknown> }[] }];
  assert.deepEqual(again.entries[0].ticketChanges, [more[1]], "only the latest change is drawn");
  assert.equal(again.entries[0].talkFrom.briefedAgainst, undefined, "and a talk session's copy of the run it replaced is sent as that run is");
});

test("A11-261: /api/queue sends each run's CI as figures and where the ticket stands against its budget, and not the workflow runs the board keeps them from", async () => {
  const served = board(4747, { ciBudgetMinutes: 100 });
  await served.api("GET", "/api/tickets", {});
  await served.api("POST", "/api/queue", { keys: ["NBF-1"], model: "sonnet", effort: "high" });
  const job = (labels: string[], minutes: number) => ({ labels, startedAt: "2026-10-25T10:00:00Z", completedAt: new Date(Date.parse("2026-10-25T10:00:00Z") + minutes * 60_000).toISOString() });
  const run = (id: number, jobs: ReturnType<typeof job>[]) => ({ id, headSha: `head-${id}`, createdAt: "2026-10-25T10:00:00Z", status: "completed" as const, jobs });
  const ciSpend = { "NBF-1": { readAt: 1, runs: { 1: run(1, [job(["macos-14"], 6)]), 2: run(2, [job(["ubuntu-latest"], 5), job(["windows-latest"], 10)]) } } };
  served.store.set({ ...served.store.get(), ciSpend, entries: served.store.get().entries.map((entry) => ({ ...entry, ciSince: 0 })) });
  const [, queue] = await served.api("GET", "/api/queue", {}) as [number, { ciSpend?: unknown; entries: { ci?: unknown }[] }];
  assert.deepEqual(queue.entries[0]!.ci, { run: { pushes: 2, jobs: 3, weighted: 85 }, ticket: { pushes: 2, jobs: 3, weighted: 85 }, budget: 100, state: "ok" }, "60 for six macOS minutes, 20 for ten Windows ones, and 5 for the Linux ones");
  assert.equal(queue.ciSpend, undefined, "the workflow runs stay on the board");
  assert.ok(served.store.get().ciSpend !== undefined, "and the board keeps them");
  served.store.set({ ...served.store.get(), ciSpend: { "NBF-1": { ...ciSpend["NBF-1"], runs: { ...ciSpend["NBF-1"].runs, 3: run(3, [job(["macos-14"], 12)]) } } } });
  const [, over] = await served.api("GET", "/api/queue", {}) as [number, { entries: { ci?: { state: string } }[] }];
  assert.equal(over.entries[0]!.ci?.state, "held", "205 weighted minutes of a budget of 100");
});

/** The sweeps `startFeedbackSweeps` schedules over an idle pool and the board's own sweeps `board`, in order. */
function scheduledWith(board: Parameters<typeof startFeedbackSweeps>[2]): { run: () => void; ms: number }[] {
  const pool = { watchFeedback: () => {}, releaseReviewers: () => {}, retargetStacked: () => {}, rebaseStacked: async () => {}, reviewNewHeads: () => {} };
  const scheduled: { run: () => void; ms: number }[] = [];
  startFeedbackSweeps(pool, (run, ms) => { scheduled.push({ run, ms }); }, board);
  return scheduled;
}

/** What the server writes to stderr while a scheduled sweep runs and settles. */
async function saidWhileRunning(run: () => void): Promise<string[]> {
  const stderr = process.stderr.write;
  const said: string[] = [];
  process.stderr.write = ((line: string) => { said.push(line); return true; }) as typeof process.stderr.write;
  try {
    run();
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.stderr.write = stderr;
  }
  return said;
}

test("A11-255: the dependency sweep is scheduled on the feedback cadence beside the others, and a failure of it is said when it settles, without stopping the rest", async () => {
  assert.equal(scheduledWith({}).length, 5, "without the board's sweep there are five, as before");
  const calls: string[] = [];
  const scheduled = scheduledWith({ dependencyUpdates: () => { calls.push("dependencyUpdates"); return Promise.reject(new Error("the code host is down")); } });
  assert.deepEqual(scheduled.map(({ ms }) => ms), Array(6).fill(FEEDBACK_MS));
  const said = await saidWhileRunning(scheduled[5]!.run);
  assert.deepEqual(calls, ["dependencyUpdates"]);
  assert.deepEqual(said, ["ticket:serve: the dependency updates could not be turned into tickets: the code host is down\n"]);
});

test("A11-255: the board's dependency sweep asks the writer for a major, records it beside the queue, and queues the ticket the run made with the saved choice", async () => {
  const host = createFakeCodeHost();
  host.seedPull("o/r", 9, { body: "https://github.com/x/y/releases/tag/v2.0.0", dependency: { title: "deps: bump @x/y from 1.4.0 to 2.0.0", headRefName: "dependabot/npm_and_yarn/x/y-2.0.0", author: DEPENDENCY_PULL_AUTHOR } });
  const deps = { codeHost: host, repositories: () => ["o/r"] };
  const served = board(4747, WRITER, deps, creating());
  served.store.set({ ...served.store.get(), paused: false });
  const tracker = creating();
  const epicInA11: TicketSource = { ...tracker, read: async (key) => (key === "A11-251" ? { ...ticket(key), team: "A11" } as Ticket : tracker.read(key)) };
  const sweep = dependencyUpdatesOf(served, { settings: served.settings, source: epicInA11, key: KEY, queuePath: join(served.dir, "queue.json"), choicePath: join(served.dir, "choice.json"), now: () => 7, ...deps });
  await sweep();
  await sweep();
  const [, writing] = await served.api("GET", "/api/writer", {}) as [number, any];
  assert.equal(writing.runs.length, 1, "one request, however often it is swept");
  assert.equal(writing.runs[0].team, "A11", "the request carries the epic's team (A11-267)");
  assert.equal(JSON.parse(readFileSync(join(served.dir, "dependency-tickets.json"), "utf8")).tickets["o/r:@x/y@2"].state, "requested");
  served.store.set({ ...served.store.get(), writers: served.store.get().writers!.map((run) => ({ ...run, phase: "finished" as const, finishedAt: 4, tickets: [{ key: "NBF-101", url: null, inPick: true }] })) });
  await served.api("POST", "/api/choice", { model: "sonnet", effort: "low" });
  await sweep();
  const [, queue] = await served.api("GET", "/api/queue", {}) as [number, any];
  assert.deepEqual(queue.entries.map((entry: any) => [entry.ticket.key, entry.model, entry.effort]), [["NBF-101", "sonnet", "low"]], "queued like one a person adds, on the saved choice");
});

test("A11-347: the idle-blocker sweep is scheduled on the feedback cadence beside the others, and a failure of it is said when it settles, without stopping the rest", async () => {
  assert.equal(scheduledWith({}).length, 5, "without the board's sweep there are five, as before");
  const calls: string[] = [];
  const scheduled = scheduledWith({ idleBlockers: () => { calls.push("idleBlockers"); return Promise.reject(new Error("the tracker is down")); } });
  assert.deepEqual(scheduled.map(({ ms }) => ms), Array(6).fill(FEEDBACK_MS), "on the feedback cadence, a sweep of its own");
  const said = await saidWhileRunning(scheduled[5]!.run);
  assert.deepEqual(calls, ["idleBlockers"]);
  assert.deepEqual(said, ["ticket:serve: the tickets that hold queued runs back with no run could not be completed or queued: the tracker is down\n"]);
});

test("A11-432: the daily retro is scheduled on the feedback cadence beside the others, and a failure of it is said when it settles, without stopping the rest", async () => {
  const scheduled = scheduledWith({ idleBlockers: () => {}, retro: () => Promise.reject(new Error("the outcome log is not JSON")) });
  assert.deepEqual(scheduled.map(({ ms }) => ms), Array(7).fill(FEEDBACK_MS), "on the feedback cadence, a sweep of its own");
  const said = await saidWhileRunning(scheduled[6]!.run);
  assert.deepEqual(said, ["ticket:serve: the daily retro could not write the lessons: the outcome log is not JSON\n"]);
});

test("A11-555: the operator run is scheduled on the feedback cadence after the retro, and a failure of it is said when it settles, without stopping the rest", async () => {
  const scheduled = scheduledWith({ idleBlockers: () => {}, retro: () => {}, operator: () => Promise.reject(new Error("operator-runs.json is not the operator's ledger")) });
  assert.deepEqual(scheduled.map(({ ms }) => ms), Array(8).fill(FEEDBACK_MS), "a sweep of its own on the feedback cadence");
  const said = await saidWhileRunning(scheduled[7]!.run);
  assert.deepEqual(said, ["ticket:serve: the operator run could not read the board or its ledger: operator-runs.json is not the operator's ledger\n"]);
});

test("A11-432: the board's retro sweep does nothing while tickets.lessons is off: no model is asked and no lessons are written", async () => {
  const served = board(4747, { lessons: false });
  await retroOf(served, { settings: served.settings, now: () => 7 } as BoardDeps)();
  assert.equal(existsSync(join(served.settings.stateDir, "tickets", "lessons")), false);
  assert.equal(existsSync(join(served.settings.stateDir, "tickets", "lessons-retro.json")), false);
});

test("A11-347: the board's idle-blocker sweep queues a ticket this instance claimed, on the saved choice, and wakes the pool; the same ticket claimed by nobody is left", async () => {
  const tracker = createFakeTracker([inProgress("NBF-9"), ticket("NBF-2")]);
  const served = board(4747, {}, {}, tracker);
  tracker.setClaimant("NBF-9", claimantOf(served.settings));
  served.queueTickets([ticket("NBF-2")], { model: "sonnet", effort: "high" }, { plan: false });
  served.store.set({ ...served.store.get(), entries: served.store.get().entries.map((e) => ({ ...e, blockers: [{ key: "NBF-9", state: "started", status: "In Progress", pulls: {} }] })) });
  await served.api("POST", "/api/choice", { model: "sonnet", effort: "low" });
  const sweep = idleBlockersOf(served, { settings: served.settings, source: tracker, key: KEY, queuePath: join(served.dir, "queue.json"), choicePath: join(served.dir, "choice.json"), codeHost: createFakeCodeHost(), now: () => 7 } as BoardDeps);
  served.ticks.length = 0;
  tracker.setClaimant("NBF-9", undefined);
  await sweep();
  assert.equal(served.store.get().entries.some((e) => e.ticket.key === "NBF-9"), false, "nobody claimed it: a person is on it");
  tracker.setClaimant("NBF-9", claimantOf(served.settings));
  await sweep();
  await sweep();
  const queued = served.store.get().entries.filter((e) => e.ticket.key === "NBF-9");
  assert.deepEqual(queued.map((e) => [e.phase, e.model, e.effort]), [["queued", "sonnet", "low"]], "queued once, on the saved choice");
  assert.ok(served.ticks.includes("tick"), "and the pool is woken");
});

test("A11-306: the first review of a green head is its own sweep, on a minute, beside the others on the feedback cadence", () => {
  const calls: string[] = [];
  const pool = { watchFeedback: () => {}, releaseReviewers: () => {}, retargetStacked: () => {}, rebaseStacked: async () => {}, reviewNewHeads: () => { calls.push("reviewNewHeads"); }, startGreenReviewers: () => { calls.push("startGreenReviewers"); } };
  const scheduled: { run: () => void; ms: number }[] = [];
  startFeedbackSweeps(pool, (run, ms) => { scheduled.push({ run, ms }); });
  assert.deepEqual(scheduled.map(({ ms }) => ms), [FEEDBACK_MS, FEEDBACK_MS, FEEDBACK_MS, FEEDBACK_MS, FEEDBACK_MS, REVIEW_START_MS], "the full look at reviewers stays on the feedback cadence; the green heads' is the sixth");
  assert.ok(REVIEW_START_MS <= 60_000, "a green head is looked at at least once a minute, so a reviewer starts well within 2 minutes of the checks going green");
  scheduled[5].run();
  assert.deepEqual(calls, ["startGreenReviewers"], "and the sixth is the pool's startGreenReviewers, not reviewNewHeads");
});

test("A11-559: queueTickets marks a run queued with an origin as queued by the board for that reason, and one queued without as a person's", () => {
  const ticketBoard = board();
  ticketBoard.queueTickets([ticket("NBF-1")], { model: "sonnet", effort: "high" }, { plan: true, origin: { by: "board", reason: "idle-fill" } });
  ticketBoard.queueTickets([ticket("NBF-2")], { model: "sonnet", effort: "high" }, { plan: true });
  const queued = (key: string) => logOf(ticketBoard.store.get(), key).find((event) => event.kind === "queued");
  assert.deepEqual(queued("NBF-1"), { at: 7, kind: "queued", model: "sonnet", effort: "high", planFirst: false, by: "board", reason: "idle-fill" });
  assert.deepEqual(queued("NBF-2"), { at: 7, kind: "queued", model: "sonnet", effort: "high", planFirst: false });
});

test("A11-559: queueTickets with an origin leaves the origin off a ticket that was already on the board", () => {
  const ticketBoard = board();
  ticketBoard.queueTickets([ticket("NBF-1")], { model: "opus", effort: "medium" }, { plan: false });
  ticketBoard.queueTickets([ticket("NBF-1")], { model: "opus", effort: "medium" }, { plan: false, origin: { by: "board", reason: "idle-fill" } });
  assert.deepEqual(logOf(ticketBoard.store.get(), "NBF-1").filter((event) => event.kind === "queued").map((event) => (event as { by?: string }).by), [undefined]);
});

test("A11-559: the idle fill is scheduled on the feedback cadence beside the others, and a failure of it is said when it settles", async () => {
  const scheduled = scheduledWith({ idleFill: () => Promise.reject(new Error("the ledger is not JSON")) });
  assert.deepEqual(scheduled.map(({ ms }) => ms), Array(6).fill(FEEDBACK_MS));
  const said = await saidWhileRunning(scheduled[5]!.run);
  assert.deepEqual(said, ["ticket:serve: the idle slots could not be filled from the ready backlog: the ledger is not JSON\n"]);
});

test("A11-559: /api/queue sends the idle fill's count of the day beside its cap, and says it is off when the setting is", async () => {
  const on = board();
  const [, queue] = await on.api("GET", "/api/queue", {}) as [number, any];
  assert.deepEqual(queue.idleFill, { on: true, count: 0, cap: 10 });
  writeFileSync(join(on.dir, "idle-fill.json"), JSON.stringify({ day: new Date().toISOString().slice(0, 10), keys: ["A11-1"] }));
  const off = board(4747, { idleFill: { enabled: false, perDay: 3 } });
  const [, offQueue] = await off.api("GET", "/api/queue", {}) as [number, any];
  assert.deepEqual(offQueue.idleFill, { on: false, count: 0, cap: 3 });
});
