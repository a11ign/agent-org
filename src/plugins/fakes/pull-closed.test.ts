import { test } from "node:test";
import assert from "node:assert/strict";
import { closedUnmerged } from "./pull-closed.ts";

test("a pull request with a closedAt time was closed without merging", () => {
  assert.equal(closedUnmerged({ closedAt: "2026-12-05T00:00:00Z" }), true);
});

test("a pull request whose closedAt is null or absent was not closed", () => {
  assert.equal(closedUnmerged({ closedAt: null }), false);
  assert.equal(closedUnmerged({}), false);
});
