import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStandoffDecision, STANDOFF_DECISIONS } from "./standoff-decision.ts";

const FILE = "/t/standoff-decision.json";
const PLAN = { dir: "/t/plan", files: 1 };
const NO_PLAN = { dir: "/t/plan", files: 0 };
const text = (decision: unknown, reason: unknown = "The diff lists src/a.ts only.") => JSON.stringify({ decision, reason });

test("A11-553: the three decisions are amended, upheld and overridden", () => {
  assert.deepEqual([...STANDOFF_DECISIONS], ["amended", "upheld", "overridden"]);
});

test("A11-553: `amended` needs a plan file; `upheld` and `overridden` need none", () => {
  assert.deepEqual(parseStandoffDecision(text("amended"), FILE, PLAN), { decision: "amended", reason: "The diff lists src/a.ts only." });
  assert.equal(parseStandoffDecision(text("amended"), FILE, NO_PLAN), `${FILE} says amended, but the plan folder /t/plan holds no amended plan file`);
  assert.deepEqual(parseStandoffDecision(text("upheld"), FILE, NO_PLAN), { decision: "upheld", reason: "The diff lists src/a.ts only." });
  assert.deepEqual(parseStandoffDecision(text("overridden"), FILE, NO_PLAN), { decision: "overridden", reason: "The diff lists src/a.ts only." });
  assert.deepEqual(parseStandoffDecision(text("amended"), FILE), { decision: "amended", reason: "The diff lists src/a.ts only." }, "with no plan folder to count, the board judges the plan when it attaches it");
});

test("A11-553: a missing or blank reason, and an unknown decision, are refused in words", () => {
  assert.equal(parseStandoffDecision(text("upheld", "   "), FILE), `${FILE} needs a reason, in words`);
  assert.equal(parseStandoffDecision(JSON.stringify({ decision: "overridden" }), FILE), `${FILE} needs a reason, in words`);
  assert.equal(parseStandoffDecision(text("maybe"), FILE), `${FILE} needs decision: "amended", "upheld" or "overridden"`);
  assert.equal(parseStandoffDecision("{}", FILE), `${FILE} needs decision: "amended", "upheld" or "overridden"`);
  assert.equal(parseStandoffDecision("null", FILE), `${FILE} cannot be read: it is not a JSON object`);
});

test("A11-553: a file that is not a JSON object is refused, and the reason is trimmed", () => {
  assert.equal(parseStandoffDecision("not json", FILE), `${FILE} cannot be read: it is not a JSON object`);
  assert.equal(parseStandoffDecision("[1]", FILE), `${FILE} needs decision: "amended", "upheld" or "overridden"`);
  assert.deepEqual(parseStandoffDecision(text("upheld", "  one sentence.  "), FILE), { decision: "upheld", reason: "one sentence." });
});
