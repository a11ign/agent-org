// no-token: none -- queues built with the board's own transitions
/** A11-495: at the round cap a watched run goes to the cap round's deciding agent on every machine, with or without a configured planner; only a run the board does not watch is handed to a person. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { finishedWith } from "../kept-pulls-fixture.ts";
import { find, replace, type Entry, type Queue } from "./queue-entries-and-outcomes.ts";
import { handBackRereview } from "./queue-rereview.ts";
import { checkRound, feedbackRound, MAX_FEEDBACK_ROUNDS } from "./queue-transitions.ts";
import { logOf } from "./run-log.ts";

const KEY = "A11-495";
const URL = "https://github.com/a11ign/agent-org/pull/1";
const PRS = [{ repo: "a11ign/agent-org", url: URL }];
const ENDED = 1_000;
const NOW = 2_000;

/** `KEY` finished on `outcome` with every one of the board's own rounds used, holding `PRS` open. */
const capped = (outcome: Parameters<typeof finishedWith>[1] = { kind: "ready-pr", prs: PRS }): Queue =>
  replace(finishedWith(KEY, outcome, ENDED), KEY, (entry) => ({ ...entry, review: PRS, rounds: MAX_FEEDBACK_ROUNDS, pullStates: { [URL]: "open" } }));

const entryOf = (queue: Queue): Entry => find(queue, KEY)!;

/** What the log of the run in `queue` says of its rounds and its hand-backs: each round's cause, and `needs-you` for a hand-back. */
const said = (queue: Queue): string[] => logOf(queue, KEY).flatMap((event) => (event.kind === "round" ? [event.cause] : event.kind === "needs-you" ? ["needs-you"] : []));

test("A11-495: new feedback on a watched run at its cap starts the deciding agent's round, not Needs you, with no planner option given", () => {
  const routed = feedbackRound(capped(), KEY, "still red", NOW);
  const round = entryOf(routed);
  assert.deepEqual([round.phase, round.handedBack, round.capRound, round.capPlans, round.rounds], ["queued", undefined, { latest: "still red" }, 1, MAX_FEEDBACK_ROUNDS]);
  assert.deepEqual(said(routed), ["cap-planner"]);
});

test("A11-495: a red check on a watched run at its cap starts the deciding agent's round too", () => {
  const routed = checkRound(capped(), KEY, "test failed", NOW, {});
  assert.deepEqual([entryOf(routed).handedBack, entryOf(routed).capRound], [undefined, { latest: "test failed" }]);
  assert.deepEqual(said(routed), ["cap-planner"]);
});

test("A11-495: a block answered on a watched run with no round left starts the deciding agent's round, not a hand-back", () => {
  const routed = handBackRereview(capped(), KEY, "the block was answered by editing the description", NOW);
  assert.deepEqual([entryOf(routed).handedBack, entryOf(routed).capRound?.latest], [undefined, "the block was answered by editing the description"]);
  assert.deepEqual(said(routed), ["cap-planner"]);
});

test("A11-495 kept: a run the board does not watch is still handed to a person at its cap, by feedback and by an answered block", () => {
  const parked = capped({ kind: "needs-human", reason: "which word?" });
  const checked = checkRound(parked, KEY, "test failed", NOW, {});
  assert.match(entryOf(checked).handedBack ?? "", /^The pull requests keep getting feedback: the board answered 3 rounds on its own and stopped\./);
  assert.deepEqual([entryOf(checked).capRound, said(checked).slice(-1), said(checked).includes("cap-planner")], [undefined, ["needs-you"], false]);
  const answered = handBackRereview(parked, KEY, "answered", NOW);
  assert.match(entryOf(answered).handedBack ?? "", /keep getting feedback/);
  assert.equal(entryOf(answered).capRound, undefined);
});
