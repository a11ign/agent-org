// @ts-check
// module: the Settings page's Plugins section on the instance: `GET /api/plugins` and `POST /api/plugins/action` (A11-163)
//
// THE SECTION IS ITS OWN CALL. A plugin's doctor checks run programs (`security`, `claude mcp list`, `gh`), and the rest of the page must not wait on them or fail with them, so the
// plugins are not part of `/api/settings`. One plugin's failure never stops the others' rows (`health-read.ts`), and the answer says when the host file the plugins were read from is one the
// reader refuses.
//
// THE ANSWER IS `pluginHealth`'s: the same account doctor prints, so a failed plugin's reason and fix are doctor's word for word. It adds the `base` of each file a change would write,
// which the next action sends back so a file that changed since is refused. NO SECRET IS IN IT: a secret is a command that sets it, or a write-only field with the place it is stored.
//
// A SECRET IS TAKEN, NEVER GIVEN (A11-445). `secret` stores a value typed on the page where the plugin reads it (`secrets.ts`), then runs the checks at once and answers the plugin's own
// rows, so the page says whether the value works. The answer names the place and never the value: every refusal and every check row is scrubbed of it before it leaves.
//
// THE CLAUDE CODE PLUGINS (`tickets.plugins`) ARE IN THE ANSWER TOO (A11-201), read from the host file as it is now, so a save that changed the list is seen at once. They are the page's second tab, and
// with the agent-org plugins they make the `attention` count: the plugins whose checks fail or whose health is unknown, from this one read.
//
// A CHANGE TAKES EFFECT WHEN THE BOARD RESTARTS (activation runs once per process), and the answer to an action says so, with the sentences `settings-edit.ts` gives each key.
//
// THE CHECKS ARE ANSWERED FROM MEMORY (A11-270). They took 13 s on a loaded host, so a read never waits on them: it answers the last checks with the time they finished (`checkedAt`, null before
// the first have), and starts them again behind the page when they are older than `FRESH_MS`, the host file changed since, an action was taken, or the read asks (`check`: the page's
// Retry and "Read the plugins again", which a person clicks after fixing something elsewhere). One run of the checks at a time; a read
// meanwhile says `checking`. Everything else (loading, the Claude plugins, the bases, the note) is read fresh on every read, as before: it is cheap, and an action must see the files as they are.
// Each plugin's checks run in a child process of their own (`check-child.ts`), all at once: they run programs synchronously, which in this process would hold every other request still.
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { agentOrgHome } from "../install/paths.ts";
import { type CheckScope, foundInChild, pageDeps } from "../plugins/check-child.ts";
import type { PluginCliDeps } from "../plugins/cli.ts";
import { type ActionDone, actionRequestOf, runAction } from "../plugins/page-actions.ts";
import { attentionOf, type ClaudePlugins } from "../plugins/attention.ts";
import { type PluginHealth } from "../plugins/health.ts";
import { CHECK_MS, checkEnabled, type Checked, checkPlugins, healthOf, type HealthSources, loadPlugins, type OutOfProcess, toolVersionOf } from "../plugins/health-read.ts";
import { type LoadResult, loadEnabled } from "../plugins/loader.ts";
import type { Catalog, PluginCheck, PluginDeps } from "../plugins/manifest.ts";
import { messagingStateOfFile } from "../plugins/messaging-state.ts";
import { defaultCatalog } from "../plugins/registry.ts";
import type { MessagingState } from "../plugins/view.ts";
import { hostFactsOf, pluginName } from "./plugin-contract.ts";
import { sayRowChanges } from "./plugin-row-changes.ts";
import { pluginProblems, type PluginProblems, type ProblemOptions } from "./plugins.ts";
import { PROVIDER_BLOCKS, type Providers, providersOfText, resolveProviders } from "./providers.ts";
import { baseOf, type EditFile } from "./settings-edit.ts";
import type { Json } from "./local-http.ts";
import { parseTicketSettings, type TicketSettings } from "./settings.ts";
import { ticketFolder } from "./ticket-paths.ts";
import { type SecretDeps, SecretRefusal, type SecretRequest, secretRequestOf, type Stored, storeSecret, withoutValue } from "./secrets.ts";

/** What the section reads and runs through, each replaceable by a test so no plugin is imported and no program is run. */
export type PluginsSeam = Readonly<{
  catalog?: Catalog;
  /** Loads the plugins the host enables; the default imports their modules. */
  load?: (providers: Providers, catalog: Catalog, deps: PluginDeps) => Promise<LoadResult>;
  deps?: PluginDeps;
  messaging?: Readonly<{ state: () => Promise<MessagingState>; checks: () => Promise<readonly PluginCheck[]> }>;
  version?: string;
  /** The project's declaration, when it is not the primary's (a test's). */
  projectPath?: string;
  outgoing?: PluginCliDeps["outgoing"];
  /** What the Claude Code plugins are read through: the install record and the machine's commands. The defaults are this machine's. */
  claude?: ProblemOptions;
  /** How long one plugin's checks may run (`CHECK_MS`), and the clock the checks' age is read on. A test's. */
  limitMs?: number;
  now?: () => number;
  /** Where the board says a plugin row's change (A11-274): the board's log. A test's. */
  log?: (line: string) => void;
  /** Where a secret typed on the page is stored and how (A11-445): this machine's home, platform, user and `security`, unless a test names its own. */
  secrets?: Partial<Pick<SecretDeps, "home" | "agentOrgHome" | "platform" | "user" | "uid" | "security">>;
}>;

/**
 * What the page is sent: the account of every plugin, the Claude Code plugins the host file lists, how many plugins need attention, a note when the host file is one the reader refuses (the
 * plugins are then shown as their defaults, and the page offers no control over them), and the `base` of each file a change would write. `checkedAt` is the ISO time the checks in it
 * finished, or null when none has yet (the account then has no check rows), and `checking` says the checks are running again.
 */
export type PluginsAnswer = PluginHealth & Readonly<{
  claude: ClaudePlugins; attention: number; note: string | null; bases: Readonly<Partial<Record<EditFile, string>>>; checkedAt: string | null; checking: boolean;
}>;

/** What storing a secret answers: what was stored where, and the plugin's own check rows run on it (null when the plugin is not enabled, so none ran), with when they finished. */
export type SecretDone = Stored & Readonly<{ checks: readonly PluginCheck[] | null; checkedAt: string | null }>;

/** How long `security` may take: a locked Keychain that waits on a prompt nobody sees is stopped, and the page says why. */
const SECURITY_MS = 30_000;

/** `security -i` with `input` on its standard input: the value is never an argument of a process. Asynchronous, so the instance answers other requests meanwhile. */
const runSecurity: SecretDeps["security"] = (input) => new Promise((done) => {
  const child = spawn("security", ["-i"], { stdio: ["pipe", "pipe", "pipe"], timeout: SECURITY_MS });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
  child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
  child.on("error", (error) => done({ status: null, stdout, stderr: error.message }));
  child.on("close", (status, signal) => done({ status, stdout, stderr: signal === null ? stderr : `it did not answer within ${SECURITY_MS / 1000} s (is the Keychain locked?)` }));
  child.stdin.end(input);
});

/**
 * A check row with the value scrubbed out of what it says, since a plugin's check may quote what it read. Its repair is dropped (A11-500): it is something to run in the process that diagnosed, never a field
 * the page is sent.
 */
const scrubbedRow = ({ repair: _repair, ...row }: PluginCheck, scrub: (text: string) => string): PluginCheck => ({ ...row, detail: scrub(row.detail), ...(typeof row.fix === "string" ? { fix: scrub(row.fix) } : {}) });

/** How long the last checks are answered before a read starts them again. A page left open does not run them more than once a minute. */
export const FRESH_MS = 60_000;

const UNCHECKED: Checked = { checks: {}, messagingFailure: null };

/** How long past its time limit a child running a plugin's checks is killed: the limit's own row is answered first. */
const KILL_GRACE_MS = 1_000;

/** The last checks: what they found, when they finished, the host file's text they were run on, and how many times fresh checks had been asked for before they started. */
type Held = Readonly<{ checked: Checked; at: number; text: string | null; asks: number }>;

/** The board's log, where it says what it found (`ticket:serve: …` on its stderr, as the server's own lines are). */
const boardLog = (line: string): void => { process.stderr.write(`ticket:serve: ${line}\n`); };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The page's plugins: `read` and `act`, and `check` to run the checks now. With `warm` (the board, at its start) the first run of the checks starts when this is made, so the first read
 * normally finds them; the board's checks import no plugin's module in its process, so starting them there loads nothing the instance would not load.
 */
export function pluginsApi(options: Readonly<{ hostPath: string; settings: TicketSettings; seam?: PluginsSeam; warm?: boolean }>) {
  const { hostPath, settings, seam = {} } = options;
  const catalog = seam.catalog ?? defaultCatalog();
  const scope: CheckScope = { stateDir: settings.stateDir, pick: settings.pick, clones: settings.clones };
  const deps = seam.deps ?? pageDeps(scope);
  const load = seam.load ?? ((providers, cat, pluginDeps) => loadEnabled(providers, cat, pluginDeps));
  const limitMs = seam.limitMs ?? CHECK_MS;
  const inChild = (plugin: string | null) => foundInChild({ ...scope, hostPath, plugin }, limitMs + KILL_GRACE_MS);
  const messaging = seam.messaging ?? { state: () => messagingStateOfFile(hostPath, seam.projectPath), checks: async () => (await inChild(null)).checks };
  // The plugins the host enables are checked in child processes; a test's stand-in modules (`seam.load`) are checked here.
  const outOfProcess: OutOfProcess | null = seam.load === undefined ? { checkOf: async (plugin) => (await inChild(plugin)).checks, messagingOf: () => inChild(null) } : null;
  const now = seam.now ?? Date.now;
  let held: Held | null = null;
  let running: Promise<void> | null = null;
  let asks = 0;

  const sourcesOf = (text: string | null): HealthSources => ({ catalog, providers: providersOfText(text, catalog), blocks: PROVIDER_BLOCKS, deps, load: (providers, cat, pluginDeps) => load(providers, cat, pluginDeps),
    messaging, version: seam.version ?? toolVersionOf(), limitMs });

  const stale = (text: string | null): boolean => held === null || held.text !== text || held.asks !== asks || now() - held.at >= FRESH_MS;

  /**
   * The account of every plugin: loaded from the host file as it is now, with the last checks. Never waits on the checks; starts them again when they are stale, or when `check` asks for
   * fresh ones.
   */
  async function read(options: Readonly<{ check?: boolean }> = {}): Promise<PluginsAnswer> {
    if (options.check === true) askAgain();
    const text = readText(hostPath);
    // The bases are the files as they were when the plugins were read: a file that changes after is then refused by the next action, not passed on stale information.
    const bases = await basesOf({ hostPath, projectPath: seam.projectPath });
    const sources = sourcesOf(text);
    const loaded = await loadPlugins(sources);
    if (stale(text)) void check();
    const last = held;
    const health = healthOf(sources, loaded, last?.checked ?? UNCHECKED);
    const current = settingsOfText(text, settings, catalog);
    const claude = claudePluginsOf(pluginProblems({ wanted: current.plugins, folder: ticketFolder(current, "<ticket>"), host: hostFactsOf(current) }, seam.claude));
    return { ...health, claude, attention: attentionOf(health, claude), note: hostNote(text, catalog), bases, checkedAt: last === null ? null : new Date(last.at).toISOString(), checking: running !== null };
  }

  /** Starts the checks unless they are running: one run at a time, and a caller meanwhile shares it. */
  function check(scrub?: (text: string) => string): Promise<void> {
    running ??= runChecks(scrub).finally(() => { running = null; });
    return running;
  }

  /**
   * Runs the checks on the host file as it is now, and keeps what they found. A run that fails keeps the last checks: the read that loads the plugins says why. Each row that starts failing, says something new, or
   * passes again is said once on the board's log (A11-274).
   */
  async function runChecks(scrub: (text: string) => string = (text) => text): Promise<void> {
    const text = readText(hostPath);
    const started = asks;
    try {
      const found = await checksOn(text);
      const checked = { ...found, checks: Object.fromEntries(Object.entries(found.checks).map(([name, rows]) => [name, rows.map((row) => scrubbedRow(row, scrub))])) };
      held = { checked, at: now(), text, asks: started };
      sayRowChanges(settings.stateDir, checked.checks, seam.log ?? boardLog);
    } catch {
      // Loading failed: every read fails on it too, with its reason.
    }
  }

  /** What the checks find on the host file's `text`: the board's in child processes, a test's stand-in modules here. */
  async function checksOn(text: string | null): Promise<Checked> {
    const sources = sourcesOf(text);
    return outOfProcess === null ? checkPlugins(sources, await loadPlugins(sources)) : checkEnabled(sources, outOfProcess);
  }

  /** Asks for fresh checks: they start now, or, when a run is under way, once it ends, since it started before the ask. */
  function askAgain(): void {
    asks += 1;
    void Promise.resolve(running).then(() => (stale(readText(hostPath)) ? check() : undefined));
  }

  /** Does what the body asks, and answers what it did. A refusal is thrown with the CLI's sentence, and nothing is written. The checks are run again after it. */
  async function act(body: Json): Promise<ActionDone> {
    const cliDeps: PluginCliDeps = { hostPath, catalog, log: () => undefined, error: () => undefined, projectPath: seam.projectPath, outgoing: seam.outgoing };
    const done = await runAction(actionRequestOf(body), cliDeps);
    askAgain();
    return done;
  }

  /**
   * Stores a secret the page was given (A11-445), then runs the checks and answers the plugin's own rows. REFUSES, storing nothing, what `secrets.ts` refuses; every sentence that leaves,
   * refusal or check row, has had the value scrubbed out of it.
   */
  async function secret(body: Json): Promise<SecretDone> {
    const request = secretRequestOf(body);
    const stored = await storeScrubbed(request, secretDepsOf(hostPath, catalog, seam));
    // Checks that started before the value was stored ran on the old one: these are run after it.
    // The run after a store keeps, logs and answers its rows with the value scrubbed out, since a plugin's check may quote what it read.
    await running;
    await check(withoutValue(request.value));
    const rows = held?.checked.checks[request.name];
    return { ...stored, checks: rows === undefined ? null : [...rows], checkedAt: held === null ? null : new Date(held.at).toISOString() };
  }

  if (options.warm === true) void check();
  return { read, act, check, secret };
}

/** The Claude plugins as the page draws them, from what `pluginProblems` found: each one's install, its fix sentence, the contract it declares and its contract rows. */
export function claudePluginsOf({ states, contracts, rows }: PluginProblems): ClaudePlugins {
  return {
    readable: states.readable,
    plugins: states.plugins.map(({ plugin, installs, loads, why }) => {
      const declared = contracts.find(({ entry }) => entry === plugin);
      return { entry: plugin, name: declared?.name ?? pluginName(plugin), loads, why, installs, contract: declared?.contract ?? null, rows: rows.filter((row) => row.plugin === plugin) };
    }),
  };
}

/**
 * What the host file says now of the keys the Claude plugins are checked against. A file that does not parse as a whole (for any key, not only the plugins') falls back to the settings the board
 * started with, so the list shown is then the one the board started with, not the file's.
 */
function settingsOfText(text: string | null, started: TicketSettings, catalog: Catalog): TicketSettings {
  try {
    return text === null ? started : parseTicketSettings(JSON.parse(text), undefined, undefined, catalog);
  } catch {
    return started;
  }
}

/** The bases of the files a change may write: the host file, and the project's declaration when this machine has one. */
async function basesOf(options: Readonly<{ hostPath: string; projectPath?: string }>): Promise<Partial<Record<EditFile, string>>> {
  const bases: Partial<Record<EditFile, string>> = {};
  for (const file of ["host.json", "project.json"] as const) {
    try {
      bases[file] = await baseOf(options, file);
    } catch {
      // A file that cannot be read has no base, and nothing is written to it.
    }
  }
  return bases;
}

/** Why the reader refuses the host file, or null when it reads: the plugins are then shown as their defaults, and the page says so. */
function hostNote(text: string | null, catalog: Catalog): string | null {
  if (text === null) return "the host file cannot be read, so the plugins are shown as their defaults";
  try {
    resolveProviders(JSON.parse(text), catalog);
    return null;
  } catch (error) {
    return `the host file is refused, so the plugins are shown as their defaults: ${messageOf(error)}`;
  }
}

/** The text of the host file, or null when it cannot be read. */
function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** Stores the secret; a refusal, whatever said it, leaves with the value scrubbed out. */
async function storeScrubbed(request: SecretRequest, deps: SecretDeps): Promise<Stored> {
  try {
    const stored = await storeSecret(request, deps);
    return { ...stored, said: withoutValue(request.value)(stored.said) };
  } catch (error) {
    throw new SecretRefusal(withoutValue(request.value)(messageOf(error)));
  }
}

/** What a secret is stored through: this machine's home, platform, user and `security`, unless the seam names a test's own. */
function secretDepsOf(hostPath: string, catalog: Catalog, seam: PluginsSeam): SecretDeps {
  const own = seam.secrets ?? {};
  return { hostPath, projectPath: seam.projectPath, catalog, outgoing: seam.outgoing, home: own.home ?? homedir(), agentOrgHome: own.agentOrgHome ?? agentOrgHome(),
    platform: own.platform ?? process.platform, user: own.user ?? process.env.USER, uid: own.uid ?? process.getuid?.() ?? -1, security: own.security ?? runSecurity };
}

export type PluginsApi = ReturnType<typeof pluginsApi>;
