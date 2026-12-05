/**
 * no-token: none -- the board is a fake, in memory or on 127.0.0.1, and the tracker is the fake in memory; no real instance, tracker or network is reached
 *
 * A11-507: `ticket` with `text: true` shows the ticket's Decisions, the rest of its description and its newest comments within 2 KB, and a ticket with no run is read from the tracker
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { testEach } from "../lib/test-each.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import type { RunEvent } from "../ticket-mode/queue/run-log.ts";
import { mcpRoutes } from "../ticket-mode/mcp-routes.ts";
import type { TicketTextRead } from "../ticket-mode/tracker-read-route.ts";
import { boardClientOf } from "./board-client.ts";
import { HOUR, NOW, PR_2017_RUN } from "./board-cases.test.support.ts";
import { CONCISE_BYTES } from "./cap.ts";
import { fakeBoard, type Routes, serveFakeBoard } from "./fake-board.test.support.ts";
import { readTools } from "./read-tools.ts";
import { boardTools } from "./server.ts";
import { DETAIL_LINE, splitDecisions } from "./ticket-text.ts";

const KEY = "k".repeat(48);
const CHAIRMAN = "## Decisions (the chairman, 2026-12-04)\n\n* **Decision:** keep the route";
const PLANNER = "## Decisions (the planner, 2026-12-05)\n\n* **Decision:** an After-merge check";

testEach("A11-507: the Decisions split takes each `## Decisions (...)` section to the next `## ` heading, newest last, and keeps the rest", [
  { name: "none", description: "## Problem\n\nIt is red.\n", decisions: [], rest: "## Problem\n\nIt is red." },
  { name: "one, in the middle", description: `## Problem\n\nRed.\n\n${CHAIRMAN}\n\n## Out of scope\n\n* more\n`, decisions: [CHAIRMAN], rest: "## Problem\n\nRed.\n\n## Out of scope\n\n* more" },
  { name: "several, one ending the description", description: `Intro.\n\n${CHAIRMAN}\n\n### Kept inside\n\n* a\n\n${PLANNER}\n`, decisions: [`${CHAIRMAN}\n\n### Kept inside\n\n* a`, PLANNER], rest: "Intro." },
  { name: "a heading inside a code fence is not one", description: "```\n## Decisions (x, y)\n```\n", decisions: [], rest: "```\n## Decisions (x, y)\n```" },
], ({ description, decisions, rest }) => {
  assert.deepEqual(splitDecisions(description), { decisions, rest });
});

const LONG = `## Problem\n\n${"The board reads the tracker for every ticket it shows. ".repeat(190)}\n\n${CHAIRMAN}\n\n${PLANNER}\n`;
const COMMENTS = Array.from({ length: 40 }, (_, n) => ({ author: `Person ${n}`, createdAt: new Date(NOW - (40 - n) * HOUR).toISOString(), body: `Comment number ${n}.\nIts second line.` }));
const TEXT: TicketTextRead = { key: "A11-390", title: "Merge the gate fix", url: "https://linear.app/a11ign/issue/A11-390", status: "In Progress", description: LONG, comments: { items: COMMENTS, complete: true } };
const LOG: RunEvent[] = Array.from({ length: 14 }, (_, n) => ({ kind: "round", cause: "asked", reason: `round ${n}`, at: NOW - (14 - n) * HOUR }) as unknown as RunEvent);
const RUN = { entry: { ...PR_2017_RUN, ticket: { ...PR_2017_RUN.ticket, title: "Merge the gate fix" } }, runLog: LOG };

const ROUTES: Routes = {
  "GET /api/queue/A11-390": RUN,
  "GET /api/tracker/A11-390/text": TEXT,
  "GET /api/queue/A11-700": () => [404, { error: "no run A11-700 on the queue" }],
  "GET /api/tracker/A11-700/text": { ...TEXT, key: "A11-700", title: "Not on the board", status: "Todo", url: "https://linear.app/a11ign/issue/A11-700", description: `Short.\n\n${CHAIRMAN}\n`, comments: null },
  "GET /api/queue/A11-999": () => [404, { error: "no run A11-999 on the queue" }],
  "GET /api/tracker/A11-999/text": () => [404, { error: "the tracker has no ticket A11-999" }],
  "GET /api/queue/A11-500": () => [503, { error: "the queue is being written" }],
};

/** `ticket` over a fake board of `routes`, called with `args`: its answer and the paths it read. */
async function ticket(args: Record<string, unknown>, routes: Routes = ROUTES) {
  const board = fakeBoard(routes);
  const tool = readTools({ board, now: () => NOW }).find(({ name }) => name === "ticket");
  assert.ok(tool);
  return { ...(await tool.call(args)), paths: board.calls.map(({ path }) => path) };
}

test("A11-507: text: true keeps the answer under 2 KB with a 10 KB description and 40 comments: the Decisions kept, the newest three comments, and the detail line", async () => {
  const { text, isError, paths } = await ticket({ key: "A11-390", text: true });
  assert.equal(isError, undefined);
  assert.ok(Buffer.byteLength(text, "utf8") <= CONCISE_BYTES, `${Buffer.byteLength(text, "utf8")} bytes`);
  const lines = text.split("\n");
  assert.deepEqual(lines.slice(0, 2), ["A11-390: Merge the gate fix", "Phase: finished; status: awaiting-review; outcome: ready-pr"], "the run's lines first");
  assert.ok(!lines.some((line) => line.startsWith("Run log")), "without the run-log tail");
  assert.ok(text.includes(`Decisions:\n${CHAIRMAN}\n${PLANNER}\nDescription:\n## Problem`), text);
  assert.match(text, /Description:\n## Problem\n\nThe board reads .*…\nComments/s, "the rest of the description is cut, with an ellipsis");
  assert.ok(lines.includes("Comments (last 3 of 40):"), text);
  assert.deepEqual(lines.filter((line) => line.startsWith("- Person")), ["- Person 37, 3 h 0 min ago: Comment number 37. Its second line.", "- Person 38, 2 h 0 min ago: Comment number 38. Its second line.",
    "- Person 39, 1 h 0 min ago: Comment number 39. Its second line."]);
  assert.equal(lines.at(-1), DETAIL_LINE);
  assert.deepEqual(paths, ["/api/queue/A11-390", "/api/tracker/A11-390/text"]);
});

test("A11-507: when the Decisions do not all fit, the oldest are left out first, with a line that says how many", async () => {
  const sections = Array.from({ length: 12 }, (_, n) => `## Decisions (person ${n}, 2026-12-0${(n % 9) + 1})\n\n* **Decision:** ${"a reason that runs on ".repeat(8)}${n}`);
  const routes = { ...ROUTES, "GET /api/tracker/A11-390/text": { ...TEXT, description: `Short.\n\n${sections.join("\n\n")}\n`, comments: { items: [], complete: true } } };
  const { text } = await ticket({ key: "A11-390", text: true }, routes);
  assert.ok(Buffer.byteLength(text, "utf8") <= CONCISE_BYTES);
  const left = /\((\d+) older Decisions sections left out\)/.exec(text);
  assert.ok(left, text);
  const kept = sections.slice(Number(left[1]));
  assert.ok(kept.length > 0 && text.includes(kept.join("\n")), "the newest sections are kept whole, in order");
  assert.ok(!text.includes(sections[0]), "the oldest is left out");
  assert.match(text, /Comments: none\n/);
  assert.equal(text.split("\n").at(-1), DETAIL_LINE);
});

test("A11-507: a ticket with no run on the board is answered from the tracker: its title, state and address, and with text: true its Decisions", async () => {
  const { text, isError, paths } = await ticket({ key: "A11-700" });
  assert.deepEqual({ text, isError }, { text: "A11-700: Not on the board\nState: Todo; no run on the board\nhttps://linear.app/a11ign/issue/A11-700", isError: undefined });
  assert.deepEqual(paths, ["/api/queue/A11-700", "/api/tracker/A11-700/text"]);
  const withText = await ticket({ key: "A11-700", text: true });
  assert.equal(withText.text, ["A11-700: Not on the board", "State: Todo; no run on the board", "https://linear.app/a11ign/issue/A11-700",
    "Decisions:", CHAIRMAN, "Description:", "Short.", "Comments not read: this instance's tracker reads no comments"].join("\n"), "nothing was cut, so no detail line");
});

test("A11-507: a ticket neither the board nor the tracker has is refused with the tracker route's sentence, and any other queue failure as before", async () => {
  assert.deepEqual(await ticket({ key: "A11-999" }), { text: "the tracker has no ticket A11-999", isError: true, paths: ["/api/queue/A11-999", "/api/tracker/A11-999/text"] });
  assert.deepEqual(await ticket({ key: "A11-500", text: true }), { text: "the queue is being written", isError: true, paths: ["/api/queue/A11-500"] });
});

test("A11-507: a run without text: true is answered as before, and the tracker is not read", async () => {
  const { text, paths } = await ticket({ key: "A11-390" });
  assert.ok(text.split("\n").includes("Run log (last 10 of 14):"), text);
  assert.deepEqual(paths, ["/api/queue/A11-390"]);
  const detail = await ticket({ key: "A11-390", detail: true });
  assert.deepEqual(JSON.parse(detail.text), JSON.parse(JSON.stringify(RUN)));
  assert.deepEqual(detail.paths, ["/api/queue/A11-390"]);
});

test("A11-507: text: true with detail: true answers valid JSON with the run, the whole description and every comment", async () => {
  const { text } = await ticket({ key: "A11-390", text: true, detail: true });
  const parsed = JSON.parse(text) as { run: unknown; ticket: { description: string; key: string }; comments: unknown[]; complete: boolean };
  assert.deepEqual(parsed.run, JSON.parse(JSON.stringify(RUN)));
  assert.deepEqual([parsed.ticket.key, parsed.ticket.description], ["A11-390", LONG]);
  assert.deepEqual([parsed.comments, parsed.complete], [COMMENTS, true]);
  const none = JSON.parse((await ticket({ key: "A11-700", text: true, detail: true })).text) as Record<string, unknown>;
  assert.deepEqual([none.run, none.comments, none.complete], [null, null, null]);
});

test("A11-507: a detail too large drops the oldest comments, never the description, and says how to read them", async () => {
  const many = Array.from({ length: 400 }, (_, n) => ({ author: "P", createdAt: new Date(NOW - (400 - n) * HOUR).toISOString(), body: `${n} ${"x".repeat(900)}` }));
  const routes = { ...ROUTES, "GET /api/tracker/A11-700/text": { ...TEXT, key: "A11-700", comments: { items: many, complete: true } } };
  const parsed = JSON.parse((await ticket({ key: "A11-700", text: true, detail: true }, routes)).text) as { ticket: { description: string }; comments: { body: string }[]; omitted: { comments: { dropped: number; get: string } } };
  assert.equal(parsed.ticket.description, LONG);
  assert.ok(parsed.omitted.comments.dropped > 0);
  assert.equal(parsed.comments[0].body, many[parsed.omitted.comments.dropped].body, "the oldest were dropped");
  assert.equal(parsed.comments.at(-1)?.body, many.at(-1)?.body, "the newest kept");
});

test("A11-507 acceptance: ticket with text: true goes MCP to HTTP to the board's route to the fake tracker, and shows the Decisions of a ticket with no run", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-462", { title: "A ticket with Decisions", description: `## Problem\n\nRed.\n\n${CHAIRMAN}\n` })]);
  tracker.discuss("A11-462", { author: "the chairman", createdAt: new Date(NOW - HOUR).toISOString(), body: "Still wanted." });
  const deps = { source: tracker, now: () => NOW, codeHost: createFakeCodeHost(), repositories: async () => [] };
  const answer = await whileServed({
    "GET /api/queue/A11-462": () => [404, { error: "no run A11-462 on the queue" }],
    "GET /api/tracker/A11-462/text": async () => (await mcpRoutes(deps, "GET", "/api/tracker/A11-462/text", {})) ?? [404, { error: "no route" }],
  }, (port) => boardTools(boardClientOf(port, KEY), () => NOW).find(({ name }) => name === "ticket")!.call({ key: "A11-462", text: true }));
  assert.equal(answer.isError, undefined, answer.text);
  assert.ok(answer.text.includes(`Decisions:\n${CHAIRMAN}\n`), answer.text);
  assert.match(answer.text, /Comments \(last 1 of 1\):\n- the chairman, 1 h 0 min ago: Still wanted\.$/);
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
