// no-token: gh -- a pure read of a wait cycle; nothing is read or spawned
// module: where the planner's round for a wait cycle is seated (A11-497): the cycle's smallest key, as the plan decides
import { test } from "node:test";
import assert from "node:assert/strict";
import type { WaitCycle } from "./board-view/wait-cycles.ts";
import { blockerEdgesOf, seatOf } from "./pool-cycle.ts";

test("A11-497: the round is seated on the cycle's smallest key, even when that key is in the cycle only through a files edge, and its relations are the blocker edges alone", () => {
  const mixed: WaitCycle = {
    id: "A-1,B-1,C-1", keys: ["A-1", "B-1", "C-1"], loop: ["A-1", "B-1", "C-1", "A-1"],
    edges: [{ from: "A-1", to: "B-1", kind: "files" }, { from: "B-1", to: "C-1", kind: "blocked-by" }, { from: "C-1", to: "A-1", kind: "blocked-by" }, { from: "C-1", to: "B-1", kind: "blocked-by" }],
  };
  assert.equal(seatOf(mixed), "A-1", "the smallest key, A-1, not B-1, the smallest key that a blocker relation holds");
  assert.deepEqual(blockerEdgesOf(mixed), [{ from: "B-1", to: "C-1" }, { from: "C-1", to: "A-1" }, { from: "C-1", to: "B-1" }]);
});
