import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sandboxGitEnv } from "../../lib/git-env.ts";
import { overlapWait } from "../board-view/overlap-hold.ts";
import type { PoolContext } from "../pool-context.ts";
import { followOverlaps } from "../pool-overlap.ts";
import { enqueue } from "../queue/queue-entries-and-outcomes.ts";
import { markRunning, markStarting, recordPaths, resumeQueue } from "../queue/queue-transitions.ts";
import { emptyQueue } from "../queue.ts";
import type { Ticket } from "../source.ts";
import { defaultGit } from "../worktree.ts";
import { READ_RETRY_MS } from "../queue/start-reads.ts";
import { GENERATED_TTL_MS, generatedOf, readGenerated, takeGeneratedToRead } from "./read.ts";

const REPO = "agent-org";
const SUPPRESSIONS = `${REPO}:eslint-suppressions.json`;
const ticket = (key: string) => ({ key, title: key, description: "", url: "", branch: key.toLowerCase(), status: "Backlog", statusOrder: 0, team: "NBF", project: null, priority: 0 }) as Ticket;
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8", env: sandboxGitEnv() });

/** A clone, under `root`, of a bare remote whose default branch holds the `declaration` as `.agent-org/generated.json` (none when null). */
function cloneWith(root: string, declaration: string | null): string {
  const remote = join(root, "remote.git");
  const seed = join(root, "seed");
  git(root, "init", "--bare", "-b", "main", remote);
  mkdirSync(seed);
  git(seed, "init", "-b", "main");
  writeFileSync(join(seed, "README.md"), "x\n");
  if (declaration !== null) {
    mkdirSync(join(seed, ".agent-org"));
    writeFileSync(join(seed, ".agent-org", "generated.json"), declaration);
  }
  git(seed, "add", ".");
  git(seed, "commit", "-m", "init");
  git(seed, "push", remote, "main");
  const clone = join(root, "clone");
  git(root, "clone", remote, clone);
  return clone;
}

/** A queue of A11-1 running and A11-2 queued, both in `REPO` and both planned on the suppressions file, and a pool over the `clone`, whose time is the `clock`. */
function pool(clone: string, clock = { at: 1_000_000 }) {
  const planned = recordPaths(resumeQueue(enqueue(emptyQueue(2), [ticket("A11-1"), ticket("A11-2")], { model: "opus", effort: "high" }, 1)), new Map([["A11-1", [SUPPRESSIONS]], ["A11-2", [SUPPRESSIONS]]]));
  const queue = markRunning(markStarting(planned, "A11-1", 2), "A11-1", "w1", "w1:p1");
  let held = { ...queue, entries: queue.entries.map((entry) => ({ ...entry, projectRepo: REPO, regionPaths: [] })) };
  const ctx = { store: { get: () => held, set: (next: typeof held) => { held = next; } }, settings: { clones: { [REPO]: clone } }, git: defaultGit, readMs: 10_000, now: () => clock.at, recordSaid: new Set<string>() } as unknown as PoolContext;
  return { ctx, clock, entries: () => held.entries };
}

const inTemp = (body: (root: string) => Promise<void>) => async () => {
  const root = mkdtempSync(join(tmpdir(), "a11-558-"));
  try { await body(root); } finally { rmSync(root, { recursive: true, force: true }); }
};

const DECLARED = JSON.stringify({ generated: [{ path: "eslint-suppressions.json", regenerate: "npx eslint --prune-suppressions src" }] });

test("A11-558: the board reads the declaration from the clone's default branch, and a pass then stamps it on each run, so the two tickets no longer hold each other", inTemp(async (root) => {
  const { ctx, entries } = pool(cloneWith(root, DECLARED));
  assert.equal(overlapWait(entries()[1], entries())?.key, "A11-1", "before the read, the shared file holds the second ticket");
  assert.deepEqual(takeGeneratedToRead(ctx), [REPO]);
  await readGenerated(ctx, [REPO]);
  assert.deepEqual(generatedOf(ctx, REPO), [{ path: "eslint-suppressions.json", regenerate: "npx eslint --prune-suppressions src" }]);
  followOverlaps(ctx);
  assert.deepEqual(entries().map(({ generated }) => generated), [[SUPPRESSIONS], [SUPPRESSIONS]]);
  assert.equal(overlapWait(entries()[1], entries()), null);
}));

test("A11-558: a repository with no declaration has no generated files, and the overlap holds as before", inTemp(async (root) => {
  const { ctx, entries } = pool(cloneWith(root, null));
  await readGenerated(ctx, [REPO]);
  followOverlaps(ctx);
  assert.deepEqual(generatedOf(ctx, REPO), []);
  assert.equal(entries()[0].generated, undefined);
  assert.equal(overlapWait(entries()[1], entries())?.key, "A11-1");
}));

test("A11-558: a refused declaration counts as none, and is said once for its reason", inTemp(async (root) => {
  const { ctx, entries } = pool(cloneWith(root, JSON.stringify({ generated: [{ path: "src/", regenerate: "x" }] })));
  await readGenerated(ctx, [REPO]);
  await readGenerated(ctx, [REPO]);
  followOverlaps(ctx);
  assert.deepEqual(generatedOf(ctx, REPO), []);
  assert.equal(overlapWait(entries()[1], entries())?.key, "A11-1", "every file counts");
  assert.equal([...ctx.recordSaid].filter((said) => said.startsWith(`generated:${REPO}:`)).length, 1, "one line for the repository and the reason");
}));

test("A11-558: a clone that cannot be read counts as none too", async () => {
  const { ctx } = pool("/nonexistent/clone");
  await readGenerated(ctx, [REPO]);
  assert.deepEqual(generatedOf(ctx, REPO), []);
});

test("A11-558: a stamp that dropped out of the declaration is dropped from the runs, and a declaration is read again only after ten minutes", inTemp(async (root) => {
  const { ctx, clock, entries } = pool(cloneWith(root, DECLARED));
  assert.deepEqual(takeGeneratedToRead(ctx), [REPO]);
  assert.deepEqual(takeGeneratedToRead(ctx), [], "a read that is out is not asked for again");
  await readGenerated(ctx, [REPO]);
  followOverlaps(ctx);
  clock.at += GENERATED_TTL_MS - 1;
  assert.deepEqual(takeGeneratedToRead(ctx), [], "kept for ten minutes");
  clock.at += 1;
  assert.deepEqual(takeGeneratedToRead(ctx), [REPO]);
  rmSync(join(root, "clone"), { recursive: true, force: true });
  await readGenerated(ctx, [REPO]);
  followOverlaps(ctx);
  assert.deepEqual(entries().map(({ generated }) => generated), [undefined, undefined], "a declaration that can no longer be read leaves every file counting");
}));

test("A11-558: a read that failed is asked again after the retry time, and not after ten minutes", async () => {
  const { ctx, clock } = pool("/nonexistent/clone");
  assert.deepEqual(takeGeneratedToRead(ctx), [REPO]);
  await readGenerated(ctx, [REPO]);
  clock.at += READ_RETRY_MS - 1;
  assert.deepEqual(takeGeneratedToRead(ctx), []);
  clock.at += 1;
  assert.deepEqual(takeGeneratedToRead(ctx), [REPO]);
});

test("A11-558: only the repositories of queued and live runs, and of runs with a pull request open, are read", () => {
  const { ctx, entries } = pool("/nonexistent/clone");
  ctx.store.set({ ...ctx.store.get(), entries: entries().map((entry) => ({ ...entry, phase: "finished" })) });
  assert.deepEqual(takeGeneratedToRead(ctx), [], "a finished run with no pull request open is not");
});
