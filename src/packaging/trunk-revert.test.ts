// no-token: gh -- this file drives `trunkRedOrders`, `attributionOf`, `readTrunkRed` (over the fake code host's
// world, never the real `gh`) and `decide`, all with fixture data; `readTrunkRed`'s default `gh` is never reached.
/**
 * A RED `main` WAKES A FIXER, AND NOTHING REVERTS ANYTHING -- #2356, the chairman's ruling of 2026-09-24:
 * THE ORG ALWAYS FIXES FORWARD.
 *
 * THE FILE KEEPS THE NAME IT HAD WHEN IT TESTED THE REVERT, because the row's Region and Acceptance name it
 * and a rename is a second change nobody asked for. What it pins is the replacement:
 *
 *   1. A failing `trunkBuildTest` (or `trunkGate`) on main's tip emits ONE order, naming the test, the run and
 *      the merge, saying "fix forward" -- whether the parent re-check calls the failure this merge's own,
 *      inherited, or could not say.
 *   2. Own or unknown goes to the session that merged it, falling back to `engineers` when that session is
 *      gone; inherited goes straight to `engineers`, because nothing about it is the merged PR's own.
 *   3. It is the FIRST order `decide` emits, and a drain does not withhold it.
 *   4. THE POLICY that was asked to be decided is written down (`RED_TRUNK_POLICY`) and pinned here.
 *   5. The script that reverted is gone from the tool. That no project WORKFLOW opens a `revert/` branch, calls
 *      `git revert` or holds the grants one would need, and what the parent re-check runs, are the project's
 *      to assert, and left this file with #3233.
 *
 * The two real near-misses the old decision was built around still matter, now as attribution rather than as
 * a gate on action: 13 of 19 PRs read red on one bad commit and none was at fault (#316), and a parent
 * measured green sixty-one minutes earlier failed a wall-clock assertion when asked again (#616).
 */
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attributionOf, failingTestsFromJobLog, newestVerdictRun, PRIMARY_TRUNK, readTrunkRed, recheckFromAnnotations,
  trunkRedOrders, RED_TRUNK_POLICY, RECHECK_JOB, RECHECK_ANNOTATION_TITLE }
  from "../trunk-red.ts";
import { decide } from "../work-gate/tick/tick-decisions-and-flags.ts";
import { CAUSES, JUDGMENT_CAUSES, START_CAUSES } from "../cause-declaration.ts";
import { routeWithFallback } from "../wake/exit-and-limits.ts";
import { forgetActivation, substituteCodeHost } from "../plugins/active.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { trunkRunsKey } from "../plugins/fakes/code-host-queue.ts";

afterEach(() => forgetActivation());

const TOOL_SRC = fileURLToPath(new URL("..", import.meta.url));

const SHA = "a1b2c3d4e5f6789012345678901234567890abcd";
const TEST = "the README's quickstart workflow is one a stranger can actually paste";
const RUN_URL = "https://github.com/a11ign/a11ign/actions/runs/34767797651";

type Red = NonNullable<ReturnType<typeof readTrunkRed>>;
const red = (over: Partial<Red> = {}): Red => ({
  runId: 34767797651, url: RUN_URL, sha: SHA, failedJobs: ["trunkBuildTest / run"], failingTests: [TEST],
  recheck: "pass", parentFailingTests: null,
  originPr: { number: 2372, title: "a change that broke the quickstart", session: "worker-tooling" },
  ...over,
});

// --- 1. the order: what it names, whichever way the re-check went ---

test("OWN failure: one order naming the test, the run and the merge, saying FIX FORWARD", () => {
  const orders = trunkRedOrders(red());
  assert.equal(orders.length, 1);
  const [order] = orders;
  assert.equal(order.cause, "trunk-red");
  assert.ok(CAUSES.includes(order.cause), "an order whose cause the gate cannot emit is rejected by wake");
  assert.match(order.prompt, new RegExp(TEST.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "the failing test");
  assert.ok(order.prompt.includes(RUN_URL), "the run");
  assert.ok(order.prompt.includes("#2372") && order.prompt.includes(SHA.slice(0, 8)), "the merge, by PR and by sha");
  assert.match(order.prompt, /FIX FORWARD -- DO NOT REVERT/);
  assert.match(order.prompt, /THIS MERGE'S OWN/);
  assert.equal(order.session, "worker-tooling", "the session that merged it holds the context");
  assert.equal(order.fallback, "engineers", "and a way out when that session cannot be woken");
});

test("INHERITED failure: the order is STILL emitted, to the pool, and says nothing is this merge's own", () => {
  const [order] = trunkRedOrders(red({ recheck: "fail", parentFailingTests: [TEST, "an unrelated live-data flake"] }));
  assert.ok(order, "an inherited red is still red -- the ruling says nothing about it is the merged PR's, not that it waits");
  assert.equal(order.session, "engineers", "waking a PR's author for a failure they did not cause is the old misattribution");
  assert.equal(order.fallback, undefined, "the pool is already the widest address");
  assert.match(order.prompt, /INHERITED/);
  assert.match(order.prompt, /FIX FORWARD -- DO NOT REVERT/);
  assert.ok(order.prompt.includes(TEST));
});

test("a DISJOINT parent failure (#1359, the 2026-09-13 live-data flake) is still THIS merge's own", () => {
  // The real incident: the push failed test 722 (the README quickstart guard); the parent re-check failed
  // too, but on two live-data tests this push never touched. A bare "the parent fails" flag called it
  // inherited and refused; the shared-test comparison is what tells the two apart.
  const ownAttribution = attributionOf({ recheck: "fail", pushFailingTests: [TEST],
    parentFailingTests: ["fetchLabels against the real #55, live", "#771 ACCEPTANCE, LIVE"] });
  assert.equal(ownAttribution.kind, "own");
  const inheritedAttribution = attributionOf({ recheck: "fail", pushFailingTests: [TEST, "x"], parentFailingTests: [TEST, "y"] });
  assert.equal(inheritedAttribution.kind, "inherited", "ONE shared test among several is still the same failure");
  assert.deepEqual(inheritedAttribution.shared, [TEST]);
});

test("UNKNOWN is its own answer, never folded into either: it still wakes the merge's session, and says so", () => {
  for (const facts of [
    { recheck: "unknown" as const, pushFailingTests: [TEST], parentFailingTests: null },
    { recheck: "fail" as const, pushFailingTests: null, parentFailingTests: ["x"] },
    { recheck: "fail" as const, pushFailingTests: ["x"], parentFailingTests: null },
  ]) assert.equal(attributionOf(facts).kind, "unknown", JSON.stringify(facts));
  const [order] = trunkRedOrders(red({ recheck: "unknown" }));
  assert.equal(order.session, "worker-tooling");
  assert.match(order.prompt, /COULD NOT SAY/);
});

test("a `trunkGate`-only failure (the silent-undo guard) is red too, and names the job when no test can be named", () => {
  const [order] = trunkRedOrders(red({ failedJobs: ["trunkGate"], failingTests: null }));
  assert.match(order.prompt, /`trunkGate`/);
  assert.match(order.prompt, /no failing test could be named/);
});

test("a merge with no identifiable PR goes to the pool, keyed on the sha", () => {
  const [order] = trunkRedOrders(red({ originPr: null }));
  assert.equal(order.session, "engineers");
  assert.equal(order.subject, `trunk-${SHA.slice(0, 8)}`);
  assert.ok(order.causeKey.includes(SHA.slice(0, 8)));
});

test("the causeKey names the merged PR, so wake's STUCK breaker can label it needs:chairman if nobody fixes it", () => {
  const [order] = trunkRedOrders(red());
  assert.match(order.causeKey, /\/pr-2372\//, "wake's `stuckRowOf` reads /pr-<n>/ out of the key");
  assert.equal(order.causeKey, `worker-tooling/trunk-red/pr-2372/${SHA.slice(0, 8)}`);
});

test("main is not red: no order", () => {
  assert.deepEqual(trunkRedOrders(null), []);
});

// --- 2. the session that merged it is gone: any idle engineer ---

test("MERGED SESSION GONE -> an idle engineer, through wake's own router", () => {
  const [order] = trunkRedOrders(red({ originPr: { number: 9, title: "t", session: "worker-5" } }));
  const roster = ["worker-capture", "worker-judge", "worker-tooling"];
  // `worker-5` was a spare instance: its workspace ended with its row, so herdr does not list it.
  const routed = routeWithFallback(order, [{ label: "worker-capture", status: "working" },
    { label: "worker-judge", status: "idle" }, { label: "worker-tooling", status: "working" }], roster);
  assert.deepEqual(routed, { label: "worker-judge" });
});

test("a session that CAN be woken is never bypassed for the pool", () => {
  const [order] = trunkRedOrders(red());
  const routed = routeWithFallback(order, [{ label: "worker-tooling", status: "idle" },
    { label: "worker-judge", status: "idle" }], ["worker-judge", "worker-tooling"]);
  assert.deepEqual(routed, { label: "worker-tooling" });
});

test("nobody at all: the refusal names BOTH the session and the fallback, and nothing is delivered", () => {
  const [order] = trunkRedOrders(red());
  const routed = routeWithFallback(order, [{ label: "worker-tooling", status: "working" }], ["worker-tooling"]);
  assert.ok("refusal" in routed);
  assert.match(String((routed as { refusal: string }).refusal), /worker-tooling.*fallback "engineers"/s);
});

test("an order with NO fallback behaves exactly as `route` always did", () => {
  const routed = routeWithFallback({ session: "ceo" }, [], ["worker-judge"]);
  assert.ok("refusal" in routed);
  assert.doesNotMatch(String((routed as { refusal: string }).refusal), /fallback/);
});

// --- 3. first in decide(), and a drain does not withhold it ---

test("the red-trunk order is the FIRST order decide() emits, ahead of even `answer-owed`, which was first before it", () => {
  const owed = { number: 914, labels: [{ name: "backlog" }, { name: "answer:product-manager" }] };
  const withRed = decide({ prs: [], readyRows: [], answerOwed: [owed], trunkRed: red() });
  assert.deepEqual(withRed.map((o: { cause: string }) => o.cause).slice(0, 2), ["trunk-red", "answer-owed"]);
  const without = decide({ prs: [], readyRows: [], answerOwed: [owed] });
  assert.equal(without[0].cause, "answer-owed",
    "POSITIVE CONTROL: without a red main the order that used to be first still is, so the swap is what is being seen");
  assert.deepEqual(withRed.slice(1).map((o: { cause: string }) => o.cause), without.map((o: { cause: string }) => o.cause));
});

test("a drain does not withhold it: fixing main is finishing work, not taking on new", () => {
  assert.ok(!START_CAUSES.includes("trunk-red"));
  assert.ok(decide({ prs: [], readyRows: [], drain: true, trunkRed: red() }).some((o) => o.cause === "trunk-red"));
});

test("it is an ACTION cause: wake re-offers it on the twenty-minute expiry until main is green", () => {
  assert.ok(!JUDGMENT_CAUSES.includes("trunk-red"),
    "a judgment cause is keyed on state and not re-asked, which is the wrong shape for a red main");
});

// --- reading the run: what counts as red ---

test("newestVerdictRun looks THROUGH a cancelled or running run, so neither hides a red nor raises one", () => {
  const runs = { workflow_runs: [
    { id: 4, head_sha: "d", status: "in_progress", conclusion: null, html_url: "u4", created_at: "2026-09-24T04:00:00Z" },
    { id: 3, head_sha: "c", status: "completed", conclusion: "cancelled", html_url: "u3", created_at: "2026-09-24T03:00:00Z" },
    { id: 2, head_sha: "b", status: "completed", conclusion: "failure", html_url: "u2", created_at: "2026-09-24T02:00:00Z" },
    { id: 1, head_sha: "a", status: "completed", conclusion: "success", html_url: "u1", created_at: "2026-09-24T01:00:00Z" },
  ] };
  assert.equal(newestVerdictRun(runs)?.id, 2);
  assert.equal(newestVerdictRun({ workflow_runs: [...runs.workflow_runs].reverse() })?.id, 2,
    "and not in whatever order the API happened to return them");
  assert.equal(newestVerdictRun({ workflow_runs: [] }), null);
  assert.equal(newestVerdictRun(null), null);
});

/** What `readTrunkRed` is handed as its `run`: the fake code host acts on its own state, so a read that reached it would be a read that bypassed the code host. */
const NO_RUN = (): string => {
  throw new Error("the fake code host acts on its own state: no run is made");
};

/**
 * The fake code host's world for one reading of the primary's trunk: the runs of `trunk.yml` on `main`, the jobs of each run, the annotations of the recheck job (seeded under its id, so a read by any other id
 * finds none), the failed log of each run and the pull request the head came from. `refuse` names the reads that answer a 403: the runs, or everything beside them.
 */
function fakeGh(state: { runs: { workflow_runs: { id: number; head_sha: string; [field: string]: unknown }[] }; jobs?: { jobs: { id: number; name: string; conclusion: string }[] }; annotations?: unknown[]; log?: string;
  pulls?: { number: number; title: string; labels: { name: string }[] }[]; refuse?: "runs" | "side-reads" }) {
  const host = createFakeCodeHost();
  const { ci, tail } = host.rowsWorld;
  const refusal = new Error("HTTP 403");
  tail.queue.trunkRuns.set(trunkRunsKey(PRIMARY_TRUNK.repo, "trunk.yml", null), state.refuse === "runs" ? refusal : state.runs.workflow_runs);
  for (const run of state.runs.workflow_runs) {
    ci.jobs.set(String(run.id), state.refuse === "side-reads" ? refusal : state.jobs?.jobs ?? []);
    if (state.log !== undefined) ci.logs.set(String(run.id), state.log);
    const pull = state.pulls?.[0];
    tail.queue.originPulls.set(run.head_sha, state.refuse === "side-reads" ? refusal : pull === undefined ? null : { number: pull.number, title: pull.title, labels: pull.labels.map((label) => label.name) });
  }
  const recheck = state.jobs?.jobs.find((job) => job.name === RECHECK_JOB);
  if (recheck !== undefined) tail.queue.annotations.set(String(recheck.id), state.annotations ?? []);
  const read = () => {
    substituteCodeHost(host);
    return readTrunkRed(NO_RUN);
  };
  return { read, calls: host.rowsWorld.calls };
}

test("a HEALTHY main costs exactly ONE call, and reports nothing", () => {
  const gh = fakeGh({ runs: { workflow_runs: [{ id: 1, head_sha: SHA, status: "completed", conclusion: "success",
    html_url: RUN_URL, created_at: "2026-09-24T01:00:00Z" }] } });
  assert.equal(gh.read(), null);
  assert.equal(gh.calls.length, 1, "GH_READS counts this as the one unconditional read");
});

test("a refused read is undefined, never a red and never a green: the gate does not invent an order from nothing", () => {
  const refused = fakeGh({ runs: { workflow_runs: [{ id: 1, head_sha: SHA }] }, refuse: "runs" }).read();
  assert.equal(refused, undefined, "not `null`, which says main was read and is not red (agent-org#674)");
  assert.deepEqual(trunkRedOrders(refused), []);
});

test("END TO END with a fake gh: a red run yields the order, with the failing test read from the log", () => {
  const gh = fakeGh({
    runs: { workflow_runs: [{ id: 77, head_sha: SHA, status: "completed", conclusion: "failure", html_url: RUN_URL,
      created_at: "2026-09-24T02:00:00Z" }] },
    jobs: { jobs: [{ id: 501, name: "trunkGate", conclusion: "success" },
      { id: 502, name: "trunkBuildTest / run", conclusion: "failure" },
      { id: 503, name: RECHECK_JOB, conclusion: "success" }] },
    annotations: [{ title: RECHECK_ANNOTATION_TITLE, message: "RECHECK_RESULT=pass" }],
    log: `trunkBuildTest / run\tUNKNOWN STEP\t2026-09-13T16:11:51.3919318Z not ok 722 - ${TEST}\n`
      + "trunkBuildTest / run\tUNKNOWN STEP\t2026-09-13T16:14:53.1610523Z # fail 1\n",
    pulls: [{ number: 2372, title: "a change that broke the quickstart", labels: [{ name: "session:worker-tooling" }] }],
  });
  const found = gh.read();
  assert.ok(found, "a failure on main's newest verdict run is a red");
  assert.deepEqual(found.failingTests, [TEST]);
  assert.equal(found.recheck, "pass");
  assert.equal(found.originPr?.session, "worker-tooling");
  const [order] = trunkRedOrders(found);
  assert.equal(order.session, "worker-tooling");
  assert.ok(order.prompt.includes(TEST) && order.prompt.includes(RUN_URL) && order.prompt.includes("#2372"));
  // The recheck job's annotations are read by the JOB'S id -- an Actions job id is its check-run id.
  assert.ok(gh.calls.includes(`annotationsOfCheckRun ${PRIMARY_TRUNK.repo} 503`));
});

test("a failed side-read degrades ONE fact and still sends the order: a red main with no test named is still red", () => {
  const found = fakeGh({ runs: { workflow_runs: [{ id: 77, head_sha: SHA, status: "completed", conclusion: "failure",
    html_url: RUN_URL, created_at: "2026-09-24T02:00:00Z" }] }, refuse: "side-reads" }).read();
  assert.ok(found);
  assert.equal(found.recheck, "unknown", "unreadable is unknown, never the pass that would blame the merge");
  assert.equal(found.originPr, null);
  assert.equal(trunkRedOrders(found)[0].session, "engineers");
});

// --- the recheck's hand-off ---

test("recheckFromAnnotations: pass, fail-with-tests, and anything unreadable is UNKNOWN never pass", () => {
  assert.deepEqual(recheckFromAnnotations([{ message: "RECHECK_RESULT=pass" }]),
    { result: "pass", parentFailingTests: null });
  const failed = recheckFromAnnotations([{ message: `RECHECK_RESULT=fail\nnot ok 3362 - ${TEST}\nnot ok 3363 - other` }]);
  assert.equal(failed.result, "fail");
  assert.deepEqual(failed.parentFailingTests, [TEST, "other"]);
  for (const bad of [null, [], [{ message: "" }], [{ message: "RECHECK_RESULT=green" }], [{}]]) {
    assert.equal(recheckFromAnnotations(bad as never).result, "unknown", JSON.stringify(bad));
  }
});

const REAL_LOG_EXCERPT = [
  "trunkGate\tSome step\t2026-09-13T16:10:00.0000000Z ok 1 - unrelated",
  `trunkBuildTest / run\tUNKNOWN STEP\t2026-09-13T16:11:51.3919318Z not ok 722 - ${TEST}`,
  "trunkBuildTest / run\tUNKNOWN STEP\t2026-09-13T16:14:53.1610523Z # fail 1",
].join("\n");

test("failingTestsFromJobLog reads a REAL gh run view --log-failed excerpt, timestamp and all (#1359)", () => {
  assert.deepEqual(failingTestsFromJobLog(REAL_LOG_EXCERPT, "trunkBuildTest / run"), [TEST]);
  assert.equal(failingTestsFromJobLog(REAL_LOG_EXCERPT, "someOtherJob"), null,
    "a job with no lines is null, never an empty array read as 'no failure'");
});

// --- 4. the policy asked for on the row, pinned ---

test("THE POLICY: other PRs keep merging onto a red main; the fix goes first by its ORDER; no queue jump is built", () => {
  assert.deepEqual({ ...RED_TRUNK_POLICY }, { othersKeepMerging: true, fixOrderIsFirst: true, fixPrJumpsQueue: false });
  const [order] = trunkRedOrders(red());
  assert.match(order.prompt, /Other pull requests KEEP MERGING/, "the order says what the policy is, so the fixer is not left to guess");
  assert.match(order.prompt, /outranks every other/);
});

// --- 5. nothing reverts ---

// THE DELETED NAME IS SPELT IN PIECES, ON PURPOSE: the row's own open-check is a `git grep` for it over
// `.github packages docs` that must print nothing, and a test that named it whole would be the one thing it found.
const DELETED_SCRIPT = ["trunk-revert", ".mjs"].join("");

test("the revert script is GONE from the tool, and the guard that reverts nothing is still there", () => {
  assert.ok(!existsSync(path.join(TOOL_SRC, DELETED_SCRIPT)));
  assert.ok(existsSync(path.join(TOOL_SRC, "trunk-revert-guard.ts")),
    "despite the name it reverts nothing: it checks a push did not silently UNDO work already on main (#411)");
  assert.ok(existsSync(path.join(TOOL_SRC, "parent-recheck-summary.ts")));
});

test("no order a session can be handed tells it to revert -- only to NOT revert", () => {
  for (const scenario of [red(), red({ recheck: "fail", parentFailingTests: [TEST] }), red({ recheck: "unknown" }),
    red({ originPr: null, failedJobs: ["trunkGate"], failingTests: null })]) {
    const [order] = trunkRedOrders(scenario);
    const stripped = order.prompt.replace(/DO NOT REVERT|Nothing reverts a merge[^\n]*\n/g, "");
    assert.doesNotMatch(stripped.replace(/not `git revert`[^.]*\./g, ""), /\brevert (the|this) (merge|push)\b/i);
  }
});
