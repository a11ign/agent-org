// no-token: lookupClosingIssues
// #4770. THE THIRD DIRECTION OF `closes-mismatch-check.ts`: a PR whose head ref IS an open claimed row's `Claimed-branch:` cannot declare
// `Closes: none` to keep the row open (chairman, 2026-10-10: one deliverable per row). Every fact is INJECTED to the pure functions, and the CLI
// cases run the script against a fake `gh` first on PATH that answers from files (a child process cannot be handed the in-memory fake code host), and the default reads of the step run in this process on
// the FAKE code host's rows, so nothing here reaches GitHub. The claim records are written by
// the REAL writer (`claimRecordComment`), so a change to the record's format reaches this test rather than a hand-copied string. Three THIN CLI cases remain over a `gh` on PATH; the rest of the CLI's decisions are asserted on the fake code host.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  claimedBranchReport, claimedBranchStep, claimedBranchVerdict, closesVerdictOf, lookupClaimedRowsOfTrackers, lookupConsumerFile, lookupOpenClaimedRows, lookupPrHead,
  trackerReposFor, type ClaimedRow, type ClosesFacts, type PrHead,
} from "./closes-mismatch-check.ts";
import { lookupClosingIssues, lookupRecentClosesPrs } from "./merge-guard/lookups.ts";
import { CLAIM_LABEL } from "./claim-labels.ts";
import { forgetActivation, substituteCodeHost } from "./plugins/active.ts";
import { createFakeCodeHost } from "./plugins/fakes/code-host.ts";
import { fakeRow } from "./plugins/fakes/code-host-rows.ts";
import { deliberateRefusalVerdict } from "./deliberate-refusal.ts";
import { homeProjectDeclaration } from "./project-config.ts";
import { claimRecordComment } from "./row-claim.ts";
import { REPO } from "./project-identity.ts";
import type { ClosesDeclaration } from "./acceptance-commands/command-classes-and-declarations.ts";
import { tmpDir } from "./lib/tmp-fixture.ts";

const NONE: ClosesDeclaration = { kind: "none", reason: "the follow-up is another row" };
const CLOSES: ClosesDeclaration = { kind: "closes", numbers: [4770] };
const BRANCH = "agent/a-pull-request-that-4770";
const AT = "2026-10-10T09:00:00Z";

const comment = (body: string, createdAt = AT) => ({ body, createdAt, author: { login: "a11ign-ai-workers" } });
const claim = (branch: string, session = "worker-4770") => comment(claimRecordComment({ session, branch, worktree: "../wt" }));
const release = () => comment(claimRecordComment({ session: "worker-4770", released: true }), "2026-10-10T10:00:00Z");
const row = (number: number, comments: ReturnType<typeof comment>[], { unreadable = false, repo }: { unreadable?: boolean; repo?: string } = {}): ClaimedRow => ({ number, repo, comments, unreadable });
// agent-org#744: a declared tracker other than the default one (the machinery rows of `a11ign/agent-org`, in a11ign's own declaration).
const OTHER = homeProjectDeclaration().tracker.map((tracker) => tracker.repo).find((repo) => repo !== REPO) ?? "a11ign/agent-org";
const OTHER_BRANCH = "agent/a-pull-request-that-agent-org-744";
const OTHER_ROWS = [row(744, [claim(OTHER_BRANCH, "worker-agent-org-744")], { repo: OTHER })];
const head = (branch: string, { fork = false }: { fork?: boolean } = {}): PrHead => ({ branch, fork });

const ROWS = [row(4770, [comment("an ordinary comment"), claim(BRANCH)]), row(4800, [claim("agent/something-else-4800", "worker-4800")])];

// --- claimedBranchReport ---

test("#4770: `Closes: none` on a claimed row's own branch is REFUSED, naming the row and the split instruction", () => {
  const report = claimedBranchReport(NONE, head(BRANCH), ROWS);
  assert.equal(report.ok, false);
  const text = report.ok === false ? report.reasons.join("\n") : "";
  assert.match(text, /claimed branch of open row #4770/);
  assert.match(text, /declare `Closes #4770`/);
  assert.match(text, /file what remains .* as its own row/);
});

test("#4770: the same PR declaring `Closes #n` passes, and the direction has nothing to say", () => {
  const report = claimedBranchReport(CLOSES, head(BRANCH), ROWS);
  assert.deepEqual(report, { ok: true, note: null });
  assert.equal(claimedBranchVerdict(report), null);
});

test("#4770: a PR on a branch no row claimed passes with `Closes: none`, and says why", () => {
  const report = claimedBranchReport(NONE, head("dependabot/npm_and_yarn/left-pad-1.3.1"), ROWS);
  assert.equal(report.ok, true);
  const verdict = claimedBranchVerdict(report);
  assert.equal(verdict?.exit, 0);
  assert.match(verdict?.lines.join("\n") ?? "", /is no open row's claimed branch/);
});

test("#4770: the comparison is by REF -- a PR number equal to a row's number is not a match", () => {
  // Row 4770 is claimed on BRANCH; a PR on a branch that merely ends in the same number holds nothing.
  const report = claimedBranchReport(NONE, head("agent/an-unrelated-change-4770"), ROWS);
  assert.equal(report.ok, true);
});

test("#4770: a RELEASED claim no longer holds its old branch (newest record wins)", () => {
  const released = [row(4770, [claim(BRANCH), release()])];
  assert.equal(claimedBranchReport(NONE, head(BRANCH), released).ok, true);
  const reclaimed = [row(4770, [claim(BRANCH), release(), claim(BRANCH)])];
  assert.equal(claimedBranchReport(NONE, head(BRANCH), reclaimed).ok, false);
});

test("#4770: the row named is the tracker's, in full form when the PR is in another repository", () => {
  const report = claimedBranchReport(NONE, head(BRANCH), ROWS, "a11ign/agent-org");
  const text = report.ok === false ? report.reasons.join("\n") : "";
  assert.match(text, new RegExp(`open row ${REPO.replace(/[./]/g, "\\$&")}#4770`));
  assert.match(text, new RegExp(`declare \`Closes ${REPO.replace(/[./]/g, "\\$&")}#4770\``));
});

test("#4770: a fork's branch is nobody's claim, even under a claimed name", () => {
  assert.equal(claimedBranchReport(NONE, head(BRANCH, { fork: true }), ROWS).ok, true);
});

test("#4770: an unreadable head, an unreadable row list and a row whose record lies beyond the window are SKIPPED with the reason, never passed as clean", () => {
  const noHead = claimedBranchReport(NONE, null, ROWS);
  assert.equal(noHead.ok, null);
  assert.match(noHead.ok === null ? noHead.reason : "", /head branch/);
  const noRows = claimedBranchReport(NONE, head(BRANCH), null);
  assert.equal(noRows.ok, null);
  assert.match(noRows.ok === null ? noRows.reason : "", /claim records/);
  const partial = claimedBranchReport(NONE, head(BRANCH), [row(4001, [comment("late")], { unreadable: true })]);
  assert.equal(partial.ok, null);
  assert.match(partial.ok === null ? partial.reason : "", /#4001 lies beyond the comments read/);
  const verdict = claimedBranchVerdict(partial);
  assert.equal(verdict?.exit, 0, "a skip does not refuse: the check's two other directions still run");
  assert.match(verdict?.lines.join("\n") ?? "", /skipped the claimed-branch comparison/);
});

test("#4770: a row that does name the branch is refused even when ANOTHER row's record is unreadable", () => {
  const report = claimedBranchReport(NONE, head(BRANCH), [row(4001, [], { unreadable: true }), ...ROWS]);
  assert.equal(report.ok, false, "a positive match decides; only the absence of one is unprovable");
});

// --- agent-org#744: the same refusal, whichever declared tracker holds the row ---

test("#744: `Closes: none` on a branch a claim record of the OTHER tracker names is REFUSED, the row named in full and the split instruction given", () => {
  const report = claimedBranchReport(NONE, head(OTHER_BRANCH), { rows: [...ROWS, ...OTHER_ROWS], unreadTrackers: [] });
  assert.equal(report.ok, false);
  const text = report.ok === false ? report.reasons.join("\n") : "";
  assert.ok(text.includes(`claimed branch of open row ${OTHER}#744`), text);
  assert.ok(text.includes(`declare \`Closes ${OTHER}#744\``), "a bare #744 would name an issue of the PR's own repository (#2995)");
  assert.match(text, /file what remains .* as its own row/);
});

test("#744: the same holds for a PR of that tracker's own repository, which still names the row in full", () => {
  const report = claimedBranchReport(NONE, head(OTHER_BRANCH), OTHER_ROWS, OTHER);
  assert.ok(report.ok === false && report.reasons[1].includes(`declare \`Closes ${OTHER}#744\``));
});

test("#744: a branch no tracker's claim names passes `Closes: none -- <reason>`, with both trackers read", () => {
  const report = claimedBranchReport(NONE, head("agent/an-unrelated-change-9"), { rows: [...ROWS, ...OTHER_ROWS], unreadTrackers: [] });
  assert.deepEqual(report, { ok: true, note: "agent/an-unrelated-change-9 is no open row's claimed branch" });
});

test("#744: an unreadable tracker is `could not tell`, named, and never `no claim`", () => {
  const report = claimedBranchReport(NONE, head("agent/an-unrelated-change-9"), { rows: ROWS, unreadTrackers: [OTHER] });
  assert.equal(report.ok, null);
  assert.ok(report.ok === null && report.reason.includes(`could not read the open claimed rows of ${OTHER}`), JSON.stringify(report));
  const verdict = claimedBranchVerdict(report);
  assert.equal(verdict?.exit, 0, "a skip does not refuse: CI asks again, and a pull request that finishes no row is not stopped by a blip");
});

test("#744: a match in a readable tracker refuses even when another tracker could not be read", () => {
  const report = claimedBranchReport(NONE, head(BRANCH), { rows: ROWS, unreadTrackers: [OTHER] });
  assert.equal(report.ok, false, "a positive match decides; only the absence of one is unprovable");
});

test("#744: `trackerReposFor` is the tracker of the PR's own key first, then every declared tracker, once each", () => {
  const declaration = {
    tracker: [{ key: "", repo: "o/main", board: { owner: "o", number: 1 } }, { key: "tool", repo: "o/tool", board: { owner: "o", number: 2 } }],
    code: [{ key: "", repo: "o/main" }, { key: "tool", repo: "o/tool" }, { key: "lib", repo: "o/lib" }],
  };
  assert.deepEqual(trackerReposFor("o/tool", declaration), ["o/tool", "o/main"]);
  assert.deepEqual(trackerReposFor("o/main", declaration), ["o/main", "o/tool"]);
  assert.deepEqual(trackerReposFor("o/lib", declaration), ["o/main", "o/tool"], "a repository with no tracker of its own files into the primary, and every tracker is still read");
  assert.deepEqual(trackerReposFor("o/elsewhere", declaration), ["o/main", "o/tool"]);
});

test("#744: `lookupClaimedRowsOfTrackers` keeps one tracker's rows when another's read failed, and names the failed one", () => {
  const read = (repo: string) => (repo === "o/down" ? null : [row(1, [claim("agent/x-1")], { repo })]);
  const got = lookupClaimedRowsOfTrackers(["o/up", "o/down"], read);
  assert.deepEqual(got.unreadTrackers, ["o/down"]);
  assert.deepEqual(got.rows.map((r) => r.repo), ["o/up"]);
  assert.deepEqual(lookupClaimedRowsOfTrackers([], read), { rows: [], unreadTrackers: [] });
});

// --- claimedBranchStep: the wiring, with the two reads injected ---

test("#4770 step: asks GitHub only for a `none` declaration", () => {
  let asked = 0;
  const reads = { head: () => { asked++; return head(BRANCH); }, rows: () => { asked++; return ROWS; } };
  assert.equal(claimedBranchStep(CLOSES, { prNumber: 9, prRepo: REPO }, reads), null);
  assert.equal(asked, 0, "a well-formed `Closes #n` costs nothing extra");
  const verdict = claimedBranchStep(NONE, { prNumber: 9, prRepo: REPO }, reads);
  assert.equal(verdict?.exit, 1);
  assert.equal(asked, 2);
  assert.match(verdict?.lines[0] ?? "", /REFUSED/);
});

// --- the step's own reads (A11-160, step 9: the code host's rows), on the fake code host ---

afterEach(() => forgetActivation());

/** The comments of a claimed row as the world keeps them, in order. */
const commentsOf = (comments: ClaimedRow["comments"]) => comments.map((c, i) => ({ id: i + 1, body: String(c.body), createdAt: String(c.createdAt), author: c.author?.login }));

test("#4770 step on the code host: `Closes: none` on a claimed row's own branch is refused, with the default reads of the step and no reader injected", () => {
  const { pull } = claimedWorld();
  pull(4801, BRANCH);
  const verdict = claimedBranchStep(NONE, { prNumber: 4801, prRepo: REPO });
  assert.equal(verdict?.exit, 1);
  assert.match(verdict?.lines.join("\n") ?? "", /claimed branch of open row #4770/);
});

test("#4770 step on the code host: a branch no claimed row names passes, and a released claim does not hold its branch", () => {
  const { pull, world } = claimedWorld();
  pull(4801, "dependabot/pnpm/yaml-2.8.0");
  assert.match(claimedBranchStep(NONE, { prNumber: 4801, prRepo: REPO })?.lines.join("\n") ?? "", /claimed branch ok -- dependabot\/pnpm\/yaml-2\.8\.0 is no open row's claimed branch/);
  pull(4802, BRANCH);
  world.rows.get(4770)?.comments.push({ id: 99, body: release().body, createdAt: release().createdAt, author: "a11ign-ai-workers" });
  assert.equal(claimedBranchStep(NONE, { prNumber: 4802, prRepo: REPO })?.exit, 0, "CONTROL: the same branch is refused until the row's claim is released");
});

test("#4770 step on the code host: a claim record beyond the comments read is `could not tell`, named, and never `no claim`", () => {
  const { pull, world } = claimedWorld();
  pull(4801, "agent/an-unrelated-change-9");
  // the claim record is the OLDEST of 151 comments: the newest 100 the read takes do not hold it
  world.rows.get(4770)!.comments = [{ id: 1, body: claim(BRANCH).body, createdAt: AT, author: "a11ign-ai-workers" },
    ...Array.from({ length: 150 }, (_, i) => ({ id: 1000 + i, body: `noise ${i}`, createdAt: AT, author: "someone" }))];
  const verdict = claimedBranchStep(NONE, { prNumber: 4801, prRepo: REPO });
  assert.equal(verdict?.exit, 0);
  assert.match(verdict?.lines.join("\n") ?? "", /the claim record of #4770 lies beyond the comments read/);
});

test("#4770 step on the code host: claimed rows the host could not read are `could not tell`, not `no claim`; a head it could not read is no verdict at all", () => {
  const { pull, world } = claimedWorld();
  pull(4801, BRANCH);
  world.failures.set("claimedRowsWithComments", new Error("HTTP 502"));
  const verdict = claimedBranchStep(NONE, { prNumber: 4801, prRepo: REPO });
  assert.equal(verdict?.exit, 0);
  assert.match(verdict?.lines.join("\n") ?? "", /skipped the claimed-branch comparison -- could not read the open claimed rows of /);
  world.failures.delete("claimedRowsWithComments");
  world.failures.set("headBranchAndForkOf", new Error("HTTP 502"));
  assert.equal(lookupPrHead(4801, REPO), null, "a failed head read is null, never a branch");
});

test("#4770: `lookupOpenClaimedRows` returns the claimed open rows of the tracker with their comments, and null for more rows than one page holds", () => {
  const { world } = claimedWorld();
  world.rows.set(5000, fakeRow(world, 5000, { state: "CLOSED", labels: [CLAIM_LABEL] }));
  world.rows.set(5001, fakeRow(world, 5001, { labels: ["ready"] }));
  const got = lookupOpenClaimedRows(REPO);
  assert.deepEqual(got?.map((r) => [r.number, r.repo, r.comments.length, r.unreadable]), [[4770, REPO, 2, false], [4800, REPO, 1, false]], "open and claimed only: a closed row and an unclaimed one are not in it");
  for (let number = 6000; number < 6101; number++) world.rows.set(number, fakeRow(world, number, { labels: [CLAIM_LABEL] }));
  assert.equal(lookupOpenClaimedRows(REPO), null, "a page that is not the whole population is a failed read, not a short list");
});

test("#4770: `lookupPrHead` is the pull request's head branch, and whether it is a fork's", () => {
  const { pull } = claimedWorld();
  pull(4801, BRANCH);
  pull(4802, "someone/fix", { isCrossRepository: true });
  assert.deepEqual(lookupPrHead(4801, REPO), { branch: BRANCH, fork: false });
  assert.deepEqual(lookupPrHead(4802, REPO), { branch: "someone/fix", fork: true });
  assert.equal(lookupPrHead(4999, REPO), null, "a pull request the host does not hold is a read that failed");
});

test("agent-org#873/#839: `lookupConsumerFile` reads one file of the consumer's default branch, or as a commit left it, and is null for a file it cannot read", () => {
  const host = createFakeCodeHost();
  host.rowsWorld.tail.closing.consumerFiles.set("o/consumer:routing.json", '{"routing":{"question":true}}');
  host.rowsWorld.tail.closing.consumerFiles.set(`o/consumer:routing.json@${"a".repeat(40)}`, '{"routing":{}}');
  substituteCodeHost(host);
  assert.equal(lookupConsumerFile("o/consumer", "routing.json"), '{"routing":{"question":true}}');
  assert.equal(lookupConsumerFile("o/consumer", "routing.json", "a".repeat(40)), '{"routing":{}}');
  assert.equal(lookupConsumerFile("o/consumer", "absent.json"), null, "could not read is null, never an empty file");
});

// agent-org#744: the CLI's tracker list is the HOME project's declaration, read once at import, and CI's pinned project may declare one tracker
// only. So a case that needs a second tracker runs under a host of its own: a project of nobody's, with a default tracker and a second one.
const FIXTURE = { repo: "acme/widgets", other: "acme/machinery" };
const FIXTURE_DECLARATION = {
  schema: 1,
  roles: { dir: "roles" },
  tracker: [{ key: "", repo: FIXTURE.repo, board: { owner: "acme", number: 1 } }, { key: "machinery", repo: FIXTURE.other, board: { owner: "acme", number: 2 } }],
  code: [{ key: "", repo: FIXTURE.repo }, { key: "machinery", repo: FIXTURE.other }],
  units: { prefix: "acme-", boardReportWorkflow: "board.yml", own: [] },
  vocabulary: {
    labels: { backlog: "backlog", needsChairman: "needs:chairman", outOfRelease: "out-of-release", blocked: "blocked" },
    prefixes: { lane: "lane:", session: "session:", answer: "answer:" },
    milestones: { roadToVersionOne: "Road to one", outOfRelease: "Out of release" },
    lanesFile: "lanes.json",
    templateFields: { acceptance: "Acceptance", closes: "Closes", fleet: "Fleet" },
    fleetQuestion: "Does it need the fleet?",
    resources: [],
  },
};

// --- the whole comparison as `main` asks it, in this process, on the fake code host (A11-160, step 9: what the CLI's cases below fed it as GitHub's JSON is the world's) ---

const linesOf = (verdict: { lines: string[] }) => verdict.lines.join("\n");

test("#4770 comparison on the code host: `Closes: none` on a claimed row's own branch exits 1 and prints the refusal", () => {
  const verdict = comparedOn(claimedWorld(), BRANCH, "Closes: none -- the rest is a later step");
  assert.equal(verdict.exit, 1);
  assert.match(verdict.lines[0], /^CLOSES MISMATCH: REFUSED -- a claimed row's own pull request cannot keep the row open:/);
  assert.match(linesOf(verdict), /claimed branch of open row #4770/);
});

test("#4770 comparison on the code host: the same branch declaring `Closes #4770` goes on to the existing comparison and passes", () => {
  const agreed = comparedOn(claimedWorld(), BRANCH, "Closes #4770", { closes: [{ number: 4770, labels: [] }] });
  assert.equal(agreed.exit, 0);
  assert.match(linesOf(agreed), /declared and resolved agree/);
  assert.equal(comparedOn(claimedWorld(), BRANCH, "Closes #4770").exit, 1, "CONTROL: the same declaration that GitHub does not resolve is not agreement");
});

test("#4770 comparison on the code host: a branch no row claimed passes with `Closes: none`", () => {
  const verdict = comparedOn(claimedWorld(), "dependabot/pnpm/yaml-2.8.0", "Closes: none -- dependency update");
  assert.equal(verdict.exit, 0);
  assert.match(linesOf(verdict), /claimed branch ok -- dependabot\/pnpm\/yaml-2\.8\.0 is no open row's claimed branch/);
  assert.match(linesOf(verdict), /declared and resolved agree/);
});

test("#4770 comparison on the code host: an unreadable claim record is skipped with its reason, and the other directions still run", () => {
  const setup = claimedWorld();
  setup.world.failures.set("claimedRowsWithComments", new Error("HTTP 502"));
  const verdict = comparedOn(setup, BRANCH, "Closes: none -- the rest is a later step");
  assert.equal(verdict.exit, 0);
  assert.match(linesOf(verdict), /skipped the claimed-branch comparison -- could not read the open claimed rows/);
  assert.match(linesOf(verdict), /declared and resolved agree/);
});

const twoTrackerVerdict = (body: string) => cliVerdict(body, { prRepo: FIXTURE.repo, declaration: { tracker: FIXTURE_DECLARATION.tracker, code: FIXTURE_DECLARATION.code } });
/** The reads of the CLI (`cliFacts`), composed from the module's own default lookups: the pull request is #4800 of `prRepo`, the comparison is `closesVerdictOf`, and `declaration` names the trackers read. */
function cliVerdict(body: string, { prRepo = REPO, declaration = homeProjectDeclaration() }: { prRepo?: string; declaration?: Parameters<typeof trackerReposFor>[1] } = {}) {
  const facts: ClosesFacts = {
    resolved: () => lookupClosingIssues(4800, prRepo),
    claimed: { head: lookupPrHead, rows: (repo) => lookupClaimedRowsOfTrackers(trackerReposFor(repo, declaration)) },
    acceptance: () => ({ text: "", named: "the body" }),
    consumerFile: lookupConsumerFile,
    recent: () => lookupRecentClosesPrs(),
  };
  return closesVerdictOf(body, 4800, prRepo, facts);
}
const onTwoTrackers = (setup: ReturnType<typeof twoTrackerWorld>, branch: string, body: string) => comparedOn(setup, branch, body, { ask: twoTrackerVerdict });
// agent-org#744: a project of nobody's, with a default tracker and a second one. The rows of the second tracker are the world's foreign rows.
function twoTrackerWorld() {
  const setup = claimedWorld();
  setup.world.repo = FIXTURE.repo;
  setup.world.foreignRows.set(`${FIXTURE.other}#744`, fakeRow(setup.world, 744, { labels: [CLAIM_LABEL], comments: commentsOf(OTHER_ROWS[0].comments) }));
  return setup;
}

/** The fake code host the default reads ask: the tracker's repository is `REPO`, and each seeded claimed row carries the claim label and its comments in order. */
function claimedWorld(rows: ClaimedRow[] = ROWS) {
  const host = createFakeCodeHost();
  const world = host.rowsWorld;
  world.repo = REPO;
  for (const { number, comments } of rows) world.rows.set(number, fakeRow(world, number, { labels: [CLAIM_LABEL], comments: commentsOf(comments) }));
  const pull = (number: number, headRefName: string, over: object = {}) => world.pulls.set(number, { number, body: "", headRefName, labels: [], isDraft: false, armed: false, merged: false, mergedAt: null, createdAt: AT, comments: [], ...over });
  substituteCodeHost(host);
  return { host, world, pull };
}

/** Pull request #4800 on `branch` (with the rows GitHub resolves it as closing, `closes`) in the world of `setup`, compared as `main` does for `body`. */
function comparedOn(setup: Pick<ReturnType<typeof claimedWorld>, "pull">, branch: string, body: string, { closes = [], ask = cliVerdict }: { closes?: { number: number; labels: string[] }[]; ask?: typeof cliVerdict } = {}) {
  setup.pull(4800, branch, { closes });
  return ask(body);
}

test("#744 comparison on the code host: `Closes: none` on a branch the OTHER tracker's claim record names exits 1, naming that row in full", () => {
  const verdict = onTwoTrackers(twoTrackerWorld(), OTHER_BRANCH, "Closes: none -- the rest is a later step");
  assert.equal(verdict.exit, 1);
  assert.match(verdict.lines[0], /^CLOSES MISMATCH: REFUSED -- a claimed row's own pull request cannot keep the row open:/);
  assert.ok(linesOf(verdict).includes(`claimed branch of open row ${FIXTURE.other}#744`), linesOf(verdict));
});

test("#744 comparison on the code host: a branch neither tracker's claim names passes `Closes: none`, with both trackers read", () => {
  const verdict = onTwoTrackers(twoTrackerWorld(), "dependabot/pnpm/yaml-2.8.0", "Closes: none -- dependency update");
  assert.equal(verdict.exit, 0);
  assert.match(linesOf(verdict), /is no open row's claimed branch/);
});

test("#744 comparison on the code host: an unreadable other tracker is skipped with its name, never passed as `no claim`", () => {
  const setup = twoTrackerWorld();
  const readClaimed = setup.host.rows!.claimedRowsWithComments;
  setup.host.rows!.claimedRowsWithComments = (request) => {
    if (request.repo === FIXTURE.other) throw new Error("HTTP 502");
    return readClaimed(request);
  };
  const verdict = onTwoTrackers(setup, "agent/an-unrelated-change-9", "Closes: none -- finishes no row");
  assert.equal(verdict.exit, 0);
  assert.ok(linesOf(verdict).includes(`skipped the claimed-branch comparison -- could not read the open claimed rows of ${FIXTURE.other}`), linesOf(verdict));
});

// --- the whole CLI against a fake `gh`: the step's output on a fixture, from a real process ---
// A child process cannot be handed the in-memory fake code host, so these THIN cases keep a `gh` on PATH that answers only what the CLI must read: they prove `main` wires the reads (the tracker list of its project, an unreadable
// read, the exit code and the printed lines). What the comparison DECIDES on each fact is asserted above, in this process, on the fake code host's rows.

const CHECK_CLI = fileURLToPath(new URL("./closes-mismatch-check.ts", import.meta.url));

function runCheck(world: { headRef: string; rows: ClaimedRow[] | "fail"; other?: ClaimedRow[] | "fail" }, body: string) {
  const dir = tmpDir("closes-claimed-branch-");
  const fake = join(dir, "gh");
  const twoTrackers = world.other !== undefined;
  const repo = twoTrackers ? FIXTURE.repo : REPO;
  const pull = { head: { ref: world.headRef, repo: { full_name: repo } }, base: { repo: { full_name: repo } } };
  const issuesOf = (list: ClaimedRow[] | "fail" | undefined) => ({ data: { repository: { issues: { totalCount: list === undefined || list === "fail" ? 0 : list.length,
    nodes: list === undefined || list === "fail" ? [] : list.map((r) => ({ number: r.number, comments: { totalCount: r.comments.length, nodes: r.comments } })) } } } });
  const rows = issuesOf(world.rows);
  const own = { data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } };
  writeFileSync(join(dir, "pull.json"), JSON.stringify(pull));
  writeFileSync(join(dir, "rows.json"), JSON.stringify(rows));
  writeFileSync(join(dir, "other.json"), JSON.stringify(issuesOf(world.other)));
  writeFileSync(join(dir, "own.json"), JSON.stringify(own));
  writeFileSync(fake, `#!/bin/sh
case "$*" in
  *pulls/*) cat "${dir}/pull.json" ;;
  *"issues(states"*"name=${FIXTURE.other.split("/")[1]}"*) [ "${world.other === "fail"}" = true ] && exit 1; cat "${dir}/other.json" ;;
  *"issues(states"*) [ "${world.rows === "fail"}" = true ] && exit 1; cat "${dir}/rows.json" ;;
  *) cat "${dir}/own.json" ;;
esac
`);
  chmodSync(fake, 0o755);
  const result = spawnSync(process.execPath, [CHECK_CLI, "4800"], {
    encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PR_BODY: body, ...(twoTrackers ? { AGENT_ORG_HOST: twoTrackerHost(dir) } : {}) },
  });
  return { status: result.status, out: result.stdout };
}

/** A host file whose primary project declares two trackers, in a fresh directory. @param {string} dir @returns {string} */
function twoTrackerHost(dir: string): string {
  const checkout = join(dir, "checkout");
  mkdirSync(join(checkout, ".agent-org"), { recursive: true });
  mkdirSync(join(checkout, "roles"));
  writeFileSync(join(checkout, "roles/sessions.json"), JSON.stringify({ live: [{ name: "ceo" }], retired: [] }));
  writeFileSync(join(checkout, ".agent-org/project.json"), JSON.stringify(FIXTURE_DECLARATION));
  const hostFile = join(dir, "host.json");
  writeFileSync(hostFile, JSON.stringify({
    schema: 1, home: "/home/agent", binDir: "/home/agent/.local/bin", primary: "proj",
    projects: [{ id: "proj", checkout }], gh: { workers: "/home/agent/workers", leads: "/home/agent/leads", leadsHeader: [], leadsWorkspaces: [] },
  }));
  return hostFile;
}

test("#4770 CLI: `Closes: none` on the claimed branch exits 1 and prints the refusal", () => {
  const { status, out } = runCheck({ headRef: BRANCH, rows: ROWS }, "Closes: none -- the rest is a later step");
  assert.equal(status, 1);
  assert.match(out, /^CLOSES MISMATCH: REFUSED -- a claimed row's own pull request cannot keep the row open:/);
  assert.match(out, /claimed branch of open row #4770/);
});

test("#4770 CLI: an unreadable claim record is skipped with its reason, and the other directions still run", () => {
  const { status, out } = runCheck({ headRef: BRANCH, rows: "fail" }, "Closes: none -- the rest is a later step");
  assert.equal(status, 0);
  assert.match(out, /skipped the claimed-branch comparison -- could not read the open claimed rows/);
  assert.match(out, /declared and resolved agree/);
});

test("#744 CLI: `Closes: none` on a branch the OTHER tracker's claim record names exits 1, naming that row in full (the CLI reads every declared tracker of its project)", () => {
  const { status, out } = runCheck({ headRef: OTHER_BRANCH, rows: ROWS, other: OTHER_ROWS }, "Closes: none -- the rest is a later step");
  assert.equal(status, 1);
  assert.match(out, /^CLOSES MISMATCH: REFUSED -- a claimed row's own pull request cannot keep the row open:/);
  assert.ok(out.includes(`claimed branch of open row ${FIXTURE.other}#744`), out);
});

// --- agent-org#1501: THE HOST GATE'S RECEIVING SIDE. What a11ign's `deliberateRefusals` job refused, asked of one pull request through the caller's `gh`.
// The fake `gh` answers as GitHub's REST and GraphQL would for ONE pull request; each case changes ONE fact and asserts the verdict, so a case that
// passed because the fake answered nothing would be a `cannot-ask`, which is asserted as its own kind.

const HEAD = "a".repeat(40);
const OTHER_TIP = "b".repeat(40);
const AGENT = "a11ign-ai-workers";

const whyOf = (verdict: ReturnType<typeof deliberateRefusalVerdict>): string => (verdict.kind === "clear" ? "" : verdict.why);

type Host = {
  author?: string; state?: string; headSha?: string; headRef?: string; headRepo?: string; baseRepo?: string; labels?: string[]; body?: string;
  tip?: string | null; resolved?: number[] | null; pull?: "unreadable" | "ok";
};

function host(fact: Host = {}) {
  const pullFacts = { author: AGENT, state: "open", headSha: HEAD, headRef: "agent/a-row-1501", headRepo: REPO, baseRepo: REPO, labels: [] as string[],
    body: "Closes #1", tip: HEAD as string | null, resolved: [1] as number[] | null, pull: "ok", ...fact };
  const asked: string[][] = [];
  const run = (args: string[]): string => {
    asked.push(args);
    const path = args[0] === "api" ? args[args.length > 1 && args[1] === "--paginate" ? 2 : 1] : "";
    if (path === `repos/${REPO}/pulls/7`) {
      if (pullFacts.pull === "unreadable") throw new Error("HTTP 502");
      return JSON.stringify({ state: pullFacts.state, user: { login: pullFacts.author }, labels: pullFacts.labels.map((name) => ({ name })), body: pullFacts.body,
        head: { sha: pullFacts.headSha, ref: pullFacts.headRef, repo: { full_name: pullFacts.headRepo } }, base: { repo: { full_name: pullFacts.baseRepo } } });
    }
    if (path === `repos/${REPO}/git/ref/heads/${pullFacts.headRef}`) {
      if (pullFacts.tip === null) throw new Error("HTTP 404");
      return JSON.stringify({ object: { sha: pullFacts.tip } });
    }
    if (args.some((arg) => arg.includes("closingIssuesReferences"))) {
      if (pullFacts.resolved === null) throw new Error("HTTP 502");
      return JSON.stringify({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes: pullFacts.resolved.map((number) => (
        { number, title: "a row", repository: { nameWithOwner: REPO }, labels: { nodes: [] } })) } } } } });
    }
    if (path === `repos/${REPO}/issues/1`) return JSON.stringify({ body: "a row naming no test" });
    return "";
  };
  return { run, asked, verdict: (reads = {}) => deliberateRefusalVerdict({ number: 7, repo: REPO, run, reads }) };
}

test("#1501: a clean agent pull request -- head is the tip, no hold, a Closes GitHub honours -- is clear", () => {
  const out = host().verdict();
  assert.deepEqual(out, { kind: "clear" }, JSON.stringify(out));
});

test("#1501: a head that is not the branch's tip is REFUSED with the reason the job gave (#294), not cannot-ask", () => {
  const out = host({ tip: OTHER_TIP }).verdict();
  assert.equal(out.kind, "refused");
  assert.match(whyOf(out), /GITHUB'S HEAD IS NOT THE BRANCH TIP/);
});

test("#1501: a `hold:` label is REFUSED and names the hold", () => {
  const out = host({ labels: ["hold:ceo"] }).verdict();
  assert.equal(out.kind, "refused");
  assert.match(whyOf(out), /IS HELD/);
});

test("#1501: a `Closes` GitHub will not honour -- declared #1, resolved none -- is REFUSED, and so is the reverse `Closes: none` with a closure", () => {
  const unhonoured = host({ resolved: [] }).verdict();
  assert.equal(unhonoured.kind, "refused");
  assert.match(whyOf(unhonoured), /CLOSES MISMATCH: REFUSED/);
  const accidental = host({ body: "Closes: none -- the follow-up is another row", resolved: [1] }).verdict();
  assert.equal(accidental.kind, "refused");
  assert.match(whyOf(accidental), /CLOSES MISMATCH: REFUSED/);
});

test("#1501: a read that failed is CANNOT-ASK, never clear -- the pull, the branch tip, and GitHub's closing references", () => {
  for (const fact of [{ pull: "unreadable" }, { tip: null }, { resolved: null }] as Host[]) {
    const out = host(fact).verdict();
    assert.equal(out.kind, "cannot-ask", `${JSON.stringify(fact)} -> ${JSON.stringify(out)}`);
  }
});

test("#1501: a fork's head, and a pull request by no org identity, are met by NEITHER refusal even with a held label and a head that is not the tip", () => {
  const broken = { tip: OTHER_TIP, labels: ["hold:ceo"], resolved: [] as number[] };
  assert.deepEqual(host({ ...broken, headRepo: "someone/a-fork" }).verdict(), { kind: "clear" });
  assert.deepEqual(host({ ...broken, author: "an-outside-contributor" }).verdict(), { kind: "clear" });
  // The branch NAME is the author's to choose and decides nothing: an agent-looking branch by an outsider is still an outsider's.
  assert.deepEqual(host({ ...broken, author: "an-outside-contributor", headRef: "agent/looks-like-ours-1" }).verdict(), { kind: "clear" });
});

test("#1501: a caller that already holds a non-org author asks GitHub NOTHING -- the outside pull request pays no read", () => {
  const movedTip = host({ tip: OTHER_TIP });
  const out = deliberateRefusalVerdict({ number: 7, repo: REPO, run: movedTip.run, author: "an-outside-contributor" });
  assert.deepEqual(out, { kind: "clear" });
  assert.equal(movedTip.asked.length, 0);
});

test("#1501: every spelling of the org's logins is an org identity, so each is refused on the same stale head", () => {
  for (const author of ["a11ign-ai-workers", "a11ign-workers[bot]", "app/a11ign-workers"]) {
    const out = host({ author, tip: OTHER_TIP }).verdict();
    assert.equal(out.kind, "refused", `${author}: ${JSON.stringify(out)}`);
  }
});

test("#1501: a pull request that is no longer open asks nothing and is clear", () => {
  assert.deepEqual(host({ state: "closed", tip: OTHER_TIP }).verdict(), { kind: "clear" });
});

test("#1501: the verdict is the CLI's own -- `closesVerdictOf` prints exactly the lines `closes-mismatch-check` would, and exits as it would", () => {
  const facts = (resolved: number[] | null) => ({
    resolved: () => resolved, claimed: { head: () => ({ branch: BRANCH, fork: false }), rows: () => [] }, acceptance: () => ({ text: "", named: "the body" }),
    consumerFile: () => null, recent: () => null,
  });
  assert.deepEqual(closesVerdictOf("Closes #1", 7, REPO, facts([1])), { exit: 0, lines: ["CLOSES MISMATCH: ok -- declared and resolved agree"] });
  const refused = closesVerdictOf("Closes #1", 7, REPO, facts([]));
  assert.equal(refused.exit, 1);
  assert.equal(closesVerdictOf("Closes #1", 7, REPO, facts(null)).exit, 2);
  const viaHost = host({ resolved: [] }).verdict();
  assert.equal(whyOf(viaHost).split("\n")[0], refused.lines[0]);
});
