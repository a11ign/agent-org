/**
 * no-token: none -- the tracker is the fake in memory; nothing is spawned and no network is reached
 *
 * A11-507: the board's read of a ticket's own text answers through the tracker's source, and a comment read that fails does not fail it
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import type { TicketSource } from "./source.ts";
import { trackerReadRoute } from "./tracker-read-route.ts";

const DESCRIPTION = "## Problem\n\nIt is red.\n\n## Decisions (the chairman, 2026-12-05)\n\n* **Decision:** keep it\n";

/** A fake tracker holding A11-1 with two comments, written newest first, and the route over it; `over` replaces operations of the source. */
function overTracker(over: Partial<TicketSource> = {}) {
  const tracker = createFakeTracker([fakeTicket("A11-1", { title: "Red", description: DESCRIPTION, status: "In Progress" })]);
  tracker.discuss("A11-1", { author: "Dan", createdAt: "2026-12-05T10:00:00.000Z", body: "Second." });
  tracker.discuss("A11-1", { author: "Ann", createdAt: "2026-12-04T09:00:00.000Z", body: "First." });
  const deps = { source: { ...tracker, ...over } as TicketSource };
  const get = (path: string) => trackerReadRoute(deps, { method: "GET", path });
  return { tracker, get };
}

test("A11-507: the text of a ticket is its title, address, state and whole description, and every comment oldest first", async () => {
  const { get } = overTracker();
  assert.deepEqual(await get("/api/tracker/A11-1/text"), [200, {
    key: "A11-1", title: "Red", url: "https://tracker.example.invalid/A11-1", status: "In Progress", description: DESCRIPTION,
    comments: { items: [{ author: "Ann", createdAt: "2026-12-04T09:00:00.000Z", body: "First." }, { author: "Dan", createdAt: "2026-12-05T10:00:00.000Z", body: "Second." }], complete: true },
  }]);
});

test("A11-507: a source without readComments answers comments: null, and the description still", async () => {
  const { get } = overTracker({ readComments: undefined });
  const [status, answer] = (await get("/api/tracker/A11-1/text"))!;
  assert.equal(status, 200);
  assert.deepEqual([(answer as { description: string }).description, (answer as { comments: unknown }).comments, "commentsFailure" in (answer as object)], [DESCRIPTION, null, false]);
});

test("A11-507: comments the tracker refuses do not fail the read: the description is answered, with why the comments are missing", async () => {
  const { get } = overTracker({ readComments: async () => { throw new Error("Linear answered 503\nstack"); } });
  const [status, answer] = (await get("/api/tracker/A11-1/text"))!;
  assert.equal(status, 200);
  assert.deepEqual(answer, { key: "A11-1", title: "Red", url: "https://tracker.example.invalid/A11-1", status: "In Progress", description: DESCRIPTION, comments: null, commentsFailure: "Linear answered 503" });
});

test("A11-507: a ticket the tracker has none of is a 404, and a tracker that cannot be read a 503 with its first line", async () => {
  assert.deepEqual(await overTracker().get("/api/tracker/A11-404/text"), [404, { error: "the tracker has no ticket A11-404" }]);
  const down = overTracker({ read: async () => { throw new Error("fetch failed\ncause"); } });
  assert.deepEqual(await down.get("/api/tracker/A11-1/text"), [503, { error: "could not read A11-1 from the tracker: fetch failed" }]);
});

test("A11-507: the route answers only GET of a ticket's text", async () => {
  const { tracker } = overTracker();
  const deps = { source: tracker };
  assert.equal(await trackerReadRoute(deps, { method: "POST", path: "/api/tracker/A11-1/text" }), undefined);
  assert.equal(await trackerReadRoute(deps, { method: "GET", path: "/api/tracker/A11-1" }), undefined);
  assert.equal(await trackerReadRoute(deps, { method: "GET", path: "/api/tracker/A11-1/text/more" }), undefined);
  assert.equal(await trackerReadRoute(deps, { method: "GET", path: "/api/queue/A11-1" }), undefined);
});
