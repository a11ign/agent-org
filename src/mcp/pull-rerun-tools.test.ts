/**
 * no-token: none -- the board is a fake in memory; nothing is spawned and no network is reached
 * A11-555: rerun_checks and ask_rebase send to the board's own routes and answer its sentence, unchanged.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeBoard } from "./fake-board.test.support.ts";
import { pullRerunTools } from "./pull-rerun-tools.ts";

const URL = "https://github.com/a11ign/lab/pull/7";
const tool = (board: ReturnType<typeof fakeBoard>, name: string) => pullRerunTools({ board }).find((each) => each.name === name)!;

test("rerun_checks sends the pull request to the rerun route and says which checks it reran", async () => {
  const board = fakeBoard({ "POST /api/pulls/rerun": { url: URL, head: "abcdef0123", checks: ["gate", "suite"] } });
  const answer = await tool(board, "rerun_checks").call({ pull: " lab#7 " });
  assert.deepEqual(board.calls, [{ method: "POST", path: "/api/pulls/rerun", body: { pull: "lab#7" } }]);
  assert.deepEqual(answer, { text: `reran the failed checks gate, suite of ${URL} at abcdef0` });
});

test("ask_rebase sends the pull request to the rebase route and says which bot it asked", async () => {
  const board = fakeBoard({ "POST /api/pulls/rebase": { url: URL, bot: "dependabot", comment: "@dependabot rebase" } });
  const answer = await tool(board, "ask_rebase").call({ pull: URL });
  assert.deepEqual(board.calls, [{ method: "POST", path: "/api/pulls/rebase", body: { pull: URL } }]);
  assert.deepEqual(answer, { text: `asked dependabot to rebase ${URL}: commented "@dependabot rebase"` });
});

test("a refusal is the board's own sentence, as a refusal; a missing pull is refused naming it", async () => {
  const board = fakeBoard({ "POST /api/pulls/rerun": () => [409, { error: "a11ign/lab#7 is closed: nothing was rerun" }] });
  assert.deepEqual(await tool(board, "rerun_checks").call({ pull: "lab#7" }), { text: "a11ign/lab#7 is closed: nothing was rerun", isError: true });
  const missing = await tool(board, "ask_rebase").call({});
  assert.equal(missing.isError, true);
  assert.match(missing.text, /pull/);
  assert.deepEqual(board.calls.map(({ path }) => path), ["/api/pulls/rerun"], "nothing is sent for a call with no pull");
});
