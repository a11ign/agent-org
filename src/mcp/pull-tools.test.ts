// no-token: none -- the board is a fake, in memory or on 127.0.0.1, and the code host and tracker are the fakes in memory; no real instance, GitHub, tracker or network is reached
// A11-477: pr reads a pull request in full, and close_pr closes one only after salvaging it, both through the board's code host
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import type { PullRecord } from "../plugins/contracts/code-host-pull-record.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { mcpRoutes } from "../ticket-mode/mcp-routes.ts";
import { boardClientOf } from "./board-client.ts";
import { CONCISE_BYTES, DETAIL_BYTES } from "./cap.ts";
import { type Call, fakeBoard, type Routes, serveFakeBoard } from "./fake-board.test.support.ts";
import { pullTools } from "./pull-tools.ts";
import { boardTools } from "./server.ts";

const KEY = "k".repeat(48);
const NOW = new Date(2026, 11, 4, 12).getTime();
const URL = "https://github.com/a11ign/lab/pull/7";
const HEAD = "2".repeat(40);

const RECORD: PullRecord = {
  url: URL, repository: "a11ign/lab", number: 7, title: "feat: scratch", body: "What it does.\n\nWhy it does it.", author: "a-person", state: "open", draft: true, base: "main", branch: "scratch/x", head: HEAD,
  merge: { mergeable: "conflicting", mergeState: "DIRTY", reviewDecision: "changes-requested", armed: false, queued: false },
  reviews: [{ author: "reviewer", state: "APPROVED", at: "2026-12-04T09:00:00Z", commit: "1".repeat(40), body: "ok", url: `${URL}#r1` }, { author: "reviewer", state: "CHANGES_REQUESTED", at: "2026-12-04T10:00:00Z", commit: HEAD, body: "no", url: `${URL}#r2` }],
  inlineComments: [{ author: "reviewer", path: "src/a.ts", line: 3, at: "2026-12-04T10:00:00Z", body: "why?", url: `${URL}#c1`, resolved: false }, { author: "reviewer", path: "src/a.ts", line: 4, at: "2026-12-04T10:01:00Z", body: "nit", url: `${URL}#c2`, resolved: true }],
  checks: [{ name: "gate", status: "COMPLETED", conclusion: "FAILURE", required: true, detailsUrl: null }, { name: "lint", status: "COMPLETED", conclusion: "SUCCESS", required: false, detailsUrl: null }, { name: "e2e", status: "IN_PROGRESS", conclusion: null, required: false, detailsUrl: null }],
  files: ["src/a.ts", "scratch/a11-477.md"], filesComplete: true,
  overlapping: [{ url: "https://github.com/a11ign/lab/pull/9", number: 9, title: "feat: the successor", branch: "b9", sharedFiles: ["src/a.ts", "scratch/a11-477.md"] }], overlapComplete: true,
};

const ROUTES: Routes = {
  "GET /api/pulls/record?pull=lab%237": RECORD,
  "POST /api/pulls/close": (body) => [200, { url: URL, key: body.key, heading: "## Decisions (the chairman, 2026-12-04)", branch: "scratch/x", commits: 1, files: 1, filesComplete: true }],
};

/** The tool `name` over a fake board, called with `args`: its answer and the calls it sent. */
async function call(name: string, args: Record<string, unknown>, routes: Routes = ROUTES): Promise<Readonly<{ text: string; isError?: boolean; calls: Call[] }>> {
  const board = fakeBoard(routes);
  const tool = pullTools({ board }).find((each) => each.name === name);
  assert.ok(tool, name);
  return { ...(await tool.call(args)), calls: board.calls };
}

test("A11-477: pr reads the record from the board's route and answers the head, merge state, checks, reviews, comments, files, overlap and body in a few lines", async () => {
  const answer = await call("pr", { pull: "lab#7" });
  assert.deepEqual(answer.calls, [{ method: "GET", path: "/api/pulls/record?pull=lab%237" }]);
  assert.equal(answer.text, [
    `a11ign/lab#7 "feat: scratch" by a-person, open, draft: main ← scratch/x at 2222222`,
    "merge: conflicting, DIRTY, review changes-requested, not armed, not queued",
    "checks: 1 green, 1 red (gate), 1 pending; required red: gate",
    "reviews: reviewer CHANGES_REQUESTED",
    "2 inline comments (1 unresolved)",
    "2 files changed",
    "overlaps a11ign/lab#9 \"feat: the successor\" on src/a.ts, +1",
    "body:", "What it does.", "Why it does it.",
  ].join("\n"));
});

test("A11-477: pr's concise answer stays under 2 KB for a record with 300 files and 100 comments, and detail: true is valid JSON within 200 KB", async () => {
  const big: PullRecord = { ...RECORD, body: "line\n".repeat(500), files: Array.from({ length: 300 }, (_, at) => `src/file-${at}.ts`),
    inlineComments: Array.from({ length: 100 }, (_, at) => ({ ...RECORD.inlineComments[0], body: "x".repeat(3000), url: `${URL}#c${at}` })),
    overlapping: Array.from({ length: 10 }, (_, at) => ({ ...RECORD.overlapping[0], number: 20 + at })) };
  const routes: Routes = { "GET /api/pulls/record?pull=lab%237": big };
  const concise = await call("pr", { pull: "lab#7" }, routes);
  assert.ok(Buffer.byteLength(concise.text) <= CONCISE_BYTES, `${Buffer.byteLength(concise.text)} bytes`);
  assert.match(concise.text, /^100 inline comments \(100 unresolved\)$/m);
  assert.match(concise.text, /and \d+ more: call again with detail: true for all of them$/);
  const detail = await call("pr", { pull: "lab#7", detail: true }, routes);
  assert.ok(Buffer.byteLength(detail.text) <= DETAIL_BYTES, `${Buffer.byteLength(detail.text)} bytes`);
  const parsed = JSON.parse(detail.text) as PullRecord & { omitted?: Record<string, { dropped: number }> };
  assert.equal(parsed.url, URL);
  assert.ok((parsed.omitted?.inlineComments?.dropped ?? 0) > 0, "the oldest inline comments are dropped first, and the answer says how many");
  assert.deepEqual(parsed.files.length, 300, "the files are kept while the comments alone bring it under the cap");
});

test("A11-477: close_pr sends the close with confirm and answers one line naming the carry-over and the branch left in place", async () => {
  const answer = await call("close_pr", { pull: "lab#7", key: "A11-1", successor: "lab#9", who: "the chairman", confirm: true });
  assert.deepEqual(answer.calls, [{ method: "POST", path: "/api/pulls/close", body: { pull: "lab#7", key: "A11-1", successor: "lab#9", who: "the chairman", confirm: true } }]);
  assert.deepEqual({ text: answer.text, isError: answer.isError },
    { text: `closed ${URL}; carry-over (1 commits, 1 files) recorded in A11-1's Decisions under "## Decisions (the chairman, 2026-12-04)"; branch scratch/x left in place`, isError: undefined });
});

testEach("close_pr refuses without confirm: true, or with a malformed argument, sending nothing", [
  { name: "no confirm", args: { pull: "lab#7", key: "A11-1" }, said: /^refused: closing lab#7 needs confirm: true, so it is never done by a default or a guess$/ },
  { name: "confirm false", args: { pull: "lab#7", key: "A11-1", confirm: false }, said: /^refused: closing lab#7 needs confirm: true/ },
  { name: "no key", args: { pull: "lab#7", confirm: true }, said: /^key must be a ticket's key/ },
  { name: "no pull", args: { key: "A11-1", confirm: true }, said: /^pull must be a non-empty string$/ },
], async ({ args, said }) => {
  const answer = await call("close_pr", args);
  assert.equal(answer.isError, true);
  assert.match(answer.text, said);
  assert.deepEqual(answer.calls, []);
});

test("A11-477: the board's refusal is answered unchanged", async () => {
  const refusal = "A11-1's Decisions record no decision to close a11ign/lab#7: record one first, for example with add_decision \"Close a11ign/lab#7: superseded by …\", then call close_pr again";
  const answer = await call("close_pr", { pull: "lab#7", key: "A11-1", confirm: true }, { "POST /api/pulls/close": () => [409, { error: refusal }] });
  assert.deepEqual({ text: answer.text, isError: answer.isError }, { text: refusal, isError: true });
});

test("A11-477: pr is a read-only open-world tool, and close_pr is destructive, open-world, and requires confirm", () => {
  const tools = pullTools({ board: fakeBoard({}) });
  assert.deepEqual(tools.map(({ name, annotations }) => [name, annotations?.readOnlyHint, annotations?.destructiveHint, annotations?.openWorldHint]), [["pr", true, undefined, true], ["close_pr", false, true, true]]);
  assert.deepEqual((tools[1].inputSchema as { required: string[] }).required, ["pull", "key", "confirm"]);
});

test("A11-477 done-when, before merge: close_pr goes MCP to HTTP to the board's route to the fake GitHub and the fake tracker: the carry-over is written, the pull request closed, the branch left", async () => {
  const tracker = createFakeTracker([fakeTicket("A11-9", { description: "Scratch.\n\n## Decisions (the chairman, 2026-12-04)\n\n* **Decision:** Close a11ign/lab#7: A11-477 close_pr check\n" })]);
  const host = hostWithScratchPull();
  const deps = { source: tracker, now: () => NOW, codeHost: host, repositories: async () => ["a11ign/lab"] };
  const route = async (method: string, path: string, body: Record<string, unknown>) => {
    const [bare, query = ""] = path.split("?");
    return (await mcpRoutes(deps, method, bare, body, new URLSearchParams(query))) ?? [404, { error: "no route" }] as const;
  };
  const served = await serveFakeBoard({
    "GET /api/pulls/record?pull=lab%237": () => route("GET", "/api/pulls/record?pull=lab%237", {}),
    "POST /api/pulls/close": (body) => route("POST", "/api/pulls/close", body),
  }, KEY);
  try {
    await assertReadThenClosed(served.port, { tracker, host });
  } finally {
    await served.close();
  }
});

test("A11-477: the only way to GitHub is the board's code host: the MCP server and the pull route run no program and import no GitHub plugin", () => {
  for (const file of ["./pull-tools.ts", "./server.ts", "./board-client.ts", "../ticket-mode/pull-route.ts", "../ticket-mode/pull-close-decision.ts"]) {
    const source = readFileSync(new globalThis.URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /from "node:child_process"|plugins\/github|\bgh\(/, `${file} reaches GitHub only through the board's code host`);
  }
});

/** `pr` then `close_pr` through the board on `port`: the carry-over is written to `tracker`, and `host`'s pull request is closed with its branch left. */
async function assertReadThenClosed(port: number, { tracker, host }: Readonly<{ tracker: ReturnType<typeof createFakeTracker>; host: ReturnType<typeof createFakeCodeHost> }>): Promise<void> {
  const tools = boardTools(boardClientOf(port, KEY));
  const read = await tools.find(({ name }) => name === "pr")!.call({ pull: "lab#7" });
  assert.match(read.text, /^a11ign\/lab#7 "Pull request 7" by fake-author, open: main ← scratch\/a11-477-close-check at 2222222\n.*\n.*\n.*\n.*\n1 files changed/);
  const closed = await tools.find(({ name }) => name === "close_pr")!.call({ pull: "lab#7", key: "A11-9", confirm: true });
  assert.deepEqual(closed, { text: `closed ${URL}; carry-over (1 commits, 1 files) recorded in A11-9's Decisions under "## Decisions (Fake Person, 2026-12-04)"; branch scratch/a11-477-close-check left in place` });
  assert.match((await tracker.read("A11-9"))?.description ?? "", /\* \*\*Decision:\*\* Closing https:\/\/github\.com\/a11ign\/lab\/pull\/7 unmerged\. Carry-over, the work only its branch `scratch\/a11-477-close-check` has over `main` at 2222222: 1 commits \(2222222 chore: scratch\) changing 1 files \(scratch\/a11-477\.md\)\./);
  assert.equal(host.pullAt(URL)?.state, "closed");
  assert.match(host.closes.closed[0]?.comment ?? "", /^Closed unmerged by agent-org, as decided in A11-9: "Close a11ign\/lab#7: A11-477 close_pr check"\. .* The branch `scratch\/a11-477-close-check` is left in place\.$/);
  assert.ok(!host.calls.some((made) => /branch|ref/i.test(made)), "no call of the code host touches a branch");
}

/** A fake code host with `a11ign/lab#7` open, its branch holding one commit of one scratch file. */
function hostWithScratchPull(): ReturnType<typeof createFakeCodeHost> {
  const host = createFakeCodeHost();
  host.seedPull("a11ign/lab", 7, { head: HEAD, files: ["scratch/a11-477.md"], closedWork: { branch: "scratch/a11-477-close-check", commits: [{ sha: HEAD, subject: "chore: scratch" }], files: ["scratch/a11-477.md"] } });
  return host;
}
