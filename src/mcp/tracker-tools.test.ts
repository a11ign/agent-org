// no-token: none -- the board is a fake, in memory or on 127.0.0.1, and the tracker is the fake in memory; no real instance, tracker or network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { testEach } from "../lib/test-each.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { mcpRoutes } from "../ticket-mode/mcp-routes.ts";
import { boardClientOf } from "./board-client.ts";
import { type Call, fakeBoard, type Routes, serveFakeBoard } from "./fake-board.test.support.ts";
import { boardTools } from "./server.ts";
import { trackerTools } from "./tracker-tools.ts";

const KEY = "k".repeat(48);
const NOW = new Date(2026, 11, 4, 12).getTime();

const ROUTES: Routes = {
  "POST /api/tracker/tickets": (body) => [200, { key: "A11-482", url: "https://linear.app/a11ign/issue/A11-482", team: "A11", label: "Ticket mode", title: body.title, heading: "## Decisions (the chairman, 2026-12-04)" }],
  "POST /api/tracker/A11-1/comment": { key: "A11-1" },
  "POST /api/tracker/A11-1/state": (body) => [200, { key: "A11-1", from: body.state === "Todo" ? "Todo" : "In Progress", to: body.state, heading: "h" }],
  "POST /api/tracker/A11-1/link": (body) => [200, { key: "A11-1", other: body.other, kind: body.kind, added: body.reason !== "again", heading: "h" }],
  "POST /api/tracker/A11-1/unlink": (body) => [200, { key: "A11-1", other: body.other, kind: body.kind, removed: body.reason !== "none there", heading: "h" }],
  "POST /api/tracker/A11-9/state": () => [502, { error: "the decision was recorded in A11-9's Decisions under \"h\", but the tracker did not move A11-9 to Shipped: A11-9's team has no state named Shipped" }],
};

/** The tool `name` over a fake board, called with `args`: its answer and the calls it sent. */
async function call(name: string, args: Record<string, unknown>, routes: Routes = ROUTES): Promise<Readonly<{ text: string; isError?: boolean; calls: Call[] }>> {
  const board = fakeBoard(routes);
  const tool = trackerTools({ board }).find((each) => each.name === name);
  assert.ok(tool, name);
  return { ...(await tool.call(args)), calls: board.calls };
}

testEach("each tracker tool sends its write to the board's tracker route with confirm, and answers one line", [
  { name: "file_ticket", args: { title: "chore(mcp): check", description: "Cancel me.", priority: "low", parent: "A11-475", who: "the chairman", confirm: true },
    path: "/api/tracker/tickets", body: { title: "chore(mcp): check", description: "Cancel me.", priority: "low", parent: "A11-475", who: "the chairman", confirm: true },
    text: "filed A11-482 \"chore(mcp): check\" in A11 with label Ticket mode: https://linear.app/a11ign/issue/A11-482" },
  { name: "file_ticket", args: { title: "t", description: "d", confirm: true }, path: "/api/tracker/tickets", body: { title: "t", description: "d", priority: "none", confirm: true },
    text: "filed A11-482 \"t\" in A11 with label Ticket mode: https://linear.app/a11ign/issue/A11-482" },
  { name: "comment", args: { key: "A11-1", body: "Still red.", confirm: true }, path: "/api/tracker/A11-1/comment", body: { body: "Still red.", confirm: true }, text: "commented on A11-1" },
  { name: "set_state", args: { key: "A11-1", state: "Canceled", reason: "superseded", who: "the chairman", confirm: true }, path: "/api/tracker/A11-1/state",
    body: { state: "Canceled", reason: "superseded", who: "the chairman", confirm: true }, text: "moved A11-1 from In Progress to Canceled; recorded the decision" },
  { name: "set_state", args: { key: "A11-1", state: "Todo", reason: "back", confirm: true }, path: "/api/tracker/A11-1/state", body: { state: "Todo", reason: "back", confirm: true },
    text: "A11-1 is already in Todo: nothing was moved; recorded the decision" },
  { name: "link", args: { key: "A11-1", other: "A11-2", kind: "blocks", reason: "needs it", confirm: true }, path: "/api/tracker/A11-1/link",
    body: { other: "A11-2", kind: "blocks", reason: "needs it", confirm: true }, text: "A11-1 blocks A11-2; recorded the decision" },
  { name: "link", args: { key: "A11-1", other: "A11-2", kind: "duplicate", reason: "again", confirm: true }, path: "/api/tracker/A11-1/link",
    body: { other: "A11-2", kind: "duplicate", reason: "again", confirm: true }, text: "already linked: A11-1 is a duplicate of A11-2; recorded the decision" },
  { name: "unlink", args: { key: "A11-1", other: "A11-425", kind: "blocks", reason: "A11-425 is canceled", who: "the chairman", confirm: true }, path: "/api/tracker/A11-1/unlink",
    body: { other: "A11-425", kind: "blocks", reason: "A11-425 is canceled", who: "the chairman", confirm: true }, text: "removed: A11-1 blocks A11-425; recorded the decision" },
  { name: "unlink", args: { key: "A11-1", other: "A11-2", kind: "related", reason: "none there", confirm: true }, path: "/api/tracker/A11-1/unlink",
    body: { other: "A11-2", kind: "related", reason: "none there", confirm: true }, text: "no relation: A11-1 is related to A11-2 was not in the tracker, so nothing was removed; recorded the decision" },
], async ({ name, args, path, body, text }) => {
  const answer = await call(name, args);
  assert.deepEqual({ text: answer.text, isError: answer.isError }, { text, isError: undefined });
  assert.deepEqual(answer.calls, [{ method: "POST", path, body }]);
});

testEach("each tracker tool refuses without confirm: true, sending nothing", [
  { name: "file_ticket", args: { title: "t", description: "d" }, said: "refused: filing \"t\" needs confirm: true, so it is never done by a default or a guess" },
  { name: "comment", args: { key: "A11-1", body: "b", confirm: false }, said: "refused: commenting on A11-1 needs confirm: true, so it is never done by a default or a guess" },
  { name: "set_state", args: { key: "A11-1", state: "Done", reason: "r" }, said: "refused: moving A11-1 to Done needs confirm: true, so it is never done by a default or a guess" },
  { name: "link", args: { key: "A11-1", other: "A11-2", kind: "related", reason: "r" }, said: "refused: recording that A11-1 is related to A11-2 needs confirm: true, so it is never done by a default or a guess" },
  { name: "unlink", args: { key: "A11-1", other: "A11-2", kind: "blocks", reason: "r", confirm: false }, said: "refused: removing the relation A11-1 blocks A11-2 needs confirm: true, so it is never done by a default or a guess" },
], async ({ name, args, said }) => {
  const answer = await call(name, args);
  assert.deepEqual({ text: answer.text, isError: answer.isError }, { text: said, isError: true });
  assert.deepEqual(answer.calls, []);
});

testEach("a malformed argument is refused by name, sending nothing", [
  { name: "file_ticket", args: { title: "t", description: "d", priority: "p1", confirm: true }, said: /^priority must be one of urgent, high, medium, low, none$/ },
  { name: "file_ticket", args: { title: "t", description: "d", parent: "not a key", confirm: true }, said: /^parent must be a ticket's key/ },
  { name: "link", args: { key: "A11-1", other: "A11-2", kind: "parent", reason: "r", confirm: true }, said: /^kind must be one of blocks, related, duplicate$/ },
  { name: "unlink", args: { key: "A11-1", other: "A11-2", kind: "parent", reason: "r", confirm: true }, said: /^kind must be one of blocks, related, duplicate$/ },
  { name: "unlink", args: { key: "A11-1", other: "A11-2", kind: "blocks", confirm: true }, said: /^reason must be a non-empty string$/ },
  { name: "set_state", args: { key: "A11-1", state: "Done", confirm: true }, said: /^reason must be a non-empty string$/ },
], async ({ name, args, said }) => {
  const answer = await call(name, args);
  assert.equal(answer.isError, true);
  assert.match(answer.text, said);
  assert.deepEqual(answer.calls, []);
});

test("the board's refusal is answered unchanged", async () => {
  const answer = await call("set_state", { key: "A11-9", state: "Shipped", reason: "out", confirm: true });
  assert.deepEqual({ text: answer.text, isError: answer.isError },
    { text: "the decision was recorded in A11-9's Decisions under \"h\", but the tracker did not move A11-9 to Shipped: A11-9's team has no state named Shipped", isError: true });
});

test("set_state and unlink are marked destructive and the other writes are not; every write is open-world and needs confirm", () => {
  const tools = trackerTools({ board: fakeBoard({}) });
  assert.deepEqual(tools.map(({ name, annotations }) => [name, annotations?.destructiveHint, annotations?.openWorldHint]),
    [["file_ticket", false, true], ["comment", false, true], ["set_state", true, true], ["link", false, true], ["unlink", true, true]]);
  for (const tool of tools) assert.ok((tool.inputSchema as { required: string[] }).required.includes("confirm"), `${tool.name} requires confirm`);
  assert.deepEqual((tools.find(({ name }) => name === "unlink")?.inputSchema as { required: string[] }).required, ["key", "other", "kind", "reason", "confirm"]);
});

/** `use` called with the port of `routes` served on 127.0.0.1 with the key, closed once `use` settles. */
async function whileServed<T>(routes: Routes, use: (port: number) => Promise<T>): Promise<T> {
  const served = await serveFakeBoard(routes, KEY);
  try {
    return await use(served.port);
  } finally {
    await served.close();
  }
}

test("A11-507: unlink goes MCP to HTTP to the board's route to the tracker: the removal is recorded in key's Decisions, and the blocker is gone", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-457", { team: "A11" }), fakeTicket("A11-425", { team: "A11" })]);
  await tracker.link!("A11-425", "A11-457", "blocks");
  const deps = { source: tracker, now: () => NOW, codeHost: createFakeCodeHost(), repositories: async () => [] };
  const routes: Routes = { "POST /api/tracker/A11-425/unlink": async (body) => (await mcpRoutes(deps, "POST", "/api/tracker/A11-425/unlink", body)) ?? [404, { error: "no route" }] };
  const args = { key: "A11-425", other: "A11-457", kind: "blocks", reason: "A11-425 was canceled", confirm: true };
  const [first, second] = await whileServed(routes, async (port) => {
    const tool = boardTools(boardClientOf(port, KEY)).find(({ name }) => name === "unlink")!;
    return [await tool.call(args), await tool.call(args)];
  });
  assert.deepEqual(first, { text: "removed: A11-425 blocks A11-457; recorded the decision" });
  assert.deepEqual((await tracker.blockers!(["A11-457"])).get("A11-457"), []);
  assert.match(tracker.ticketOf("A11-425")?.description ?? "", /\* \*\*Decision:\*\* Removed the relation: A11-425 blocks A11-457: A11-425 was canceled\n$/);
  assert.deepEqual(second, { text: "no relation: A11-425 blocks A11-457 was not in the tracker, so nothing was removed; recorded the decision" });
});

test("file_ticket goes MCP to HTTP to the board's route to the tracker: the ticket is filed in the parent's team with the ticket label", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-475", { team: "A11" })]);
  tracker.setFiling({ teams: ["A11"], labels: { A11: ["Ticket mode"] } });
  const deps = { source: tracker, now: () => NOW, codeHost: createFakeCodeHost(), repositories: async () => [] };
  const served = await serveFakeBoard({
    "POST /api/tracker/tickets": async (body) => (await mcpRoutes(deps, "POST", "/api/tracker/tickets", body)) ?? [404, { error: "no route" }],
  }, KEY);
  try {
    const tool = boardTools(boardClientOf(served.port, KEY)).find(({ name }) => name === "file_ticket");
    assert.ok(tool);
    const answer = await tool.call({ title: "chore(mcp): file_ticket check", description: "Filed to check A11-476; cancel me.", priority: "low", parent: "A11-475", confirm: true });
    assert.deepEqual(answer, { text: "filed FAKE-1 \"chore(mcp): file_ticket check\" in A11 with label Ticket mode: https://tracker.example.invalid/FAKE-1" });
    const filed = tracker.ticketOf("FAKE-1");
    assert.deepEqual([filed?.team, filed?.parent, filed?.labels?.map(({ name }) => name)], ["A11", "A11-475", ["Ticket mode"]]);
    assert.match(filed?.description ?? "", /\n## Decisions \(Fake Person, 2026-12-04\)\n\n\* \*\*Decision:\*\* filed this ticket through agent-org mcp\n$/);
  } finally {
    await served.close();
  }
});
