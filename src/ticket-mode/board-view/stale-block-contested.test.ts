import { test } from "node:test";
import assert from "node:assert/strict";
import { contestedBlocks, staleBlockNote } from "./stale-block.ts";
import type { PullHead, ViewEntry } from "./view-types-and-filters.ts";

const MINUTE = 60_000;
const NOW = 10_000_000_000;
const PR = "https://github.com/a11ign/control/pull/132";
const PRS = [{ repo: "control", url: PR }];
const BLOCKED: PullHead = { head: "abcd1234ef56", approved: false, review: "changes-requested", red: [], pending: [] };
/** A watched run (it ended `reviewed`) whose pull request has been blocked for `minutes`, and which the board has asked to answer the block at its head; `over` is what the test changes in the run. */
const asked = (minutes: number, over: Partial<ViewEntry> = {}): ViewEntry =>
  ({ ticket: { key: "A11-203" }, phase: "finished", outcome: { kind: "reviewed", prs: PRS }, pullHeads: { [PR]: { ...BLOCKED, blockedSince: NOW - minutes * MINUTE } }, blockAsked: { [PR]: BLOCKED.head }, ...over });
const STANDOFF = { url: PR, head: BLOCKED.head, review: "The bundle is over 200 KB.", reasons: "The bundle is over 200 KB.", reply: "Disputes a decision.", decisions: null, stage: "open", contested: true } as const;

test("A11-553: a block the board asked the worker to answer, still standing at the same head past the limit, is contested", () => {
  assert.deepEqual(contestedBlocks(asked(31), NOW), [{ url: PR, head: BLOCKED.head }]);
});

test("A11-553: a block not yet asked, not yet stale, or on a run the board does not watch is not contested", () => {
  assert.deepEqual(contestedBlocks(asked(31, { blockAsked: undefined }), NOW), [], "the board has not asked the worker yet: the stale-block round comes first");
  assert.deepEqual(contestedBlocks(asked(31, { blockAsked: { [PR]: "other-head" } }), NOW), [], "it asked about another head");
  assert.deepEqual(contestedBlocks(asked(29), NOW), [], "not past the limit");
  assert.deepEqual(contestedBlocks(asked(31, { outcome: { kind: "draft-pr", prs: PRS } }), NOW), [], "a draft waits for Approve, so the board does not watch it");
  assert.deepEqual(contestedBlocks(asked(31, { workspace: "w1" }), NOW), [], "a parked run is already a person's");
});

test("A11-553: a head that holds a stand-off is contested once, whatever stage it is in", () => {
  for (const stage of ["open", "planner", "planned", "worker", "done"] as const) {
    assert.deepEqual(contestedBlocks(asked(90, { standoff: { ...STANDOFF, stage } }), NOW), [], stage);
  }
  const other = { ...STANDOFF, head: "another-head" };
  assert.equal(contestedBlocks(asked(90, { standoff: other }), NOW).length, 1, "a stand-off for another head does not hold this one");
});

test("A11-553: with no stand-off the note still reads as it did: the board asked, and a person decides; with the deciding agent's decision it quotes it", () => {
  assert.match(staleBlockNote(asked(31), NOW) ?? "", /the board already asked the worker to answer it at this head, which has not moved: a person decides$/);
  const decided = asked(31, { standoff: { ...STANDOFF, stage: "done", planner: { decision: "upheld", reason: "The entry point can be split." } } });
  assert.match(staleBlockNote(decided, NOW) ?? "", /a person decides\. The reviewer last said: The bundle is over 200 KB\.; the worker last said: Disputes a decision\.; the deciding agent upheld: The entry point can be split\.$/);
});
