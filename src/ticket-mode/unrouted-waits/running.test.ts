// no-token: none -- git runs only in repositories this file builds in a temporary directory; nothing reaches the network, `gh` or the real home
// A11-516: whether the version of the tool the board runs contains a merged pull request, asked of the tool's mirror by the merge's subject
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandboxGitEnv } from "../../lib/git-env.ts";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { fixRunning, pullOf, type Git } from "./running.ts";

const GIT_ENV = sandboxGitEnv();
const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", ...args], { cwd, env: GIT_ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const pull = (n: number): string => `https://github.com/a11ign/agent-org/pull/${n}`;

/** A tool install whose mirror has `v0.372.2` without #2145's merge, and `v0.372.3` with it; and a `main-<sha>` folder at the merge. */
function install() {
  const work = tmpDir("running-work-");
  git(work, "init", "--quiet", "--initial-branch=main");
  const commit = (message: string): string => {
    writeFileSync(join(work, "file"), message);
    git(work, "add", "-A");
    git(work, "commit", "--quiet", "-m", message);
    return git(work, "rev-parse", "HEAD");
  };
  commit("Merge pull request #2144 from a11ign/admin/a11-509");
  git(work, "tag", "v0.372.2");
  const merge = commit("Merge pull request #2145 from a11ign/admin/a11-510\n\nfix(ticket-mode): a Waiting holder");
  commit("chore(release): v0.372.3");
  git(work, "tag", "v0.372.3");
  const tool = tmpDir("running-tool-");
  git(tool, "clone", "--quiet", "--bare", work, "repo.git");
  git(join(tool, "repo.git"), "config", "remote.origin.url", "https://github.com/a11ign/agent-org.git");
  const folder = (name: string): string => {
    const path = join(tool, "versions", name);
    mkdirSync(path, { recursive: true });
    return path;
  };
  return { folder, merge, work };
}

test("A11-516: a release folder contains a pull request whose merge is in its history, and not one merged after it", async () => {
  const { folder } = install();
  assert.equal(await fixRunning(pull(2145), { toolRoot: folder("v0.372.3") }), "running");
  assert.equal(await fixRunning(pull(2145), { toolRoot: folder("v0.372.2") }), "not-running", "the board on v0.372.2 does not run #2145");
  assert.equal(await fixRunning(pull(2144), { toolRoot: folder("v0.372.2") }), "running");
  assert.equal(await fixRunning(pull(214), { toolRoot: folder("v0.372.3") }), "not-running", "#214 is not #2144 or #2145");
});

test("A11-516: a main folder is its commit, and a checkout install is its own HEAD, whatever its remote's host is called", async () => {
  const { folder, merge, work } = install();
  assert.equal(await fixRunning(pull(2145), { toolRoot: folder(`main-${merge.slice(0, 7)}`) }), "running");
  git(work, "remote", "add", "origin", "git@github-work:a11ign/agent-org.git");
  assert.equal(await fixRunning(pull(2145), { toolRoot: work }), "running");
  git(work, "checkout", "--quiet", "v0.372.2");
  assert.equal(await fixRunning(pull(2145), { toolRoot: work }), "not-running");
});

test("A11-516: a pull request of another repository is elsewhere, and one in a differently cased address of the tool's is not", async () => {
  const { folder } = install();
  assert.equal(await fixRunning("https://github.com/a11ign/plugin/pull/2145", { toolRoot: folder("v0.372.3") }), "elsewhere");
  assert.equal(await fixRunning("https://github.com/A11ign/Agent-Org/pull/2145", { toolRoot: folder("v0.372.3") }), "running");
});

test("A11-516: what git cannot answer is unknown, with its reason, and never running or not running", async () => {
  const { folder } = install();
  assert.deepEqual(await fixRunning(pull(2145), { toolRoot: folder("v9.9.9") }), { unknown: `git cannot read the history of v9.9.9 in ${join(folder("v9.9.9"), "..", "..", "repo.git")}` }, "a version the mirror has no tag for");
  assert.deepEqual(await fixRunning("https://linear.app/a11ign/review/x", { toolRoot: folder("v0.372.3") }), { unknown: "https://linear.app/a11ign/review/x is not a GitHub pull request's address" });
  assert.deepEqual(await fixRunning(pull(2145), { toolRoot: folder("scratch") }), { unknown: `${folder("scratch")} is neither a release nor a main folder` });
  const noRemote: Git = async () => ({ status: 1, stdout: "" });
  assert.deepEqual(await fixRunning(pull(2145), { toolRoot: "/nowhere/versions/v0.372.3", git: noRemote }), { unknown: "/nowhere/repo.git names no repository it is a copy of" });
  const failed: Git = async (_cwd, args) => (args[0] === "config" ? { status: 0, stdout: "https://github.com/a11ign/agent-org\n" } : { status: null, stdout: "" });
  assert.equal(typeof (await fixRunning(pull(2145), { toolRoot: "/nowhere/versions/v0.372.3", git: failed })), "object", "git that did not run is unknown");
});

test("A11-516: an address names its repository and number, and anything else names none", () => {
  assert.deepEqual(pullOf("https://github.com/a11ign/agent-org/pull/2145"), { repo: "a11ign/agent-org", number: 2145 });
  assert.deepEqual(pullOf("https://github.com/a11ign/agent-org/pull/2145/files#diff-1"), { repo: "a11ign/agent-org", number: 2145 }, "an address of one of its pages names it too");
  assert.equal(pullOf("https://github.com/a11ign/agent-org/issues/2145"), null);
  assert.equal(pullOf("https://github.com/a11ign/agent-org/pull/2145x"), null);
});
