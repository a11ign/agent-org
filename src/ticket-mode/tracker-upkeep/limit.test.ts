// no-token: none -- pure functions over a record in memory
import { test } from "node:test";
import assert from "node:assert/strict";
import { limitSignals, TRACKER_FULL_ACT, warnAt } from "./limit.ts";
import { NO_UPKEEP } from "./state.ts";

const counted = (active: number, limit: number | null) => ({ ...NO_UPKEEP, countedAt: 100, active, limit });

test("A11-535: a count at 90% of the limit or past it is one tracker-full signal naming the count and the limit; below it, none", () => {
  assert.equal(warnAt(250), 225);
  assert.deepEqual(limitSignals(counted(230, 250)), [{ kind: "tracker-full", key: null, reason: "the tracker holds 230 of its 250 active tickets; at 250 it refuses every new ticket", since: 100, act: TRACKER_FULL_ACT }]);
  assert.equal(limitSignals(counted(225, 250)).length, 1, "225 of 250 is 90%");
  assert.deepEqual(limitSignals(counted(224, 250)), []);
  assert.deepEqual(limitSignals(counted(9000, null)), [], "a tracker with no limit is never near it");
  assert.deepEqual(limitSignals(NO_UPKEEP), [], "nothing counted, nothing refused");
});

test("A11-535: a refusal is one tracker-full signal naming the tracker's words and the last count, since the refusal, whatever the count", () => {
  const refused = { at: 500, message: "Linear answered 400: usage limit exceeded" };
  assert.deepEqual(limitSignals({ ...counted(200, 250), refused }), [{ kind: "tracker-full", key: null,
    reason: "the tracker refused a new ticket: Linear answered 400: usage limit exceeded (200 of 250 active at the last count)", since: 500, act: TRACKER_FULL_ACT }]);
  assert.equal(limitSignals({ ...counted(249, 250), refused }).length, 1, "one signal, not one for the refusal and one for the count");
  assert.match(limitSignals({ ...NO_UPKEEP, refused })[0].reason, /\(not counted yet\)$/);
});
