// no-token: none -- herdr, the tracker, the preflight and the clock are injected; the pool is driven over fakes
// A11-473: the board serves how long its hold of every queued run has stood (`runs.holdingForMs`), from when the hold began, whatever reason it has given since
import { test } from "node:test";
import assert from "node:assert/strict";
import { poolFixture } from "./pool-fixture.ts";
import type { PreflightExec } from "./preflight.ts";

const AT = Date.parse("2026-12-04T20:58:00Z");
const MINUTE = 60_000;
const CORES = 16;
const OVERLOADED = 37.5;
const UNDER = 12;

/** A pool of `keys` queued over a host whose load the test moves, and a clock it moves. */
function heldPool(keys: readonly string[] = ["NBF-1", "NBF-2"]) {
  const clock = { at: AT };
  const host = { load: OVERLOADED, cores: CORES };
  const made = poolFixture({ keys, now: () => clock.at });
  const pool = made.restart({ load: () => host });
  const runs = () => pool.figures().runs;
  return { made, pool, clock, host, runs };
}

test("a pass held for load serves holdingForMs 0, a later pass under the same hold serves the whole hold, and a pass that starts the runs serves no hold", async () => {
  const { pool, clock, host, runs } = heldPool();
  await pool.tick();
  assert.deepEqual([runs().holding, runs().holdingForMs], ["2 queued, and the host's load is past its 16 cores", 0]);
  clock.at += 7 * MINUTE;
  await pool.tick();
  assert.equal(runs().holdingForMs, 7 * MINUTE, "the second pass keeps when the hold began");
  host.load = UNDER;
  clock.at += MINUTE;
  await pool.tick();
  assert.deepEqual([runs().holding, runs().holdingForMs], [null, null]);
});

test("a hold whose reason changes is one hold: a run queued under it, or the load giving way to a spent allowance, does not restart its age", async () => {
  const { made, pool, clock, host, runs } = heldPool();
  await pool.tick();
  clock.at += 4 * MINUTE;
  made.store.set({ ...made.store.get(), allowance: { text: "You've hit your limit", until: AT + 60 * MINUTE } });
  host.load = UNDER;
  await pool.tick();
  assert.deepEqual([runs().holding, runs().holdingForMs], ["2 queued, and the Claude allowance is spent until 2026-12-04T21:58:00.000Z", 4 * MINUTE]);
});

test("a failing preflight's hold keeps when it began across passes: a pass never sets holding to null on its way to it", async () => {
  const clock = { at: AT };
  const failing: PreflightExec = async () => ({ status: 1, timedOut: false, output: "EXPIRED" });
  const made = poolFixture({ keys: ["NBF-1"], tickets: { preflight: [{ name: "login", run: "check-login", timeoutSeconds: 30 }] }, now: () => clock.at });
  const pool = made.restart({ preflight: failing });
  await pool.tick();
  assert.deepEqual([pool.figures().runs.holding, pool.figures().runs.holdingForMs], ["a command of tickets.preflight fails, so no run starts", 0]);
  clock.at += 6 * MINUTE;
  await pool.tick();
  assert.equal(made.entry("NBF-1").phase, "queued");
  assert.equal(pool.figures().runs.holdingForMs, 6 * MINUTE);
});

test("a pass that would start runs shows no ended hold while it asks the preflight", async () => {
  const clock = { at: AT };
  const host = { load: OVERLOADED, cores: CORES };
  const answer: { pass?: () => void } = {};
  const slow: PreflightExec = () => new Promise((done) => { answer.pass = () => done({ status: 0, timedOut: false, output: "" }); });
  const made = poolFixture({ keys: ["NBF-1"], tickets: { preflight: [{ name: "login", run: "check-login", timeoutSeconds: 30 }] }, now: () => clock.at });
  const pool = made.restart({ load: () => host, preflight: slow });
  await pool.tick();
  assert.equal(pool.figures().runs.holding, "1 queued, and the host's load is past its 16 cores");
  host.load = UNDER;
  clock.at += MINUTE;
  const passing = pool.tick();
  for (let turn = 0; turn < 50 && answer.pass === undefined; turn += 1) await new Promise((next) => setImmediate(next));
  assert.ok(answer.pass, "the pass asks the preflight");
  assert.deepEqual([pool.figures().runs.holding, pool.figures().runs.holdingForMs], [null, null], "the load hold ended with this pass, before its preflight answers");
  answer.pass();
  await passing;
  assert.equal(made.entry("NBF-1").phase, "running");
});
