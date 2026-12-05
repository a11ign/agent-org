/**
 * no-token: none -- the real `git` runs over repositories in a temporary directory, with a bare repository as the "origin"; nothing reaches GitHub, herdr or a registry
 *
 * A11-375: THE REVIEWER'S CHANGED-FILE SET IS THE PULL REQUEST'S OWN, AS THE CODE HOST LISTS IT.
 *
 * The reviewer worked its changed files out itself, with `git diff origin/main...HEAD` in a clone whose `origin/main` was as old as its last fetch, and its sandbox cannot fetch. agent-org#1970 had merged a newer
 * `main`, and a11ign#5755 had branched from one (1 ahead, 0 behind): against the stale `origin/main` each diff held every file `main` had gained since, and the reviewer blocked both on other tickets' paths.
 *
 * `reviewDiffAsync` is run here in a clone whose `origin/main` is fetched at an old tip, after `main` moved on in the origin. The code host's own list is `git diff --name-only --no-renames main...refs/pull/7/head` in the origin
 * itself, which is what GitHub shows for the pull request. Each case also shows the clone's own three-dot diff DOES carry `main`'s files, so the case really hits a stale base.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { sandboxGitEnv } from "../lib/git-env.ts";
import { reviewDiffAsync, type GitAsync } from "./reviewer-start-async.ts";
import { REVIEW_GIT, baseNameRefusal } from "./reviewer-start-steps.ts";
import { reviewBaseRef, reviewRef } from "./reviewer-tokens-and-checkouts.ts";

const PR = 7;
const SESSION = `reviewer-${PR}`;
const PULL_REF = `refs/pull/${PR}/head`;

/**
 * The world of a review: a bare `origin` whose `main` holds `base.ts`, an author's tree that pushes to it, and the reviewer's clone, made now, so its `origin/main` stays at this first tip whatever `main`
 * becomes.
 */
function world() {
  const root = tmpDir("review-diff-");
  const origin = join(root, "origin.git");
  const author = join(root, "author");
  const clone = join(root, "clone");
  git(root, "init", "--quiet", "--bare", origin);
  git(root, "clone", "--quiet", origin, author);
  commit(author, "base", ["base.ts"]);
  git(author, "push", "--quiet", "origin", "HEAD:refs/heads/main");
  git(root, "clone", "--quiet", origin, clone);
  return { origin, author, clone };
}

/** Writes `files` in `tree` and commits them with `message`. */
function commit(tree: string, message: string, files: readonly string[]): void {
  for (const file of files) writeFileSync(join(tree, file), `${message}: ${file}\n`);
  git(tree, "add", "--", ...files);
  git(tree, "commit", "--quiet", "-m", message);
}

/** `git` in `cwd` with `args`, as a person at a terminal runs it, with a fixed identity and no signing, answering its stdout. */
function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args],
    { cwd, encoding: "utf8", env: gitEnv() });
}

/** The environment every `git` here runs in: the sandboxed one, with no system config. */
const gitEnv = (): NodeJS.ProcessEnv => ({ ...sandboxGitEnv(), GIT_CONFIG_NOSYSTEM: "1" });

/**
 * The `git` every `reviewDiffAsync` here is given (#1401: no test reaches a live default seam): it runs program `cmd` with `args`, the real `git` over this test's own temporary repositories, in the sandboxed
 * environment, answering its stdout and rejecting when it exits non-zero, as the gate's own `git` does.
 */
const localGit: GitAsync = async (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", env: gitEnv() });

/** What the code host, the repository `origin`, lists for the pull request: its files against the merge base with `main` as it has it, and that merge base. */
function codeHostList(origin: string): { files: string[]; mergeBase: string } {
  return { files: git(origin, "diff", "--name-only", "--no-renames", `main...${PULL_REF}`).split("\n").filter(Boolean), mergeBase: git(origin, "merge-base", "main", PULL_REF).trim() };
}

/** The pull request's head into `clone`, as the review checkout fetches it (`REVIEW_GIT.fetch`), and that head. */
function fetchHead(clone: string): string {
  git(clone, ...REVIEW_GIT.fetch(PR, reviewRef(PR)));
  return git(clone, "rev-parse", reviewRef(PR)).trim();
}

/** The three-dot list of `head` against the stale `origin/main` of `clone`: what the reviewer used to work out. */
const staleList = (clone: string, head: string): string[] => git(clone, "diff", "--name-only", "--no-renames", `origin/main...${head}`).split("\n").filter(Boolean);

test("A11-375: a branch that merged a newer main (agent-org#1970) is reviewed on its own files, not the ones main brought in, as the code host lists them", async () => {
  const { origin, author, clone } = world();
  git(author, "checkout", "--quiet", "-b", "feature");
  commit(author, "the ticket's change", ["a.ts"]);
  git(author, "checkout", "--quiet", "main");
  commit(author, "another ticket", ["other.ts", "queue.ts"]);
  git(author, "push", "--quiet", "origin", "main");
  git(author, "checkout", "--quiet", "feature");
  git(author, "merge", "--quiet", "--no-edit", "main");
  git(author, "push", "--quiet", "origin", `HEAD:${PULL_REF}`);
  const head = fetchHead(clone);
  assert.deepEqual(staleList(clone, head).sort(), ["a.ts", "other.ts", "queue.ts"], "POSITIVE CONTROL: the clone's own origin/main...HEAD carries main's files, so this case hits the stale base");

  const diff = await reviewDiffAsync({ git: localGit, pr: PR, session: SESSION, base: "main", head, repoRoot: clone });
  assert.ok(!("refusal" in diff), "refusal" in diff ? diff.refusal : "");
  const host = codeHostList(origin);
  assert.deepEqual(diff.files, ["a.ts"], "the files main brought in are not the pull request's own");
  assert.deepEqual(diff.files, host.files, "the set is the code host's own list");
  assert.equal(diff.mergeBase, host.mergeBase, "and its merge base is the code host's");
  assert.equal(diff.baseTip, git(origin, "rev-parse", "main").trim(), "worked out against main as the code host has it now");
  assert.deepEqual([diff.base, diff.head], ["main", head]);
  assert.equal(git(clone, "rev-parse", reviewBaseRef(PR)).trim(), diff.baseTip, "the base is fetched into the pull request's private base ref");
  assert.deepEqual(staleList(clone, head).sort(), ["a.ts", "other.ts", "queue.ts"], "and the clone's own origin/main is left as it was: nothing reads it");
});

test("A11-375: a branch 1 ahead and 0 behind a main newer than the clone's (a11ign#5755) is reviewed on that one commit's files", async () => {
  const { origin, author, clone } = world();
  git(author, "checkout", "--quiet", "-b", "release");
  commit(author, "the workflows main gained", ["consumer-gate.yml", "README.md"]);
  git(author, "push", "--quiet", "origin", "HEAD:refs/heads/main");
  commit(author, "the acceptance sweep", ["sweep-1.md", "sweep-2.md"]);
  git(author, "push", "--quiet", "origin", `HEAD:${PULL_REF}`);
  const head = fetchHead(clone);
  assert.deepEqual(staleList(clone, head).sort(), ["README.md", "consumer-gate.yml", "sweep-1.md", "sweep-2.md"], "POSITIVE CONTROL: the stale base carries main's files");

  const diff = await reviewDiffAsync({ git: localGit, pr: PR, session: SESSION, base: "main", head, repoRoot: clone });
  assert.ok(!("refusal" in diff), "refusal" in diff ? diff.refusal : "");
  assert.deepEqual(diff.files, ["sweep-1.md", "sweep-2.md"]);
  assert.deepEqual(diff.files, codeHostList(origin).files);
  assert.equal(diff.mergeBase, git(origin, "rev-parse", "main").trim(), "0 behind: the merge base is main's tip");
});

test("A11-375: a rename is listed on both sides, as the code host's own set holds both paths", async () => {
  const { origin, author, clone } = world();
  git(author, "mv", "base.ts", "moved.ts");
  git(author, "commit", "--quiet", "-m", "move");
  git(author, "push", "--quiet", "origin", `HEAD:${PULL_REF}`);
  const diff = await reviewDiffAsync({ git: localGit, pr: PR, session: SESSION, base: "main", head: fetchHead(clone), repoRoot: clone });
  assert.ok(!("refusal" in diff), "refusal" in diff ? diff.refusal : "");
  assert.deepEqual(diff.files, ["base.ts", "moved.ts"]);
  assert.deepEqual(diff.files, codeHostList(origin).files);
});

test("A11-375: no base name, a base the origin does not have, or one a refspec would read as more, is a refusal and never a list worked out against the clone's origin/main", async () => {
  const { author, clone } = world();
  commit(author, "change", ["a.ts"]);
  git(author, "push", "--quiet", "origin", `HEAD:${PULL_REF}`);
  const head = fetchHead(clone);
  const ask = (base: string) => reviewDiffAsync({ git: localGit, pr: PR, session: SESSION, base, head, repoRoot: clone });
  assert.deepEqual(await ask(""), { refusal: "no review diff for PR #7: the code host gave no base branch for it, so its own diff cannot be worked out" });
  const missing = await ask("gone");
  assert.ok("refusal" in missing, "a base the origin does not have is refused");
  assert.match(missing.refusal, /^no review diff for PR #7 against gone \(/);
  for (const odd of ["main:refs/heads/x", "-main", "a..b", "main^"]) {
    assert.deepEqual(await ask(odd), { refusal: `no review diff for PR #7: its base \`${odd}\` is not a branch name this checkout fetches` }, odd);
  }
  assert.ok("files" in await ask("main"), "POSITIVE CONTROL: the same clone answers for a base it can fetch");
});

test("A11-375: every name git takes as a branch is fetched, release+1 and feat/@x among them, and the name check refuses exactly what git refuses", async () => {
  const { author, clone } = world();
  for (const odd of ["release+1", "feat/@x"]) git(author, "push", "--quiet", "origin", `HEAD:refs/heads/${odd}`);
  commit(author, "change", ["a.ts"]);
  git(author, "push", "--quiet", "origin", `HEAD:${PULL_REF}`);
  const head = fetchHead(clone);
  for (const odd of ["release+1", "feat/@x"]) {
    assert.deepEqual(await reviewDiffAsync({ git: localGit, pr: PR, session: SESSION, base: odd, head, repoRoot: clone }).then((diff) => ("files" in diff ? diff.files : diff)), ["a.ts"], odd);
  }
  for (const name of ["main", "a/b", "x+y", "v1.2", "feat/@x", "émoji", "-x", ".x", "x.", "x/", "x.lock", "a//b", "a/.b", "a..b", "a@{1}", "a b", "a~1", "a^", "a:b", "a?", "a*", "a[", "a\\b"]) {
    const gitTakes = spawnSync("git", ["check-ref-format", "--branch", name], { env: sandboxGitEnv() }).status === 0;
    assert.equal(baseNameRefusal(PR, name) === null, gitTakes, name);
  }
});
