import { test } from "node:test";
import assert from "node:assert/strict";
import { FirstPass } from "./first-pass.ts";

test("the first pass is first until one is recorded, and never again after", () => {
  const passes = new FirstPass();
  assert.equal(passes.isFirst(), true);
  passes.pass();
  passes.pass();
  assert.equal(passes.isFirst(), false);
});
