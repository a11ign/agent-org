// no-token: gh -- imports `work-gate.ts`, whose default readers spawn `gh`; the lanes are handed in, the per-tick reads are stubs and the code host is the fake (A11-160, step 6) with a recorder over what it is asked, so nothing is spawned (#4386)
/**
 * #4386: AN AGENT-ORG PULL REQUEST IS OWNED BY THE WORKER ITS ROW NAMES, and a fallback that still fires files its own defect.
 *
 * agent-org#436 (branch `agent/agent-org-two-copy-4371`, no labels, body `Row: a11ign/a11ign#4371`) and #437 (branch
 * `agent/triage-provider-4384`, `Closes: none`) each ordered `ceo` with NOBODY COULD BE NAMED while `worker-4371` / `worker-4384`
 * held the rows; `scopeTick` never ran the owner ladder at all. EVERY "falls back to ceo" assertion below is read against the
 * same fixture with ONE thing changed (the positive control for it): the first test of each group.
 */
import { test, after, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scopesOf } from "./work-gate/vocabulary.ts";
import { scopeTick } from "./work-gate/tick/tick-decisions-and-flags.ts";
import { withScopedPrOwners, resolverDefectOf } from "./work-gate/pr-owners.ts";
import { fileResolverDefects } from "./work-gate/causes/org-health-resolver-defects.ts";
import { sendToGitHub, unstampableRefusal, main as prOpen, EXIT_NOTHING_SENT } from "./pr-open.ts";
import { forgetActivation, substituteCodeHost } from "./plugins/active.ts";
import { createFakeCodeHost } from "./plugins/fakes/code-host.ts";
import { fakeRow } from "./plugins/fakes/code-host-rows.ts";

// The code host is the fake one (A11-160, step 9): what `pr-open` asks of it is a named operation of its rows, and a fake answers `fake-...` argument lists that name the step.
beforeEach(() => substituteCodeHost(createFakeCodeHost()));

// agent-org#519: the body is no longer an acceptance source, so the diff ADDS this file and `readFile` returns the text the body meant to carry.
const withAcceptanceFile = (body: string) => ({
  git: (args: string[]) => (args[0] === "diff" ? ".acceptance/agent~example-1.md" : "x"), readFile: () => body,
});

/** The private directories the filing tests wrote state into, removed when the file is done (`private-tmp` refuses a test that leaves one). */
const scratch: string[] = [];
after(() => { for (const dir of scratch) rmSync(dir, { recursive: true, force: true }); });

const HOME = "a11ign/a11ign";
const AGENT_ORG = "a11ign/agent-org";
const scope = scopesOf([{ tracker: [{ key: "", repo: HOME }], code: [{ key: "", repo: HOME }, { key: "agent-org", repo: AGENT_ORG }] }])
  .find((candidate) => candidate.key === "agent-org")!;

type Fixture = Record<string, any>;
const RED = [{ name: "ts", status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-10-09T05:50:00Z" }];
const row = (number: number, ...labels: string[]) => ({ number, labels: labels.map((name) => ({ name })) });
const claimed = (number: number, session: string) => row(number, "in-progress", `session:${session}`);
const LIVE_4371 = [claimed(4371, "worker-4371")];
// #1311: the identities are the test's own, not the host's: a same-repository pull request by a declared worker is INSIDE the gate's reach.
const DECLARED = { exact: ["a11ign-ai-workers"], pattern: [] };

/** agent-org#436 as the gate read it: no labels, no closing reference, the `Row:` form in the body. */
const pr436 = (over: Fixture = {}): Fixture => ({
  number: 436, repo: AGENT_ORG, repoKey: "agent-org", headRefOid: "ee84bda0cafe0000", isDraft: false, isCrossRepository: false, author: { login: "a11ign-ai-workers" }, statusCheckRollup: RED, labels: [],
  headRefName: "agent/agent-org-two-copy-4371", body: "Row: a11ign/a11ign#4371. Two comment-header edits.\n\n**Why.** a11ign/a11ign#4367 renamed the originals.",
  closingIssuesReferences: [], ...over,
});
/** The same pull request with NO name anywhere: the control every positive result below is read against. */
const nameless = (over: Fixture = {}) => pr436({ headRefName: "agent/agent-org-a-fix", body: "Two comment-header edits.", ...over });

const readings = {
  code: (prs: unknown[]) => ({ prs, required: null, baseTip: null, unarmed: null }),
  tracker: () => ({ claimedComments: [], epics: [], closedRows: [], closings: null }),
} as unknown as NonNullable<Parameters<typeof scopeTick>[3]>;

/** The `pr-checks-failing` order(s) a tick of the agent-org scope makes for these pull requests, with the primary's rows handed in as `home`. */
function failingOrders(prs: Fixture[], rows: Fixture[]) {
  const read = { prs, readyRows: [], promotableRows: [], chairmanBlocked: [], openRows: [], codeRepo: AGENT_ORG, trackerRepo: undefined,
    home: { rows, repo: HOME } } as unknown as Parameters<typeof scopeTick>[2];
  const tick = scopeTick(scope, { drain: false }, read, readings, DECLARED, { ownerlessAsk: false });
  return { orders: tick.orders.filter((order: Fixture) => order.cause === "pr-checks-failing"), defects: tick.defects };
}

const ownerOf = (prs: Fixture[], rows: Fixture[]) => failingOrders(prs, rows).orders.map((order: Fixture) => order.session);

test("(1) the #436 fixture is ordered to worker-4371 by the BRANCH NUMBER alone", () => {
  const { orders } = failingOrders([pr436({ body: "" })], LIVE_4371);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].session, "worker-4371");
  assert.match(orders[0].prompt, /its branch `agent\/agent-org-two-copy-4371` was claimed for row #4371/);
  assert.match(orders[0].prompt, /REPOSITORY `agent-org`/, "the order still says which repository its number belongs to");
});

test("(1) NEGATIVE: a branch number naming a row nobody holds is owner-gone to product-manager (#5201); no rows read keeps the fallback order to ceo", () => {
  for (const rows of [[row(4371, "in-progress")], [row(4371, "session:worker-4371")], [claimed(9999, "worker-9999")]]) {
    const { orders } = failingOrders([pr436({ body: "" })], rows);
    assert.equal(orders[0].session, "product-manager");
    assert.doesNotMatch(orders[0].prompt, /NOBODY COULD BE NAMED/);
  }
  const { orders } = failingOrders([pr436({ body: "" })], []);
  assert.equal(orders[0].session, "ceo");
  assert.match(orders[0].prompt, /NOBODY COULD BE NAMED/);
});

test("(2) the `Row:` line alone resolves it; the same line naming ANOTHER repository, or a bare #n, does not", () => {
  assert.deepEqual(ownerOf([nameless({ body: "Row: a11ign/a11ign#4371. Two edits." })], LIVE_4371), ["worker-4371"]);
  assert.deepEqual(ownerOf([nameless({ body: "- **Row:** a11ign/a11ign#4371" })], LIVE_4371), ["worker-4371"], "bold and bulleted spellings are read");
  assert.deepEqual(ownerOf([nameless({ body: "Row: a11ign/other#4371" })], LIVE_4371), ["ceo"], "a row of another repository is not the tracker's");
  assert.deepEqual(ownerOf([nameless({ body: "Row: #4371" })], LIVE_4371), ["ceo"], "a bare #n in an agent-org PR is an agent-org issue, the wrong-tracker match");
  assert.deepEqual(ownerOf([nameless({ body: "Two edits; see a11ign/a11ign#4371 for why." })], LIVE_4371), ["ceo"], "a mention on a line that states no row is prose");
});

test("(3) a `Closes a11ign/a11ign#4371` line alone resolves it, and so does GitHub's own closing reference", () => {
  assert.deepEqual(ownerOf([nameless({ body: "Closes a11ign/a11ign#4371\n" })], LIVE_4371), ["worker-4371"]);
  const ref = (repo: string) => ({ number: 4371, repository: { name: repo.split("/")[1], owner: { login: repo.split("/")[0] } } });
  assert.deepEqual(ownerOf([nameless({ closingIssuesReferences: [ref(HOME)] })], LIVE_4371), ["worker-4371"]);
  assert.deepEqual(ownerOf([nameless({ closingIssuesReferences: [ref(AGENT_ORG)] })], LIVE_4371), ["ceo"], "agent-org's own #4371 is not the tracker's");
});

test("(4) the second fixture, agent-org#437: no row line at all, the branch number alone", () => {
  const pr437 = nameless({ number: 437, headRefName: "agent/triage-provider-4384", body: "Closes: none -- a triage fix" });
  assert.deepEqual(ownerOf([pr437], [claimed(4384, "worker-4384")]), ["worker-4384"]);
  // #5201: row 4384 is not open in LIVE_4371, so it is closed and owner-gone, not "nobody could be named"
  assert.deepEqual(ownerOf([pr437], LIVE_4371), ["product-manager"], "control: the same PR with the claim held by another row");
});

test("(5) a PR with its own live session label is never touched, whatever its lines say", () => {
  const labelled = pr436({ labels: [{ name: "session:worker-77" }] });
  assert.deepEqual(ownerOf([labelled], LIVE_4371), ["worker-77"]);
  const [kept] = withScopedPrOwners([labelled], LIVE_4371, { rowsRepo: HOME });
  assert.equal(kept.rowOwner, undefined, "the row never outranks the label");
  const [resolved] = withScopedPrOwners([pr436()], LIVE_4371, { rowsRepo: HOME });
  assert.equal(resolved.rowOwner.session, "worker-4371", "control: the same PR unlabelled IS resolved");
});

test("(6) two different claimants across the lines are a split, not a guess", () => {
  const rows = [claimed(4371, "worker-4371"), claimed(4372, "worker-4372")];
  const split = pr436({ body: "Closes a11ign/a11ign#4372\nRow: a11ign/a11ign#4371" });
  assert.deepEqual(ownerOf([split], rows), ["ceo"]);
  assert.deepEqual(ownerOf([pr436({ body: "Closes a11ign/a11ign#4371\nRow: a11ign/a11ign#4371" })], rows), ["worker-4371"], "control: the same claimant twice is an answer");
  assert.deepEqual(failingOrders([split], rows).defects, [], "a split is a question the ladder was right to leave, not a resolver defect");
});

test("(7) a scope that declares no primary rows is returned as it was: nothing is invented from rows nobody read", () => {
  const read = { prs: [pr436()], readyRows: [], promotableRows: [], chairmanBlocked: [], openRows: [], codeRepo: AGENT_ORG, trackerRepo: undefined } as unknown as Parameters<typeof scopeTick>[2];
  const [order] = scopeTick(scope, { drain: false }, read, readings, DECLARED, { ownerlessAsk: false }).orders.filter((o: Fixture) => o.cause === "pr-checks-failing");
  assert.equal(order.session, "ceo");
});

// ---- (c): the fallback files its own defect ----

test("(8) resolverDefectOf: a PR that reached ceo while naming a live claimant IS a defect; one naming nobody, a dead claim, two claimants or an answered PR is not", () => {
  // The positive control: `pr436()` has NOT been through the ladder, so it stands at ceo's rung while its branch names a live claimant.
  assert.deepEqual(resolverDefectOf(pr436(), LIVE_4371, HOME), { repo: AGENT_ORG, number: 436, session: "worker-4371", row: 4371, via: "stated" });
  assert.equal(resolverDefectOf(pr436({ body: "" }), LIVE_4371, HOME)?.via, "branch");
  assert.equal(resolverDefectOf(nameless(), LIVE_4371, HOME), null, "truly nothing to resolve");
  assert.equal(resolverDefectOf(pr436(), [row(4371, "in-progress")], HOME), null, "the row is held by nobody");
  assert.equal(resolverDefectOf(pr436({ body: "Closes a11ign/a11ign#4372" }), [claimed(4371, "worker-4371"), claimed(4372, "worker-4372")], HOME), null, "two claimants");
  const [resolved] = withScopedPrOwners([pr436()], LIVE_4371, { rowsRepo: HOME });
  assert.equal(resolverDefectOf(resolved, LIVE_4371, HOME), null, "the ladder answered it");
  assert.equal(resolverDefectOf(pr436({ labels: [{ name: "session:worker-77" }] }), LIVE_4371, HOME), null, "its own label answers it");
});

/** A `run` for a reader that takes one: the fake code host acts on its own state, so a call to it means a reader reached for GitHub. */
const noGh = (): string => {
  throw new Error("the fake code host acts on its own state: no gh is run");
};
afterEach(() => forgetActivation());

/**
 * The fake code host standing in for GitHub, and a recorder over what the gate asks of it; `open` is the OPEN `resolver-defect` rows its world holds (A11-160, step 6: the filing is the code host's `ensureLabel`,
 * `fileLabelledRow` and `commentOnRow`, and what the plugin sends for them is asserted in `plugins/github/rows/gate-reads.test.ts`). `refuse` makes the first read throw, as a refused `gh` did.
 */
function recorder(open: number[], { refuse = false }: { refuse?: boolean } = {}) {
  const host = createFakeCodeHost();
  const world = host.rowsWorld;
  for (const number of open) world.rows.set(number, fakeRow(world, number, { labels: ["resolver-defect"] }));
  if (refuse) world.failures.set("readRowsByLabel", new Error("HTTP 502"));
  const calls: { kind: string; request: any }[] = [];
  const rows = host.rows as unknown as Record<string, (request: unknown) => unknown>;
  for (const [name, kind] of [["readRowsByLabel", "by-label read"], ["ensureLabel", "label create"], ["fileLabelledRow", "issue create"], ["commentOnRow", "issue comment"]] as const) {
    const operation = rows[name];
    rows[name] = (request) => { calls.push({ kind, request }); return operation(request); };
  }
  substituteCodeHost(host);
  return { calls, run: noGh, world };
}
/** What each recorded call was. */
const kindsOf = (calls: { kind: string }[]) => calls.map((call) => call.kind);
const defectOf = (number: number) => resolverDefectOf(pr436({ number }), LIVE_4371, HOME)!;

test("(9) fileResolverDefects: the first defect files ONE row, later ones comment on it, and a PR is written once", () => {
  const dir = mkdtempSync(join(tmpdir(), "resolver-defect-"));
  scratch.push(dir);
  const statePath = join(dir, "state.json");
  const log = () => {};
  const first = recorder([]);
  assert.equal(fileResolverDefects([defectOf(436)], { run: first.run, statePath, log }), 1);
  assert.deepEqual(kindsOf(first.calls), ["by-label read", "label create", "issue create"]);
  assert.deepEqual([first.calls[0].request.label, first.calls[0].request.state], ["resolver-defect", "OPEN"], "the open class row is asked for by its label, as a connection and not a search");
  assert.equal(first.calls[2].request.label, "resolver-defect", "the row carries the label");
  assert.match(first.calls[2].request.body, /a11ign\/agent-org#436/, "and names its fixture");
  const second = recorder([4400]);
  assert.equal(fileResolverDefects([defectOf(436), defectOf(437)], { run: second.run, statePath, log }), 1, "436 is remembered; 437 is new");
  assert.deepEqual(kindsOf(second.calls), ["by-label read", "issue comment"]);
  assert.equal(String(second.calls[1].request.number), "4400", "a later PR comments on the open class row");
  const third = recorder([4400]);
  assert.equal(fileResolverDefects([defectOf(436), defectOf(437)], { run: third.run, statePath, log }), 0);
  assert.deepEqual(third.calls, [], "once per pull request: nothing is asked for a PR already written");
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(statePath, "utf8"))), ["a11ign/agent-org#436", "a11ign/agent-org#437"]);
});

test("(10) a refused gh is said, not remembered, and retried; no defect means no call at all", () => {
  const dir = mkdtempSync(join(tmpdir(), "resolver-defect-"));
  scratch.push(dir);
  const statePath = join(dir, "state.json");
  const said: string[] = [];
  const refused = recorder([], { refuse: true });
  assert.equal(fileResolverDefects([defectOf(436)], { run: refused.run, statePath, log: (line) => said.push(line) }), 0);
  assert.match(said.join(""), /could not file a11ign\/agent-org#436 \(HTTP 502\); the next tick retries/);
  assert.equal(existsSync(statePath), false, "nothing was written, so the next tick asks again");
  const retried = recorder([]);
  assert.equal(fileResolverDefects([defectOf(436)], { run: retried.run, statePath, log: () => {} }), 1);
  const none = recorder([]);
  assert.equal(fileResolverDefects([], { run: none.run, statePath, log: () => {} }), 0);
  assert.deepEqual(none.calls, []);
});

// ---- (b): pr:open stamps, or refuses ----

test("(11) pr:open: a create with no nameable owner is REFUSED before anything is sent; a live one is stamped (and the label made when absent)", () => {
  assert.equal(unstampableRefusal("create", "ceo"), null, "control: a live session stamps");
  assert.match(unstampableRefusal("create", null)!, /REFUSED -- no session could be named as its owner[\s\S]*Closes <owner\/repo>#<n>[\s\S]*Nothing was sent/);
  assert.match(unstampableRefusal("create", "worker-0")!, /`worker-0` is not a live session/);
  assert.equal(unstampableRefusal("edit", null), null, "an edit never creates a label");

  const sent: string[][] = [];
  const err: string[] = [];
  const body = "## Acceptance\n\nnode -e \"process.exit(0)\"\n\nCloses: none -- a test fixture\n";
  const open = (owner: string | null) => prOpen(["create", "--draft", "--body", `${body}\nDraft-because: a test of the wrapper, not a review\n`], { run: (a) => { sent.push(a); }, ...withAcceptanceFile(body),
    prHead: () => ({ ref: "x", oid: "x" }), runAcceptance: () => 0, runMutation: () => 0, owner: () => owner, rowLabels: () => [],
    labelExists: () => false, out: () => {}, err: (line) => { err.push(line); } });
  assert.equal(open(null), EXIT_NOTHING_SENT);
  assert.equal(sent.length, 0, "nothing reached gh");
  assert.match(err.join(""), /pr-open: REFUSED -- no session could be named/);
  assert.equal(open("ceo"), 0);
  assert.deepEqual(sent.map((a) => a.slice(0, 2).join(" ")), ["fake-pull-write create", "fake-label-create session:ceo", "fake-label session:ceo"], "the label is created in the repository the PR is opened in, then stamped (the steps the code host builds; their real argument lists are plugins/github/rows/pullwork-rows.test.ts)");
  assert.ok(sent[2].includes("session:ceo"));
});

test("A11-464: the person's interactive session opens a draft with no Draft-because line, labelled with it and not armed; a worker session still needs the line", () => {
  const body = "## Acceptance\n\nnode -e \"process.exit(0)\"\n\nCloses: none -- a test fixture\n";
  const open = (owner: string | null, argv: string[]) => {
    const sent: string[][] = [];
    const err: string[] = [];
    const code = prOpen(["create", ...argv, "--body", body], { run: (a) => { sent.push(a); }, ...withAcceptanceFile(body),
      prHead: () => ({ ref: "x", oid: "x" }), runAcceptance: () => 0, runMutation: () => 0, owner: () => owner, rowLabels: () => [],
      labelExists: () => true, out: () => {}, err: (line) => { err.push(line); } });
    return { code, sent, said: err.join("") };
  };
  const draft = open("interactive", ["--draft"]);
  assert.equal(draft.code, 0, draft.said);
  assert.deepEqual(draft.sent.map((a) => a[0]), ["fake-pull-write", "fake-label"]);
  assert.ok(draft.sent[1].includes("session:interactive"));
  const ready = open("interactive", []);
  assert.deepEqual(ready.sent.map((a) => a[0]), ["fake-pull-write", "fake-label"], "a ready create of the interactive session is labelled, never armed: the person merges");
  const worker = open("ceo", ["--draft"]);
  assert.equal(worker.code, EXIT_NOTHING_SENT);
  assert.match(worker.said, /`--draft` without a reason/);
  const workerReady = open("ceo", []);
  assert.equal(workerReady.sent[0][0], "fake-pull-write");
  assert.ok(workerReady.sent.some((a) => a[0] === "fake-arm"), "control: a worker's ready create is armed");
});

test("(12) sendToGitHub is unchanged for a stamped create: the label step still runs after the arm", () => {
  const ran: string[][] = [];
  assert.equal(sendToGitHub("create", ["--draft"], { run: (a) => { ran.push(a); }, git: () => "", err: () => {}, owner: () => "ceo", labelExists: () => true }), 0);
  assert.deepEqual(ran.map((a) => a[0]), ["fake-pull-write", "fake-label"], "the create, then the label step (a draft is not armed)");
});
