/**
 * A11-540: THE SWEEP WORKFLOW'S SHELL IS RUN, NOT READ. `changeset-sweep.yml`'s sweep step is taken out of the workflow, run in a scratch checkout of a repository that has had
 * two detached releases (the way toolchain's `release-per-merge` makes them: a commit on no branch that deletes every changeset its parent held, reachable only from its tag), and what it
 * leaves on a bare remote is read back. `gh` is a stand-in that logs its arguments; `git push` goes to the bare remote, because `url.<remote>.insteadOf` maps `https://github.com/` onto it.
 *
 * What each case must show: the right files are deleted (the NEWEST tag by version, not by name; only files still on `main`; never `README.md`), the pull request is opened once with its
 * acceptance file, an open sweep pull request, no tag, nothing left to sweep and a path that is not a changeset each push nothing, and the acceptance file's one command fails when a swept file comes back.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { sandboxGitEnv } from "../lib/git-sandbox.ts";

const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..", "..");
const GONE_SCRIPT = join(ROOT, "scripts", "changeset-sweep-gone.ts");
const SWEEP_STEP: string = parse(readFileSync(join(ROOT, ".github", "workflows", "changeset-sweep.yml"), "utf8")).jobs.sweep.steps.find((step: any) => step.env?.GH_TOKEN !== undefined).run;
const STUB_GH = `#!/bin/sh\nprintf '%s\\n' "$*" >> "$GH_LOG"\ncase "$*" in *"pulls?state=open"*) printf '%s' "$OPEN_PR" ;; esac\n`;
const IDENTITY = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@localhost", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@localhost", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };

const scratches: string[] = [];
after(() => { for (const scratch of scratches) rmSync(scratch, { recursive: true, force: true }); });

interface Fixture { scratch: string; remote: string; checkout: string; mainBefore: string }
interface Shape { released?: boolean; prunedOnMain?: boolean; consumedExtras?: string[]; releaseAlsoDeletesReadme?: boolean }

/**
 * Two detached releases: v1.9.0 consumed `x.md`; v1.10.0 consumed `x.md`, `a.md`, `b.md` and `consumedExtras`. `c.md` is added to `main` after v1.10.0 was cut, so it is not consumed.
 * @param shape what differs from the usual history
 * @returns the scratch directory, the bare remote, a full checkout of `main` and the remote's `main` before any run
 */
function fixture(shape: Shape = {}): Fixture {
  const scratch = mkdtempSync(join(tmpdir(), "changeset-sweep-run-"));
  scratches.push(scratch);
  const remote = join(scratch, "host", "o", "r.git");
  const work = join(scratch, "work");
  mkdirSync(remote, { recursive: true });
  git(remote, ["init", "-q", "--bare", "-b", "main"]);
  mkdirSync(work);
  git(work, ["init", "-q", "-b", "main"]);
  commitFiles(work, { ".changeset/config.json": "{}\n", ".changeset/README.md": "readme\n", ".changeset/x.md": "x\n" }, "first");
  if (shape.released !== false) release(work, "v1.9.0", [".changeset/x.md"]);
  const extras = shape.consumedExtras ?? [];
  commitFiles(work, { ".changeset/a.md": "a\n", ".changeset/b.md": "b\n", ...Object.fromEntries(extras.map((path) => [path, "e\n"])) }, "second");
  if (shape.released !== false) release(work, "v1.10.0", [".changeset/x.md", ".changeset/a.md", ".changeset/b.md", ...extras, ...(shape.releaseAlsoDeletesReadme ? [".changeset/README.md"] : [])]);
  commitFiles(work, shape.prunedOnMain ? { ".changeset/x.md": null, ".changeset/a.md": null, ".changeset/b.md": null } : { ".changeset/c.md": "c\n" }, "third");
  git(work, ["push", "-q", remote, "main", "--tags"]);
  const checkout = join(scratch, "checkout");
  git(scratch, ["clone", "-q", remote, checkout]);
  return { scratch, remote, checkout, mainBefore: git(remote, ["rev-parse", "main"]).trim() };
}

/**
 * A release as toolchain makes it: a commit on no branch that deletes what its parent's `.changeset/` held, tagged, with `main` checked out again.
 * @param work the working repository
 * @param tag the release tag
 * @param deletes the paths the release commit deletes
 */
function release(work: string, tag: string, deletes: string[]): void {
  git(work, ["checkout", "-q", "--detach"]);
  commitFiles(work, Object.fromEntries(deletes.map((path) => [path, null])), `Release ${tag}`);
  git(work, ["tag", tag]);
  git(work, ["checkout", "-q", "main"]);
}

/**
 * @param work the working repository
 * @param files file name to content, written under the repository root
 * @param message the commit message
 */
function commitFiles(work: string, files: Record<string, string | null>, message: string): void {
  for (const [path, content] of Object.entries(files)) {
    if (content === null) git(work, ["rm", "-q", "--", path]);
    else stage(work, path, content);
  }
  git(work, ["commit", "-q", "-m", message]);
}

/**
 * @param work the working repository
 * @param path the file's path under the repository root
 * @param content what to write
 */
function stage(work: string, path: string, content: string): void {
  mkdirSync(dirname(join(work, path)), { recursive: true });
  writeFileSync(join(work, path), content);
  git(work, ["add", "--", path]);
}

/**
 * @param cwd the directory to run git in
 * @param args git's arguments
 * @returns what git printed
 */
function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: { ...sandboxGitEnv(), PATH: process.env.PATH, HOME: cwd, ...IDENTITY } });
}

/**
 * Runs the sweep step in the checkout, the way the job does: `main` checked out with its history and tags, a token, and `gh` and the push taken over.
 * @param fx the fixture
 * @param openPullRequest what the stand-in `gh` answers to "which sweep pull request is open", empty for none
 * @returns the step's exit status and output, and the arguments `gh` was called with
 */
function sweep(fx: Fixture, openPullRequest = ""): { status: number | null; output: string; ghCalls: string[] } {
  const bin = join(fx.scratch, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "gh"), STUB_GH);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(fx.scratch, "sweep.sh"), SWEEP_STEP);
  const log = join(fx.scratch, "gh.log");
  const env = { ...sandboxGitEnv(), ...IDENTITY, PATH: `${bin}:${process.env.PATH}`, HOME: fx.scratch, GH_TOKEN: "token", TMPDIR: fx.scratch, REPO: "o/r", GH_LOG: log, OPEN_PR: openPullRequest,
    GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.${join(fx.scratch, "host")}/.insteadOf`, GIT_CONFIG_VALUE_0: "https://github.com/" };
  const ran = spawnSync("bash", [join(fx.scratch, "sweep.sh")], { cwd: fx.checkout, env, encoding: "utf8" });
  return { status: ran.status, output: ran.stdout + ran.stderr, ghCalls: existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [] };
}

/**
 * @param fx the fixture
 * @returns the branches the sweep pushed to the remote
 */
function pushedBranches(fx: Fixture): string[] {
  return git(fx.remote, ["branch", "--list", "automation/*", "--format=%(refname:short)"]).split("\n").filter(Boolean);
}

test("it deletes what the NEWEST release consumed and is still on main, keeps what came after and the folder's own files, and opens one pull request with its acceptance file", () => {
  const fx = fixture();
  const ran = sweep(fx);
  assert.equal(ran.status, 0, ran.output);
  const [branch] = pushedBranches(fx);
  assert.match(branch, /^automation\/changeset-sweep-\d{4}-\d{2}-\d{2}$/);
  assert.equal(pushedBranches(fx).length, 1);
  const acceptancePath = `.acceptance/${branch.replace("/", "~")}.md`;
  assert.deepEqual(git(fx.remote, ["diff", "--name-status", "main", branch]).split("\n").filter(Boolean).sort(),
    [`A\t${acceptancePath}`, "D\t.changeset/a.md", "D\t.changeset/b.md", "D\t.changeset/x.md"]);
  assert.deepEqual(git(fx.remote, ["ls-tree", "--name-only", branch, ".changeset/"]).split("\n").filter(Boolean).sort(), [".changeset/README.md", ".changeset/c.md", ".changeset/config.json"]);
  assert.equal(git(fx.remote, ["rev-parse", "main"]).trim(), fx.mainBefore, "main is not written");
  const post = ran.ghCalls.filter((call) => call.includes("--method POST"));
  assert.equal(post.length, 1);
  assert.match(post[0], new RegExp(`title=chore\\(changesets\\): sweep 3 changesets that v1\\.10\\.0 consumed -f head=${branch} -f base=main`));
});

test("the pull request's acceptance file lists exactly what was deleted, ends in an `## Acceptance` block with the one command, and that command passes on the branch and fails once a swept file is back", () => {
  const fx = fixture();
  assert.equal(sweep(fx).status, 0);
  const [branch] = pushedBranches(fx);
  const acceptancePath = `.acceptance/${branch.replace("/", "~")}.md`;
  const text = readFileSync(join(fx.checkout, acceptancePath), "utf8");
  assert.deepEqual(text.split("## Swept\n\n")[1].split("\n\n## Acceptance")[0].split("\n"), ["- `.changeset/a.md`", "- `.changeset/b.md`", "- `.changeset/x.md`"]);
  assert.ok(text.endsWith(`## Acceptance\n\n\`\`\`bash\nnode scripts/changeset-sweep-gone.ts --file=${acceptancePath}\n\`\`\`\n`), "the last section is the one command");
  const gone = spawnSync(process.execPath, [GONE_SCRIPT, `--file=${acceptancePath}`], { cwd: fx.checkout, encoding: "utf8" });
  assert.equal(gone.status, 0, gone.stdout);
  writeFileSync(join(fx.checkout, ".changeset", "a.md"), "a\n");
  const back = spawnSync(process.execPath, [GONE_SCRIPT, `--file=${acceptancePath}`], { cwd: fx.checkout, encoding: "utf8" });
  assert.equal(back.status, 1);
  assert.match(back.stdout, /'\.changeset\/a\.md' still exists/);
});

test("the newest tag is the highest by VERSION: v1.10.0 is swept, not v1.9.0, which a name sort would pick", () => {
  const fx = fixture();
  assert.match(sweep(fx).ghCalls.join("\n"), /that v1\.10\.0 consumed/);
});

test("a file the newest release consumed that is no longer on main is not swept, and when none is left the run opens nothing", () => {
  const fx = fixture({ prunedOnMain: true });
  const ran = sweep(fx);
  assert.equal(ran.status, 0, ran.output);
  assert.match(ran.output, /nothing to sweep/);
  assert.deepEqual([pushedBranches(fx), ran.ghCalls.filter((call) => call.includes("--method POST"))], [[], []]);
});

test("`.changeset/README.md` is never swept, even when a release commit deleted it", () => {
  const fx = fixture({ releaseAlsoDeletesReadme: true });
  assert.equal(sweep(fx).status, 0);
  const [branch] = pushedBranches(fx);
  assert.ok(git(fx.remote, ["ls-tree", "--name-only", branch, ".changeset/"]).split("\n").includes(".changeset/README.md"));
});

test("an open sweep pull request stops the run before anything is read or pushed", () => {
  const fx = fixture();
  const ran = sweep(fx, "7");
  assert.equal(ran.status, 0, ran.output);
  assert.match(ran.output, /sweep pull request #7 is still open/);
  assert.deepEqual([pushedBranches(fx), ran.ghCalls.filter((call) => call.includes("--method POST"))], [[], []]);
});

test("a repository with no release tag has nothing consumed, so the run opens nothing", () => {
  const fx = fixture({ released: false });
  const ran = sweep(fx);
  assert.equal(ran.status, 0, ran.output);
  assert.match(ran.output, /no release tag/);
  assert.deepEqual(pushedBranches(fx), []);
});

test("a path the release deleted that is not `.changeset/<name>.md` is REFUSED: the run fails, pushes nothing and leaves the checkout as it was", () => {
  const fx = fixture({ consumedExtras: [".changeset/notes.txt"] });
  const ran = sweep(fx);
  assert.notEqual(ran.status, 0);
  assert.match(ran.output, /'\.changeset\/notes\.txt' \(deleted by v1\.10\.0\) is not a file directly under \.changeset\//);
  assert.deepEqual([pushedBranches(fx), git(fx.checkout, ["branch", "--show-current"]).trim(), git(fx.checkout, ["status", "--porcelain"]).trim()], [[], "main", ""]);
});
