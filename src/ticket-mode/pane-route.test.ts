// no-token: none -- the pool's pane read is an injected function over the recorded panes in `fixtures/pane/`; nothing is spawned and no network is reached
// A11-479: `GET /api/pane` answers the end of a run's terminal, redacted with the instance's leak patterns, with the prompt it shows; each refusal says what is allowed
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { PANE_FIXTURES, type PaneFixture, paneFixture, PRIVATE_ADDRESS } from "./fixtures/pane/pane-fixtures.ts";
import { mcpRoutes } from "./mcp-routes.ts";
import { type PaneRead, type PaneRouteDeps, paneRoute } from "./pane-route.ts";
import { type PaneTail, PaneReadFailure } from "./pool-pane-read.ts";

const NOW = Date.parse("2026-12-04T21:01:10Z");

const tailOf = (fixture: PaneFixture): PaneTail => ({ key: "A11-467", phase: "running", workspace: "w7", pane: "w7-1", text: paneFixture(fixture) });

/** The route's answer to `GET /api/pane?<query>`, over `pane`. */
const ask = (query: string, pane?: PaneRouteDeps["pane"]) => paneRoute({ now: () => NOW, pane }, "GET", "/api/pane", {}, new URLSearchParams(query));

testEach("a bad key or line count is a 400 that says what is allowed, and asks the pool nothing", [
  { name: "no key", query: "", error: /^key must be a ticket's key/ },
  { name: "a key with a slash", query: "key=A11-1/x", error: /^key must be a ticket's key/ },
  { name: "no lines but zero", query: "key=A11-1&lines=0", error: /^lines must be a whole number from 1 to 200; 40 when not given$/ },
  { name: "over 200 lines", query: "key=A11-1&lines=201", error: /^lines must be a whole number from 1 to 200/ },
  { name: "a fraction", query: "key=A11-1&lines=2.5", error: /^lines must be a whole number/ },
  { name: "an empty count", query: "key=A11-1&lines=", error: /^lines must be a whole number/ },
], async ({ query, error }) => {
  const asked: string[] = [];
  const answer = await ask(query, async (key) => { asked.push(key); return null; });
  assert.equal(answer?.[0], 400);
  assert.match((answer?.[1] as { error: string }).error, error);
  assert.deepEqual(asked, []);
});

test("a key with no run is a 404, a failed herdr read a 502 that names herdr, and a pool with no pane read a 501", async () => {
  assert.deepEqual(await ask("key=A11-999", async () => null), [404, { error: "A11-999 has no run on the board" }]);
  const failed = await ask("key=A11-467", async () => { throw new PaneReadFailure("herdr could not read A11-467's pane: pane_not_found"); });
  assert.deepEqual(failed, [502, { error: "herdr could not read A11-467's pane: pane_not_found" }]);
  assert.deepEqual(await ask("key=A11-467"), [501, { error: "this board's pool reads no pane" }]);
});

test("an error that is not herdr's is not dressed as one", async () => {
  await assert.rejects(ask("key=A11-467", async () => { throw new TypeError("a bug"); }), /a bug/);
});

testEach("the 200 record over each recorded pane carries its place, the lines asked for, its redacted text and when it was read", PANE_FIXTURES.map((fixture) => ({ name: fixture, fixture })), async ({ fixture }) => {
  const asked: Array<[string, number]> = [];
  const answer = await ask("key=A11-467&lines=60", async (key, lines) => { asked.push([key, lines]); return tailOf(fixture); });
  assert.equal(answer?.[0], 200);
  const read = answer?.[1] as PaneRead;
  assert.deepEqual(asked, [["A11-467", 60]]);
  assert.deepEqual({ key: read.key, phase: read.phase, workspace: read.workspace, pane: read.pane, lines: read.lines, readAt: read.readAt },
    { key: "A11-467", phase: "running", workspace: "w7", pane: "w7-1", lines: 60, readAt: NOW });
  assert.equal(typeof read.text, "string");
});

test("lines default to 40", async () => {
  const asked: number[] = [];
  await ask("key=A11-467", async (_key, lines) => { asked.push(lines); return tailOf("idle"); });
  assert.deepEqual(asked, [40]);
});

test("the trust pane reads as a trust prompt; the safety pane as a safety prompt; an idle or working pane as none", async () => {
  const promptOf = async (fixture: PaneFixture) => ((await ask("key=A11-467", async () => tailOf(fixture)))?.[1] as PaneRead).prompt;
  assert.equal((await promptOf("trust"))?.kind, "trust");
  assert.equal((await promptOf("safety-rm"))?.kind, "safety");
  assert.equal(await promptOf("idle"), null);
  assert.equal(await promptOf("working-with-lan-address"), null);
});

test("the leak pane's text holds [redacted: …] and not the address, and the record counts it", async () => {
  const read = (await ask("key=A11-467", async () => tailOf("working-with-lan-address")))?.[1] as PaneRead;
  assert.ok(!read.text?.includes(PRIVATE_ADDRESS));
  assert.match(read.text ?? "", /\[redacted: private LAN IPv4 address\]/);
  assert.deepEqual(read.redactions, [{ name: "private LAN IPv4 address", count: 1 }]);
});

test("a run with no pane answers no text with the pool's why, nothing redacted and no prompt", async () => {
  const answer = await ask("key=A11-500", async () => ({ key: "A11-500", phase: "queued", workspace: null, pane: null, text: null, why: "A11-500 is queued: its run has no terminal yet" }));
  assert.deepEqual(answer, [200, { key: "A11-500", phase: "queued", workspace: null, pane: null, why: "A11-500 is queued: its run has no terminal yet", lines: 40, text: null, redactions: [], prompt: null, readAt: NOW }]);
});

test("the route answers only GET /api/pane: a POST, or another path, gets no answer", async () => {
  const pane = async () => tailOf("idle");
  assert.equal(await paneRoute({ now: () => NOW, pane }, "POST", "/api/pane", {}, new URLSearchParams("key=A11-467")), undefined);
  assert.equal(await paneRoute({ now: () => NOW, pane }, "GET", "/api/panes", {}, new URLSearchParams("key=A11-467")), undefined);
});

test("the MCP routes serve it, through the pool's pane read they are given", async () => {
  const answer = await mcpRoutes({ source: {} as never, now: () => NOW, codeHost: {} as never, repositories: async () => [], pane: async () => tailOf("trust") }, "GET", "/api/pane", {}, new URLSearchParams("key=A11-467"));
  assert.equal(answer?.[0], 200);
  assert.equal((answer?.[1] as PaneRead).prompt?.kind, "trust");
});
