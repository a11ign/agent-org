// no-token: none -- reads two files of this repository and matches the policy's patterns against claim values measured on a11ign/a11ign#4191.
/**
 * a11ign/a11ign#4199: `auto-arm.yml` ARMS WITH AN OCTO STS TOKEN, AND THE POLICY BEHIND IT HOLDS ONLY WHAT ARMING NEEDS.
 *
 * Two halves, each with the control that shows it can fail (a11ign/a11ign's `auto-arm-octo-sts.test.ts` is the original, #4198):
 *   - the POLICY (`.github/chainguard/auto-arm.sts.yaml`): grants pull-request write, contents write and workflows write (A11-203) and nothing else, and
 *     its patterns accept the claims of main's copy of this workflow and refuse the ones that are not. Octo STS matches every pattern against the WHOLE
 *     claim (v0.11.2 README), which `fullMatch` reproduces.
 *   - the WORKFLOW: the job mints before it uses, holds `id-token: write` and no other write, reads no stored token, falls back to nothing, and
 *     carries no `token-reach` probe of the token it no longer reads.
 */
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(`${ROOT}${path}`, "utf8");
const withoutComments = (text: string) => text.split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");
/** One job's block of a comment-stripped workflow, from its two-space key to the next job's. */
const jobBlock = (code: string, name: string) => new RegExp(`^ {2}${name}:\\n[\\s\\S]*?(?=^ {2}[a-z-]+:\\n|(?![\\s\\S]))`, "m").exec(code)?.[0] ?? "";

const fullMatch = (pattern: string, value: string) => new RegExp(`^(?:${pattern})$`).test(value);
/** The value of a top-level or nested `key: value` line of the policy; the policy is flat enough that a parser would add nothing. */
const field = (text: string, key: string) => new RegExp(`^\\s*${key}:\\s*(.+?)\\s*$`, "m").exec(withoutComments(text))?.[1];

const REPOSITORY_SUB = "repo:hey-proxie@365637711/atomaut@1388747923";
const WORKFLOW = "hey-proxie/atomaut/.github/workflows/auto-arm.yml";

const policyText = read(".github/chainguard/auto-arm.sts.yaml");
const POLICY = {
  subject_pattern: field(policyText, "subject_pattern")!,
  job_workflow_ref: field(policyText, "job_workflow_ref")!,
  event_name: field(policyText, "event_name")!,
};

/** Whether a policy would mint for a token with these claims. */
function mints(policy: typeof POLICY, claims: { sub: string; job_workflow_ref: string; event_name: string }): boolean {
  return fullMatch(policy.subject_pattern, claims.sub)
    && fullMatch(policy.job_workflow_ref, claims.job_workflow_ref)
    && fullMatch(policy.event_name, claims.event_name);
}

test("a11ign/a11ign#4199: the policy grants pull-request write, contents write and workflows write, and nothing else (A11-203 added `workflows: write`)", () => {
  const permissions = withoutComments(policyText).split("permissions:")[1]!.split("\n").map((line) => line.trim()).filter(Boolean);
  assert.deepEqual(permissions, ["pull_requests: write", "contents: write", "workflows: write"]);
});

test("a11ign/a11ign#4199: the policy mints for the runs of main's copy of this workflow and refuses the ones that are not its own", () => {
  const sub = (tail: string) => `${REPOSITORY_SUB}:${tail}`;
  const accepted = [
    // a11ign/a11ign#4969: `relay` dispatches `main`'s copy, and `arm-approved` mints as that run.
    ["workflow_dispatch on main", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "workflow_dispatch" }],
  ] as const;
  for (const [label, claims] of accepted) assert.ok(mints(POLICY, claims), `${label} must mint`);

  const refused = [
    ["another workflow in this repository", { sub: sub("ref:refs/heads/main"), job_workflow_ref: "hey-proxie/atomaut/.github/workflows/ci.yml@refs/heads/main", event_name: "pull_request_target" }],
    ["a push on main, which this workflow does not run on", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "push" }],
    // THE GAP a11ign/a11ign#4287's REVIEW CLOSED: a branch's own copy of the file must not mint, whatever its sub says.
    ["pull_request, the branch's copy of the file", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/pull/12/merge`, event_name: "pull_request" }],
    ["a dispatch on another branch", { sub: sub("ref:refs/heads/agent/x"), job_workflow_ref: `${WORKFLOW}@refs/heads/agent/x`, event_name: "workflow_dispatch" }],
    ["pull_request_review, the branch's copy of the file (why `relay` mints nothing)", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/pull/12/merge`, event_name: "pull_request_review" }],
    ["a pull_request event, even carrying main's workflow ref (the event is pinned too)", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "pull_request" }],
    ["pull_request_target claims carrying a branch's workflow ref", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/pull/12/merge`, event_name: "pull_request_target" }],
    // GitHub refuses to start `pull_request_target` on a public repository by default (2026-12-04), and the chairman left that on: no job here runs on it, so the policy admits it no more.
    ["pull_request_target, even as main's copy", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "pull_request_target" }],
    ["another repository's id", { sub: "repo:hey-proxie@365637711/other@1:ref:refs/heads/main", job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "pull_request_target" }],
    ["the name-form subject, which never matches (a11ign/a11ign#4191)", { sub: "repo:hey-proxie/atomaut:ref:refs/heads/main", job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "pull_request_target" }],
    ["a workflow file merely ending the same way", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}.evil@refs/heads/main`, event_name: "pull_request_target" }],
  ] as const;
  for (const [label, claims] of refused) assert.ok(!mints(POLICY, claims), `${label} must NOT mint`);
});

test("a11ign/a11ign#4199 POSITIVE CONTROL for the matcher: a policy widened to any subject mints for what the real one refuses", () => {
  const widened = { ...POLICY, subject_pattern: ".*" };
  const claims = { sub: "repo:evil@1/evil@2:ref:refs/heads/main", job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "workflow_dispatch" };
  assert.ok(mints(widened, claims), "the matcher must be able to say yes");
  assert.ok(!mints(POLICY, claims), "and the real policy says no");
});

test("a11ign/a11ign#4199: arm-approved mints for this identity, before the step that uses it", () => {
  const code = withoutComments(read(".github/workflows/auto-arm.yml"));
  const mint = code.indexOf("uses: octo-sts/action@");
  const use = code.indexOf("steps.octo-sts.outputs.token");
  assert.ok(mint >= 0, "arm-approved must mint with octo-sts/action");
  assert.ok(use > mint, "the step that reads the token must come AFTER the one that mints it");
});

testEach("a11ign/a11ign#4199: only arm-approved mints, for this identity; a pull-request event reaches it only through relay", [
  { name: "the ask for the auto-arm identity", source: "code", expect: "match", pattern: /identity: auto-arm\n/, message: "arm-approved must ask for the auto-arm identity" },
  { name: "the commit pin", source: "code", expect: "match", pattern: /uses: octo-sts\/action@[0-9a-f]{40} # v/, message: "pin the commit, not the movable tag" },
  { name: "no pull_request_target trigger", source: "code", expect: "doesNotMatch", pattern: /pull_request_target/, message: "GitHub refuses to start pull_request_target here (2026-12-04): a job on it never runs" },
  { name: "the pull_request trigger", source: "text", expect: "match", pattern: /^on:\n {2}pull_request:/m, message: "pull-request events reach relay" },
  { name: "every job that mints is arm-approved (or an outside job on a11ign's scope)", source: "mintingJobs", expect: "match", pattern: /^(arm-approved|outside-sweep|outside-stalled)(,(arm-approved|outside-sweep|outside-stalled))*$/, message: "a job on a pull-request event runs the branch's copy and must not mint" },
] as const, (expectation) => {
  const text = read(".github/workflows/auto-arm.yml");
  const code = withoutComments(text);
  const jobs = [...code.split(/^jobs:\n/m)[1]!.matchAll(/^ {2}([a-z-]+):\n/gm)].map((m) => m[1]!);
  const mintingJobs = jobs.filter((name) => jobBlock(code, name).includes("uses: octo-sts/action@")).join(",");
  const sources = { text, code, mintingJobs };
  assert[expectation.expect](sources[expectation.source], expectation.pattern, expectation.message);
});

test("a11ign/a11ign#4199: the minting jobs hold the OIDC request and no write, and nothing reads a stored token or falls back to github.token", () => {
  // `relay` (a11ign/a11ign#4969) is the one job that holds `GITHUB_TOKEN`, deliberately: it mints nothing and only dispatches; its own test is below.
  const whole = withoutComments(read(".github/workflows/auto-arm.yml"));
  const code = whole.replace(jobBlock(whole, "relay"), "");
  assert.notEqual(code, whole, "relay is present and was set aside, so this test is not reading a file without it");
  assert.doesNotMatch(code, /^permissions:/m, "no workflow-level grant: the writes come from the minted token");
  assert.match(code, / {4}permissions:\n(?: {6}contents: read\n)? {6}id-token: write\n/, "the job holds id-token: write and at most a read");
  assert.doesNotMatch(code, /write-all|(?:pull-requests|contents|issues):\s*write/, "no write on GITHUB_TOKEN");
  assert.doesNotMatch(code, /secrets\.|github\.token|FALLBACK_TOKEN|A11IGN_BOT_TOKEN/, "no stored or fallback token");
  assert.doesNotMatch(code, /^ {2}token-reach:/m, "the probe of the stored token goes with the token");
});

test("a11ign/a11ign#4969: a review reaches arming only through `relay` (no mint) and `arm-approved` (main's dispatch, reads reviewDecision first)", () => {
  const text = read(".github/workflows/auto-arm.yml");
  const code = withoutComments(text);
  const job = (name: string) => jobBlock(code, name);
  const relay = job("relay");
  const approved = job("arm-approved");
  assert.ok(relay.length > 0 && approved.length > 0, "both jobs exist");
  assert.match(text, /^ {2}pull_request_review:\n {4}types: \[submitted\]/m);
  const ready = approved.indexOf("gh pr ready");
  assert.ok(ready > approved.indexOf('.reviewDecision != "APPROVED"') && approved.indexOf('.reviewDecision != "APPROVED"') > 0, "reviewDecision is read before the PR is touched");
  assert.ok(ready > approved.indexOf("startswith($prefix)") && approved.indexOf("startswith($prefix)") > 0, "a hold is read before the PR is touched");
  assert.ok(ready > approved.indexOf(".isCrossRepository") && approved.indexOf(".isCrossRepository") > 0, "a fork head is refused before the PR is touched");
});

testEach("a11ign/a11ign#4969: the review jobs hold the grants and the guards the workflow names", [
  { name: "relay holds no minting grant", source: "relay", expect: "doesNotMatch", pattern: /octo-sts|id-token/, message: "relay runs the branch's copy and must not mint" },
  { name: "relay holds the dispatch grant", source: "relay", expect: "match", pattern: / {4}permissions:\n {6}actions: write\n {4}runs-on/, message: "relay holds the dispatch grant and nothing else" },
  { name: "only an approval dispatches", source: "relay", expect: "match", pattern: /github\.event\.review\.state == 'approved'/, message: "a CHANGES_REQUESTED or COMMENTED review does nothing" },
  { name: "a draft's pull-request event does nothing", source: "relay", expect: "match", pattern: /github\.event_name == 'pull_request' && github\.event\.pull_request\.draft == false/, message: "an approved draft is handed over by its approval" },
  { name: "edited relays only for a base change", source: "relay", expect: "match", pattern: /github\.event\.action != 'edited' \|\| github\.event\.changes\.base != null/, message: "a title or body edit does nothing" },
  { name: "unlabeled relays only for a hold", source: "relay", expect: "match", pattern: /github\.event\.action != 'unlabeled' \|\| startsWith\(github\.event\.label\.name, 'hold:'\)/, message: "lifting a hold: label relays; any other label does nothing" },
  { name: "a fork head does nothing", source: "relay", expect: "match", pattern: /head\.repo\.full_name == github\.repository/, message: "a fork head does nothing" },
  { name: "the base is read in relay", source: "relay", expect: "match", pattern: /github\.event\.pull_request\.base\.ref == 'main'/, message: "pull_request_review has no branches filter, so the base is read here" },
  { name: "a newer event cancels the relay it supersedes", source: "relay", expect: "match", pattern: / {4}concurrency:\n {6}group: auto-arm-relay-\$\{\{ github\.event\.pull_request\.number \}\}\n {6}cancel-in-progress: true\n/, message: "one relay per pull request, the newest" },
  { name: "relay dispatches main's copy", source: "relay", expect: "match", pattern: /gh workflow run auto-arm\.yml .*--ref main/ },
  { name: "arm-approved runs only on main's dispatch", source: "approved", expect: "match", pattern: /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/ },
] as const, (expectation) => {
  const code = withoutComments(read(".github/workflows/auto-arm.yml"));
  const sources = { relay: jobBlock(code, "relay"), approved: jobBlock(code, "arm-approved") };
  assert[expectation.expect](sources[expectation.source], expectation.pattern, expectation.message);
});
