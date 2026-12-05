// module: the GitHub plugin's doctor checks -- the stacking extension for the workers' account, and whether GitHub makes stacked pull requests available (A11-160)
//
// Moved out of `install/doctor.ts` (`stackChecks`, `stacksChecks`) with the rows' names and words unchanged: `gh stack` and `stacked pull requests`. The code host block's `stack` setting
// says whether the extension is required (true unless it is false); a host that does not require it is asked nothing. The workers' account is the block's `gh.workers` folder, and the
// repositories asked are the GitHub remotes of the host's clones.
import type { PluginCheck, PluginDeps, PluginRepairs, PluginSettings, Repair } from "../../src/plugins/manifest.ts";
import { asyncAccountRunner } from "./gh.ts";
import { ensured } from "./onboard.ts";
import { type Account, githubRepoOf, installCommand, STACK_EXTENSION, stackExtensionIn, stackRequired, stacksOf, workerAccount } from "./stack-extension.ts";

const STACK_DOCS = "https://github.github.com/gh-stack/";

const ok = (name: string, detail: string): PluginCheck => ({ name, ok: true, detail, fix: null });
const failed = (name: string, detail: string, fix: string): PluginCheck => ({ name, ok: false, detail, fix });

/** The origin remote of a clone, or null when it has none or git cannot say. */
function originOf(path: string, deps: Pick<PluginDeps, "exec">): string | null {
  const result = deps.exec("git", ["-C", path, "remote", "get-url", "origin"]);
  return result.status === 0 ? result.stdout.trim() : null;
}

/** {@link originOf} without holding the process still (A11-356). */
async function originOfAsync(path: string, deps: Pick<PluginDeps, "execAsync">): Promise<string | null> {
  const result = await deps.execAsync("git", ["-C", path, "remote", "get-url", "origin"]);
  return result.status === 0 ? result.stdout.trim() : null;
}

/** Each GitHub repository a clone of this host names, once, as `owner/name`: the repositories the board opens pull requests in. A host with no GitHub clone names none. */
export function githubRepositoriesOf(deps: Pick<PluginDeps, "clones" | "exec">): string[] {
  return [...new Set(Object.values(deps.clones).flatMap((path) => {
    const remote = originOf(path, deps);
    const repo = remote === null ? null : githubRepoOf(remote);
    return repo === null ? [] : [repo];
  }))];
}

/** {@link githubRepositoriesOf} without holding the process still (A11-356). */
export async function githubRepositoriesOfAsync(deps: Pick<PluginDeps, "clones" | "execAsync">): Promise<string[]> {
  const remotes = await Promise.all(Object.values(deps.clones).map((path) => originOfAsync(path, deps)));
  return [...new Set(remotes.flatMap((remote) => {
    const repo = remote === null ? null : githubRepoOf(remote);
    return repo === null ? [] : [repo];
  }))];
}

/** Whether GitHub makes stacked pull requests available to each GitHub repository a clone names. A host with no GitHub clone adds no check. */
async function stacksChecks(account: Account, deps: PluginDeps): Promise<PluginCheck[]> {
  const name = "stacked pull requests";
  const repos = await githubRepositoriesOfAsync(deps);
  if (repos.length === 0) return [];
  const run = asyncAccountRunner(deps, account);
  const readings = await Promise.all(repos.map(async (repo) => [repo, await stacksOf(run, repo)] as const));
  const refused = readings.filter(([, reading]) => reading.kind === "refused").map(([repo]) => repo);
  if (refused.length > 0) {
    return [failed(name, `GitHub refuses stacked pull requests for ${refused.join(", ")}`,
      `stacked pull requests are a GitHub preview that must be available to each repository: confirm ${refused.join(", ")} has access, or, where your organization controls previews, the organization, and that the workers' account can see it; see ${STACK_DOCS}`)];
  }
  const unread = readings.flatMap(([repo, reading]) => (reading.kind === "unknown" ? [`${repo}: ${reading.reason}`] : []));
  if (unread.length > 0) {
    return [failed(name, `GitHub's answer could not be read for ${unread.join("; ")}`, "run `gh api repos/<owner>/<repo>/stacks` with the workers' GH_CONFIG_DIR to see why")];
  }
  return [ok(name, `available for ${repos.join(", ")}`)];
}

/** The stacking row's repair (A11-500): the extension installed for the workers' account, as onboard and the update install it. */
function stackRepair(settings: PluginSettings, deps: PluginDeps, repairs: PluginRepairs): Repair {
  return repairs.guarded(`run \`${installCommand(workerAccount(settings.gh, deps.env))}\``, () => {
    const { stack } = ensured(settings, deps);
    if (stack.state === "failed") throw new Error(`could not install the ${STACK_EXTENSION} extension: ${stack.reason}`);
    return stack.state === "installed" ? `installed the ${STACK_EXTENSION} extension (${stack.version})` : `the ${STACK_EXTENSION} extension is installed already (${stack.version})`;
  });
}

/**
 * The `github/gh-stack` extension a worker's `gh stack link` needs (A11-106), listed for the workers' account: a failure with the install command when it is missing. Once it is listed,
 * each GitHub repository a clone names is asked whether GitHub makes stacked pull requests available to it. Nothing on a host whose `stack` setting is false.
 */
export async function stackChecks(settings: PluginSettings, deps: PluginDeps): Promise<PluginCheck[]> {
  if (!stackRequired(settings)) return [];
  const name = "gh stack";
  const account = workerAccount(settings.gh, deps.env);
  const listing = await asyncAccountRunner(deps, account)(["extension", "list"]);
  if (listing.status !== 0) {
    const why = listing.stderr.trim().split("\n")[0] || `exit ${listing.status}`;
    return [failed(name, `\`gh\` could not list its extensions, so the extension a worker links a stacked pull request with is not checked: ${why}`,
      "install the GitHub CLI and put `gh` on PATH, then run `agent-org onboard`")];
  }
  const found = stackExtensionIn(listing.stdout);
  if (found === null) {
    const missing = failed(name, "`gh stack` is not installed, so a worker cannot link a stacked pull request", `${installCommand(account)}, or run \`agent-org onboard\``);
    return [deps.repairs === undefined ? missing : { ...missing, repair: stackRepair(settings, deps, deps.repairs) }];
  }
  const scope = account.GH_CONFIG_DIR === undefined ? "this machine's gh account" : `GH_CONFIG_DIR=${account.GH_CONFIG_DIR}`;
  return [ok(name, `${STACK_EXTENSION} ${found.version} (for ${scope})`), ...await stacksChecks(account, deps)];
}
