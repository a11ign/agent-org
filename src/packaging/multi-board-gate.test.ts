// no-token: gh -- imports `work-gate.ts` and `wake.ts`, whose default readers spawn `gh`; the rows of a tracker are read from the fake code host's world (one world per tracker repository), the gate's executor is handed a `run` that records its argument lists and answers the open pull request list, and every per-tick read is a stub, so nothing is spawned (#2618)
/**
 * #2618 (child 3c of #69): THE GATE AND WAKE ENUMERATE EVERY REPOSITORY THE PROJECT DECLARES, AND A SEAT NAME CANNOT COLLIDE ACROSS TWO.
 *
 * ADR 0040, decision 2. A pull request or row number is only unique WITHIN a repository, so with a second one declared `reviewer-7` names two
 * pull requests and `engineers/ready-row-unclaimed/7` names two rows -- one ledger key, so a `RESET` written for one would silence the other.
 * The grammar, and where each half is asserted below:
 *
 *   name        `<role>-<n>` for the EMPTY key (the primary project's first repository), `<role>-<key>-<n>` otherwise
 *   ledger key  the bare `<n>` for the empty key, `<key>#<n>` otherwise -- so the primary's wake ledger, its `VOIDED` markers and the handoff queue
 *               are read by the new code with NO conversion and by the old code unchanged, which is what makes a rollback a unit edit
 *
 * POSITIVE CONTROLS ARE IN THIS FILE, AND EACH NAMES THE ASSERTION IT SERVES (`.claude/rules/guards-and-assertions.md`). Every "distinct" claim is
 * made over a NON-EMPTY population: the recorded fixture, the ledger sample, the two-scope order lists and the second tracker's ready rows each
 * carry an explicit `length > 0` before anything is compared to them, so a gate that emitted nothing cannot equal an empty fixture.
 */
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { decide, readLanes, scopeTick, unreadLanes } from "../work-gate/tick/tick-decisions-and-flags.ts";
import { scopesOf } from "../work-gate/vocabulary.ts";
import { greenUnarmedOrders } from "../work-gate/pr-orders/pr-gate-readings.ts";
import { performActions } from "../work-gate/orders.ts";
import { forgetActivation, substituteCodeHost } from "../plugins/active.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { ledgerLine, readLedger } from "../wake/session-endings.ts";
import { readLedgerDeliveries, stuckRowOf } from "../wake/merge-queue-wait.ts";
import { reviewerMismatch, orderPullRequest, orderPullRequestRef, noReviewCheckoutFor, isReviewerOrder, liveReviewers } from "../wake/reviewer-tokens-and-checkouts.ts";
import { rowOfOrder } from "../wake/release-line-and-seats.ts";
import { isPerRowInstance } from "../wake/fyi-delivery-and-limits.ts";
import { codeRepositoryOf } from "../wake/exit-and-limits.ts";
import { parityOwner, reviewerSeat, reviewerInstance, reviewerInstanceNumber, seatName, subjectRef, subjectMention }
  from "../review-attribution.ts";

const GREEN = [{ name: "ci", status: "COMPLETED", conclusion: "SUCCESS" }];
const RED = [{ name: "ci", status: "COMPLETED", conclusion: "FAILURE" }];
const HEAD = "abc12345deadbeefcafe000011112222";
// #1311: a same-repository pull request by a declared worker is INSIDE, and the identities are this file's own (`DECLARED`), not the host's.
const DECLARED = { exact: ["a11ign-ai-workers"], pattern: [] };
const pr = (number: number, extra: Record<string, unknown> = {}) => ({ number, isDraft: true, headRefOid: HEAD, statusCheckRollup: GREEN, isCrossRepository: false,
  author: { login: "a11ign-ai-workers" }, comments: [], labels: [], ...extra });
/** A body a claim accepts (a Region, an Acceptance and an Open-check), so a Ready row is OFFERED and not reported incomplete. */
const COMPLETE_BODY = "## Region\n\n```\nsrc/x.ts\n```\n\n## Acceptance\n\n```bash\ntrue\n```\n\n## Open-check\n\n```\ntrue\n```\n";
/** A row of a tracker's world, as `fakeWorlds` is told it. */
const rowOf = (number: number, title = `row ${number}`) => ({ number, title });
const row = (number: number, extra: Record<string, unknown> = {}) => ({ number, title: `row ${number}`, labels: [{ name: "ready" }], ...extra });
type Order = { session: string, cause: string, subject: string, discriminator: string, causeKey: string, prompt: string, title?: string,
  action?: Record<string, unknown> };
const asOrders = (orders: unknown) => orders as Order[];
/** A ledger reader that returns `text`, typed as the `readFileSync` the ledger functions default to. */
const reads = (text: string) => (() => text) as never;

// --- THE TWO PROJECTS ------------------------------------------------------------------------------------------------------------

/** The primary project (empty key) and a second one (key `other`), each with a code repository and a tracker. */
const PRIMARY_DECLARATION = { tracker: [{ key: "", repo: "acme/main" }], code: [{ key: "", repo: "acme/main" }] };
const OTHER_DECLARATION = { tracker: [{ key: "other", repo: "acme/other" }], code: [{ key: "other", repo: "acme/other" }] };

afterEach(() => forgetActivation());

/**
 * The world of each repository: the rows a tracker holds (Ready ones, and the open list's) in a fake code host of its own, and the open pull requests the gate's executor is told when it reads that repository's
 * list. A scope reads the tracker it is of, so `activate(scope)` installs the host of THAT tracker's repository before the lanes are read (the Ready rows are the world's, whatever the aim of the `run`);
 * the open pull request list is still the executor's own read: the code host builds its arguments (a stand-in line in the fake) and `run` answers the repository it was AIMED at, which `calls` records.
 */
function fakeWorlds(byRepo: Record<string, { prs?: unknown[] | Error, ready?: { number: number; title: string }[], open?: { number: number; title: string }[] }>) {
  const calls: { args: string[], repo: string | undefined }[] = [];
  const hosts = new Map<string, ReturnType<typeof createFakeCodeHost>>();
  for (const [repo, answers] of Object.entries(byRepo)) {
    const host = createFakeCodeHost();
    host.rowsWorld.repo = repo;
    for (const [labels, list] of [[["ready"], answers.ready ?? []], [[], answers.open ?? []]] as const) {
      for (const { number, title } of list) {
        const held = host.rowsWorld.rows.get(number);
        if (held !== undefined) { held.labels = [...new Set([...held.labels, ...labels])]; continue; }
        host.rowsWorld.rows.set(number, { number, title, body: COMPLETE_BODY, state: "OPEN", labels: [...labels], createdAt: "2026-10-01T00:00:00Z", closedAt: null, comments: [], blockedBy: [], onBoard: false, boardStatus: null });
      }
    }
    hosts.set(repo, host);
  }
  const run = (args: string[], repo?: string) => {
    calls.push({ args, repo });
    const value = byRepo[repo ?? "acme/main"].prs;
    if (args[0] !== "fake-open-pull-list") return "[]";
    if (value instanceof Error) throw value;
    return JSON.stringify(value ?? []);
  };
  const activate = (scope: ReturnType<typeof scopesOf>[number]) => substituteCodeHost(hosts.get(scope.tracker?.repo ?? scope.code?.repo ?? "acme/main")!);
  return { run, calls, activate };
}

/** A fake of the per-tick reads, deliberately partial: the real ones return more fields than these tests read. */
type Readings = NonNullable<Parameters<typeof scopeTick>[3]>;
const NO_READINGS = { code: (prs: unknown[]) => ({ prs, required: null, baseTip: null, unarmed: null }),
  tracker: () => ({ claimedComments: [], epics: [], closedRows: [], closings: null }) } as unknown as Readings;

/** One scope's orders, made the way `main` makes them: the lanes through `readLanes`, then `decide` (the per-tick extras stubbed). */
function ordersOf(scope: ReturnType<typeof scopesOf>[number], gh: ReturnType<typeof fakeWorlds>) {
  gh.activate(scope);
  const lanes = readLanes(scope, gh.run);
  return { lanes, tick: scopeTick(scope, { drain: false }, lanes, NO_READINGS, DECLARED) };
}

test("the scopes: one per KEY, the primary's (empty) key FIRST, and a key declared twice REFUSES naming it", () => {
  const scopes = scopesOf([OTHER_DECLARATION, PRIMARY_DECLARATION]);
  assert.deepEqual(scopes.map((s) => s.key), ["", "other"], "the primary is first whatever order the declarations came in");
  assert.deepEqual(scopes[1], { key: "other", code: { repo: "acme/other" }, tracker: { repo: "acme/other" } });
  // A layer repository has code and NO tracker of its own (ADR 0040, decision 2): the absent half is `null`, never the primary's.
  const layer = scopesOf([PRIMARY_DECLARATION, { tracker: [], code: [{ key: "layer", repo: "acme/layer" }] }]);
  assert.deepEqual(layer[1], { key: "layer", code: { repo: "acme/layer" }, tracker: null });
  // The one-project list has exactly one scope, and it is the primary's -- the population `main` ticks itself.
  assert.deepEqual(scopesOf([PRIMARY_DECLARATION]).map((s) => s.key), [""]);
  // NEGATIVES: the same key twice in one list of two declarations, and the EMPTY key claimed by a second project.
  assert.throws(() => scopesOf([PRIMARY_DECLARATION, OTHER_DECLARATION, OTHER_DECLARATION]), /key `other` declares a tracker repository twice/);
  assert.throws(() => scopesOf([PRIMARY_DECLARATION, { tracker: [], code: [{ key: "", repo: "acme/x" }] }]), /key \(empty\) declares a code repository twice/);
});

// --- THE COLLISION: PR 7 IN TWO REPOSITORIES ------------------------------------------------------------------------------------

const SAME_NUMBER = 7;

test("DONE-WHEN 1: with two projects, one open pull request in each with the SAME number yields two seats, two cause keys and two ledger keys", () => {
  const gh = fakeWorlds({ "acme/main": { prs: [pr(SAME_NUMBER)] }, "acme/other": { prs: [pr(SAME_NUMBER)] } });
  const [primary, other] = scopesOf([PRIMARY_DECLARATION, OTHER_DECLARATION]);
  const mine = asOrders(ordersOf(primary, gh).tick.orders);
  const theirs = asOrders(ordersOf(other, gh).tick.orders);
  // POSITIVE CONTROL: each scope emitted its reviewer order, or every "distinct" below compares two empty lists.
  assert.equal(mine.length, 1, "the primary's PR 7 is awaiting a verdict");
  assert.equal(theirs.length, 1, "and so is the other repository's PR 7");
  assert.deepEqual([mine[0].session, theirs[0].session], ["reviewer-7", "reviewer-other-7"], "two seats: `reviewer-<n>` and `reviewer-<key>-<n>`");
  assert.equal(mine[0].causeKey, "reviewer-7/draft-awaiting-verdict/pr-7/abc12345");
  assert.equal(theirs[0].causeKey, "reviewer-other-7/draft-awaiting-verdict/pr-other#7/abc12345");
  assert.notEqual(mine[0].causeKey, theirs[0].causeKey, "two cause keys");
  // THE LEDGER KEY, as the ledger writes it: the bare number for the primary, `<key>#<n>` for the other.
  const keys = [mine[0], theirs[0]].map((o) => ledgerLine(1, o.causeKey).trim().split("\t")[1]);
  assert.equal(new Set(keys).size, 2, "two ledger keys");
  assert.deepEqual(keys.map((k) => /pr-([a-z#0-9-]+)\//.exec(k)?.[1]), ["7", "other#7"], "the subject token is `<n>` and `<key>#<n>`");
  assert.equal(subjectRef("", 7), "7");
  assert.equal(subjectRef("other", 7), "other#7");
  // Tagged in, and only the OTHER is tagged: the primary's pull request is byte-for-byte what `gh` returned.
  assert.equal("repoKey" in mine[0], false);
  assert.match(theirs[0].prompt, /REPOSITORY `other` \(code `acme\/other`, rows `acme\/other`\)/, "and the prompt says which repository a bare `gh` number belongs to");
  assert.match(theirs[0].prompt, /^Draft other#7 at `abc12345`/, "the mention is `<key>#<n>`, not a bare `#7` the reader would take for the primary's");
});

test("the collision holds over EVERY cause: the same fixture in two repositories shares no cause key, and differs only in the naming", () => {
  const { BUSY_INPUT } = fixtures();
  const tag = <T extends object>(list: T[], key: string) => list.map((item) => ({ ...item, repoKey: key, repo: `acme/${key}` }));
  const asKey = (input: ReturnType<typeof fixtures>["BUSY_INPUT"], key: string) => ({ ...input, prs: tag(input.prs, key), readyRows: tag(input.readyRows, key), answerOwed: tag(input.answerOwed, key),
    openRows: tag(input.openRows, key), key, repo: `acme/${key}` });
  const primary = asOrders(decide(BUSY_INPUT));
  const other = asOrders(decide(asKey(BUSY_INPUT, "other") as Parameters<typeof decide>[0]));
  assert.equal(primary.length, RECORDED_BUSY.length, "POSITIVE CONTROL: the fixture emits exactly the recorded orders -- thirteen, across eight causes, not a handful");
  assert.equal(other.length, primary.length, "the same causes fire for the same facts, in either repository");
  const primaryKeys = new Set(primary.map((o) => o.causeKey));
  const shared = other.filter((o) => primaryKeys.has(o.causeKey)).map((o) => o.causeKey);
  assert.deepEqual(shared, [], "NO cause key is shared: a `RESET` or a delivery for one repository can never silence the other");
  // What differs is the NAMING and nothing else: strip the key back out of the other's and it IS the primary's.
  const unkeyed = (o: Order) => ({ ...o, causeKey: o.causeKey.replaceAll("other#", "").replaceAll("reviewer-other-", "reviewer-"),
    session: o.session.replace("reviewer-other-", "reviewer-"), subject: o.subject.replaceAll("other#", ""), discriminator: o.discriminator.replaceAll("other#", "") });
  assert.deepEqual(other.map((o) => unkeyed(o).causeKey), primary.map((o) => o.causeKey));
  assert.deepEqual(other.map((o) => unkeyed(o).session), primary.map((o) => o.session));
  assert.deepEqual(other.map((o) => unkeyed(o).discriminator), primary.map((o) => o.discriminator));
  // EVERY subject number of the other repository carries the key -- none is left bare to collide.
  for (const o of other) assert.ok(/other#/.test(o.causeKey) || !/\/(?:row-|pr-|epic-)?\d+(?:[/:]|$)/.test(o.causeKey), `${o.causeKey} carries a bare number`);
  assert.ok(other.some((o) => o.session === "reviewer-other-101"), "and the reviewer seat is `reviewer-<key>-<n>`");
});

test("the seat grammar: `<role>-<n>` for the empty key and `<role>-<key>-<n>` otherwise, READ from the right, and `reviewer-2` retired for that one name only", () => {
  assert.equal(seatName("reviewer", "", 12), "reviewer-12");
  assert.equal(seatName("reviewer", "agent-org", 12), "reviewer-agent-org-12");
  assert.equal(seatName("worker", "agent-org", 7), "worker-agent-org-7");
  assert.equal(parityOwner(7), "reviewer-7");
  assert.deepEqual([1, 2, 3].map(parityOwner), ["reviewer-1", "reviewer-2", "reviewer-3"], "`map` hands parityOwner an index, which must NOT become a key");
  assert.equal(reviewerSeat({ number: 7 }), "reviewer-7");
  assert.equal(reviewerSeat({ repoKey: "", number: 7 }), "reviewer-7");
  assert.equal(reviewerSeat({ repoKey: "nvda-worker", number: 12 }), "reviewer-nvda-worker-12");
  assert.equal(subjectMention({ number: 7 }), "#7");
  assert.equal(subjectMention({ repoKey: "agent-org", number: 7 }), "agent-org#7");
  // Round trip and the parse from the right.
  for (const [key, n] of [["", 7], ["agent-org", 12], ["nvda-worker", 3], ["a1", 40]] as const) {
    assert.deepEqual(reviewerInstance(reviewerSeat({ repoKey: key, number: n })), { key, number: n }, `${key || "(empty)"}#${n} round-trips`);
  }
  assert.equal(reviewerInstance("reviewer-2"), null, "the retired standing pane is no instance");
  assert.deepEqual(reviewerInstance("reviewer-agent-org-2"), { key: "agent-org", number: 2 }, "and the retirement is of that ONE name");
  for (const notOne of ["reviewer", "reviewer-x", "reviewer-a-3-12", "worker-agent-org-7", "reviewer-", "reviewer-agent-org-0"]) {
    assert.equal(reviewerInstance(notOne), null, `${notOne} is no reviewer instance (a key ending in -<digits> would parse two ways)`);
  }
  // The number-only reader answers for the PRIMARY alone: another repository's bare number names the wrong pull request.
  assert.equal(reviewerInstanceNumber("reviewer-7"), 7);
  assert.equal(reviewerInstanceNumber("reviewer-agent-org-7"), null);
});

// --- THE LEDGER: BYTE-IDENTICAL FOR THE PRIMARY -----------------------------------------------------------------------------------

/**
 * A recorded sample of the LIVE wake ledger, read 2026-09-26 from `~/.cache/a11ign/wake-ledger` (4,971 lines): one line of each shape the ADR names
 * -- `.../N`, `.../row-N`, `.../N:STATE`, `.../pr-N/head`, a recipient, the no-clear field, and the three markers.
 */
const LEDGER_SAMPLE = [
  "1790426322840\tengineers/ready-row-unclaimed/2620\tworker-2620\n",
  "1790426673219\tceo/answer-owed/row-2649\n",
  "1790410549749\tproduct-manager/pr-review-blocked/2630:REFUSED\n",
  "1790425919681\tworker-2667/pr-checks-failing/pr-2669/ed8208fe\t\tno-clear\n",
  "1790426180371\tproduct-manager/unclaimed-blocker-cleared/row-2620/2616.2658\n",
  "1790426175330\tRESET\tproduct-manager/ready-queue-empty/2\n",
  "1790410184375\tRESET\tproduct-manager/pr-review-blocked/2630:AWAITING_REVIEW\n",
  "1790426568909\tESCALATED\tworker-2632/pr-checks-failing/pr-2649/c1d23a21\n",
];

test("DONE-WHEN 4: today's ledger lines are READ by the new code unchanged, and the new code WRITES the same bytes for a primary entry", () => {
  assert.ok(LEDGER_SAMPLE.length >= 8, "POSITIVE CONTROL: the sample is not empty, so 'read unchanged' is not satisfied by reading nothing");
  const text = LEDGER_SAMPLE.join("");
  // Each line is read ALONE, one second after it was written: the reader keeps a key live for `WAKE_TTL_MS` (20 minutes) and the sample spans
  // hours, so reading them together would drop the old ones for their AGE and say nothing about their SHAPE.
  let read = 0;
  for (const line of LEDGER_SAMPLE) {
    const [at, first, second] = line.trimEnd().split("\t");
    if (first === "RESET" || first === "ESCALATED") continue;
    assert.ok(readLedger("ledger", () => line, Number(at) + 1000).has(first), `the ledger reader keeps \`${first}\` exactly as written (${second ?? "no recipient"})`);
    read += 1;
  }
  assert.equal(read, 5, "five delivery lines were read, of eight (three are markers, which `endedRuns` and the escalation writer own)");
  const deliveries = readLedgerDeliveries("ledger", reads(text));
  assert.deepEqual(deliveries.map((d) => d.key), ["engineers/ready-row-unclaimed/2620", "ceo/answer-owed/row-2649", "product-manager/pr-review-blocked/2630:REFUSED",
    "worker-2667/pr-checks-failing/pr-2669/ed8208fe", "product-manager/unclaimed-blocker-cleared/row-2620/2616.2658"]);
  assert.equal(deliveries[0].session, "worker-2620", "a recipient is read as before");
  // WRITTEN: `ledgerLine` reproduces each delivery line byte for byte.
  assert.equal(ledgerLine(1790426322840, "engineers/ready-row-unclaimed/2620", "worker-2620"), LEDGER_SAMPLE[0]);
  assert.equal(ledgerLine(1790426673219, "ceo/answer-owed/row-2649"), LEDGER_SAMPLE[1]);
  assert.equal(ledgerLine(1790410549749, "product-manager/pr-review-blocked/2630:REFUSED"), LEDGER_SAMPLE[2]);
  assert.equal(ledgerLine(1790425919681, "worker-2667/pr-checks-failing/pr-2669/ed8208fe", undefined, { noClear: true }), LEDGER_SAMPLE[3]);
  // A KEYED key travels through the same reader and writer with no special case: it is one more opaque key.
  const keyed = "engineers/ready-row-unclaimed/other#2620";
  assert.equal(ledgerLine(5, keyed, "worker-other-2620"), `5\t${keyed}\tworker-other-2620\n`);
  assert.deepEqual(readLedgerDeliveries("l", reads(`5\t${keyed}\tworker-other-2620\n5\tRESET\t${keyed}\n`)).map((d) => d.key), [keyed]);
  assert.equal(readLedger("l", () => ledgerLine(Date.now(), keyed), Date.now()).has(keyed), true);
  assert.equal(readLedger("l", () => `${ledgerLine(Date.now(), keyed)}${ledgerLine(Date.now(), "engineers/ready-row-unclaimed/2620")}`, Date.now()).size, 2,
    "the primary's row 2620 and the other's are TWO live keys, so neither's delivery silences the other");
});

// --- THE ONE-PROJECT FIXTURE: BYTE-IDENTICAL ORDERS -------------------------------------------------------------------------------

/** The inputs `RECORDED_*` was recorded from; the shapes `work-gate.test.ts` uses. */
function fixtures() {
  const BUSY_INPUT = {
    prs: [
      pr(101),
      pr(102, { statusCheckRollup: RED, labels: [{ name: "session:worker-x" }] }),
      pr(103, { isDraft: false, mergeStateStatus: "DIRTY", mergeable: "CONFLICTING", labels: [{ name: "session:worker-y" }], reviewDecision: "APPROVED" }),
      pr(104, { isDraft: false, reviewDecision: "CHANGES_REQUESTED", reviews: [], labels: [] }),
      pr(105, { isDraft: false, reviewDecision: "APPROVED", labels: [] }),
    ],
    readyRows: [row(201), row(202, { labels: [{ name: "ready" }, { name: "priority" }] }), row(203, { labels: [{ name: "ready" }, { name: "lane:ceo" }] })],
    answerOwed: [{ number: 301, title: "asks", labels: [{ name: "answer:ceo" }] },
      { number: 302, title: "asks 2", isDraft: true, labels: [{ name: "answer:product-manager" }] }],
    unarmed: [105],
    openRows: [{ number: 501, title: "gated", labels: [{ name: "fleet-gated" }], body: "", blockedBy: [] }],
    identities: DECLARED,
  };
  const EMPTY_SHELF_INPUT = {
    prs: [],
    readyRows: [],
    promotableRows: [{ number: 401, labels: [{ name: "backlog" }], body: "", blockedBy: [] }, { number: 402, labels: [{ name: "backlog" }], body: "", blockedBy: [] }],
    epics: [{ number: 601, title: "an epic", subIssuesSummary: { total: 0, completed: 0 } }, { number: 602, title: "done epic", subIssuesSummary: { total: 2, completed: 2 } }],
    openRows: [{ number: 501, title: "gated", labels: [{ name: "fleet-gated" }], body: "", blockedBy: [] },
      { number: 502, title: "blocked no referent", labels: [{ name: "blocked" }], body: "", blockedBy: [] }],
  };
  return { BUSY_INPUT, EMPTY_SHELF_INPUT };
}

/**
 * RECORDED FROM `origin/main` AT `1b5176697` -- BEFORE THIS CHANGE -- by running its own `decide` over `fixtures()` and keeping, per order, every
 * field but the prompt and the prompt's SHA-256 and length (a prompt is thousands of characters and the digest is the same claim). A pinned digest
 * is only as good as the run that made it, so the recording script (`decide` from `git archive origin/main`, the same inputs) printed
 * these and the new code printed the same file, `cmp` identical.
 *
 * #2621 (child 3e of #69) RE-DERIVED the four `draft-awaiting-verdict` entries (pr-101/103/104/105): `ENGINEER_BRIEF`
 * moved from the literal `packages/agent-org/docs/roles/engineer.md` to the project's declared `.agent-org/roles/engineer.md`,
 * 13 bytes shorter, which is the entire diff in the four prompts that name it -- re-run against the new code, not restated
 * by hand.
 *
 * #3476 REMOVED the `draft-awaiting-verdict` entry for pr-103, the fixture's DIRTY / CONFLICTING pull request: it recorded the defect (a
 * reviewer asked to read a head that cannot merge). Its `pr-merge-conflict` entry stays, and the other three review entries are unchanged.
 *
 * #3592 MOVED the one `pr-review-blocked` entry (104) from AWAITING_REVIEW to REFUSED: an AWAITING_REVIEW pull request starts its reviewer and earns no
 * order for `product-manager`, so the fixture's 104 is now a refusal (`CHANGES_REQUESTED`) and the entry's key, length and sha were re-read from the new code.
 * #2896 RE-DERIVED the one `pr-review-blocked` entry (104): its prompt names `pnpm run prompt:session` where it named
 * `npm run prompt:session --`, 2 bytes shorter, which is the entire diff in that prompt -- re-run against the new code, not restated by hand.
 *
 * a11ign/a11ign#4272 RE-DERIVED the entries whose prompt names a script of the tool: `row-claim.mjs` became `row-claim.ts`, and a `.ts` is run as
 * `node --import tsx <file>` (ADR 0043, decision 8), so the claim sentence gained `--import tsx ` and lost a byte for the extension. Re-run against
 * the new code, and the sentence itself is pinned by name below.
 * a11ign/a11ign#4389 RE-DERIVED the same entries again: Node 24 strips the types itself, so the claim sentence lost `--import tsx ` and is
 * `node <file>.ts` (ADR 0043 trap (b) is gone). Re-run against the new code, not restated by hand.
 */
const RECORDED_BUSY = [
  { session: "ceo", cause: "answer-owed", subject: "row-301", discriminator: "301", causeKey: "ceo/answer-owed/row-301", promptSha256: "b420fd28ac165d27c42ec3d38c43c6de9bb80d173925247446f1711ca6bc445e", promptLength: 512 },
  { session: "product-manager", cause: "answer-owed", subject: "row-302", discriminator: "302", causeKey: "product-manager/answer-owed/row-302", promptSha256: "e07bbd685428471fa8b38152345645bc00d2be843bf8e4406060502910d98d2f", promptLength: 557 },
  { session: "reviewer-101", cause: "draft-awaiting-verdict", subject: "pr-101", discriminator: "abc12345", causeKey: "reviewer-101/draft-awaiting-verdict/pr-101/abc12345", promptSha256: "8e475d9d48b87a10b6c727da2ea1c785683319dc66cfe273076ce77740a1b534", promptLength: 154 },
  { session: "worker-x", cause: "pr-checks-failing", subject: "pr-102", discriminator: "abc12345", causeKey: "worker-x/pr-checks-failing/pr-102/abc12345", promptSha256: "4b867314bbbbbb5b63129a0cd85357157ec328118500592a7819f0da60438313", promptLength: 668 },
  { session: "reviewer-104", cause: "draft-awaiting-verdict", subject: "pr-104", discriminator: "abc12345", causeKey: "reviewer-104/draft-awaiting-verdict/pr-104/abc12345", promptSha256: "bf0145a58658c78395263c6093a7140f0bbac296561945e93c743dd888500f9f", promptLength: 168 },
  { session: "reviewer-105", cause: "draft-awaiting-verdict", subject: "pr-105", discriminator: "abc12345", causeKey: "reviewer-105/draft-awaiting-verdict/pr-105/abc12345", promptSha256: "0fc4918d26f0c502e7ba85091a673d179275ef1750ec4f96c40507f4388ad7a3", promptLength: 168 },
  { session: "engineers", cause: "ready-row-unclaimed", subject: "row-202", discriminator: "202", causeKey: "engineers/ready-row-unclaimed/202", title: "row 202", promptSha256: "47297d2bffa624be4eafbf4cbb33195c32e36a3aac6359cf0e4270294eda256e", promptLength: 338 },
  { session: "engineers", cause: "ready-row-unclaimed", subject: "row-201", discriminator: "201", causeKey: "engineers/ready-row-unclaimed/201", title: "row 201", promptSha256: "ed2392f01a433c31887740a7fca9cec47de321faaa0e9fe23cddb5322bba26e8", promptLength: 338 },
  { session: "ceo", cause: "ready-row-unclaimed", subject: "row-203", discriminator: "203", causeKey: "ceo/ready-row-unclaimed/203", title: "row 203", promptSha256: "cd6738e9a7e3bd2cdb32db28363d67a4c29527a8a7880bf8b6ad648a81889402", promptLength: 338 },
  { session: "orchestrator", cause: "fleet-batch-due", subject: "fleet-batch", discriminator: "501", causeKey: "orchestrator/fleet-batch-due/501", promptSha256: "5d73451b5f55e4ab401c5bd6199d4a4e8283a0860dcf5218e4e869f20646560d", promptLength: 834 },
  { session: "product-manager", cause: "pr-green-unarmed", subject: "pr-green-unarmed", discriminator: "105", causeKey: "product-manager/pr-green-unarmed/105", promptSha256: "ee4992788f3cce037af6fa3f383c0d117afce0d058887f53a669d29aa10cfe28", promptLength: 1444 },
  { session: "product-manager", cause: "pr-review-blocked", subject: "pr-review-blocked", discriminator: "104:REFUSED", causeKey: "product-manager/pr-review-blocked/104:REFUSED", promptSha256: "fcc31282ac6a2d11b9f2f9edefd564b8bb53be5c7e6e1ef5bc6fada92f64a50e", promptLength: 1120 },
  { session: "worker-y", cause: "pr-merge-conflict", subject: "pr-103", discriminator: "abc12345", causeKey: "worker-y/pr-merge-conflict/pr-103/abc12345", promptSha256: "654252ef8ac3bb01c40ab6095427a52505798302cc9efadd4fd154b14dd0fbc0", promptLength: 553 },
];
const RECORDED_EMPTY_SHELF = [
  { session: "product-manager", cause: "ready-queue-empty", subject: "ready-queue", discriminator: "2", causeKey: "product-manager/ready-queue-empty/2", promptSha256: "886a07ed1bf3905e4cf4329a2e2fc0ede4aff33739f4a473c99f95e48cf26554", promptLength: 1189 },
  { session: "product-manager", cause: "epic-unfiled", subject: "epic-601", discriminator: "601", causeKey: "product-manager/epic-unfiled/epic-601", promptSha256: "f888877ea2db03faabac02a31b132bca2be67b9e38eec5927ac3235c09e0245f", promptLength: 896 },
  { session: "product-manager", cause: "epic-finished", subject: "epic-602", discriminator: "602", causeKey: "product-manager/epic-finished/epic-602", promptSha256: "80ca30110db998efdc4ad98ddc211c15726ea766ca728ff26c0458dbe4ec7c0d", promptLength: 950 },
  { session: "product-manager", cause: "blocked-unexaminable", subject: "row-502", discriminator: "502", causeKey: "product-manager/blocked-unexaminable/row-502", promptSha256: "a1af6ed3136b388f75e26ddcc3c636a87a3bd4e7bd37cc21684947c64b946c4d", promptLength: 1302 }, // A11-499: re-recorded, the `needs:chairman` option left the prompt
  { session: "orchestrator", cause: "fleet-batch-due", subject: "fleet-batch", discriminator: "501", causeKey: "orchestrator/fleet-batch-due/501", promptSha256: "5d73451b5f55e4ab401c5bd6199d4a4e8283a0860dcf5218e4e869f20646560d", promptLength: 834 },
];

const view = (o: Order) => ({ session: o.session, cause: o.cause, subject: o.subject, discriminator: o.discriminator, causeKey: o.causeKey,
  ...(o.title === undefined ? {} : { title: o.title }), ...(o.action === undefined ? {} : { action: o.action }),
  promptSha256: createHash("sha256").update(o.prompt).digest("hex"), promptLength: o.prompt.length });

test("DONE-WHEN 4: with one project the orders EQUAL the recorded fixture of today's -- every field, every prompt to the byte", () => {
  const { BUSY_INPUT, EMPTY_SHELF_INPUT } = fixtures();
  assert.ok(RECORDED_BUSY.length >= 13 && RECORDED_EMPTY_SHELF.length >= 5,
    "POSITIVE CONTROL: the recorded fixture is non-empty and spans many causes, so an empty gate cannot equal an empty fixture");
  assert.ok(new Set(RECORDED_BUSY.map((o) => o.cause)).size >= 8, "and its causes are varied");
  assert.deepEqual(asOrders(decide(BUSY_INPUT)).map(view), RECORDED_BUSY);
  assert.deepEqual(asOrders(decide(EMPTY_SHELF_INPUT)).map(view), RECORDED_EMPTY_SHELF);
  // The primary path adds nothing to what it returns: no `repoKey`, no `repo`, no repository note in any prompt.
  for (const o of asOrders(decide(BUSY_INPUT))) assert.ok(!o.prompt.includes("REPOSITORY `"), `${o.causeKey} says nothing of a repository`);
  // AND THE PRIMARY'S ENUMERATION IS UNTOUCHED: a one-project `readLanes` returns the lists exactly as `gh` did, with no tag on any member.
  const gh = fakeWorlds({ "acme/main": { prs: [pr(101)], ready: [rowOf(201)], open: [rowOf(201)] } });
  const [primary] = scopesOf([PRIMARY_DECLARATION]);
  gh.activate(primary);
  const lanes = readLanes(primary, gh.run);
  assert.deepEqual(lanes.prs, [pr(101)]);
  // the rows are the tracker's own, whole and in order, and not one member carries a key or a repository
  assert.deepEqual(lanes.readyRows?.map((r: { number: number }) => r.number), [201], "POSITIVE CONTROL: the Ready lane holds the row");
  assert.deepEqual(lanes.openRows?.map((r: { number: number }) => r.number), [201]);
  for (const member of [...(lanes.prs ?? []), ...(lanes.readyRows ?? []), ...(lanes.openRows ?? [])]) assert.ok(!("repoKey" in member) && !("repo" in member), "no tag on any member");
  assert.ok(gh.calls.length >= 1 && gh.calls.every((c) => c.repo === undefined), "and every call the executor made is AIMED at nothing: the checkout's own repository, as before");
});

// --- THE SECOND TRACKER REACHES THE QUEUE -----------------------------------------------------------------------------------------

test("a row in the SECOND tracker reaches the ready queue and is offered -- under its own key, beside the primary's row of the same number", () => {
  const gh = fakeWorlds({ "acme/main": { ready: [rowOf(SAME_NUMBER)] }, "acme/other": { ready: [rowOf(SAME_NUMBER, "the other's row")] } });
  const [primary, other] = scopesOf([PRIMARY_DECLARATION, OTHER_DECLARATION]);
  const mine = asOrders(ordersOf(primary, gh).tick.orders).filter((o) => o.cause === "ready-row-unclaimed");
  const theirs = asOrders(ordersOf(other, gh).tick.orders).filter((o) => o.cause === "ready-row-unclaimed");
  assert.equal(mine.length, 1, "POSITIVE CONTROL: the primary's row is offered");
  assert.equal(theirs.length, 1, "and so is the second tracker's -- it REACHED the queue");
  assert.equal(mine[0].causeKey, "engineers/ready-row-unclaimed/7");
  assert.equal(theirs[0].causeKey, "engineers/ready-row-unclaimed/other#7");
  assert.equal(theirs[0].discriminator, "other#7");
  assert.match(theirs[0].prompt, /^Ready row other#7 is unclaimed: the other's row\./);
  assert.equal(ordersOf(other, gh).lanes.readyRows?.[0].repoKey, "other", "read from THE OTHER TRACKER's repository, not the primary's");
  ordersOf(other, gh);
  assert.ok(gh.calls.some((c) => c.repo === "acme/other"), "the executor's call was aimed at the second tracker's repository");
  // NEGATIVE: wake's row parser does NOT read the keyed key as the primary's row 7 -- claiming the wrong row would be worse than none.
  assert.equal(rowOfOrder({ causeKey: mine[0].causeKey }), 7);
  assert.equal(rowOfOrder({ causeKey: theirs[0].causeKey }), null);
});

test("the per-tick tracker readings are TAGGED by the scope, so an epic or a closed row that carried no key still lands under the other's key", () => {
  const gh = fakeWorlds({ "acme/other": { ready: [] } });
  const other = scopesOf([PRIMARY_DECLARATION, OTHER_DECLARATION])[1];
  const untagged = { code: NO_READINGS.code,
    tracker: () => ({ claimedComments: [], closings: null,
      epics: [{ number: 601, title: "an epic", subIssuesSummary: { total: 0, completed: 0 } }],
      closedRows: [{ number: 302, title: "closed", state: "CLOSED", labels: [{ name: "answer:ceo" }] }] }) } as unknown as Readings;
  gh.activate(other);
  const keys = asOrders(scopeTick(other, { drain: false }, readLanes(other, gh.run), untagged).orders).map((o) => o.causeKey);
  assert.ok(keys.includes("product-manager/epic-unfiled/epic-other#601"), `POSITIVE CONTROL: the epic order exists, keyed (${keys.join(", ")})`);
  assert.ok(keys.includes("ceo/answer-owed/row-other#302"), "and so does the closed row's answer-owed order");
  assert.deepEqual(keys.filter((k) => /(?:epic|row)-\d+/.test(k)), [], "and NO order of the other repository carries a bare number that the primary's could equal");
});

test("a row in another tracker is offered WITHOUT a command that would claim the primary's row of the same number; the primary's sentence is untouched", () => {
  const rows = [row(7, { title: "mine" })];
  const [mine] = asOrders(decide({ prs: [], readyRows: rows }));
  const [theirs] = asOrders(decide({ prs: [], readyRows: rows.map((r) => ({ ...r, repoKey: "other", repo: "acme/other" })), key: "other", repo: "acme/other" }));
  assert.match(mine.prompt, /Claim it with `node packages\/agent-org\/src\/row-claim\.ts claim 7 --session=<you> --branch=agent\/<slug>-7 --worktree=\.\.\/wt-7` and build it there\./);
  assert.doesNotMatch(theirs.prompt, /Claim it with/, "the keyed offer hands over no runnable claim");
  assert.match(theirs.prompt, /would claim the PRIMARY's row 7, so do NOT run it/);
  assert.match(theirs.prompt, /agent\/<slug>-other-7`, `\.\.\/wt-other-7` and `session:<you>`/, "and states the names ADR 0040 decision 2 gives, for 3b's command to agree with");
});

// --- A FAILED READ OF ONE REPOSITORY --------------------------------------------------------------------------------------------

test("a failed read of one repository is REPORTED and does NOT drop the other's orders", () => {
  const refusal = new Error("HTTP 403: rate limit");
  const gh = fakeWorlds({ "acme/main": { prs: [pr(SAME_NUMBER)] }, "acme/other": { prs: refusal, ready: [rowOf(9)] } });
  const [primary, other] = scopesOf([PRIMARY_DECLARATION, OTHER_DECLARATION]);
  const mine = ordersOf(primary, gh);
  const theirs = ordersOf(other, gh);
  assert.equal(asOrders(mine.tick.orders).length, 1, "POSITIVE CONTROL: the primary's order is there");
  assert.deepEqual(mine.tick.refused, [], "and it read everything");
  assert.equal(theirs.lanes.prs, null, "the refused lane is `null` -- never `[]`, which would read as 'nothing is open there' (#1286)");
  assert.deepEqual(theirs.tick.refused, ["the pull-request list of acme/other"], "and the refusal NAMES the repository");
  assert.equal(asOrders(theirs.tick.orders).filter((o) => o.cause === "ready-row-unclaimed").length, 1, "the same repository's OTHER lane still produced its order");
  // `main` reports it: the unread lanes of every scope, joined, with the primary's own first.
  assert.deepEqual(unreadLanes({ prs: [], readyRows: [], others: [theirs.tick] }), ["the pull-request list of acme/other"]);
  assert.deepEqual(unreadLanes({ prs: null, readyRows: [], others: [theirs.tick] }), ["the pull-request list", "the pull-request list of acme/other"]);
  assert.deepEqual(unreadLanes({ prs: [], readyRows: [], others: [mine.tick] }), [], "and NOTHING unread is nothing -- a refusal is not reported when there was none");
});

// --- WAKE: THE SEAT AND THE ORDER MUST AGREE --------------------------------------------------------------------------------------

test("wake: `reviewer-7` and `reviewer-other-7` each refuse an order about the OTHER's PR 7, and accept their own", () => {
  const mine = { causeKey: "reviewer-7/draft-awaiting-verdict/pr-7/abc12345" };
  const theirs = { causeKey: "reviewer-other-7/draft-awaiting-verdict/pr-other#7/abc12345" };
  assert.equal(reviewerMismatch(mine, "reviewer-7"), null, "POSITIVE CONTROL: each accepts its own");
  assert.equal(reviewerMismatch(theirs, "reviewer-other-7"), null);
  assert.match(String(reviewerMismatch(theirs, "reviewer-7")), /"reviewer-7" reviews PR #7 and nothing else, and this order is about PR other#7/);
  assert.match(String(reviewerMismatch(mine, "reviewer-other-7")), /"reviewer-other-7" reviews PR other#7 and nothing else, and this order is about PR #7/);
  assert.notEqual(reviewerMismatch({ causeKey: "reviewer-other-7/x/pr-third#7/abc" }, "reviewer-other-7"), null, "and a THIRD repository's PR 7 is refused by both");
  assert.notEqual(reviewerMismatch({ causeKey: "engineers/ready-row-unclaimed/7" }, "reviewer-other-7"), null, "an order about no pull request is refused (fail closed)");
  // Parsing.
  assert.deepEqual(orderPullRequestRef(theirs), { key: "other", number: 7 });
  assert.deepEqual(orderPullRequestRef(mine), { key: "", number: 7 });
  assert.equal(orderPullRequest(mine), 7);
  assert.equal(orderPullRequest(theirs), null, "the number-only reader answers for the primary alone");
  assert.equal(orderPullRequestRef({ causeKey: "x/pr-07/y" }), null, "a leading zero is not a pull request number");
  // Routing predicates recognise the keyed instance, so its order is NOT taken for an engineer's.
  assert.equal(isReviewerOrder({ session: "reviewer-other-7", cause: "draft-awaiting-verdict" }), true);
  assert.equal(isReviewerOrder({ session: "worker-other-7", cause: "draft-awaiting-verdict" }), false);
  assert.deepEqual(liveReviewers([{ label: "reviewer-7" }, { label: "reviewer-other-7" }, { label: "reviewer-2" }, { label: "worker-4" }] as never),
    ["reviewer-7", "reviewer-other-7"]);
  assert.equal(isPerRowInstance("reviewer-other-7"), true, "a keyed reviewer is a per-row instance and is never /clear-ed between orders (#2483)");
});

test("wake: a keyed reviewer is REFUSED a checkout, by name, because the tick's `origin` is the primary's repository", () => {
  assert.equal(noReviewCheckoutFor("reviewer-7"), null, "POSITIVE CONTROL: the primary's instance gets one");
  assert.match(String(noReviewCheckoutFor("reviewer-other-7")), /no review checkout for "reviewer-other-7".*ADR 0040, decision 3 -- child 3f.*WRONG repository's pull request/);
  assert.equal(noReviewCheckoutFor("worker-4"), null, "a session that is not a reviewer instance is not this function's to refuse");
  assert.equal(codeRepositoryOf("other"), null, "and a key the declaration does not list is UNREADABLE, never the primary's repository");
});

test("wake: a keyed cause key never parses as a PRIMARY row or pull request -- the parsers read nothing rather than the wrong row", () => {
  assert.equal(stuckRowOf("ceo/answer-owed/row-2649"), 2649, "POSITIVE CONTROL: the primary's still parses");
  assert.equal(stuckRowOf("worker-x/pr-checks-failing/pr-2649/abc"), 2649);
  assert.equal(stuckRowOf("ceo/answer-owed/row-other#2649"), null, "escalating a keyed row by its bare number would label the PRIMARY's row");
  assert.equal(stuckRowOf("worker-other-x/pr-checks-failing/pr-other#2649/abc"), null);
});

// --- THE ORDERS THAT NAME A REPOSITORY --------------------------------------------------------------------------------------------

test("`pr-green-unarmed` for another repository names ITS number and ITS repository in the arming command; the primary's is unchanged", () => {
  const [mine] = greenUnarmedOrders([5, 9]) as Order[];
  const [theirs] = greenUnarmedOrders([5, 9], { key: "other", repo: "acme/other" }) as Order[];
  assert.equal(mine.causeKey, "product-manager/pr-green-unarmed/5.9");
  assert.equal(theirs.causeKey, "product-manager/pr-green-unarmed/other#5.other#9");
  assert.match(mine.prompt, /--repo=a11ign\/a11ign/, "the primary's arming command is the repository it always was");
  assert.match(theirs.prompt, /--repo=acme\/other/);
  assert.doesNotMatch(theirs.prompt, /--repo=a11ign\/a11ign/);
  assert.match(theirs.prompt, /other#5, other#9/);
});

test("the ready flip for a pull request of another repository is aimed at THAT repository; the primary's names none", () => {
  // A11-160 (step 6): the flip is the code host's `markPullReady`. What the gate decides is whether to name a repository; the commands themselves (the bare one, and `--repo` after it) are asserted in `plugins/github/rows/gate-reads.test.ts`.
  const host = createFakeCodeHost();
  substituteCodeHost(host);
  const asked: { number: number | string; repo?: string }[] = [];
  const recordFlip = ({ number, repo }: { number: number | string; repo?: string }) => { asked.push({ number, ...(repo === undefined ? {} : { repo }) }); };
  host.rows!.markPullReady = recordFlip;
  const order = (action: Record<string, unknown>) => ({ session: "product-manager", cause: "draft-convinced-not-ready", causeKey: "k", prompt: "p", action });
  const quiet = () => undefined;
  performActions([order({ kind: "ready", pr: 12 }), order({ kind: "ready", pr: 12, repo: "acme/other" })], () => { throw new Error("the fake code host acts on its own state: no gh is run"); }, quiet);
  assert.deepEqual(asked, [{ number: 12 }, { number: 12, repo: "acme/other" }]);
  forgetActivation();
});
