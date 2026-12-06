import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { attentionItems } from "../mcp/needs-attention.ts";
import { boardSignalsPath, loadSignals } from "./board-signals/store.ts";
import { poolFixture } from "./pool-fixture.ts";
import { UNREAD_WATCHES } from "./pool-unread-pulls.ts";
import type { PullFeedback } from "../plugins/contracts/code-host.ts";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 5, 10, 0, 0);
const TOOLCHAIN = "a11ign/toolchain";
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A finished run of NBF-1 whose one open pull request the host can be told not to answer for, and a watch of its feedback every 5 minutes. */
function finishedRun() {
  const clock = { ms: T0 };
  const host = createFakeCodeHost();
  const { url } = host.seedPull(TOOLCHAIN, 60);
  const answer = host.readPullFeedback;
  const made = poolFixture({ now: () => clock.ms });
  const queue = made.store.get();
  made.store.set({ ...queue, entries: [{ ...queue.entries[0], phase: "finished", finishedAt: T0, outcome: { kind: "ready-pr", prs: [{ repo: TOOLCHAIN, url }] }, pullStates: { [url]: "open" } }] });
  const pool = made.restart({ codeHost: host });
  const unreadable = { on: true };
  host.readPullFeedback = async (...args: Parameters<typeof answer>): Promise<PullFeedback | null> => (unreadable.on ? null : answer(...args));
  const watch = async () => {
    clock.ms += 5 * MIN;
    await pool.watchFeedback();
    await flush();
  };
  const watches = async (count: number) => {
    for (let done = 0; done < count; done += 1) await watch();
  };
  const listed = () => attentionItems({ asks: [], queue: made.store.get(), health: null, signals: loadSignals(made.settings.stateDir) }, clock.ms).filter(({ kind }) => kind === "unread-pull");
  return { ...made, url, unreadable, watches, listed, clock };
}

test("A11-550: a recorded pull request unread for 7 watches running is one unread-pull item in needs_attention, 6 are none", async () => {
  const run = finishedRun();
  await run.watches(UNREAD_WATCHES - 1);
  assert.deepEqual(run.listed(), [], "6 watches are a hiccup of the host, not yet a signal");
  await run.watches(1);
  const [item, ...rest] = run.listed();
  assert.deepEqual(rest, [], "one item for the ticket");
  assert.equal(item.key, "NBF-1");
  assert.equal(item.reason, "NBF-1: a11ign/toolchain #60 could not be read for 7 watches running; the board cannot see its reviews or checks");
  assert.equal(item.since, T0 + 5 * MIN, "since the first watch that could not read it");
  assert.match(item.act, /^no board action: check the address in the run's record of opened pull requests and in its outcome; remove it if it is not the run's, then retry\(key: "NBF-1"\)$/);
  await run.watches(3);
  assert.equal(run.listed()[0].reason, "NBF-1: a11ign/toolchain #60 could not be read for 10 watches running; the board cannot see its reviews or checks", "the count goes on");
});

test("A11-550: a read in between resets the count, so seven unread watches that are not in a row are never listed", async () => {
  const run = finishedRun();
  await run.watches(UNREAD_WATCHES - 1);
  run.unreadable.on = false;
  await run.watches(1);
  run.unreadable.on = true;
  await run.watches(UNREAD_WATCHES - 1);
  assert.deepEqual(run.listed(), [], "the read in between started the count over");
  await run.watches(1);
  assert.equal(run.listed().length, 1, "and 7 in a row after it are listed");
});

test("A11-550: the signal is cleared by a read that works, and by a run that leaves finished", async () => {
  const read = finishedRun();
  await read.watches(UNREAD_WATCHES);
  assert.equal(read.listed().length, 1);
  read.unreadable.on = false;
  await read.watches(1);
  assert.deepEqual(read.listed(), [], "the host answers again: nothing is left to attend to");

  const moved = finishedRun();
  await moved.watches(UNREAD_WATCHES);
  assert.equal(moved.listed().length, 1);
  moved.store.set({ ...moved.store.get(), entries: moved.store.get().entries.map((entry) => ({ ...entry, phase: "queued" as const })) });
  await moved.watches(1);
  assert.deepEqual(moved.listed(), [], "a run that is not finished has no pull request to watch");
});

test("A11-550: a restart clears the count and the signal an earlier start left, and no file is written before a pull request is unread", async () => {
  const run = finishedRun();
  assert.equal(existsSync(boardSignalsPath(run.settings.stateDir)), false);
  await run.watches(UNREAD_WATCHES);
  assert.equal(run.listed().length, 1);
  const restarted = run.restart({ codeHost: createFakeCodeHost() });
  await restarted.watchFeedback();
  assert.deepEqual(loadSignals(run.settings.stateDir), [], "the first watch of a new start rewrites the source's list from what it counted");
  assert.match(readFileSync(boardSignalsPath(run.settings.stateDir), "utf8"), /"unread-pulls": \[\]/);
});
