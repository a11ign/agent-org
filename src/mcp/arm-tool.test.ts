/**
 * no-token: none -- the board is a fake, in memory or on 127.0.0.1, and the code host and tracker are the fakes in memory; no real instance, GitHub, tracker or network is reached
 *
 * A11-506: arm asks the board's route to ask the arm bot, then reads the pull request a bounded number of times to say whether it reached the merge queue
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import type { PullRecord } from "../plugins/contracts/code-host-pull-record.ts";
import { createFakeCodeHost, type FakePull } from "../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { mcpRoutes } from "../ticket-mode/mcp-routes.ts";
import { REVIEWER_LOGIN } from "../ticket-mode/reviewer-port.ts";
import { armTools, POLL_EVERY_MS, POLLS } from "./arm-tool.ts";
import { boardClientOf } from "./board-client.ts";
import { type Call, fakeBoard, type Routes, serveFakeBoard } from "./fake-board.test.support.ts";
import { boardTools } from "./server.ts";

const KEY = "k".repeat(48);
const NOW = new Date(2026, 11, 5, 12).getTime();
const URL = "https://github.com/a11ign/lab/pull/7";
const RECORD_PATH = `GET /api/pulls/record?pull=${encodeURIComponent(URL)}`;
const ARM_ROUTE = "POST /api/pulls/" + "arm";
const HEAD = "2".repeat(40);
const HEADING = "## Decisions (the chairman, 2026-12-05)";
const ARMED = { url: URL, key: "A11-1", heading: HEADING, head: HEAD, stacked: false, approval: "head" };
const ASKED = `The arm bot was asked to arm it with auto-merge; the decision is recorded in A11-1's Decisions under "${HEADING}"`;

/** A record as the board reads it after the ask: in `state`, with `merge` over a merge state that is neither armed nor queued. */
const at = (merge: Partial<PullRecord["merge"]>, state: PullRecord["state"] = "open") => ({ state, merge: { armed: false, queued: false, ...merge } });

/** `arm` over a fake board whose record route answers `reads` in turn (the last one again after them), with `routes` over its own, called with `args`: its answer, the calls it sent and the waits it made. */
async function arm(args: Record<string, unknown>, reads: readonly unknown[] = [at({})], routes: Routes = {}): Promise<Readonly<{ text: string; isError?: boolean; calls: Call[]; waits: number[] }>> {
  let read = 0;
  const board = fakeBoard({ [ARM_ROUTE]: ARMED, [RECORD_PATH]: () => [200, reads[Math.min(read++, reads.length - 1)]], ...routes });
  const waits: number[] = [];
  const tool = armTools({ board, sleep: async (ms) => { waits.push(ms); } }).find(({ name }) => name === "arm")!;
  return { ...(await tool.call(args)), calls: board.calls, waits };
}

const CONFIRMED = { pull: "lab#7", key: "A11-1", who: "the chairman", confirm: true };

testEach("arm refuses without confirm: true, or with a malformed argument, sending nothing", [
  { name: "no confirm", args: { pull: "lab#7", key: "A11-1" }, said: /^refused: arming lab#7 needs confirm: true, so it is never done by a default or a guess$/ },
  { name: "confirm false", args: { pull: "lab#7", key: "A11-1", confirm: false }, said: /^refused: arming lab#7 needs confirm: true/ },
  { name: "no key", args: { pull: "lab#7", confirm: true }, said: /^key must be a ticket's key/ },
  { name: "no pull", args: { key: "A11-1", confirm: true }, said: /^pull must be a non-empty string$/ },
], async ({ args, said }) => {
  const answer = await arm(args);
  assert.equal(answer.isError, true);
  assert.match(answer.text, said);
  assert.deepEqual(answer.calls, []);
});

test("A11-506: the route's refusal is answered unchanged, and the pull request is not read after it", async () => {
  const refusal = "refused: a11ign/lab#7 is not armed, because required checks red: gate; it is held by hold:ceo: nothing was recorded or dispatched";
  const answer = await arm(CONFIRMED, [], { [ARM_ROUTE]: () => [409, { error: refusal }] });
  assert.deepEqual({ text: answer.text, isError: answer.isError }, { text: refusal, isError: true });
  assert.deepEqual(answer.calls.map(({ path }) => path), ["/api/pulls/arm"]);
});

test("A11-506: arm sends the ask with confirm and who, and stops reading once the pull request is in the merge queue", async () => {
  const answer = await arm(CONFIRMED, [at({}), at({ armed: true, queued: true })]);
  assert.deepEqual(answer.calls[0], { method: "POST", path: "/api/pulls/arm", body: { pull: "lab#7", key: "A11-1", who: "the chairman", confirm: true } });
  assert.deepEqual(answer.calls.slice(1).map(({ path }) => path), Array(2).fill(RECORD_PATH.slice(4)), "two reads: the second found it queued");
  assert.deepEqual(answer.waits, [POLL_EVERY_MS, POLL_EVERY_MS], "a wait of 10 s before each read");
  assert.deepEqual({ text: answer.text, isError: answer.isError }, { text: `${URL} at 2222222, approved at its head: in the merge queue. ${ASKED}`, isError: undefined });
});

testEach("A11-506: arm says where the pull request stood after the bounded wait", [
  { name: "merged", reads: [at({}, "merged")], polls: 1, said: "merged" },
  { name: "armed, waiting for its checks", reads: [at({ armed: true })], polls: POLLS, said: "armed: auto-merge is on, and it joins the merge queue once its required checks are green there" },
  { name: "neither after 9 reads", reads: [at({})], polls: POLLS, said: "not yet armed or queued after 90 s: the arm bot's run may still be going; read it with pr, or the repository's auto-arm runs" },
], async ({ reads, polls, said }) => {
  const answer = await arm(CONFIRMED, reads);
  assert.equal(answer.calls.length, 1 + polls, "the ask, then at most 9 reads");
  assert.deepEqual(answer.waits, Array(polls).fill(POLL_EVERY_MS));
  assert.equal(answer.text, `${URL} at 2222222, approved at its head: ${said}. ${ASKED}`);
});

test("A11-506: a read the board refuses during the wait counts as neither, and the reads go on", async () => {
  let read = 0;
  const answer = await arm(CONFIRMED, [], { [RECORD_PATH]: () => (read++ === 0 ? [503, { error: "could not read" }] : [200, at({ queued: true })]) });
  assert.equal(answer.calls.length, 3);
  assert.match(answer.text, /: in the merge queue\. /);
});

test("A11-506: a stacked pull request carried by an equal patch is said so", async () => {
  const answer = await arm(CONFIRMED, [at({ queued: true })], { [ARM_ROUTE]: { ...ARMED, stacked: true, approval: "equal-patch" } });
  assert.equal(answer.text, `${URL} at 2222222, approved at an equal patch: in the merge queue. The arm bot was asked to merge it with the stack merge (it is stacked); the decision is recorded in A11-1's Decisions under "${HEADING}"`);
});

test("A11-506: a pull request already queued is said so, and is not read or waited for", async () => {
  const answer = await arm(CONFIRMED, [], { [ARM_ROUTE]: { url: URL, key: "A11-1", already: "queued" } });
  assert.deepEqual([answer.text, answer.calls.length, answer.waits], [`${URL} is already in the merge queue: nothing was recorded or asked`, 1, []]);
});

test("A11-506: arm changes state outside the board but destroys nothing, and requires pull, key and confirm", () => {
  const [tool] = armTools({ board: fakeBoard({}), sleep: async () => {} });
  assert.deepEqual([tool.name, tool.annotations?.readOnlyHint, tool.annotations?.destructiveHint, tool.annotations?.openWorldHint], ["arm", false, false, true]);
  assert.deepEqual((tool.inputSchema as { required: string[] }).required, ["pull", "key", "confirm"]);
});

/** A tracker holding A11-9, and a code host holding pull request 7 approved and green at `HEAD`, whose arm bot, once asked, puts it in the merge queue as its run would. */
function approvedGreenPull() {
  const tracker = createFakeTracker([fakeTicket("A11-9", { description: "Stuck.\n" })]);
  const host = createFakeCodeHost();
  host.seedPull("a11ign/lab", 7, { head: HEAD, record: { merge: { mergeable: "mergeable", mergeState: "CLEAN", reviewDecision: "approved", armed: false, queued: false },
    reviews: [{ author: REVIEWER_LOGIN, state: "APPROVED", at: "2026-12-05T10:00:00Z", commit: HEAD, body: "", url: `${URL}#r1` }],
    checks: [{ name: "gate", status: "COMPLETED", conclusion: "SUCCESS", required: true, detailsUrl: null }] } });
  const ask = host.requestStackMerge!;
  host.requestStackMerge = async (request) => {
    await ask(request);
    queueIt(host);
  };
  return { tracker, host };
}

/** Pull request 7 of `host` as the arm bot's run leaves it: armed, and in the merge queue. */
function queueIt(host: ReturnType<typeof createFakeCodeHost>): void {
  const pull: FakePull = host.pullAt(URL)!;
  pull.record = { ...pull.record, merge: { ...pull.record!.merge!, armed: true, queued: true } };
}

/** The board's own routes over `tracker` and `host`, served on 127.0.0.1 as the instance serves them. */
async function servedBoard(tracker: ReturnType<typeof createFakeTracker>, host: ReturnType<typeof createFakeCodeHost>) {
  const deps = { source: tracker, now: () => NOW, codeHost: host, repositories: async () => ["a11ign/lab"] };
  const route = async (method: string, path: string, body: Record<string, unknown>) => {
    const [bare, query = ""] = path.split("?");
    return (await mcpRoutes(deps, method, bare, body, new URLSearchParams(query))) ?? [404, { error: "no route" }] as const;
  };
  return serveFakeBoard({ [ARM_ROUTE]: (body) => route("POST", ARM_ROUTE.slice(5), body), [RECORD_PATH]: () => route("GET", RECORD_PATH.slice(4), {}) }, KEY);
}

/** What `run` answers, with `board` closed after it. */
async function closingAfter<T>(board: Readonly<{ close: () => Promise<void> }>, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } finally {
    await board.close();
  }
}

test("A11-506 acceptance: arm goes MCP to HTTP to the board's route to the fake GitHub and the fake tracker: checked, the decision recorded, the arm bot asked, and the queue reported", async () => {
  const { tracker, host } = approvedGreenPull();
  const served = await servedBoard(tracker, host);
  const tool = armTools({ board: boardClientOf(served.port, KEY), sleep: async () => {} })[0];
  const answer = await closingAfter(served, () => tool.call({ pull: "lab#7", key: "A11-9", confirm: true }));
  assert.deepEqual(answer, { text: `${URL} at 2222222, approved at its head: in the merge queue. The arm bot was asked to arm it with auto-merge; the decision is recorded in A11-9's Decisions under "## Decisions (Fake Person, 2026-12-05)"` });
  assert.match((await tracker.read("A11-9"))?.description ?? "", /\* \*\*Decision:\*\* Arm https:\/\/github\.com\/a11ign\/lab\/pull\/7 at 2222222: approved \(at its head\), required checks green \(gate\), no hold: label\./);
  assert.deepEqual(host.stackMerges.requests, [{ repo: "a11ign/lab", number: 7 }]);
  assert.deepEqual(host.armed, [], "the board armed nothing itself: only the arm bot was asked");
});

test("A11-506: arm is offered after close_pr, and the only way to GitHub is the board's code host: the tool and the route run no program and import no GitHub plugin", () => {
  const names = boardTools(fakeBoard({})).map(({ name }) => name);
  assert.deepEqual(names.slice(names.indexOf("close_pr"), names.indexOf("close_pr") + 2), ["close_pr", "arm"]);
  for (const file of ["./arm-tool.ts", "./check-state.ts", "../ticket-mode/pull-arm-route.ts"]) {
    const source = readFileSync(new globalThis.URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /from "node:child_process"|plugins\/github|\bgh\(|mergePull|armMerge/, `${file} reaches GitHub only through the board's code host, and never merges`);
  }
});
