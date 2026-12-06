// no-token: none -- the tracker is the in-memory fake, the queue is in memory and the state directory is temporary
// A11-366: a board-reliability ticket is watched on the figure it names once its fix is released, and reopened once, with the readings, and queued when the figure does not hold
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { createFakeTracker, fakeTicket } from "../../plugins/fakes/tracker.ts";
import type { HealthFigures } from "../health-figures.ts";
import { emptyQueue } from "../queue.ts";
import { enqueue, find, type Queue } from "../queue/queue-entries-and-outcomes.ts";
import { loadWatches, reliabilityWatchesPath } from "./store.ts";
import { HAND_FIX_AFTER_MS, syncReliabilityWatches } from "./sweep.ts";

const DESCRIPTION = "## Done-when\n\n### After merge (who runs it)\n\n* Figure: synchronous holds under 10 an hour, for 7d\n";
const LABELLED = { description: DESCRIPTION, labels: [{ name: "board-reliability", group: null }] };

const figures = (holds: number, linear = { calls: 100, failures: 0, failuresPer100: 0 }): HealthFigures => ({
  at: 0, uptimeMs: 0, loop: { lastMinute: { p50Ms: 1, p99Ms: 9 }, lastHour: { p50Ms: 1, p99Ms: 40 } }, syncHolds: { lastHour: holds, holdMs: 100 },
  calls: { linear, github: { calls: 0, failures: 0, failuresPer100: 0 }, herdr: { calls: 0, failures: 0, failuresPer100: 0 } },
  outsideCalls: linear,
  runs: { sinceLastStartMs: null, startable: 0, freeSlots: 3, starting: 0, oldestStartingMs: null, holding: null }, fill: { sinceLastCompletedMs: null, lastEarlyReturn: null, held: [] },
});

/** Enrol A11-900, finish its run and close it, read once under the figure, then serve a breach and sweep. */
async function breachAfterClose(harness: ReturnType<typeof world>): Promise<void> {
  await harness.sweep();
  await closeAndRead(harness);
  harness.serve(figures(23));
  harness.advance(60_000);
  await harness.sweep();
}

/** A sweep over a temporary state directory, the fake tracker and a queue holding `keys`' tickets; `serve` sets the figures `/api/health` serves, and `advance` moves the clock. */
function world(keys: readonly string[] = ["A11-900"], over: Parameters<typeof fakeTicket>[1] = LABELLED) {
  const stateDir = tmpDir("reliability-sweep-");
  const tracker = createFakeTracker(keys.map((key) => fakeTicket(key, { status: "In Progress", statusType: "started", ...over })));
  const clock = { at: 1_000_000 };
  const served: { figures: HealthFigures | null } = { figures: figures(0) };
  let queue: Queue = enqueue(emptyQueue(3), keys.map((key) => tracker.ticketOf(key)!), { model: "sonnet", effort: "high" }, 0);
  const store = { get: () => queue, set: (next: Queue) => { queue = next; } };
  const ctx = { settings: { stateDir, workingState: "In Progress" }, readMs: 50, store, source: tracker, now: () => clock.at, hook: { bin: "/tool/src/bin.ts" },
    deps: { healthFigures: () => served.figures, runChoice: () => ({ model: "opus", effort: "max" }) } } as never;
  const path = reliabilityWatchesPath(stateDir);
  /** The run of `key` ended, as the fix's run did before its ticket was closed. */
  const finishRun = (key: string) => store.set({ ...queue, entries: queue.entries.map((entry) => (entry.ticket.key === key ? { ...entry, phase: "finished" as const } : entry)) });
  const replaceStateTypes = (replacement: (original: NonNullable<typeof tracker.stateTypes>) => typeof tracker.stateTypes): void => {
    (tracker as { stateTypes: unknown }).stateTypes = replacement(tracker.stateTypes!);
  };
  return {
    tracker, ctx, path, finishRun, store, replaceStateTypes, sweep: () => syncReliabilityWatches(ctx), queue: () => queue, watch: (key = keys[0]) => loadWatches(path).watches[key],
    now: () => clock.at,
    advance: (ms: number): void => { clock.at += ms; },
    serve: (next: HealthFigures | null): void => { served.figures = next; },
  };
}

/** Finish `key`'s run, close it as a person would, and sweep a minute later: the first reading of its window. */
async function closeAndRead(harness: ReturnType<typeof world>, key = "A11-900"): Promise<void> {
  harness.finishRun(key);
  harness.tracker.completeAs(key, "person");
  harness.advance(60_000);
  await harness.sweep();
}

test("a ticket whose figure breaches after release is reopened once, with the readings, and queued on the default model", async () => {
  const harness = world();
  await harness.sweep();
  assert.equal(harness.watch().state, "open", "enrolled from the queue, not closed yet");
  await closeAndRead(harness);
  assert.deepEqual([harness.watch().state, harness.watch().began, harness.watch().reads], ["watching", 1_060_000, 1], "the first reading of the window is under 10");
  harness.serve(figures(23));
  harness.advance(60_000);
  await harness.sweep();

  assert.equal(harness.tracker.ticketOf("A11-900")?.status, "In Progress", "moved out of Done, into the working state");
  assert.deepEqual([harness.watch().state, harness.watch().reopens, harness.watch().commented, harness.watch().queued], ["reopened", 1, true, true]);
  assert.equal(harness.tracker.comments.length, 1);
  const { text } = harness.tracker.comments[0]!;
  assert.match(text, /^agent-org reopened this ticket/);
  assert.match(text, /Figure: synchronous holds under 10 an hour, for 7d\./);
  assert.match(text, /Reading: synchronous holds 23 an hour at 1970-01-01T00:18:40.000Z/);
  assert.match(text, /- synchronous holds 23 an hour\n/);
  assert.match(text, /- loop lag p99 40 ms\n/);
  const entry = find(harness.queue(), "A11-900");
  assert.deepEqual([entry?.phase, entry?.model, entry?.effort], ["queued", "opus", "max"], "queued on the saved default model and effort");

  harness.advance(60_000);
  await harness.sweep();
  await harness.sweep();
  assert.deepEqual([harness.tracker.comments.length, harness.watch().reopens, harness.queue().entries.filter(({ ticket }) => ticket.key === "A11-900").length], [1, 1, 1], "not reopened, commented or queued a second time");
});

test("a tracker that cannot comment leaves the readings owed: the ticket is reopened and queued, but never recorded as commented", async () => {
  const harness = world();
  (harness.ctx as { source: unknown }).source = { ...harness.tracker, comment: undefined };
  await breachAfterClose(harness);
  await harness.sweep();

  assert.deepEqual([harness.watch().state, harness.watch().reopens, harness.watch().commented, harness.watch().queued], ["reopened", 1, false, true]);
  assert.equal(harness.tracker.comments.length, 0);
  assert.equal(find(harness.queue(), "A11-900")?.phase, "queued");
});

/** Records, in `key`'s run log, a pull request of the repository merged at `at`: what `merge(at)` does for each fix. */
const mergeRecorder = (w: ReturnType<typeof world>, key: string) => (at: number): void =>
  w.store.set({ ...w.queue(), runLog: { ...w.queue().runLog, [key]: [...(w.queue().runLog?.[key] ?? []), { kind: "merged", url: "https://github.com/a11ign/agent-org/pull/1", at }] } });

test("a ticket the board reopened is watched again only from a release installed after its second fix merged, not from the first fix's files", async () => {
  const harness = world();
  const tool = toolFolder("1.0.0");
  (harness.ctx as { hook: { bin: string } }).hook = { bin: join(tool.root, "src", "bin.ts") };
  const merge = mergeRecorder(harness, "A11-900");
  merge(1);
  await breachAfterClose(harness);
  await harness.sweep();
  assert.deepEqual([harness.watch().reopens, harness.watch().commented, harness.watch().queued], [1, true, true], "reopened once, with its readings, and queued");

  harness.serve(figures(0));
  merge(harness.now() + 1);
  harness.advance(60_000);
  await closeAndRead(harness);
  assert.deepEqual([harness.watch().state, harness.watch().began, harness.watch().releaseAtFix], ["watching", undefined, "1.0.0"], "the release that ran when the second fix merged does not carry it");

  tool.release("1.0.1");
  harness.advance(60_000);
  await harness.sweep();
  assert.equal(harness.watch().began, harness.now(), "the window begins once a later release is installed");
});

test("a backfilled ticket the board reopened is watched again only from a release installed after its second fix merged (A11-345)", async () => {
  const harness = world(["A11-345"], {});
  const tool = toolFolder("1.0.0", "A11-345");
  (harness.ctx as { hook: { bin: string } }).hook = { bin: join(tool.root, "src", "bin.ts") };
  const merge = mergeRecorder(harness, "A11-345");
  const outage = figures(0, { calls: 133, failures: 11, failuresPer100: 8.3 });
  const closeFix = () => closeAndRead(harness, "A11-345");
  const watch = () => harness.watch("A11-345");
  await harness.sweep();
  harness.serve(outage);
  await closeFix();
  assert.deepEqual([watch().reopens, watch().queued], [1, true], "the first window began at its close, as the board's table of closed tickets does, and breached");

  merge(harness.now() + 1);
  await closeFix();
  assert.deepEqual([watch().state, watch().began, watch().releaseAtFix], ["watching", undefined, "1.0.0"], "closed again, but the release that ran when the second fix merged does not carry it, and its hour of failures is no reading of it");

  tool.release("1.0.1");
  harness.serve(figures(0));
  harness.advance(60_000);
  await harness.sweep();
  assert.equal(watch().began, harness.now(), "the window begins once a later release is installed");
});

test("a reopened ticket closed with no fix merged on its run log is watched from the next release after the close, not left unwatched for ever (A11-345)", async () => {
  const harness = world(["A11-345"], {});
  const tool = toolFolder("1.0.0", "A11-345");
  (harness.ctx as { hook: { bin: string } }).hook = { bin: join(tool.root, "src", "bin.ts") };
  const watch = () => harness.watch("A11-345");
  await harness.sweep();
  harness.serve(figures(0, { calls: 133, failures: 11, failuresPer100: 8.3 }));
  await closeAndRead(harness, "A11-345");
  assert.equal(watch().reopens, 1, "reopened by the board once, as the first window's breach");

  harness.advance(2 * 60 * 60_000);
  await harness.sweep();
  assert.equal(watch().releaseAtFix, undefined, "still at work: no release is noted while the ticket is open");

  harness.serve(figures(0));
  await closeAndRead(harness, "A11-345");
  harness.advance(HAND_FIX_AFTER_MS - 2 * 60_000);
  await harness.sweep();
  assert.deepEqual([watch().began, watch().releaseAtFix], [undefined, undefined], "a merge may yet be recorded: the close is not taken for a fix by hand before the board has had time to see one");

  harness.advance(2 * 60_000);
  await harness.sweep();
  tool.release("1.0.1");
  harness.advance(60_000);
  await harness.sweep();
  assert.deepEqual([watch().state, watch().releaseAtFix, watch().began], ["watching", "1.0.0", harness.now()], "the close is taken for the fix, and the window begins once a release after it is installed");
});

async function takenForFix() {
  const closed = await closedAgainWithNoMerge();
  await sweepAfter(closed.harness, HAND_FIX_AFTER_MS);
  return closed;
}

/** Move the clock on by `ms` and sweep. */
async function sweepAfter(harness: ReturnType<typeof world>, ms: number): Promise<void> {
  harness.advance(ms);
  await harness.sweep();
}

/** A backfilled A11-345 the board reopened, closed again with no merge on its run log, and swept {@link HAND_FIX_AFTER_MS} after the close: its close is taken for the fix at release 1.0.0. */
async function closedAgainWithNoMerge() {
  const harness = world(["A11-345"], {});
  const tool = toolFolder("1.0.0", "A11-345");
  (harness.ctx as { hook: { bin: string } }).hook = { bin: join(tool.root, "src", "bin.ts") };
  await harness.sweep();
  harness.serve(figures(0, { calls: 133, failures: 11, failuresPer100: 8.3 }));
  await closeAndRead(harness, "A11-345");
  harness.serve(figures(0));
  await closeAndRead(harness, "A11-345");
  return { harness, tool, watch: () => harness.watch("A11-345") };
}

/** A tool folder installed from agent-org at `version`, holding the acceptance file of `key`'s branch, as a release that carries its first fix does. */
function toolFolder(version: string, key = "A11-900"): { root: string; release: (next: string) => void } {
  const root = tmpDir("reliability-tool-");
  const release = (next: string) => writeFileSync(join(root, "package.json"), JSON.stringify({ version: next, repository: "https://github.com/a11ign/agent-org" }));
  release(version);
  mkdirSync(join(root, ".acceptance"));
  writeFileSync(join(root, ".acceptance", `${key.toLowerCase()}-the-fix.md`), "");
  return { root, release };
}

test("a merge recorded after the close was taken for the fix is the fix: a release installed between the two does not begin the window (A11-345)", async () => {
  const { harness, tool, watch } = await takenForFix();
  assert.equal(watch().releaseAtFix, "1.0.0");
  tool.release("1.0.1");
  mergeRecorder(harness, "A11-345")(harness.now() - 1);
  await sweepAfter(harness, 60_000);
  assert.deepEqual([watch().releaseAtFix, watch().began], ["1.0.1", undefined], "the release that ran when the merge was seen does not carry it");
  tool.release("1.0.2");
  await sweepAfter(harness, 60_000);
  assert.equal(watch().began, harness.now());
});

test("a ticket put back to work after its close was taken for the fix forgets that release, and is not watched from the next close with no fix (A11-345)", async () => {
  const { harness, tool, watch } = await takenForFix();
  await harness.tracker.restoreState!("A11-345", { from: "In Progress", to: "Done" });
  await sweepAfter(harness, 60_000);
  assert.deepEqual([watch().state, watch().releaseAtFix], ["open", undefined], "at work again");
  tool.release("1.0.1");
  harness.tracker.completeAs("A11-345", "person");
  await sweepAfter(harness, 60_000);
  assert.deepEqual([watch().began, watch().releaseAtFix], [undefined, undefined], "closed again: the 1.0.1 release says nothing of this fix");
});

test("a tracker that cannot say whether the ticket is completed does not have its close taken for a fix (A11-345)", async () => {
  const { harness } = await closedAgainWithNoMerge();
  (harness.ctx as { source: unknown }).source = { ...harness.tracker, stateTypes: undefined };
  await sweepAfter(harness, HAND_FIX_AFTER_MS);
  assert.equal(harness.watch("A11-345").releaseAtFix, undefined);
});

test("a figure that holds is never reopened, and the window closes held", async () => {
  const harness = world();
  harness.tracker.completeAs("A11-900", "person");
  harness.serve(figures(9));
  await harness.sweep();
  harness.advance(7 * 86_400_000);
  await harness.sweep();
  assert.deepEqual([harness.watch().state, harness.tracker.ticketOf("A11-900")?.status, harness.tracker.comments.length], ["held", "Done", 0]);
});

test("the figure of the week before the fix is installed is no breach", async () => {
  const harness = world();
  harness.tracker.completeAs("A11-900", "person");
  harness.serve(figures(500));
  const merged = { ...harness.queue(), runLog: { "A11-900": [{ kind: "merged", url: "https://github.com/a11ign/agent-org/pull/1", at: 1 }] } } as unknown as Queue;
  (harness.ctx as { store: { set: (q: Queue) => void } }).store.set(merged);
  await harness.sweep();
  assert.deepEqual([harness.watch().state, harness.watch().began, harness.tracker.ticketOf("A11-900")?.status], ["watching", undefined, "Done"], "its pull request is in a repository whose release has had no time to install");
});

test("a ticket the person reopened is not reopened by the board, and is watched again at its next close", async () => {
  const harness = world();
  harness.tracker.completeAs("A11-900", "person");
  await harness.sweep();
  await harness.tracker.restoreState!("A11-900", { from: "In Progress", to: "Done" });
  harness.serve(figures(50));
  await harness.sweep();
  assert.deepEqual([harness.watch().state, harness.watch().reopens, harness.tracker.comments.length], ["open", 0, 0]);
  harness.tracker.completeAs("A11-900", "person");
  await harness.sweep();
  assert.equal(harness.watch().state, "reopened", "the second close, with the figure still over, is a breach of its own");
});

test("a ticket labelled board-reliability with no Figure line is listed with why, and is never reopened", async () => {
  const harness = world(["A11-901"], { description: "## Done-when\n\n* Merged.\n", labels: [{ name: "board-reliability", group: null }] });
  harness.tracker.completeAs("A11-901", "person");
  harness.serve(figures(500));
  await harness.sweep();
  assert.deepEqual([harness.watch("A11-901").spec, harness.watch("A11-901").why, harness.tracker.ticketOf("A11-901")?.status], [null, "its Done-when has no `Figure:` line", "Done"]);
});

test("a ticket without the label is not watched", async () => {
  const harness = world(["A11-902"], { description: DESCRIPTION, labels: [] });
  await harness.sweep();
  assert.equal(harness.watch("A11-902"), undefined);
});

test("A11-282 and A11-345 get their figures backwards: each is reopened now when its figure is already over", async () => {
  const harness = world(["A11-282", "A11-345"], { description: "No figure here.", labels: [] });
  harness.tracker.completeAs("A11-282", "person");
  harness.tracker.completeAs("A11-345", "person");
  harness.serve(figures(755, { calls: 300, failures: 30, failuresPer100: 10 }));
  await harness.sweep();
  assert.deepEqual(["A11-282", "A11-345"].map((key) => [harness.watch(key).state, harness.tracker.ticketOf(key)?.status]), [["reopened", "In Progress"], ["reopened", "In Progress"]]);
  assert.deepEqual(harness.tracker.comments.map(({ key }) => key).sort(), ["A11-282", "A11-345"]);
});

test("A11-345's failure rate over fewer than 20 calls reads nothing, so it is neither a breach nor a hold", async () => {
  const harness = world(["A11-345"], { description: "", labels: [] });
  harness.tracker.completeAs("A11-345", "person");
  harness.serve(figures(0, { calls: 3, failures: 3, failuresPer100: 100 }));
  await harness.sweep();
  harness.advance(8 * 86_400_000);
  await harness.sweep();
  assert.deepEqual([harness.watch("A11-345").state, harness.watch("A11-345").reads, harness.tracker.ticketOf("A11-345")?.status], ["watching", 0, "Done"]);
});

test("a board that serves no figures reads nothing; a tracker that refuses the reopen is tried again at the next refresh", async () => {
  const harness = world();
  harness.tracker.completeAs("A11-900", "person");
  harness.serve(null);
  await harness.sweep();
  assert.deepEqual([harness.watch().state, harness.watch().reads], ["watching", 0]);
  harness.serve(figures(40));
  const restore = harness.tracker.restoreState!;
  (harness.tracker as { restoreState: unknown }).restoreState = async () => { throw new Error("Linear is down"); };
  await harness.sweep();
  assert.deepEqual([harness.watch().state, harness.tracker.ticketOf("A11-900")?.status], ["breached", "Done"]);
  (harness.tracker as { restoreState: unknown }).restoreState = restore;
  await harness.sweep();
  assert.deepEqual([harness.watch().state, harness.watch().reopens, harness.tracker.ticketOf("A11-900")?.status], ["reopened", 1, "In Progress"]);
});

test("two refreshes that overlap reopen a breached ticket once", async () => {
  const harness = world();
  harness.finishRun("A11-900");
  harness.tracker.completeAs("A11-900", "person");
  harness.serve(figures(40));
  await Promise.all([harness.sweep(), harness.sweep()]);
  assert.deepEqual([harness.watch().reopens, harness.tracker.comments.length], [1, 1]);
});

test("a pool given no source of the figures watches nothing and asks the tracker nothing", async () => {
  const harness = world();
  (harness.ctx as { deps: object }).deps = {};
  harness.tracker.calls.length = 0;
  await harness.sweep();
  assert.deepEqual([harness.watch(), harness.tracker.calls], [undefined, []]);
});

test("a held watch is not asked of the tracker, and is dropped 30 days after its last reading", async () => {
  const harness = world();
  harness.serve(figures(1));
  harness.tracker.completeAs("A11-900", "person");
  await harness.sweep();
  harness.advance(7 * 86_400_000);
  await harness.sweep();
  assert.equal(harness.watch().state, "held");
  harness.tracker.calls.length = 0;
  let asked: readonly string[] = [];
  harness.replaceStateTypes((original) => async (keys) => { asked = keys; return original(keys); });
  harness.advance(60_000);
  await harness.sweep();
  assert.deepEqual(asked, ["A11-282", "A11-345"], "only the backfilled tickets, which are not held");
  harness.advance(30 * 86_400_000);
  await harness.sweep();
  assert.equal(harness.watch().state, "watching", "dropped, and enrolled afresh from the queue, where its ticket is still completed");
  assert.equal(harness.watch().reads, 1);
});

test("a tracker call that never answers ends the sweep as a failure of its step, and the next sweep goes on", async () => {
  const harness = world();
  harness.tracker.completeAs("A11-900", "person");
  const original = harness.tracker.stateTypes!;
  harness.replaceStateTypes(() => () => new Promise(() => undefined));
  await harness.sweep();
  assert.equal(harness.watch().state, "open", "the states could not be read in time, so nothing moved");
  harness.replaceStateTypes(() => original);
  harness.advance(60_000);
  await harness.sweep();
  assert.equal(harness.watch().state, "watching");
});
