// no-token: none -- the board is a fake in memory; nothing is run and no network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { testEach } from "../lib/test-each.ts";
import type { ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import { actionTools } from "./action-tools.ts";
import { A11_231, A11_232, A11_256, A11_256_ASK, NOW, PR_2017_RUN, queueOf } from "./board-cases.test.support.ts";
import { type Call, fakeBoard, type Routes } from "./fake-board.test.support.ts";

const CONFIG = { choice: { model: "sonnet", effort: "high" }, version: "v0.360.0" };
const QUEUED_AGAIN = queueOf([{ ...A11_231, phase: "queued", outcome: undefined }, A11_232]);
const STOPPED: ViewEntry = { ...A11_256, phase: "finished", outcome: { kind: "stopped" } };
const NO_PULL: ViewEntry = { ticket: { key: "A11-700", url: "u", branch: "b" }, phase: "finished", trackerState: "started", outcome: { kind: "needs-human", reason: "q" } };

const ROUTES: Routes = {
  "GET /api/config": CONFIG,
  "GET /api/session-asks": { at: NOW, asks: [A11_256_ASK, { ...A11_256_ASK, key: "A11-300", ask: "first" }, { ...A11_256_ASK, key: "A11-300", ask: "second" }] },
  "POST /api/session-asks/A11-256/answer": (body) => (body.ask === A11_256_ASK.ask ? [200, { key: "A11-256", ask: body.ask, result: body.result }]
    : [409, { error: "A11-256 is not waiting on that ask: send it exactly as GET /api/session-asks listed it" }]),
  "POST /api/queue": { ...queueOf([{ ...A11_232, ticket: { ...A11_232.ticket, key: "A11-800" } }]), choices: [{ key: "A11-800", outcome: "queued", model: "sonnet", effort: "high" }] },
  "POST /api/queue/A11-231/retry": QUEUED_AGAIN,
  "POST /api/queue/A11-390/respond": queueOf([{ ...PR_2017_RUN, phase: "queued" }]),
  "POST /api/queue/A11-390/approve": queueOf([PR_2017_RUN]),
  "POST /api/queue/A11-256/stop": queueOf([STOPPED]),
  "POST /api/queue/A11-700/remove": queueOf([]),
  "POST /api/queue/A11-500/retry": () => [409, { error: "A11-500 cannot be retried: its run is still at work" }],
  "GET /api/queue/A11-390": { entry: PR_2017_RUN, runLog: [] },
  "GET /api/queue/A11-700": { entry: NO_PULL, runLog: [] },
  "POST /api/paused": (body) => [200, queueOf([A11_232], { paused: body.paused === true })],
  "POST /api/queue/A11-1/decision": (body) => (body.text === "Ship it behind a flag." ? [200, { key: "A11-1", added: body.who !== "again", heading: "## Decisions (the chairman, 2026-12-04)" }]
    : [400, { error: "the decision is over 4000 characters" }]),
};

/** The tool `name` over a fake board, called with `args`: its answer and the calls it sent. */
async function act(name: string, args: Record<string, unknown>, routes: Routes = ROUTES): Promise<Readonly<{ text: string; isError?: boolean; calls: Call[] }>> {
  const board = fakeBoard(routes);
  const tool = actionTools({ board }).find((each) => each.name === name);
  assert.ok(tool, name);
  return { ...(await tool.call(args)), calls: board.calls };
}

const posts = (calls: readonly Call[]) => calls.filter(({ method }) => method === "POST");

test("answer_session_ask posts the one ask the board lists for the key, with the result", async () => {
  const { text, isError, calls } = await act("answer_session_ask", { key: "A11-256", result: "doctor printed no FAIL line" });
  assert.equal(isError, undefined);
  assert.match(text, /^answered A11-256's session ask "Run `agent-org doctor`/);
  assert.deepEqual(posts(calls), [{ method: "POST", path: "/api/session-asks/A11-256/answer", body: { ask: A11_256_ASK.ask, result: "doctor printed no FAIL line" } }]);
});

testEach("answer_session_ask refuses what does not match an ask, in the board's words or its own", [
  { name: "an ask the run is not waiting on: the board's 409, passed through", args: { key: "A11-256", result: "ok", ask: "something else" },
    text: "A11-256 is not waiting on that ask: send it exactly as GET /api/session-asks listed it", posted: 1 },
  { name: "a key with no listed ask", args: { key: "A11-999", result: "ok" }, text: "refused: the board lists no session ask for A11-999: needs_attention lists the open ones", posted: 0 },
  { name: "a key with several asks and none named", args: { key: "A11-300", result: "ok" }, text: "refused: A11-300 has 2 session asks, so name the one you answer as ask: \"first\" or \"second\"", posted: 0 },
  { name: "no result", args: { key: "A11-256" }, text: "result must be a non-empty string", posted: 0 },
], async ({ args, text, posted }) => {
  const answer = await act("answer_session_ask", args);
  assert.deepEqual({ text: answer.text, isError: answer.isError }, { text, isError: true });
  assert.equal(posts(answer.calls).length, posted);
});

test("queue sends the keys on the person's saved choice, planned first as the page queues", async () => {
  const { text, calls } = await act("queue", { keys: ["A11-800"] });
  assert.deepEqual(posts(calls), [{ method: "POST", path: "/api/queue", body: { keys: ["A11-800"], model: "sonnet", effort: "high", plan: true, keepExisting: true } }]);
  assert.equal(text, "queued A11-800 on sonnet at high effort, planned first where unplanned; A11-800 is now queued (blocked)");
});

test("queue takes a named model and effort over the saved choice, and reads no choice when both are named", async () => {
  const one = await act("queue", { keys: ["A11-800"], effort: "low" });
  assert.deepEqual(posts(one.calls)[0].body, { keys: ["A11-800"], model: "sonnet", effort: "low", plan: true });
  const both = await act("queue", { keys: ["A11-800"], model: "opus", effort: "max", plan: false });
  assert.deepEqual(both.calls, [{ method: "POST", path: "/api/queue", body: { keys: ["A11-800"], model: "opus", effort: "max", plan: false } }]);
});

test("queue refuses an empty list of keys, and a key that is not one", async () => {
  assert.equal((await act("queue", { keys: [] })).text, "keys must be a list of one or more ticket keys");
  assert.equal((await act("queue", { keys: ["A11 800"] })).text, "keys[0] must be a ticket's key, such as A11-467");
});

testEach("retry, respond and approve call the card's route and say the run's phase after it", [
  { name: "retry", key: "A11-231", text: "retried A11-231; A11-231 is now queued (queued)" },
  { name: "respond", key: "A11-390", text: "started a round for A11-390; A11-390 is now queued (queued)" },
  { name: "approve", key: "A11-390", text: "approved A11-390; A11-390 is now finished (awaiting-review)" },
], async ({ name, key, text }) => {
  const answer = await act(name, { key });
  assert.equal(answer.text, text);
  assert.deepEqual(posts(answer.calls), [{ method: "POST", path: `/api/queue/${key}/${name}`, body: {} }]);
});

test("a refusal from the board is the board's own sentence, as a tool error", async () => {
  const { text, isError } = await act("retry", { key: "A11-500" });
  assert.deepEqual({ text, isError }, { text: "A11-500 cannot be retried: its run is still at work", isError: true });
});

testEach("stop, remove and pause refuse without confirm: true, and send nothing", [
  { name: "stop", args: { key: "A11-256" }, text: "refused: stopping A11-256 needs confirm: true, so it is never done by a default or a guess" },
  { name: "remove", args: { key: "A11-700", confirm: false }, text: "refused: removing A11-700 needs confirm: true, so it is never done by a default or a guess" },
  { name: "pause", args: {}, text: "refused: pausing the board needs confirm: true, so it is never done by a default or a guess" },
], async ({ name, args, text }) => {
  const answer = await act(name, args);
  assert.deepEqual({ text: answer.text, isError: answer.isError }, { text, isError: true });
  assert.deepEqual(answer.calls, []);
});

test("stop with confirm: true stops the run", async () => {
  const { text, calls } = await act("stop", { key: "A11-256", confirm: true });
  assert.equal(text, "stopped A11-256; A11-256 is now finished (cancelled)");
  assert.deepEqual(posts(calls), [{ method: "POST", path: "/api/queue/A11-256/stop", body: {} }]);
});

test("remove refuses while the ticket has an open pull request, naming it, and sends nothing", async () => {
  const { text, isError, calls } = await act("remove", { key: "A11-390", confirm: true });
  assert.equal(isError, true);
  assert.equal(text, "refused: A11-390 has an open pull request (a11ign/agent-org #2017), and removing the run would leave it with nothing to answer it: close or merge it first, or stop the run");
  assert.deepEqual(posts(calls), []);
});

test("remove with confirm: true and no open pull request removes the run", async () => {
  const { text, calls } = await act("remove", { key: "A11-700", confirm: true });
  assert.equal(text, "removed A11-700; A11-700 is no longer on the board");
  assert.deepEqual(posts(calls), [{ method: "POST", path: "/api/queue/A11-700/remove", body: {} }]);
});

test("pause with confirm: true pauses the board, and unpause needs no confirm", async () => {
  const paused = await act("pause", { confirm: true });
  assert.equal(paused.text, "paused the board: it starts no new run; 1 queued");
  assert.deepEqual(posts(paused.calls), [{ method: "POST", path: "/api/paused", body: { paused: true } }]);
  const unpaused = await act("unpause", {});
  assert.equal(unpaused.text, "unpaused the board: it starts queued runs again; 1 queued");
  assert.deepEqual(posts(unpaused.calls), [{ method: "POST", path: "/api/paused", body: { paused: false } }]);
});

test("add_decision sends the decision to the board's decision route and says where the ticket records it", async () => {
  const { text, isError, calls } = await act("add_decision", { key: "A11-1", text: "Ship it behind a flag." });
  assert.equal(isError, undefined);
  assert.equal(text, "recorded the decision in A11-1's Decisions under \"## Decisions (the chairman, 2026-12-04)\"");
  assert.deepEqual(calls, [{ method: "POST", path: "/api/queue/A11-1/decision", body: { text: "Ship it behind a flag." } }]);
  const named = await act("add_decision", { key: "A11-1", text: "Ship it behind a flag.", who: "the chairman" });
  assert.deepEqual(named.calls[0].body, { text: "Ship it behind a flag.", who: "the chairman" });
});

test("add_decision says so when the ticket's Decisions already end with the same decision", async () => {
  const { text } = await act("add_decision", { key: "A11-1", text: "Ship it behind a flag.", who: "again" });
  assert.equal(text, "A11-1's Decisions already end with that decision under \"## Decisions (the chairman, 2026-12-04)\": nothing was written again");
});

testEach("add_decision refuses in the board's words or its own", [
  { name: "the board's refusal, passed through", args: { key: "A11-1", text: "x".repeat(4_001) }, text: "the decision is over 4000 characters", posted: 1 },
  { name: "no text", args: { key: "A11-1" }, text: "text must be a non-empty string", posted: 0 },
  { name: "a who that is not a string", args: { key: "A11-1", text: "Yes.", who: 3 }, text: "who must be a string", posted: 0 },
  { name: "a key that is not one", args: { key: "A11 1", text: "Yes." }, text: "key must be a ticket's key, such as A11-467", posted: 0 },
], async ({ args, text, posted }) => {
  const answer = await act("add_decision", args);
  assert.deepEqual({ text: answer.text, isError: answer.isError }, { text, isError: true });
  assert.equal(posts(answer.calls).length, posted);
});

test("stop, remove and pause are marked destructive; the rest are not", () => {
  const destructive = actionTools({ board: fakeBoard({}) }).filter(({ annotations }) => annotations?.destructiveHint === true).map(({ name }) => name);
  assert.deepEqual(destructive, ["stop", "remove", "pause"]);
});

/** A fake board whose `/api/queue` answers `choices`, as the board records them (A11-543). */
const queueAnswering = (choices: unknown): Routes => ({ ...ROUTES, "POST /api/queue": { ...queueOf([A11_232]), ...(choices === undefined ? {} : { choices }) } });
const QUEUED_ON = { key: "A11-232", outcome: "changed", model: "sonnet", effort: "high", from: { model: "opus", effort: "medium" } };

test("A11-543: queue answers a change from the record: the old choice and the new", async () => {
  const { text } = await act("queue", { keys: ["A11-232"], model: "sonnet", effort: "high" }, queueAnswering([QUEUED_ON]));
  assert.equal(text, "A11-232 was queued on opus at medium effort; now sonnet at high; A11-232 is now queued (blocked)");
});

test("A11-543: queue answers a running ticket that the change applies from its next round", async () => {
  const { text } = await act("queue", { keys: ["A11-232"], model: "sonnet", effort: "high" }, queueAnswering([{ ...QUEUED_ON, outcome: "next-round" }]));
  assert.match(text, /^A11-232's current round is on opus at medium effort; sonnet at high applies from its next round/);
});

test("A11-543: queue answers an equal choice as nothing changed, and a mix of added and changed keys in one answer", async () => {
  const same = await act("queue", { keys: ["A11-232"], model: "sonnet", effort: "high" }, queueAnswering([{ key: "A11-232", outcome: "unchanged", model: "sonnet", effort: "high" }]));
  assert.match(same.text, /^A11-232 is already queued on sonnet at high effort; nothing changed/);
  const mixed = await act("queue", { keys: ["A11-232", "A11-800"], model: "sonnet", effort: "high", plan: false }, queueAnswering([QUEUED_ON, { key: "A11-800", outcome: "queued", model: "sonnet", effort: "high" }]));
  assert.match(mixed.text, /^queued A11-800 on sonnet at high effort; A11-232 was queued on opus at medium effort; now sonnet at high/);
});

test("A11-543: queue names no model when the board's answer holds no choices", async () => {
  const { text } = await act("queue", { keys: ["A11-232"], model: "sonnet", effort: "high" }, queueAnswering(undefined));
  assert.equal(text, "the board did not say what it recorded for A11-232; read ticket(<key>, detail) to check; A11-232 is now queued (blocked)");
  assert.doesNotMatch(text, /sonnet|opus/);
});
