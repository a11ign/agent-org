// no-token: gh -- pure parsing of the files a wait-cycle round is given and writes; nothing is read or spawned
// module: what the planner's round for a wait cycle decided (A11-497): one of the cycle's blocker relations, with a reason, or the words that refuse it
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCycleDecision, parseCycleMark } from "./cycle-decision.ts";

const EDGES = [{ from: "A11-1", to: "A11-2" }, { from: "A11-2", to: "A11-1" }];
const read = (decision: object): ReturnType<typeof parseCycleDecision> => parseCycleDecision(JSON.stringify(decision), "cycle-decision.json", EDGES);

test("A11-497: a decision that names one of the cycle's blocker relations, with a reason, is taken, trimmed", () => {
  assert.deepEqual(read({ from: " A11-2 ", blocker: "A11-1 ", reason: " A11-2 needs nothing of A11-1 " }), { from: "A11-2", blocker: "A11-1", reason: "A11-2 needs nothing of A11-1" });
});

test("A11-497: the parser refuses an edge outside the cycle, naming the relations it may break", () => {
  const refused = read({ from: "A11-1", blocker: "A11-9", reason: "not in it" });
  assert.equal(typeof refused, "string");
  assert.match(refused as string, /A11-9 blocking A11-1, which is not a blocker relation of the cycle: name one of A11-2 blocks A11-1; A11-1 blocks A11-2/);
  assert.match(read({ from: "A11-1", blocker: "A11-1", reason: "itself" }) as string, /not a blocker relation of the cycle/);
});

test("A11-497: the parser refuses a missing reason, and a key that is not a ticket key", () => {
  assert.match(read({ from: "A11-2", blocker: "A11-1" }) as string, /needs a reason/);
  assert.match(read({ from: "A11-2", blocker: "A11-1", reason: "  " }) as string, /needs a reason/);
  assert.match(read({ from: "the second one", blocker: "A11-1", reason: "why" }) as string, /needs from and blocker/);
  assert.match(read({ from: "A11-2", reason: "why" }) as string, /needs from and blocker/);
  assert.match(parseCycleDecision("{", "f", EDGES) as string, /cannot be read as JSON/);
  assert.match(parseCycleDecision("null", "f", EDGES) as string, /needs from and blocker/);
});

test("A11-497: the round's mark holds the cycle's relations; one with none, or with a relation that names no ticket, is refused", () => {
  assert.deepEqual(parseCycleMark(JSON.stringify({ id: "A11-1,A11-2", edges: EDGES }), "m"), EDGES);
  assert.equal(typeof parseCycleMark(JSON.stringify({ edges: [] }), "m"), "string");
  assert.equal(typeof parseCycleMark(JSON.stringify({ edges: [{ from: "A11-1" }] }), "m"), "string");
  assert.equal(typeof parseCycleMark("null", "m"), "string");
  assert.equal(typeof parseCycleMark("{", "m"), "string");
});
