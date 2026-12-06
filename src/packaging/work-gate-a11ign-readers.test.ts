// no-token: MAX_ROW_ORDERS_PER_TICK -- #827. Pure: `decide` and `partitionUnclaimed` over in-memory rows, pull requests and an injected roster; nothing here reads GitHub (A11-160 step 6: the readers' tests run on the fake code host's rows).
/**
 * #1602: THE WORK-GATE SUBTESTS THAT READ A11IGN'S OWN CHECKOUT, NOT THE FIXTURE PROJECT.
 *
 * `work-gate.test.ts` is pointed at `src/packaging/fixtures/project-tree/` by the row-1602 Acceptance. The tests here
 * read a fact that tree cannot supply -- its git index (`declaredRegionFiles` reads `git ls-files`, and the Acceptance
 * copies the tree without staging it), a11ign's roster (`worker-capture`), its CI job names (`ci.yml`), its shipped units,
 * or the text of a role brief. Each is moved here whole, byte-for-byte, with the reader named in
 * `docs/project-tree-dependency.md`. Against a11ign's checkout they run in the default suite; against the fixture each one skips with
 * the reason `SKIP_FIXTURE` names (#1651), and nothing is weakened.
 */
/**
 * #912: THE TICK IS A SCRIPT, AND THESE ARE THE ANSWERS IT MUST NOT GET WRONG.
 *
 * Six sessions each held a standing cron and woke every 10-30 minutes to ask a question one API call
 * answers -- 672 model turns a day, most finding nothing, which exhausted a weekly allowance in three
 * days. `work-gate.ts` is that question, asked for free. So the failures that matter here are the ones
 * that would either put the org back to sleep or wake all of it:
 *
 * A REFUSED READ MUST NEVER READ AS QUIET. Both readers return `null` for a refusal and never `[]`
 * (#1286's rule, and its reason: a refused `gh` exits non-zero with EMPTY stdout, so `[]` reports "nothing
 * is queued" and the org acts on it). The positive control is that an empty queue still returns `[]` and
 * still means quiet -- a reader answering `refused` whenever unsure blocks every quiet morning.
 *
 * AND THE POSITIVES ARE NOT OPTIONAL, for `review-verdict.test.ts`'s reason one level up: a `decide` that
 * returned `[]` for everything satisfies every "no order" case perfectly and would wake nobody, ever.
 */
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { shippedUnits } from "../host-units/shipped-unit-texts-and-declarations.ts";
import { HOME_CHECKOUT } from "../project-config.ts";
import { decide as decideOnHost } from "../work-gate/tick/tick-decisions-and-flags.ts";
import { CAUSES, START_CAUSES } from "../cause-declaration.ts";
import { comparablePrFiles } from "../work-gate/vocabulary.ts";
import { blockingChecks } from "../work-gate/pr-state.ts";
import { partitionUnclaimed } from "../work-gate/causes/rows-claims.ts";
import { HOLD_RED_JOBS } from "../work-gate/pr-orders/pr-gate-readings.ts";
import { forgetRefusedReads } from "../ticket-port/rows-by-label.ts";
import { trackedTopLevelDirs } from "../region-paths.ts";
import { forgetActivation, substituteCodeHost } from "../plugins/active.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { fakeRow } from "../plugins/fakes/code-host-rows.ts";
// #5050: the gate remembers a rate-limit refusal for the PROCESS, and a test here fakes one (`rate limited`), so without this every later list read answers `null`
// with no call made -- a failure far from its cause.
beforeEach(() => forgetRefusedReads());
afterEach(() => forgetActivation());

/**
 * #1651: these subtests read a11ign's own checkout -- its roster, its cause plugins, its CI job names, its shipped host units and its role
 * briefs (docs/project-tree-dependency.md, row 1651). The fixture project carries none of them, so they skip there and run wherever the
 * tracked `packages/` tree is present.
 */
const SKIP_FIXTURE = trackedTopLevelDirs().includes("packages") ? false
  : "the fixture project is not a11ign's checkout: these read a11ign's roster (worker-capture, worker-5, worker-2879), its fleet-batch-due cause, its ci.yml, its shipped host units or a role brief, none of which the fixture tree carries";
// #2182: the SHIPPED reader that decides whether a delivered cause is still live, imported so this file
// can assert what the membership BUYS rather than only that the name is in the list. `wake.ts` runs
// nothing on import (its `main()` is behind an `import.meta.url` guard) and these three are pure, so this
// costs the `no-token` promise at the top of this file nothing.
import { deliver } from "../wake/fyi-queue.ts";
import { escalateStuck } from "../wake/merge-queue-wait.ts";
import { MAX_DELIVERIES } from "../wake/fyi-delivery-and-limits.ts";


// --- #2296: the `priority` label is READ, and it orders offers without granting a claim ---
const priorityRow = (n: number, ...extra: string[]) =>
  ({ number: n, labels: [{ name: "ready" }, ...extra.map((e) => ({ name: e }))] });
const offered = (rows: unknown[], extra = {}) =>
  decide({ prs: [], readyRows: rows, ...extra })
    .filter((o: { cause: string }) => o.cause === "ready-row-unclaimed")
    .map((o: { subject: string }) => o.subject);


test("#2296: the label reorders offers and does NOT grant a claim -- a shelved `priority` row stays shelved", () => {
  const shelved = { ...regionRow(1452, ".github/workflows/release.yml"),
    labels: [{ name: "ready" }, { name: "priority" }] };
  assert.deepEqual(offered([shelved], { prFiles: [prTouching(1695, ".github/workflows/release.yml")] }), []);
  const held = priorityRow(1453, "priority", "in-progress");
  assert.deepEqual(offered([held]), []);
});

// --- #2293: what the label does NOT override, beyond #2296's shelved and claimed cases ---


// #2685: AN OUTAGE THAT FAILS gh/GraphQL CALLS INDEPENDENTLY PER CAUSE MUST NOT DOUBLE-COUNT.
//
// `wake.ts`'s `outageOf` already asks whether a causeKey's own addressed SESSION is unavailable
// (#2256); #2031's pool-exhaustion guard asks about the POOL. Neither asks whether GITHUB ITSELF refused
// THIS TICK's reads -- so, before this row, two causes stuck for the SAME shared connectivity reason each
// reach `escalateStuck` on their own and label two DIFFERENT rows `answer:ceo` for what is really one
// outage. `refusedReadCount`/`sharedReadOutage`/`markOutageReads` are `work-gate.ts`'s half of the fix;
// `deliver`'s `outaged` (wake.ts) is the other.


// --- B4 asked EARLY: a row nobody can claim is not a row to offer (2026-09-18) ---

/**
 * THE TURN THIS REMOVES, MEASURED. All three unclaimed Ready rows (#1452, #1397, #1320) declared
 * `.github/workflows/release.yml`, which open draft #1695 already touched, so `row-claim.ts` refused
 * every one of them on B4. The gate offered all three every two minutes anyway. `ceo` was woken for
 * #1452, ran sixteen shell commands, rediscovered the refusal, posted it on the row, messaged
 * `product-manager` and stopped -- re-deriving a hold a PRIOR `ceo` session had already recorded.
 *
 * The refusal was an intersection of two `--json` field lists the gate's own two calls already pay for.
 * So these tests pin BOTH directions, because both hide: a gate that never shelves restores the wasted
 * turn, and a gate that shelves when it cannot actually tell would starve a queue in silence.
 */
const regionRow = (n: number, region: string, extra: string[] = []) =>
  ({ number: n, body: `## Region\n\n- \`${region}\`\n\n## Acceptance\n\nnone\n\n## Open-check\n\nnone\n`,
    labels: [{ name: "ready" }, ...extra.map((e) => ({ name: e }))] });

/**
 * The one file the B4 overlap tests contend over. It must sit under a top-level directory the tree it runs in tracks,
 * and that is TWO trees: this repository (`docs`, `src`, `host`) and a11ign's, where CI copies the tool under
 * `packages/agent-org` (`docs`, `packages`, `.claude`). `docs/` is the one both have. `declaredRegionFiles` derives its
 * recognised prefixes from `git ls-files` (#1158), so a Region naming `.claude/...` or `packages/...` declares NOTHING
 * when run from this repository, and a row declaring nothing overlaps nothing. The "offered" assertions then pass for
 * that reason, and the "shelved" twins fail (#3073).
 */
const SHARED_FILE = "docs/messaging.md";

const prTouching = (n: number, ...files: string[]) => ({ number: n, files, changedFiles: files.length });

test("a row whose Region overlaps an open PR is NOT offered -- B4 would only refuse the claim", () => {
  const orders = decide({ prs: [], readyRows: [regionRow(1452, ".github/workflows/release.yml")],
    prFiles: [prTouching(1695, ".github/workflows/release.yml")] });
  assert.deepEqual(orders.filter((o: { cause: string }) => o.cause === "ready-row-unclaimed"), [],
    "offering it costs a whole session turn to reach the answer this comparison already has");
});

/**
 * THE POSITIVE CONTROL for every assertion above. A `partitionUnclaimed` that shelved everything would
 * satisfy each "not offered" case perfectly and would recruit nobody, ever -- this file's own header
 * names that shape one level up.
 */
test("the SAME row IS offered when no open PR touches its Region", () => {
  const orders = decide({ prs: [], readyRows: [regionRow(1452, ".github/workflows/release.yml")],
    prFiles: [prTouching(1695, "packages/lab/src/packaging/something.test.ts")] });
  assert.deepEqual(orders.map((o: { subject: string }) => o.subject), ["row-1452"]);
});


test("NO REGION is cannot-ask, not no-overlap -- the row is still offered, as row-claim would grant it", () => {
  const row = { number: 77, labels: [{ name: "ready" }], body: "a row with no template fields at all" };
  const orders = decide({ prs: [], readyRows: [row],
    prFiles: [prTouching(1695, ".github/workflows/release.yml")] });
  assert.deepEqual(orders.map((o: { subject: string }) => o.subject), ["row-77"],
    "row-claim skips B4 on a Region-less row rather than refusing it; disagreeing here would shelve "
    + "rows the claim would grant, and nothing would ever say so");
});

/**
 * #1419: `gh pr list --json files` returns each PR's first 100 files and never says so. At claim time a
 * list shorter than its own count is a REFUSAL, which is right when the cost of guessing is two sessions
 * in one file. Here it must FAIL OPEN -- one paginated PR would otherwise shelve the entire queue, and
 * the gate would report a starved queue as a quiet one.
 */
test("a TRUNCATED pull-request file list is dropped from the comparison, never read as an overlap", () => {
  const raw = [{ number: 1695, changedFiles: 113, files: [{ path: ".github/workflows/release.yml" }] }];
  assert.deepEqual(comparablePrFiles(raw), [], "113 changed files, 1 listed -- not comparable");
  const orders = decide({ prs: [], readyRows: [regionRow(1452, ".github/workflows/release.yml")],
    prFiles: comparablePrFiles(raw) });
  assert.deepEqual(orders.map((o: { subject: string }) => o.subject), ["row-1452"],
    "the gate fails open and row-claim still refuses at claim time -- shelving can only ever REMOVE a "
    + "wake that would have ended in a refusal");
});


// --- #2101: THE GATE SHELVED A ROW BEHIND THE PULL REQUEST THAT WAS THAT ROW'S OWN WORK ---
//
// Measured 2026-09-23: #2077 opened 32 seconds after #2076 was filed, one file each side and the same
// file. The gate compared #2076's Region against every open PR, #2077 included, and shelved #2076 --
// while #2084 and #2083 waited behind the same file and three engineers were idle. Nobody could claim
// the row and nobody could finish the PR; `product-manager` closed #2077 by hand after 1h41m.
//
// THE SHELVING SIDE IS PINNED BESIDE THE OFFERING SIDE ON PURPOSE. A gate that stops shelving is this
// row's defect running the other way -- it restores exactly the wasted turn `partitionUnclaimed` exists
// to remove -- so each assertion below that a row IS offered has a twin asserting a row is NOT.

const prClosingRow = (n: number, closes: number[], ...files: string[]) =>
  ({ number: n, files, changedFiles: files.length, closes });

test("#2101 a row is OFFERED although an open PR holds its whole Region, when that PR declares `Closes #<row>`", () => {
  const orders = decide({ prs: [], readyRows: [regionRow(2076, SHARED_FILE)],
    prFiles: [prClosingRow(2077, [2076], SHARED_FILE)] });
  assert.deepEqual(orders.map((o: { subject: string }) => o.subject), ["row-2076"],
    "a row and its own pull request are one piece of work, and one piece of work cannot collide with itself");
});

test("#2101 NEGATIVE: the same row is still SHELVED behind a PR declaring another row, and behind one " +
  "declaring nothing -- B4 stays unconditional about two SESSIONS in one file", () => {
  const row = regionRow(2076, SHARED_FILE);
  const other = decide({ prs: [], readyRows: [row],
    prFiles: [prClosingRow(2077, [2084], SHARED_FILE)] });
  assert.deepEqual(other.filter((o: { cause: string }) => o.cause === "ready-row-unclaimed"), []);
  const undeclared = decide({ prs: [], readyRows: [row],
    prFiles: [prTouching(2077, SHARED_FILE)] });
  assert.deepEqual(undeclared.filter((o: { cause: string }) => o.cause === "ready-row-unclaimed"), []);
});

test("#2101 the shelving REPORT names the same two, and stops naming the row's own PR", () => {
  const row = regionRow(2076, SHARED_FILE);
  assert.deepEqual(partitionUnclaimed([row],
    [prClosingRow(2077, [2076], SHARED_FILE)]).blocked, [],
  "a row withheld with no session able to unblock it is the deadlock itself");
  const [withheld] = partitionUnclaimed([row],
    [prTouching(2077, SHARED_FILE)]).blocked;
  assert.match(withheld.reason, /overlaps #2077/);
});


// --- #2493: A HELD PR WAITING ON THE ASKING ROW IS NOT A REASON TO SHELVE IT
//
// #2399 was shelved behind #2376, which carried `hold:` on purpose and was WAITING on #2399 -- the wait was a
// comment. `ceo` (#2400 section 2): exclude only when the PR is held AND every row it closes is `blockedBy` the
// asking row. The gate must give the verdicts `fileOverlapReason` gives at claim time, or it shelves what the
// claim would grant. Each "offered" assertion has a "shelved" twin, as in #2101 above.

const HELD_REGION = SHARED_FILE;
const edgeRow = (n: number, ...blockers: number[]) =>
  ({ number: n, labels: [{ name: "in-progress" }], blockedBy: { nodes: blockers.map((number) => ({ number, state: "OPEN" })) } });
/** #2376's shape: a HELD pull request on the region, closing `closes`. */
const heldPrClosing = (closes: number[]) => ({ ...prClosingRow(2376, closes, HELD_REGION), held: true });
/** The same pull request on the same region with no `hold:` label on it. */
const unheldPrClosing = (closes: number[]) => ({ ...prClosingRow(2376, closes, HELD_REGION), held: false });
const shelved = (row: unknown, prFiles: { number: number; files: string[]; changedFiles: number }[], openRows: unknown[]) =>
  partitionUnclaimed([row], prFiles, { openRows }).blocked.map((b: { number: number }) => b.number);

test("#2493 THE POSITIVE: a held PR whose every closed row is blockedBy the asking row does not shelve it", () => {
  const row = regionRow(2399, HELD_REGION);
  const openRows = [edgeRow(2359, 2399)];
  assert.deepEqual(shelved(row, [heldPrClosing([2359])], openRows), []);
  const orders = decide({ prs: [], readyRows: [row], prFiles: [heldPrClosing([2359])], openRows });
  assert.deepEqual(orders.filter((o: { cause: string }) => o.cause === "ready-row-unclaimed")
    .map((o: { subject: string }) => o.subject), ["row-2399"], "offered, as `row-claim` would grant it");
});

test("#2493 NEGATIVES, through the gate: no edge, an edge to another row, no hold, and an unread row all SHELVE", () => {
  const row = regionRow(2399, HELD_REGION);
  assert.deepEqual(shelved(row, [heldPrClosing([2359])], [edgeRow(2359)]), [2399], "held, no edge");
  assert.deepEqual(shelved(row, [heldPrClosing([2359])], [edgeRow(2359, 2084)]), [2399], "an edge to ANOTHER row");
  assert.deepEqual(shelved(row, [unheldPrClosing([2359])], [edgeRow(2359, 2399)]), [2399], "an edge but no `hold:`");
  assert.deepEqual(shelved(row, [heldPrClosing([2359])], []), [2399], "the closed row is not among those read: not excluded");
  assert.deepEqual(partitionUnclaimed([row], [heldPrClosing([2359])]).blocked.map((b: { number: number }) => b.number),
    [2399], "`openRows` absent excludes nothing, so every caller that does not pass it is unchanged");
  assert.match(partitionUnclaimed([row], [unheldPrClosing([2359])], { openRows: [edgeRow(2359, 2399)] }).blocked[0].reason,
    /overlaps #2376/);
});

test("#2493 a held PR closing NOTHING, or closing TWO rows with one edge missing, still shelves", () => {
  const row = regionRow(2399, HELD_REGION);
  assert.deepEqual(shelved(row, [heldPrClosing([])], [edgeRow(2359, 2399)]), [2399], "`Closes: none` waits on nothing");
  assert.deepEqual(shelved(row, [heldPrClosing([2359, 2360])], [edgeRow(2359, 2399), edgeRow(2360, 2084)]), [2399]);
  assert.deepEqual(shelved(row, [heldPrClosing([2359, 2360])], [edgeRow(2359, 2399), edgeRow(2360, 2399)]), [],
    "the control: with both edges present the same PR is excluded");
});


/** #2493 done-when 5: the ready audit's line lives in the role brief, pinned so deleting it is red. */
test("#2493: product-manager's brief says `SOLE HOLDER IS A HELD PR`, and what to read next, in ONE bullet", { skip: SKIP_FIXTURE }, () => {
  const brief = readFileSync(join(HOME_CHECKOUT, ".agent-org/roles/product-manager.md"), "utf8");
  // THE BULLET, SLICED: a whole-file `includes` is satisfied by any second copy of the phrase elsewhere.
  const start = brief.indexOf("- **A ready audit that names a B4 holder");
  assert.ok(start >= 0, "the bullet is gone");
  const bullet = brief.slice(start, brief.indexOf("\n- **", start + 1));
  assert.match(bullet, /`SOLE HOLDER IS A HELD PR`/);
  assert.match(bullet, /only holder carries `hold:`/, "the condition that makes the line true");
  assert.match(bullet, /FIRST audit/, "the point of the row: the cycle is named at the first reading, not the fifth");
  assert.match(bullet, /--add-blocked-by/, "and the remedy is the edge, which is data, not a comment");
});


test("prFiles omitted means no overlap is KNOWABLE, so every row is offered exactly as before", () => {
  const orders = decide({ prs: [], readyRows: [regionRow(1452, ".github/workflows/release.yml")] });
  assert.deepEqual(orders.map((o: { subject: string }) => o.subject), ["row-1452"],
    "a caller that cannot read files must never be worse off than one that never asked");
});

test("the empty-shelf order says WHY the pool is empty, and BLOCKED is not the same as LANED", () => {
  const orders = decide({ prs: [], readyRows: [regionRow(1320, ".github/workflows/release.yml")],
    promotableRows: [{ number: 800, labels: [{ name: "backlog" }] }],
    prFiles: [prTouching(1695, ".github/workflows/release.yml")] });
  const [shelf] = orders.filter((o: { cause: string }) => o.cause === "ready-queue-empty");
  assert.match(shelf.prompt, /1 unlaned row\(s\) blocked \(#1320: overlaps #1695/);
  assert.doesNotMatch(shelf.prompt, /belong to a lane/,
    "no row here is laned -- saying so sends product-manager to an owner who has nothing to answer");
  assert.match(shelf.prompt, /NOT rows to promote past/,
    "a blocked row is waiting on a pull request; promoting over the same files just moves the refusal");
});


// --- draining: finish what is in flight, take on nothing new (2026-09-18) ---


/**
 * THE PARTITION MUST BE TOTAL, and this is the assertion that makes adding a cause a DECISION. A new
 * cause that nobody classifies defaults to surviving a drain -- so a future `claim-abandoned-row` would
 * quietly start new work inside a transfer window and nothing would say so. Spelling the other half out
 * means this test fails the moment `CAUSES` grows, and the author has to answer which kind it is.
 */
test("every cause is classified as START or FINISH -- a new one cannot default into a window", { skip: SKIP_FIXTURE }, () => {
  const finish = CAUSES.filter((c: string) => !START_CAUSES.includes(c)).sort();
  assert.deepEqual([...START_CAUSES].sort(),
    ["blocked-unexaminable", "epic-finished", "epic-unfiled", "fleet-batch-due",
      "lane-backlog-unpromoted", "org-stalled", "ready-queue-empty", "ready-row-unclaimed",
      "unclaimed-blocker-cleared"]);
  // #2139: `unclaimed-blocker-cleared` is START, and it is `blocker-cleared`'s own argument read the
  // other way. The partition turns on whether the row is work in flight, and the ONLY difference between
  // the two causes is the claim -- which is exactly where that line falls. Nobody holds this row, so
  // promoting it is the org TAKING ON work, and a window is for landing what is already begun.
  // #1969: `pr-green-unarmed` is FINISH. A drain stops the org TAKING ON work and must not stop it
  // finishing what is in flight -- and a green, unheld, unarmed pull request is the most finished work
  // there is. Withholding it during a window would strand exactly the PRs the window is waiting to land.
  // #2110: `claimed-row-amended` is FINISH, and a drain is where withholding it would cost most -- a
  // window exists to LAND what is in flight, and a constraint that goes unread during one is a build
  // finished against a rule nobody applied.
  // #2031: `row-branch-unshipped` is FINISH, and a drain is where withholding it would cost MOST rather
  // than least. Step 2 of #63's history-purge runbook force-pushes a rewritten history, and every
  // unlanded branch on `origin` at that moment is stranded by it -- a window exists so the org can find
  // out what is still in flight before that happens. It also starts no work: the work already exists.
  // #2174: `host-units-stale` is FINISH, and a drain is the window where withholding it would cost MOST.
  // A drain does not stop the org running -- the work tick that EMITS this cause is itself one of the
  // units that can go stale, and step 2 of #63's history-purge runbook force-pushes a rewritten history
  // to the very checkout a unit's `WorkingDirectory=` names. It also starts no work by the partition's
  // own definition: its subject is a machine that is already wrong, not a row anybody has yet to pick up,
  // and the action is minutes rather than a build.
  // #2356: `trunk-red` is FINISH, and a drain is a window where withholding it costs most. A red `main` is
  // the branch every in-flight pull request lands on, so a window waiting to land them is waiting on the
  // fix; and it takes on nothing new -- the work is repairing what was already merged.
  // #2209: `pr-merge-conflict` is FINISH, for `pr-review-blocked`'s argument: a green, unheld pull request
  // that cannot merge is finished work that cannot land, and a window waits on exactly those.
  // #2365: `verdict-comment-unreviewed` is FINISH: its subject is a green, unheld pull request whose verdict
  // exists and cannot merge, which is finished work a window is waiting to land.
  // #2401: `reviewer-auth-failed` is FINISH: a reviewer that cannot authenticate is the reason in-flight pull
  // requests cannot land, and a window waiting to land them is waiting on the login. It starts no work.
  // #2163: `disk-headroom-low` is FINISH: it starts no work, and a drain is precisely when nobody is looking, so a full
  // disk that a window silenced would be found by the first session to fail with ENOSPC, which is the outage it exists for.
  // #2084: `pr-review-blocked` is FINISH, and it is `pr-green-unarmed`'s own argument one surface over.
  // A pull request that is green, unheld and refused by GitHub's `reviewDecision` is finished work that
  // cannot land -- it is the most in-flight thing there is, and it takes on nothing. Withholding it during
  // a window would strand precisely the pull requests the window is waiting to land, which is the failure
  // `START_CAUSES` was split out to prevent.
  // #2416: `awaiting-evidence-stale` is FINISH: its subject is a pull request already open and waiting on a run,
  // which a window that is landing in-flight work cares about, and it takes on nothing new.
  // #2470: `claim-stalled` is FINISH, and an ACTION cause (in `JUDGMENT_CAUSES` neither): its subject is a row a session already
  // holds, which a drain exists to land, and a release only returns the row to a pool that a drain already withholds.
  // #2075: `row-off-board` is FINISH, and a JUDGMENT cause. Boarding a row takes on no work -- the row is already filed, and
  // what is wrong is that the chairman's view cannot see it -- and rows are still filed during a drain.
  // #1959: `pr-codeowner-review-missing` is FINISH, `pr-review-blocked`'s own argument one surface over: a
  // pull request CODEOWNERS assigns to `ceo` with no approval from `ceo` is finished work that cannot land
  // once #1756's flip turns the gap into a hard merge block, and a drain is the window where leaving it
  // unreviewed would cost most. It starts no work: the pull request already exists.
  // #2691: `row-call-count-signal` is FINISH, and a JUDGMENT cause. Its subject is a row a session already
  // holds -- the plainest case of work in flight there is -- and reading the signal starts no new work:
  // `product-manager` deciding to split, or not, is a judgment over a row that already exists.
  // #2711: `answer-label-unexplained` is FINISH, and an ACTION cause (in `JUDGMENT_CAUSES` neither):
  // `claim-stalled`'s own argument -- its subject is a row a session already holds, which a drain exists to
  // land, and the two remedies (post the question, remove the label) start no new work.
  // #2791: `ready-row-incomplete` is FINISH, and a JUDGMENT cause. It starts no work -- it asks `product-manager` to
  // AMEND a row so a later claim can succeed, which a window has no reason to hold back.
  // #2729: `lab-job-finished` is FINISH, and a JUDGMENT cause. Its subject is a row a session already holds and the
  // result of a job that session already dispatched -- the plainest work in flight there is -- and it starts nothing:
  // it replaces the holder polling `lab:status`. A window that withheld it would leave the holder to poll again.
  // #2781: `primary-stale` is FINISH, and an ACTION cause: it starts no work, it tells `ceo` the gate is running from old code, and
  // a drain is when withholding it would cost most (the drain window ends in a force-push to this very checkout).
  // #2823: `closes-unresolved-repo-wide` is FINISH, and a JUDGMENT cause. Its subject is pull requests already open whose
  // declared rows GitHub will not close, which the post-merge closer covers -- it starts no work, it names a fault to a reader.
  // #2848: `repeating-log-line` and `backlog-aged-unpromoted` are FINISH, and JUDGMENT causes. Neither starts work: one names a fault
  // in the tick's own journal and the other asks `product-manager` to decide about a row already filed, and a drain is when
  // nobody reads the journal.
  // #2938: `org-retrospective` is FINISH too. It starts no work -- it asks `ceo` to LOOK at how the org is doing, and a drain is when
  // that is most worth doing, so a window must not withhold it.
  // #2845: `ready-row-unclaimable` is FINISH too. It starts no work -- it asks `product-manager` to unstick a row the claim keeps
  // refusing -- and a drain is when a stuck row most needs to be seen, since the pool's engineers are withheld anyway.
  // #3567: `tick-overran` is FINISH, and a JUDGMENT cause. It starts no work -- it tells `ceo` that a tick was KILLED (agent-org#1208: a slow one is recorded on a
  // standing row and wakes nobody) -- and a drain is when nobody is looking at the tick, so a window must not withhold the one signal that says the tick is the
  // thing that stopped.
  // #2936: `org-health` is FINISH, and a JUDGMENT cause. It starts no work -- it tells `ceo` that nothing is landing, a red PR is unattended, a row
  // is refused or the primary is stale -- and a drain is exactly when an org that is not landing anything should be told.
  // #636: `ready-rows-untiered` is FINISH too. It starts no work -- it asks `product-manager` to put a tier decision on rows already ready -- and a drain is
  // when a stock of undecided rows should still be swept, since nothing is claiming them anyway.
  // #3632: `answer-given` is FINISH, and a JUDGMENT cause. Its subject is a row the asking session already holds, and it starts no work: it tells the claimant
  // its question was answered, once, which a drain exists to land -- and a drain is when the answerer's reply most needs to reach the asker.
  // #4970: `hold-holder-idle` is FINISH, and an ACTION cause. It starts no work -- it wakes the session that holds an approved pull request, then asks the seat that
  // decides about it -- and a drain is when a held pull request most needs releasing, since nothing else is landing.
  // agent-org#1060: `row-closed-under-open-half` is FINISH, and a JUDGMENT cause. It starts no work -- it asks `product-manager` to reopen a row another half's merge
  // closed while this half is still open -- and it has its own cause so `ready-row-unclaimable` keeps the one meaning, a refused claim.
  assert.deepEqual(finish, ["answer-given", "answer-label-unexplained", "answer-owed", "awaiting-evidence-stale", "backlog-aged-unpromoted", "blocker-cleared", "chairman-answered", "chairman-blocked",
    "claim-stalled", "claimed-row-amended", "closes-unresolved-repo-wide", "disk-headroom-low", "draft-awaiting-verdict", "draft-convinced-not-ready", "hold-holder-idle", "host-units-stale",
    "lab-job-finished", "org-health", "org-retrospective", "pr-approval-not-counted", "pr-checks-failing", "pr-codeowner-review-missing", "pr-green-unarmed", "pr-merge-conflict", "pr-review-blocked", "primary-stale", "ready-row-incomplete", "ready-row-unclaimable", "ready-rows-untiered", "repeating-log-line", "reviewer-auth-failed",
    "row-branch-unshipped", "row-call-count-signal", "row-closed-under-open-half", "row-off-board", "tick-overran", "trunk-red", "verdict-comment-unreviewed", "verdict-not-convinced",
    "verified-close"]);
  for (const cause of START_CAUSES) {
    assert.ok(CAUSES.includes(cause), `${cause} is withheld by a drain but no longer exists`);
  }
});


// --- the dead man's switch: a cause that fires on the ABSENCE of causes (2026-09-19) ---


/**
 * ONLY A CHECK THAT CAN HOLD THE PULL REQUEST COUNTS AS RED.
 *
 * MEASURED 2026-09-19: `main`'s branch protection requires exactly one check, `required_status_checks:
 * ["gate"]`, and `gate` is an aggregator whose `needs` names the nine jobs that matter. `sweep` lives in
 * `auto-arm.yml` and is in nobody's `needs` -- it went red on #1750 at 14:34Z, the gate woke
 * `worker-capture` to "fix the cause on that branch", and #1750 MERGED FOUR MINUTES LATER at 14:38:46Z.
 * The check was genuinely red; the wake could never have been useful.
 */
const rollupOf = (entries: [string, string][]) => entries.map(([name, conclusion]) => ({
  __typename: "CheckRun", name, status: "COMPLETED", conclusion,
}));


test("a red check that CAN block the merge still wakes its session", { skip: SKIP_FIXTURE }, () => {
  // THE POSITIVE CONTROL. #1650 is why `failingChecksOrder` exists: a `changeset` failure sat unattended
  // while its own session was idle. Narrowing what counts as red must not reopen that.
  const pr = { number: 1650, isDraft: false, isCrossRepository: false, headRefOid: "deadbeefcafe0000", author: { login: "x" },
    labels: [{ name: "session:worker-capture" }], comments: [],
    statusCheckRollup: rollupOf([["gate", "FAILURE"], ["sweep", "SUCCESS"]]) };
  const [order] = decide({ prs: [pr], readyRows: [], required: ["gate"] }) as { cause: string,
    session: string }[];
  assert.equal(order.cause, "pr-checks-failing");
  assert.equal(order.session, "worker-capture", "and it goes to the session named on the PR");
});

test("#2538 the pr-checks-failing order keeps its (a)/(b)/(c) triage and drops the tail the preamble already says", { skip: SKIP_FIXTURE }, () => {
  const pr = { number: 1650, isDraft: false, isCrossRepository: false, headRefOid: "deadbeefcafe0000", author: { login: "x" },
    labels: [{ name: "session:worker-capture" }], comments: [],
    statusCheckRollup: rollupOf([["gate", "FAILURE"]]) };
  const [order] = decide({ prs: [pr], readyRows: [], required: ["gate"] }) as { prompt: string }[];
  for (const kept of ["(a) a real defect on your branch", "(b) a run that tested a `main` since fixed", "(c) a check that could not ASK"]) {
    assert.ok(order.prompt.includes(kept), `the triage is useful and stays: ${kept}`);
  }
  assert.ok(order.prompt.endsWith("Read the failing job to see which."), "and the order now ends where the triage does");
  assert.doesNotMatch(order.prompt, /nobody answers|not yours to fix/, "the closing 'say so on the PR' repeated the preamble");
});

test("an UNREADABLE required set counts every check, exactly as before it existed", { skip: SKIP_FIXTURE }, () => {
  // `null` is "could not be read", NOT "nothing is required". Conflating them would make the gate go
  // permanently silent on red PRs the first time an API read failed -- trading a wasted turn for the
  // failure this whole function was written to stop.
  const pr = { number: 1750, isDraft: false, isCrossRepository: false, headRefOid: "7a9d8340aaaaaaaa", author: { login: "x" },
    labels: [{ name: "session:worker-capture" }], comments: [],
    statusCheckRollup: rollupOf([["gate", "SUCCESS"], ["sweep", "FAILURE"]]) };
  const orders = decide({ prs: [pr], readyRows: [], required: null });
  assert.equal(orders.length, 1, "fail OPEN: an unreadable required set must never silence a red PR");
  assert.deepEqual(blockingChecks([{ name: "sweep" }], null), [{ name: "sweep" }],
    "null considers everything");
  assert.deepEqual(blockingChecks([{ name: "sweep" }, { name: "gate" }], ["gate"]), [{ name: "gate" }]);
});


/**
 * #1916: a superseded run's CANCELLED check is NO VERDICT while the replacement still runs (#1007's ruling).
 * The fixture is #1924's head `c0864658`, 2026-09-22: the required `gate` exists ONLY in the cancelled run
 * 35717172571, and the live run 35717174536's `ts / run` is still in progress.
 */
const cancelledGateWhile = (live: Record<string, unknown>) => ({ number: 1924, isDraft: false,
  headRefOid: "c0864658aaaaaaaa", author: { login: "x" }, labels: [{ name: "session:worker-capture" }],
  comments: [], statusCheckRollup: [
    { __typename: "CheckRun", name: "gate", status: "COMPLETED", conclusion: "CANCELLED",
      detailsUrl: "https://github.com/a11ign/a11ign/actions/runs/35717172571/job/1" },
    { __typename: "CheckRun", name: "ts / run", detailsUrl: "https://github.com/a11ign/a11ign/actions/runs/35717174536/job/2",
      ...live },
  ] });


test("a CANCELLED required check with nothing else running is still red and still reaches its author", { skip: SKIP_FIXTURE }, () => {
  // THE POSITIVE CONTROL, and #1605's caveat: a cancelled `gate` that is genuinely the last word held a PR
  // BLOCKED. Without this, a predicate that ignored CANCELLED altogether would pass the test above.
  const settled = cancelledGateWhile({ status: "COMPLETED", conclusion: "SUCCESS" });
  const [order] = decide({ prs: [settled], readyRows: [], required: ["gate"] }) as { cause: string,
    session: string }[];
  assert.equal(order?.cause, "pr-checks-failing", "nothing is in flight, so nobody else will ever answer it");
  assert.equal(order.session, "worker-capture");
});


/**
 * #2400: A HOLD IS AN ANSWER. #2376 carried `hold:product-manager` on purpose; the hold turned `deliberateRefusals`
 * red and `gate` with it, and the gate ordered `product-manager` to fix a cause it had itself placed -- 35 times,
 * then `needs:chairman`. The fixture is that PR's shape: no `session:` label and nobody else to name, so (#2941) the order would go to `ceo` -- and a hold
 * by ANY session is the answer for a PR nobody owns, which is what keeps #2376 quiet now that `product-manager` is not the addressee.
 */
const HELD_RED = [["deliberateRefusals", "FAILURE"], ["gate", "FAILURE"], ["ts / run", "SUCCESS"]] as [string, string][];
const heldPr = (labels: string[], checks: [string, string][] = HELD_RED) => ({ number: 2376, isDraft: true,
  headRefOid: "b7fd42fe00000000", author: { login: "x" }, labels: labels.map((name) => ({ name })), comments: [],
  statusCheckRollup: rollupOf(checks) });
const failingOrders = (pr: unknown, required: string[] | null) =>
  (decide({ prs: [pr], readyRows: [], required }) as { cause: string, session: string, causeKey: string, prompt: string }[])
    .filter((o) => o.cause === "pr-checks-failing");


test("the same two red jobs WITHOUT the hold still order -- the null is the exemption, not an empty rollup", { skip: SKIP_FIXTURE }, () => {
  // THE POSITIVE CONTROL (clause 4), and also "the hold is removed": the order comes back on the next tick.
  for (const required of [["gate"], null]) {
    const [order, ...rest] = failingOrders(heldPr([]), required);
    assert.equal(rest.length, 0);
    assert.equal(order?.session, "ceo");
    assert.equal(order?.causeKey, "ceo/pr-checks-failing/pr-2376/b7fd42fe");
  }
});

test("a THIRD red job ends the exemption, so a real failure under a hold still reaches its session", { skip: SKIP_FIXTURE }, () => {
  const real: [string, string][] = [["deliberateRefusals", "FAILURE"], ["gate", "FAILURE"], ["ts / run", "FAILURE"]];
  for (const required of [["gate"], null]) {
    const [order] = failingOrders(heldPr(["hold:product-manager"], real), required);
    assert.equal(order?.causeKey, "ceo/pr-checks-failing/pr-2376/b7fd42fe",
      `required=${JSON.stringify(required)}: with gate the only REQUIRED check, reading the blocking set alone `
      + "would have called this the hold's doing");
  }
  const noHoldRed: [string, string][] = [["gate", "FAILURE"], ["changeset", "FAILURE"]];
  assert.equal(failingOrders(heldPr(["hold:product-manager"], noHoldRed), ["gate"]).length, 1,
    "a hold does not excuse a red gate whose cause is not the hold (deliberateRefusals is green here)");
});

test("ANY session's hold answers a PR red only from it, the owner's too -- #2993 narrows #2400's clause 1", { skip: SKIP_FIXTURE }, () => {
  // #2400 clause 1 ("a hold by anyone else is not an answer from the session being asked") was written for a hold the ADDRESSEE placed.
  // For a hold the addressee is the SUBJECT of, the order asks "fix your build" and nothing in the build is broken (#2990, five orders).
  assert.deepEqual(failingOrders(heldPr(["hold:ceo"]), ["gate"]), [], "unowned and held by ceo, who is the last answer");
  assert.deepEqual(failingOrders(heldPr(["hold:worker-9"]), ["gate"]), [], "unowned and held by somebody: that is the answer");
  const labelled = (labels: string[], checks: [string, string][] = HELD_RED) => heldPr(["session:worker-5", ...labels], checks);
  const real: [string, string][] = [["deliberateRefusals", "FAILURE"], ["gate", "FAILURE"], ["ts / run", "FAILURE"]];
  for (const required of [["gate"], null]) {
    const where = `required=${JSON.stringify(required)}`;
    // (1) a foreign hold, owner worker-5: no order
    assert.deepEqual(failingOrders(labelled(["hold:ceo"]), required), [], `(1) worker-5's PR held by ceo ${where}`);
    assert.deepEqual(failingOrders(labelled(["hold:product-manager"]), required), [], `(1) held by product-manager ${where}`);
    assert.deepEqual(failingOrders(labelled(["hold:worker-5"]), required), [], `worker-5 holding its own PR ${where}`);
    assert.deepEqual(failingOrders(labelled(["hold:ceo", "hold:worker-5"]), required), [], `two holders ${where}`);
    // (2) a third red job under the same foreign hold still reaches the owner
    const [order, ...rest] = failingOrders(labelled(["hold:ceo"], real), required);
    assert.equal(rest.length, 0);
    assert.equal(order?.session, "worker-5", `(2) a real ts / run failure under a foreign hold ${where}`);
    // (3) the hold removed, same two red jobs: the null above is the exemption, not an empty rollup
    assert.equal(failingOrders(labelled([]), required)[0]?.session, "worker-5", `(3) no hold ${where}`);
  }
});

/**
 * #2935: A ROW-ROUTED ORDER IS QUIET UNDER A HOLD. #2882 addressed an unlabelled red PR to the session holding its row (`rowOwner`), so
 * the hold of the session it went to before that change stopped matching and #2883 was re-ordered every tick. Since #2993 no hold has to
 * match anybody: the exemption still ends with either key (a third red job, or the hold removed).
 */
test("a rowOwner-routed PR under any hold generates no order; a third red job or no hold brings it back -- #2935/#2993", { skip: SKIP_FIXTURE }, () => {
  const routed = (labels: string[], checks: [string, string][] = HELD_RED) =>
    ({ ...heldPr(labels, checks), rowOwner: { session: "worker-2879", row: 2879, source: "closes" } });
  for (const required of [["gate"], null]) {
    assert.deepEqual(failingOrders(routed(["hold:product-manager"]), required), [],
      `hold:product-manager, row held by worker-2879 (required=${JSON.stringify(required)})`);
    assert.deepEqual(failingOrders(routed(["hold:worker-2879"]), required), [], "the row holder's own hold");
    assert.deepEqual(failingOrders(routed(["hold:ceo"]), required), [], "somebody else's hold (#2993)");
    const real: [string, string][] = [["deliberateRefusals", "FAILURE"], ["gate", "FAILURE"], ["ts / run", "FAILURE"]];
    assert.equal(failingOrders(routed(["hold:product-manager"], real), required)[0]?.session, "worker-2879", "third job red");
    assert.equal(failingOrders(routed([]), required)[0]?.session, "worker-2879", "hold removed");
  }
  const labelled = { ...heldPr(["session:worker-5", "hold:product-manager"]), rowOwner: { session: "worker-2879", row: 2879, source: "closes" } };
  assert.deepEqual(failingOrders(labelled, ["gate"]), [], "a labelled PR under product-manager's hold: no order either (#2993)");
});

test("HOLD_RED_JOBS names the jobs ci.yml defines, so the exemption cannot go stale on a rename", { skip: SKIP_FIXTURE }, () => {
  const ci = readFileSync(join(HOME_CHECKOUT, ".github/workflows/ci.yml"), "utf8");
  assert.deepEqual([...HOLD_RED_JOBS], ["deliberateRefusals", "gate"]);
  for (const job of HOLD_RED_JOBS) assert.match(ci, new RegExp(`\\n {2}${job}:\\n`), `${job} is a job in ci.yml`);
});


/**
 * The code host the escalation writes to: a world holding row #2376 as `ready`, activated for the test, and a reader of that row's labels. The escalation labels a row through the code host (its own state), so
 * the `run` the wake hands it is one that fails the test if anything reaches for GitHub; what a label write sends to `gh` is asserted in `plugins/github/rows/gate-reads.test.ts`.
 */
function escalationHost(): () => string[] {
  const host = createFakeCodeHost();
  host.rowsWorld.rows.set(2376, fakeRow(host.rowsWorld, 2376, { labels: ["ready"] }));
  substituteCodeHost(host);
  return () => [...host.rowsWorld.rows.get(2376)!.labels];
}
const noGhRun = (): string => { throw new Error("the fake code host acts on its own state: no gh is run"); };

/**
 * Clauses 3 and 5: the escalation is read off what `deliver` is HANDED, so an order never emitted cannot reach the
 * breaker at all. The wake half is driven with the ledger already at the cap, which is #2376's state.
 */
test("a held PR at the cap stops appearing in stuck, and a real failure under the same hold still escalates -- #2400", { skip: SKIP_FIXTURE }, () => {
  const at = (checkNames: [string, string][], labels = ["hold:product-manager"]) => {
    const orders = failingOrders(heldPr(labels, checkNames), ["gate"]);
    const counts = new Map(orders.map((o) => [o.causeKey, MAX_DELIVERIES]));
    const labelsOfRow = escalationHost();
    const { sent, stuck } = deliver(orders, [], [], { counts, run: () => { throw new Error("nothing may be sent"); } });
    const labelled = escalateStuck(stuck, noGhRun, () => {});
    return { orders, sent, stuck, labelled, labels: labelsOfRow() };
  };
  const held = at(HELD_RED);
  assert.deepEqual([held.orders, held.stuck, held.labelled, held.labels], [[], [], [], ["ready"]],
    "no order, so no stuck line, so no escalation label");
  const real = at([["deliberateRefusals", "FAILURE"], ["gate", "FAILURE"], ["changeset", "FAILURE"]]);
  assert.equal(real.orders.length, 1, "POSITIVE CONTROL: the order exists");
  assert.equal(real.stuck.length, 1, "and at the cap it is stuck, by the ordinary count");
  assert.deepEqual(real.labelled, [2376]);
  assert.deepEqual(real.labels, ["ready", "answer:ceo"], "and the code host's row #2376 now carries the escalation label");
});

test("a PR held by SOMEBODY ELSE at the cap is not stuck and gets no needs:chairman -- #2993", { skip: SKIP_FIXTURE }, () => {
  const foreign = ["session:worker-5", "hold:ceo"];
  const at = (checkNames: [string, string][]) => {
    const orders = failingOrders(heldPr(foreign, checkNames), ["gate"]);
    const counts = new Map(orders.map((o) => [o.causeKey, MAX_DELIVERIES]));
    const labelsOfRow = escalationHost();
    const { stuck } = deliver(orders, [], [], { counts, run: () => { throw new Error("nothing may be sent"); } });
    const labelled = escalateStuck(stuck, noGhRun, () => {});
    return { orders, stuck, labelled, labels: labelsOfRow() };
  };
  const held = at(HELD_RED);
  assert.deepEqual([held.orders, held.stuck, held.labelled, held.labels], [[], [], [], ["ready"]], "(4) a foreign hold: nothing to escalate");
  const real = at([["deliberateRefusals", "FAILURE"], ["gate", "FAILURE"], ["ts / run", "FAILURE"]]);
  assert.equal(real.orders[0]?.session, "worker-5", "POSITIVE CONTROL: the owner is still ordered on a real failure");
  assert.equal(real.stuck.length, 1, "and at the cap it is stuck, by the ordinary count");
});


/**
 * THE BOUNDED-WINDOW INVARIANT, GUARDED -- the hole `reviewer` found in #1769 and could not post.
 *
 * #1769 narrowed "red" to the required checks and called `newestPerName` at the read site to satisfy
 * `local/bounded-window-reads`. `reviewer` then MUTATED that call away -- passing the raw rollup -- and
 * ALL 65 TESTS STAYED GREEN. The lint rule caught it at authoring time; nothing caught it at test time,
 * so a future edit that dropped the narrowing would ship silently.
 *
 * WHAT THE REGRESSION WOULD DO: `statusCheckRollup` UNIONS superseded runs, so a check that failed at
 * 10:00 and succeeded at 11:00 appears TWICE. Read raw, the old FAILURE makes a green pull request look
 * red and the gate wakes its session to "fix the cause on that branch" -- exactly the wasted prompt
 * #1769 exists to stop, arriving through the fix for it. `merge-queue.ts` had this defect until #634.
 *
 * The verdict never reached the PR: #1769 merged while the review was running, and `reviewer` correctly
 * refused to comment on a closed pull request. It was relayed by the chairman instead.
 */
test("a SUPERSEDED red run does not wake anyone -- the newest run per name is what counts", { skip: SKIP_FIXTURE }, () => {
  const twice = { number: 1, isDraft: false, isCrossRepository: false, headRefOid: "abc12345aaaaaaaa", author: { login: "x" },
    labels: [{ name: "session:worker-capture" }],
    // A verdict at head, so the only order this fixture can produce is the red one (#2176).
    comments: [{ body: "Review of #1 at `abc12345`, by `reviewer`: convinced." }],
    statusCheckRollup: [
      { __typename: "CheckRun", name: "gate", status: "COMPLETED", conclusion: "FAILURE",
        completedAt: "2026-09-19T10:00:00Z" },
      { __typename: "CheckRun", name: "gate", status: "COMPLETED", conclusion: "SUCCESS",
        completedAt: "2026-09-19T11:00:00Z" },
    ] };
  assert.deepEqual(decide({ prs: [twice], readyRows: [], required: ["gate"] }), [],
    "the 11:00 SUCCESS supersedes the 10:00 FAILURE -- reading the union reports a green PR as red");

  // AND THE POSITIVE CONTROL, or the assertion above passes for a version that reports nothing at all:
  // reverse the times and the newest run IS the failure, which must still wake its session.
  const newestIsRed = { ...twice, statusCheckRollup: [
    { __typename: "CheckRun", name: "gate", status: "COMPLETED", conclusion: "SUCCESS",
      completedAt: "2026-09-19T10:00:00Z" },
    { __typename: "CheckRun", name: "gate", status: "COMPLETED", conclusion: "FAILURE",
      completedAt: "2026-09-19T11:00:00Z" },
  ] };
  const [order] = decide({ prs: [newestIsRed], readyRows: [], required: ["gate"] }) as
    { cause: string }[];
  assert.equal(order?.cause, "pr-checks-failing", "a genuinely red newest run must still be reported");
});


// --- #1941: the fleet batch was a state question wearing a clock
//
// #1830 built a 01:00 UTC timer for the nightly fleet-gated batch. The cadence was inherited, not
// chosen: #914 recorded what a PERSON did late at night, and automating the remembering automated the
// hour with it. Measured 2026-09-22 when the chairman asked why everything waited for 1am -- the firing
// costs 2.2s of CPU and 5s of wall clock, performs no capture, and made the fleet wait up to
// twenty-three hours for a question worth asking the moment a row became gated.
//
// `agent-practices.md` already forbade it: "a cron is right for something that must happen at a
// WALL-CLOCK time regardless of state; it is never right for 'has anything changed yet'."


test("#1941: the retired timer's units are gone from the shipped host set", { skip: SKIP_FIXTURE }, () => {
  // The clock is the thing being removed; leaving the unit in `packages/agent-org/host/` would let
  // `host:install` put it straight back, and the org would have both a timer and a gate cause firing the
  // same batch at two different cadences.
  const units = shippedUnits();
  assert.ok(!units.some((u: string) => u.startsWith("a11ign-fleet-gated-nightly")),
    `a11ign-fleet-gated-nightly.* must not ship any more -- found ${units.join(", ")}`);
  assert.ok(units.includes("a11ign-work-tick.timer"), "POSITIVE CONTROL: the tick's own units still ship");
});


// --- #2176: the review question is asked of every green pull request, and keyed on the AUTHORED head


// The same identities for every `decide` here, so no test reads the host to learn who the org declares: the logins the drafts below are
// written by. An explicit `identities:` still wins, which is how the #1311 tests pin their own.
const TEST_IDENTITIES = { exact: ["a11ign-ai-workers", "worker-judge", "worker-1", "worker-tooling"], pattern: [] };
const decide = (args: Parameters<typeof decideOnHost>[0]) => decideOnHost({ identities: TEST_IDENTITIES, ...args });


// ---- #2823: THE REPO-WIDE CLOSES CONDITION IS A GATE CAUSE ----


// THE SWEEP that used to sit here (every refusal that names a session) moved to `refusal-sweep.test.ts` (#2940): this file's
// import closure needs `history`, which the acceptance job lacks, so a test command naming it is refused.


