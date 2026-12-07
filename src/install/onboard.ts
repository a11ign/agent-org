#!/usr/bin/env node
// @ts-check
// command: onboard -- set this machine up to run agent-org: its host file, its repositories, its services and its conventions plugin, from a profile (`--profile`) and the secrets it asks for
//
// IT ASKS FOR WHAT NO PROFILE OR FLAG GAVE, and only at a terminal. With `--profile <name>` (A11-145), onboard reads `<AGENT_ORG_HOME>/profiles/<name>.json` (or
// the path it names): a saved answer file that holds no secret. A profile that is absent is asked for at a terminal and written there, mode 600, so a copy
// of it sets up another machine; without one, it is refused by name. A profile holds the answers, the flags override them, and the ONLY questions asked of a
// complete profile are for the secrets: the tracker's key, and the reviewer App's private key when its file is not there yet.
//
// THE REPOSITORIES ARE PICKED, NOT TYPED (A11-186), at a terminal with no `--repo`: onboard lists the code host's checkouts in the folder it runs in (matched by their remote), pre-ticked and named as the code host names them, then
// offers to add repositories not cloned there from the account's organisations and repositories, cloning each pick that has no checkout with the command shown. A summary of each repository, its path and found, cloned or kept
// comes before the host file is written (`onboard-repos.ts`). A code host without a `repositories` group, or one that cannot list while the folder holds none, is asked for paths as it always was; without a terminal nothing is asked.
//
// WITHOUT `--profile`, onboard keeps what it did before: `--repo <name>=<path>` (repeated) names the checkouts a worker can choose from, and
// `--linear-keychain <service>` or `--linear-key-file <path>` names where the Linear key is read from. Without a terminal, what no flag gave is kept from the
// existing host file or refused by name.
//
// THE HOST FILE HAS ONE SHAPE: its providers are named blocks under `tickets.providers` (A11-144). An old key is moved into its block first, with a backup,
// as `doctor --fix` moves it. A key the host file already holds is kept as it is; onboard writes only the keys that are absent.
//
// IT SETS UP WHAT TICKET MODE NEEDS TO WORK OUT OF THE BOX:
//   - HERDR, FIRST (A11-223). It runs every worker's terminal, so when `herdr` is not on PATH onboard installs the version this release pins (`herdr-install.ts`) before it reads a profile or writes anything. If that
//     fails onboard stops there, with the command to run by hand, and nothing is written or started. A herdr at another version is left alone: replacing it ends live panes, and doctor says so.
//   - THE WEB TERMINAL (A11-66). Onboard installs bun when the machine has none (`bun.ts`), installs the plugin at its newest release tag with
//     `herdr plugin install devswha/herdr-web-ui --ref <tag> --yes` (A11-184: never the default branch), writes the exposure block's `terminal` when it is absent, and starts the `terminal` service. A step
//     that fails is said with its reason and leaves `terminal` unwritten, so the board never links to a terminal nothing serves.
//   - HERDR'S AGENT INTEGRATIONS (A11-184): `herdr integration install claude`, `codex` and `opencode`, on every machine from the first run, `--no-terminal` or not. They are how herdr knows each agent's
//     state and resumes its session. `agent-org update` keeps them current afterwards (`herdr-upkeep.ts`).
//   - LINEAR FOR THE WORKERS (A11-71). With a readable key and no `linear` MCP yet, onboard registers Linear's for Claude Code at user scope, authenticated by
//     that key, and lets the workers call its read and comment tools (`LINEAR_CONNECTORS`, in the tracker block). The key goes to `claude` as an argument and
//     is never printed: a message that would carry it carries `<key>` instead.
//   - THE CONVENTIONS PLUGIN (A11-145). The plugin is added from its repository as the person's own GitHub login, installed for every session, and its
//     declared contract sets the planner, the writer and the plan's file pattern (`plugin-install.ts`).
//   - THE HOUSE NOTES (A11-145): the worker's and the review's, written only where absent (`house-notes.ts`).
//   - THE REVIEWER'S APP (A11-145): its private key is copied to `<AGENT_ORG_HOME>/apps/<slug>.pem`, mode 600, and named in the host file.
//   - THE HOST FILE'S PATH, in `<home>/host-file` (A11-68), so a shell with no `AGENT_ORG_HOST` finds it.
//   - HERDR'S OWN SERVICE (A11-169) is started first, as `agent-org start herdr` starts it; a herdr server that runs outside it is said, with the `--move` that moves it.
//   - AUTO-UPDATE: the `auto-update` service runs `agent-org update` every ten minutes. `--no-auto-update` leaves it unregistered, and `--update-channel main` makes it follow `main`.
//
// IT NEVER ECHOES A KEY. A plugin's step stores one only when none is readable and a person is at the terminal (the Linear plugin: into the Keychain by `security`'s own prompt,
// which does not echo, or into a mode-600 file from a prompt that does not echo), then reads it back to check it is there, and says WHERE it is, never what it is. The reviewer
// App's key is copied and never printed.
//
// IT ENDS BY DIAGNOSING: the same checks `agent-org doctor` runs are printed, so the person sees whether the machine is ready.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { createInterface, type Interface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { pathToFileURL } from "node:url";
import { type BlockReport, DEFAULT_PROVIDER, type Providers, resolveProviders } from "../ticket-mode/providers.ts";
import { blockOf, CONCERN_LABEL, CONCERN_OF_BLOCK, PROVIDER_BLOCKS, type ProviderBlock } from "../plugins/concerns.ts";
import { coreRowsHelpers, realExec, realMode, realPlace, realProbe } from "../plugins/active.ts";
import { messagingHelpers } from "../messaging/plugin-helpers.ts";
import { type LoadResult, loadEnabled, settingsOfBlock } from "../plugins/loader.ts";
import { defaultCatalog } from "../plugins/registry.ts";
import { corePolicy } from "../plugins/policy.ts";
import { publishingHelpers } from "../plugins/publishing-helpers.ts";
import { gateHelpers } from "../plugins/reviewing-gate.ts";
import type { Catalog, CatalogPlugin, OnboardStep, OnboardStepDeps, PluginDeps, PluginSettings, StepResult } from "../plugins/manifest.ts";
import { readPluginContract, type Contract } from "../ticket-mode/plugin-contract.ts";
import { agentOrgHome, hostFilePath, hostPointerPath, readOrNull, type Env } from "./paths.ts";
import { ensureBun, realBunDeps } from "./bun.ts";
import { chromiumProblems, chromiumReport, lacksLibraries, PLAYWRIGHT_CLI, type ChromiumReport } from "./chromium.ts";
import { defaultServiceDeps, ServiceRefusal, startService, TailnetRefusal, updateChannelPath, type RunResult, type ServiceName, type Started, type ServiceDeps, type UpdateChannel } from "./service.ts";
import { DEFAULT_TERMINAL_PORT, herdrConfigDir, pluginRoot, TERMINAL_PLUGIN, terminalAddress } from "./terminal.ts";
import { handInstallCommand, HerdrInstallRefusal, herdrInstallDir, installHerdr, realHerdrInstallDeps, TOOL_HERDR_VERSION } from "./herdr-install.ts";
import { HERDR_INTEGRATIONS, integrationInstallCommand, newestPluginTag, type HerdrIntegration } from "./herdr-upkeep.ts";
import { writeAtomic } from "./write-atomic.ts";
import { defaultGh } from "../lib/tool-version-agreement.ts";
import { asAccount, type Account, type ProgramRunner } from "./gh-account.ts";
import { describeMoves, planHostFix, writeHostFix } from "./migrate-host.ts";
import { askProfile, parseProfile, profilePathOf, profileText, ProfileRefusal, providerBlocksOf, type Profile, type ProfileRepo } from "./onboard-profile.ts";
import { installConventions, runProgram, stateOfRecord, type ConventionsStep } from "./plugin-install.ts";
import { houseNotes } from "./house-notes.ts";
import { defaultDoctorDeps, diagnose, report, type Check } from "./doctor.ts";
import { defaultMoveDeps, startHerdr } from "./herdr-move.ts";
import { repoCloneArgs } from "../ticket-port/repo-args.ts";
import { loadedCodeHost } from "../plugins/code-host-slot.ts";
import type { CodeHost } from "../plugins/contracts/code-host.ts";
import { pickRepositories, type PickedRepository } from "./onboard-repos.ts";
import { clackPrompts, PromptCancelled, type Prompts } from "./prompts.ts";
import { type OnboardOutput, onboardOutput } from "./onboard-output.ts";
import { shimTextFor, writeLauncher } from "./launcher.ts";
import { checkCommand, fixDepsFor } from "./shell-command-cli.ts";
import { COMMAND_CHECK_NAME, realShellDeps, shellContext, type ShellContext, type ShellDeps } from "./shell-command.ts";
import { currentLink, toolDir } from "./tool-versions.ts";

export type OnboardOptions = Readonly<{
  repos: readonly string[];
  keychain: string | undefined;
  keyFile: string | undefined;
  /** The profile to set up from: a name under `<AGENT_ORG_HOME>/profiles`, or a path with a `/` (`--profile`). Undefined keeps the flags-only path. */
  profile: string | undefined;
  start: boolean;
  /** Set up the web terminal (`--no-terminal` leaves it alone). */
  terminal: boolean;
  /** Register the auto-update service (`--no-auto-update` does not). */
  autoUpdate: boolean;
  /** The channel auto-update follows, written to `<home>/update-channel`; undefined leaves the file as it is. */
  updateChannel: UpdateChannel | undefined;
  /** Show the internal lines too (`--verbose`): the commands, the plugin names, each service (A11-222). */
  verbose: boolean;
}>;

export type OnboardDeps = Readonly<{
  env: Env;
  home: string;
  platform: NodeJS.Platform;
  /** The CPU (`process.arch`): which herdr build this machine takes, and the hand command that names it (A11-223). */
  arch: string;
  /** A person is at the terminal, so what no flag gave can be asked. */
  interactive: boolean;
  ask: (question: string) => Promise<string>;
  /** Ask without echoing what is typed. */
  askHidden: (question: string) => Promise<string>;
  /** Runs a program for a plugin's onboard steps (`security`, `claude mcp`): its exit status and what it printed. `inherit` gives it this terminal, for a prompt that does not echo. */
  exec: PluginDeps["exec"];
  /** The registry's catalog (A11-158): which plugins a provider block may name. A test passes its own. */
  catalog: () => Catalog;
  /** The bundled plugins the providers enable, loaded (A11-159): a test injects its own, so no plugin module is imported. */
  loadPlugins: (providers: Providers, pluginDeps: PluginDeps) => Promise<LoadResult>;
  readFile: (path: string) => string;
  writeFile: (path: string, text: string) => void;
  /** Whether a path exists: the profile and the plugin's record. */
  exists: (path: string) => boolean;
  isDirectory: (path: string) => boolean;
  /** The names in a directory; THROWS when it cannot be read, which the picker says: the checkouts onboard finds in the folder it runs in (A11-186). */
  listDir: (path: string) => string[];
  /** The folder onboard runs in (A11-186): where it looks for checkouts first, and where it clones to by default. */
  cwd: string;
  /** The code host, loaded only when a person is asked for repositories at a terminal (A11-186). */
  codeHost: () => CodeHost;
  /** Picking from a list, yes or no, and a prefilled line: how a terminal is asked for repositories (A11-186). */
  prompts: Prompts;
  now: () => Date;
  /** The `fetch` a plugin's steps reach the network with: the Linear step checks the key against Linear (A11-222). */
  fetch: typeof fetch;
  /** Draw ✓ and ✗ in colour (A11-222): a terminal is attached and `NO_COLOR` is not set. */
  color: boolean;
  /** The `bun` this machine has, installed into `~/.bun/bin` when it has none. */
  ensureBun: () => Promise<{ path: string; installed: boolean }>;
  /** Put the herdr this release pins into herdr's install dir (A11-223); THROWS `HerdrInstallRefusal` with the reason when it cannot. */
  installHerdr: () => Promise<{ path: string; version: string }>;
  /** Put `dir` last on this process's PATH (so it shadows nothing the person already has), so the herdr just installed is found by the steps and services that follow. */
  putOnPath: (dir: string) => void;
  /** The text of herdr's `plugins.json`, or null. */
  herdrPlugins: () => string | null;
  /** The newest release tag of a herdr plugin's GitHub repository (A11-184); throws with the reason when it cannot be read or the repository has none. */
  newestPluginTag: (repo: string) => string;
  /** Run a program (`herdr`, `claude`, `gh`) with `env` added to this process's, and say what it returned. */
  run: (file: string, args: string[], env?: Env) => RunResult;
  /** The first executable called `name` on PATH, or null. */
  which: (name: string) => string | null;
  /** The GitHub CLI as `account` (A11-106): the gh stack extension is listed and installed through it. */
  ghAs: (account: Account) => ProgramRunner;
  /** What the person's login shell runs for `agent-org`, and the copy it ends in (A11-285). A test injects one, so no shell is started. */
  shell: ShellDeps;
  /** The checks `agent-org doctor` runs, read now: printed as onboard's last report (A11-145). */
  diagnose: () => Promise<Check[]>;
  /** The Chromium builds this machine has, read now: onboard installs what is missing, and says what it cannot (A11-151). */
  chromium: () => ChromiumReport;
  /** Whether this process runs as root, so the system libraries are installed without `sudo` (A11-151). */
  isRoot: () => boolean;
  /** Start the named services, in order. @returns what became of each */
  startServices: (names: readonly ServiceName[]) => Promise<ServiceOutcome[]>;
  out: Pick<Console, "log">;
}>;

export class OnboardRefusal extends Error {}

/** The deps of one run: the injected ones, and the output every step speaks through (A11-222). */
type Session = OnboardDeps & Readonly<{ say: OnboardOutput }>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const expandHome = (path: string, home: string) => (path === "~" || path.startsWith("~/") ? join(home, path.slice(1)) : path);
const firstLine = (result: RunResult) => (result.stderr || result.stdout).trim().split("\n")[0] || `exit ${result.status}`;

/** The host file's `tickets` object, or `{}` when it has none. */
const ticketsOf = (host: Record<string, unknown>): Record<string, unknown> => (isObject(host.tickets) ? host.tickets : {});

/** `path` as `~/…` when it is under the home folder, so a profile copied to another machine finds it there, and a line a person reads is short. */
const inHome = (path: string, home: string): string => (path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path);

/** The services onboard REQUIRES: one of these refusing to start fails onboard, and any other is said and passed over. */
const REQUIRED: readonly ServiceName[] = ["instance", "ui"];

/** What became of one service onboard started: whether it runs the way it should, the line that says so, and where it is served when it is. */
export type ServiceOutcome = Readonly<{ name: ServiceName; ok: boolean; line: string; address: string | null }>;

/** The command line's flags. */
const FLAGS = {
  repo: { type: "string", multiple: true, default: [] }, "linear-keychain": { type: "string" }, "linear-key-file": { type: "string" },
  profile: { type: "string" }, "no-start": { type: "boolean", default: false }, "no-terminal": { type: "boolean", default: false },
  "no-auto-update": { type: "boolean", default: false }, "update-channel": { type: "string" }, verbose: { type: "boolean", default: false },
} satisfies ParseArgsConfig["options"];

async function onboardFromCommandLine(): Promise<void> {
  const options = commandOptions(process.argv.slice(2));
  const services = defaultServiceDeps();
  await onboard(options, machineDeps(homedir(), services));
}

function commandOptions(args: string[]): OnboardOptions {
  const { values } = parseArgs({ args, strict: true, options: FLAGS });
  const channel = values["update-channel"];
  if (channel !== undefined && channel !== "release" && channel !== "main") throw new OnboardRefusal(`--update-channel ${channel} is not release or main`);
  return {
    repos: values.repo, keychain: values["linear-keychain"], keyFile: values["linear-key-file"], profile: values.profile, start: !values["no-start"],
    terminal: !values["no-terminal"], autoUpdate: !values["no-auto-update"], updateChannel: channel, verbose: values.verbose,
  };
}

/** This machine's wiring of onboard: `home` is the person's, and `services` starts what onboard starts. */
function machineDeps(home: string, services: ServiceDeps): OnboardDeps {
  return {
    ...processDeps(home), ...diskDeps(), ...promptingDeps(), ...installDeps(home), ...programDeps(home),
    // herdr is started the way `agent-org start herdr` starts it: a server that runs outside its unit is refused, and said, never started beside (`--move` moves it, at a quiet moment).
    startServices: (names) => startEach(names, async (name) => (name === "herdr" ? startHerdr({ move: false }, defaultMoveDeps(services)) : startService(name, services))),
    out: console,
  };
}

function processDeps(home: string) {
  return {
    env: process.env, home, platform: process.platform, arch: process.arch, interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    ask, askHidden, exec: realExec, catalog: defaultCatalog, loadPlugins: (providers, pluginDeps) => loadEnabled(providers, defaultCatalog(), pluginDeps),
  } satisfies Partial<OnboardDeps>;
}

function diskDeps() {
  return {
    readFile: (path) => readFileSync(path, "utf8"), writeFile: (path, text) => writeAtomic(path, text, 0o600),
    exists: (path) => existsSync(path),
    isDirectory: (path) => existsSync(path) && statSync(path).isDirectory(),
    listDir: (path) => readdirSync(path),
  } satisfies Partial<OnboardDeps>;
}

function promptingDeps() {
  return {
    cwd: process.cwd(), codeHost: () => loadedCodeHost(process.env), prompts: clackPrompts(), now: () => new Date(), fetch: (input, init) => fetch(input, init),
    color: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
  } satisfies Partial<OnboardDeps>;
}

function installDeps(home: string) {
  return {
    ensureBun: () => ensureBun(realBunDeps({ home, env: process.env, platform: process.platform, arch: process.arch })),
    installHerdr: () => installHerdr(realHerdrInstallDeps({ home, env: process.env, platform: process.platform, arch: process.arch })),
    putOnPath: (dir) => { process.env.PATH = [process.env.PATH, dir].filter(Boolean).join(delimiter); },
    herdrPlugins: () => readOrNull(join(herdrConfigDir(process.env, home), "plugins.json")),
    newestPluginTag: (repo) => newestPluginTag(repo),
  } satisfies Partial<OnboardDeps>;
}

function programDeps(home: string) {
  return {
    run: runProgram,
    which: (name) => whichOn(name, process.env),
    ghAs: (account) => asAccount(defaultGh, account),
    shell: realShellDeps(process.env, home, toolDir(process.env, home)),
    diagnose: () => diagnose(defaultDoctorDeps()),
    chromium: () => chromiumReport(),
    isRoot: () => process.getuid?.() === 0,
  } satisfies Partial<OnboardDeps>;
}

/** Start `names`, in order. @returns one line per service */
export async function startServices(names: readonly ServiceName[], start: (name: ServiceName) => Promise<Started>): Promise<string> {
  return (await startEach(names, start)).map(({ line }) => line).join("\n");
}

/** Start `names`, in order. @returns what became of each */
export async function startEach(names: readonly ServiceName[], start: (name: ServiceName) => Promise<Started>): Promise<ServiceOutcome[]> {
  const outcomes: ServiceOutcome[] = [];
  for (const name of names) {
    try {
      const unit = await start(name);
      outcomes.push({ name, ok: true, line: `started the ${name} service (${unit.manager} ${unit.id})${unit.address === null ? "" : `, served at ${unit.address}`}`, address: unit.address });
    } catch (err) {
      if (REQUIRED.includes(name) || !(err instanceof ServiceRefusal)) throw err;
      // A service that started on loopback and that the exposure does not reach is running: its message says so, and is said as it is.
      outcomes.push({ name, ok: false, line: err instanceof TailnetRefusal ? err.message : `did not start the ${name} service: ${err.message}`, address: null });
    }
  }
  return outcomes;
}

/** What a person calls each service. */
const SERVICE_WORDS: Readonly<Record<ServiceName, string>> = { herdr: "herdr", instance: "queue", ui: "board", terminal: "worker terminal", "auto-update": "auto-update", watchdog: "watchdog" };

/** The words of the PATH line install.sh prints for its own directory (A11-185), for herdr's. */
const pathNote = (dir: string): string => `${dir} is not on your PATH. Add this line to your shell's rc file (~/.zshrc or ~/.bashrc), then open a new terminal:\n  export PATH="${dir}:$PATH"`;

/** How far onboard got when the herdr step stopped it. */
const NOTHING_YET = "before anything was written or started";

/** What a person calls each agent herdr has an integration for. */
const INTEGRATION_WORDS: Readonly<Record<HerdrIntegration, string>> = { claude: "Claude", codex: "Codex", opencode: "OpenCode" };

/** How a person lists `words`: "Claude", "Claude and Codex", "Claude, Codex and OpenCode". */
const joinWords = (words: readonly string[]): string =>
  words.length < 3 ? words.join(" and ") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

type PlannedBlocks = ReturnType<typeof providerBlocksOf>;

/** A block that names a plugin, written enabled as `agent-org plugin install` writes it. `none` is no plugin, so a publisher or reviewer that is none is left as it is. */
const installed = (block: Record<string, unknown>): Record<string, unknown> => (block.provider === "none" ? block : { ...block, enabled: true });

/**
 * What a person named for a plugin's settings, on the command line or in the profile: the tracker's key (`--linear-keychain`, `--linear-key-file`), and the App the profile names for the reviewer
 * (`reviewerApp`, which the code host's step copies the key of).
 */
const flagsOf = (block: ProviderBlock, options: OnboardOptions, planned: PlannedBlocks | null): PluginSettings => {
  if (block === "tracker") return { keychain: options.keychain, keyFile: options.keyFile };
  return block === "codeHost" && planned?.reviewerApp !== undefined ? { reviewerApp: planned.reviewerApp } : {};
};

/** What onboard says of a plugin the host file already names, for `--verbose`: it is the concern's, or it is installed and switched off, which onboard leaves as it is. */
const alreadyWords = (provider: string, label: string, held: BlockReport): string =>
  (held.enabled ? `${provider} is already the ${label}` : `${provider} is already installed as the ${label}, and disabled: onboard leaves it off`);

/** What a person reads of a plugin once it is set up: its manifest's `setUp` sentence, else its description, never its bare name. */
const setUpWords = (plugin: Pick<CatalogPlugin, "setUp" | "description">): string => plugin.setUp ?? plugin.description;

/** Whether the host file names `provider` for the block and has it switched off. */
const isSwitchedOff = (held: BlockReport, provider: string): boolean => held.from === "block" && held.provider === provider && !held.enabled && provider !== "none";

/** Write the host file and the notes, install the conventions plugin, and start the services. @returns the host file's path */
export async function onboard(options: OnboardOptions, injected: OnboardDeps): Promise<string> {
  const deps: Session = { ...injected, say: onboardOutput(injected.out, { verbose: options.verbose, color: injected.color }) };
  await ensureHerdr(deps);
  const hostFile = hostFilePath(deps.env, deps.home, (path) => readHostText(path, deps));
  const profile = options.profile === undefined ? null : await profileFor(options, heldClones(hostFile, deps), deps);
  const host = await currentHost(hostFile, deps);
  const tickets = ticketsOf(host);
  const clones = await clonesOf(options, profile, host, deps);

  const existing = resolveProviders(host, deps.catalog()).blocks;
  const planned = profile === null ? null : providerBlocksOf(profile);
  const stepped = await runPluginSteps({ options, host, tickets, planned, answered: profile !== null, clones, existing }, deps);
  const terminal = options.terminal && await setUpTerminal(deps);
  setUpHerdrIntegrations(deps);
  const capture = setUpChromium(deps);
  const plugin = profile?.conventions === undefined ? null : installPlugin(profile.conventions, deps);
  if (plugin !== null) sayConventions(profile?.conventions?.plugin ?? "", plugin, deps.say);
  const contract = plugin?.installPath === null || plugin === null ? null : contractOf(plugin.installPath, deps);
  const notes = profile === null ? null : houseNotes({ env: deps.env, home: deps.home, keys: tickets, exists: deps.exists, read: deps.readFile, profile: profile.notes });
  if (notes !== null && notes.lines.length > 0) deps.say.done("House notes ready", ...notes.lines);
  for (const write of notes?.writes ?? []) deps.writeFile(write.path, write.text);

  const providers = providersWith(tickets, blocksOf({ planned, terminal }));
  // A plugin's step decides its settings outright: it was given the block's own, so it keeps the ones it means to keep.
  // A plugin that chose nothing leaves its block alone: the blocks onboard installs are written above (`blocksOf`), so this only adds what a plugin's steps chose.
  for (const [block, set] of Object.entries(stepped)) if (Object.keys(set).length > 0) providers[block] = { ...fill(providers[block], {}), ...set };
  const pluginKeys = plugin?.installPath === null || plugin === null ? {} : conventionKeys(profile?.conventions?.plugin ?? "", contract);
  const prReview = profile?.conventions?.prReview === true ? contract?.provides.prReview?.skill : undefined;
  // `tickets.capture` is written only where it is absent, and only as true: a machine whose browsers do not start keeps what the host file says, or nothing.
  const next = { ...host, clones, tickets: fill({ ...tickets, providers }, { pick: planned?.pick, ...pluginKeys, prReview, ...(notes?.keys ?? {}), capture: capture || undefined }) };
  writeHostFiles({ hostFile, next, updateChannel: options.updateChannel }, deps);
  await finishOnboard({ options, terminal, host: next }, deps);
  return hostFile;
}

/** What onboard does once the host file is written: the services, the `agent-org` command, doctor's checks, and the ending: whether this machine is set up, and what to run next. */
async function finishOnboard({ options, terminal, host }: Readonly<{ options: OnboardOptions; terminal: boolean; host: Readonly<Record<string, unknown>> }>, deps: Session) {
  // herdr removed since the first step: the herdr, instance, ui and terminal services all need it, so none is started without it.
  if (options.start && deps.which("herdr") === null) refuseWithoutHerdr("`herdr` is no longer on PATH", "after the host file was written and before any service was started", deps);
  const services = options.start ? await deps.startServices(onboardServices({ terminal, autoUpdate: options.autoUpdate })) : [];
  sayServices(services, deps.say);
  const commandProblem = await setUpCommand(host, deps);
  sayChecks(await deps.diagnose(), deps.say, new Set(commandProblem ? [COMMAND_CHECK_NAME] : []));
  const problems = deps.say.failures();
  deps.say.note("");
  if (problems === 0) deps.say.succeeded("agent-org is set up on this machine.");
  else deps.say.incomplete(`agent-org is not fully set up: ${problems === 1 ? "1 step above needs" : `${problems} steps above need`} fixing.`);
  sayNext(services.find(({ name }) => name === "ui")?.address ?? null, deps.say);
}

/** The services onboard starts: herdr first, since the instance and the terminal start after it, then the instance and the ui always, the terminal when it is set up, auto-update unless opted out, and the watchdog, which restarts a stalled instance (A11-363). */
export function onboardServices({ terminal, autoUpdate }: { terminal: boolean; autoUpdate: boolean; }): ServiceName[] {
  return ["herdr", "instance", "ui", ...(terminal ? ["terminal" as const] : []), ...(autoUpdate ? ["auto-update" as const] : []), "watchdog"];
}

/** Says the services that run in one ✓ line, and each that does not in a ✗ line with what the service said. */
function sayServices(outcomes: readonly ServiceOutcome[], say: OnboardOutput): void {
  const running = outcomes.filter(({ ok }) => ok);
  if (running.length > 0) say.done(`Started: ${running.map(({ name }) => SERVICE_WORDS[name]).join(", ")}`, ...running.map(({ line }) => line));
  for (const { name, line } of outcomes.filter(({ ok }) => !ok)) say.failed(`The ${SERVICE_WORDS[name]} did not start properly`, line);
}

/**
 * Stop onboard because herdr is not here (A11-223): a ✗ line with why and the exact command to run by hand, then a refusal that says how far onboard got (`stopped`). herdr runs every
 * worker's terminal, so nothing that needs it is set up or started without it.
 */
function refuseWithoutHerdr(why: string, stopped: string, deps: Session): never {
  const command = handInstallCommand(deps.platform, deps.arch, deps.env);
  deps.say.failed(`herdr was not installed: ${why}`, `Run this, then run \`agent-org onboard\` again:\n${command}`);
  throw new OnboardRefusal(`stopped at herdr, ${stopped}`);
}

/**
 * Says each doctor check that failed (doctor's own rule: a check passes when `ok`), as a ✗ line with its fix. The whole report is for `--verbose`.
 * @param said the names of checks a step already said, and counted (`setUpCommand` says `agent-org command`): a failing row of one points at that line and is not counted twice
 */
function sayChecks(checks: readonly Check[], say: OnboardOutput, said: ReadonlySet<string>): void {
  for (const check of checks.filter(({ ok }) => !ok)) {
    if (said.has(check.name)) say.failedAbove(`${check.name}: ${check.detail}`);
    else say.failed(`${check.name}: ${check.detail}`, check.fix ?? "");
  }
  // A warning row passes (`ok`) and is worth reading: it is drawn, and does not count against the machine.
  for (const check of checks.filter(({ ok, warning }) => ok && warning === true)) say.warning(`${check.name}: ${check.detail}`, check.fix ?? "");
  say.detail(report(checks));
}

/** The commands to run next, aligned as install.sh's `Next:` block is. */
function sayNext(board: string | null, say: OnboardOutput): void {
  const row = (command: string, words: string): string => `  ${command.padEnd(22)}${words}`;
  say.note("\nNext:");
  if (board !== null) say.note(row("open the board", board));
  say.note(row("agent-org ticket:pair", "pair a browser with the board (add --terminal for the worker terminal)"));
  say.note(row("agent-org doctor", "check everything works"));
}

/**
 * The `agent-org` command (A11-285): on a host that declares no project, the shim that always runs `<tool>/current` is written when there is none; then the same check and fix `install.sh` ends with
 * runs, and says what it replaced and where the backup is. An org host's launcher belongs to `host:install`, so it is not written here. Nothing is done where there is no installed tool: the shim would
 * run nothing. A person at a terminal is asked before a definition is replaced; unattended, it is replaced and said.
 * @returns whether the shell's `agent-org` still runs another copy, said as a ✗ here
 */
async function setUpCommand(host: Readonly<Record<string, unknown>>, deps: Session): Promise<boolean> {
  const context = shellContext(deps.env, deps.home, JSON.stringify(host));
  if (!deps.exists(join(currentLink(context.tool), "src", "bin.ts"))) return false;
  if (!Object.hasOwn(host, "primary")) installShim(context, deps);
  const confirm = () => deps.prompts.confirm({ message: "Replace it with the installed command? A backup is kept.", initial: true });
  const outcome = await checkCommand({ fix: true, ask: deps.interactive }, { shell: deps.shell, context, fix: fixDepsFor(context, deps.env, deps.now), confirm });
  for (const line of outcome.fixed) deps.say.done(`agent-org command: ${line}`);
  if (outcome.after.ok) return false;
  deps.say.failed(`${outcome.after.name}: ${outcome.after.detail}${outcome.refused === null ? "" : ` (${outcome.refused})`}`, outcome.after.fix ?? "");
  return true;
}

/** Writes the shim into `binDir` when there is none there, and says so. */
function installShim({ binDir, tool }: ShellContext, deps: Session): void {
  const shim = join(binDir, "agent-org");
  if (deps.exists(shim)) return;
  writeLauncher(shim, shimTextFor(tool));
  deps.say.done("The agent-org command installed", inHome(shim, deps.home));
}

/** `block` with each of `values` it does not hold yet: a key the block already holds is kept as it is (A11-145). */
function fill(block: unknown, values: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const current = isObject(block) ? block : {};
  const missing = Object.entries(values).filter(([key, value]) => value !== undefined && current[key] === undefined);
  return { ...current, ...Object.fromEntries(missing) };
}

/**
 * The providers block by block. Each planned block is filled, never overwritten: a key the host file holds is kept, and a block a profile does not name is left
 * alone.
 */
function providersWith(tickets: Record<string, unknown>, blocks: Record<string, Record<string, unknown> | undefined>): Record<string, unknown> {
  const providers: Record<string, unknown> = isObject(tickets.providers) ? { ...tickets.providers } : {};
  for (const [name, values] of Object.entries(blocks)) {
    if (values !== undefined) providers[name] = fill(providers[name], values);
  }
  return providers;
}

/**
 * Runs the onboard steps of each bundled plugin the host will enable (A11-159), in block order, giving each the block's settings as the steps before it left them, and says what each
 * step says. @returns the settings the steps chose, by block, for the caller to write. A plugin the loader refuses is refused by name, unless only its `create` threw (a key that is
 * not stored yet): onboard needs its module, not its implementation, and is the step that stores the key.
 */
async function runPluginSteps({ options, host, tickets, planned, answered, clones, existing }: Readonly<{ options: OnboardOptions; host: Record<string, unknown>; tickets: Record<string, unknown>; planned: PlannedBlocks | null; answered: boolean; clones: Readonly<Record<string, string>>; existing: Providers["blocks"] }>,
  deps: Session): Promise<Record<string, Record<string, unknown>>> {
  const providers = plannedProviders({ host, tickets, planned, catalog: deps.catalog() });
  sayDisabled(providers, existing, deps);
  const stateDir = typeof host.stateDir === "string" ? host.stateDir : join(deps.home, ".local", "state", "agent-org");
  const pluginDeps: PluginDeps = { env: deps.env, stateDir, log: (line) => deps.say.note(line), fetch: (input, init) => deps.fetch(input, init),
    exec: deps.exec, execAsync: (file, args, options) => Promise.resolve(deps.exec(file, args, options)), readFile: deps.readFile, mode: realMode, probe: realProbe, messaging: messagingHelpers(), pick: "assigned", clones, policy: corePolicy(),
    publishing: publishingHelpers(), reviewing: gateHelpers(), rows: coreRowsHelpers, place: realPlace };
  const result = await deps.loadPlugins(providers, pluginDeps);
  const unbuilt = new Set(result.unbuilt.map(({ plugin }) => plugin.name));
  const refused = result.refusals.filter(({ plugin }) => !unbuilt.has(plugin));
  if (refused.length > 0) throw new OnboardRefusal(refused.map(({ plugin, concern, why }) => `the ${concern} plugin ${plugin} was refused: ${why}`).join("; "));
  const chosen: Record<string, Record<string, unknown>> = {};
  // In block order, so the lines read as the host file's blocks do: the tracker first. A plugin whose `create` threw is in `unbuilt`, and is no later for that.
  const inBlockOrder = (plugin: CatalogPlugin): number => PROVIDER_BLOCKS.indexOf(blockOf(plugin.concern) as ProviderBlock);
  for (const loaded of [...result.loaded, ...result.unbuilt].sort((a, b) => inBlockOrder(a.plugin) - inBlockOrder(b.plugin))) {
    const block = blockOf(loaded.plugin.concern);
    if (block !== null) chosen[block] = await setUpPlugin(loaded, block, { options, planned, answered, providers, existing, pluginDeps, deps });
  }
  return chosen;
}

type PluginContext = Readonly<{ options: OnboardOptions; planned: PlannedBlocks | null; answered: boolean; providers: Providers; existing: Providers["blocks"]; pluginDeps: PluginDeps; deps: Session }>;

/** Runs the steps of `plugin`'s `module` for its `block`, with what onboard knows in `context`, and says what they came to. @returns the settings the steps chose */
async function setUpPlugin({ plugin, module }: LoadResult["unbuilt"][number], block: ProviderBlock, context: PluginContext): Promise<Record<string, unknown>> {
  const { options, planned, answered, providers, existing, pluginDeps, deps } = context;
  const stepDeps = { ...pluginDeps, interactive: deps.interactive, answered, ask: deps.ask, askSecret: deps.askHidden, writeFile: deps.writeFile, platform: deps.platform, home: deps.home,
    agentOrgHome: agentOrgHome(deps.env, deps.home), flags: flagsOf(block, options, planned) };
  const answers = await runSteps(module.onboardSteps, settingsOfBlock(providers.blocks[block]), stepDeps);
  sayPlugin({ plugin, answers, installed: installedWords(block, providers, existing) }, deps.say);
  return decidedBy(answers);
}

/** Runs `steps` in order through `stepDeps`, each given the block's `settings` as the steps before it left them. */
async function runSteps(steps: readonly OnboardStep[], settings: PluginSettings, stepDeps: OnboardStepDeps): Promise<StepResult[]> {
  const answers: StepResult[] = [];
  let current = settings;
  for (const step of steps) {
    // A step that THROWS refuses onboard by its sentence: it asked for something that cannot be done (a key's path that is not absolute), and nothing is written.
    answers.push(await step.run(current, stepDeps).catch((error: unknown) => { throw new OnboardRefusal(error instanceof Error ? error.message : String(error)); }));
    current = { ...current, ...decidedBy(answers.slice(-1)) };
  }
  return answers;
}

/** The settings the `answers` decided, a later answer's over an earlier one's. */
function decidedBy(answers: readonly StepResult[]): Record<string, unknown> {
  // A setting a step leaves `undefined` is one it has no opinion on: the block keeps what it holds.
  return Object.fromEntries(answers.flatMap((answer) => Object.entries(answer.settings ?? {}).filter(([, value]) => value !== undefined)));
}

/** The providers the host file will hold once onboard has written it, as far as which plugin each block names: the profile's blocks beside the file's own. */
function plannedProviders({ host, tickets, planned, catalog }: Readonly<{ host: Record<string, unknown>; tickets: Record<string, unknown>; planned: PlannedBlocks | null; catalog: Catalog }>): Providers {
  const names = providersWith(tickets, { tracker: planned?.tracker ?? { provider: DEFAULT_PROVIDER.tracker }, codeHost: planned?.codeHost, publish: planned?.publish, reviewer: planned?.reviewer, exposure: planned?.exposure });
  try {
    return resolveProviders({ ...host, tickets: { ...tickets, providers: names } }, catalog);
  } catch (err) {
    throw new OnboardRefusal(`the providers onboard would write are refused, so nothing is written: ${(err as Error).message}`);
  }
}

/** The sentence under `--verbose` of what onboard did to a block's plugin: it installed it as the concern's, or the host file already names it (A11-163). */
function installedWords(block: ProviderBlock, providers: Providers, existing: Providers["blocks"]): string {
  const { provider } = providers.blocks[block];
  const label = CONCERN_LABEL[CONCERN_OF_BLOCK[block]];
  const held = existing[block];
  return held.from === "block" && held.provider === provider ? alreadyWords(provider, label, held) : `installed ${provider} as the ${label}`;
}

/** Says each plugin the host file names that is installed and switched off, which onboard leaves off. It is not loaded, so its steps do not run. */
function sayDisabled(providers: Providers, existing: Providers["blocks"], deps: Session): void {
  for (const block of PROVIDER_BLOCKS) sayIfSwitchedOff(providers.blocks[block].provider, existing[block], deps);
}

function sayIfSwitchedOff(provider: string, held: BlockReport, deps: Session): void {
  const plugin = deps.catalog().plugins.find(({ name }) => name === provider);
  if (plugin !== undefined && isSwitchedOff(held, provider)) deps.say.note(`${setUpWords(plugin)}: switched off; onboard leaves it off`);
}

/**
 * Says what a plugin's steps came to (A11-222): a step with a `summary` is its own ✓ or ✗ line, one without says nothing when it passed (its detail shows under `--verbose`), and then the plugin's line in setup words: ✓ when every
 * step passed, else ✗ with the fix of the steps that said none of their own. A failing step that already drew its ✗ is not counted twice.
 */
function sayPlugin({ plugin, answers, installed }: Readonly<{ plugin: CatalogPlugin; answers: readonly StepResult[]; installed: string }>, say: OnboardOutput): void {
  say.detail(installed);
  for (const answer of answers) {
    if (answer.summary !== undefined) (answer.ok ? say.done(answer.summary, answer.detail) : say.failed(answer.summary, answer.detail));
    else if (answer.ok) say.detail(answer.detail);
  }
  const failing = answers.filter(({ ok }) => !ok);
  const words = setUpWords(plugin);
  if (failing.length === 0) return say.done(words);
  const unsaid = failing.filter(({ summary }) => summary === undefined);
  if (unsaid.length === 0) return say.failedAbove(words);
  say.failed(words, unsaid.map(({ detail }) => detail).filter((detail) => detail !== "").join("\n") || "Run `agent-org doctor` to see what is missing.");
}

/** The host file, its pointer and, when one is given, the update channel: each written whole, and the repositories it offers said. */
function writeHostFiles({ hostFile, next, updateChannel }: Readonly<{ hostFile: string; next: Record<string, unknown>; updateChannel: UpdateChannel | undefined }>, deps: Session) {
  deps.writeFile(hostFile, `${JSON.stringify(next, null, 2)}\n`);
  deps.writeFile(hostPointerPath(deps.env, deps.home), `${hostFile}\n`);
  if (updateChannel !== undefined) deps.writeFile(updateChannelPath(deps.env, deps.home), `${updateChannel}\n`);
  const names = Object.keys(next.clones as Record<string, string>).sort();
  deps.say.done(`Settings written to ${inHome(hostFile, deps.home)} (${names.length === 1 ? "1 repository" : `${names.length} repositories`})`, names.join(", "));
}

/**
 * The provider blocks onboard fills (A11-163): each plugin the machine uses is INSTALLED AND ENABLED, as `agent-org plugin install` would write it: `provider` and `enabled: true`, beside
 * the profile's settings. The tracker and the code host always, so a fresh machine ends with a `linear` and a `github` block that `plugin list`, `disable` and `config` and the Settings page
 * read; each optional concern whose choice is not `none` too. The profile's reviewer identity and the terminal the exposure takes are added. The tracker's own settings are its plugin's
 * steps' (`runPluginSteps`).
 */
function blocksOf({ planned, terminal }: Readonly<{ planned: PlannedBlocks | null; terminal: boolean }>): Record<string, Record<string, unknown> | undefined> {
  return {
    tracker: installed(planned?.tracker ?? { provider: DEFAULT_PROVIDER.tracker }),
    codeHost: installed(planned?.codeHost ?? { provider: DEFAULT_PROVIDER.codeHost }),
    publish: planned === null ? undefined : installed(planned.publish),
    reviewer: planned === null ? undefined : installed(planned.reviewer),
    exposure: { ...installed(planned?.exposure ?? { provider: "local" }), terminal: terminal ? terminalAddress(DEFAULT_TERMINAL_PORT) : undefined },
  };
}

/** The clone map: the profile's repositories, then the `--repo` flags, which override them by name. A checkout a profile names that is missing is cloned. */
async function clonesOf(options: OnboardOptions, profile: Profile | null, host: Record<string, unknown>, deps: Session): Promise<Record<string, string>> {
  const clones: Record<string, string> = isObject(host.clones) ? { ...(host.clones as Record<string, string>) } : {};
  for (const repo of profile?.repos ?? []) {
    const [name, path] = repoOfProfile(repo, deps);
    clones[name] = path;
  }
  const asking = profile === null && options.repos.length === 0 && deps.interactive;
  const picked = asking ? await pickedRepositories(clones, deps) : null;
  // A name the host file holds is kept as it is: the picker shows it as kept, at the path the file has.
  for (const { name, path } of picked ?? []) clones[name] ??= path;
  for (const repo of picked === null && asking ? await askRepositories(deps) : options.repos) {
    const [name, path] = parseRepo(repo, deps);
    clones[name] = path;
  }
  if (Object.keys(clones).length === 0) throw new OnboardRefusal("no repository to offer: give at least one --repo <name>=<path>, or a profile that names one");
  return clones;
}

/**
 * A profile's repository, as `[name, path]`. A checkout that is not there is cloned as the person's own GitHub login, when the profile names its repository;
 * one that is not there and has no repository to clone is refused by name.
 */
function repoOfProfile(repo: ProfileRepo, deps: Session): [string, string] {
  const path = resolve(expandHome(repo.path, deps.home));
  if (!isAbsolute(path)) throw new OnboardRefusal(`repos ${repo.name}: the checkout must be an absolute path, or start with ~/`);
  if (!deps.isDirectory(path)) cloneMissing(repo, path, deps);
  return [repo.name, path];
}

function cloneMissing({ name, remote }: ProfileRepo, path: string, deps: Session): void {
  if (remote === undefined) throw new OnboardRefusal(`repos ${name}: ${path} is not a directory, and the profile names no repository to clone it from`);
  const cloned = deps.ghAs({})(repoCloneArgs(remote, path));
  if (cloned.status !== 0) throw new OnboardRefusal(`could not clone ${remote} to ${path}: ${firstLine(cloned)}. Run \`gh auth login\`, then onboard again.`);
  deps.say.done(`${remote}  ${inHome(path, deps.home)}`);
}

/** `name=/path`, or a bare path named after its last directory. REFUSES a relative path and one that is not a directory. */
function parseRepo(text: string, deps: Session): [string, string] {
  const at = text.indexOf("=");
  const [name, raw] = at > 0 ? [text.slice(0, at), text.slice(at + 1)] : [basename(text.replace(/\/+$/, "")), text];
  const path = expandHome(raw.trim(), deps.home);
  if (!isAbsolute(path)) throw new OnboardRefusal(`--repo ${text}: the checkout must be an absolute path`);
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new OnboardRefusal(`--repo ${text}: a repository name is letters, digits, \`.\`, \`_\` and \`-\``);
  if (!deps.isDirectory(path)) throw new OnboardRefusal(`--repo ${text}: ${path} is not a directory`);
  return [name, resolve(path)];
}

/**
 * The repositories a person picks at a terminal (A11-186): the checkouts in the folder onboard runs in, and more from the code host's organisations. `held` is the host file's clones, kept as they are.
 * @returns null when the code host lists no repositories or nothing was found to pick from: the caller asks for paths, as it always did
 * @throws OnboardRefusal when the person stops a prompt
 */
async function pickedRepositories(held: Readonly<Record<string, string>>, deps: Session): Promise<PickedRepository[] | null> {
  const repositories = deps.codeHost().repositories;
  if (repositories === undefined) return null;
  return pickOrRefuse(held, repositories, deps);
}

async function pickOrRefuse(held: Readonly<Record<string, string>>, repositories: NonNullable<CodeHost["repositories"]>, deps: Session): Promise<PickedRepository[] | null> {
  try {
    return await pickRepositories(held, { cwd: deps.cwd, home: deps.home, repositories, prompts: deps.prompts, out: deps.say, isDirectory: deps.isDirectory, exists: deps.exists, readFile: deps.readFile, listDir: deps.listDir });
  } catch (error) {
    if (error instanceof PromptCancelled) throw new OnboardRefusal("onboard was stopped at the repositories, and its other steps did not run");
    throw error;
  }
}

/** The repositories a person names at a terminal, one per line, until an empty line. */
async function askRepositories(deps: Session): Promise<string[]> {
  deps.say.note("Name the repositories a worker can choose from: one checkout path per line, or name=path. An empty line finishes.");
  const repos: string[] = [];
  for (let line = (await deps.ask("Repository: ")).trim(); line !== ""; line = (await deps.ask("Repository: ")).trim()) repos.push(line);
  return repos;
}

/** The keys a conventions plugin sets: the plugin, and the plan's file pattern with the planner and writer runs its contract provides (A11-137). */
function conventionKeys(plugin: string, contract: Contract | null): Record<string, unknown> {
  const planner = contract?.provides.planner;
  const writer = contract?.provides.writer;
  return {
    plugins: [plugin],
    ...(planner === undefined ? {} : {
      plan: "-plan-[^/]*\\.md$",
      planner: { run: `Run the ${planner.skill} skill with this request: unattended: plan {keys} into {dir}` },
    }),
    ...(writer === undefined ? {} : { writer: { run: `Run the ${writer.skill} skill for this request: {request}. Write each draft under {dir}/drafts.` } }),
  };
}

/** The contract the plugin declares in its installed manifest, or null when it declares none this reads; a malformed one is said, and not used. */
function contractOf(installPath: string, deps: Session): Contract | null {
  const read = readPluginContract(installPath, { read: deps.readFile });
  if (read.kind === "found") return read.contract;
  if (read.kind === "malformed") deps.say.failed("The conventions plugin's skills are not set", `its declared contract is malformed: ${read.why}`);
  return null;
}

/** Says the conventions plugin's install: ready when it loads for a worker's session, else the last thing it said (what went wrong and what to run) as the fix. */
function sayConventions(plugin: string, step: ConventionsStep, say: OnboardOutput): void {
  if (step.installPath === null) say.failed(`The conventions plugin ${plugin} is not installed`, step.lines.at(-1) ?? "");
  else say.done(`Conventions plugin ready: ${plugin}`, ...step.lines);
}

/** The conventions plugin's install, as onboard runs it: from its repository, for every session, and read back (`plugin-install.ts`). */
function installPlugin(conventions: NonNullable<Profile["conventions"]>, deps: Session): ConventionsStep {
  return installConventions({ plugin: conventions.plugin, repo: conventions.marketplace }, {
    run: deps.run,
    stateOf: stateOfRecord(deps.home, { read: deps.readFile, exists: deps.exists, record: join(deps.home, ".claude", "plugins", "installed_plugins.json") }),
  }, deps.ghAs({}));
}

/**
 * Install the browsers `ticket:capture` drives, as the person who runs onboard, without root, and check that both builds start. The system libraries are
 * installed only when this process is root or `sudo -n` works; otherwise the command is said, as the other steps say theirs, and onboard goes on (A11-151).
 * @returns whether both builds start, which is what sets `tickets.capture`.
 */
function setUpChromium(deps: Session): boolean {
  const notes: string[] = [];
  const browsers = deps.run("node", [PLAYWRIGHT_CLI, "install", "chromium"]);
  if (browsers.status !== 0) notes.push(`the Chromium browsers did not install: ${firstLine(browsers)}`);
  let report = deps.chromium();
  if (lacksLibraries(report) && mayInstallLibraries(deps)) {
    notes.push(...installLibraries(deps));
    report = deps.chromium();
  }
  const problems = chromiumProblems(report);
  if (problems.length > 0) deps.say.failed("Browsers for page captures are not ready", [...notes, ...problems].join("\n"));
  else {
    deps.say.done("Browsers for page captures installed");
    // The browsers start, so the machine can capture; an install that said otherwise is still worth reading.
    if (notes.length > 0) deps.say.warning("Installing the browsers reported a problem", notes.join("\n"));
  }
  return problems.length === 0;
}

const mayInstallLibraries = (deps: Session): boolean => deps.isRoot() || deps.run("sudo", ["-n", "true"]).status === 0;

/** Installs the browsers' system libraries for `deps`, as root or through `sudo -n`. @returns the note of an install that failed, if it did */
function installLibraries(deps: Session): string[] {
  const libraries = deps.isRoot()
    ? deps.run("node", [PLAYWRIGHT_CLI, "install-deps", "chromium"])
    : deps.run("sudo", ["-n", "node", PLAYWRIGHT_CLI, "install-deps", "chromium"]);
  return libraries.status === 0 ? [] : [`the Chromium libraries did not install: ${firstLine(libraries)}`];
}

/**
 * herdr, the first step (A11-223): when it is not on PATH, install the version this release pins, and say so in one line. It runs before the profile, the clones, the plugin steps and every write, since
 * the terminal, the integrations and the services all call herdr. A herdr at another version is left alone: replacing it ends live panes, so doctor warns and a person applies the pinned step.
 */
async function ensureHerdr(deps: Session): Promise<void> {
  if (deps.which("herdr") !== null) return;
  // A herdr already in the install dir, which PATH does not reach, is not replaced (it may be newer, or running): its directory is put on PATH instead.
  const there = join(herdrInstallDir(deps.env, deps.home), "herdr");
  const installed = deps.exists(there) ? { path: there, version: null } : await installOrRefuse(deps);
  const dir = dirname(installed.path);
  const onPath = (deps.env.PATH ?? "").split(delimiter).includes(dir);
  if (!onPath) deps.putOnPath(dir);
  if (deps.which("herdr") === null) refuseWithoutHerdr(`${installed.path} is there, but \`herdr\` is still not found on PATH`, NOTHING_YET, deps);
  if (installed.version !== null) deps.say.done(`Installed herdr v${installed.version}`, `at ${installed.path}`);
  if (!onPath) deps.say.note(pathNote(dir));
}

/** Install the pinned herdr, or stop onboard with the reason and the hand command. A failure that is not a refusal is a bug, and is not dressed as one. */
async function installOrRefuse(deps: Session): Promise<{ path: string; version: string }> {
  try {
    return await deps.installHerdr();
  } catch (err) {
    if (!(err instanceof HerdrInstallRefusal)) throw err;
    return refuseWithoutHerdr(err.message, NOTHING_YET, deps);
  }
}

/**
 * Install herdr's `claude`, `codex` and `opencode` integrations (A11-184), on every machine from the first run, whatever the profile or flags (`--no-terminal` does not skip them): they are how herdr knows each
 * agent's state and resumes its session, and the board reads agent status from herdr. One line each. A failure is said with its reason and the command to run, and does not fail onboard: `doctor`
 * fails the row until it is installed, as it does for onboard's other optional steps.
 */
function setUpHerdrIntegrations(deps: Session): void {
  const results = HERDR_INTEGRATIONS.map((name) => ({ name, ...installIntegration(name, deps) }));
  const working = results.filter(({ failure }) => failure === null);
  if (working.length > 0) deps.say.done(`herdr knows ${joinWords(working.map(({ name }) => INTEGRATION_WORDS[name]))}`, ...working.map(({ done }) => done));
  for (const { name, failure } of results) if (failure !== null) deps.say.failed(`herdr does not know ${INTEGRATION_WORDS[name]} yet`, failure);
}

/** What installing one integration did: the sentence for `--verbose` when it installed, or why it did not and the command to run. */
function installIntegration(name: HerdrIntegration, deps: Session): Readonly<{ done: string; failure: string | null }> {
  const command = integrationInstallCommand(name);
  if (deps.which("herdr") === null) return { done: "", failure: `herdr is not on PATH. Run \`agent-org onboard\`, which installs herdr ${TOOL_HERDR_VERSION}, then run \`${command}\`.` };
  const result = deps.run("herdr", ["integration", "install", name]);
  return result.status === 0 ? { done: `installed herdr's ${name} integration`, failure: null } : { done: "", failure: `${firstLine(result)}. Run \`${command}\`.` };
}

/**
 * Install bun and herdr web ui when they are missing. @returns whether the terminal service can run. A step that fails is said, with why,
 * and answers false: the web terminal is a convenience, and an install without it still runs tickets.
 */
async function setUpTerminal(deps: Session): Promise<boolean> {
  try {
    deps.say.done("Worker terminal installed", ...await installTerminal(deps));
    return true;
  } catch (err) {
    deps.say.failed("Worker terminal not set up", `${(err as Error).message}. The board shows no terminal link until it is; fix that, then run \`agent-org onboard\` again.`);
    return false;
  }
}

/** Installs what is missing of bun and the web terminal's plugin through `deps`. @returns what it installed, for `--verbose` */
async function installTerminal(deps: Session): Promise<string[]> {
  const bun = await deps.ensureBun();
  const ofBun = bun.installed ? [`installed bun at ${bun.path}, for the web terminal`] : [];
  if (pluginRoot(deps.herdrPlugins()) !== null) return ofBun;
  return [...ofBun, installWebTerminal(bun.path, deps)];
}

function installWebTerminal(bunPath: string, deps: Session): string {
  const bunDir = bunPath.slice(0, bunPath.lastIndexOf("/"));
  // At the newest RELEASE tag, never the default branch (A11-184): an install with no `--ref` pinned a commit of it, which nothing then moved. A tag that cannot be read fails this step.
  const tag = deps.newestPluginTag(TERMINAL_PLUGIN);
  const command = `herdr plugin install ${TERMINAL_PLUGIN} --ref ${tag} --yes`;
  // The plugin's build runs `bun install`, so bun's directory leads the PATH it runs with.
  const installed = deps.run("herdr", ["plugin", "install", TERMINAL_PLUGIN, "--ref", tag, "--yes"], { PATH: `${bunDir}:${deps.env.PATH ?? "/usr/bin:/bin"}` });
  if (installed.status !== 0) throw new OnboardRefusal(`\`${command}\` failed: ${firstLine(installed)}`);
  if (pluginRoot(deps.herdrPlugins()) === null) throw new OnboardRefusal(`herdr installed ${TERMINAL_PLUGIN}, but its plugins.json does not list it`);
  return `installed the herdr plugin ${TERMINAL_PLUGIN} ${tag}, the web terminal`;
}

/**
 * The host file's clones, for the picker to pre-tick and keep. A host file that is absent holds none; one that exists and cannot be read, is not JSON or is not an object is REFUSED by name, as `currentHost`
 * refuses it, before the person is asked anything: an unreadable file is not an empty one.
 */
function heldClones(hostFile: string, deps: Session): Record<string, string> {
  if (!deps.exists(hostFile)) return {};
  const clones = parseHostText(hostFile, textOrRefuse(hostFile, deps)).clones;
  return Object.fromEntries(Object.entries(isObject(clones) ? clones : {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

function textOrRefuse(hostFile: string, deps: Session): string {
  try {
    return deps.readFile(hostFile);
  } catch (error) {
    throw new OnboardRefusal(`${hostFile} cannot be read (${(error as Error).message}), so onboard will not write over it. Fix its permissions, then run onboard again.`);
  }
}

/** The host file's text as an object. REFUSES text that is not JSON or not an object, by name, so onboard never writes over it. */
function parseHostText(path: string, text: string): Record<string, unknown> {
  const parsed = jsonOrRefuse(path, text);
  if (!isObject(parsed)) throw new OnboardRefusal(`${path} does not hold a JSON object`);
  return parsed;
}

function jsonOrRefuse(path: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new OnboardRefusal(`${path} is not valid JSON, so onboard will not write over it. Fix or move it, then run onboard again.`);
  }
}

/**
 * The profile to set up from: read when its file is there, else asked for at a terminal and written there (mode 600), else refused by name. The questions
 * are asked of the repositories `--repo` names, or asked for when none was given.
 */
async function profileFor(options: OnboardOptions, held: Readonly<Record<string, string>>, deps: Session): Promise<Profile> {
  const path = profilePathOf(options.profile ?? "", deps.env, deps.home);
  if (deps.exists(path)) {
    try {
      return parseProfile(deps.readFile(path), deps.catalog());
    } catch (err) {
      if (err instanceof ProfileRefusal) throw new OnboardRefusal(`${path}: ${err.message}`);
      throw err;
    }
  }
  if (!deps.interactive) {
    throw new OnboardRefusal(`there is no profile at ${path}. A profile is the answers onboard asks, saved as JSON with no secret in it; run \`agent-org onboard --profile ${options.profile}\` at a terminal to answer them and write it there, or copy one from another machine to ${path}.`);
  }
  const profile = await askProfile({ ask: deps.ask }, await profileRepos(options, held, deps), deps.catalog());
  deps.writeFile(path, profileText(profile));
  deps.say.done(`Answers saved to ${inHome(path, deps.home)}: copy it to set up another machine; it holds no secret`);
  return profile;
}

/** What the profile records of the repositories: `--repo`'s, else those picked from the folder and the code host (each with its repository, so a copy of the profile clones them), else those named by path. */
async function profileRepos(options: OnboardOptions, held: Readonly<Record<string, string>>, deps: Session): Promise<ProfileRepo[]> {
  const byPath = (repos: readonly string[]): ProfileRepo[] => repos.map((text) => parseRepo(text, deps)).map(([name, path]) => ({ name, path }));
  if (options.repos.length > 0) return byPath(options.repos);
  const picked = await pickedRepositories(held, deps);
  if (picked !== null) return picked.map(({ name, path, fullName }) => ({ name, remote: fullName, path: inHome(path, deps.home) }));
  return byPath(await askRepositories(deps));
}

/** The host file's text, or null when it does not exist. */
function readHostText(path: string, deps: Session): string | null {
  try {
    return deps.readFile(path);
  } catch {
    return null;
  }
}

/**
 * The host file as an object, moved to the one shape first: an old key is moved into its provider block with a backup beside the file, exactly as
 * `doctor --fix` moves it. A file that would read differently after the move is refused, and nothing is written.
 */
async function currentHost(path: string, deps: Session): Promise<Record<string, unknown>> {
  const text = readHostText(path, deps);
  if (text === null) return {};
  const parsed = parseHostText(path, text);
  const fix = await planHostFix(text, deps.catalog());
  if (fix.kind === "refused") throw new OnboardRefusal(`${path}: ${fix.reason}`);
  if (fix.kind === "nothing") return parsed;
  const backup = writeHostFix(path, text, fix.text, 0o600, deps.now(), (file, body) => deps.writeFile(file, String(body)));
  deps.say.done(`Old settings in ${inHome(path, deps.home)} moved into its provider blocks (the old file is kept at ${inHome(backup, deps.home)})`, ...describeMoves(fix.moves));
  return JSON.parse(fix.text) as Record<string, unknown>;
}

/** A readline whose output can be muted, so what is typed after the question is not echoed. */
async function askHidden(question: string): Promise<string> {
  let muted = false;
  const output = new Writable({ write(chunk, _encoding, done) { if (!muted) process.stdout.write(chunk); done(); } });
  const lines = createInterface({ input: process.stdin, output, terminal: true });
  try {
    return await questionThenMute(lines, question, () => { muted = true; });
  } finally {
    process.stdout.write("\n");
    lines.close();
  }
}

/** Asks `question` on `lines`, then calls `mute`: the question is echoed, and what is typed after it is not. */
function questionThenMute(lines: Interface, question: string, mute: () => void): Promise<string> {
  const answer = lines.question(question);
  mute();
  return answer;
}

async function ask(question: string): Promise<string> {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await lines.question(question);
  } finally {
    lines.close();
  }
}

/** The first executable called `name` on PATH, or null. */
const whichOn = (name: string, env: Env): string | null => (env.PATH ?? "").split(delimiter).filter((dir) => dir !== "")
  .map((dir) => join(dir, name)).find((path) => existsSync(path)) ?? null;

if (import.meta.url === pathToFileURL(process.argv[1] ? realpathSync(process.argv[1]) : "").href) {
  try {
    await onboardFromCommandLine();
  } catch (err) {
    console.error(`agent-org onboard: ${(err as Error).message}`);
    process.exitCode = 2;
  }
}
