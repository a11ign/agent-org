// no-token: none -- Linear is a recorded `fetch` that answers GraphQL from pages in order; nothing reaches Linear
import { test } from "node:test";
import assert from "node:assert/strict";
import { FREE_PLAN_ISSUE_LIMIT, MOST_PAGES } from "./archive.ts";
import { LINEAR_API, linearSource } from "./linear.ts";

/** A Linear that answers each GraphQL request with the next of `pages`, recording each request's query and variables. */
function linear(pages: unknown[]) {
  const sent: { query: string; variables: Record<string, unknown> }[] = [];
  const fetch = (async (url: string, init: RequestInit = {}) => {
    assert.equal(url, LINEAR_API);
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(pages.shift() ?? { errors: [{ message: "no page left" }] }), { status: 200 });
  }) as typeof globalThis.fetch;
  return { fetch, sent };
}

const ids = (count: number, from = 0) => Array.from({ length: count }, (_, i) => ({ id: `uuid-${from + i}` }));
const page = (nodes: unknown[], endCursor: string | null) => ({ data: { issues: { nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } } } });

test("A11-535: activeTicketCount pages every issue not archived, by id alone, and answers the free plan's limit", async () => {
  const { fetch, sent } = linear([page(ids(250), "c1"), page(ids(24, 250), null)]);
  assert.deepEqual(await linearSource({ key: "k", fetch }).activeTicketCount!(), { active: 274, limit: 250 });
  assert.equal(FREE_PLAN_ISSUE_LIMIT, 250);
  assert.equal(sent[0].query, "query($after: String) { issues(first: 250, after: $after) { nodes { id } pageInfo { hasNextPage endCursor } } }", "no filter, and archived issues left out, as Linear counts them");
  assert.ok(!sent[0].query.includes("includeArchived"), "an archived issue is not counted against the limit");
  assert.deepEqual(sent.map(({ variables }) => variables), [{ after: null }, { after: "c1" }], "the second page is asked for after the first's cursor");
});

test("A11-535: a count past the most pages it reads answers that many pages' worth, far past the limit, and asks no further", async () => {
  const { fetch, sent } = linear(Array.from({ length: MOST_PAGES + 1 }, (_, i) => page(ids(250), `c${i}`)));
  assert.deepEqual(await linearSource({ key: "k", fetch }).activeTicketCount!(), { active: MOST_PAGES * 250, limit: 250 });
  assert.equal(sent.length, MOST_PAGES);
});

const closedNode = (identifier: string, closed: Readonly<{ completedAt?: string; canceledAt?: string }>, openChildren = 0) =>
  ({ identifier, completedAt: closed.completedAt ?? null, canceledAt: closed.canceledAt ?? null, children: { nodes: ids(openChildren) } });

test("A11-535: closedTickets reads completed and canceled issues not archived, keeps those closed before the time, and counts each one's open sub-issues", async () => {
  const { fetch, sent } = linear([
    page([closedNode("A11-1", { completedAt: "2026-11-20T10:00:00.000Z" }, 1), closedNode("A11-2", { canceledAt: "2026-11-21T10:00:00.000Z" })], "c1"),
    page([closedNode("A11-3", { completedAt: "2026-12-04T10:00:00.000Z" }), closedNode("A11-4", {})], null),
  ]);
  const closed = await linearSource({ key: "k", fetch }).closedTickets!(Date.parse("2026-11-28T00:00:00.000Z"));
  assert.deepEqual(closed, [
    { key: "A11-1", closedAt: Date.parse("2026-11-20T10:00:00.000Z"), openChildren: 1 },
    { key: "A11-2", closedAt: Date.parse("2026-11-21T10:00:00.000Z"), openChildren: 0 },
  ], "one closed since, and one with no time it closed, are left out");
  assert.match(sent[0].query, /filter: \{ state: \{ type: \{ in: \["completed", "canceled"\] \} \} \}/);
  assert.match(sent[0].query, /children\(first: 50, filter: \{ state: \{ type: \{ nin: \["completed", "canceled", "duplicate"\] \} \} \}\)/, "only open sub-issues are counted");
  assert.ok(!sent[0].query.includes("includeArchived"), "an issue already archived is not listed again");
  assert.deepEqual(sent[1].variables, { after: "c1" });
});

const found = (archivedAt: string | null) => ({ data: { issues: { nodes: [{ id: "uuid-7", archivedAt }] } } });

test("A11-535: archive reads the issue by key, archived ones included, and archives it by id", async () => {
  const { fetch, sent } = linear([found(null), { data: { issueArchive: { success: true } } }]);
  await linearSource({ key: "k", fetch }).archive!("A11-7");
  assert.match(sent[0].query, /includeArchived: true/);
  assert.deepEqual(sent[0].variables, { team: "A11", number: 7 });
  assert.equal(sent[1].query, "mutation($id: String!) { issueArchive(id: $id) { success } }");
  assert.deepEqual(sent[1].variables, { id: "uuid-7" });
});

test("A11-535: archive of an issue already archived writes nothing, and of a key with no issue throws, naming the lookup", async () => {
  const already = linear([found("2026-12-05T10:00:00.000Z")]);
  await linearSource({ key: "k", fetch: already.fetch }).archive!("A11-7");
  assert.equal(already.sent.length, 1, "no mutation was sent");
  const none = linear([{ data: { issues: { nodes: [] } } }]);
  await assert.rejects(linearSource({ key: "k", fetch: none.fetch }).archive!("A11-404"), /^Error: Linear matched no ticket for A11-404 \(filter: team key A11, number 404, archived tickets included\)$/);
});

test("A11-535: archive throws when Linear answers success false, since a mutation it did not carry out says so only there", async () => {
  const { fetch } = linear([found(null), { data: { issueArchive: { success: false } } }]);
  await assert.rejects(linearSource({ key: "k", fetch }).archive!("A11-7"), /^Error: Linear did not archive A11-7$/);
});

test("A11-535: the reads of a ticket's blockers and relations ask for archived tickets too, since the board archives a blocker once it has been closed a week", async () => {
  const blockers = linear([{ data: { k0: { nodes: [{ inverseRelations: { nodes: [] } }] } } }]);
  await linearSource({ key: "k", fetch: blockers.fetch }).blockers!(["A11-1"]);
  assert.match(blockers.sent[0].query, /inverseRelations\(includeArchived: true\)/);
  const adding = linear([{ data: { issues: { nodes: [{ id: "uuid-1", inverseRelations: { nodes: [{ type: "blocks", issue: { identifier: "A11-2" } }] } }] } } }]);
  await linearSource({ key: "k", fetch: adding.fetch }).addBlockers!("A11-1", ["A11-2"]);
  assert.match(adding.sent[0].query, /inverseRelations\(includeArchived: true\)/);
  assert.equal(adding.sent.length, 1, "an archived blocker already recorded is not recorded again");
  const linking = linear([{ data: { issues: { nodes: [{ id: "uuid-1", relations: { nodes: [{ type: "related", relatedIssue: { identifier: "A11-2" } }] }, inverseRelations: { nodes: [] } }] } } }, { data: { issues: { nodes: [{ id: "uuid-2" }] } } }]);
  assert.deepEqual(await linearSource({ key: "k", fetch: linking.fetch }).link!("A11-1", "A11-2", "related"), { added: false });
  assert.match(linking.sent[0].query, /relations\(includeArchived: true\).*inverseRelations\(includeArchived: true\)/);
});
