import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeCodeHost } from "../../plugins/fakes/code-host.ts";
import type { PullFeedback, QueueRemoval } from "../../plugins/contracts/code-host.ts";
import type { PoolContext } from "../pool-context.ts";
import { answerQueue } from "../pool-merge-queue.ts";
import type { Entry } from "../queue/queue-entries-and-outcomes.ts";
import { conflictFeedback } from "../stack-rebase.ts";
import { conflictsIn } from "../worker-files.ts";
import type { Generated } from "./declared.ts";
import { readGenerated } from "./read.ts";

const LINT: Generated = { path: "eslint-suppressions.json", regenerate: "npx eslint --prune-suppressions src" };
const LOCK: Generated = { path: "pnpm-lock.yaml", regenerate: "pnpm install --lockfile-only" };
const PULL = "https://github.com/a11ign/agent-org/pull/1";
const base = { key: "NBF-1", branch: "nbf-1-fit" };

test("A11-558: a merge that conflicts only in generated files is worded as a regeneration, naming each command, and is still read as a conflict", () => {
  const feedback = conflictFeedback([PULL], base, { files: ["eslint-suppressions.json", "pnpm-lock.yaml"], generated: [LINT, LOCK] });
  const lines = feedback.split("\n");
  assert.equal(lines[0], `${PULL} conflicts with its base branch nbf-1-fit.`);
  assert.equal(lines[1], "Merging NBF-1's branch `nbf-1-fit` conflicted in eslint-suppressions.json, pnpm-lock.yaml.");
  assert.equal(lines[2], "Only generated files conflict (eslint-suppressions.json, pnpm-lock.yaml). Merge the base in, take either side of each, run `npx eslint --prune-suppressions src` (eslint-suppressions.json); `pnpm install --lockfile-only` (pnpm-lock.yaml) at the repository root to rebuild each, commit, and push. Never edit one by hand.");
  assert.equal(lines.length, 3);
  assert.equal(conflictsIn(feedback), `${PULL} conflicts with its base branch nbf-1-fit.`, "the round recognises its conflict line");
});

test("A11-558: a merge that conflicts in source too keeps today's wording, and adds one line naming the generated files and their commands", () => {
  const feedback = conflictFeedback([PULL], base, { files: ["src/x.ts", "eslint-suppressions.json"], generated: [LINT, LOCK] });
  assert.deepEqual(feedback.split("\n").slice(0, 2), [`${PULL} conflicts with its base branch nbf-1-fit.`, "Merging NBF-1's branch `nbf-1-fit` conflicted in src/x.ts, eslint-suppressions.json."]);
  assert.equal(feedback.split("\n")[2], "Of these, eslint-suppressions.json is a generated file: resolve the source files, then rebuild each generated one with `npx eslint --prune-suppressions src` (eslint-suppressions.json) at the repository root. Never edit one by hand.");
});

test("A11-558: with no generated file among the conflicted ones, or none declared, the feedback is today's two lines", () => {
  const today = `${PULL} conflicts with its base branch nbf-1-fit.\nMerging NBF-1's branch \`nbf-1-fit\` conflicted in src/x.ts.`;
  assert.equal(conflictFeedback([PULL], base, { files: ["src/x.ts"], generated: [LINT, LOCK] }), today);
  assert.equal(conflictFeedback([PULL], base, { files: ["src/x.ts"] }), today);
  assert.equal(conflictFeedback([PULL], base, { files: ["eslint-suppressions.json"], generated: [] }), today.replace("src/x.ts", "eslint-suppressions.json"), "an undeclared file is source");
});

const REMOVED_AT = Date.parse("2026-10-25T11:59:08Z");
const entry = { ticket: { key: "A11-1" }, phase: "finished", outcome: { kind: "reviewed", prs: [{ repo: "agent-org", url: PULL }] } } as unknown as Entry;
const read = { state: "open", feedbackAt: null, authors: [], failing: [], failures: [], failedAt: null, conflicting: false, mergeable: true, head: "c".repeat(40), approvedAtHead: true, base: "main", files: ["a.ts"], filesComplete: true,
  queue: { queued: false, removals: [{ at: REMOVED_AT, reason: "merge_conflict", actor: "github-merge-queue", groupCommit: null } as QueueRemoval] } } as unknown as PullFeedback;

/** A pool whose clone of agent-org holds the `declaration` on its default branch (none when null), as a fake `git` answers it. */
function poolWith(declaration: string | null) {
  const git = async (_cwd: string, args: string[]) => {
    if (args[0] === "rev-parse") return "sha";
    if (args[0] === "ls-tree") return declaration === null ? "" : ".agent-org/generated.json\n";
    if (args[0] === "show") return declaration ?? "";
    return "";
  };
  const store = { get: () => ({ entries: [], max: 1, paused: false }), set: () => undefined };
  return { store, settings: { clones: { "agent-org": "/clone" } }, git, readMs: 1000, now: () => 1_000_000, recordSaid: new Set<string>(), codeHost: createFakeCodeHost(), flakes: { record: () => undefined, view: () => ({}) } } as unknown as PoolContext;
}

const PLAIN = `${PULL} conflicts with its base branch main.\nThe merge queue removed it at 2026-10-25T11:59:08Z because of it (merge_conflict). Merge main in, resolve the conflict, and push.`;

test("A11-558: the round the merge queue's conflict removal starts names the repository's generated files and their commands", async () => {
  const ctx = poolWith(JSON.stringify({ generated: [LINT, LOCK] }));
  await readGenerated(ctx, ["agent-org"]);
  const answer = await answerQueue(ctx, entry, [{ url: PULL, read }]);
  assert.equal(answer.conflict, `${PLAIN}\nIf the conflict is only in generated files (eslint-suppressions.json, pnpm-lock.yaml), take either side of each, rebuild each at the repository root with \`npx eslint --prune-suppressions src\` (eslint-suppressions.json); \`pnpm install --lockfile-only\` (pnpm-lock.yaml), commit, and push; never edit one by hand.`);
});

test("A11-558: a repository that declares none gets the merge queue's conflict round as it was", async () => {
  const ctx = poolWith(null);
  await readGenerated(ctx, ["agent-org"]);
  assert.equal((await answerQueue(ctx, entry, [{ url: PULL, read }])).conflict, PLAIN);
});
