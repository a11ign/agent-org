import { test } from "node:test";
import assert from "node:assert/strict";
import { SweepGate } from "./sweep-gate.ts";

/** A sweep that waits until its `finish` is called, then answers `value`. */
function heldSweep<T>(value: T) {
  let finish = (): void => undefined;
  const sweep = () => new Promise<T>((resolve) => { finish = () => resolve(value); });
  return { sweep, finish: () => finish() };
}

test("a sweep asked for while one is under way is answered with the idle value and never runs", async () => {
  const gate = new SweepGate();
  const first = heldSweep(5);
  const running = gate.runAlone(0, first.sweep);
  let secondRan = false;
  const second = await gate.runAlone(0, async () => { secondRan = true; return 9; });
  first.finish();
  assert.deepEqual([await running, second, secondRan], [5, 0, false]);
});

test("the gate opens once a sweep ends, so the next one runs", async () => {
  const gate = new SweepGate();
  assert.equal(await gate.runAlone(0, async () => 1), 1);
  assert.equal(await gate.runAlone(0, async () => 2), 2);
});

test("a sweep that throws rejects to its caller and still opens the gate", async () => {
  const gate = new SweepGate();
  await assert.rejects(gate.runAlone(0, async () => { throw new Error("refused"); }), /refused/);
  assert.equal(await gate.runAlone(0, async () => 3), 3);
});

test("a gate settles at once until a sweep is tracked, and then on the tracked one", async () => {
  const kept = new SweepGate();
  assert.equal(await kept.settled(), undefined);
  const started = Promise.resolve();
  kept.track(started);
  assert.equal(kept.settled(), started);
});
