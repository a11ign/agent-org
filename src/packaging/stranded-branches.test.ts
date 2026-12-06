// no-token: none
//
// #1409: no `gh` is reached here. What the tool asks of GitHub is a named operation of the code host's rows (A11-160, step 9) and every case runs on the fake code host's world (pull requests it is given); the
// reads of git are injected through `run`, or are the real ones over a disposable repository. What the argument lists say and how the pages are read is `plugins/github/rows/pullwork-rows.test.ts`.
/**
 * `packages/agent-org/src/stranded-branches.ts` finds a pushed branch that has NEVER had a PR of any state and still
 * carries commits `origin/main` lacks -- see that file's own header for the incident
 * (`agent/ssh-key-defaults`, a finished security fix, pushed and invisible for eleven hours) and why the
 * obvious `git rev-list --count` check is defeated by squash merges on the wider population.
 */
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, execFileSync as rawExecFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, realpathSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {
  fetchPushedBranches, fetchAllPRHeadRefs, fetchOpenPRs, branchesWithNoPR, aheadCount, strandedCandidates,
  PR_LIST_LIMIT, PR_PAGE_SIZE, MAX_PR_PAGES, decideForPR, staleClosureComment, sweepPullRequests, prForDecision,
  EXIT, main as strandedMain } from "../stranded-branches.ts";
import { sandboxGitEnv } from "../lib/git-env.ts";
import { forgetActivation, substituteCodeHost } from "../plugins/active.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { fakePull } from "../plugins/fakes/code-host-pulls.ts";

/** The fake code host in place, with its world: the pull requests the cases below seed are what the tool's reads of GitHub answer. */
let host = createFakeCodeHost();
beforeEach(() => { host = createFakeCodeHost(); substituteCodeHost(host); });
afterEach(() => forgetActivation());
const world = () => host.rowsWorld;
/** Seeds `count` pull requests, oldest first, each from `agent/x<offset + i>`; `over` is laid on each. */
function seedPulls(count: number, offset = 0, over: (index: number) => Parameters<typeof fakePull>[2] = () => ({})) {
  for (let i = 0; i < count; i += 1) fakePull(world(), offset + i + 1, { headRefName: `agent/x${offset + i}`, createdAt: new Date(Date.UTC(2026, 8, 1) + (offset + i) * 1000).toISOString(), ...over(offset + i) });
}

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: sandboxGitEnv(), encoding: "utf8" });

function buildFixtureRepo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "a11y-stranded-fixture-")));
  git(root, "init", "--quiet", "-b", "main");
  git(root, "config", "user.email", "t@example.invalid");
  git(root, "config", "user.name", "Fixture");
  writeFileSync(join(root, "base.txt"), "base\n");
  git(root, "add", "base.txt");
  git(root, "commit", "-q", "-m", "base");
  const baseSha = git(root, "rev-parse", "HEAD").trim();

  // Simulate a REMOTE by making a bare clone and adding it as `origin` -- `for-each-ref
  // refs/remotes/origin/*` needs a real remote-tracking namespace, which a purely-local repo does not have.
  const bareRoot = realpathSync(mkdtempSync(join(tmpdir(), "a11y-stranded-bare-")));
  git(bareRoot, "init", "--quiet", "--bare", "-b", "main");
  git(root, "remote", "add", "origin", bareRoot);
  git(root, "push", "-q", "origin", "main");

  const strandedBranch = "agent/no-pr-stranded";
  pushedWork(root, baseSha, { branch: strandedBranch, file: "stranded.txt", text: "genuinely stranded work\n", message: "work nobody proposed" });

  const emptyBranch = "agent/no-pr-empty";
  git(root, "checkout", "-q", "-b", emptyBranch, baseSha);
  git(root, "push", "-q", "origin", emptyBranch); // pushed, no PR, but tip === main's tip

  const squashBranch = "agent/squash-merged";
  pushedWork(root, baseSha, { branch: squashBranch, file: "squashed.txt", text: "landed via a real PR, squash-merged\n", message: "will get a PR in the mocked run()" });

  git(root, "checkout", "-q", "main");
  git(root, "fetch", "-q", "origin");
  return { root, bareRoot, strandedBranch, emptyBranch, squashBranch };
}

/**
 * A disposable repo with THREE remote-tracking branches: `agent/no-pr-stranded` (genuinely ahead of main,
 * the shape this tool must catch), `agent/no-pr-empty` (no PR either, but ZERO commits ahead -- not a
 * candidate), and `agent/squash-merged` (represents a branch this repo's own `gh pr list` would report a
 * PR for -- the caller supplies that via the mocked `run`, not from this fixture, since PR state lives on
 * GitHub, not in git).
 */
/** Cuts `branch` at `baseSha`, commits `file` on it and pushes it to origin. */
function pushedWork(root: string, baseSha: string, spec: { branch: string, file: string, text: string, message: string }): void {
  git(root, "checkout", "-q", "-b", spec.branch, baseSha);
  writeFileSync(join(root, spec.file), spec.text);
  git(root, "add", spec.file);
  git(root, "commit", "-q", "-m", spec.message);
  git(root, "push", "-q", "origin", spec.branch);
}

function cleanup(root: string, bareRoot: string) {
  rmSync(root, { recursive: true, force: true });
  rmSync(bareRoot, { recursive: true, force: true });
}


// #1643: THE FIXTURE'S OUTPUT, RECORDED -- so a test of the PARSING does not pay to rebuild the repository.
//
// `buildFixtureRepo` is a real `git init` + bare remote + three pushed branches: 264ms measured, and eight
// tests were each paying it. But what those tests assert is what this module DOES WITH the text git
// returns -- strip `origin/`, drop `main`, count ahead -- and that logic never touches git. Injecting the
// text exercises it identically, in microseconds.
//
// THE RECORDING IS NOT TRUSTED, IT IS PINNED. `CONTRACT` below builds the real repository once and asserts
// that the real commands return exactly these strings. If git's output shape ever moves, that one test
// fails and every fake here is known to be stale -- which is the difference between a fixture and a guess,
// and the reason this is not simply "mock git and hope".
const BRANCHES = { stranded: "agent/no-pr-stranded", empty: "agent/no-pr-empty", squash: "agent/squash-merged" };

/** Exactly what the module's own `for-each-ref` prints for that topology. Its pattern is
 * `refs/remotes/origin/agent` and `.../lead` -- NOT `origin/*` -- so `origin/HEAD` and `main` never
 * appear, which is why the parsing has nothing to exclude them and does not try. */
const RECORDED_FOR_EACH_REF = `origin/${BRANCHES.empty}\norigin/${BRANCHES.stranded}\n`
  + `origin/${BRANCHES.squash}\n`;

/** Exactly what `git rev-list --count origin/main..origin/<branch>` prints, per branch. */
const RECORDED_AHEAD: Record<string, string> =
  { [BRANCHES.stranded]: "1\n", [BRANCHES.empty]: "0\n", [BRANCHES.squash]: "1\n" };

/** A `run` that answers from the recording instead of spawning git. Refuses anything unrecorded rather
 * than returning "" -- an unknown command answering empty is how a mocked seam silently stops testing. */
function recordedRun(cmd: string, args: string[]): string {
  if (cmd === "git" && args[0] === "for-each-ref") return RECORDED_FOR_EACH_REF;
  if (cmd === "git" && args[0] === "rev-list") {
    const branch = String(args[args.length - 1]).replace("origin/main..origin/", "");
    const out = RECORDED_AHEAD[branch];
    if (out === undefined) throw new Error(`recordedRun: no recording for rev-list of ${branch}`);
    return out;
  }
  throw new Error(`recordedRun: no recording for ${cmd} ${args.join(" ")}`);
}

test("CONTRACT: real git and the recording give this module the SAME answers", () => {
  const { root, bareRoot } = buildFixtureRepo();
  try {
    const realRun = (cmd: string, args: string[]) =>
      rawExecFileSync(cmd, args, { cwd: root, env: sandboxGitEnv(), encoding: "utf8" });
    // THROUGH THE MODULE, not by re-typing its command: a contract test that spells the args itself proves
    // only that MY spelling matches MY recording. Both sides go in the same front door, so if the module
    // ever changes which refs it asks for, this fails instead of passing about a command nothing runs.
    assert.deepEqual(fetchPushedBranches({ run: recordedRun }).sort(),
      fetchPushedBranches({ run: realRun }).sort(),
      "the recorded for-each-ref output has drifted from what git prints -- every fake below is now stale");
    for (const branch of Object.keys(RECORDED_AHEAD)) {
      assert.equal(aheadCount(branch, { run: recordedRun }), aheadCount(branch, { run: realRun }),
        `the recorded ahead-count for ${branch} has drifted`);
    }
  } finally { cleanup(root, bareRoot); }
});

// --- fetchPushedBranches: real git, real remote-tracking refs ---

test("fetchPushedBranches lists agent/* and lead/* branches, origin/ prefix stripped, main excluded", () => {
  const branches = fetchPushedBranches({ run: recordedRun });
  assert.deepEqual(branches.sort(), [BRANCHES.empty, BRANCHES.squash, BRANCHES.stranded].sort());
  assert.ok(!branches.includes("main"), "main itself must never be reported as a pushed feature branch");
});

test("MUTATION: git itself failing is a thrown error, never an empty (= nothing-pushed-reading) list", () => {
  const run = () => { throw new Error("git: not a repository"); };
  assert.throws(() => fetchPushedBranches({ run }), /could not list pushed branches/);
});

// --- fetchAllPRHeadRefs: the vacuity guard, mirroring fetchLabels/fetchOpenIssues exactly ---

test("fetchAllPRHeadRefs reads the head refs of the pull requests the code host holds into a Set", () => {
  fakePull(world(), 1, { headRefName: "agent/x" });
  fakePull(world(), 2, { headRefName: "lead/y" });
  const { refs, calls, prs } = fetchAllPRHeadRefs();
  assert.ok(refs.has("agent/x"));
  assert.ok(refs.has("lead/y"));
  assert.equal(refs.size, 2);
  assert.equal(calls, 1, "the cost is REPORTED, not inferred by the caller from the count");
  assert.equal(prs, 2);
});

test("a pull request in ANY state has a head ref: open, merged and closed alike are the branch's PR", () => {
  fakePull(world(), 1, { headRefName: "agent/open" });
  fakePull(world(), 2, { headRefName: "agent/merged", merged: true, mergedAt: "2026-09-09T10:00:00Z" });
  fakePull(world(), 3, { headRefName: "agent/closed", closedAt: "2026-09-09T11:00:00Z" });
  assert.deepEqual([...fetchAllPRHeadRefs().refs].sort(), ["agent/closed", "agent/merged", "agent/open"]);
});

/** Measured live at 402 PRs / 399 refs: reporting the Set's size as a PR count is a real number about
 * the quantity NEXT TO the one named. */
test("ROWS AND REFS ARE DIFFERENT NUMBERS -- a branch reused across two PRs is two rows, one ref", () => {
  fakePull(world(), 1, { headRefName: "agent/x" });
  fakePull(world(), 2, { headRefName: "agent/x" });
  fakePull(world(), 3, { headRefName: "lead/y" });
  const { refs, prs } = fetchAllPRHeadRefs();
  assert.equal(prs, 3, "PRs counted as rows");
  assert.equal(refs.size, 2, "head refs collapsed");
});

/**
 * THE REASON THIS FILE CHANGED. The 400-PR cap fired for real on 2026-09-09 at 402 PRs and the audit
 * could not run. A bigger number moves the cliff; walking to the end removes it. The assertion that
 * matters is that a page which comes back FULL is followed by another request — the failure this
 * replaces was precisely a full response read as a complete one. (That the pages are REST and ASCENDING
 * is the code host's, `plugins/github/rows/pullwork-rows.test.ts`.)
 */
test("PAGINATES TO THE END: a full page is followed by another request, and a short page ends the walk", () => {
  seedPulls(2 * PR_PAGE_SIZE + 2);
  const { refs, calls } = fetchAllPRHeadRefs();
  assert.equal(refs.size, 202, "402-PR-shaped walk: two full pages and a short one");
  assert.equal(calls, 3);
});

test("CONTROL: an exactly-full LAST page costs one more call and terminates, rather than being guessed at", () => {
  seedPulls(PR_PAGE_SIZE);
  const { refs, calls } = fetchAllPRHeadRefs();
  assert.equal(refs.size, PR_PAGE_SIZE);
  assert.equal(calls, 2, "asking again costs one call and answers definitely; guessing costs the audit");
});

test("MUTATION (#321, moved not deleted): a walk still receiving full pages at the runaway bound REFUSES", () => {
  seedPulls(MAX_PR_PAGES * PR_PAGE_SIZE + 500);
  assert.throws(() => fetchAllPRHeadRefs(),
    /still receiving full pages after \d+ of \d+ -- refusing to guess/);
});

test("MUTATION: the code host failing is a thrown error, never an empty Set -- that would OVER-report every pushed branch as stranded", () => {
  world().failures.set("pullHeadRefsPageOf", new Error("gh: authentication required"));
  assert.throws(() => fetchAllPRHeadRefs(), /could not list PRs/);
});

test("MUTATION: a page failing PART WAY THROUGH the walk is refused, never the pages already collected", () => {
  seedPulls(PR_PAGE_SIZE + 1);
  let asked = 0;
  const base = host.rows!;
  substituteCodeHost({ ...host, rows: { ...base, pullHeadRefsPageOf: (request) => {
    asked += 1;
    if (asked === 2) throw new Error("gh: HTTP 403 rate limit exceeded");
    return base.pullHeadRefsPageOf(request);
  } } });
  assert.throws(() => fetchAllPRHeadRefs(), /page 2.*refusing to guess/s,
    "a partial walk is CANNOT-ASK; returning page 1's refs would manufacture stranded branches from "
    + "every PR on the pages never read");
});

/**
 * Whether an answer is JSON, a list, and a list of entries with a head ref is the code host's to read (`pullHeadRefsPageOf`, held in the plugin's tests, where a `null` ref arrives and is refused rather than
 * read as a branch named 'null'). What THIS tool does with the words the code host refuses in is to throw them under its own name: never a page read as empty, which would read every pushed branch as stranded.
 */
test("MUTATION: a page the code host cannot read is a thrown error carrying its words, never a silent empty Set", () => {
  seedPulls(3);
  for (const words of ["gh's PR list (page 1) was not JSON -- refusing to guess. First 200 chars: not json at all", "gh's PR list (page 1) was not an array -- refusing to guess. Got: {}", "PR entry 0 on page 1 has no head ref -- refusing to guess. Got: {\"ref\":null}"]) {
    world().tail.pullwork.unreadablePages.set(1, words);
    assert.throws(() => fetchAllPRHeadRefs(), (error: Error) => error.message === `stranded-branches: ${words}`);
  }
});

test("CONTROL: genuinely zero PRs anywhere is accepted as a real, empty Set", () => {
  const { refs, calls } = fetchAllPRHeadRefs();
  assert.equal(refs.size, 0);
  assert.equal(calls, 1);
});

/**
 * #321 AT ITS SECOND CALL SITE. The at-the-cap refusal lived in `fetchAllPRHeadRefs`, and `fetchOpenPRs`
 * — which uses the same constant, and has `--close` behind it — never had one. Moving the all-PRs
 * listing to pagination would have taken the guard out of the file entirely.
 */
test("MUTATION (#321): fetchOpenPRs landing EXACTLY at the limit is refused, not read as 'a lot of open PRs'", () => {
  seedPulls(PR_LIST_LIMIT);
  assert.throws(() => fetchOpenPRs(), /exactly \d+ OPEN PRs.*cannot tell whether/s);
});

test("CONTROL: one open PR short of the limit is a real, trustworthy count -- the guard must not fire early", () => {
  seedPulls(PR_LIST_LIMIT - 1);
  assert.equal(fetchOpenPRs().length, PR_LIST_LIMIT - 1);
});

test("fetchOpenPRs lists only the OPEN pull requests: a merged and a closed one are not swept", () => {
  fakePull(world(), 1, { headRefName: "agent/open" });
  fakePull(world(), 2, { headRefName: "agent/merged", merged: true, mergedAt: "2026-09-09T10:00:00Z" });
  fakePull(world(), 3, { headRefName: "agent/closed", closedAt: "2026-09-09T11:00:00Z" });
  assert.deepEqual(fetchOpenPRs().map((pr) => pr.headRefName), ["agent/open"]);
});

// --- branchesWithNoPR: pure ---

test("branchesWithNoPR keeps only branches absent from the PR head-ref set", () => {
  const pushed = ["agent/a", "agent/b", "lead/c"];
  const prHeadRefs = new Set(["agent/a"]);
  assert.deepEqual(branchesWithNoPR(pushed, prHeadRefs), ["agent/b", "lead/c"]);
});

test("branchesWithNoPR: a branch with ANY PR state (open, closed, merged) is excluded -- the caller decides which states go into the Set, this function only subtracts", () => {
  const pushed = ["agent/squash-merged"];
  const prHeadRefs = new Set(["agent/squash-merged"]); // caller already included closed/merged PRs
  assert.deepEqual(branchesWithNoPR(pushed, prHeadRefs), []);
});

// --- aheadCount: real git, and this is where the squash-merge trap would resurface if misused ---

test("aheadCount reads commits ahead of main for a genuinely stranded branch", () => {
  assert.equal(aheadCount(BRANCHES.stranded, { run: recordedRun }), 1);
});

test("aheadCount reads ZERO for a pushed branch whose tip already equals main's", () => {
  assert.equal(aheadCount(BRANCHES.empty, { run: recordedRun }), 0);
});

test("MUTATION: aheadCount throws rather than guessing when git cannot answer", () => {
  const run = () => { throw new Error("git: unknown revision"); };
  assert.throws(() => aheadCount("agent/does-not-exist", { run }), /could not compute how far/);
});

// --- strandedCandidates: pure, stage 2 of the filter ---

test("strandedCandidates keeps only branches with a POSITIVE ahead-count", () => {
  const noPR = ["agent/stranded", "agent/empty"];
  const counts = new Map([["agent/stranded", 3], ["agent/empty", 0]]);
  assert.deepEqual(strandedCandidates(noPR, counts), [{ branch: "agent/stranded", aheadCount: 3 }]);
});

test("strandedCandidates treats a missing map entry as zero, not as a crash", () => {
  const noPR = ["agent/never-looked-up"];
  const counts = new Map();
  assert.deepEqual(strandedCandidates(noPR, counts), []);
});

// --- THE SQUASH-MERGE TRAP, end to end: the exact defeat this file's header describes ---

test("THE TWO-STAGE FILTER: a squash-merged branch is excluded by stage 1, before stage 2's rev-list-count would have wrongly flagged it", () => {
  const { root, bareRoot, strandedBranch, emptyBranch, squashBranch } = buildFixtureRepo();
  try {
    const run = (cmd: string, args: string[]) => rawExecFileSync(cmd, args, { cwd: root, env: sandboxGitEnv(), encoding: "utf8" });
    const pushed = fetchPushedBranches({ run });
    // The squash-merged branch DID have a PR (closed, in this shape) -- supplied here exactly as
    // fetchAllPRHeadRefs would report it from a real `gh pr list --state all`.
    const prHeadRefs = new Set([squashBranch]);
    const noPR = branchesWithNoPR(pushed, prHeadRefs);
    assert.ok(!noPR.includes(squashBranch), "a branch with a PR of ANY state must never reach stage 2");
    assert.ok(noPR.includes(strandedBranch));
    assert.ok(noPR.includes(emptyBranch));

    const counts = new Map(noPR.map((b) => [b, aheadCount(b, { run })]));
    const candidates = strandedCandidates(noPR, counts);
    assert.deepEqual(candidates.map((c) => c.branch), [strandedBranch],
      "the empty-tip branch and the squash-merged branch must both be absent -- only genuinely ahead, PR-less work is a candidate");
  } finally { cleanup(root, bareRoot); }
});

// --- The CLI, end to end, with NO road to GitHub (#1409) ---
//
// It ran `node packages/agent-org/src/stranded-branches.ts` in this checkout and accepted ANY of its three exit codes, so its PR
// listing paged the live pulls API on every local run (worker-capture's census on #1275) -- and with no token it
// still passed, on exit 2. Now the CLI's `main` runs in-process inside the fixture repo above, so its `git` reads that repo's own
// refs, and what it asks of GitHub is the fake code host's: the pull requests it is given. Each documented exit code is
// driven and asserted EXACTLY, which the live version could not do.
//
// WHAT THIS CANNOT CATCH: the real pulls API's answer -- its paging and its `head.ref` field. The page walk and
// its refusals are driven above and in `plugins/github/rows/pullwork-rows.test.ts`; the live read is the audit itself,
// `npm run branches:stranded`, which no local test runs.

const SCRIPT = fileURLToPath(new URL("../stranded-branches.ts", import.meta.url));

/** `main` over the fixture repo's git, with what it printed on each stream and the pages of pull requests it asked the code host for. */
function runCli(cwd: string) {
  const out: string[] = [];
  const err: string[] = [];
  const pages: number[] = [];
  const base = host.rows!;
  substituteCodeHost({ ...host, rows: { ...base, pullHeadRefsPageOf: (request) => { pages.push(request.page); return base.pullHeadRefsPageOf(request); } } });
  const run = (cmd: string, args: string[]) => rawExecFileSync(cmd, args, { cwd, env: sandboxGitEnv(), encoding: "utf8" });
  const status = strandedMain([], { run, out: (line) => { out.push(line); }, err: (line) => { err.push(line); } });
  return { status, stdout: out.join(""), stderr: err.join(""), pages };
}

test("the CLI exits 2, CANNOT ASK, when the code host cannot list PRs -- never a clean sweep over an unread board", () => {
  const { root, bareRoot } = buildFixtureRepo();
  try {
    world().failures.set("pullHeadRefsPageOf", new Error("stub: no GitHub here"));
    const cli = runCli(root);
    assert.equal(cli.status, 2, cli.stderr);
    assert.match(cli.stderr, /COULD NOT AUDIT: stranded-branches: could not list PRs .*\(page 1\)/);
    assert.match(cli.stderr, /stub: no GitHub here/, "with the code host's own words");
  } finally { cleanup(root, bareRoot); }
});

test("the CLI exits 1 and NAMES the one branch that is ahead of main with no PR ever opened", () => {
  const { root, bareRoot, strandedBranch, emptyBranch, squashBranch } = buildFixtureRepo();
  try {
    fakePull(world(), 1, { headRefName: squashBranch, merged: true, mergedAt: "2026-09-09T10:00:00Z" });
    const cli = runCli(root);
    assert.deepEqual(cli.pages, [1], "one short page is the end of the walk");
    assert.equal(cli.status, 1, cli.stderr);
    assert.match(cli.stdout, /PR listing: 1 PR\(s\), 1 distinct head ref\(s\), over 1 REST call\(s\)/);
    assert.match(cli.stdout, new RegExp(`^CANDIDATE  ${strandedBranch}  \\+1 commit\\(s\\) ahead of main`, "m"));
    assert.doesNotMatch(cli.stdout, new RegExp(`CANDIDATE  (${emptyBranch}|${squashBranch})`),
      "the empty-tip branch and the branch with a PR are never candidates");
  } finally { cleanup(root, bareRoot); }
});

test("the CLI exits 0 when every pushed branch has a PR or nothing main lacks", () => {
  const { root, bareRoot, strandedBranch, squashBranch } = buildFixtureRepo();
  try {
    fakePull(world(), 1, { headRefName: squashBranch, merged: true, mergedAt: "2026-09-09T10:00:00Z" });
    fakePull(world(), 2, { headRefName: strandedBranch });
    const cli = runCli(root);
    assert.deepEqual(cli.pages, [1]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /^OK {2}3 pushed branch\(es\) examined, none are stranded-branch candidates/m);
  } finally { cleanup(root, bareRoot); }
});

/**
 * A PULL REQUEST LIVES FOUR HOURS — B1, and what it REFUSES to close is the substance.
 *
 * Closing a PR is the most destructive action in this toolset, so the tests below are weighted the way
 * the risk is: one for the action, four for the refusals. p90 to merge is 2.5 h and the median is 12
 * minutes; the two PRs closed by hand at 02:00Z had been open ~25 hours at 373 and 392 commits behind,
 * and neither was ever going to merge.
 *
 * **`update-branch` changed what "old" means**, and without that the threshold reads as aggressive: PRs no
 * longer drift unattended, so an old PR is one that is genuinely ABANDONED rather than merely stale.
 */
test("THE BOUNDARY: 3h59m is spared and 4h01m is closed — the row's own mutation", () => {
  const spared = decideForPR({ number: 1, ageHours: 3 + 59 / 60 }, { maxAgeHours: 4 });
  const closed = decideForPR({ number: 2, ageHours: 4 + 1 / 60 }, { maxAgeHours: 4 });
  assert.equal(spared.action, "keep");
  assert.equal(closed.action, "close");
  // The rendering matters AT the boundary, which is exactly where somebody checks whether the sweep was
  // right. `toFixed(1)` rendered both as "4.0h", so a spared PR read "4.0h old, under the 4h line" — a
  // number contradicting its own sentence in the one place it would be read closely.
  assert.match(spared.why, /3h59m/);
  assert.match(closed.why, /4h01m/);
});

test("A DRAFT IS NEVER CLOSED BY THE CLOCK — it was never offered for merge", () => {
  const decision = decideForPR({ number: 3, ageHours: 30, isDraft: true }, { maxAgeHours: 4 });
  assert.equal(decision.action, "keep");
  assert.match(decision.why, /draft/);
});

test("`blocked` OUTRANKS THE CLOCK — a person refused it, and a sweep does not overrule a person", () => {
  const decision = decideForPR({ number: 4, ageHours: 30, labels: ["blocked"] }, { maxAgeHours: 4 });
  assert.equal(decision.action, "keep", "the auto-arm sweep already skips `blocked` for this reason; a sweep "
    + "that closes must honour it at least as strictly as one that merely arms");
});

test("GREEN AND BEHIND IS THE TRAIN'S, waiting its turn — B3's interaction, decided here", () => {
  // #460 asks for this to be settled in the row rather than discovered at 4h01m. While syncing is
  // serialised a PR can legitimately wait hours through no fault of its own, and closing it would punish
  // it for the queue's latency. B3 is temporary; this rule is not.
  const queued = decideForPR({ number: 5, ageHours: 9, checksGreen: true, behind: 12 }, { maxAgeHours: 4 });
  assert.equal(queued.action, "keep");
  assert.match(queued.why, /waiting its turn/);
  // But RED and behind is not waiting on the train — the train skips red PRs, so nothing is coming for it.
  const abandoned = decideForPR({ number: 6, ageHours: 9, checksGreen: false, behind: 12 }, { maxAgeHours: 4 });
  assert.equal(abandoned.action, "close");
});

test("THE CLOSURE COMMENT SAYS STALE, NAMES THE BRANCH, AND SAYS IT IS KEPT", () => {
  // A sweep that closed AND deleted would have destroyed #172's work, which turned out to be sound and
  // was re-derived from the branch in an hour. "Stale" and "rejected" need different words because the
  // recoveries are opposite: rebuild this, versus do not.
  const comment = staleClosureComment({ number: 7, headRefName: "agent/example-row" }, "9h00m old");
  assert.match(comment, /STALE by the lifetime sweep, not rejected/);
  assert.match(comment, /agent\/example-row/, "the comment must name the branch somebody has to rebuild from");
  assert.match(comment, /is kept/);
  assert.doesNotMatch(comment, /reject(ed|ing) (this|the) work/i);
});

/** Two stale open pull requests (10 hours old at the sweep's clock, nothing waiting on them) in the code host's world. */
const SWEEP_NOW = new Date("2026-09-08T10:00:00Z");
const seedStale = (numbers: number[]) => numbers.forEach((number) => fakePull(world(), number, { headRefName: `agent/old-${number}`, createdAt: "2026-09-08T00:00:00Z", mergeStateStatus: "DIRTY" }));

test("THE SWEEP IS DRY BY DEFAULT — closing is a thing somebody types", () => {
  // `corpus-prune-orphans.mjs` (#195) set this shape and it matters more here: a scheduled job that
  // forgot a flag must not close pull requests. Without `--close` this names what it WOULD close and
  // touches nothing.
  seedStale([9]);
  const closing = sweepPullRequests({ now: SWEEP_NOW });
  assert.equal(closing.length, 1, "a 10h-old PR nothing is waiting on is past the line");
  assert.deepEqual(world().calls, [], "dry by default: one listing, and no close and no comment");
  assert.equal(world().pulls.get(9)?.closedAt ?? null, null, "nothing may be closed without --close");
  assert.deepEqual(world().pulls.get(9)?.comments, []);
});

test("WITH --close IT COMMENTS FIRST, CLOSES SECOND, AND LEAVES THE BRANCH TO THE PLUGIN'S `pr close` (no --delete-branch: plugins/github/rows/pullwork-rows.test.ts)", () => {
  seedStale([9]);
  sweepPullRequests({ now: SWEEP_NOW, close: true });
  assert.deepEqual(world().calls, ["commentOnCheckoutPull #9", "closeCheckoutPull #9"],
    "the comment must land BEFORE the close, or a reader finds a closed PR with no explanation");
  const stale = prForDecision({ number: 9, headRefName: "agent/old-9", createdAt: "2026-09-08T00:00:00Z", isDraft: false, labels: [], mergeStateStatus: "DIRTY" }, SWEEP_NOW);
  assert.deepEqual(world().pulls.get(9)?.comments, [staleClosureComment(stale, decideForPR(stale, { maxAgeHours: 4 }).why)], "the comment says it is stale, why, and that the branch is kept");
  assert.notEqual(world().pulls.get(9)?.closedAt ?? null, null, "and the pull request is closed");
});

test("checksGreen is NOT read from statusCheckRollup — that field unions superseded runs", () => {
  // Measured tonight: the rollup reported three PRs as failing whose latest run had succeeded, and two
  // sessions read them as red (#450). A sweep that CLOSES on a wrong red is the worst consumer of it.
  const now = new Date("2026-09-08T10:00:00Z");
  const behind = prForDecision({ number: 1, headRefName: "b", createdAt: "2026-09-08T00:00:00Z",
    isDraft: false, labels: [], mergeStateStatus: "BEHIND" }, now);
  assert.equal(behind.checksGreen, true);
  assert.equal(decideForPR(behind, { maxAgeHours: 4 }).action, "keep");
  const dirty = prForDecision({ number: 2, headRefName: "d", createdAt: "2026-09-08T00:00:00Z",
    isDraft: false, labels: [], mergeStateStatus: "DIRTY" }, now);
  assert.equal(dirty.checksGreen, false, "DIRTY is the PR's own problem; the train will not touch it");
});

/**
 * THE FIXTURE ACCEPTANCE — `ceo`'s ruling, 2026-09-08.
 *
 * A row whose evidence is the live queue proves itself twice: its pure decision runs in the acceptance
 * job against **recorded API output committed beside the test**, and the live run is pasted on the row by
 * the owner with a clock, as evidence rather than as the check.
 *
 * **An `Acceptance:` command may never use `gh`** — the acceptance job runs author-written commands under
 * read-only, tracker-less credentials, always, because granting it a token would hand every PR body one.
 *
 * **And a fixture holds the cases that matter, which a live run cannot promise.** Tonight's queue held two
 * PRs, neither four hours old: a live dry-run could not have exercised a single closure, and would have
 * reported `0 past it` as though that proved something. The fixture carries the boundary a minute either
 * side, a draft, a `blocked` PR, the green-and-behind case decided rather than discovered, and #172's
 * actual shape.
 */
test("THE FIXTURE: every decision, against recorded gh output committed beside this test", () => {
  const fixture = JSON.parse(readFileSync(
    fileURLToPath(new URL("./fixtures/open-prs-lifetime.json", import.meta.url)), "utf8"));
  const now = new Date(fixture._now);
  const decided = new Map<number, ReturnType<typeof decideForPR>>(fixture.prs
    .map((pr: { number: number }) => [pr.number, decideForPR(prForDecision(pr, now), { maxAgeHours: 4 })]));

  // Guard the guard: a fixture that failed to load, or a filter that matched nothing, would make every
  // assertion below vacuous -- and this file's own subject is a sweep that must never act on an empty set.
  assert.equal(decided.size, 8, "the fixture must carry all eight rows");

  assert.equal(decided.get(901)?.action, "keep", "3h59m is under the line");
  assert.equal(decided.get(902)?.action, "close", "4h01m is over it");
  assert.equal(decided.get(903)?.action, "keep", "a 30h draft was never offered for merge");
  assert.equal(decided.get(904)?.action, "keep", "a person labelled it `blocked`; a clock does not overrule that");
  assert.equal(decided.get(905)?.action, "keep", "green and behind is the train's, waiting its turn");
  assert.equal(decided.get(906)?.action, "close", "25h and DIRTY -- nothing is coming for it (#172's shape)");
  // The two RECORDED rows were minutes old when captured, so both are kept. That is not a weak assertion:
  // it is the fixture proving the recorded half is real queue data rather than more constructed rows.
  assert.equal(decided.get(486)?.action, "keep");
  assert.equal(decided.get(485)?.action, "keep");
});

test("the fixture says which rows are RECORDED and which are CONSTRUCTED", () => {
  // A fixture that blurs the two invites a reader to believe a hand-written row is evidence of what the
  // queue does. `_source` is required on every row, and at least one must be real recorded output.
  const fixture = JSON.parse(readFileSync(
    fileURLToPath(new URL("./fixtures/open-prs-lifetime.json", import.meta.url)), "utf8"));
  // CLASSIFIED, not measured by length. The first version required `_source.length > 8` and rejected the
  // literal "recorded" -- exactly eight characters -- so the guard refused precisely the rows it most
  // wants to exist. A length heuristic standing in for a decision is the shape this repository names; the
  // question is which of two kinds a row is, and a constructed one owes a reason.
  for (const pr of fixture.prs) {
    const source = String(pr._source ?? "");
    const classified = source === "recorded"
      || (source.startsWith("constructed") && source.length > "constructed — ".length + 10);
    assert.ok(classified,
      `PR ${pr.number}'s _source is ${JSON.stringify(source)} -- it must be exactly "recorded", or `
      + "\"constructed — <why this case is not in the live queue>\"");
  }
  assert.ok(fixture.prs.some((pr: { _source: string }) => pr._source === "recorded"),
    "at least one row must be real recorded output, or this is a hand-written set wearing a fixture's name");
  assert.match(fixture._recordedAt, /^\d{4}-\d{2}-\d{2}T/, "a recording without a date cannot be aged");
});

// --- #1480: a --close that fails part-way exits with its own code, naming what had already landed
//
// The closure comment and the close were two unguarded calls in a loop, so a throw on either escaped `main` and Node
// exited 1, this script's CANDIDATE(S), with PRs already commented on or closed. Driven through `main` in-process
// over the fake code host: a write the case names is refused (`onWrite`), every write is recorded as it is attempted.

const FIRST_PR = 9;
const SECOND_PR = 10;

/** `main --close` over two stale PRs; the one call that throws is named `"<verb> <number>"` (`list`, `comment 9`, `close 10`), or none. */
function driveClose(failAt: string | null) {
  host = createFakeCodeHost();
  substituteCodeHost(host);
  seedStale([FIRST_PR, SECOND_PR]);
  const calls: string[] = [];
  const errs: string[] = [];
  let code: number | undefined;
  let thrown: unknown = null;
  if (failAt === "list") world().failures.set("openPullsForSweep", new Error("Command failed: gh pr list"));
  calls.push("list");
  world().tail.pullwork.onWrite = (line) => {
    const call = line.replace("commentOnCheckoutPull #", "comment ").replace("closeCheckoutPull #", "close ");
    calls.push(call);
    if (call === failAt) throw new Error(`Command failed: gh pr ${call}`);
  };
  try {
    code = strandedMain(["--close"], { out: () => {}, err: (line: string) => { errs.push(line); } });
  } catch (error) {
    thrown = error;
  }
  return { code, thrown, calls, errs };
}

test("#1480 ACCEPTANCE: a close that FAILS after its comment landed exits LANDED_THEN_FAILED, naming what closed and what is still open", () => {
  const driven = driveClose("close 10");
  assert.equal(driven.thrown, null, "the failure is caught, never left to Node's uncaught-throw exit");
  assert.equal(driven.code, EXIT.LANDED_THEN_FAILED);
  assert.ok(![EXIT.OK, EXIT.CANDIDATES, EXIT.CANNOT_ASK].includes(EXIT.LANDED_THEN_FAILED), "a code no other outcome uses");
  assert.deepEqual(driven.calls, ["list", "comment 9", "close 9", "comment 10", "close 10"]);
  assert.equal(driven.errs.length, 1, "one report");
  assert.match(driven.errs[0], /^LANDED, THEN FAILED: `gh pr close 10` failed/);
  assert.match(driven.errs[0], /Closed with a comment, branch kept: #9\./, "it names the PR that closed");
  assert.match(driven.errs[0], /#10 has its closure comment but is still OPEN\. Run only `gh pr close 10`/,
    "and the one command that finishes the job without a second comment");
  assert.match(driven.errs[0], /Command failed: gh pr close 10/, "with the failure's own message");
});

test("#1480: a COMMENT that fails after an earlier close exits LANDED_THEN_FAILED and says re-running --close is safe", () => {
  const driven = driveClose("comment 10");
  assert.equal(driven.thrown, null);
  assert.equal(driven.code, EXIT.LANDED_THEN_FAILED);
  assert.deepEqual(driven.calls, ["list", "comment 9", "close 9", "comment 10"], "no PR is closed without its comment");
  assert.match(driven.errs[0], /branch kept: #9\. Nothing was written to #10\. Re-running --close once the cause below is gone is safe/);
});

test("#1480: the FIRST close failing exits LANDED_THEN_FAILED too -- its comment had landed", () => {
  const driven = driveClose("close 9");
  assert.equal(driven.code, EXIT.LANDED_THEN_FAILED);
  assert.deepEqual(driven.calls, ["list", "comment 9", "close 9"]);
  assert.match(driven.errs[0], /branch kept: none\. #9 has its closure comment but is still OPEN/);
});

test("#1480 CONTROL: a failure before anything landed exits CANNOT_ASK; a --close where every call succeeds exits OK", () => {
  const list = driveClose("list");
  assert.equal(list.thrown, null);
  assert.equal(list.code, EXIT.CANNOT_ASK);
  assert.deepEqual(list.calls, ["list"], "no comment and no close after a failed listing");
  assert.match(list.errs[0], /^COULD NOT SWEEP: Command failed/);
  const first = driveClose("comment 9");
  assert.equal(first.code, EXIT.CANNOT_ASK);
  assert.deepEqual(first.calls, ["list", "comment 9"]);
  assert.match(first.errs[0], /^COULD NOT SWEEP: `gh pr comment 9` failed before any PR was commented on or closed -- nothing was changed/);
  const clean = driveClose(null);
  assert.equal(clean.thrown, null);
  assert.equal(clean.code, EXIT.OK);
  assert.deepEqual(clean.errs, []);
  assert.deepEqual(clean.calls, ["list", "comment 9", "close 9", "comment 10", "close 10"]);
});

test("#1480: the script's header documents every exit code, each on its own line", () => {
  const text = readFileSync(SCRIPT, "utf8");
  const header = text.slice(0, text.indexOf("\nimport "));
  for (const code of Object.values(EXIT)) {
    assert.match(header, new RegExp(`^//\\s+${code}\\s+\\S`, "m"), `exit ${code} has its own line in the header`);
  }
});
