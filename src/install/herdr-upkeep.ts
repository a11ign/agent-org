// @ts-check
// module: keep herdr's side of an install current -- its claude, codex and opencode integrations, and the herdr plugins agent-org installed (A11-184)
//
// HERDR'S INTEGRATIONS ARE HOW IT KNOWS AN AGENT'S STATE (working, done, blocked) AND RESUMES ITS SESSION AFTER A RESTART, and the board reads agent status from herdr. They are versioned by
// herdr, so a herdr upgrade leaves them `outdated (v8 < v10)` until `herdr integration install <name>` runs again; nothing did, until this module. Likewise `devswha/herdr-web-ui` was
// installed with no `--ref`, which pinned a commit of its default branch, and nothing moved it afterwards.
//
// ONE MODULE, THREE CALLERS: `onboard` installs the integrations and the web UI at its newest release tag; `update` runs `herdrUpkeep` at the end of every run, beside the plugin upkeep; `doctor`
// reads the same parsers and the status file `herdrUpkeep` writes. PURE over injected seams, as `terminal.ts` and `plugin-install.ts` are: no test runs `herdr`, `git ls-remote` or the network.
//
// A PLUGIN IS FOUND IN `plugins.json` BY ITS SOURCE REPOSITORY, never by its manifest id (`herdr-plugins.ts`, A11-287): at v0.4.16 the web UI renamed its id, herdr added a second entry beside the old one, and
// a reader that took the first match read the old copy for ever. Of the copies of one repository the newest release is current; the others are STALE, and upkeep removes them once the terminal service
// runs the current one. A step that does not take is said ONCE, recorded in `herdr-status.json` for `doctor`, and TRIED AGAIN each later run, quietly (A11-500); a plugin whose build is gone is reinstalled
// (A11-469). `keepPlugin` says how. A step that takes, a newer tag, or a hand fix ends the record.
//
// A PLUGIN MOVES ONLY TO A RELEASE TAG (`vX.Y.Z`, `release-tag.ts`), never to a branch, so a broken upstream `main` is never pulled; a remote with no release tag is a refusal, not a fall-back.
// Only a plugin on `HERDR_PLUGINS` is touched: one a person installed into herdr by hand is theirs. A herdr UPGRADE is a person's step: restarting herdr ends every live pane (ADR 0004), so
// this module only reports the newest version for `doctor` to warn about, and never runs `herdr update`.
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { sandboxGitEnv } from "../lib/git-env.ts";
import { chooseReleaseTag, compareReleaseTags, isReleaseTag, LATEST } from "../lib/release-tag.ts";
import { installedPlugin, pluginEntries, type InstalledPlugin, type PluginEntries } from "./herdr-plugins.ts";
import type { Env } from "./paths.ts";
import type { RunResult, ServiceState } from "./service.ts";
import { TERMINAL_PLUGIN } from "./terminal.ts";
import type { HerdrStatus, HerdrStatusFile, PluginFailure, PluginRecord } from "./herdr-status.ts";

/**
 * The herdr integrations agent-org needs: the agents it runs. `opencode` joined on 2026-12-06: a row can name it (`agent:opencode`, `worker-profile.ts`'s `agentTierProfile`) and herdr 0.9.3 starts
 * it (`agent start --kind opencode` is a possible value, measured on the box), the integration is `current (v13)` there (measured 2026-12-06, `~/.config/opencode/plugins/herdr-agent-state.js`), and
 * herdrdev/herdr#4557 shows a permission prompt reading `working` rather than `blocked` -- which is why an opencode worker is started with `--auto` and never stops to ask.
 */
export const HERDR_INTEGRATIONS = ["claude", "codex", "opencode"] as const;
export type HerdrIntegration = (typeof HERDR_INTEGRATIONS)[number];

/** The herdr plugins agent-org installs and keeps current (today only the web terminal). Each builds with bun, so a move runs with bun's directory leading `PATH`. */
export const HERDR_PLUGINS: readonly string[] = [TERMINAL_PLUGIN];

/** The folders a herdr plugin's build leaves in its root: its dependencies and its built code. A root without either cannot run (A11-469). */
const PLUGIN_BUILD = ["node_modules", "dist"] as const;

/** The command a terminal that did not restart onto a moved plugin is recorded with: what a person would run, and what the next upkeep run does again. */
const TERMINAL_START_COMMAND = "agent-org start terminal";

/** Where herdr publishes its newest version, by channel (`herdr channel show`). */
const LATEST_URL: Readonly<Record<string, string>> = { stable: "https://herdr.dev/latest.json", preview: "https://herdr.dev/preview.json" };

const firstLine = (result: RunResult): string => (result.stderr || result.stdout).trim().split("\n")[0] || `exit ${result.status}`;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The command that installs (or reinstalls) one integration: what a failure and a failing doctor row name. */
export const integrationInstallCommand = (name: HerdrIntegration): string => `herdr integration install ${name}`;

/** The command that installs a plugin at a release tag. */
export const pluginInstallCommand = (repo: string, tag: string): string => `herdr plugin install ${repo} --ref ${tag} -y`;

/** The command that removes a stale copy of a plugin, by the manifest id herdr keys it by. */
export const pluginUninstallCommand = (pluginId: string): string => `herdr plugin uninstall ${pluginId}`;

/** The build folders missing from the root of `plugin`, each asked of `exists` (A11-500): none when its root is not known, since there is nowhere to look. */
export const missingBuild = (plugin: InstalledPlugin, exists: (path: string) => boolean): readonly string[] =>
  plugin.root === null ? [] : PLUGIN_BUILD.filter((folder) => !exists(join(plugin.root!, folder)));

/** How the `missing` build folders are said: `no node_modules and no dist`. */
export const describeMissing = (missing: readonly string[]): string => missing.map((folder) => `no ${folder}`).join(" and ");

// ---- integrations ----

export type IntegrationState = Readonly<{ name: HerdrIntegration; state: "current" | "outdated" | "missing"; detail: string }>;

// ---- plugins ----

export { installedPlugin, pluginEntries, type InstalledPlugin, type PluginEntries };

/** Whether the plugin is behind `newest`: it is not on a release tag at all (a commit, a branch, none), or on an older one. */
export const isBehind = (plugin: InstalledPlugin, newest: string): boolean => plugin.ref === null || !isReleaseTag(plugin.ref) || compareReleaseTags(plugin.ref, newest) < 0;

/** The newest release tag in the text of `git ls-remote --tags`, or null when it names none. A pre-release, a branch and a moving name are never chosen. */
export const newestReleaseTag = (lsRemote: string): string | null =>
  chooseReleaseTag([...lsRemote.matchAll(/\srefs\/tags\/(\S+?)(?:\^\{\})?$/gm)].map((match) => match[1]), LATEST);

/** `git ls-remote --tags` of a GitHub repository as the update runs git: sandboxed, and bounded in time. THROWS when git fails. */
export const gitRemoteTags = (repo: string): string =>
  execFileSync("git", ["ls-remote", "--tags", `https://github.com/${repo}`], { encoding: "utf8", env: sandboxGitEnv(), timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });

// ---- herdr itself ----

/** herdr's own newest version, as `herdr.dev` publishes it, or why it is not known. */
export type HerdrNewest = Readonly<{ version: string }> | Readonly<{ why: string }>;

const BARE_VERSION = /\d+\.\d+\.\d+/;

/** The version in `herdr --version` (`herdr 0.9.3`), or null when the text holds none. */
export const herdrVersionOf = (versionText: string): string | null => BARE_VERSION.exec(versionText)?.[0] ?? null;

/** Whether herdr `installed` is behind `newest`, both bare versions (`0.9.3`). A version that is not `x.y.z` is not known, never behind. */
export function herdrBehind(installed: string, newest: string): boolean {
  const [have, want] = [`v${installed}`, `v${newest}`];
  return isReleaseTag(have) && isReleaseTag(want) && compareReleaseTags(have, want) < 0;
}

export type HerdrRun = (args: string[], env?: Env) => RunResult;

/**
 * herdr's newest version: its channel (`herdr channel show`: `stable` or `preview`) names the file `herdr.dev` publishes, whose `version` is a bare `0.9.5`. Never throws; a version that cannot be
 * read is `why`. Async because the read is HTTP: `update` reads it before it takes its lock and hands the answer to `herdrUpkeep`.
 */
export async function fetchHerdrNewest(run: HerdrRun, getJson: (url: string) => Promise<unknown> = fetchJson): Promise<HerdrNewest> {
  try {
    const channel = run(["channel", "show"]);
    if (channel.status === null) return { why: `herdr cannot run: ${firstLine(channel)}` };
    const url = LATEST_URL[channel.status === 0 ? channel.stdout.trim() : "stable"] ?? LATEST_URL.stable;
    const body = await getJson(url);
    const version = isObject(body) && typeof body.version === "string" ? body.version : "";
    return /^\d+\.\d+\.\d+$/.test(version) ? { version } : { why: `${url} gives no version of the form x.y.z` };
  } catch (err) {
    return { why: String((err as Error).message).split("\n")[0] };
  }
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

/** `herdr` run as the person, with `env` added to this process's: a program that cannot start is a result with no status and the reason in its stderr. */
export const runHerdr: HerdrRun = (args, env) => {
  const result = spawnSync("herdr", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 600_000, ...(env === undefined ? {} : { env: { ...process.env, ...env } }) });
  if (result.error) return { status: null, stdout: "", stderr: result.error.message };
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

// ---- the status file doctor reads ----

export { herdrStatusPath, readHerdrStatus, writeHerdrStatus, type HerdrStatus, type HerdrStatusFile, type PluginFailure, type PluginRecord } from "./herdr-status.ts";

// ---- auto-update's upkeep ----

export type HerdrUpkeepDeps = Readonly<{
  herdr: HerdrRun;
  /** The text of herdr's `plugins.json`, or null. */
  pluginsJson: () => string | null;
  /** `git ls-remote --tags` of a GitHub repository (`owner/repo`); throws when git fails. */
  remoteTags: (repo: string) => string;
  /** The directory of the `bun` this machine has (`~/.bun/bin` or on PATH), or null: a plugin's build runs `bun install`. */
  bunDir: () => string | null;
  /** The PATH a plugin's build would otherwise run with. */
  path: string;
  /** Whether a path exists: a plugin's root is looked in for the folders its build leaves. */
  exists: (path: string) => boolean;
  /** The status file the last run wrote: what keeps a failed step's retry quiet when it fails the same way, and what says a terminal restart is owed. */
  lastStatus: () => HerdrStatusFile;
  terminalState: () => ServiceState;
  /** Write the terminal's unit again and restart it, so it runs the `plugin_root` now in `plugins.json`. Throws when the service manager refuses. */
  restartTerminal: () => void;
  /** herdr's newest version, read before the run. */
  newestHerdr: HerdrNewest;
  writeStatus: (status: HerdrStatus) => void;
  now: () => number;
}>;

/** What reinstalling one plugin needs: upkeep's seams but those that read and write the status file. */
export type PluginReinstallDeps = Omit<HerdrUpkeepDeps, "lastStatus" | "newestHerdr" | "writeStatus">;

/**
 * What upkeep did, as `update` logs it: a line for each change, and a line for each step that failed. `newFailures` counts the plugin steps that failed for the first time in this run (each also
 * recorded in the status file): the update run that sees one exits 1, and a later run held on the same tag does not.
 */
export type HerdrUpkeep = Readonly<{ said: readonly string[]; failed: readonly string[]; newFailures: number }>;

/** What a run says as it goes: `newlyFailed` holds the lines of `failed` that are plugin steps failing for the first time in this run. */
type Lines = { said: string[]; failed: string[]; newlyFailed: string[] };
/** What upkeep did, from what the run said in `lines`: its new failures counted. */
const upkeepOf = (lines: Lines): HerdrUpkeep => ({ said: lines.said, failed: lines.failed, newFailures: lines.newlyFailed.length });

/**
 * Called at the end of every `update`. Re-installs the `claude` and `codex` integrations when herdr says either is outdated or missing, moves each installed plugin of `HERDR_PLUGINS` to its newest
 * release tag, restarts the TERMINAL service when the web UI moved or was reinstalled (only if it was running, or a refused restart is owed), and records the newest versions for `doctor`. herdr itself and the instance are never
 * restarted. Never throws. Says nothing when there is nothing to change, so a quiet ten-minute run adds no line to the log, and nothing at all on a machine where herdr cannot start.
 */
export function herdrUpkeep(deps: HerdrUpkeepDeps): HerdrUpkeep {
  const lines: Lines = { said: [], failed: [], newlyFailed: [] };
  try {
    // A machine whose herdr cannot start (it is not installed here) has nothing to keep current: `doctor` fails its `herdr` row, and a line in the log every ten minutes would add nothing.
    if (deps.herdr(["--version"]).status === null) return upkeepOf(lines);
    keepIntegrations(deps, lines);
    const plugins = keepPlugins(deps, lines);
    recordStatus(deps, lines, plugins);
  } catch (err) {
    lines.failed.push(`herdr upkeep stopped: ${String((err as Error).message).split("\n")[0]}`);
  }
  return upkeepOf(lines);
}

function keepIntegrations(deps: HerdrUpkeepDeps, lines: Lines): void {
  const read = integrationsNow(deps);
  if ("why" in read) {
    lines.failed.push(`could not read \`herdr integration status\` (${read.why}), so herdr's claude, codex and opencode integrations were not checked`);
    return;
  }
  for (const before of read.states.filter(({ state }) => state !== "current")) {
    // An integration this herdr build predates is `doctor`'s warning, never a reinstall here: the install cannot teach a herdr that does not know the name, and a failed retry every ten
    // minutes is the noise `unknownToHerdr`'s comment exists to avoid (PR review, 2026-12-06).
    if (unknownToHerdr(before)) continue;
    reinstallIntegration(deps, lines, before);
  }
}

/** The integrations as herdr says them now, or why `herdr integration status` could not be read. */
function integrationsNow(deps: HerdrUpkeepDeps): { states: IntegrationState[] } | { why: string } {
  const status = deps.herdr(["integration", "status"]);
  return status.status === 0 ? { states: integrationStates(status.stdout) } : { why: firstLine(status) };
}

/**
 * The state of each of `HERDR_INTEGRATIONS` in the text of `herdr integration status`, which prints one line per agent: `claude: current (v10) (<path>)`, `claude: outdated (v8 < v10)`,
 * `pi: not installed (<path>)`. A name with no line, or a line that is neither current nor outdated, is MISSING: an install is idempotent, so what is not known to be current is installed.
 */
export function integrationStates(statusText: string): IntegrationState[] {
  const said = new Map<string, string>();
  for (const line of statusText.split("\n")) {
    const match = /^([a-z0-9-]+):\s*(.*)$/.exec(line.trim());
    if (match !== null) said.set(match[1], match[2]);
  }
  return HERDR_INTEGRATIONS.map((name) => stateOf(name, said.get(name)));
}

function stateOf(name: HerdrIntegration, said: string | undefined): IntegrationState {
  const match = said === undefined ? null : /^(current|outdated)\b(?:\s*(\([^)]*\)))?/.exec(said);
  if (match === null) return { name, state: "missing", detail: said === undefined ? "not listed by herdr" : said.replace(/\s*\(\/[^)]*\)$/, "") || "no state given" };
  const state = match[1] as "current" | "outdated";
  return { name, state, detail: match[2] === undefined ? state : `${state} ${match[2]}` };
}

/**
 * Integrations a herdr BUILD may not know at all (PR review, 2026-12-06): `opencode`'s integration is newer than claude's and codex's, and herdr lists every agent it knows -- `current`,
 * `outdated` or `not installed` -- so a herdr build that prints no `opencode:` line PREDATES OpenCode support, and `herdr integration install opencode` cannot teach a herdr that does not
 * know the name. For those, unlisted is SAID and never FAILED or RETRIED: upgrading herdr is the fix, and a herdr upgrade is a person's step (this module never runs `herdr update`, and a
 * failed reinstall every ten minutes on a frozen fleet is the noise that rule exists to avoid). claude and codex are never on this list: a herdr that does not list those is broken, and
 * the idempotent install is the repair for that.
 */
const MAY_PREDATE_OPENCODE: readonly HerdrIntegration[] = ["opencode"];

/** Whether `state` is an integration this herdr build may predate: unlisted, and a name a herdr build can predate. */
export const unknownToHerdr = (state: IntegrationState): boolean =>
  MAY_PREDATE_OPENCODE.includes(state.name) && state.state === "missing" && state.detail === "not listed by herdr";

function reinstallIntegration(deps: HerdrUpkeepDeps, lines: Lines, before: IntegrationState): void {
  const command = integrationInstallCommand(before.name);
  const installed = deps.herdr(["integration", "install", before.name]);
  if (installed.status !== 0) {
    lines.failed.push(`herdr's ${before.name} integration is ${before.detail}, and \`${command}\` failed: ${firstLine(installed)}`);
    return;
  }
  const read = integrationsNow(deps);
  const after = "states" in read ? read.states.find(({ name }) => name === before.name) : undefined;
  if (after?.state !== "current") {
    lines.failed.push(`\`${command}\` ran, but herdr's ${before.name} integration is still ${after?.detail ?? "not readable"}`);
    return;
  }
  lines.said.push(`reinstalled herdr's ${before.name} integration (it was ${before.detail}; now ${after.detail})`);
}

/** Keeps each installed plugin of `HERDR_PLUGINS` current, and returns what to record of each. */
function keepPlugins(deps: HerdrUpkeepDeps, lines: Lines): PluginRecord[] {
  const last = deps.lastStatus();
  const records: PluginRecord[] = [];
  for (const repo of HERDR_PLUGINS) {
    const found = pluginEntries(deps.pluginsJson(), repo);
    if (found === null) continue;
    const earlier = last.kind === "status" ? last.status.plugins.find((entry) => entry.repo === repo)?.failed : undefined;
    records.push(keepPlugin(deps, lines, { repo, found, earlier }));
  }
  return records;
}

/** A record that keeps `failed` when there is one. */
const recordOf = (repo: string, known: { newest: string } | { why: string }, failed: PluginFailure | undefined): PluginRecord => ({ repo, ...known, ...(failed === undefined ? {} : { failed }) });

/**
 * One plugin: move it to the newest release tag when it is behind, or reinstall it where it is when its build is gone (A11-469: a root with no `node_modules` or no `dist` cannot run, whatever release
 * plugins.json says), make the terminal run it, then remove the stale copies a renamed id left. A failed step is recorded for its tag and TRIED AGAIN by the next run, which says nothing when it fails the same
 * way (A11-500): a step that failed for a reason that has passed is not held for ever, and the log is not flooded. plugins.json showing the plugin current and built, with no stale copy and no restart owed,
 * ends the record, as does a newer tag. A tag that cannot be read keeps the record whole.
 * @param deps what upkeep runs
 * @param lines what the run says
 * @param plugin the repository, its copies in plugins.json, and what the last run recorded as failing for it
 */
function keepPlugin(deps: HerdrUpkeepDeps, lines: Lines, plugin: Readonly<{ repo: string; found: PluginEntries; earlier: PluginFailure | undefined }>): PluginRecord {
  const { repo, found, earlier } = plugin;
  const newest = newestTagOrWhy(repo, deps.remoteTags);
  if ("why" in newest) {
    lines.failed.push(`${newest.why}, so the herdr plugin ${repo} stays at ${describeInstalled(found.current)}`);
    return recordOf(repo, newest, earlier);
  }
  const known = { newest: newest.tag };
  const behind = isBehind(found.current, newest.tag);
  const missing = missingBuild(found.current, deps.exists);
  if (!behind && missing.length === 0 && found.stale.length === 0 && !restartOwed(earlier)) return recordOf(repo, known, undefined);
  const step = { repo, tag: stepTag(found.current, newest.tag), earlier };
  const moved = behind || missing.length > 0 ? movePlugin(deps, lines, { ...step, before: found.current, missing }) : { entries: found, movedTo: null };
  if ("failure" in moved) return recordOf(repo, known, moved.failure);
  return recordOf(repo, known, settlePlugin(deps, lines, step, moved));
}

/**
 * The tag every step for `plugin` is run and said at: `newest` when the plugin is behind it, else the plugin's own release tag, which is `newest` or one ahead of it when a tag was taken down upstream. A plugin is
 * never moved back.
 */
const stepTag = (plugin: InstalledPlugin, newest: string): string => (isBehind(plugin, newest) ? newest : plugin.ref!);

/** The newest release tag of `repo`, read with `remoteTags`, or why it cannot be read. */
function newestTagOrWhy(repo: string, remoteTags: (repo: string) => string): { tag: string } | { why: string } {
  try {
    return { tag: newestPluginTag(repo, remoteTags) };
  } catch (err) {
    return { why: (err as Error).message };
  }
}

/** Whether `earlier`, the last run's record, is a terminal that did not restart onto the current copy: this run restarts it again, whichever tag the record names. */
const restartOwed = (earlier: PluginFailure | undefined): boolean => earlier?.command === TERMINAL_START_COMMAND;

/** Whether `earlier`, the last run's record, is an uninstall of a stale copy that did not take: the terminal restarted onto the current copy before it. */
const uninstallOwed = (earlier: PluginFailure | undefined): boolean => earlier?.command.startsWith(pluginUninstallCommand("")) === true;

/**
 * Reinstalls `repo` at the release tag it is on (the newest, when it is on none), makes the terminal run it, and removes its stale copies: the repair of a plugin whose build is gone (A11-500, A11-469). Records
 * nothing: the next upkeep run reads the result from plugins.json and the plugin's folder. THROWS with what did not take.
 * @param deps what the reinstall runs: upkeep's seams but the status file's
 * @param repo the plugin, as `owner/repo`
 * @returns what it did
 */
export function reinstallPlugin(deps: PluginReinstallDeps, repo: string): string {
  const found = pluginEntries(deps.pluginsJson(), repo);
  if (found === null) throw new Error(`herdr's plugins.json does not list ${repo}`);
  const lines: Lines = { said: [], failed: [], newlyFailed: [] };
  const { ref } = found.current;
  const tag = ref !== null && isReleaseTag(ref) ? ref : newestPluginTag(repo, deps.remoteTags);
  const step = { repo, tag, earlier: undefined };
  const moved = movePlugin(deps, lines, { ...step, before: found.current, missing: missingBuild(found.current, deps.exists) });
  if (!("failure" in moved)) settlePlugin(deps, lines, step, moved);
  if (lines.failed.length > 0) throw new Error(lines.failed.join("; "));
  return lines.said.join("; ");
}

/** The newest release tag of `repo`, as onboard and update read it. THROWS with the reason: git failed, or the repository has no release tag. */
export function newestPluginTag(repo: string, remoteTags: (repo: string) => string = gitRemoteTags): string {
  let listing: string;
  try {
    listing = remoteTags(repo);
  } catch (err) {
    throw new Error(`could not list the release tags of ${repo}: ${String((err as Error).message).trim().split("\n")[0]}`);
  }
  const tag = newestReleaseTag(listing);
  if (tag === null) throw new Error(`${repo} has no release tag, and agent-org installs a plugin only at a release tag, never a branch`);
  return tag;
}

/** Where an installed plugin is, as a person reads it: its release tag, else the commit it was pinned to (`@35bf28fa`). */
export function describeInstalled(plugin: InstalledPlugin): string {
  if (plugin.ref !== null && isReleaseTag(plugin.ref)) return plugin.ref;
  if (plugin.commit !== null) return `@${plugin.commit.slice(0, 8)}`;
  return plugin.ref ?? "its default branch";
}

type Moved = Readonly<{ entries: PluginEntries; movedTo: string | null }> | Readonly<{ failure: PluginFailure | undefined }>;

/** What herdr printed, as an error line says it. */
const herdrSaid = (result: RunResult): string => `herdr said:\n${herdrOutput(result)}`;

/** herdr's own words for a step: stdout then stderr, trimmed, the last 20 lines and at most 2,000 characters, so a build error shows and a log is not flooded. */
export function herdrOutput(result: RunResult): string {
  const text = [result.stdout, result.stderr].map((part) => part.trim()).filter((part) => part !== "").join("\n");
  return text.split("\n").slice(-20).join("\n").slice(-2000) || `exit ${result.status}`;
}

/** One plugin step: the plugin, the release tag it is for, and what the last run recorded as failing for that tag. */
type Step = Readonly<{ repo: string; tag: string; earlier: PluginFailure | undefined }>;

/** A move: to `tag` from `before`, or a reinstall at `tag` when `missing` names the build folders that are gone. */
type Move = Step & Readonly<{ before: InstalledPlugin; missing: readonly string[] }>;

/** Whether `move` reinstalls the release the plugin is on, because its build is gone. */
const isReinstall = (move: Move): boolean => move.before.ref === move.tag && move.missing.length > 0;

/** How a line about `move` starts: where the plugin is, or which build folders its release lacks. */
const leadOf = (move: Move): string =>
  isReinstall(move) ? `the herdr plugin ${move.repo} at ${move.tag} has ${describeMissing(move.missing)}` : `the herdr plugin ${move.repo} is at ${describeInstalled(move.before)}`;

/** Installs the plugin `move` names at its tag through `deps`, with bun leading PATH, and reads it back from plugins.json and its folder; says what happened in `lines`. */
function movePlugin(deps: PluginReinstallDeps, lines: Lines, move: Move): Moved {
  const { repo, tag, before } = move;
  const command = pluginInstallCommand(repo, tag);
  const bunDir = deps.bunDir();
  if (bunDir === null) {
    lines.failed.push(`${leadOf(move)}${isReinstall(move) ? "" : `, and ${tag} is out`}; it builds with bun, which this machine has none of in ~/.bun/bin or on PATH. Run \`agent-org onboard\`, which installs bun`);
    return { failure: undefined };
  }
  const installed = deps.herdr(["plugin", "install", repo, "--ref", tag, "-y"], { PATH: `${bunDir}:${deps.path}` });
  const failing = { command, tag, output: herdrOutput(installed) };
  if (installed.status !== 0) return { failure: recordFailure(deps, lines, failing, { line: `${leadOf(move)} and \`${command}\` failed (exit ${installed.status}); ${herdrSaid(installed)}`, earlier: move.earlier }) };
  const entries = pluginEntries(deps.pluginsJson(), repo);
  if (entries === null || entries.current.ref !== tag) {
    return { failure: recordFailure(deps, lines, failing, { line: `\`${command}\` ran, but herdr's plugins.json does not list ${repo} at ${tag}; ${herdrSaid(installed)}`, earlier: move.earlier }) };
  }
  const still = missingBuild(entries.current, deps.exists);
  if (still.length > 0) {
    return { failure: recordFailure(deps, lines, failing, { line: `\`${command}\` ran, but the herdr plugin ${repo} at ${tag} still has ${describeMissing(still)} in ${entries.current.root}; ${herdrSaid(installed)}`, earlier: move.earlier }) };
  }
  lines.said.push(isReinstall(move) ? `reinstalled the herdr plugin ${repo} at ${tag}, since it had ${describeMissing(move.missing)}` : `moved the herdr plugin ${repo} from ${describeInstalled(before)} to ${tag}`);
  return { entries, movedTo: tag };
}

/**
 * Records `failure`, a plugin step that failed: said with `line` in `lines` and counted as new, stamped with `deps.now`, unless `earlier`, the last run's record, is the same step failing for the same tag. That
 * repeat is the retry of an earlier failure (A11-500): it keeps the first record and adds no line, so a step that keeps failing is said once.
 */
function recordFailure(deps: Pick<HerdrUpkeepDeps, "now">, lines: Lines, failure: Omit<PluginFailure, "at">, { line, earlier }: Readonly<{ line: string; earlier: PluginFailure | undefined }>): PluginFailure {
  if (earlier?.tag === failure.tag && earlier.command === failure.command) return earlier;
  lines.failed.push(line);
  lines.newlyFailed.push(line);
  return { ...failure, at: new Date(deps.now()).toISOString() };
}

/**
 * Makes the terminal run the current copy of the web UI, then removes the stale copies. A retried uninstall follows a restart that took in the run that recorded it, so the terminal is not restarted again every
 * run the uninstall keeps failing. Other plugins have no service to restart.
 * @param deps what upkeep runs
 * @param lines what the run says
 * @param step the plugin, its tag and the last run's record
 * @param moved the plugin now
 * @param moved.entries its copies in plugins.json
 * @param moved.movedTo the tag it moved to in this run, or null when it did not move
 * @returns the failure, if any, of a restart that was refused or the first uninstall that did not take
 */
function settlePlugin(deps: PluginReinstallDeps, lines: Lines, step: Step, moved: { entries: PluginEntries; movedTo: string | null }): PluginFailure | undefined {
  const { entries, movedTo } = moved;
  const restarted = movedTo === null && uninstallOwed(step.earlier) && step.earlier?.tag === step.tag;
  if (step.repo === TERMINAL_PLUGIN && !restarted) {
    const terminal = terminalRunsCurrent(deps, lines, step, { movedTo, staleLeft: entries.stale.length > 0 });
    if (!terminal.runsCurrent) return terminal.failure;
  }
  return removeStale(deps, lines, step, entries.stale);
}

/**
 * Whether no terminal unit can still name the old copy: the service restarted onto the current one, or none is registered. A STOPPED unit keeps the old `plugin_root` and a service manager may start it
 * again, so the stale copies stay (quietly: `doctor` warns, and `agent-org start terminal` writes the unit again). A refusal is said and recorded, and leaves them too; the next run restarts the terminal
 * again, stopped or running, since a refused restart may have left it stopped (A11-500).
 * @param deps what upkeep runs
 * @param lines what the run says
 * @param step the web UI's tag, and the last run's record
 * @param at the web UI now
 * @param at.movedTo the tag it moved to in this run, or null when it did not move
 * @param at.staleLeft whether stale copies are left
 */
function terminalRunsCurrent(deps: PluginReinstallDeps, lines: Lines, step: Step, at: { movedTo: string | null; staleLeft: boolean }): { runsCurrent: boolean; failure?: PluginFailure } {
  const [{ tag, earlier }, { movedTo, staleLeft }] = [step, at];
  const state = deps.terminalState();
  if (state === "not-registered") return { runsCurrent: true };
  if (state !== "running" && !restartOwed(earlier)) return { runsCurrent: false };
  const refused = restartTerminal(deps, lines, tag);
  if (refused === null) return { runsCurrent: true };
  const lead = movedTo === null ? `the herdr web ui is at ${tag}, but` : "the herdr web ui moved, but";
  const line = `${lead} the terminal service did not restart: ${refused}.${staleLeft ? " The old copy stays until it does." : ""} Run \`${TERMINAL_START_COMMAND}\``;
  return { runsCurrent: false, failure: recordFailure(deps, lines, { command: TERMINAL_START_COMMAND, tag, output: refused }, { line, earlier }) };
}

/**
 * Uninstalls each stale copy of a plugin.
 * @param deps what upkeep runs
 * @param lines what the run says
 * @param step the plugin, its tag and the last run's record
 * @param stale the copies to uninstall
 * @returns the failure of the first uninstall that did not take
 */
function removeStale(deps: PluginReinstallDeps, lines: Lines, step: Step, stale: readonly InstalledPlugin[]): PluginFailure | undefined {
  const { repo, tag, earlier } = step;
  for (const old of stale) {
    const command = pluginUninstallCommand(old.pluginId);
    const removed = deps.herdr(["plugin", "uninstall", old.pluginId]);
    const stillListed = pluginEntries(deps.pluginsJson(), repo)?.stale.some((entry) => entry.pluginId === old.pluginId) ?? false;
    if (removed.status === 0 && !stillListed) {
      lines.said.push(`removed the stale herdr plugin ${old.pluginId}, which ${tag} replaced`);
      continue;
    }
    const what = removed.status === 0 ? `\`${command}\` ran, but herdr's plugins.json still lists ${old.pluginId}` : `\`${command}\` failed (exit ${removed.status})`;
    const line = `the herdr plugin ${repo} is at ${tag}, but its stale copy ${old.pluginId} stays: ${what}; ${herdrSaid(removed)}`;
    return recordFailure(deps, lines, { command, tag, output: herdrOutput(removed) }, { line, earlier });
  }
  return undefined;
}

/**
 * Restarts the terminal service, which runs the web UI's code, so it runs the current copy at `tag`, and says so in `lines`; `deps` restarts it.
 * @returns why the service manager refused, or null when it restarted
 */
function restartTerminal(deps: PluginReinstallDeps, lines: Lines, tag: string): string | null {
  try {
    deps.restartTerminal();
    lines.said.push(`restarted the terminal service so it runs herdr web ui ${tag}`);
    return null;
  } catch (err) {
    return String((err as Error).message).split("\n")[0];
  }
}

/** Writes what this run saw of the newest releases, for `doctor`. A herdr version that cannot be read is said as a failure and recorded with its reason. */
function recordStatus(deps: HerdrUpkeepDeps, lines: Lines, plugins: readonly PluginRecord[]): void {
  const herdr = "version" in deps.newestHerdr ? { newest: deps.newestHerdr.version } : { why: deps.newestHerdr.why };
  if ("why" in herdr) lines.failed.push(`could not read herdr's newest version: ${herdr.why}`);
  try {
    deps.writeStatus({ checkedAt: new Date(deps.now()).toISOString(), herdr, plugins });
  } catch (err) {
    lines.failed.push(`could not write herdr-status.json: ${String((err as Error).message).split("\n")[0]}`);
  }
}
