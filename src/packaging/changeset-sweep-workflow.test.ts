/**
 * A11-540: `changeset-sweep.yml` DELETES THE CHANGESETS A RELEASE CONSUMED, WITH AN OCTO STS TOKEN, AND THE POLICY BEHIND IT HOLDS ONLY WHAT THAT NEEDS.
 *
 * The same two halves as `auto-arm-octo-sts.test.ts`, each with the control that shows it can fail:
 *   - the POLICY (`.github/chainguard/changeset-sweep.sts.yaml`): contents write and pull-request write and nothing else (not `workflows`: the sweep never writes under `.github/workflows/`), and its
 *     patterns accept the schedule and dispatch runs of main's copy of this workflow and refuse the ones that are not. Octo STS matches every pattern against the WHOLE claim, which `fullMatch` reproduces.
 *   - the WORKFLOW: `permissions: {}` at the top, `id-token: write` on the one job only, a token minted before it is used and never replaced by `GITHUB_TOKEN`, no repository code run, and a daily off-the-hour schedule.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(`${ROOT}${path}`, "utf8");
const fullMatch = (pattern: string, value: string) => new RegExp(`^(?:${pattern})$`).test(value);

const REPOSITORY_SUB = "repo:hey-proxie@365637711/atomaut@1388747923";
const WORKFLOW = "hey-proxie/atomaut/.github/workflows/changeset-sweep.yml";

const policy = parse(read(".github/chainguard/changeset-sweep.sts.yaml"));
const workflow = parse(read(".github/workflows/changeset-sweep.yml"));
const steps: any[] = workflow.jobs.sweep.steps;

const mints = (claims: { sub: string; job_workflow_ref: string; event_name: string }) =>
  fullMatch(policy.subject, claims.sub) && fullMatch(policy.claim_pattern.job_workflow_ref, claims.job_workflow_ref) && fullMatch(policy.claim_pattern.event_name, claims.event_name);

test("A11-540: the policy grants contents write and pull-request write and nothing else", () => {
  assert.deepEqual(policy.permissions, { contents: "write", pull_requests: "write" });
});

test("A11-540: the policy mints for main's copy of the sweep on a schedule or a dispatch, and refuses every other run", () => {
  const sub = (tail: string) => `${REPOSITORY_SUB}:${tail}`;
  for (const event_name of ["schedule", "workflow_dispatch"]) {
    assert.ok(mints({ sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name }), `${event_name} on main must mint`);
  }
  const refused: [string, { sub: string; job_workflow_ref: string; event_name: string }][] = [
    ["a branch's copy of the workflow", { sub: sub("ref:refs/heads/feature"), job_workflow_ref: `${WORKFLOW}@refs/heads/feature`, event_name: "workflow_dispatch" }],
    ["main's workflow run from a branch ref", { sub: sub("ref:refs/heads/feature"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "schedule" }],
    ["a pull request", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/pull/1/merge`, event_name: "pull_request" }],
    ["another workflow of this repository", { sub: sub("ref:refs/heads/main"), job_workflow_ref: "hey-proxie/atomaut/.github/workflows/ci.yml@refs/heads/main", event_name: "schedule" }],
    ["a push on main", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "push" }],
    ["another repository's sub", { sub: "repo:a11ign@320310787/a11ign@1280353940:ref:refs/heads/main", job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "schedule" }],
    ["a repository named by name, not id", { sub: "repo:hey-proxie/atomaut:ref:refs/heads/main", job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "schedule" }],
  ];
  for (const [label, claims] of refused) assert.ok(!mints(claims), `${label} must be refused`);
});

test("A11-540: the workflow holds nothing at the top, `id-token: write` and `contents: read` on its one job, and runs daily off the hour and on dispatch", () => {
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(Object.keys(workflow.jobs), ["sweep"]);
  assert.deepEqual(workflow.jobs.sweep.permissions, { "id-token": "write", contents: "read" });
  assert.deepEqual(workflow.on.schedule, [{ cron: "41 6 * * *" }]);
  assert.ok("workflow_dispatch" in workflow.on);
  assert.deepEqual(Object.keys(workflow.on).sort(), ["schedule", "workflow_dispatch"], "no pull_request or push event reaches the token");
});

test("A11-540: the token is minted before it is used, as the identity the policy sits under, and nothing falls back to GITHUB_TOKEN; the job runs no repository code", () => {
  const mint = steps.findIndex((step) => step.uses?.startsWith("octo-sts/action@"));
  const use = steps.findIndex((step) => step.env?.GH_TOKEN !== undefined);
  assert.ok(mint !== -1 && use > mint, "the mint step comes before the step that uses the token");
  assert.equal(steps[mint].with.identity, "changeset-sweep", "the identity names the policy file `changeset-sweep.sts.yaml`");
  assert.match(steps[mint].uses, /@[0-9a-f]{40}( |$)/, "the action is pinned by sha");
  assert.equal(steps[use].env.GH_TOKEN, "${{ steps.octo-sts.outputs.token }}");
  assert.doesNotMatch(JSON.stringify(steps.map((step) => [step.env, step.with])), /secrets\.|github\.token/, "no stored secret and no GITHUB_TOKEN is handed to any step");
  const runWithoutTheWrittenAcceptanceCommand = (step: any) => (step.run ?? "").replace(/node scripts\/changeset-sweep-gone\.ts/g, "");
  for (const step of steps) assert.doesNotMatch(runWithoutTheWrittenAcceptanceCommand(step), /\b(pnpm|npm|npx|node|corepack)\b/, "no install and no node on the job that holds id-token");
  assert.ok(steps.every((step) => !step.uses || /^(octo-sts\/action@|actions\/checkout@)/.test(step.uses)), "the only actions are the mint and the checkout");
});

test("A11-540: the sweep takes what a release consumed from the newest tag's first parent, refuses a path that is not a changeset, and opens one dated pull request at a time", () => {
  const run: string = steps.find((step) => step.env?.GH_TOKEN !== undefined).run;
  assert.match(run, /git tag --list 'v\*' --sort=-v:refname/);
  assert.match(run, /git diff -z --name-only --diff-filter=D "\$\{tag\}\^1" "\$tag" -- \.changeset/);
  assert.match(run, /\^\\\.changeset\/\[\^\/\]\+\\\.md\$/, "the path rule is checked before anything is deleted");
  assert.match(run, /\.changeset\/README\.md/, "the folder's own README is skipped");
  assert.match(run, /startswith\("automation\/changeset-sweep-"\)/, "an open sweep pull request stops the run");
  assert.match(run, /branch="automation\/changeset-sweep-\$\{day\}"/);
  assert.match(run, /node scripts\/changeset-sweep-gone\.ts --file=%s/, "the acceptance file's one command");
  assert.match(run, /no-release: deletes changesets a release already consumed/);
});
