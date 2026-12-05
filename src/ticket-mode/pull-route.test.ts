// no-token: none -- the code host and the tracker are the fakes in memory; nothing is spawned and no network is reached
// A11-477: the board's pull request routes read one in full, and close one only after the ticket's decision and its carry-over
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { createFakeCodeHost, type FakePull } from "../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { holdDecisions, releaseDecisions } from "./decisions-lock.ts";
import { ANSWER_CHARS } from "./pool-answer.ts";
import { carryOverText, pullRefOf, pullRoute, type PullRouteDeps } from "./pull-route.ts";
import type { TicketSource } from "./source.ts";

const NOW = new Date(2026, 11, 4, 12).getTime();
const REPOSITORY = "a11ign/lab";
const URL = `https://github.com/${REPOSITORY}/pull/7`;
const SUCCESSOR = `https://github.com/${REPOSITORY}/pull/9`;
const DECIDED = "## Problem\n\nSuperseded.\n\n## Decisions (the chairman, 2026-12-04)\n\n* **Decision:** Close a11ign/lab#7: superseded by a11ign/lab#9\n";
const SHA = (digit: string) => digit.repeat(40);
const WORK = { branch: "scratch/a11-477-close-check", commits: [{ sha: SHA("1"), subject: "feat: one" }, { sha: SHA("2"), subject: "test: two" }], files: ["scratch/a11-477.md", "src/a.ts"] };

/** A fake tracker holding A11-1 with `description`, a fake code host holding pull request 7 of `a11ign/lab` open with `WORK` (with `pull` laid over it), and the route over them. */
function board(description = DECIDED, source: Partial<TicketSource> = {}, pull: Partial<FakePull> = {}) {
  const tracker = createFakeTracker([fakeTicket("A11-1", { description })]);
  const host = createFakeCodeHost();
  host.seedPull(REPOSITORY, 7, { head: SHA("2"), files: WORK.files, closedWork: WORK, ...pull });
  host.seedPull(REPOSITORY, 9, { files: ["src/a.ts"] });
  const deps: PullRouteDeps = { source: { ...tracker, ...source }, now: () => NOW, codeHost: host, repositories: async () => [REPOSITORY, "a11ign/agent-org"] };
  const held = async (): Promise<string> => (await tracker.read("A11-1"))?.description ?? "";
  const close = async (body: Record<string, unknown>) => (await pullRoute(deps, "POST", "/api/pulls/close", body, new URLSearchParams()))!;
  const read = async (pull: string) => (await pullRoute(deps, "GET", "/api/pulls/record", {}, new URLSearchParams({ pull })))!;
  return { tracker, host, deps, held, close, read };
}

const CLOSE = { pull: "lab#7", key: "A11-1", successor: "a11ign/lab#9", confirm: true };

test("A11-477 refusal: a ticket whose Decisions do not decide to close the pull request is a 409, and nothing is read of it, written or closed", async () => {
  const { host, held, close } = board("## Decisions (the chairman, 2026-12-04)\n\n* **Decision:** Keep a11ign/lab#7 open.\n");
  const before = await held();
  assert.deepEqual(await close(CLOSE), [409, { error: "A11-1's Decisions record no decision to close a11ign/lab#7: record one first, for example with add_decision \"Close a11ign/lab#7: superseded by …\", then call close_pr again" }]);
  assert.deepEqual(host.calls, [], "the pull request is not read, listed or closed");
  assert.equal(await held(), before, "the description is unchanged");
  assert.equal(host.pullAt(URL)?.state, "open");
});

test("A11-477 full close: the carry-over is in the ticket's Decisions BEFORE the close, and the pull request is closed with a comment naming the key, the heading, the successor and the branch", async () => {
  const { host, held, close } = board();
  const original = host.closePull!;
  let atClose = "";
  host.closePull = async (url, comment) => { atClose = await held(); return original(url, comment); };
  const [status, answer] = await close(CLOSE);
  const heading = "## Decisions (Fake Person, 2026-12-04)";
  assert.deepEqual([status, answer], [200, { url: URL, key: "A11-1", heading, branch: WORK.branch, commits: 2, files: 2, filesComplete: true, successor: SUCCESSOR }]);
  const carryOver = `Closing ${URL} unmerged. Carry-over, the work only its branch \`${WORK.branch}\` has over \`main\` at 2222222: 2 commits (1111111 feat: one; 2222222 test: two) changing 2 files (scratch/a11-477.md, src/a.ts). `
    + `Compare: https://github.com/${REPOSITORY}/compare/main...${SHA("2")}. The branch is left in place.`;
  assert.ok(atClose.endsWith(`${heading}\n\n* **Decision:** ${carryOver}\n`), `the carry-over was recorded before the close:\n${atClose}`);
  assert.equal(await held(), atClose, "and nothing else was written");
  assert.deepEqual(host.closes.closed, [{ url: URL, comment: `Closed unmerged by agent-org, as decided in A11-1: "Close a11ign/lab#7: superseded by a11ign/lab#9". The work only this branch held (2 commits, 2 files) is carried over in A11-1's Decisions under "${heading}", `
    + `and continues in ${SUCCESSOR}. The branch \`${WORK.branch}\` is left in place.` }]);
  assert.deepEqual(host.calls, [`readPullRecord ${URL}`, `readOpenWork ${URL}`, `closePull ${URL}`], "the pull request is read, its work listed, then closed: no call deletes a branch");
});

test("A11-477: a close without confirm: true, without a key, or with a reference that names no pull request is a 400, and nothing is read", async () => {
  const { host, close } = board();
  assert.deepEqual(await close({ ...CLOSE, confirm: undefined }), [400, { error: "refused: closing a pull request needs confirm: true, so it is never done by a default or a guess" }]);
  assert.equal((await close({ ...CLOSE, key: "not a key" }))[0], 400);
  assert.match(String(((await close({ ...CLOSE, pull: "#7" }))[1] as { error: string }).error), /^pull must be a pull request's address/);
  assert.match(String(((await close({ ...CLOSE, successor: "nope#9" }))[1] as { error: string }).error), /^successor: no repository of the board is named nope/);
  assert.deepEqual(host.calls, []);
});

testEach("A11-477: a pull request that is not open, or whose work list the host cannot read, is refused, and nothing is recorded or closed: a pull request is never closed without a listed carry-over", [
  { name: "already closed", pull: { state: "closed" } satisfies Partial<FakePull>, said: [409, { error: "a11ign/lab#7 is already closed: nothing was recorded or closed" }] },
  { name: "no work list", pull: { closedWork: null } satisfies Partial<FakePull>, said: [503, { error: "could not list what a11ign/lab#7 holds: nothing was recorded or closed" }] },
], async ({ pull, said }) => {
  const { host, held, close } = board(DECIDED, {}, pull);
  assert.deepEqual(await close(CLOSE), said);
  assert.deepEqual([await held(), host.closes.closed], [DECIDED, []]);
});

test("A11-477: a carry-over the tracker will not write, or a ticket whose Decisions another write holds, closes nothing", async () => {
  const refusing = board(DECIDED, { updateTicketText: async () => { throw new Error("Linear is down"); } });
  assert.deepEqual(await refusing.close(CLOSE), [502, { error: "A11-1's Decisions could not be written (Linear is down): nothing was recorded" }]);
  assert.deepEqual(refusing.host.closes.closed, []);
  const busy = board();
  assert.ok(holdDecisions("A11-1"));
  try {
    assert.equal((await busy.close(CLOSE))[0], 409);
  } finally {
    releaseDecisions("A11-1");
  }
  assert.deepEqual(busy.host.closes.closed, []);
});

test("A11-477: a close the host refuses is a 502 that says the carry-over was recorded, and under which heading", async () => {
  const { host, held, close } = board();
  host.closes.refusals.set(URL, "Resource not accessible by integration (HTTP 403)");
  assert.deepEqual(await close(CLOSE), [502, { error: "the carry-over was recorded in A11-1's Decisions under \"## Decisions (Fake Person, 2026-12-04)\", but the code host did not close a11ign/lab#7: Resource not accessible by integration (HTTP 403)" }]);
  assert.match(await held(), /Carry-over, the work only its branch/);
});

test("A11-477: a ticket the tracker lacks is a 404, and a code host or a tracker without the operation is a 400 that names it", async () => {
  const { close } = board();
  assert.deepEqual(await close({ ...CLOSE, key: "A11-2" }), [404, { error: "the tracker has no ticket A11-2: nothing was closed" }]);
  const noWork = board();
  noWork.deps.codeHost.readOpenWork = undefined;
  assert.deepEqual(await noWork.close(CLOSE), [400, { error: "this instance's code host cannot readOpenWork (code host contract 4.4): nothing was recorded or closed" }]);
  const noText = board(DECIDED, { updateTicketText: undefined });
  assert.deepEqual(await noText.close(CLOSE), [400, { error: "this instance's tracker cannot edit a ticket's text, so the carry-over cannot be recorded: nothing was closed" }]);
});

test("A11-477: a pull request whose commits are all on its base records that it held nothing", async () => {
  const { host, held, close } = board();
  host.pullAt(URL)!.closedWork = { branch: WORK.branch, commits: [], files: [] };
  assert.equal((await close(CLOSE))[0], 200);
  assert.match(await held(), /\* \*\*Decision:\*\* Closing https:\/\/github\.com\/a11ign\/lab\/pull\/7 unmerged\. Carry-over: none, every commit is on `main`\. The branch `scratch\/a11-477-close-check` is left in place\.\n$/);
});

test("A11-477: a carry-over too long for a Decisions entry is cut by whole items, files first, and keeps the compare link that holds them all", () => {
  const pull = { url: URL, repository: REPOSITORY, number: 7, short: "a11ign/lab#7" };
  const commits = Array.from({ length: 60 }, (_, at) => ({ sha: String(at).padStart(40, "c"), subject: `feat: commit number ${at} ${"x".repeat(60)}` }));
  const files = Array.from({ length: 300 }, (_, at) => `src/a/long/path/to/file-${at}.ts`);
  const text = carryOverText({ number: 7, url: URL, base: "main", branch: "b", head: SHA("f"), commits, files, filesComplete: false }, pull);
  assert.ok(text.length <= ANSWER_CHARS, `${text.length} characters`);
  assert.match(text, /changing 300 files \(and 300 more\) \(the host listed part of the files\)\./, "every file is cut before a commit is");
  assert.match(text, /60 commits \(c{7} feat: commit number 0 x+; .*; and \d+ more\)/);
  assert.ok(text.endsWith(`Compare: https://github.com/${REPOSITORY}/compare/main...${SHA("f")}. The branch is left in place.`));
});

testEach("a bare repo#n is resolved against the board's repositories by the name after the slash", [
  { name: "one match", ref: "lab#7", repositories: ["a11ign/lab", "a11ign/agent-org"], said: { pull: { url: URL, repository: REPOSITORY, number: 7, short: "a11ign/lab#7" } } },
  { name: "an address", ref: `${URL}/`, repositories: [], said: { pull: { url: URL, repository: REPOSITORY, number: 7, short: "a11ign/lab#7" } } },
  { name: "owner/repo#n", ref: " a11ign/lab#007 ", repositories: [], said: { pull: { url: URL, repository: REPOSITORY, number: 7, short: "a11ign/lab#7" } } },
  { name: "none", ref: "nope#7", repositories: ["a11ign/lab"], said: { error: "no repository of the board is named nope (the board's repositories are a11ign/lab): name it as owner/repo#7" } },
  { name: "several", ref: "lab#7", repositories: ["a11ign/lab", "other/lab"], said: { error: "lab names 2 of the board's repositories (a11ign/lab, other/lab): name it as owner/repo#7" } },
], ({ ref, repositories, said }) => {
  assert.deepEqual(pullRefOf(ref, repositories), said);
});

test("A11-477: the read route answers the record, a 400 for a bad reference or a host without the read, and a 503 for one it cannot read", async () => {
  const { host, read, deps } = board();
  const [status, record] = await read("lab#7");
  assert.equal(status, 200);
  assert.deepEqual([(record as { url: string }).url, (record as { overlapping: { url: string }[] }).overlapping.map(({ url }) => url)], [URL, [SUCCESSOR]], "pull request 9 changes src/a.ts too");
  assert.equal((await read("7"))[0], 400);
  host.pullAt(URL)!.record = null;
  assert.deepEqual(await read(URL), [503, { error: "could not read a11ign/lab#7 from the code host: it may not exist, or the host did not answer" }]);
  deps.codeHost.readPullRecord = undefined;
  assert.deepEqual(await read(URL), [400, { error: "this instance's code host cannot read a pull request in full (its plugin does not implement readPullRecord, code host contract 4.4)" }]);
});

test("A11-477: any other request is not the pull route's", async () => {
  const { deps } = board();
  assert.equal(await pullRoute(deps, "POST", "/api/pulls/record", {}, new URLSearchParams()), undefined);
  assert.equal(await pullRoute(deps, "GET", "/api/pulls/close", {}, new URLSearchParams()), undefined);
  assert.equal(await pullRoute(deps, "GET", "/api/pulls", {}, new URLSearchParams()), undefined);
});
