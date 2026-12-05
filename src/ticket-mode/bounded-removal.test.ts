import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { Budget, removeWithin } from "./bounded-removal.ts";

/** A new directory under `root` holding a folder with two files, and six files of its own, each name starting `prefix`. Nine entries in all, counting the folder. */
function treeIn(root: string, prefix: string): string {
  const dir = join(root, prefix);
  mkdirSync(join(dir, `${prefix}sub`), { recursive: true });
  for (const name of ["x", "y"]) writeFileSync(join(dir, `${prefix}sub`, name), "");
  for (let file = 0; file < 6; file += 1) writeFileSync(join(dir, `${prefix}${file}`), "");
  return dir;
}

test("A11-303: a pass removes no more entries than its budget, though a folder it emptied used the budget up part way through a batch", () => {
  const root = tmpDir("bounded-removal-");
  for (const prefix of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
    for (let left = 1; left <= 9; left += 1) assertRemovesWithin(treeIn(root, `${prefix}${left}-`), left);
  }
});

/** Removing `dir` on a budget of `left` removes at most `left` entries, and spends one for each it removes. */
function assertRemovesWithin(dir: string, left: number): void {
  const budget = new Budget(left);
  const removed = removeWithin(dir, (path) => path, budget) ? 10 : 9 - entriesUnder(dir);
  assert.ok(removed <= left, `${dir}: ${removed} entries removed on a budget of ${left}`);
  assert.equal(budget.left, left - removed, "each removal is spent from the budget");
}

/** How many entries are under `dir`, at any depth, `dir` itself not counted. */
function entriesUnder(dir: string): number {
  return readdirSync(dir, { withFileTypes: true }).reduce((count, entry) => count + 1 + (entry.isDirectory() ? entriesUnder(join(dir, entry.name)) : 0), 0);
}

test("A11-303: a budget that covers the tree removes it whole and says so", () => {
  const dir = treeIn(tmpDir("bounded-removal-"), "whole-");
  const budget = new Budget(10);
  assert.equal(removeWithin(dir, (path) => path, budget), true);
  assert.equal(budget.left, 0);
});
