// @ts-check
// module: whether the version of the tool the board runs contains a merged pull request (A11-516) -- so the unrouted-wait sweep files a kind again only once its closed ticket's fix is running
//
// THE VERSION THE BOARD RUNS is the folder its process started from (`TOOL_ROOT`), not `<tool>/current`: an update moves `current` before the board restarts onto it. A release folder (`versions/v0.372.3`) is a tag in the
// tool's mirror (`<tool>/repo.git`), a `main-<sha>` folder is that commit in the mirror, and a checkout install is its own `HEAD`. A pull request is in that version when a commit of the version's history is its merge
// (`Merge pull request #<n> from ...`, the subject every merge of the tool's `main` carries), asked of git with `log --grep`, as `dora.ts` and `tool-copy.ts` ask git for ancestry.
// A PULL REQUEST OF ANOTHER REPOSITORY is never in the tool's version: it is `elsewhere`, which the caller weighs. ANYTHING GIT CANNOT ANSWER IS UNKNOWN, with its reason: never read as running or as not running.
import { execFile } from "node:child_process";
import { dirname } from "node:path";
import { TOOL_ROOT } from "../../install/paths.ts";
import { mirrorPath, versionNameOf } from "../../install/tool-versions.ts";
import { isReleaseTag } from "../../lib/release-tag.ts";
import { sandboxGitEnv } from "../../lib/git-env.ts";

const GIT_TIMEOUT_MS = 10_000;
const MAIN_FOLDER = /^main-([0-9a-f]{7,40})$/;
const PULL_URL = /^https:\/\/github\.com\/(?<owner>[^/\s]+)\/(?<repo>[^/\s]+)\/pull\/(?<number>\d+)(?:[/?#]\S*)?$/;
/** The last two segments of a remote's address, which name its repository whatever the host is called (`github.com`, or an ssh alias such as `github-work`). */
const REPO_OF_REMOTE = /[:/](?<owner>[^/:\s]+)\/(?<repo>[^/\s]+?)(?:\.git)?\/?$/;

/** Whether the board's version holds a pull request: `running`, `not-running`, `elsewhere` for one of another repository, or unknown with the reason. */
export type FixRunning = "running" | "not-running" | "elsewhere" | Readonly<{ unknown: string }>;

/** `git -C <cwd> <args>`: its exit status (null when it could not run) and its output. A test injects it. It never rejects. */
export type Git = (cwd: string, args: readonly string[]) => Promise<Readonly<{ status: number | null; stdout: string }>>;

/** Git without holding the board's loop while it runs. */
const realGit: Git = (cwd, args) => new Promise((resolve) => {
  execFile("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: GIT_TIMEOUT_MS, env: sandboxGitEnv() }, (err, stdout) => {
    const code = (err as { code?: unknown } | null)?.code;
    resolve({ status: err === null ? 0 : typeof code === "number" ? code : null, stdout: stdout ?? "" });
  });
});

/** `owner/repo`, lowercased, so two spellings of one repository compare equal. */
const repoName = (owner: string, repo: string): string => `${owner}/${repo}`.toLowerCase();

/** Whether the board's version holds the merge of the pull request at `url`. `toolRoot` and `git` are seams for a test. */
export async function fixRunning(url: string, { toolRoot = TOOL_ROOT, git = realGit }: Readonly<{ toolRoot?: string; git?: Git }> = {}): Promise<FixRunning> {
  const pull = pullOf(url);
  if (pull === null) return { unknown: `${url} is not a GitHub pull request's address` };
  const version = versionAt(toolRoot);
  if (version === null) return { unknown: `${toolRoot} is neither a release nor a main folder` };
  const remote = await git(version.repo, ["config", "--get", "remote.origin.url"]);
  const origin = remote.status === 0 ? REPO_OF_REMOTE.exec(remote.stdout.trim())?.groups : undefined;
  if (origin === undefined) return { unknown: `${version.repo} names no repository it is a copy of` };
  if (repoName(origin.owner!, origin.repo!) !== pull.repo) return "elsewhere";
  const merges = await git(version.repo, ["log", "--format=%H", `--grep=^Merge pull request #${pull.number} from `, version.rev, "--"]);
  if (merges.status !== 0) return { unknown: `git cannot read the history of ${version.name} in ${version.repo}` };
  return merges.stdout.trim() === "" ? "not-running" : "running";
}

/** The pull request a GitHub address names, or null when it names none. PURE. */
export function pullOf(url: string): Readonly<{ repo: string; number: number }> | null {
  const parts = PULL_URL.exec(url.trim())?.groups;
  return parts === undefined ? null : { repo: repoName(parts.owner!, parts.repo!), number: Number(parts.number) };
}

/** The repository that holds the version at `root`, and the revision that is it; null for a version folder that is neither a release nor `main-<sha>`. */
function versionAt(root: string): Readonly<{ repo: string; rev: string; name: string }> | null {
  const folder = versionNameOf(root);
  if (folder === null) return { repo: root, rev: "HEAD", name: root };
  const mirror = mirrorPath(dirname(dirname(root)));
  const main = MAIN_FOLDER.exec(folder)?.[1];
  if (main !== undefined) return { repo: mirror, rev: main, name: folder };
  return isReleaseTag(folder) ? { repo: mirror, rev: `refs/tags/${folder}`, name: folder } : null;
}
