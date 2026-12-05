// no-token: none -- the unrouted-wait sweep and the dependency sweep's writer path over the fake code host, an in-memory queue, a stub tracker and a temporary state directory
// A11-461: a wait on a person that names no escalation item fires `unrouted-human-wait`; its kind is filed once in the agent-org project, and a new case of a kind with an open ticket is a comment on it
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { createFakeCodeHost } from "../../plugins/fakes/code-host.ts";
import { emptyQueue, writerEnded } from "../queue.ts";
import type { Entry, Queue, RunChoice } from "../queue/queue-entries-and-outcomes.ts";
import type { TicketSettings } from "../settings.ts";
import type { Ticket } from "../source.ts";
import { boardDependencySweep, DEPENDENCY_TICKETS_FILE } from "../dependency-updates/board.ts";
import { loadState } from "../dependency-updates/filed.ts";
import { DEPENDENCY_EPIC } from "../dependency-updates/ticket-request.ts";
import { unroutedWaitSweep } from "./sweep.ts";
import { loadWaitsState, unroutedWaitsRoute, waitsPathOf } from "./state.ts";

const MIN = 60_000;
/** A little more than the thirty minutes a wait may last. */
const FIRES_AFTER_MS = 31 * MIN;
const PULL = "https://github.com/a11ign/agent-org/pull/2086";

/** A finished run whose reviewer's verdict is not on its pull request: the board records no time for it, so the sweep's first sight is its clock. */
const unposted = (key: string, why = "verdict not posted: the reviewer ended without writing a verdict file"): Entry =>
  ({ ticket: { key }, phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "agent-org", url: PULL }] }, verdictNotPosted: why }) as unknown as Entry;

function board() {
  const stateDir = tmpDir("unrouted-waits-");
  mkdirSync(join(stateDir, "tickets"), { recursive: true });
  const queuePath = join(stateDir, "tickets", "queue.json");
  let queue: Queue = { ...emptyQueue(2), paused: false, entries: [] };
  const store = { get: () => queue, set: (next: Queue) => { queue = next; } };
  const clock = { at: 1_700_000_000_000 };
  const tracker = { over: new Set<string>(), comments: [] as { key: string; body: string }[], unreadable: false };
  const source = {
    read: async (key: string): Promise<Ticket | null> => {
      if (tracker.unreadable && key !== DEPENDENCY_EPIC) throw new Error("the tracker is down");
      return key === DEPENDENCY_EPIC ? ({ key, title: "Dependencies", team: "A11" } as Ticket) : ({ key, title: key, statusType: tracker.over.has(key) ? "completed" : "started" } as Ticket);
    },
    comment: async (key: string, body: string) => void tracker.comments.push({ key, body }),
  };
  const queued: string[][] = [];
  const logs: string[] = [];
  const waits = unroutedWaitSweep({
    store, source, statePath: waitsPathOf(queuePath), dependencyPath: join(stateDir, "tickets", DEPENDENCY_TICKETS_FILE), unanswered: () => [], now: () => clock.at, log: (line) => void logs.push(line),
  });
  const dependency = boardDependencySweep({
    settings: { clones: {}, stateDir, writer: { model: "opus", effort: "high" } } as unknown as TicketSettings, source: source as never, codeHost: createFakeCodeHost("fake-worker"), store, queuePath, repositories: () => [],
    choice: () => ({ model: "sonnet", effort: "medium" }), queueTickets: (tickets: readonly Ticket[], _choice: RunChoice) => void queued.push(tickets.map(({ key }) => key)), wake: () => {}, now: () => clock.at, moreRequests: waits.requests,
  });
  /** One tick of the board: the wait sweep reads, then the dependency sweep asks the writer for what it found due. */
  const tick = async (): Promise<void> => { await waits.sweep(); await dependency(); };
  /** A kind that fired and was filed as `A11-700`, with the writer's run ended and the ticket queued. */
  const filed = async (): Promise<void> => {
    store.set({ ...store.get(), entries: [unposted("A11-10")] });
    await fire();
    store.set(writerEnded(store.get(), store.get().writers![0]!.id, { tickets: [{ key: "A11-700", url: "https://linear.app/x/A11-700", inPick: true }] }, clock.at));
    await tick();
  };
  const finish = (n: number, key: string) => store.set(writerEnded(store.get(), store.get().writers![n]!.id, { tickets: [{ key, url: `https://linear.app/x/${key}`, inPick: true }] }, clock.at));
  /** The first sight of the cases, then 31 minutes, then two ticks: the wait fires and its kind is asked for once. */
  const fire = async (): Promise<void> => {
    await tick();
    clock.at += FIRES_AFTER_MS;
    await tick();
    await tick();
  };
  return { store, clock, tracker, queued, logs, tick, fire, filed, finish, queuePath, requests: () => store.get().writers ?? [], record: () => loadState(join(stateDir, "tickets", DEPENDENCY_TICKETS_FILE)).tickets };
}

test("A11-461: a wait fires the signal after more than thirty minutes, naming what waits, since when and why, and not before", async () => {
  const b = board();
  b.store.set({ ...b.store.get(), entries: [unposted("A11-10")] });
  await b.tick();
  b.clock.at += 30 * MIN;
  await b.tick();
  assert.deepEqual(unroutedWaitsRoute(b.queuePath, "GET", "/api/unrouted-waits")?.[1].firing, [], "thirty minutes exactly has not lasted more than thirty");
  assert.deepEqual(b.requests(), []);
  b.clock.at += MIN;
  await b.tick();
  const view = unroutedWaitsRoute(b.queuePath, "GET", "/api/unrouted-waits")?.[1];
  assert.equal(view?.signal, "unrouted-human-wait");
  assert.deepEqual(view?.firing.map(({ kind, ticket, what, why, since }) => ({ kind, ticket, what, why, since })),
    [{ kind: "verdict-not-posted", ticket: "A11-10", what: "the reviewer of A11-10's pull request", why: "verdict not posted: the reviewer ended without writing a verdict file", since: b.clock.at - 31 * MIN }]);
  assert.ok(b.logs.some((line) => line.includes("unrouted-human-wait") && line.includes("A11-10") && line.includes("ended without writing a verdict file")), "the board's log says it");
});

test("A11-461: a kind with no open ticket is filed once in the agent-org project with the Ticket mode label, and queued", async () => {
  const b = board();
  b.store.set({ ...b.store.get(), entries: [unposted("A11-10", "verdict not posted: `rm -rf` is the door's reply")] });
  await b.fire();
  assert.equal(b.requests().length, 1, "one request, however many ticks");
  const text = b.requests()[0]!.request;
  assert.match(text, /^unattended: file one ticket for a kind of wait on a person that nothing routes\./);
  assert.ok(text.includes("**Project:** `agent-org`") && text.includes("`Ticket mode` goal label"));
  assert.ok(text.includes("A11-10's pull request") && text.includes("waiting since"), "it describes the wait");
  assert.ok(!text.includes("`rm -rf`"), "the reviewer's own words are quoted as data, with no backtick of its own");
  assert.equal(b.record()["unrouted-wait:verdict-not-posted:1"]?.state, "requested");
  b.finish(0, "A11-700");
  await b.tick();
  assert.deepEqual(b.queued, [["A11-700"]], "the one ticket the writer made is queued");
});

test("A11-461: the same kind again while its ticket is open files no second ticket, and the open ticket gets a comment with the new case, once", async () => {
  const b = board();
  await b.filed();
  assert.equal(b.tracker.comments.length, 0, "the case the ticket was filed for is in its text, not told again");
  b.store.set({ ...b.store.get(), entries: [...b.store.get().entries, unposted("A11-20")] });
  await b.fire();
  assert.equal(b.requests().length, 1, "no second ticket is filed");
  assert.equal(b.tracker.comments.length, 1, "and the new case is told once, not at every tick");
  assert.equal(b.tracker.comments[0]!.key, "A11-700");
  assert.ok(b.tracker.comments[0]!.body.includes("A11-20's pull request") && !b.tracker.comments[0]!.body.includes("A11-10's pull request"));
});

test("A11-487: a closed kind's ticket whose only firing case it was already told of asks for no new ticket, and the case stays on the reading", async () => {
  const b = board();
  await b.filed();
  b.tracker.over.add("A11-700");
  await b.tick();
  await b.tick();
  assert.equal(b.requests().length, 1, "no second ticket for the case the closed ticket named");
  assert.equal(b.record()["unrouted-wait:verdict-not-posted:2"], undefined, "the next generation is not asked for");
  assert.deepEqual(unroutedWaitsRoute(b.queuePath, "GET", "/api/unrouted-waits")?.[1].firing.map(({ id }) => id), ["verdict-not-posted:A11-10"], "the case still shows on the signal's reading");
  assert.equal(b.logs.filter((line) => line.includes("A11-700 is closed") && line.includes("verdict-not-posted:A11-10")).length, 1, "and it is logged once");
  assert.equal(b.tracker.comments.length, 0, "a closed ticket is not commented on");
});

test("A11-487: the kind is filed again, as the next ticket naming only the new case, when a case the closed ticket was never told of fires", async () => {
  const b = board();
  await b.filed();
  b.tracker.over.add("A11-700");
  b.store.set({ ...b.store.get(), entries: [...b.store.get().entries, unposted("A11-20")] });
  await b.fire();
  assert.equal(b.requests().length, 2, "a second ticket, for the kind's next occurrence");
  assert.equal(b.record()["unrouted-wait:verdict-not-posted:2"]?.state, "requested");
  const text = b.requests()[1]!.request;
  assert.ok(text.includes("A11-20's pull request") && !text.includes("A11-10's pull request"), "it names only the case the closed ticket was never told of");
  assert.equal(b.tracker.comments.length, 0, "a closed ticket is not commented on");
  b.finish(1, "A11-701");
  await b.tick();
  await b.tick();
  assert.equal(b.tracker.comments.length, 0, "the new ticket is not told of the case the closed one already named");
});

test("A11-461: a ticket the tracker cannot read is neither commented on nor filed over", async () => {
  const b = board();
  await b.filed();
  b.tracker.unreadable = true;
  b.store.set({ ...b.store.get(), entries: [...b.store.get().entries, unposted("A11-20")] });
  await b.tick();
  b.clock.at += 31 * MIN;
  await b.tick();
  assert.deepEqual([b.requests().length, b.tracker.comments.length], [1, 0]);
  b.tracker.unreadable = false;
  await b.tick();
  assert.equal(b.tracker.comments.length, 1, "the next tick that reads it comments");
});

test("A11-461: a wait that ends forgets its clock, so the same case later starts again", async () => {
  const b = board();
  b.store.set({ ...b.store.get(), entries: [unposted("A11-10")] });
  await b.tick();
  b.store.set({ ...b.store.get(), entries: [] });
  b.clock.at += 40 * MIN;
  await b.tick();
  assert.deepEqual(loadWaitsState(waitsPathOf(b.queuePath)).seen, {});
  b.store.set({ ...b.store.get(), entries: [unposted("A11-10")] });
  await b.tick();
  assert.deepEqual(loadWaitsState(waitsPathOf(b.queuePath)).firing, [], "a case that ended and came back has not lasted");
});

test("A11-461: a case that ended and came back while its kind's ticket is open is told to that ticket again", async () => {
  const b = board();
  await b.filed();
  const comments: number[] = [];
  for (const keys of [["A11-20"], [], ["A11-20"]]) {
    b.store.set({ ...b.store.get(), entries: keys.map((key) => unposted(key)) });
    await b.fire();
    comments.push(b.tracker.comments.length);
  }
  assert.deepEqual(comments, [1, 1, 2], "told once; nothing while it is gone; told again when the same case returns");
});
