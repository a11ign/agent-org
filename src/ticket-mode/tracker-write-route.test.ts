// no-token: none -- the tracker is the fake in memory; nothing is spawned and no network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { testEach } from "../lib/test-each.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { holdDecisions, releaseDecisions } from "./decisions-lock.ts";
import type { TicketSource } from "./source.ts";
import { decisionsOf } from "./ticket-decisions.ts";
import { fileWith, trackerWriteRoute } from "./tracker-write-route.ts";
import { withoutKeys } from "../lib/without-keys.ts";

const NOW = new Date(2026, 11, 4, 12).getTime();
const HEADING = "## Decisions (the chairman, 2026-12-04)";

/** A fake tracker of team A11 holding A11-475 and A11-1, with the label `Ticket mode`, and the routes over it; `over` replaces operations of the source. */
function overTracker(over: (tracker: ReturnType<typeof createFakeTracker>) => Partial<TicketSource> = () => ({})) {
  const tracker = createFakeTracker([fakeTicket("A11-475", { team: "A11", title: "Epic" }), fakeTicket("A11-1", { team: "A11", description: "## Problem\n\nIt is red.\n" }), fakeTicket("A11-2", { team: "A11" })]);
  tracker.setFiling({ teams: ["A11"], labels: { A11: ["Ticket mode"] } });
  const deps = { source: { ...tracker, ...over(tracker) } as TicketSource, now: () => NOW };
  const post = async (path: string, body: Record<string, unknown>): Promise<[number, unknown]> => {
    const answer = await trackerWriteRoute(deps, "POST", path, body);
    assert.ok(answer, `the route answers POST ${path}`);
    return answer;
  };
  return { tracker, post };
}

const FILE = { title: "chore(mcp): file_ticket check", description: "Filed to check A11-476; cancel me.", priority: "low", parent: "A11-475", who: "the chairman", confirm: true };

test("a filed ticket is in its parent's team, carries the ticket label, and holds its Decisions entry from creation", async () => {
  const { post, tracker } = overTracker();
  const [status, answer] = await post("/api/tracker/tickets", FILE);
  assert.equal(status, 200);
  assert.deepEqual(answer, { key: "FAKE-1", url: "https://tracker.example.invalid/FAKE-1", team: "A11", label: "Ticket mode", title: FILE.title, heading: HEADING });
  const filed = tracker.ticketOf("FAKE-1");
  assert.deepEqual([filed?.team, filed?.parent, filed?.priority, filed?.labels], ["A11", "A11-475", 4, [{ name: "Ticket mode", group: null }]]);
  assert.equal(filed?.description, `Filed to check A11-476; cancel me.\n\n${HEADING}\n\n* **Decision:** filed this ticket through agent-org mcp\n`);
  assert.equal(decisionsOf(filed?.description ?? ""), `${HEADING}\n\n* **Decision:** filed this ticket through agent-org mcp`);
});

test("a ticket with no parent goes to tickets.pick's team, else the workspace's only team, and with neither is refused, filing nothing", async () => {
  const { post, tracker } = overTracker();
  const noParent = withoutKeys(FILE, "parent");
  assert.equal(((await post("/api/tracker/tickets", noParent))[1] as { team: string }).team, "A11", "the workspace's only team");
  tracker.setFiling({ teams: ["A11", "OPS"], labels: { A11: ["Ticket mode"], OPS: ["Ticket mode"] } });
  const [status, refusal] = await post("/api/tracker/tickets", noParent);
  assert.equal(status, 502);
  assert.match((refusal as { error: string }).error, /^the tracker did not file the ticket: .*set tickets\.pick\.team$/);
  assert.equal(tracker.ticketOf("FAKE-2"), undefined, "nothing was filed");
  tracker.setFiling({ pickTeam: "OPS" });
  assert.equal(((await post("/api/tracker/tickets", noParent))[1] as { team: string }).team, "OPS", "tickets.pick's team");
});

testEach("a missing ticket label files nothing, and the refusal names the setting", [
  { name: "the setting is unset", filing: { ticketLabel: null }, said: /tickets\.providers\.tracker\.ticketLabel is not set/ },
  { name: "the team has no label of that name", filing: { labels: { A11: ["Bug"] } }, said: /team A11 has no label named Ticket mode \(tickets\.providers\.tracker\.ticketLabel\)/ },
], async ({ filing, said }) => {
  const { post, tracker } = overTracker();
  tracker.setFiling(filing);
  const [status, refusal] = await post("/api/tracker/tickets", FILE);
  assert.equal(status, 502);
  assert.match((refusal as { error: string }).error, said);
  assert.equal(tracker.ticketOf("FAKE-1"), undefined);
});

testEach("a request to file is refused before anything is written", [
  { name: "without confirm: true", body: { ...FILE, confirm: undefined }, status: 400, said: /^refused: filing a ticket needs confirm: true/ },
  { name: "with a title of two lines", body: { ...FILE, title: "one\ntwo" }, status: 400, said: /^title must be one line of at most 200 characters$/ },
  { name: "with a title over 200 characters", body: { ...FILE, title: "x".repeat(201) }, status: 400, said: /^title must be one line/ },
  { name: "with a description over 50 000 characters", body: { ...FILE, description: "x".repeat(50_001) }, status: 400, said: /^description must be text of at most 50000 characters$/ },
  { name: "with a priority the contract does not name", body: { ...FILE, priority: "p1" }, status: 400, said: /^priority must be one of urgent, high, medium, low, none$/ },
  { name: "with a parent the tracker has none of", body: { ...FILE, parent: "A11-404" }, status: 404, said: /^the tracker has no ticket A11-404: nothing was filed$/ },
], async ({ body, status, said }) => {
  const { post, tracker } = overTracker();
  const [answered, refusal] = await post("/api/tracker/tickets", body);
  assert.equal(answered, status);
  assert.match((refusal as { error: string }).error, said);
  assert.equal(tracker.ticketOf("FAKE-1"), undefined);
});

test("a tracker without a write is refused with a sentence that names what it lacks", async () => {
  const { post } = overTracker(() => ({ createTicket: undefined, comment: undefined, setState: undefined, link: undefined }));
  assert.match(((await post("/api/tracker/tickets", FILE))[1] as { error: string }).error, /cannot file tickets \(its plugin does not implement createTicket, tracker contract 1\.10\)/);
  assert.equal((await post("/api/tracker/A11-1/comment", { body: "hi", confirm: true }))[0], 400);
  assert.equal((await post("/api/tracker/A11-1/state", { state: "Done", reason: "r", confirm: true }))[0], 400);
  assert.equal((await post("/api/tracker/A11-1/link", { other: "A11-2", kind: "related", reason: "r", confirm: true }))[0], 400);
});

test("comment posts one comment and writes no Decisions entry; it needs confirm and a ticket the tracker has", async () => {
  const { post, tracker } = overTracker();
  assert.deepEqual(await post("/api/tracker/A11-1/comment", { body: "Checked: still red.", confirm: true }), [200, { key: "A11-1" }]);
  assert.deepEqual(tracker.comments, [{ key: "A11-1", text: "Checked: still red." }]);
  assert.equal(tracker.ticketOf("A11-1")?.description, "## Problem\n\nIt is red.\n");
  assert.equal((await post("/api/tracker/A11-1/comment", { body: "again" }))[0], 400);
  assert.deepEqual(await post("/api/tracker/A11-404/comment", { body: "x", confirm: true }), [404, { error: "the tracker has no ticket A11-404: nothing was posted" }]);
  assert.equal(tracker.comments.length, 1);
});

test("set_state records the decision before it moves the ticket", async () => {
  const order: string[] = [];
  const { post, tracker } = overTracker((fake) => ({
    updateTicketText: async (key, text) => { order.push("decision"); await fake.updateTicketText!(key, text); },
    setState: async (key, state) => { order.push("move"); return fake.setState!(key, state); },
  }));
  const [status, answer] = await post("/api/tracker/A11-1/state", { state: "Canceled", reason: "superseded by A11-482", who: "the chairman", confirm: true });
  assert.equal(status, 200);
  assert.deepEqual(answer, { key: "A11-1", heading: HEADING, from: "Todo", to: "Canceled" });
  assert.deepEqual(order, ["decision", "move"]);
  assert.match(tracker.ticketOf("A11-1")?.description ?? "", /\* \*\*Decision:\*\* Moved to Canceled: superseded by A11-482\n$/);
  assert.equal(tracker.ticketOf("A11-1")?.status, "Canceled");
});

test("set_state moves nothing when the decision cannot be written", async () => {
  const moves: string[] = [];
  const { post, tracker } = overTracker(() => ({ updateTicketText: async () => { throw new Error("Linear answered 500"); }, setState: async (_key, state) => { moves.push(state); return { from: "Todo", to: state }; } }));
  const [status, refusal] = await post("/api/tracker/A11-1/state", { state: "Done", reason: "shipped", confirm: true });
  assert.equal(status, 502);
  assert.equal((refusal as { error: string }).error, "A11-1's Decisions could not be written (Linear answered 500): nothing was recorded");
  assert.deepEqual(moves, []);
  assert.equal(tracker.ticketOf("A11-1")?.status, "Todo");
});

test("set_state waits on another Decisions write of the ticket, and a ticket the tracker has none of is a 404", async () => {
  const { post, tracker } = overTracker();
  assert.ok(holdDecisions("A11-1"));
  try {
    assert.equal((await post("/api/tracker/A11-1/state", { state: "Done", reason: "shipped", confirm: true }))[0], 409);
  } finally {
    releaseDecisions("A11-1");
  }
  assert.equal(tracker.ticketOf("A11-1")?.status, "Todo");
  assert.equal((await post("/api/tracker/A11-404/state", { state: "Done", reason: "shipped", confirm: true }))[0], 404);
});

test("set_state to a state the team lacks says the decision was recorded and the move refused, with the team's states", async () => {
  const { post, tracker } = overTracker();
  const [status, refusal] = await post("/api/tracker/A11-1/state", { state: "Shipped", reason: "it is out", confirm: true });
  assert.equal(status, 502);
  assert.equal((refusal as { error: string }).error,
    `the decision was recorded in A11-1's Decisions under "## Decisions (Fake Person, 2026-12-04)", but the tracker did not move A11-1 to Shipped: A11-1's team has no state named Shipped: its states are Backlog, Todo, In Progress, Done, Canceled, Duplicate`);
  assert.equal(tracker.ticketOf("A11-1")?.status, "Todo");
});

test("link records the relation and the reason in the key's Decisions, writes a relation once, and runs both ways", async () => {
  const { post, tracker } = overTracker();
  const body = { other: "A11-2", kind: "blocks", reason: "A11-2 needs the route", who: "the chairman", confirm: true };
  assert.deepEqual(await post("/api/tracker/A11-1/link", body), [200, { key: "A11-1", heading: HEADING, other: "A11-2", kind: "blocks", added: true }]);
  assert.match(tracker.ticketOf("A11-1")?.description ?? "", /\* \*\*Decision:\*\* A11-1 blocks A11-2: A11-2 needs the route\n$/);
  assert.deepEqual((await tracker.blockers!(["A11-2"])).get("A11-2")?.map(({ key }) => key), ["A11-1"], "read back as A11-2's blocker");
  assert.equal(((await post("/api/tracker/A11-1/link", { ...body, reason: "again" }))[1] as { added: boolean }).added, false, "the same relation is not written twice");
  assert.equal(((await post("/api/tracker/A11-2/link", { ...body, other: "A11-1", kind: "duplicate" }))[1] as { added: boolean }).added, true, "the other way round is its own relation");
  assert.deepEqual(tracker.relations, [{ key: "A11-1", other: "A11-2", kind: "blocks" }, { key: "A11-2", other: "A11-1", kind: "duplicate" }]);
  assert.match(tracker.ticketOf("A11-2")?.description ?? "", /A11-2 is a duplicate of A11-1: A11-2 needs the route\n$/);
});

testEach("link is refused before anything is recorded", [
  { name: "for another ticket the tracker has none of", body: { other: "A11-404", kind: "related" }, status: 404 },
  { name: "for a kind that is not blocks, related or duplicate", body: { other: "A11-2", kind: "parent" }, status: 400 },
  { name: "for the ticket itself", body: { other: "a11-1", kind: "related" }, status: 400 },
  { name: "without a reason", body: { other: "A11-2", kind: "related", reason: " " }, status: 400 },
  { name: "without confirm: true", body: { other: "A11-2", kind: "related", confirm: false }, status: 400 },
], async ({ body, status }) => {
  const { post, tracker } = overTracker();
  assert.equal((await post("/api/tracker/A11-1/link", { reason: "why", confirm: true, ...body }))[0], status);
  assert.equal(tracker.ticketOf("A11-1")?.description, "## Problem\n\nIt is red.\n", "no decision was recorded");
  assert.deepEqual(tracker.relations, []);
});

const UNLINK = { other: "A11-2", kind: "blocks", reason: "A11-2 no longer waits on it", who: "the chairman", confirm: true };

test("A11-507: unlink records the removal in the key's Decisions BEFORE the tracker removes the relation, and the relation is no longer read back", async () => {
  const seen: string[] = [];
  const { post, tracker } = overTracker((fake) => ({
    unlink: async (key, other, kind) => { seen.push(fake.ticketOf(key)?.description ?? ""); return fake.unlink!(key, other, kind); },
  }));
  await tracker.link!("A11-1", "A11-2", "blocks");
  assert.deepEqual(await post("/api/tracker/A11-1/unlink", UNLINK), [200, { key: "A11-1", heading: HEADING, other: "A11-2", kind: "blocks", removed: true }]);
  assert.equal(seen.length, 1, "the tracker was asked once");
  assert.match(seen[0], /\* \*\*Decision:\*\* Removed the relation: A11-1 blocks A11-2: A11-2 no longer waits on it\n$/, "the decision was already in the description when the tracker was asked");
  assert.deepEqual(tracker.relations, []);
  assert.deepEqual((await tracker.blockers!(["A11-2"])).get("A11-2"), [], "A11-1 no longer blocks A11-2");
});

test("A11-507: unlink of a relation the tracker does not have answers removed: false, with the decision still recorded", async () => {
  const { post, tracker } = overTracker();
  const [status, answer] = await post("/api/tracker/A11-1/unlink", { ...UNLINK, kind: "related" });
  assert.equal(status, 200);
  assert.deepEqual(answer, { key: "A11-1", heading: HEADING, other: "A11-2", kind: "related", removed: false });
  assert.match(tracker.ticketOf("A11-1")?.description ?? "", /Removed the relation: A11-1 is related to A11-2: A11-2 no longer waits on it\n$/);
});

testEach("A11-507: unlink is refused before anything is recorded or removed", [
  { name: "without confirm: true", body: { confirm: undefined }, status: 400, said: /^refused: removing a relation of A11-1 needs confirm: true/ },
  { name: "with an other that is no key", body: { other: "A11 2" }, status: 400, said: /^other must be a ticket's key/ },
  { name: "with a kind that is not blocks, related or duplicate", body: { kind: "parent" }, status: 400, said: /^kind must be one of blocks, related, duplicate$/ },
  { name: "without a reason", body: { reason: " " }, status: 400, said: /^reason must say why/ },
  { name: "with a who of two lines", body: { who: "a\nb" }, status: 400, said: /^who is one line/ },
  { name: "for the ticket itself", body: { other: "a11-1" }, status: 400, said: /^a ticket is not linked to itself: A11-1$/ },
  { name: "for another ticket the tracker has none of", body: { other: "A11-404" }, status: 404, said: /^the tracker has no ticket A11-404: nothing was recorded or removed$/ },
], async ({ body, status, said }) => {
  const { post, tracker } = overTracker();
  await tracker.link!("A11-1", "A11-2", "blocks");
  const reads = tracker.calls.length;
  const [answered, refusal] = await post("/api/tracker/A11-1/unlink", { ...UNLINK, ...body });
  assert.equal(answered, status);
  assert.match((refusal as { error: string }).error, said);
  assert.equal(tracker.ticketOf("A11-1")?.description, "## Problem\n\nIt is red.\n", "no decision was recorded");
  assert.deepEqual(tracker.relations, [{ key: "A11-1", other: "A11-2", kind: "blocks" }], "nothing was removed");
  if (status === 400) assert.deepEqual(tracker.calls.slice(reads), [], "nothing was read");
});

test("A11-507: a tracker without unlink is refused with a sentence, recording and removing nothing", async () => {
  const { post, tracker } = overTracker(() => ({ unlink: undefined }));
  assert.deepEqual(await post("/api/tracker/A11-1/unlink", UNLINK), [400, { error: "this instance's tracker cannot remove a relation: nothing was recorded or removed on A11-1" }]);
  assert.equal(tracker.ticketOf("A11-1")?.description, "## Problem\n\nIt is red.\n");
});

test("A11-507: a tracker that refuses after the decision was written answers 502 naming the heading", async () => {
  const { post, tracker } = overTracker(() => ({ unlink: async () => { throw new Error("Linear answered 500\nmore"); } }));
  assert.deepEqual(await post("/api/tracker/A11-1/unlink", UNLINK),
    [502, { error: `the decision was recorded in A11-1's Decisions under "${HEADING}", but the tracker did not remove the relation: A11-1 blocks A11-2: Linear answered 500` }]);
  assert.match(tracker.ticketOf("A11-1")?.description ?? "", /Removed the relation: A11-1 blocks A11-2/);
});

test("the route answers only its own paths", async () => {
  const { tracker } = overTracker();
  const deps = { source: tracker, now: () => NOW };
  assert.equal(await trackerWriteRoute(deps, "GET", "/api/tracker/tickets", {}), undefined);
  assert.equal(await trackerWriteRoute(deps, "POST", "/api/tracker/A11-1/delete", { confirm: true }), undefined);
  assert.equal(await trackerWriteRoute(deps, "POST", "/api/queue/A11-1/decision", {}), undefined);
  assert.equal(await trackerWriteRoute(deps, "GET", "/api/tracker/A11-1/unlink", {}), undefined, "unlink is a POST");
  assert.equal(await trackerWriteRoute(deps, "GET", "/api/tracker/A11-1/text", {}), undefined, "the text is the read route's");
});

test("A11-554: fileWith is the write file_ticket makes: the label, the Decisions entry under the filer it is given, the filed report, and a limit refusal reported", async () => {
  const { tracker } = overTracker();
  const noted: string[] = [];
  const deps = { source: tracker as TicketSource, now: () => NOW, noteFiled: () => { noted.push("filed"); return null; }, noteRefused: (message: string) => { noted.push(message); return null; } };
  const [status, answer] = await fileWith(deps, { title: "stalled: A11-9", description: "Why.", priority: "none", parent: null, who: "the board", decision: "filed by the board from detector stalled" });
  assert.equal(status, 200);
  assert.deepEqual(answer, { key: "FAKE-1", url: "https://tracker.example.invalid/FAKE-1", team: "A11", label: "Ticket mode", title: "stalled: A11-9", heading: "## Decisions (the board, 2026-12-04)" });
  assert.equal(tracker.ticketOf("FAKE-1")?.description, "Why.\n\n## Decisions (the board, 2026-12-04)\n\n* **Decision:** filed by the board from detector stalled\n");
  assert.deepEqual(noted, ["filed"]);
  const refusing = { ...deps, source: { ...tracker, createTicket: async () => { throw new Error("usage limit exceeded"); } } as TicketSource };
  const [refused, refusal] = await fileWith(refusing, { title: "t", description: "d", priority: "none", parent: null, who: "the board", decision: "x" });
  assert.equal(refused, 502);
  assert.equal((refusal as { error: string }).error, "the tracker did not file the ticket: usage limit exceeded");
  assert.deepEqual(noted, ["filed", "usage limit exceeded"]);
});
