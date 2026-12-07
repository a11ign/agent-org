// no-token: none -- every check's reading is injected: no `node`, PATH, Keychain, service manager or port is asked
import type { HealthFigures } from "../ticket-mode/health-figures.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpDirForFile } from "../lib/tmp-fixture.ts";
import { runPlugin } from "../plugins/cli.ts";
import { defaultCatalog } from "../plugins/registry.ts";
import { TAILSCALE_OPT_IN_ENV } from "../plugins/real-seams.ts";
import { defaultDoctorDeps, diagnose, report, type Check, type DoctorDeps } from "./doctor.ts";
import { repairAll, type RepairContext, type RepairSeams } from "./doctor-repair.ts";
import { noReviewerMemory, reviewerMemoryPath, writeReviewerMemory } from "../ticket-mode/reviewer-port.ts";
import { type Flake, flakesPath, recordFlakes } from "../ticket-mode/flakes.ts";
import type { ChromiumReport } from "./chromium.ts";
import { fakeAgentOrgPlugins } from "../plugins/fakes/doctor-seam.ts";
import { realExecAsync } from "../plugins/active.ts";
import { loadEnabled } from "../plugins/loader.ts";
import type { Catalog, CatalogPlugin, ReviewerHelpers } from "../plugins/manifest.ts";
import { gateHelpers } from "../plugins/reviewing-gate.ts";
import type { ContractRow } from "../ticket-mode/plugin-contract.ts";
import type { PluginContract, PluginState } from "../ticket-mode/plugins.ts";
import type { StatusFile, UpdateStatus } from "./update-safety.ts";
import type { HerdrPlace } from "./herdr-place.ts";
import type { RunVersion } from "../ticket-mode/queue/queue-pins.ts";
import { createTailscale, freshState, type TailscaleState } from "../../plugins/tailscale/stub.ts";
import type { HerdrStatusFile } from "./herdr-upkeep.ts";
import type { ShellReading } from "./shell-command.ts";
import type { ServiceName, ServiceState } from "./service.ts";

const NOW = Date.parse("2026-10-18T10:00:00.000Z");
/** Where a herdr server runs on a host that has moved it (A11-169): its own service. */
const UNIT_PLACE: HerdrPlace = { kind: "unit", where: "/user.slice/agent-org-herdr.service" };
const HOUR = 3600e3;
const TERMINAL = "http://127.0.0.1:7318/?ws={workspace}&pane={pane}&view=terminal";
// The provider blocks (A11-144): the tracker and the exposure named, each with its own settings, so no alias is read.
const HOST = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { providers: { tracker: { provider: "linear", key: { keychain: "agent-org-linear" }, ticketLabel: "Ticket mode" },
  exposure: { provider: "local", port: 4800, uiPort: 4801, terminal: TERMINAL } } } });
/** The same host file with a `primary` project, which is the host that installs the `gh` wrapper. */
const HOST_WITH_PROJECT = JSON.stringify({ ...JSON.parse(HOST), primary: "p", projects: [] });
const MCP_LIST = "Checking MCP server health…\n\nbookctx: http://127.0.0.1:8421/mcp (HTTP) - ✔ Connected\nlinear: https://mcp.linear.app/mcp (HTTP) - ✔ Connected\n";
const KEY = "lin_api_SECRETSECRETSECRET";
/** The `agent-org` command the doctor tests find on PATH: a file whose copy is the installed tool (A11-285). */
const SHIM = "/home/me/.local/bin/agent-org";
const GH_LISTING = "gh stack  github/gh-stack  v0.2.1\n";
/** The repositories the organisation lists to the merge flow row (A11-274): the one the doctor tests' clone names. */
const ORGANISATION = ["a11ign/nbl-ui-netbox"];
type Answer = { status: number | null; stdout: string; stderr: string };
/** The GitHub CLI as the doctor tests see it: the extension is `listing`, and a repository's stacks answer `stacks` (a function of the repository). */
const ghFake = (listing = GH_LISTING, stacks: (repo: string) => Answer = () => ({ status: 0, stdout: "[]", stderr: "" }), mergeFlow: MergeFlow = () => ({ autoMerge: true, workflow: true })) =>
  (args: readonly string[]): Answer => {
    if (args[0] === "extension") return { status: 0, stdout: listing, stderr: "" };
    if (args[1] === "graphql") return mergeFlowAnswer(args, mergeFlow);
    return stacks(args[1].split("/").slice(1, 3).join("/"));
  };

type MergeFlow = (repo: string) => { autoMerge: boolean; workflow: boolean } | null;

/** A11-291, A11-274: the merge flow's one read, of the organisation `args` names: the setting, the default branch, the arm workflow's file and, with it, the merge queue ruleset requiring `gate`, each as `mergeFlow` says. */
function mergeFlowAnswer(args: readonly string[], mergeFlow: MergeFlow): Answer {
  const owner = /organization\(login: "([^"]+)"\)/.exec(args.find((arg) => arg.startsWith("query=")) ?? "")?.[1];
  const nodes = ORGANISATION.filter((repo) => repo.startsWith(`${owner}/`)).map((repo) => {
    const flow = mergeFlow(repo);
    return flow === null ? { name: repo.split("/")[1] } : { name: repo.split("/")[1], isArchived: false, autoMergeAllowed: flow.autoMerge, isPrivate: false, defaultBranchRef: { name: "main" }, object: flow.workflow ? { __typename: "Blob" } : null, bot: null,
      rulesets: { nodes: flow.workflow ? [{ enforcement: "ACTIVE", rules: { nodes: [{ type: "MERGE_QUEUE" }, { type: "REQUIRED_STATUS_CHECKS", parameters: { requiredStatusChecks: [{ context: "gate" }] } }] } }] : [] } };
  });
  return { status: 0, stdout: JSON.stringify({ data: { organization: { repositories: { pageInfo: { hasNextPage: false }, nodes } } } }), stderr: "" };
}

/** The reviewer's helpers as a doctor test sees them: the gate loads (or refuses with `refusal`), and no module is read. */
const gateLoads = (refusal: string | null = null): ReviewerHelpers => ({ ...gateHelpers(), loadGate: async () => undefined, gateRefusal: () => refusal });

/** `herdr integration status` as herdr 0.9.3 prints it (A11-184): claude, codex and opencode current, the others not installed. The opencode line is the one measured on the box 2026-12-06. */
const INTEGRATIONS = "pi: not installed (/h/.pi/agent/extensions/herdr-agent-state.ts)\nclaude: current (v10) (/h/.claude/hooks/herdr-agent-state.sh)\ncodex: current (v8) (/h/.codex/herdr-agent-state.sh)\nopencode: current (v13) (/h/.config/opencode/plugins/herdr-agent-state.js)\ncopilot: not installed (/h/.copilot/hooks/herdr-agent-state.sh)\n";
const integrationsSaying = (stdout: string): DoctorDeps["herdrIntegrations"] => () => ({ status: 0, stdout, stderr: "" });

/** A Codex home that trusts the clone `HOST` names (A11-221: the atomic reviewer's doctor reads Codex's config), so no test reads the machine's own ~/.codex. */
const CODEX_HOME = tmpDirForFile("doctor-codex-");
writeFileSync(join(CODEX_HOME, "config.toml"), '[projects."/src/netbox"]\ntrust_level = "trusted"\n');

/** Linear as the tracker's `ticket label` row asks it (A11-500): the workspace's one team, FAKE, whose labels are `labels`. Nothing reaches the network. */
const linearLabels = (labels: readonly string[] = ["Ticket mode"]): typeof fetch => async (_url, init) => {
  const { query } = JSON.parse(String(init?.body)) as { query: string };
  const data = query.includes("issueLabels") ? { issueLabels: { nodes: labels.map((name) => ({ name, isGroup: false })) } } : { teams: { nodes: [{ id: "t1", key: "FAKE" }] } };
  return new Response(JSON.stringify({ data }), { status: 200 });
};

const byName = (checks: Awaited<ReturnType<typeof diagnose>>) => Object.fromEntries(checks.map((check) => [check.name, check]));

/** Both Chromium builds start: the default the doctor tests read. */
const BROWSERS_READY: ChromiumReport = {
  builds: [{ build: "chromium", binary: "/cache/chromium-1243/chrome", missing: [] }, { build: "chromium-headless-shell", binary: "/cache/shell/chrome-headless-shell", missing: [] }],
  unchecked: null,
};

test("doctor hands the plugins its own execAsync, not a wrapped synchronous exec, so a plugin check run on the board thread does not hold its loop (A11-376)", async () => {
  const handed: unknown[] = [];
  const execAsync: NonNullable<DoctorDeps["execAsync"]> = async () => ({ status: 0, stdout: "", stderr: "" });
  const seam = fakeAgentOrgPlugins();
  await diagnose(deps({ execAsync, agentOrgPlugins: { ...seam, load: (providers, catalog, pluginDeps, blocks) => { handed.push(pluginDeps.execAsync); return seam.load(providers, catalog, pluginDeps, blocks); } } }));
  assert.ok(handed.length > 0, "the doctor loaded the plugins");
  assert.ok(handed.every((given) => given === execAsync), "every load was handed the doctor's execAsync");
});

test("the doctor's real deps run a plugin's programs without holding the event loop (A11-376)", () => {
  const real = defaultDoctorDeps();
  assert.equal(real.execAsync, realExecAsync);
});

test("doctor checks each Chromium build, and fails the one that lacks libraries with the install command", async () => {
  const lacking: ChromiumReport = { builds: [BROWSERS_READY.builds[0], { build: "chromium-headless-shell", binary: "/cache/shell", missing: ["libatk-1.0.so.0", "libcups.so.2"] }], unchecked: null };
  const checks = byName(await diagnose(deps({ chromium: () => lacking })));
  assert.equal(checks.chromium.ok, true);
  assert.equal(checks["chromium headless shell"].ok, false);
  assert.match(checks["chromium headless shell"].detail, /libatk-1\.0\.so\.0, libcups\.so\.2/);
  assert.match(checks["chromium headless shell"].fix ?? "", /install-deps chromium/, "the fix is the install command, not a bare sentence");
});

test("doctor fails a Chromium build with no binary by the browser install, which the person runs without root", async () => {
  const missing: ChromiumReport = { builds: [{ build: "chromium", binary: null, missing: [] }, BROWSERS_READY.builds[1]], unchecked: null };
  const check = byName(await diagnose(deps({ chromium: () => missing })))["chromium"];
  assert.equal(check.ok, false);
  assert.equal(check.detail, "no browser is installed");
  assert.match(check.fix ?? "", /node .*playwright-core\/cli\.js install chromium/);
  assert.doesNotMatch(check.fix ?? "", /sudo/, "the browser install needs no root");
});

test("doctor passes both Chromium builds when they start", async () => {
  const checks = byName(await diagnose(deps()));
  assert.equal(checks.chromium.ok, true);
  assert.equal(checks["chromium headless shell"].ok, true);
});

/** A host file as an install from before A11-144 wrote it: each concern's loose keys, no provider block. */
const OLD_HOST = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { port: 4800, uiPort: 4801, linearKey: { keychain: "agent-org-linear" }, terminal: TERMINAL } });

test("A11-144: a host file that still reads an old key fails one row per key, each naming its place and `doctor --fix`, and the rest stays as it was", async () => {
  const checks = byName(await diagnose(deps({ readFile: () => OLD_HOST })));
  assert.deepEqual(checks["alias tickets.linearKey"], {
    name: "alias tickets.linearKey", ok: false, detail: "tickets.linearKey is read as an alias; its place is tickets.providers.tracker.key", fix: "agent-org doctor --fix",
  });
  assert.match(checks["alias tickets.port"].detail, /its place is tickets\.providers\.exposure\.port$/);
  assert.match(checks["alias tickets.terminal"].detail, /its place is tickets\.providers\.exposure\.terminal$/);
  assert.equal(checks["tracker key"].ok, true, "the tracker's key still reads through its alias");
  assert.equal(checks["ticket label"].ok, false, "A11-500: a host file from before A11-476 names no ticket label, so `file_ticket` refuses every ticket");
  assert.match(checks["tracker (linear)"].detail, /^from aliases \(tickets\.linearKey\)/);
});

test("A11-144: a provider row says where its settings came from, and a block a host file leaves out takes its default, which doctor says", async () => {
  const checks = byName(await diagnose(deps({ readFile: () => JSON.stringify({ clones: { netbox: "/src/netbox" } }) })));
  assert.match(checks["tracker (linear)"].detail, /^no block: the default, linear, with the Keychain service agent-org-linear, applies/);
  assert.match(checks["exposure (local)"].detail, /^no block: the default, local, on loopback with ports 4747 and 4748, applies/);
  assert.match(checks["publisher (none)"].detail, /no block: the default, none, which publishes nothing, applies/);
  assert.deepEqual(Object.keys(checks).filter((name) => name.startsWith("alias ")), [], "no old key is read, so no alias row");
});

// A11-145, A11-161: Codex, which the atomic reviewer runs on, is on the path and logged in. The reviewer plugin's checks run `which codex` and `codex login status` through the exec seam.
test("A11-145: doctor checks Codex under the atomic reviewer: on the path, and logged in; no reviewer checks nothing of it", async () => {
  const atomic = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { providers: { reviewer: { provider: "atomic" } } } });
  const loggedIn = byName(await diagnose(deps({ readFile: () => atomic })));
  assert.deepEqual([loggedIn.codex.ok, loggedIn.codex.detail], [true, "/home/me/.local/bin/codex, logged in"]);
  const missing = byName(await diagnose(deps({ readFile: () => atomic, exec: execOf({ codex: null }) })));
  assert.equal(missing.codex.ok, false);
  assert.equal(missing.codex.detail, "`codex` is not on PATH, so the atomic reviewer cannot run");
  assert.equal(missing["reviewer (atomic)"].ok, false);
  const notIn = byName(await diagnose(deps({ readFile: () => atomic, exec: execOf({ codexStatus: 1 }) })));
  assert.equal(notIn.codex.detail, "Codex is not logged in");
  assert.equal(notIn.codex.fix, "run `codex login`, then `agent-org doctor` again");
  const asked: string[] = [];
  const base = execOf();
  const none = byName(await diagnose(deps({ exec: (file, args, options) => { if (file === "codex" || file === "which") asked.push(file); return base(file, args, options); } })));
  assert.equal(none.codex, undefined);
  assert.deepEqual(asked, [], "no reviewer, so Codex is not asked for");
});

test("A11-144: an atomic reviewer fails when its gate does not load, and the row says so with the gate's check; no reviewer asks the gate nothing", async () => {
  const atomic = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { providers: { reviewer: { provider: "atomic" } } } });
  const refused = byName(await diagnose(deps({ readFile: () => atomic, reviewing: gateLoads("the gate's modules do not load") })));
  assert.equal(refused["reviewer gate"].ok, false);
  assert.equal(refused["reviewer (atomic)"].ok, false);
  assert.equal(refused["reviewer (atomic)"].detail, "from tickets.providers.reviewer: the gate's modules do not load");
  const loads = byName(await diagnose(deps({ readFile: () => atomic })));
  assert.equal(loads["reviewer (atomic)"].ok, true);
  let asked = false;
  const none = byName(await diagnose(deps({ reviewing: { ...gateLoads(), loadGate: async () => { asked = true; } } })));
  assert.equal(none["reviewer (none)"].ok, true);
  assert.equal(asked, false, "no reviewer, so no gate is loaded");
});

test("A11-144: a code host that names stack false is not asked for the gh stack extension", async () => {
  const withoutStack = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { providers: { codeHost: { provider: "github", stack: false } } } });
  const checks = byName(await diagnose(deps({ readFile: () => withoutStack })));
  assert.equal(Object.keys(checks).some((name) => name === "gh stack" || name === "stacked pull requests"), false);
  assert.equal(checks["code host (github)"].ok, true);
});

test("A11-144: a provider row fails when a check it summarises fails, with that check's fix", async () => {
  const terminalDown = byName(await diagnose(deps({ healthy: async () => false })));
  assert.equal(terminalDown["tracker (linear)"].ok, true);
  assert.equal(terminalDown["exposure (local)"].ok, false);
  assert.equal(terminalDown["exposure (local)"].fix, terminalDown["terminal answering"].fix);
});

test("doctor passes every check on a working install, and never prints the key", async () => {
  const checks = await diagnose(deps());
  assert.deepEqual(checks.map(({ name, ok }) => [name, ok]), [
    ["node", true], ["pnpm", true], ["launcher", true], ["agent-org command", true], ["host file", true], ["herdr", true], ["herdr claude integration", true], ["herdr codex integration", true], ["herdr opencode integration", true], ["herdr version", true], ["ticket writer", true], ["instance service", true],
    ["instance answering", true], ["herdr service", true], ["herdr scope", true], ["ui service", true], ["ui answering", true], ["ui build", true], ["terminal address", true], ["terminal service", true],
    ["terminal answering", true], ["tracker key", true], ["linear mcp", true], ["linear calls", true], ["ticket label", true], ["tracker (linear)", true], ["gh wrapper", true], ["gh stack", true], ["code host (github)", true],
    ["publisher (none)", true], ["reviewer (none)", true], ["local ports", true], ["local terminal", true], ["exposure (local)", true], ["messaging (none)", true], ["pairing", true],
    ["auto-update service", true], ["watchdog service", true], ["update lag", true], ["flaky tests", true], ["chromium", true], ["chromium headless shell", true],
  ]);
  assert.ok(!report(checks).includes(KEY));
  assert.match(report(checks), /ok {4}ui answering: http:\/\/127\.0\.0\.1:4801 answers/);
});

test("doctor's pairing check says how to pair a new device for the board and for the terminal, and always passes", async () => {
  const pairing = byName(await diagnose(deps({ which: () => null, serviceState: () => "not-registered" }))).pairing;
  assert.equal(pairing.ok, true);
  assert.match(pairing.detail, /agent-org ticket:pair`/);
  assert.match(pairing.detail, /agent-org ticket:pair --terminal`/);
});

test("doctor reports a missing Node, and one older than 24, as failures with the fix", async () => {
  const missing = byName(await diagnose(deps({ nodeVersion: () => null })));
  assert.equal(missing.node.ok, false);
  assert.match(missing.node.fix ?? "", /install Node 24 or newer/);
  const old = byName(await diagnose(deps({ nodeVersion: () => "v22.11.0" })));
  assert.equal(old.node.ok, false);
  assert.equal(old.node.detail, "v22.11.0 is older than 24");
});

test("doctor names the fix for a missing launcher, herdr, host file and service", async () => {
  const checks = byName(await diagnose(deps({
    which: () => null, readFile: () => { throw new Error("ENOENT"); }, serviceState: () => "not-registered",
  })));
  assert.match(checks.launcher.fix ?? "", /export PATH="\$HOME\/\.local\/bin:\$PATH"/);
  assert.equal(checks.herdr.ok, false);
  assert.match(checks["host file"].fix ?? "", /agent-org onboard/);
  assert.equal(checks["tracker key"], undefined, "a host file that does not read names no tracker, so no tracker plugin's check runs: the host file's row is the failure");
  assert.equal(checks["instance service"].fix, "run `agent-org start instance`");
  assert.equal(checks["ui service"].fix, "run `agent-org start ui`");
  assert.equal(checks["instance answering"].ok, false);
});

test("doctor tells a key it cannot read, and names the keychain command to store it", async () => {
  const checks = byName(await diagnose(deps({ exec: execOf({ key: null }) })));
  assert.equal(checks["tracker key"].fix, "security add-generic-password -a \"$USER\" -s agent-org-linear -w");
});

test("A11-159: a key the plugin cannot read is one failing row with the key's own fix, the tracker's row says the same, and no second row repeats it as a plugin refusal", async () => {
  const checks = byName(await diagnose(deps({ exec: execOf({ key: null }) })));
  assert.equal(checks["plugin linear"], undefined, "the plugin's own check says why create threw");
  assert.equal(checks["tracker key"].fix, "security add-generic-password -a \"$USER\" -s agent-org-linear -w");
  assert.equal(checks["tracker (linear)"].ok, false);
  assert.equal(checks["tracker (linear)"].fix, checks["tracker key"].fix);
  assert.equal(checks["linear mcp"].ok, true, "the MCP is still checked");
});

test("A11-159: a plugin whose create threw for a reason its own checks do not find is still a failing row, naming it", async () => {
  const catalog = fakeAgentOrgPlugins().catalog();
  const linear = catalog.plugins.find(({ name }) => name === "linear")!;
  const module = { create: () => ({}), doctorChecks: () => [{ name: "tracker key", ok: true, detail: "readable", fix: null }], onboardSteps: [] };
  const plugins = fakeAgentOrgPlugins({ load: async () => ({ loaded: [], unbuilt: [{ plugin: linear, module }], refusals: [{ plugin: "linear", concern: "tracker" as const, why: "create broke" }] }) });
  const checks = byName(await diagnose(deps({ agentOrgPlugins: plugins })));
  assertRow(checks, "plugin linear", { ok: false, detail: "create broke" });
  assert.equal(checks["tracker key"].ok, true);
  assert.equal(checks["tracker (linear)"].ok, false);
});

test("doctor tells a running service that does not answer, and names the log to read", async () => {
  const checks = byName(await diagnose(deps({ answers: async (port) => port !== 4800 })));
  assert.equal(checks["instance service"].ok, true);
  assert.equal(checks["instance answering"].ok, false);
  assert.equal(checks["ui answering"].ok, true);
  assert.match(report(Object.values(checks)), /FAIL {2}instance answering: nothing answers on http:\/\/127\.0\.0\.1:4800\n {6}fix: read the service's log/);
});

test("doctor fails a key file other users can read, and names the chmod", async () => {
  const host = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { linearKey: { path: "/home/me/.agent-org/linear.key" } } });
  const checks = byName(await diagnose(deps({ readFile: () => host, mode: () => 0o644 })));
  assert.equal(checks["tracker key"].ok, false);
  assert.equal(checks["tracker key"].fix, "chmod 600 /home/me/.agent-org/linear.key");
});

test("doctor asks each service's state by its own name, and a running instance answers", async () => {
  const asked: string[] = [];
  const checks = byName(await diagnose(deps({
    serviceState: (name) => { asked.push(name); return name === "instance" ? "running" : "not-registered"; },
  })));
  assert.deepEqual(asked, ["instance", "ui", "terminal", "herdr", "auto-update", "watchdog"]);
  assert.equal(checks["instance service"].ok, true);
  assert.equal(checks["instance answering"].ok, true);
});

test("a stopped ui does not hide behind a running instance, and a ui started by hand still answers", async () => {
  const checks = byName(await diagnose(deps({ serviceState: (name) => (name === "instance" ? "running" : "not-registered") })));
  assert.equal(checks["ui service"].ok, false);
  assert.equal(checks["ui service"].fix, "stop the one started by hand, then run `agent-org start ui`, so it starts at login and restarts after a crash");
  assert.equal(checks["ui answering"].ok, true, "it answers on its port, started by hand, and saying nothing answers would be false");
});

test("the reverse: an unregistered instance does not hide behind a running ui", async () => {
  const checks = byName(await diagnose(deps({ serviceState: (name) => (name === "ui" ? "running" : "not-registered") })));
  assert.equal(checks["instance service"].ok, false);
  assert.equal(checks["ui service"].ok, true);
  assert.equal(checks["ui answering"].ok, true);
});

test("a service neither registered nor answering is told to start, and its port is still asked", async () => {
  const asked: number[] = [];
  const checks = byName(await diagnose(deps({ serviceState: () => "not-registered", answers: async (port) => { asked.push(port); return false; } })));
  assert.deepEqual(asked, [4800, 4801]);
  assert.equal(checks["instance service"].fix, "run `agent-org start instance`");
  assert.equal(checks["instance answering"].ok, false);
  assert.match(checks["instance answering"].detail, /nothing answers on http:\/\/127\.0\.0\.1:4800/);
});

test("doctor checks the pinned pnpm install and update run, names the runner, and never says to reinstall Node", async () => {
  const pnpmRow = async (reading: { version: string | null; via: "corepack beside node" | "corepack on PATH" | "npm exec" | null }) => byName(await diagnose(deps({ pnpmVersion: () => reading })))["pnpm"];
  const ran = await pnpmRow({ version: "10.34.5", via: "npm exec" });
  assert.deepEqual([ran.ok, ran.detail], [true, "10.34.5 through npm exec, which install and update use"]);
  const broken = await pnpmRow({ version: null, via: "npm exec" });
  assert.deepEqual([broken.ok, broken.detail, broken.fix], [false, "pnpm 10.34.5 cannot run through npm exec", "run `npm exec --yes pnpm@10.34.5 -- --version` to see why, or add corepack with `brew install corepack` or `npm install -g corepack`"]);
  const none = await pnpmRow({ version: null, via: null });
  assert.deepEqual([none.ok, none.fix], [false, "run `brew install corepack` or `npm install -g corepack`"]);
  assert.match(none.detail, /there is no corepack beside node or on PATH, and no npm/);
  for (const check of [broken, none]) assert.doesNotMatch(`${check.detail} ${check.fix}`, /[Rr]einstall/);
  assert.equal((await pnpmRow({ version: "12.4.2", via: "corepack on PATH" })).ok, false, "another version answering is not the pinned one");
});

// A11-67: a unit systemd refuses is a failure with systemd's reason, not a "stopped" service.
test("doctor reports a unit systemd loads as bad-setting, with the line it refused, and start as the fix", async () => {
  const reason = "systemd reads agent-org-instance.service as bad-setting: agent-org-instance.service:6: WorkingDirectory= path is not absolute";
  const checks = byName(await diagnose(deps({ unitProblem: (name) => (name === "instance" ? reason : null), serviceState: () => "stopped" })));
  assert.equal(checks["instance service"].ok, false);
  assert.equal(checks["instance service"].detail, reason);
  assert.equal(checks["instance service"].fix, "run `agent-org start instance`, which writes the unit again");
  assert.equal(checks["ui service"].ok, true);
});

// A11-66: the web terminal, as the board uses it.
test("doctor fails a missing tickets.terminal, a terminal not registered, and one that does not answer /api/health", async () => {
  const host = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { linearKey: { keychain: "agent-org-linear" } } });
  const checks = byName(await diagnose(deps({
    readFile: () => host, healthy: async () => false, serviceState: (name) => (name === "terminal" ? "not-registered" : "running"),
  })));
  assert.equal(checks["terminal address"].ok, false);
  assert.match(checks["terminal address"].fix ?? "", /agent-org onboard/);
  assert.equal(checks["terminal service"].ok, false);
  assert.match(checks["terminal service"].fix ?? "", /^run `agent-org start terminal`; if it refuses, run `agent-org onboard`/);
  assert.equal(checks["terminal answering"].ok, false);
  assert.match(checks["terminal answering"].detail, /http:\/\/127\.0\.0\.1:7318\/api\/health/);
});

test("doctor asks the health route on the port tickets.terminal names, and leaves a terminal served elsewhere to that machine", async () => {
  const at = (terminal: string) => JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { linearKey: { keychain: "agent-org-linear" }, terminal } });
  const asked: number[] = [];
  const own = byName(await diagnose(deps({ readFile: () => at("http://localhost:7400/?pane={pane}"), healthy: async (port) => { asked.push(port); return true; } })));
  assert.deepEqual(asked, [7400]);
  assert.equal(own["terminal answering"].ok, true);
  const elsewhere = await diagnose(deps({ readFile: () => at("https://agents.example.ts.net/?pane={pane}"), healthy: async () => false }));
  const names = elsewhere.map((check) => check.name);
  assert.ok(names.includes("terminal address") && !names.includes("terminal answering"));
  assert.equal(byName(elsewhere)["terminal address"].ok, true);
});

// A11-71: Linear's MCP, read from `claude mcp list`.
test("doctor checks claude mcp list shows linear connected", async () => {
  assert.equal(byName(await diagnose(deps()))["linear mcp"].ok, true);
  const absent = byName(await diagnose(deps({ exec: execOf({ mcp: "bookctx: http://x - ✔ Connected\n" }) })))["linear mcp"];
  assert.equal(absent.ok, false);
  assert.match(absent.fix ?? "", /agent-org onboard/);
  const failing = byName(await diagnose(deps({ exec: execOf({ mcp: "linear: https://mcp.linear.app/mcp (HTTP) - ✘ Failed to connect\n" }) })))["linear mcp"];
  assert.equal(failing.ok, false);
  assert.equal(byName(await diagnose(deps({ exec: execOf({ mcp: null }) })))["linear mcp"].ok, false);
});

// A11-90: how far behind the newest release the install is, and the herdr server's place in the instance's cgroup.
const RELEASES = ["v0.243.0", "v0.244.0", "v0.245.0", "v0.246.0", "v0.247.0", "v0.248.0"];
const status = (over: Partial<UpdateStatus> = {}): UpdateStatus => ({
  checkedAt: "2026-10-18T09:00:00.000Z", channel: "release", installed: "v0.243.0", latest: "v0.248.0", latestSince: "2026-10-17T08:00:00.000Z", ...over,
});
const present = (over: Partial<UpdateStatus> = {}): StatusFile => ({ kind: "status", status: status(over) });
const lagOf = async (over: Partial<DoctorDeps>) => byName(await diagnose(deps({ releaseTags: () => RELEASES, ...over })))["update lag"];

function deps(over: Partial<DoctorDeps> = {}): DoctorDeps {
  return withoutCallsCount({
    env: { AGENT_ORG_HOST: "/home/me/.agent-org/host.json", HOME: "/home/me", CODEX_HOME }, home: "/home/me",
    nodeVersion: () => "v24.7.0", which: (name) => `/home/me/.local/bin/${name}`,
    readFile: () => HOST, exec: execOf(), mode: () => 0o600, serviceState: () => "running", answers: async (port) => port === 4800 || port === 4801,
    pnpmVersion: () => ({ version: "10.34.5", via: "npm exec" as const }),
    healthy: async (port) => port === 7318, unitProblem: () => null,
    probe: async ({ port }) => (port === 4800 || port === 4801 ? 200 : null), fetch: linearLabels(),
    hostPlace: async () => ({ kind: "unreadable", reason: "this test reads no host place" }),
    platform: "linux", arch: "x64", herdrPlace: () => UNIT_PLACE, updateStatus: () => ({ kind: "absent" }), drain: () => ({ kind: "none" }),
    herdrIntegrations: integrationsSaying(INTEGRATIONS), herdrVersion: () => "herdr 0.9.3", herdrPlugins: () => null, exists: () => true, herdrStatus: () => ({ kind: "absent" }),
    uiBuild: () => ({ found: "/home/me/.agent-org/tool/versions/v0.280.0/ui-build", declared: true, looked: "/home/me/.agent-org/tool/versions/v0.280.0/ui-build", version: "v0.280.0" }),
    runs: () => [], longWaits: () => [], boardFigures: async () => null, reliabilityWatches: () => null, watchdog: () => null, instanceVersion: () => "v0.280.0", pluginCopies: () => [], releaseTags: () => [],
    plugins: () => ({ states: { readable: true, plugins: [] }, unreachable: [], rows: [], contracts: [] }), reviewing: gateLoads(),
    declaredRepositories: async () => [], reviewerRefusals: () => [], flakes: () => ({ limit: 3, days: 7, tests: [] }), chromium: () => BROWSERS_READY, agentOrgPlugins: fakeAgentOrgPlugins(), now: () => NOW,
    shellCommand: () => ({ kind: "file", said: SHIM, launcher: SHIM, copyRoot: "/home/me/.agent-org/tool/current", defined: { file: SHIM, line: null }, comparison: { kind: "installed" }, noInstall: false }),
    ...over,
  });
}

/**
 * The Linear plugin's calls count (A11-359) is absent on these installs, as on a board that has not called Linear yet: a fake `readFile` that answers every path
 * with one text would hand the doctor a host file as the count, which it rightly fails as unknown.
 */
function withoutCallsCount(made: DoctorDeps): DoctorDeps {
  const read = made.readFile;
  return { ...made, readFile: (path) => { if (path.endsWith("/linear-calls.json")) throw Object.assign(new Error(`ENOENT: ${path}`), { code: "ENOENT" }); return read(path); } };
}

/**
 * The programs the Linear plugin's checks run, as the doctor tests see them (A11-159): `security` prints `key` (or fails, for null), and `claude mcp list` prints `mcp` (or cannot run,
 * for null). Any other program cannot start.
 */
function execOf({ key = KEY, mcp = MCP_LIST, gh = ghFake(), origin = null, codex = "/home/me/.local/bin/codex", codexStatus = 0 }: { key?: string | null; mcp?: string | null; gh?: (args: readonly string[]) => Answer; origin?: string | null;
  /** Where `which codex` finds Codex, or null for none; and the exit status of `codex login status`, or null for a Codex that cannot run it (A11-161: the atomic reviewer's checks run both). */
  codex?: string | null; codexStatus?: number | null } = {}): DoctorDeps["exec"] {
  return (file, args) => {
    if (file === "gh") return gh(args);
    if (file === "which" && args[0] === "codex") return codex === null ? { status: 1, stdout: "", stderr: "" } : { status: 0, stdout: `${codex}\n`, stderr: "" };
    if (file === "codex" && args.join(" ") === "login status") return { status: codexStatus, stdout: "", stderr: "" };
    if (file === "git" && args.includes("get-url")) return origin === null ? { status: 1, stdout: "", stderr: "no origin" } : { status: 0, stdout: `${origin}\n`, stderr: "" };
    if (file === "security" && args[0] === "find-generic-password") return key === null ? { status: 44, stdout: "", stderr: "could not be found" } : { status: 0, stdout: `${key}\n`, stderr: "" };
    if (file === "claude" && args.join(" ") === "mcp list") return mcp === null ? { status: null, stdout: "", stderr: "claude: command not found" } : { status: 0, stdout: mcp, stderr: "" };
    return { status: null, stdout: "", stderr: `${file} cannot start` };
  };
}

test("A11-90: doctor fails an update status file it cannot read or parse, rather than passing it as no status", async () => {
  const unreadable = await lagOf({ updateStatus: () => ({ kind: "unreadable", why: "EACCES: permission denied" }) });
  assert.equal(unreadable.ok, false);
  assert.equal(unreadable.detail, "the update status file cannot be read: EACCES: permission denied");
  assert.equal(unreadable.fix, "run `agent-org update`, which writes the file again, or check its permissions");
  const corrupt = await lagOf({ updateStatus: () => ({ kind: "unreadable", why: "it is not valid JSON" }) });
  assert.equal(corrupt.ok, false);
  assert.match(corrupt.detail, /it is not valid JSON$/);
});

test("A11-90: doctor says how many releases behind the install is, and since when", async () => {
  // Two hours after the release was cut: behind, and inside the window the update has to move it in.
  const now = () => Date.parse("2026-10-17T10:00:00.000Z");
  const behind = await lagOf({ updateStatus: () => present(), now });
  assert.equal(behind.ok, true);
  assert.equal(behind.detail, "installed v0.243.0, latest v0.248.0: 5 releases behind, since 2026-10-17T08:00:00.000Z");
});

test("A11-169: doctor fails an install behind for longer than tickets.updateMaxDeferHours and an hour's grace, and passes it inside that or while a breaking update drains", async () => {
  const within = await lagOf({ updateStatus: () => present({ latestSince: new Date(NOW - 2.5 * HOUR).toISOString() }) });
  assert.equal(within.ok, true);
  const late = await lagOf({ updateStatus: () => present({ latestSince: new Date(NOW - 3 * HOUR - 60e3).toISOString() }) });
  assert.equal(late.ok, false);
  assert.match(late.detail, /; the update that runs every ten minutes should have moved it by now$/);
  assert.equal(late.fix, "run `agent-org update`, then check `agent-org status auto-update`");
  const draining = await lagOf({ updateStatus: () => present({ latestSince: new Date(NOW - 5 * HOUR).toISOString() }),
    drain: () => ({ kind: "draining", record: { target: "v0.248.0", since: "2026-10-18T07:00:00.000Z", deadline: "2026-10-18T09:00:00.000Z", stopped: [] } }) });
  assert.equal(draining.ok, true, "a breaking update waiting on live runs is not a timer that is not moving it");
  assert.match(draining.detail, /; draining: a breaking update waits on live runs until 2026-10-18T09:00:00.000Z$/);
});

test("A11-90: doctor passes an install at the newest release, one no update has checked, and one that follows main, and fails one not at a release", async () => {
  assert.equal((await lagOf({ updateStatus: () => present({ installed: "v0.248.0" }) })).detail, "installed v0.248.0, which is the latest release");
  assert.equal((await lagOf({})).detail, "no update has checked this install yet, so how far behind the latest release it is not known");
  assert.equal((await lagOf({ updateStatus: () => present({ channel: "main", installed: "3846c6e", latest: "main" }) })).ok, true);
  const detached = await lagOf({ updateStatus: () => present({ installed: "3846c6e" }) });
  assert.equal(detached.ok, false);
  assert.equal(detached.detail, "installed at 3846c6e, which is not a release");
});

const MOVE = "run `agent-org start herdr --move` at a quiet moment: it stops the server that runs outside the unit and starts the unit (every pane restarts once)";
const scopeOf = async (over: Partial<DoctorDeps>) => byName(await diagnose(deps(over)))["herdr scope"];

test("A11-169: herdr scope passes for a server in agent-org-herdr.service, and fails inside the instance's cgroup and in the old transient scope, each with the --move command", async () => {
  const unit = await scopeOf({});
  assert.equal(unit.ok, true);
  assert.equal(unit.detail, "the herdr server for session tickets is in agent-org-herdr.service (/user.slice/agent-org-herdr.service), so a restart of the instance, the ui or the terminal never reaches it");
  const inside = await scopeOf({ herdrPlace: () => ({ kind: "instance", where: "/user.slice/agent-org-instance.service" }) });
  assert.equal(inside.ok, false);
  assert.equal(inside.detail, "the herdr server for session tickets is in the instance's cgroup (/user.slice/agent-org-instance.service), the same place as the instance: a restart of the instance interrupts every worker");
  assert.equal(inside.fix, MOVE);
  const scope = await scopeOf({ herdrPlace: () => ({ kind: "elsewhere", where: "/user.slice/agent-org-herdr-tickets.scope" }) });
  assert.equal(scope.ok, false, "the old transient scope survives a restart but is not the service");
  assert.match(scope.detail, /is in \/user\.slice\/agent-org-herdr-tickets\.scope, a scope the instance started/);
  assert.equal(scope.fix, MOVE);
  const unknown = await scopeOf({ herdrPlace: () => ({ kind: "unknown", why: "/proc/3655416/cgroup cannot be read" }) });
  assert.equal(unknown.ok, true);
  assert.match(unknown.detail, /could not be checked.*\/proc\/3655416\/cgroup cannot be read/);
});

test("A11-169: with no herdr server running, herdr scope passes while the herdr service is registered and fails, with its start command, when it is not", async () => {
  const none = await scopeOf({ herdrPlace: () => ({ kind: "none" }) });
  assert.equal(none.ok, true);
  const unregistered = byName(await diagnose(deps({ herdrPlace: () => ({ kind: "none" }), serviceState: (name) => (name === "herdr" ? "not-registered" : "running") })));
  assert.equal(unregistered["herdr scope"].ok, false);
  assert.equal(unregistered["herdr scope"].fix, "run `agent-org start herdr`");
  assert.equal(unregistered["herdr service"].ok, false);
  assert.equal(unregistered["herdr service"].fix, "run `agent-org start herdr`");
});

test("A11-90: the herdr scope check is asked only when the instance is registered", async () => {
  const unregistered = byName(await diagnose(deps({ serviceState: (name) => (name === "instance" ? "not-registered" : "running"), herdrPlace: () => { throw new Error("not asked"); } })));
  assert.equal(unregistered["herdr scope"], undefined);
});

test("doctor reports the auto-update service as registered or not", async () => {
  assert.match(byName(await diagnose(deps()))["auto-update service"].detail, /every ten minutes/);
  const off = byName(await diagnose(deps({ serviceState: (name) => (name === "auto-update" ? "not-registered" : "running") })))["auto-update service"];
  assert.equal(off.ok, false);
  assert.equal(off.fix, "run `agent-org start auto-update`");
});

const SERVED_HOST = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { port: 4800, uiPort: 4801, linearKey: { keychain: "agent-org-linear" }, terminal: TERMINAL, serve: "tailscale" } });
const NAME = "agents.tail1234.ts.net";

/** A Tailscale that holds this board's entries on 9443 and 9444 (to the page on 4801 and the terminal on 7318), with Funnel off for both. */
const servingHere = (over: Partial<TailscaleState> = {}): TailscaleState => {
  const state = freshState(over);
  state.web[`${NAME}:9443`] = { Handlers: { "/": { Proxy: "http://127.0.0.1:4801" } } };
  state.web[`${NAME}:9444`] = { Handlers: { "/": { Proxy: "http://127.0.0.1:7318" } } };
  return state;
};

/** This machine served on the tailnet (A11-162: by the Tailscale plugin, which runs its `tailscale` through the doctor's `exec`, here a stand-in over `state`), every port answering unless `probe` says otherwise. */
function tailnetDeps(state: TailscaleState, over: Partial<DoctorDeps> = {}): DoctorDeps {
  const programs = execOf();
  const tailscale = createTailscale(state);
  return deps({ readFile: () => SERVED_HOST, exec: (file, args) => (file === "tailscale" ? tailscale(file, args) : programs(file, args)), probe: async () => 200, ...over });
}

test("with the exposure on the tailnet, doctor checks each served port's entry, that it is not on Funnel, and that it answers under the machine's name", async () => {
  const checks = byName(await diagnose(tailnetDeps(servingHere())));
  for (const name of ["tailscale", "ui tailnet entry", "ui tailnet only", "ui tailnet answering", "terminal tailnet entry", "terminal tailnet only", "terminal tailnet answering"]) {
    assert.equal(checks[name]?.ok, true, name);
  }
  assert.equal(checks["ui tailnet entry"].detail, `https://${NAME}:9443/ serves 127.0.0.1:4801`);
  assert.equal(checks["exposure (tailscale)"].ok, true, "the exposure's row summarises them and passes");
  assert.equal(checks["local ports"], undefined, "and the local plugin's rows are not asked of a host that does not enable it");
});

test("a served port with no entry, another entry, or Funnel on it fails with its fix, and the exposure's row fails with the first", async () => {
  const none = byName(await diagnose(tailnetDeps(freshState())));
  assert.equal(none["ui tailnet entry"].ok, false);
  assert.equal(none["ui tailnet entry"].fix, "run `agent-org start ui`");
  assert.equal(none["exposure (tailscale)"].ok, false);
  assert.equal(none["exposure (tailscale)"].fix, "run `agent-org start ui`");
  const open = servingHere();
  open.funnel[`${NAME}:9443`] = true;
  const funnel = byName(await diagnose(tailnetDeps(open)));
  assert.equal(funnel["ui tailnet only"].ok, false);
  assert.match(funnel["ui tailnet only"].fix ?? "", /tailscale funnel --https=9443 off/);
  assert.equal(funnel["ui tailnet entry"].ok, true, "its entry is still there: only Funnel is wrong");
  const taken = freshState();
  taken.web[`${NAME}:9443`] = { Handlers: { "/": { Proxy: "http://127.0.0.1:9999" } } };
  const foreign = byName(await diagnose(tailnetDeps(taken)));
  assert.match(foreign["ui tailnet entry"].detail, /serves http:\/\/127\.0\.0\.1:9999 instead/);
  assert.match(foreign["ui tailnet entry"].fix ?? "", /set `tickets\.providers\.exposure\.tailnetPorts\.ui` to a port nothing serves/);
});

test("a node that is not Running, or no tailscale at all, is the one tailscale failure, with its fix", async () => {
  const stopped = byName(await diagnose(tailnetDeps(servingHere({ backend: "Stopped" }))));
  assert.equal(stopped.tailscale.ok, false);
  assert.equal(stopped.tailscale.detail, "Tailscale is Stopped, not Running");
  assert.equal(stopped.tailscale.fix, "run `sudo tailscale up`, and turn MagicDNS on in the admin console");
  const absent = byName(await diagnose(tailnetDeps(servingHere(), { exec: (file, args) => (file === "tailscale" ? { status: null, stdout: "", stderr: "ENOENT" } : execOf()(file, args)) })));
  assert.equal(absent.tailscale.detail, "tailscale is not on PATH");
});

test("a served port that does not answer under the machine's name fails, and a host on the loopback exposure never asks tailscale", async () => {
  const silent = byName(await diagnose(tailnetDeps(servingHere(), { probe: async () => null })));
  assert.equal(silent["terminal tailnet answering"].ok, false);
  assert.equal(silent["ui tailnet answering"].detail, `nothing answers https://${NAME}:9443/`);
  const plain = byName(await diagnose(deps({ exec: (file, args) => { if (file === "tailscale") throw new Error("tailscale is asked only by the tailscale exposure"); return execOf()(file, args); } })));
  assert.equal(plain.tailscale, undefined);
  assert.equal(plain["local ports"].ok, true, "the local plugin's rows stand in its place");
  assert.equal(plain["local terminal"].ok, true);
  assert.equal(plain["exposure (local)"].ok, true);
});

test("doctor fails the tailnet serve check on a serve config it cannot read, and judges no entry from it", async () => {
  const state = servingHere();
  const stub = createTailscale(state);
  const checks = byName(await diagnose(tailnetDeps(state, { exec: (file, args) => (file === "tailscale" && args[0] === "serve" && args[1] === "status" ? { status: 0, stdout: JSON.stringify({ Web: "unreadable" }), stderr: "" } : file === "tailscale" ? stub(file, args) : execOf()(file, args)) })));
  assert.equal(checks["tailscale serve"].ok, false);
  assert.match(checks["tailscale serve"].detail, /did not answer/);
  assert.equal(checks["ui tailnet entry"], undefined, "no entry is read from a config that cannot be read");
});

test("A11-162: a loopback exposure that does not answer fails its ports row, and the exposure's row says which service to start", async () => {
  const { "local ports": ports, "exposure (local)": exposure } = byName(await diagnose(deps({ probe: async ({ port }) => (port === 4800 ? 200 : null) })));
  assert.deepEqual([ports.ok, ports.detail], [false, "nothing answers on 127.0.0.1 for the ui (port 4801)"]);
  assert.deepEqual([exposure.ok, exposure.fix], [false, "run `agent-org start ui`"]);
});

// A11-84, A11-160: the installed `gh` wrapper and each declared role's mint are the GitHub plugin's rows (`plugins/github/identity-checks.test.ts` holds the rows themselves); what doctor owns is handing the plugin the host's place.

/** The place of a host whose tool is installed under /opt, as the host file's reader hands it over. */
const PLACE = { binDir: "/home/me/.local/bin", tool: "/opt/agent-org", checkout: "/home/me/project", stateEntry: (name: string) => `/home/me/state/${name}` };

test("doctor hands the code host plugin the host's place, and its wrapper rows are in the code host's section", async () => {
  const wrapperPath = "/home/me/.local/bin/gh";
  const checks = await diagnose(deps({ readFile: (path) => { if (path === wrapperPath) throw new Error(`ENOENT: ${path}`); return path.endsWith("plugins/github/wrapper/gh") ? readFileSync(path, "utf8") : HOST_WITH_PROJECT; },
    hostPlace: async () => ({ kind: "place", place: PLACE }) }));
  const wrapper = checks.find((check) => check.name === "gh wrapper");
  assert.equal(wrapper?.ok, false);
  assert.equal(wrapper?.detail, `there is no gh wrapper at ${wrapperPath}`, "the plugin asked for the place's bin directory");
  assert.match(wrapper?.fix ?? "", /agent-org host:install/);
  assert.equal(wrapper?.section?.startsWith("code host: github"), true, "the row is under the plugin's header, and no longer a machine row of its own");
  assert.equal(checks.find((check) => check.name === "wrapper roles")?.ok, true, "no role is declared as an App, and no wrapper is installed");
});

test("doctor passes the gh wrapper check as not applicable on a host that declares no project, and does not ask for the place", async () => {
  let asked = false;
  const checks = byName(await diagnose(deps({ hostPlace: async () => { asked = true; return { kind: "unreadable", reason: "field `primary` REFUSED: it is missing" }; } })));
  assert.equal(checks["gh wrapper"].ok, true);
  assert.match(checks["gh wrapper"].detail, /not applicable: host.json declares no project/);
  assert.equal(asked, false);
});

test("doctor does not skip the gh wrapper check on a host file that is not accepted, and says the host file is wrong", async () => {
  for (const unaccepted of ["{}", "not json"]) await assertPlaceStillAsked(unaccepted);
});

async function assertPlaceStillAsked(unaccepted: string): Promise<void> {
  let asked = false;
  const checks = byName(await diagnose(deps({ readFile: () => unaccepted, hostPlace: async () => { asked = true; return { kind: "unreadable", reason: "x" }; } })));
  assert.equal(checks["host file"].ok, false, unaccepted);
  assert.equal(asked, true, `${unaccepted}: the place is still asked`);
}

test("doctor says a gh wrapper is not a pass when reading the host's place throws, and still prints the rest of the report", async () => {
  const checks = await diagnose(deps({ readFile: () => HOST_WITH_PROJECT, hostPlace: async () => { throw new Error("field `primary` REFUSED: it is missing\nsecond line"); } }));
  const row = byName(checks)["gh wrapper"];
  assert.deepEqual([row.ok, row.detail], [false, "cannot be checked: field `primary` REFUSED: it is missing"]);
  assert.ok(checks.some((check) => check.name === "pairing"), "the report goes on");
});

test("doctor says a gh wrapper it could not check is not a pass", async () => {
  const checks = byName(await diagnose(deps({ readFile: () => HOST_WITH_PROJECT, hostPlace: async () => ({ kind: "unreadable", reason: "ENOENT: host.json" }) })));
  assert.equal(checks["gh wrapper"].ok, false);
  assert.equal(checks["gh wrapper"].detail, "cannot be checked: ENOENT: host.json");
});

/** A host file whose `tickets` block is `tickets`, over the ports and key every doctor test here uses. */
const hostWith = (tickets: Record<string, unknown>) => JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { port: 4800, uiPort: 4801, linearKey: { keychain: "agent-org-linear" }, ...tickets } });

test("A11-94: doctor says whether the ticket writer is configured, and fails one that cannot read a Linear ticket to check for duplicates", async () => {
  const writer = { run: "Run the a11ign:create-ticket skill for this request: {request}, in {dir}." };
  const read = (over: Partial<DoctorDeps>) => diagnose(deps(over)).then((checks) => byName(checks)["ticket writer"]);
  const absent = await read({});
  assert.deepEqual([absent.ok, absent.detail], [true, "no: New ticket is hidden, since tickets.writer is not named"], "informational when not named");
  const reading = await read({ readFile: (path) => (path.endsWith("host.json") ? hostWith({ writer, connectors: ["^mcp__linear__get_issue$"], terminal: TERMINAL }) : HOST) });
  assert.deepEqual([reading.ok, reading.detail], [true, "yes: New ticket is shown, and Grill is on; its skill is not checked against a plugin's contract"]);
  const quick = await read({ readFile: (path) => (path.endsWith("host.json") ? hostWith({ writer, connectors: ["^mcp__claude_ai_Linear__(get|list|search)_"] }) : HOST) });
  assert.deepEqual([quick.ok, quick.detail], [true, "yes: New ticket is shown, and Grill is off until tickets.terminal is named; its skill is not checked against a plugin's contract"]);
  const cannot = await read({ readFile: (path) => (path.endsWith("host.json") ? hostWith({ writer, connectors: ["^mcp__claude_ai_Linear__save_"] }) : HOST) });
  assert.equal(cannot.ok, false, "no connector reads a ticket");
  assert.match(cannot.fix ?? "", /agent-org onboard/);
});

// A11-139: the writer's skill is checked against the contract of the plugin that provides it, never against the words of its instruction.
const WRITER_RUN = (skill: string) => `Run the ${skill} skill for this request: {request}, in {dir}.`;
const writerHost = (run: string) => hostWith({ terminal: TERMINAL, plugins: ["a11ign@m"], connectors: ["^mcp__linear__get_issue$"], writer: { run } });
const providing = (skill: string): PluginContract => ({ entry: "a11ign@m", name: "a11ign", contract: { contract: "1.0", agentOrg: ">=0.258.0 <1.0.0", provides: { writer: { skill } }, needs: { connectors: [], commands: [] } } });
/** The ticket writer's check, for a host whose writer runs `run` and a session that loads `a11ign@m` with `contracts`, and how many times the install record was asked. */
async function ticketWriter(run: string, contracts: PluginContract[]): Promise<{ check: Check; asked: number }> {
  let asked = 0;
  const checks = byName(await diagnose(deps({
    readFile: (path) => (path.endsWith("host.json") ? writerHost(run) : HOST),
    plugins: (input) => { asked += 1; return { ...pluginsAs([loaded("a11ign@m")])(input), contracts }; },
  })));
  return { check: checks["ticket writer"], asked };
}

test("A11-139: the ticket writer passes when the plugin's contract provides the skill it names, says which plugin, and the install record is asked once", async () => {
  const provided = await ticketWriter(WRITER_RUN("a11ign:create-ticket"), [providing("a11ign:create-ticket")]);
  assert.deepEqual([provided.check.ok, provided.check.detail], [true, "yes: New ticket is shown, and Grill is on; its skill is provided by a11ign@m"]);
  assert.equal(provided.asked, 1, "the plugin checks and the writer share one read of the record");
});

test("A11-139: the ticket writer fails when the plugin's contract does not provide the skill it names, with the fix the skill row gives", async () => {
  const other = await ticketWriter(WRITER_RUN("a11ign:other"), [providing("a11ign:create-ticket")]);
  assert.deepEqual([other.check.ok, other.check.detail, other.check.fix], [false,
    "tickets.writer.run names a11ign:other, which a11ign@m does not provide as its writer skill: name a skill it provides, or remove the key.",
    "name a skill it provides, or remove the key."]);
});

test("A11-139: the ticket writer fails when any skill its run names is not provided, not only the first", async () => {
  const both = await ticketWriter("Run the a11ign:create-ticket skill, then a11ign:other, for this request: {request}, in {dir}.", [providing("a11ign:create-ticket")]);
  assert.equal(both.check.ok, false, "POSITIVE CONTROL: the second name is the one the contract does not provide");
  assert.match(both.check.detail, /^tickets\.writer\.run names a11ign:other, which a11ign@m does not provide/);
});

test("A11-139: a writer whose skill no loading plugin's contract covers is not checked, and the detail says so", async () => {
  const none = await ticketWriter(WRITER_RUN("a11ign:create-ticket"), []);
  assert.deepEqual([none.check.ok, none.check.detail], [true, "yes: New ticket is shown, and Grill is on; its skill is not checked against a plugin's contract"]);
});

test("A11-139: the instruction's words do not decide the writer check: a mode word or draft wording is neither said nor a failure", async () => {
  // Built from a template, so no shipped fixture carries the words (A11-124). The positive controls show the run does name them.
  const run = `Run the a11ign:create-ticket skill, ${"quick"}, for this request: {request}. Write each draft under {dir}/drafts.`;
  assert.match(run, /\bquick\b/, "POSITIVE CONTROL: the run names a mode");
  assert.match(run, /\bdrafts?\b/, "POSITIVE CONTROL: the run says draft");
  const { check } = await ticketWriter(run, [providing("a11ign:create-ticket")]);
  assert.deepEqual([check.ok, check.detail], [true, "yes: New ticket is shown, and Grill is on; its skill is provided by a11ign@m"]);
});

const WORKERS_HOST = JSON.stringify({ gh: { workers: "/home/agent/workers" }, clones: { netbox: "/src/netbox" }, tickets: { providers: { tracker: { provider: "linear", key: { keychain: "agent-org-linear" } }, exposure: { provider: "local", port: 4800, uiPort: 4801, terminal: TERMINAL } } } });
const GITHUB_ORIGIN = "git@github.com:a11ign/nbl-ui-netbox.git";

test("A11-160: the code host plugin's rows, the wrapper's and then the stacking's, are in the code host's section, before the code host's row that summarises them", async () => {
  const checks = await diagnose(deps({ readFile: () => WORKERS_HOST, exec: execOf({ origin: GITHUB_ORIGIN }) }));
  const names = checks.map(({ name }) => name);
  assert.deepEqual(names.filter((name) => ["gh wrapper", "gh stack", "stacked pull requests", "code host (github)", "herdr"].includes(name)), ["herdr", "gh wrapper", "gh stack", "stacked pull requests", "code host (github)"]);
  const row = byName(checks);
  assert.deepEqual([row["gh stack"].ok, row["gh stack"].detail], [true, "github/gh-stack v0.2.1 (for GH_CONFIG_DIR=/home/agent/workers/gh)"], "the row is the plugin's, with the words it had");
  assert.deepEqual([row["stacked pull requests"].ok, row["stacked pull requests"].detail], [true, "available for a11ign/nbl-ui-netbox"]);
  assert.equal(names.filter((name) => name === "gh stack").length, 1, "once, not again among the plugins' standalone rows");
  assert.equal(row["code host (github)"].ok, true);
  assert.equal(row["code host (github)"].detail, "from aliases (gh), and its checks pass");
});

test("A11-160: a host file the reader refuses still shows the code host's rows, as doctor always did, for the account it names, and builds no other plugin; its own row says why", async () => {
  const refusedText = JSON.stringify({ gh: { workers: "/home/agent/workers" }, tickets: {} });
  const built: string[] = [];
  const spying = fakeAgentOrgPlugins({ load: async (providers, catalog, pluginDeps, blocks) => { built.push(...(blocks ?? ["every block"])); return (await fakeAgentOrgPlugins().load(providers, catalog, pluginDeps, blocks)); } });
  const refused = await diagnose(deps({ readFile: () => refusedText, agentOrgPlugins: spying }));
  const row = byName(refused);
  assert.equal(row["gh stack"].ok, true, "the row is shown though the file is refused");
  assert.match(row["gh stack"].detail, /^github\/gh-stack v0\.2\.1 \(for GH_CONFIG_DIR=/);
  assert.deepEqual(built, ["codeHost"], "only the code host is built: the tracker's key is not read for a file that does not read");
  assert.equal(refused.find(({ name }) => name === "host file")?.ok, false, "the failing row is the host file's, which says why");
  const unknownHost = byName(await diagnose(deps({ readFile: () => JSON.stringify({ gh: { workers: "/home/agent/workers" }, clones: { netbox: "/src/netbox" }, tickets: { providers: { codeHost: { provider: "gitlab" } } } }) })));
  assert.match(unknownHost["gh stack"].detail, /\(for this machine's gh account\)$/, "a file whose providers are refused names no account, as the raw reading never did");
  const unreadable = byName(await diagnose(deps({ readFile: () => { throw new Error("ENOENT"); } })));
  assert.equal(unreadable["gh stack"].ok, true, "and for a host file that is not there");
  assert.equal(unreadable["host file"].ok, false);
});

test("A11-160: a failing plugin row fails the code host's row, which says what the plugin found and its fix", async () => {
  const missing = byName(await diagnose(deps({ readFile: () => WORKERS_HOST, exec: execOf({ gh: ghFake("gh dash  dlvhdr/gh-dash  v4.0.0\n") }) })));
  const host = missing["code host (github)"];
  assert.deepEqual([missing["gh stack"].ok, missing["gh stack"].fix], [false, "GH_CONFIG_DIR=/home/agent/workers/gh gh extension install github/gh-stack, or run `agent-org onboard`"]);
  assert.equal(host.ok, false);
  assert.match(host.detail, /`gh stack` is not installed, so a worker cannot link a stacked pull request/);
  assert.equal(host.fix, missing["gh stack"].fix);
});

test("A11-160: the plugin's rows come from the host's clones and the workers' account: a clone's GitHub remote is asked about stacks, as the workers' gh account", async () => {
  const asked: { args: readonly string[]; env: unknown }[] = [];
  const exec: DoctorDeps["exec"] = (file, args, options) => {
    if (file === "gh") asked.push({ args, env: options?.env });
    return execOf({ origin: GITHUB_ORIGIN })(file, args, options);
  };
  await diagnose(deps({ readFile: () => WORKERS_HOST, exec }));
  const said = asked.map(({ args }) => args.join(" "));
  assert.deepEqual(said.slice(0, 2), ["extension list", "api repos/a11ign/nbl-ui-netbox/stacks"]);
  // A11-291, A11-274: and whether each repository of the clone's organisation has a merge flow, in one query that lists them.
  assert.equal(said.length, 3);
  assert.match(said[2], /^api graphql -f query=query \{ organization\(login: "a11ign"\) \{ repositories\(first: 100\) \{ pageInfo \{ hasNextPage endCursor \} nodes \{ name isArchived autoMergeAllowed isPrivate defaultBranchRef \{ name \} object\(expression: "HEAD:\.github\/workflows\/auto-arm\.yml"\)/);
  assert.ok(asked.every(({ env }) => JSON.stringify(env) === JSON.stringify({ GH_CONFIG_DIR: "/home/agent/workers/gh" })), "every call acts as the workers' account");
});

test("A11-291: doctor finds a repository with no merge flow: the merge flow row names it, says what to add, and fails the code host's row; with the flow it passes", async () => {
  const passing = byName(await diagnose(deps({ readFile: () => WORKERS_HOST, exec: execOf({ origin: GITHUB_ORIGIN }) })));
  assert.deepEqual([passing["merge flow"].ok, passing["merge flow"].detail], [true, "a11ign/nbl-ui-netbox have a merge flow (auto-merge, the merge queue ruleset requiring `gate` and .github/workflows/auto-arm.yml, or, for a private repository, .github/workflows/merge-bot.yml)"]);
  const noFlow = byName(await diagnose(deps({ readFile: () => WORKERS_HOST, exec: execOf({ origin: GITHUB_ORIGIN, gh: ghFake(GH_LISTING, undefined, () => ({ autoMerge: false, workflow: false })) }) })));
  const row = noFlow["merge flow"];
  assert.deepEqual([row.ok, row.detail], [false, "1 of 1 repositories have no merge flow, so an approved pull request in one waits for a person: a11ign/nbl-ui-netbox: auto-merge is not allowed, no .github/workflows/auto-arm.yml on its default branch, no active ruleset with a merge queue, `gate` is not a required check"]);
  assert.match(row.fix ?? "", /^a11ign\/nbl-ui-netbox: add \.github\/workflows\/auto-arm\.yml with its `gate` check/);
  assert.match(row.fix ?? "", /turn on "Allow auto-merge"/);
  assert.equal(noFlow["code host (github)"].ok, false, "a failing plugin row fails the code host's row");
  assert.equal(noFlow["code host (github)"].fix, row.fix);
  const noClone = byName(await diagnose(deps({ readFile: () => WORKERS_HOST })));
  assert.equal("merge flow" in noClone, false, "a host whose clones name no GitHub repository adds no row");
});

// `tickets.preflight`: each command is run, as the pool runs it before a start, and a failure says what the command printed.
const hostWithPreflight = (preflight: unknown) => JSON.stringify({ ...JSON.parse(HOST), tickets: { ...JSON.parse(HOST).tickets, preflight } });

test("doctor runs each preflight command and reports a pass and a failure, naming the command and what it printed", async () => {
  const checks = byName(await diagnose(deps({
    readFile: () => hostWithPreflight([{ name: "fontawesome login", run: "login-ok" }, { name: "disk", run: "disk-full" }]),
    preflight: async (command) => (command === "login-ok" ? { status: 0, timedOut: false, output: "" } : { status: 1, timedOut: false, output: "only 2 GB free\nmore" }),
  })));
  assert.equal(checks["preflight fontawesome login"].ok, true);
  const disk = checks["preflight disk"];
  assert.equal(disk.ok, false);
  assert.equal(disk.detail, "only 2 GB free");
  assert.match(disk.fix ?? "", /starts no run while it fails/);
});

test("doctor says nothing of preflight on a host that names none, and runs nothing", async () => {
  let ran = false;
  const checks = await diagnose(deps({ preflight: async () => { ran = true; return { status: 1, timedOut: false, output: "" }; } }));
  assert.equal(checks.some((c) => c.name.startsWith("preflight")), false);
  assert.equal(ran, false);
});

// A11-140: each plugin `tickets.plugins` enables is listed, ok or with the mismatch named; one that does not load fails, named.
const PLUGINS_HOST = JSON.stringify({ ...JSON.parse(HOST), tickets: { ...JSON.parse(HOST).tickets, plugins: ["a@m", "b@m"] } });
const WHY_NOT_INSTALLED = "a@m is not installed: install it for every folder with `claude plugin install a@m --scope user`.";
const CONNECTOR_ROW: ContractRow = { plugin: "a@m", kind: "connector-need", why: "a@m needs the connector tools matched by ^mcp__linear__save_, which tickets.connectors does not allow: add the pattern to tickets.connectors." };
const loaded = (plugin: string): PluginState => ({ plugin, installs: [], loads: true, why: null, installPath: `/cache/${plugin}` });
const notLoaded = (plugin: string, why: string): PluginState => ({ plugin, installs: [], loads: false, why, installPath: null });
const notRead = (plugin: string): PluginState => ({ plugin, installs: [], loads: null, why: null, installPath: null });
/** The plugins check, injected with what the install record says of each plugin, and the contract rows `pluginProblems` returns for them. */
const pluginsAs = (plugins: PluginState[], rows: ContractRow[] = [], { readable = true }: { readable?: boolean } = {}): DoctorDeps["plugins"] => () => ({ states: { readable, plugins }, unreachable: [], rows, contracts: [] });
const checksWithPlugins = async (over: Partial<DoctorDeps>) => byName(await diagnose(deps({ readFile: () => PLUGINS_HOST, ...over })));

test("A11-140: doctor lists each enabled plugin as ok when it loads with no contract mismatch, and asks for the plugins a worker's folder gets", async () => {
  const asked: { wanted: readonly string[]; folder: string }[] = [];
  const checks = await checksWithPlugins({ plugins: (input) => { asked.push(input); return pluginsAs([loaded("a@m"), loaded("b@m")])(input); } });
  assert.deepEqual([checks["plugin a@m"].ok, checks["plugin b@m"].ok], [true, true]);
  assert.equal(checks["plugin a@m"].detail, "loads for a worker's session, and no contract mismatch");
  assert.match(report(Object.values(checks)), /ok {4}plugin a@m: loads for a worker's session, and no contract mismatch\n/);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].wanted, ["a@m", "b@m"]);
  assert.match(asked[0].folder, /\/<ticket>$/, "a worker's session starts in its ticket's folder, as the Settings page asks");
});

test("A11-140: doctor fails an enabled plugin that does not load, naming it with its fix, and the other one stays ok", async () => {
  const checks = await checksWithPlugins({ plugins: pluginsAs([notLoaded("a@m", WHY_NOT_INSTALLED), loaded("b@m")]) });
  const [failing, passing] = [checks["plugin a@m"], checks["plugin b@m"]];
  assert.deepEqual([failing.ok, failing.detail, failing.fix, passing.ok], [false, WHY_NOT_INSTALLED, "install it for every folder with `claude plugin install a@m --scope user`.", true]);
  assert.ok(report(Object.values(checks)).includes(`FAIL  plugin a@m: ${WHY_NOT_INSTALLED}\n      fix: install it for every folder`));
});

test("A11-140: doctor fails a loading plugin whose contract does not match the host's keys, naming the plugin and the key", async () => {
  const checks = await checksWithPlugins({ plugins: pluginsAs([loaded("a@m"), loaded("b@m")], [CONNECTOR_ROW]) });
  assert.equal(checks["plugin a@m"].ok, false);
  assert.equal(checks["plugin a@m"].detail, CONNECTOR_ROW.why);
  assert.match(checks["plugin a@m"].detail, /^a@m .*tickets\.connectors/);
  assert.equal(checks["plugin a@m"].fix, "fix what the row says: the board refuses a run while a mismatch stands");
  assert.equal(checks["plugin b@m"].ok, true);
});

test("A11-140: a contract row about a plugin the host does not enable is listed in plugin contract, failed", async () => {
  const row: ContractRow = { plugin: "nbl-ui", kind: "plugin-not-enabled", why: "skills.prReview names nbl-ui:review, but tickets.plugins does not enable nbl-ui: add that plugin to tickets.plugins." };
  const checks = await checksWithPlugins({ plugins: pluginsAs([loaded("a@m")], [row]) });
  assert.equal(checks["plugin contract"].ok, false);
  assert.equal(checks["plugin contract"].detail, row.why);
  assert.equal("plugin nbl-ui" in checks, false, "no entry owns the row, so no entry check says it");
  assert.equal(checks["plugin a@m"].ok, true);
});

test("A11-140: doctor adds no plugin check on a host that names no plugin, or whose host file did not parse, and asks the record nothing", async () => {
  const neverAsked = (): never => { throw new Error("the install record must not be asked"); };
  const none = await diagnose(deps({ plugins: neverAsked }));
  assert.equal(none.some((check) => check.name.startsWith("plugin")), false);
  const unparsed = await diagnose(deps({ readFile: () => "{", plugins: neverAsked }));
  assert.equal(unparsed.some((check) => check.name.startsWith("plugin")), false);
});

test("A11-140: an unreadable install record is not checked, and fails nothing", async () => {
  const checks = await checksWithPlugins({ plugins: pluginsAs([notRead("a@m"), notRead("b@m")], [], { readable: false }) });
  assert.deepEqual([checks["plugin a@m"].ok, checks["plugin a@m"].detail, checks["plugin a@m"].fix], [true, "not checked: Claude Code's install record cannot be read for it", null]);
  assert.equal(checks["plugin b@m"].ok, true);
});

test("A11-140: a plugin that does not load, or does not match, makes the run fail, and a plugin that is fine does not", async () => {
  const notLoading = Object.values(await checksWithPlugins({ plugins: pluginsAs([notLoaded("a@m", WHY_NOT_INSTALLED)]) }));
  const mismatched = Object.values(await checksWithPlugins({ plugins: pluginsAs([loaded("a@m")], [CONNECTOR_ROW]) }));
  const fine = Object.values(await checksWithPlugins({ plugins: pluginsAs([loaded("a@m"), loaded("b@m")]) }));
  assert.deepEqual([notLoading.every((check) => check.ok), mismatched.every((check) => check.ok), fine.every((check) => check.ok)], [false, false, true]);
});

// A11-169: each live or parked run is listed with the version it started on, beside the instance's.
const run = (key: string, toolVersion: string | null, pluginCopy: RunVersion["pluginCopy"] = []): RunVersion => ({ key, toolVersion, toolRoot: toolVersion === null ? null : `/t/versions/${toolVersion}`, pluginCopy });

test("A11-169: doctor lists each live run's version beside the instance's, and one line when every run is on the instance's", async () => {
  const mixed = byName(await diagnose(deps({ runs: () => [run("A11-170", "v0.273.0"), run("A11-171", "v0.280.0"), run("A11-172", null)] })));
  assert.equal(mixed["run A11-170"].detail, "v0.273.0 (instance v0.280.0)");
  assert.equal(mixed["run A11-171"].detail, "v0.280.0 (instance v0.280.0)");
  assert.equal(mixed["run A11-172"].detail, "a version not recorded (instance v0.280.0)");
  assert.equal(mixed["run versions"], undefined);
  const same = byName(await diagnose(deps({ runs: () => [run("A11-170", "v0.280.0"), run("A11-171", "v0.280.0")] })));
  assert.equal(same["run versions"].detail, "all 2 runs are on v0.280.0");
  assert.equal(same["run A11-170"], undefined);
  const none = byName(await diagnose(deps()));
  assert.equal(none["run versions"], undefined, "no live or parked run: nothing to list");
});

test("A11-169: a refresh that rewrote a plugin folder in place under a live run fails the plugin copy row, and a refresh into a new folder does not", async () => {
  const copy = (commit: string, path = "/p/cache/m/conv/0.1.0") => [{ plugin: "conv@m", path, commit }];
  const started = [run("A11-170", "v0.280.0", copy("aaa"))];
  const rewritten = byName(await diagnose(deps({ runs: () => started, pluginCopies: () => copy("bbb") })));
  assert.equal(rewritten["plugin copy"].ok, false);
  assert.match(rewritten["plugin copy"].detail, /\/p\/cache\/m\/conv\/0\.1\.0 under A11-170 in place/);
  assert.equal(rewritten["plugin copy"].fix, "bump the plugin's version so a refresh lands in a new folder");
  const newFolder = byName(await diagnose(deps({ runs: () => started, pluginCopies: () => copy("bbb", "/p/cache/m/conv/0.2.0") })));
  assert.equal(newFolder["plugin copy"].ok, true, "the run keeps reading the folder it started with");
  const same = byName(await diagnose(deps({ runs: () => started, pluginCopies: () => copy("aaa") })));
  assert.equal(same["plugin copy"].ok, true);
});

test("A11-169: doctor says a breaking update that is draining, and fails a drain record it cannot read, since the instance starts no run while it stands", async () => {
  const record = { target: "v0.280.0", since: "2026-10-18T08:00:00.000Z", deadline: "2026-10-18T10:00:00.000Z", stopped: [] as string[] };
  const draining = byName(await diagnose(deps({ drain: () => ({ kind: "draining", record }) })))["update drain"];
  assert.equal(draining.ok, true);
  assert.equal(draining.detail, "draining to v0.280.0 since 2026-10-18T08:00:00.000Z: no new run starts, the live runs finish, and any still live at 2026-10-18T10:00:00.000Z are stopped and re-queued");
  const forced = byName(await diagnose(deps({ drain: () => ({ kind: "draining", record: { ...record, forcedAt: "2026-10-18T10:00:00.000Z", stopped: ["A11-170"] } }) })))["update drain"];
  assert.match(forced.detail, /the live runs were stopped and re-queued at 2026-10-18T10:00:00\.000Z, and the update applies next$/);
  const unreadable = byName(await diagnose(deps({ drain: () => ({ kind: "unreadable", why: "/h/update-drain.json cannot be read: Unexpected token" }) })))["update drain"];
  assert.equal(unreadable.ok, false);
  assert.equal(byName(await diagnose(deps()))["update drain"], undefined);
});

// A11-158: agent-org plugins. The doctor names each plugin and whether it is disabled, says what the registry refused and which plugin implements a contract major agent-org does not read,
// runs the doctor checks of an enabled bundled plugin, and says what the project's messaging key holds.
const PUBLISH = { provider: "slack", run: "post {prs} into {dir}", connectors: ["^mcp__chat__send"] };
const hostWithProviders = (providers: Record<string, unknown>): string => JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { providers: { ...JSON.parse(HOST).tickets.providers, ...providers } } });

/** The catalog a test reads: this checkout's plugins and the fakes, with `plugins` in place of the one of the same name. */
function catalogWith(plugins: readonly CatalogPlugin[], refusals: Catalog["refusals"] = []): Catalog {
  const base = fakeAgentOrgPlugins().catalog();
  return { plugins: [...base.plugins.filter(({ name }) => !plugins.some((plugin) => plugin.name === name)), ...plugins], refusals };
}
/** A row's verdict, and its detail and fix where the test names them (text must match whole, a pattern must match). */
function assertRow(checks: Record<string, Check>, name: string, expected: Readonly<{ ok: boolean; detail?: string | RegExp; fix?: string | RegExp }>): void {
  const row = checks[name];
  assert.ok(row !== undefined, `there is a row named ${name}`);
  assert.equal(row.ok, expected.ok, `${name} ok`);
  for (const field of ["detail", "fix"] as const) {
    const want = expected[field];
    if (typeof want === "string") assert.equal(row[field], want, `${name} ${field}`);
    else if (want !== undefined) assert.match(row[field] ?? "", want, `${name} ${field}`);
  }
}
const fakeOf = (name: string, over: Partial<CatalogPlugin> = {}): CatalogPlugin => ({ ...(fakeAgentOrgPlugins().catalog().plugins.find((plugin) => plugin.name === name) as CatalogPlugin), ...over });

test("the publisher row says when the machine publishes before review, and says nothing of `when` at the default", async () => {
  const before = byName(await diagnose(deps({ readFile: () => hostWithProviders({ publish: { ...PUBLISH, when: "awaiting-review" } }) })));
  assertRow(before, "publisher (slack)", { ok: true, detail: "from tickets.providers.publish, publishing a run once it awaits only its review (when: awaiting-review), and its checks pass" });
  const ready = byName(await diagnose(deps({ readFile: () => hostWithProviders({ publish: { ...PUBLISH, when: "ready-to-merge" } }) })));
  assertRow(ready, "publisher (slack)", { ok: true, detail: "from tickets.providers.publish, and its checks pass" });
});

test("A11-158: a disabled publisher is named as disabled, says what the board does without it, and is not a failure", async () => {
  const disabled = byName(await diagnose(deps({ readFile: () => hostWithProviders({ publish: { ...PUBLISH, enabled: false } }) })));
  assert.equal(disabled["publisher (slack, disabled)"].ok, true);
  assert.equal(disabled["publisher (slack, disabled)"].detail, "disabled: publishes nothing");
  assert.equal(disabled["publisher (slack)"], undefined, "the enabled row is not also there");
  const enabled = byName(await diagnose(deps({ readFile: () => hostWithProviders({ publish: PUBLISH }) })));
  assert.equal(enabled["publisher (slack)"].ok, true);
  assert.equal(enabled["publisher (slack)"].detail, "from tickets.providers.publish, and its checks pass");
});

test("A11-158: a plugin that implements a contract major agent-org does not read fails its own row, naming it and the fix, when no block enables it", async () => {
  // A fake is never listed, so the plugin that implements the unread major is a bundled one of the catalog.
  const unread = fakeOf("fake-tracker", { contract: "2.0", where: "bundled", dir: "/checkout/plugins/far-future" });
  const checks = byName(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ catalog: () => catalogWith([unread]) }) })));
  assertRow(checks, "plugin fake-tracker", { ok: false, detail: "plugin fake-tracker implements tracker contract 2.0; this agent-org reads tracker 1.x: update agent-org, or use a plugin of a major it reads", fix: /update agent-org/ });
  assertRow(checks, "tracker (linear)", { ok: true });
});

test("A11-158: a block that enables a plugin of an unread contract major fails the host file row with the same refusal, so nothing starts", async () => {
  const unread = fakeOf("fake-tracker", { contract: "2.0" });
  const checks = byName(await diagnose(deps({ readFile: () => hostWithProviders({ tracker: { provider: "fake-tracker" } }), agentOrgPlugins: fakeAgentOrgPlugins({ catalog: () => catalogWith([unread]) }) })));
  assert.equal(checks["host file"].ok, false);
  assert.match(checks["host file"].detail, /`tickets\.providers\.tracker\.provider` in the host file is refused: plugin fake-tracker implements tracker contract 2\.0; this agent-org reads tracker 1\.x: update agent-org, or use a plugin of a major it reads/);
  assert.equal(checks["plugin fake-tracker"], undefined, "an enabled plugin's refusal is the host row's, not a second row");
});

test("A11-158: a package the registry refused is a failed row naming it", async () => {
  const refusals = [{ plugin: "linear-tools", why: "plugin linear-tools: package.json declares dependencies (left-pad), which a host's install does not install" }];
  const checks = byName(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ catalog: () => catalogWith([], refusals) }) })));
  assert.equal(checks["plugin linear-tools"].ok, false);
  assert.equal(checks["plugin linear-tools"].detail, refusals[0].why);
});

test("A11-158: the doctor checks of an enabled bundled plugin are rows, and a failing one fails its provider's row with its own fix", async () => {
  const bundled = fakeOf("fake-tracker", { where: "bundled", dir: "/checkout/plugins/fake-tracker", entry: "index.ts" });
  const tracker = (await import("../plugins/fakes/tracker.ts")).createFakeTracker();
  const module = { create: () => tracker, doctorChecks: () => [{ name: "fake tracker key", ok: false, detail: "no key at /k/fake", fix: "write the key to /k/fake" }], onboardSteps: [] };
  const seen: string[] = [];
  const plugins = fakeAgentOrgPlugins({
    catalog: () => catalogWith([bundled]),
    load: async (providers) => { seen.push(providers.blocks.tracker.provider); return { loaded: [{ plugin: bundled, implementation: tracker, module }], unbuilt: [], refusals: [] }; },
  });
  const checks = byName(await diagnose(deps({ readFile: () => hostWithProviders({ tracker: { provider: "fake-tracker" } }), agentOrgPlugins: plugins })));
  assert.deepEqual(seen, ["fake-tracker"]);
  assertRow(checks, "fake tracker key", { ok: false });
  assertRow(checks, "tracker (fake-tracker)", { ok: false, detail: /no key at \/k\/fake/, fix: "write the key to /k/fake" });
});

test("A11-158: a plugin the loader refuses fails its provider's row, naming the plugin", async () => {
  const bundled = fakeOf("fake-tracker", { where: "bundled", dir: "/checkout/plugins/fake-tracker", entry: "index.ts" });
  const plugins = fakeAgentOrgPlugins({ catalog: () => catalogWith([bundled]), load: async () => ({ loaded: [], unbuilt: [], refusals: [{ plugin: "fake-tracker", concern: "tracker" as const, why: "plugin fake-tracker: index.ts must export create, doctorChecks and onboardSteps" }] }) });
  const checks = byName(await diagnose(deps({ readFile: () => hostWithProviders({ tracker: { provider: "fake-tracker" } }), agentOrgPlugins: plugins })));
  assert.equal(checks["plugin fake-tracker"].ok, false);
  assert.equal(checks["tracker (fake-tracker)"].ok, false);
});

test("A11-158: the messaging row says what the project's messaging key holds, and never a secret", async () => {
  const on = byName(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ messaging: async () => ({ provider: "telegram", enabled: true, settings: { tokenFile: "/home/me/.config/agent-org/token" } }) }) })));
  assert.equal(on["messaging (telegram)"].ok, true);
  assert.match(on["messaging (telegram)"].detail, /project\.json's messaging key/);
  assert.doesNotMatch(on["messaging (telegram)"].detail, /token/, "the row names no file the key points at");
  const off = byName(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ messaging: async () => ({ provider: null, why: "project.json has no messaging key, so messaging is off" }) }) })));
  assert.equal(off["messaging (none)"].detail, "project.json has no messaging key, so messaging is off");
});

test("A11-162: the messaging plugin's rows stand beside its row, which passes when they do and fails with the first failing row's fix when one does not", async () => {
  const state = { provider: "telegram", enabled: true, settings: {} } as const;
  const rows = [{ name: "telegram token file", ok: true, detail: "/h/.config/agent-org/token is readable by no one else", fix: null }, { name: "telegram chat", ok: true, detail: "NOT YET PAIRED: run `agent-org messaging:pair`", fix: null }];
  const passing = await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ messaging: async () => state, messagingChecks: async () => rows }) }));
  assert.deepEqual(passing.filter(({ name }) => name.startsWith("telegram") || name.startsWith("messaging")).map(({ name, ok }) => [name, ok]), [["telegram token file", true], ["telegram chat", true], ["messaging (telegram)", true]]);
  assert.equal(byName(passing)["messaging (telegram)"].detail, "configured in project.json's messaging key, and its checks pass");
  const failing = byName(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ messaging: async () => state,
    messagingChecks: async () => [{ ...rows[0], ok: false, detail: "/h/.config/agent-org/token has mode 0644, not 0600", fix: "chmod 600 /h/.config/agent-org/token" }, rows[1]] }) })));
  assert.equal(failing["messaging (telegram)"].ok, false);
  assert.equal(failing["messaging (telegram)"].detail, "configured in project.json's messaging key: /h/.config/agent-org/token has mode 0644, not 0600");
  assert.equal(failing["messaging (telegram)"].fix, "chmod 600 /h/.config/agent-org/token");
});

test("A11-162: a messaging key the reader or the loader refuses is one failing row naming it, and a plugin that is switched off asks for no rows", async () => {
  const state = { provider: "telegram", enabled: true, settings: {} } as const;
  const refused = byName(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ messaging: async () => state,
    messagingChecks: async () => { throw new Error("project.json: messaging.tokenFile: `/etc/shadow` is not a file under ~/.config/agent-org/"); } }) })));
  assert.equal(refused["plugin telegram"].ok, false);
  assert.match(refused["plugin telegram"].detail, /messaging\.tokenFile: `\/etc\/shadow` is not a file under/);
  assert.equal(refused["messaging (telegram)"].ok, false);
  const disabled = byName(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ messaging: async () => ({ ...state, enabled: false }),
    messagingChecks: async () => { throw new Error("a disabled plugin is not asked"); } }) })));
  assert.deepEqual([disabled["messaging (telegram, disabled)"].ok, disabled["plugin telegram"]], [true, undefined]);
  assert.match(disabled["messaging (telegram, disabled)"].detail, /disabled: nothing is sent to the chairman and nothing is asked, and its settings are kept for `agent-org plugin enable`/);
});

// ---- A11-162 DONE-WHEN: switching exposure from tailscale to local is `agent-org plugin enable local` plus a restart, with doctor green

test("A11-162 done-when: `agent-org plugin enable local` takes a served board off the tailnet through the real plugin, and doctor is green before and after, asking Tailscale nothing after", async () => {
  const dir = mkdtempSync(join(tmpdir(), "switch-"));
  try {
    await assertSwitchToLocalIsGreen(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function assertSwitchToLocalIsGreen(dir: string): Promise<void> {
  // A `tailscale` on PATH that holds its serve config in a file, so the command (a process of its own, for the real loader) and this test see one machine.
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "tailscale"), `#!/bin/sh\nexec "${process.execPath}" "${fileURLToPath(new URL("../../plugins/tailscale/stub.ts", import.meta.url))}" "$@"\n`, { mode: 0o755 });
  const stateFile = join(dir, "tailscale.json");
  // The real loader's `exec` refuses `tailscale` under the test runner (A11-279): this test opts in on purpose, for the stand-in first on PATH.
  const environment = { PATH: `${bin}:${process.env.PATH ?? ""}`, TAILSCALE_STUB_STATE: stateFile, [TAILSCALE_OPT_IN_ENV]: "1" };
  const tailscale = (...args: string[]) => spawnSync("tailscale", args, { env: { ...process.env, ...environment }, encoding: "utf8" });
  const held = () => Object.keys(JSON.parse(readFileSync(stateFile, "utf8")).web as Record<string, unknown>);
  // The host: its exposure block names tailscale, over the ports and terminal the doctor tests use; the board is served as `agent-org start ui` and `start terminal` serve it.
  const hostPath = join(dir, "host.json");
  const served = JSON.parse(HOST);
  served.tickets.providers.exposure = { ...served.tickets.providers.exposure, provider: "tailscale" };
  writeFileSync(hostPath, JSON.stringify(served));
  assert.equal(tailscale("serve", "--bg", "--https=9443", "http://127.0.0.1:4801").status, 0);
  assert.equal(tailscale("serve", "--bg", "--https=9444", "http://127.0.0.1:7318").status, 0);
  const doctorOver = async (hostText: string, state: ReturnType<typeof freshState>, over: Partial<DoctorDeps> = {}) => {
    const programs = execOf();
    const stub = createTailscale(state);
    return diagnose(deps({ readFile: () => hostText, exec: (file, args) => (file === "tailscale" ? stub(file, args) : programs(file, args)), ...over }));
  };
  const before = await doctorOver(readFileSync(hostPath, "utf8"), JSON.parse(readFileSync(stateFile, "utf8")), { probe: async () => 200 });
  assert.deepEqual(before.filter((check) => !check.ok), [], "POSITIVE CONTROL: doctor is green while the board is served on the tailnet, so the green after is not an inert harness");
  assert.equal(byName(before)["exposure (tailscale)"].ok, true);
  assert.deepEqual(held().sort(), ["agents.tail1234.ts.net:9443", "agents.tail1234.ts.net:9444"]);

  const lines: string[] = [];
  const status = await withProcessEnv(environment, () => runPlugin(["enable", "local"], { hostPath, catalog: defaultCatalog(), log: (line) => lines.push(line), error: (line) => lines.push(line) }));
  assert.equal(status, 0, lines.join("\n"));
  assert.match(lines.join("\n"), /took this board's tailscale serve entries off the tailnet: ui \(port 9443\), terminal \(port 9444\)/);
  assert.deepEqual(held(), [], "both of this board's entries are gone from the tailnet");
  assert.equal(JSON.parse(readFileSync(hostPath, "utf8")).tickets.providers.exposure.provider, "local");
  assert.match(lines.join("\n"), /run `agent-org start instance`, `agent-org start ui` and `agent-org start terminal`/, "the restart it names");

  // The restart and the doctor ask Tailscale nothing: it is not the exposure now.
  const after = JSON.parse(readFileSync(stateFile, "utf8"));
  const calls = after.calls.length;
  const green = await doctorOver(readFileSync(hostPath, "utf8"), freshState(after));
  assert.deepEqual(green.filter((check) => !check.ok), [], "doctor is green once the exposure is local");
  assert.equal(byName(green)["exposure (local)"].ok, true);
  assert.equal(byName(green).tailscale, undefined, "and says nothing of the tailnet");
  assert.equal(after.calls.length, calls);
}

function withProcessEnv(environment: Record<string, string>, work: () => Promise<number>): Promise<number> {
  const saved = { PATH: process.env.PATH, TAILSCALE_STUB_STATE: process.env.TAILSCALE_STUB_STATE, [TAILSCALE_OPT_IN_ENV]: process.env[TAILSCALE_OPT_IN_ENV] };
  Object.assign(process.env, environment);
  return restoringProcessEnv(saved, work);
}

async function restoringProcessEnv(saved: Record<string, string | undefined>, work: () => Promise<number>): Promise<number> {
  try {
    return await work();
  } finally {
    process.env.PATH = saved.PATH;
    for (const name of ["TAILSCALE_STUB_STATE", TAILSCALE_OPT_IN_ENV] as const) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  }
}

// ---- A11-163: one section per plugin

/** The report's lines. */
const linesOf = (checks: Check[]): string[] => report(checks).split("\n");

test("A11-163: doctor prints a section per agent-org plugin in concern order, each headed by the concern, the plugin, its state and contract and where its code lives, with the plugin's checks beneath", async () => {
  const checks = await diagnose(deps());
  const lines = linesOf(checks);
  const headers = lines.filter((line) => /^[a-z][a-z ]*: /.test(line) && !/^(?:ok|FAIL) /.test(line));
  assert.deepEqual(headers, [
    "tracker: linear (enabled, contract 1.13, plugins/linear)",
    "code host: github (enabled, contract 4.8, plugins/github)",
    "publisher: none",
    "reviewer: none",
    "exposure: local (enabled, contract 1.1, plugins/local)",
    "messaging: none",
  ]);
  const tracker = lines.indexOf("tracker: linear (enabled, contract 1.13, plugins/linear)");
  assert.match(lines[tracker + 1], /^ {2}ok {4}tracker key: /, "the plugin's own checks are indented beneath its header");
  assert.match(lines[tracker + 2], /^ {2}ok {4}linear mcp: /);
  assert.match(lines[tracker + 3], /^ {2}ok {4}linear calls: /, "A11-359: the board's calls to Linear are the plugin's third row");
  assert.match(lines[tracker + 4], /^ {2}ok {4}ticket label: Ticket mode, which team FAKE has$/, "A11-500: the label `file_ticket` files with is the fourth");
  assert.match(lines[tracker + 5], /^ {2}ok {4}tracker \(linear\): /, "and the concern's row that summarises them closes the section");
  assert.match(lines[tracker - 1], /^ok {4}terminal answering: /, "the machine's checks stand outside the sections, before them");
  // A11-500: `repairAll` lets the first row that carries a fix decide it, so the service rows, which read each service's state, must come before the plugins' rows that carry the same start.
  const firstSectioned = checks.findIndex(({ section }) => section !== undefined);
  for (const name of ["instance service", "instance answering", "ui service", "ui answering", "terminal service", "terminal answering"]) {
    assert.ok(checks.findIndex((check) => check.name === name) < firstSectioned, `${name} comes before every plugin's rows`);
  }
  assert.deepEqual(lines.filter((line) => /^ok {4}(?:tracker key|tracker \(linear\))/.test(line)), [], "no plugin row is left outside its section");
});

test("A11-163: a disabled plugin's section says what the board does without it, and a concern with none says none", async () => {
  const host = hostWithProviders({ publish: { ...PUBLISH, enabled: false } });
  const lines = linesOf(await diagnose(deps({ readFile: () => host })));
  const at = lines.indexOf("publisher: slack (disabled, contract 1.1, plugins/slack)");
  assert.notEqual(at, -1);
  assert.equal(lines[at + 1], "  ok    publisher (slack, disabled): disabled: publishes nothing");
  assert.ok(lines.includes("reviewer: none"));
  assert.ok(lines.includes("  ok    reviewer (none): no block: the default, none, which starts no reviewer, applies"));
});

test("A11-163: a plugin that failed to load is a FAIL row in its own section with the reason and the fix, the other sections are as they were, and the exit status is the same as it was", async () => {
  const bundled = fakeOf("fake-tracker", { where: "bundled", dir: "/checkout/plugins/fake-tracker", entry: "index.ts" });
  const refusal = { plugin: "fake-tracker", concern: "tracker" as const, why: "plugin fake-tracker: index.ts must export create, doctorChecks and onboardSteps" };
  const plugins = fakeAgentOrgPlugins({ catalog: () => catalogWith([bundled]), load: async () => ({ loaded: [], unbuilt: [], refusals: [refusal] }) });
  const checks = await diagnose(deps({ readFile: () => hostWithProviders({ tracker: { provider: "fake-tracker" } }), agentOrgPlugins: plugins }));
  const lines = linesOf(checks);
  const at = lines.indexOf("tracker: fake-tracker (failed, contract 1.13, plugins/fake-tracker)");
  assert.notEqual(at, -1, `the header says failed: ${lines.filter((line) => /^tracker/.test(line)).join(" / ")}`);
  assert.equal(lines[at + 1], `  FAIL  plugin fake-tracker: ${refusal.why}`);
  assert.equal(lines[at + 2], "        fix: update agent-org, or the plugin");
  assert.match(lines[at + 3], /^ {2}FAIL {2}tracker \(fake-tracker\): /, "the concern's row fails with it");
  assert.ok(lines.includes("code host: github (enabled, contract 4.8, plugins/github)"), "the code host's section is untouched");
  assert.equal(checks.every((check) => check.ok), false, "a failing plugin fails the run");
  assert.equal((await diagnose(deps())).every((check) => check.ok), true, "and a working install is still green");
});

test("A11-163: what the registry refused, and a plugin that implements a major this release does not read, are failed sections too", async () => {
  const unread = fakeOf("fake-tracker", { contract: "2.0", where: "bundled", dir: "/checkout/plugins/far-future" });
  const refusals = [{ plugin: "linear-tools", why: "plugin linear-tools: package.json declares dependencies (left-pad), which a host's install does not install" }];
  const lines = linesOf(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ catalog: () => catalogWith([unread], refusals) }) })));
  const unreadAt = lines.indexOf("tracker: fake-tracker (failed, contract 2.0, plugins/far-future)");
  assert.notEqual(unreadAt, -1);
  assert.match(lines[unreadAt + 1], /^ {2}FAIL {2}plugin fake-tracker: plugin fake-tracker implements tracker contract 2\.0/);
  const refusedAt = lines.indexOf("refused by the registry");
  assert.equal(lines[refusedAt + 1], `  FAIL  plugin linear-tools: ${refusals[0].why}`);
  assert.equal(lines[refusedAt + 2], "        fix: fix the plugin's package.json, or remove the plugin");
});

test("A11-163: the messaging section is headed by its plugin, and a project with none says so", async () => {
  const state = { provider: "telegram", enabled: true, settings: {} } as const;
  const rows = [{ name: "telegram token file", ok: true, detail: "readable by no one else", fix: null }];
  const lines = linesOf(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ messaging: async () => state, messagingChecks: async () => rows }) })));
  const at = lines.indexOf("messaging: telegram (enabled, contract 1.1, plugins/telegram)");
  assert.deepEqual(lines.slice(at + 1, at + 3), ["  ok    telegram token file: readable by no one else", "  ok    messaging (telegram): configured in project.json's messaging key, and its checks pass"]);
});

test("A11-163: a messaging key that names a plugin the registry does not hold is a FAIL, in its own section, as it was; it is not read as no messaging", async () => {
  const state = { provider: "nope", enabled: true, settings: {} } as const;
  const checks = await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ messaging: async () => state, messagingChecks: async () => { throw new Error("messaging: no provider named nope is installed"); } }) }));
  const row = byName(checks);
  assertRow(row, "plugin nope", { ok: false, detail: "messaging: no provider named nope is installed" });
  assert.equal(row["messaging (nope)"].ok, false);
  assert.equal(checks.every((check) => check.ok), false, "so the run fails, as it did");
  assert.ok(linesOf(checks).includes("messaging: none"));
});

test("A11-163: a concern no plugin runs keeps its row when another plugin of it failed to load", async () => {
  const unread = fakeOf("fake-reviewer", { contract: "9.0", where: "bundled", dir: "/checkout/plugins/far-future" });
  const checks = byName(await diagnose(deps({ agentOrgPlugins: fakeAgentOrgPlugins({ catalog: () => catalogWith([unread]) }) })));
  assertRow(checks, "plugin fake-reviewer", { ok: false });
  assertRow(checks, "reviewer (none)", { ok: true });
});

test("A11-163: a host file the reader refuses still shows the messaging rows, as it always did", async () => {
  const state = { provider: "telegram", enabled: true, settings: {} } as const;
  const refusedText = JSON.stringify({ tickets: { port: "x" } });
  const checks = byName(await diagnose(deps({ readFile: () => refusedText, agentOrgPlugins: fakeAgentOrgPlugins({ messaging: async () => state,
    messagingChecks: async () => [{ name: "telegram token file", ok: false, detail: "mode 0644", fix: "chmod 600 the token" }] }) })));
  assert.equal(checks["host file"].ok, false);
  assertRow(checks, "telegram token file", { ok: false });
  assertRow(checks, "messaging (telegram)", { ok: false, fix: "chmod 600 the token" });
});

// A11-161: reviews required, and no reviewer to do them. The reviewer's section fails, naming the command that puts one back; a machine that does not require one says nothing more.
test("A11-161: with reviews required and the reviewer switched off, the reviewer section fails with `agent-org plugin enable atomic`; with none installed it says `agent-org plugin install atomic`", async () => {
  const disabled = byName(await diagnose(deps({ readFile: () => hostWithProviders({ reviewer: { provider: "atomic", enabled: false } }) })));
  assertRow(disabled, "reviewer (atomic, disabled)", { ok: false, detail: "reviews are required and the reviewer is off: starts no reviewer", fix: "agent-org plugin enable atomic" });
  const none = byName(await diagnose(deps({ readFile: () => hostWithProviders({ reviewer: { provider: "none", required: true } }) })));
  assertRow(none, "reviewer (none)", { ok: false, detail: "reviews are required and the reviewer is off: starts no reviewer", fix: "agent-org plugin install atomic" });
  assert.equal(disabled["host file"].ok, true, "the host file itself reads");
});

test("A11-161: a machine that does not require a reviewer passes with none or with it switched off, and says it starts none", async () => {
  const none = byName(await diagnose(deps()));
  assertRow(none, "reviewer (none)", { ok: true, detail: /starts no reviewer/ });
  const people = byName(await diagnose(deps({ readFile: () => hostWithProviders({ reviewer: { provider: "atomic", enabled: false, required: false } }) })));
  assertRow(people, "reviewer (atomic, disabled)", { ok: true, detail: "disabled: starts no reviewer" });
  const enabled = byName(await diagnose(deps({ readFile: () => hostWithProviders({ reviewer: { provider: "atomic" } }) })));
  assertRow(enabled, "reviewer (atomic)", { ok: true });
});

test("A11-161: reviews required with a reviewer that is on is not the failure: it is the reviewer's own checks that decide (its gate, Codex)", async () => {
  const refusing = byName(await diagnose(deps({ readFile: () => hostWithProviders({ reviewer: { provider: "atomic", required: true } }), reviewing: gateLoads("the gate's modules do not load") })));
  assertRow(refusing, "reviewer (atomic)", { ok: false, detail: /the gate's modules do not load/ });
  assert.equal(refusing["reviewer (atomic)"].fix, "fix what it names: no reviewer starts while the gate does not load", "the fix is the gate's, not the enable command: the reviewer is enabled");
});

test("A11-172: doctor hands the code host the review claim's identities (reviewer writes, scheduler reads) only on a machine that starts a reviewer", async () => {
  const claimed = async (host: string) => {
    let seen: unknown = "never asked";
    const plugins = fakeAgentOrgPlugins({ load: (providers, catalog, pluginDeps, blocks) => { seen = pluginDeps.policy.claimIdentities.map(({ role, access }) => `${role}:${access}`); return loadEnabled(providers, catalog, pluginDeps, undefined, blocks); } });
    await diagnose(deps({ readFile: () => host, agentOrgPlugins: plugins }));
    return seen;
  };
  const withReviewer = (tickets: Record<string, unknown>) => JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { ...tickets, providers: { ...JSON.parse(HOST).tickets.providers, reviewer: { provider: "atomic" } } } });
  assert.deepEqual(await claimed(withReviewer({ drafts: false })), ["reviewer:write", "scheduler:read"]);
  assert.deepEqual(await claimed(withReviewer({ drafts: true })), [], "drafts are not reviewed, so nothing is claimed");
  assert.deepEqual(await claimed(HOST), [], "a machine with no reviewer has no claim to check");
});

// A11-184: herdr's side of the install -- its claude and codex integrations fail when not current, an opencode integration herdr does not list WARNS with the herdr upgrade as its fix, and herdr and its plugins warn when behind.
const web = (ref: string | null) => JSON.stringify([{ plugin_id: "devswha.herdr-web-ui", plugin_root: "/h/p/devswha.herdr-web-ui-1", source: { kind: "github", owner: "devswha", repo: "herdr-web-ui", ...(ref === null ? {} : { requested_ref: ref }), resolved_commit: "35bf28fa1234567890" } }]);
const SEEN: HerdrStatusFile = { kind: "status", status: { checkedAt: "2026-10-24T09:50:00.000Z", herdr: { newest: "0.9.5" }, plugins: [{ repo: "devswha/herdr-web-ui", newest: "v0.4.13" }] } };
const herdrRows = async (over: Partial<DoctorDeps>) => byName(await diagnose(deps(over)));

test("A11-184: doctor fails the claude integration when outdated and the codex integration when missing, each naming its install command; an opencode integration herdr does not list WARNS with the herdr upgrade as its fix, for a herdr build that predates OpenCode cannot be taught by the install; all three current pass", async () => {
  const broken = await herdrRows({ herdrIntegrations: integrationsSaying("claude: outdated (v8 < v10)\ncodex: not installed (/h/.codex/herdr-agent-state.sh)\n") });
  assert.deepEqual([broken["herdr claude integration"].ok, broken["herdr claude integration"].detail], [false, "outdated (v8 < v10)"]);
  assert.match(broken["herdr claude integration"].fix ?? "", /run `herdr integration install claude`/);
  assert.deepEqual([broken["herdr codex integration"].ok, broken["herdr codex integration"].detail], [false, "not installed"]);
  assert.match(broken["herdr codex integration"].fix ?? "", /run `herdr integration install codex`/);
  assert.deepEqual([broken["herdr opencode integration"].ok, broken["herdr opencode integration"].warning], [true, true]);
  assert.equal(broken["herdr opencode integration"].detail, "not listed by herdr: this herdr build predates the opencode integration, so no opencode worker can run on it");
  assert.equal(broken["herdr opencode integration"].fix, PINNED_STEP(LINUX_HAND));
  assert.ok(!(broken["herdr opencode integration"].fix ?? "").includes("herdr integration install"), "the install command is not the fix for a herdr that does not know the name");
  const current = await herdrRows({});
  assert.deepEqual([current["herdr claude integration"].ok, current["herdr claude integration"].detail, current["herdr codex integration"].detail, current["herdr opencode integration"].detail], [true, "current (v10)", "current (v8)", "current (v13)"]);
  assert.equal(current["herdr claude integration"].warning, undefined);
});

test("A11-184: a herdr integration status that cannot be read is one failed row naming all three install commands", async () => {
  const rows = await herdrRows({ herdrIntegrations: () => ({ status: null, stdout: "", stderr: "spawn herdr ENOENT" }) });
  assert.equal(rows["herdr claude integration"], undefined);
  assert.equal(rows["herdr integrations"].ok, false);
  assert.equal(rows["herdr integrations"].detail, "`herdr integration status` cannot be read: spawn herdr ENOENT");
  assert.equal(rows["herdr integrations"].fix, "run `herdr integration install claude` and `herdr integration install codex` and `herdr integration install opencode`");
});

test("A11-184: with no herdr on PATH the herdr row fails and the integration, version and plugin rows are not asked", async () => {
  const rows = await herdrRows({ which: (name) => (name === "herdr" ? null : `/home/me/.local/bin/${name}`), herdrIntegrations: () => { throw new Error("not asked"); }, herdrPlugins: () => web(null) });
  assert.equal(rows.herdr.ok, false);
  assert.deepEqual(Object.keys(rows).filter((name) => name.startsWith("herdr ")).filter((name) => name !== "herdr service" && name !== "herdr scope"), []);
});

const PINNED_STEP = (hand: string) => `at a quiet moment, with no live run on the board, run \`${hand}\`, then \`agent-org stop herdr\` and \`agent-org start herdr\`: every pane restarts once`;
const LINUX_HAND = "mkdir -p ~/.local/bin && curl -fsSL https://github.com/herdrdev/herdr/releases/download/v0.9.3/herdr-linux-x86_64 -o ~/.local/bin/herdr.download && chmod +x ~/.local/bin/herdr.download && mv ~/.local/bin/herdr.download ~/.local/bin/herdr";

test("A11-223: doctor reports herdr's version against the one this release pins: at the pin it is ok, and the newest release is told for information only", async () => {
  const checks = await diagnose(deps({ herdrStatus: () => SEEN }));
  const row = byName(checks)["herdr version"];
  assert.deepEqual([row.ok, row.warning, row.fix, row.detail], [true, undefined, null, "herdr 0.9.3, the version this release pins (herdr 0.9.5 is out; the pin moves with an agent-org release)"]);
  assert.ok(checks.every((check) => check.ok));
  const quiet = byName(await diagnose(deps({ herdrStatus: () => ({ kind: "absent" }) })))["herdr version"];
  assert.deepEqual([quiet.ok, quiet.warning, quiet.detail], [true, undefined, "herdr 0.9.3, the version this release pins"]);
});

test("A11-223: a herdr newer or older than the pin is a warning with the pinned step, never `herdr update`, and the exit code is unchanged", async () => {
  for (const [printed, detail] of [["herdr 0.9.5", "herdr 0.9.5, this release pins 0.9.3"], ["herdr 0.9.1", "herdr 0.9.1, this release pins 0.9.3"]] as const) await assertPinWarning(printed, detail);
});

async function assertPinWarning(printed: string, detail: string): Promise<void> {
  const checks = await diagnose(deps({ herdrStatus: () => SEEN, herdrVersion: () => printed }));
  const row = byName(checks)["herdr version"];
  assert.deepEqual([row.ok, row.warning, row.detail], [true, true, detail]);
  assert.equal(row.fix, PINNED_STEP(LINUX_HAND));
  assert.ok(!(row.fix ?? "").includes("herdr update"));
  assert.ok(checks.every((check) => check.ok), "nothing else fails, so doctor exits 0");
  assert.match(report(checks), new RegExp(`^WARN {2}herdr version: ${detail.replaceAll(".", "\\.")}\\n {6}fix: at a quiet moment`, "m"));
}

test("A11-223: the pinned step names the build of the machine doctor runs on", async () => {
  const mac = byName(await diagnose(deps({ herdrVersion: () => "herdr 0.9.5", platform: "darwin", arch: "arm64" })))["herdr version"];
  assert.match(mac.fix ?? "", /v0\.9\.3\/herdr-macos-aarch64 /);
});

test("A11-184: with no status file yet, or one that could not read the newest version, the plugins are ok and say the newest is not known, and herdr's own row does not depend on it", async () => {
  const absent = await herdrRows({ herdrPlugins: () => web(null) });
  assert.deepEqual([absent["herdr version"].ok, absent["herdr version"].warning], [true, undefined]);
  assert.deepEqual([absent["herdr plugin devswha/herdr-web-ui"].warning, absent["herdr plugin devswha/herdr-web-ui"].detail], [undefined, "at @35bf28fa; the newest release is not known until `agent-org update` has run"]);
  const why: HerdrStatusFile = { kind: "status", status: { checkedAt: "2026-10-24T09:50:00.000Z", herdr: { why: "herdr.dev answered 503" }, plugins: [{ repo: "devswha/herdr-web-ui", why: "devswha/herdr-web-ui has no release tag" }] } };
  const unread = await herdrRows({ herdrStatus: () => why, herdrPlugins: () => web(null) });
  assert.equal(unread["herdr version"].detail, "herdr 0.9.3, the version this release pins");
  assert.equal(unread["herdr version"].warning, undefined);
  assert.equal(unread["herdr plugin devswha/herdr-web-ui"].warning, undefined);
});

test("A11-223: doctor's herdr fix gives the command, not just 'install herdr': onboard, and the pinned hand command for this machine", async () => {
  const rows = await herdrRows({ which: (name) => (name === "herdr" ? null : `/home/me/.local/bin/${name}`) });
  assert.equal(rows.herdr.ok, false);
  assert.equal(rows.herdr.detail, "`herdr` is not on PATH");
  assert.equal(rows.herdr.fix, `run \`agent-org onboard\`, which installs herdr 0.9.3, or by hand: \`${LINUX_HAND}\``);
  const mac = (await herdrRows({ which: (name) => (name === "herdr" ? null : `/home/me/.local/bin/${name}`), platform: "darwin", arch: "arm64" })).herdr;
  assert.match(mac.fix ?? "", /v0\.9\.3\/herdr-macos-aarch64 -o ~\/\.local\/bin\/herdr\.download/);
});

test("A11-184: doctor warns when an installed herdr plugin is behind its newest release tag, with the command that moves it; at the newest tag it passes, and a plugin that is not installed has no row", async () => {
  const pinned = (await herdrRows({ herdrStatus: () => SEEN, herdrPlugins: () => web(null) }))["herdr plugin devswha/herdr-web-ui"];
  assert.deepEqual([pinned.ok, pinned.warning, pinned.detail], [true, true, "at @35bf28fa, the newest release is v0.4.13"]);
  assert.equal(pinned.fix, "run `agent-org update`, which moves it, or `herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y`");
  const older = (await herdrRows({ herdrStatus: () => SEEN, herdrPlugins: () => web("v0.4.12") }))["herdr plugin devswha/herdr-web-ui"];
  assert.deepEqual([older.warning, older.detail], [true, "at v0.4.12, the newest release is v0.4.13"]);
  const current = (await herdrRows({ herdrStatus: () => SEEN, herdrPlugins: () => web("v0.4.13") }))["herdr plugin devswha/herdr-web-ui"];
  assert.deepEqual([current.ok, current.warning, current.detail], [true, undefined, "at v0.4.13, which is the newest release"]);
  assert.equal((await herdrRows({ herdrStatus: () => SEEN }))["herdr plugin devswha/herdr-web-ui"], undefined, "no plugins.json lists it");
});

// A11-287: the web UI's manifest id changed at v0.4.16 and herdr kept both entries; the row reads the current copy by its source, warns on an older copy, and fails on a recorded failure.
const copy = (id: string, ref: string, at: number) => ({ plugin_id: id, plugin_root: `/h/p/${id}-1`, source: { kind: "github", owner: "devswha", repo: "herdr-web-ui", requested_ref: ref, resolved_commit: "35bf28fa1234567890", installed_unix_ms: at } });
const WEB = "herdr plugin devswha/herdr-web-ui";
const newestSeen = (newest: string, failed?: { command: string; tag: string; output: string; at: string }): HerdrStatusFile => ({
  kind: "status", status: { checkedAt: "2026-10-25T09:50:00.000Z", herdr: { newest: "0.9.5" }, plugins: [{ repo: "devswha/herdr-web-ui", newest, ...(failed === undefined ? {} : { failed }) }] },
});

test("A11-287: with the old and the renamed entry listed, doctor reads the newest one and is ok once it is at the newest release and the old one is gone", async () => {
  const renamed = JSON.stringify([copy("devswha.ovis", "v0.4.16", 2)]);
  const row = (await herdrRows({ herdrStatus: () => newestSeen("v0.4.16"), herdrPlugins: () => renamed }))[WEB];
  assert.deepEqual([row.ok, row.warning, row.detail, row.fix], [true, undefined, "at v0.4.16, which is the newest release", null]);
  const both = JSON.stringify([copy("devswha.herdr-web-ui", "v0.4.13", 1), copy("devswha.ovis", "v0.4.16", 2)]);
  const behindRow = (await herdrRows({ herdrStatus: () => newestSeen("v0.4.17"), herdrPlugins: () => both }))[WEB];
  assert.deepEqual([behindRow.warning, behindRow.detail], [true, "at v0.4.16, the newest release is v0.4.17"], "the old entry at v0.4.13 is not the one read");
});

test("A11-287: an older copy still listed beside the newest one is a warning naming the uninstall of each", async () => {
  const both = JSON.stringify([copy("devswha.herdr-web-ui", "v0.4.13", 1), copy("devswha.ovis", "v0.4.16", 2)]);
  const row = (await herdrRows({ herdrStatus: () => newestSeen("v0.4.16"), herdrPlugins: () => both }))[WEB];
  assert.deepEqual([row.ok, row.warning, row.detail], [true, true, "at v0.4.16, and an older copy is still listed: devswha.herdr-web-ui"]);
  assert.equal(row.fix, "run `herdr plugin uninstall devswha.herdr-web-ui`, which `agent-org update` also runs");
  const unknown = (await herdrRows({ herdrPlugins: () => both }))[WEB];
  assert.deepEqual([unknown.warning, unknown.detail], [true, "at v0.4.16, and an older copy is still listed: devswha.herdr-web-ui"], "whether or not the newest release is known");
});

test("A11-287: a step the last update recorded as not taking for the newest release is a failed row naming the command and the last line of herdr's output; for an older release it is not", async () => {
  const failed = { command: "herdr plugin install devswha/herdr-web-ui --ref v0.4.16 -y", tag: "v0.4.16", output: "bun install\nerror: bun install failed", at: "2026-10-25T09:50:00.000Z" };
  const old = JSON.stringify([copy("devswha.herdr-web-ui", "v0.4.13", 1)]);
  const row = (await herdrRows({ herdrStatus: () => newestSeen("v0.4.16", failed), herdrPlugins: () => old }))[WEB];
  assert.deepEqual([row.ok, row.detail], [false, "at v0.4.13, the newest release is v0.4.16, and `herdr plugin install devswha/herdr-web-ui --ref v0.4.16 -y` did not take: error: bun install failed"]);
  assert.equal(row.fix, "run `herdr plugin install devswha/herdr-web-ui --ref v0.4.16 -y` by hand and read its output; `agent-org update` tries it again each run, and stops reporting this once it takes");
  const newer = (await herdrRows({ herdrStatus: () => newestSeen("v0.4.17", failed), herdrPlugins: () => old }))[WEB];
  assert.deepEqual([newer.ok, newer.warning], [true, true], "a newer release is out: the update tries it, so this is the ordinary warning");
});

test("A11-500: an installed herdr plugin whose folder has no node_modules or no dist fails, whatever release it is at (A11-469)", async () => {
  const gone = (missing: readonly string[]) => (path: string) => !missing.some((folder) => path === `/h/p/devswha.herdr-web-ui-1/${folder}`);
  const both = (await herdrRows({ herdrStatus: () => SEEN, herdrPlugins: () => web("v0.4.13"), exists: gone(["node_modules", "dist"]) }))[WEB];
  assert.deepEqual([both.ok, both.detail, both.fix], [false, "at v0.4.13, and its folder /h/p/devswha.herdr-web-ui-1 has no node_modules and no dist, so it cannot run", "run `agent-org doctor --fix`, which installs bun when this machine has none and reinstalls it; `agent-org update` reinstalls it too where bun is installed"]);
  const dist = (await herdrRows({ herdrStatus: () => SEEN, herdrPlugins: () => web("v0.4.12"), exists: gone(["dist"]) }))[WEB];
  assert.deepEqual([dist.ok, dist.detail], [false, "at v0.4.12, and its folder /h/p/devswha.herdr-web-ui-1 has no dist, so it cannot run"], "the missing build is the row, not the warning that it is behind");
  const built = (await herdrRows({ herdrStatus: () => SEEN, herdrPlugins: () => web("v0.4.13") }))[WEB];
  assert.deepEqual([built.ok, built.warning], [true, undefined]);
});

test("A11-184: a herdr status file that cannot be read fails one row, with the command that writes it again", async () => {
  const row = (await herdrRows({ herdrStatus: () => ({ kind: "unreadable", why: "it is not valid JSON" }) }))["herdr status"];
  assert.deepEqual([row.ok, row.detail, row.fix], [false, "the herdr status file cannot be read: it is not valid JSON", "run `agent-org update`, which writes the file again, or check its permissions"]);
});

// A11-191: the running version should have the UI build its release ships, and doctor FAILS when it does not (A11-266).
const LOOKED = "/home/me/.agent-org/tool/versions/v0.290.0/ui-build";
const uiBuildOf = (reading: Partial<ReturnType<DoctorDeps["uiBuild"]>>): DoctorDeps["uiBuild"] => () => ({ found: null, declared: true, looked: LOOKED, version: "v0.290.0", ...reading });

test("A11-191: doctor's ui build row is ok, naming the folder / is served from, when the build is there", async () => {
  const checks = byName(await diagnose(deps({ uiBuild: uiBuildOf({ found: LOOKED }) })));
  assert.deepEqual(checks["ui build"], { name: "ui build", ok: true, detail: `/ is served from ${LOOKED}`, fix: null });
});

test("A11-191: a version whose release declares a UI build and has none fails, says where it looked, and the fix is `agent-org doctor --fix`, which fetches it now", async () => {
  const checks = byName(await diagnose(deps({ uiBuild: uiBuildOf({}) })));
  assert.deepEqual(checks["ui build"], {
    name: "ui build", ok: false, fix: "run `agent-org doctor --fix`, which fetches it now (or `agent-org update`)",
    detail: `v0.290.0 should have a UI build and none is in ${LOOKED}, so / shows the missing-build page`,
  });
  assert.match(report(Object.values(checks)), /FAIL {2}ui build: v0\.290\.0 should have a UI build and none is in .*\n {6}fix: run `agent-org doctor --fix`, which fetches it now \(or `agent-org update`\)/);
});

test("A11-191: a checkout's fix is to build it, and the main channel's is to move to a release, which has a build to fetch", async () => {
  const checkout = byName(await diagnose(deps({ uiBuild: uiBuildOf({ version: null, looked: "/src/agent-org/ui-build" }) })))["ui build"];
  assert.equal(checkout.ok, false);
  assert.equal(checkout.fix, "run `pnpm ui:build`");
  assert.match(checkout.detail, /^this version should have a UI build and none is in \/src\/agent-org\/ui-build/);
  const main = byName(await diagnose(deps({ uiBuild: uiBuildOf({ version: "main-1a2b3c4d" }) })))["ui build"];
  assert.equal(main.ok, false);
  assert.equal(main.fix, "main has no release to fetch a UI build from: run `agent-org update --channel release`, which moves to the newest release");
});

test("A11-191: a version whose release declares no UI build is ok, and says so, and a build that is there is ok whatever the release declares", async () => {
  const undeclared = byName(await diagnose(deps({ uiBuild: uiBuildOf({ declared: false }) })))["ui build"];
  assert.deepEqual(undeclared, { name: "ui build", ok: true, detail: "this version ships no UI build", fix: null });
  const dev = byName(await diagnose(deps({ uiBuild: uiBuildOf({ declared: false, found: "/src/agent-org/ui/dist", version: null }) })))["ui build"];
  assert.equal(dev.detail, "/ is served from /src/agent-org/ui/dist");
  assert.equal(dev.warning, undefined);
});

// A11-241: herdr refusing to start the reviewer is shown in doctor with herdr's reason, rather than retried in silence.
const ATOMIC = hostWithProviders({ reviewer: { provider: "atomic" } });
const REFUSED_START: DoctorDeps["reviewerRefusals"] = () => [{ url: "https://github.com/a11ign/announcement-emulator/pull/11", head: "1a2b3c4d5e6f", count: 3,
  reason: 'herdr refused to start "reviewer-announcement-emulator-11" (invalid_agent_name: agent name must start with a lowercase letter and contain only lowercase letters, digits, \'-\' or \'_\' (1-32 characters))' }];

test("A11-241: a reviewer start herdr refused fails `reviewer starts`, naming the pull request, its head, how often, and herdr's reason, which is the fix; the reviewer's row says so too", async () => {
  const checks = byName(await diagnose(deps({ readFile: () => ATOMIC, reviewerRefusals: REFUSED_START })));
  assertRow(checks, "reviewer starts", { ok: false,
    detail: /^a11ign\/announcement-emulator #11 at 1a2b3c4d refused 3 times: herdr refused to start "reviewer-announcement-emulator-11" \(invalid_agent_name: agent name must start with a lowercase letter/,
    fix: /^herdr refused to start "reviewer-announcement-emulator-11" \(invalid_agent_name: .*\): fix what herdr says, and the board starts the reviewer again on its next sweep$/ });
  assert.equal(checks["reviewer (atomic)"].ok, false, "the provider's row summarises it");
  assert.match(checks["reviewer (atomic)"].detail, /invalid_agent_name/);
});

test("A11-241: `reviewer starts` passes while herdr refuses nothing, and a machine with no reviewer has no such row, whatever its memory holds", async () => {
  assertRow(byName(await diagnose(deps({ readFile: () => ATOMIC }))), "reviewer starts", { ok: true, detail: "herdr has refused no reviewer start" });
  const none = byName(await diagnose(deps({ reviewerRefusals: REFUSED_START })));
  assert.equal(none["reviewer starts"], undefined);
  assert.equal(none["reviewer (none)"].ok, true);
});

test("A11-241: the refusals doctor reads are the ones the pool wrote to its reviewer memory file, split into pull request and head", () => {
  const stateDir = tmpDirForFile("doctor-refusals-");
  const key = "https://github.com/a11ign/announcement-emulator/pull/11@1a2b3c4d5e6f";
  writeReviewerMemory(reviewerMemoryPath(stateDir), { ...noReviewerMemory(), refusals: new Map([[key, { reason: "herdr refused to start \"r\" (no)", count: 2 }]]) });
  assert.deepEqual(defaultDoctorDeps().reviewerRefusals(stateDir), [{ url: "https://github.com/a11ign/announcement-emulator/pull/11", head: "1a2b3c4d5e6f", count: 2, reason: "herdr refused to start \"r\" (no)" }]);
  assert.deepEqual(defaultDoctorDeps().reviewerRefusals(join(stateDir, "absent")), [], "no memory file is nothing refused");
});

// A11-300: a test that flakes three times in seven days is listed by doctor as needing a fix.
const FLAKY: DoctorDeps["flakes"] = () => ({ limit: 3, days: 7, tests: [{ test: "src/packaging/region-paths-checkout.test.ts > a checkout leaves nothing behind", check: "suite (2)", count: 3, last: NOW, runs: ["https://github.com/a11ign/agent-org/actions/runs/40382975143/job/2"] }] });

test("A11-300: `flaky tests` passes while no test has flaked three times in seven days, and warns, naming each test and how often it flaked, when one has", async () => {
  assertRow(byName(await diagnose(deps())), "flaky tests", { ok: true, detail: "no test has flaked 3 times in 7 days" });
  const flaky = byName(await diagnose(deps({ flakes: FLAKY })));
  assertRow(flaky, "flaky tests", { ok: true, detail: "src/packaging/region-paths-checkout.test.ts > a checkout leaves nothing behind (suite (2)) flaked 3 times", fix: /needs a fix: the chairman's session files a ticket for each one listed/ });
  assert.equal(flaky["flaky tests"].warning, true, "a warning, not a failure: the install works, so the exit code is unchanged");
  assert.match(report(Object.values(flaky)), /WARN/);
});

test("A11-300: an unreadable flake log FAILS the `flaky tests` row, saying why and what to do, rather than reading as no flaky test", async () => {
  const unreadable: DoctorDeps["flakes"] = (stateDir) => ({ limit: 3, days: 7, tests: [], unreadable: `${flakesPath(stateDir)} is not JSON (Unexpected token)` });
  const checks = byName(await diagnose(deps({ flakes: unreadable })));
  assertRow(checks, "flaky tests", { ok: false, detail: /flakes\.json is not JSON/, fix: /mend or move .*flakes\.json: the board records no flake while it cannot be read/ });
  const stateDir = tmpDirForFile("doctor-flakes-bad-");
  mkdirSync(join(stateDir, "tickets"), { recursive: true });
  writeFileSync(flakesPath(stateDir), "{ not a list");
  assert.match(defaultDoctorDeps().flakes(stateDir).unreadable ?? "", /is not JSON/, "the real reading says it too");
});

test("A11-300: the flakes doctor reads are the ones the pool wrote to flakes.json in the board's state, three in seven days", () => {
  const stateDir = tmpDirForFile("doctor-flakes-");
  const at = Date.now();
  const flake = (days: number): Flake => ({ test: "a.test.ts > one", check: "suite (2)", run: `https://github.com/a11ign/agent-org/actions/runs/${days}/job/1`, head: "fc707690".padEnd(40, "0"), pull: "https://github.com/a11ign/agent-org/pull/1946", at: at - days * 86_400_000 });
  recordFlakes(flakesPath(stateDir), [flake(1), flake(2)], at);
  assert.deepEqual(defaultDoctorDeps().flakes(stateDir).tests, [], "two flakes are not enough");
  recordFlakes(flakesPath(stateDir), [flake(3)], at);
  assert.deepEqual(defaultDoctorDeps().flakes(stateDir).tests.map(({ test, count }) => [test, count]), [["a.test.ts > one", 3]]);
  assert.deepEqual(defaultDoctorDeps().flakes(join(stateDir, "absent")).tests, [], "no log is nothing flaky");
});

// A11-285: the `agent-org` the person's shell runs is the installed tool. Every reading is injected; the row's logic is in shell-command.test.ts.
const OLD_ALIAS = { kind: "alias", said: "node ~/old/agent-org/src/bin.ts", launcher: null, copyRoot: "/home/me/old/agent-org", defined: { file: "/home/me/.zshrc", line: 42 }, comparison: { kind: "older", copy: "v0.276.0", installed: "v0.304.1" }, noInstall: false } as const satisfies ShellReading;

test("A11-285: doctor's `agent-org command` row comes straight after the launcher row, and passes for the shim", async () => {
  const checks = await diagnose(deps());
  const at = checks.findIndex((check) => check.name === "launcher");
  assert.equal(checks[at + 1].name, "agent-org command");
  assert.equal(checks[at + 1].ok, true);
  assert.match(checks[at + 1].detail, /runs the installed tool through ~\/\.agent-org\/tool\/current/);
});

/** Doctor's `agent-org command` row for a shell that answers `reading`. */
const commandRow = async (reading: ShellReading, over: Partial<DoctorDeps> = {}) => byName(await diagnose(deps({ shellCommand: () => reading, ...over })))["agent-org command"];

test("A11-285: an alias to an old checkout fails doctor, naming the line, both versions and the fix", async () => {
  const row = await commandRow(OLD_ALIAS);
  assert.equal(row.ok, false);
  assert.match(row.detail, /an alias, defined at ~\/\.zshrc:42; it runs ~\/old\/agent-org \(v0\.276\.0, against the installed v0\.304\.1\)/);
  assert.match(row.fix ?? "", /^run `node ~\/\.agent-org\/tool\/current\/src\/bin\.ts command:check --fix`/);
});

test("A11-285: a shell that cannot be asked is a warning row that passes, with the command that shows what it runs", async () => {
  const row = await commandRow({ kind: "unreadable", reason: "/bin/zsh could not be asked" });
  assert.deepEqual([row.ok, row.warning], [true, true]);
  assert.equal(row.fix, "run `type agent-org` in your shell to see what it runs");
});

test("A11-285: a development checkout host.json names as devTool passes when it is at least as new, and fails when it is not named", async () => {
  const dev: ShellReading = { ...OLD_ALIAS, copyRoot: "/home/me/src/agent-org", comparison: { kind: "newer-or-same", copy: "main@1a2b3c4", installed: "v0.304.1" } };
  const named = await commandRow(dev, { readFile: () => JSON.stringify({ ...JSON.parse(HOST), devTool: "/home/me/src/agent-org" }) });
  assert.equal(named.ok, true, named.detail);
  assert.equal((await commandRow(dev)).ok, false);
});

// A11-355: every live repository of the organisation with no clone is listed, as a warning the board answers by cloning it
test("A11-355: doctor lists every live organisation repository with no clone, as a warning that says the board clones them", async () => {
  const asked: string[][] = [];
  const checks = byName(await diagnose(deps({ unclonedRepositories: (clones) => { asked.push(Object.keys(clones)); return { uncloned: ["acme/corpus", "acme/.github"] }; } })));
  const row = checks["organisation clones"];
  assert.deepEqual([row.ok, row.warning], [true, true], "a warning: the board clones each one, so an install is not stopped");
  assert.equal(row.detail, "2 live repositories of the organisation have no clone: acme/corpus, acme/.github");
  assert.match(row.fix ?? "", /the board clones each one on its next sweep \(every few minutes\), and the moment a plan or a worker names it/);
  assert.equal(asked.length, 1, "it is asked of the host file's own clones");
});

test("A11-355: doctor says one repository in the singular, passes when none lacks a clone, and says when the organisation cannot be listed", async () => {
  const row = async (reading: ReturnType<NonNullable<DoctorDeps["unclonedRepositories"]>> | Error) => byName(await diagnose(deps({ unclonedRepositories: () => { if (reading instanceof Error) throw reading; return reading; } })))["organisation clones"];
  assert.equal((await row({ uncloned: ["acme/corpus"] })).detail, "1 live repository of the organisation has no clone: acme/corpus");
  const none = await row({ uncloned: [] });
  assert.deepEqual([none.ok, none.warning, none.detail], [true, undefined, "every live repository of the organisation has a clone"]);
  const unreadable = await row({ unreadable: "the repositories of acme could not be listed" });
  assert.deepEqual([unreadable.ok, unreadable.warning], [true, true]);
  assert.match(unreadable.detail, /could not be listed \(the repositories of acme could not be listed\), so doctor cannot say which have no clone/);
  assert.match((await row(new Error("gh is not signed in\nsecond line"))).detail, /could not be listed \(gh is not signed in\)/, "a throw is said by its first line");
  assert.equal(byName(await diagnose(deps()))["organisation clones"], undefined, "a doctor given no reading asks nothing of the organisation");
});

// A11-292: every repository the project declares must have a clone that a reviewer's label resolves to. A key the label cannot carry, or a clone the host lists under neither the key nor the name, is a repository nobody reviews.
const withClones = (clones: Record<string, string>) => JSON.stringify({ ...JSON.parse(HOST_WITH_PROJECT), clones });
const DECLARED: DoctorDeps["declaredRepositories"] = async () => [{ key: "", repo: "a11ign/a11ign" }, { key: "agent-org", repo: "a11ign/agent-org" }, { key: "github", repo: "a11ign/.github" }];
const cloneRows = (checks: Awaited<ReturnType<typeof diagnose>>) => checks.filter((check) => check.name.startsWith("clone of "));

test("A11-292: doctor passes a declared repository whose clone the host lists under its NAME, and says which label found it; the primary needs none", async () => {
  const rows = cloneRows(await diagnose(deps({ readFile: () => withClones({ "agent-org": "/c/agent-org", ".github": "/c/github" }), declaredRepositories: DECLARED })));
  assert.deepEqual(rows.map((row) => [row.name, row.ok]), [["clone of a11ign/agent-org", true], ["clone of a11ign/.github", true]], "one row per keyed repository, and none for the primary");
  assert.equal(rows[1].detail, "/c/github, found from the reviewer label `reviewer-github-1`");
});

test("A11-360: doctor fails a `clones` entry that is no repository (not a declared key or name, and its origin names none), and passes one a remote or the declaration names", async () => {
  const remotes: Record<string, string> = { "/c/stopgap": "https://github.com/a11ign/.github.git" };
  const rows = (await diagnose(deps({ readFile: () => withClones({ "agent-org": "/c/agent-org", ".github": "/c/github", stopgap: "/c/stopgap", bogus: "/c/bogus" }), declaredRepositories: DECLARED, cloneRemotes: async () => (path) => remotes[path] }))).filter((check) => check.name.startsWith("clone ") && !check.name.startsWith("clone of "));
  assert.deepEqual(rows.map((row) => row.name), ["clone bogus"], "only the entry that names no repository");
  assert.match(rows[0].detail, /`bogus` in `clones` is no repository/);
  const unasked = (await diagnose(deps({ readFile: () => withClones({ bogus: "/c/bogus" }), declaredRepositories: DECLARED }))).filter((check) => check.name === "clone bogus");
  assert.deepEqual(unasked, [], "a doctor given no remote reader asks nothing");
});

test("A11-292: doctor fails a declared repository with no clone under its key or its name, and names both and the entry that fixes it", async () => {
  const rows = cloneRows(await diagnose(deps({ readFile: () => withClones({ "agent-org": "/c/agent-org" }), declaredRepositories: DECLARED })));
  const github = rows.find((row) => row.name === "clone of a11ign/.github")!;
  assert.equal(github.ok, false);
  assert.equal(github.detail, "host.json `clones` has no clone for a11ign/.github under `github` or `.github`, so a reviewer of it has no checkout");
  assert.equal(github.fix, 'add `".github": "<absolute path of the clone>"` to `clones` in the host file');
  assert.equal(rows.find((row) => row.name === "clone of a11ign/agent-org")!.ok, true, "a repository that has one still passes");
});

test("A11-292: doctor fails a declared key that does not round-trip through a reviewer's label, even when its clone is listed", async () => {
  const keys: DoctorDeps["declaredRepositories"] = async () => [{ key: ".github", repo: "a11ign/.github" }, { key: "lab-2", repo: "a11ign/lab" }, { key: "Lab", repo: "a11ign/Lab" }];
  const rows = cloneRows(await diagnose(deps({ readFile: () => withClones({ ".github": "/c/github", "lab-2": "/c/lab", Lab: "/c/Lab" }), declaredRepositories: keys })));
  assert.equal(rows.length, 3);
  for (const row of rows) assertKeyRefused(row);
});

function assertKeyRefused(row: Awaited<ReturnType<typeof diagnose>>[number]): void {
  assert.equal(row.ok, false, row.name);
  assert.match(row.detail, /does not survive a reviewer's label: `reviewer-.+-1` reads back as no reviewer, so no pull request of a11ign\/.+ is reviewed$/);
  assert.match(row.fix ?? "", /^give a11ign\/.+ a key of lower-case letters, digits and hyphens that does not end in `-<digits>`, in `code` of project.json$/);
}

test("A11-292: doctor asks the project's repositories only of a host that has a project, and says when the declaration cannot be read", async () => {
  assert.deepEqual(cloneRows(await diagnose(deps({ readFile: () => HOST, declaredRepositories: DECLARED }))), [], "a ticket-only host declares no repository");
  const unread = await diagnose(deps({ readFile: () => withClones({ netbox: "/src/netbox" }), declaredRepositories: async () => { throw new Error("ENOENT: project.json\nsecond line"); } }));
  assertRow(byName(unread), "repository clones", { ok: false, detail: "the project's repositories cannot be read (ENOENT: project.json)" });
});

test("A11-292: the doctor and onboard import on a machine where no project resolves, so the doctor can still say so", () => {
  for (const file of ["doctor.ts", "onboard.ts"]) assertImportsWithNoProject(file);
});

function assertImportsWithNoProject(file: string): void {
  const url = new URL(`./${file}`, import.meta.url).href;
  const imported = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(url)});`],
    { env: { PATH: process.env.PATH ?? "", HOME: "/nonexistent", AGENT_ORG_HOST: "/nonexistent/host.json" }, encoding: "utf8", cwd: "/" });
  assert.equal(imported.status, 0, `${file}: ${imported.stderr.split("\n").find((line) => /Error|REFUSED/.test(line)) ?? imported.stderr}`);
}

// A11-298: a queued run that has waited more than two hours on the same ticket is listed, with what it waits on and whether that ticket can move.
const longWait = (key: string, on: string, { moves, kind = "files" }: { moves: boolean; kind?: "blocker" | "files" }) => ({ key, on, kind, since: Date.UTC(2026, 9, 25, 13, 0, 0), holder: { moves, words: `${on} is ${moves ? "In progress" : "Blocked"}, so it ${moves ? "can" : "cannot"} move by itself` } });

test("A11-298: doctor lists each wait of more than two hours as a warning, with what it waits on and whether that ticket can move", async () => {
  const at = Date.UTC(2026, 9, 25, 13, 0, 0) + 31 * HOUR;
  const checks = byName(await diagnose(deps({ now: () => at, longWaits: () => [longWait("A11-229", "A11-232", { moves: false }), longWait("A11-254", "A11-300", { moves: true, kind: "blocker" })] })));
  const [files, blocker] = [checks["long wait A11-229"], checks["long wait A11-254"]];
  assert.deepEqual([files.ok, files.warning, blocker.ok, blocker.warning], [true, true, true, true], "a wait is not a failure");
  assert.deepEqual([files.detail, blocker.detail], [
    "A11-229 has waited 31 h 0 min on A11-232's files: A11-232 is Blocked, so it cannot move by itself.",
    "A11-254 has waited 31 h 0 min on A11-300, which blocks it: A11-300 is In progress, so it can move by itself.",
  ]);
  assert.match(files.fix ?? "", /^A11-232 cannot move by itself: finish it, or remove the run holding the files$/);
  assert.match(blocker.fix ?? "", /^it ends when A11-300 is done; if it should not block, remove the blocker relation in the tracker$/);
});

test("A11-298: doctor says nothing of waits when none is long, or the queue cannot be read", async () => {
  const longWaitRows = async (over: Parameters<typeof deps>[0]) => Object.keys(byName(await diagnose(deps(over)))).filter((name) => name.startsWith("long wait"));
  assert.deepEqual([await longWaitRows(undefined), await longWaitRows({ longWaits: () => null })], [[], []]);
});

// A11-363: the board's rolling health figures and the watchdog's record, flagged where they are over their limits.
const FIGURES: HealthFigures = {
  at: 0, uptimeMs: 3_600_000, loop: { lastMinute: { p50Ms: 1, p99Ms: 18 }, lastHour: { p50Ms: 2, p99Ms: 40 } }, syncHolds: { lastHour: 2, holdMs: 100 },
  calls: { linear: { calls: 400, failures: 2, failuresPer100: 0.5 }, github: { calls: 1_000, failures: 0, failuresPer100: 0 }, herdr: { calls: 600, failures: 0, failuresPer100: 0 } },
  outsideCalls: { calls: 2_000, failures: 2, failuresPer100: 0.1 },
  runs: { sinceLastStartMs: 60_000, startable: 0, freeSlots: 1, starting: 0, oldestStartingMs: null, holding: null }, fill: { sinceLastCompletedMs: 3_000, lastEarlyReturn: null, held: [] },
};
const boardRows = async (over: Partial<DoctorDeps>) => Object.entries(byName(await diagnose(deps(over)))).filter(([name]) => name.startsWith("board "));

test("A11-363: doctor says one ok row when the board's figures are under their limits and the watchdog has restarted nothing", async () => {
  const rows = await boardRows({ boardFigures: async () => FIGURES });
  assert.deepEqual(rows.map(([name, check]) => [name, check.ok, check.warning]), [["board health", true, undefined]]);
  assert.match(rows[0]![1].detail, /loop p99 18 ms over the last minute and 40 ms over the last hour, and no call failure rate over 1%/);
});

test("A11-363: doctor warns for a loop p99 over 100 ms, call failures over 1%, and any watchdog restart in the last day, one row each, with the numbers", async () => {
  const sick: HealthFigures = { ...FIGURES, loop: { lastMinute: { p50Ms: 1, p99Ms: 1_200 }, lastHour: { p50Ms: 2, p99Ms: 40 } }, calls: { ...FIGURES.calls, linear: { calls: 100, failures: 4, failuresPer100: 4 } } };
  const watchdog = { restartsLastHour: 1, restartsLastDay: 2, restartsTotal: 5, last: { at: 1, reason: "no-answer" as const, detail: "/api/health has not answered for 31 s (ECONNREFUSED)" } };
  const rows = await boardRows({ boardFigures: async () => sick, watchdog: () => watchdog });
  assert.deepEqual(rows.map(([name, check]) => [name, check.ok, check.warning]), [["board loop", true, true], ["board calls", true, true], ["board watchdog", true, true]], "warnings: the exit code is the same");
  assert.deepEqual(rows.map(([, check]) => check.detail), [
    "Event loop lag p99 is 1.2 s over the last minute, over 100 ms: background work is holding the board",
    "Linear calls fail 4 in 100 (4 of 100 in the last hour), over 1",
    "The watchdog restarted the board 2 times in the last day; the last was for no-answer: /api/health has not answered for 31 s (ECONNREFUSED)",
  ]);
});

test("A11-363: a watchdog restart is flagged even when the instance is not running, and an instance that serves no figures says nothing of them", async () => {
  const watchdog = { restartsLastHour: 1, restartsLastDay: 1, restartsTotal: 1, last: { at: 1, reason: "no-fill" as const, detail: "no fill() pass has completed for 5.2 min" } };
  assert.deepEqual((await boardRows({ serviceState: (name) => (name === "instance" ? "stopped" : "running"), boardFigures: async () => { throw new Error("must not be asked"); }, watchdog: () => watchdog })).map(([name]) => name), ["board watchdog"]);
  assert.deepEqual(await boardRows({ boardFigures: async () => null, watchdog: () => null }), []);
});

// A11-366: the open board-reliability tickets, with their figures as the board serves them now.
test("A11-366: doctor lists each open reliability ticket with its current figure, and warns for one at its threshold", async () => {
  const spec = { figure: "sync-holds", threshold: 10, windowMs: 86_400_000 } as const;
  const watch = (key: string, state: "open" | "held") => ({ key, title: `Title ${key}`, url: null, spec, origin: "ticket" as const, state, reads: 0, reopens: 0 });
  const rows = Object.entries(byName(await diagnose(deps({ boardFigures: async () => ({ ...FIGURES, syncHolds: { lastHour: 14, holdMs: 100 } }), reliabilityWatches: () => [watch("A11-282", "open"), watch("A11-300", "held")] })))).filter(([name]) => name.startsWith("reliability "));
  assert.deepEqual(rows.map(([name, check]) => [name, check.ok, check.warning]), [["reliability A11-282", true, true]], "the held ticket is not listed");
  assert.match(rows[0]![1].detail, /synchronous holds under 10 an hour, for 1d; synchronous holds 14 an hour now; not closed yet/);
  assert.deepEqual(Object.keys(byName(await diagnose(deps({ reliabilityWatches: () => null })))).filter((name) => name.startsWith("reliability ")), [], "no record, no rows");
  let asks = 0;
  await diagnose(deps({ boardFigures: async () => { asks += 1; return FIGURES; }, reliabilityWatches: () => [watch("A11-282", "open")] }));
  assert.equal(asks, 1, "the board's health rows and the reliability rows share one read of /api/health");
});

test("A11-363: a watchdog service that is not registered is a warning with the command that registers it, not a failure that exits 1 on every machine the update has not reached", async () => {
  const off = byName(await diagnose(deps({ serviceState: (name) => (name === "watchdog" ? "not-registered" : "running") })))["watchdog service"];
  assert.deepEqual([off.ok, off.warning, off.fix], [true, true, "run `agent-org start watchdog`"]);
  assert.match(off.detail, /not registered, so a stalled board waits for a person to restart it/);
  assert.match(byName(await diagnose(deps()))["watchdog service"].detail, /restarts the instance when it stalls/);
});

test("A11-363: doctor warns that the watchdog's record cannot be read, rather than showing no restarts", async () => {
  const rows = await boardRows({ watchdog: () => ({ restartsLastHour: 0, restartsLastDay: 0, restartsTotal: 0, last: null, unreadable: "Unexpected token in JSON" }) });
  assert.deepEqual(rows.map(([name, check]) => [name, check.warning, check.detail]), [["board watchdog", true, "The watchdog's record cannot be read (Unexpected token in JSON), so its restarts are not counted"]]);
});

// A11-500: each fixable row carries the repair that runs its fix, through the injected seams, and `repairAll` runs it. A row whose fix is a person's names its escalation item.
const DONE = { status: 0, stdout: "", stderr: "" };

/** What `doctor --fix` runs on a machine read as `over`, and the lines it says. */
async function repairedOn(over: Partial<DoctorDeps>, { host = HOST, runsLive = false, context = "doctor" }: { host?: string; runsLive?: boolean; context?: RepairContext } = {}): Promise<{ calls: string[]; lines: string[] }> {
  const { calls, seams } = recordingSeams(host);
  const lines = await repairAll(await diagnose(deps({ ...over, repairs: seams })), { context, dryRun: false, runsLive: () => runsLive });
  return { calls, lines };
}

/** Seams that record what each repair would run, as one line each, and answer that it worked. */
function recordingSeams(host = HOST): { calls: string[]; seams: RepairSeams } {
  const calls: string[] = [];
  return {
    calls,
    seams: {
      agentOrg: async (args) => { calls.push(`agent-org ${args.join(" ")}`); return DONE; },
      run: async (file, args, cwd) => { calls.push(`${file} ${args.join(" ")}${cwd === undefined ? "" : ` in ${cwd}`}`); return DONE; },
      installHerdr: async () => { calls.push("install herdr"); return { path: "/home/me/.local/bin/herdr", version: "0.9.3" }; },
      moveAside: (path) => { calls.push(`move aside ${path}`); return `${path}.aside`; },
      editHostFile: (edits) => { const made = edits(JSON.parse(host) as Record<string, unknown>); calls.push(`edit host ${JSON.stringify(made)}`); return made.length === 0 ? null : "/home/me/host.json.before"; },
      fetchUiBuild: () => { calls.push("fetch ui build"); return { line: "fetched", failed: false }; },
      cloneRepository: async (repo) => { calls.push(`clone ${repo}`); return repo.split("/")[1]; },
      reinstallHerdrPlugin: async (repo) => { calls.push(`reinstall herdr plugin ${repo}`); return `reinstalled ${repo}`; },
    },
  };
}

test("A11-500: a healthy machine has nothing to repair", async () => {
  assert.deepEqual(await repairedOn({}), { calls: [], lines: [] });
});

test("A11-500: a service not registered, refused or not answering is started, and one started by hand is left alone", async () => {
  const unregistered = await repairedOn({ serviceState: () => "not-registered", answers: async () => false, healthy: async () => false });
  assert.deepEqual(unregistered.calls, ["agent-org start instance", "agent-org start ui", "agent-org start terminal", "agent-org start auto-update", "agent-org start watchdog"]);
  const refused = await repairedOn({ unitProblem: (name) => (name === "ui" ? "bad-setting: Unknown key" : null) });
  assert.deepEqual(refused.calls, ["agent-org start ui"]);
  const silent = await repairedOn({ answers: async (port) => port === 4801 });
  assert.deepEqual(silent.calls, ["agent-org start instance"], "a registered instance that does not answer is restarted by its start");
  const byHand = await repairedOn({ serviceState: (name) => (name === "ui" ? "not-registered" : "running") });
  assert.deepEqual(byHand.calls, [], "something answers on the ui's port: which process to stop is not known, so nothing is started over it");
});

test("A11-500: herdr missing is installed at the pin, its service and scope are started, and the --move waits for a quiet board", async () => {
  assert.deepEqual((await repairedOn({ which: (name) => (name === "herdr" ? null : `/home/me/.local/bin/${name}`) })).calls, ["install herdr"]);
  const noServer = await repairedOn({ herdrPlace: () => ({ kind: "none" }), serviceState: (name) => (name === "herdr" ? "not-registered" : "running") });
  assert.deepEqual(noServer.calls, ["agent-org start herdr"]);
  const inInstance = { herdrPlace: (): HerdrPlace => ({ kind: "instance", where: "/user.slice/agent-org.service" }) };
  assert.deepEqual((await repairedOn(inInstance)).calls, ["agent-org start herdr --move"]);
  const live = await repairedOn(inInstance, { runsLive: true });
  assert.deepEqual(live.calls, []);
  assert.match(live.lines.join("\n"), /waits until no run is live.*herdr scope/);
});

test("A11-500: herdr's integrations are installed as the update installs them, and an unreadable herdr status runs the update", async () => {
  const outdated = await repairedOn({ herdrIntegrations: integrationsSaying(INTEGRATIONS.replace("claude: current (v10)", "claude: outdated (v8 < v10)")) });
  assert.deepEqual(outdated.calls, ["herdr integration install claude"]);
  const unreadable = await repairedOn({ herdrIntegrations: () => ({ status: 1, stdout: "", stderr: "herdr: no server" }) });
  assert.deepEqual(unreadable.calls, ["herdr integration install claude", "herdr integration install codex", "herdr integration install opencode"]);
  assert.deepEqual((await repairedOn({ herdrStatus: () => ({ kind: "unreadable", why: "not JSON" }) })).calls, ["agent-org update"]);
  const unlisted = await repairedOn({ herdrIntegrations: integrationsSaying("claude: current (v10)\ncodex: current (v8)\n") });
  assert.deepEqual(unlisted.calls, [], "the unlisted opencode integration warns and repairs nothing");
});

test("A11-500: a herdr plugin whose build is gone is reinstalled, and a step the update recorded as failing runs the update, which tries it again", async () => {
  const unbuilt = await repairedOn({ herdrPlugins: () => web("v0.4.13"), exists: (path) => !path.endsWith("/dist") });
  assert.deepEqual(unbuilt.calls, ["reinstall herdr plugin devswha/herdr-web-ui"]);
  assert.deepEqual(unbuilt.lines, ["repaired herdr plugin devswha/herdr-web-ui: reinstalled devswha/herdr-web-ui"]);
  const inUpdate = await repairedOn({ herdrPlugins: () => web("v0.4.13"), exists: (path) => !path.endsWith("/dist") }, { context: "update" });
  assert.deepEqual(inUpdate.calls, [], "the update's own upkeep reinstalls it: no second build in the same run");
  assert.match(inUpdate.lines.join("\n"), /^left to the update that is running now: herdr plugin devswha\/herdr-web-ui: /);
  const failed = { command: "herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y", tag: "v0.4.13", output: "error: bun install failed", at: "2026-10-25T09:50:00.000Z" };
  const recorded = await repairedOn({ herdrPlugins: () => web("v0.4.12"), herdrStatus: () => newestSeen("v0.4.13", failed) });
  assert.deepEqual(recorded.calls, ["agent-org update"]);
});

test("A11-500: herdr at another version than its pin is frozen, and left for a person", async () => {
  const { calls, lines } = await repairedOn({ herdrVersion: () => "herdr 0.9.1" });
  assert.deepEqual(calls, []);
  assert.match(lines.join("\n"), /^left for a person \(frozen\): herdr version: /);
});

test("A11-500: the drain record, the update status and an install behind are repaired by the update", async () => {
  assert.deepEqual((await repairedOn({ drain: () => ({ kind: "unreadable", why: "not JSON" }) })).calls, ["agent-org update"]);
  assert.deepEqual((await repairedOn({ updateStatus: () => ({ kind: "unreadable", why: "not JSON" }) })).calls, ["agent-org update"]);
  const behind = { kind: "status", status: { channel: "release", installed: "v0.300.0", latest: "v0.301.0", latestSince: "2026-10-17T00:00:00.000Z", checkedAt: "2026-10-18T09:50:00.000Z" } } as unknown as StatusFile;
  assert.deepEqual((await repairedOn({ updateStatus: () => behind })).calls, ["agent-org update"]);
});

test("A11-500: an unreadable flake log is moved aside, so the board starts a new one", async () => {
  const { calls } = await repairedOn({ flakes: () => ({ limit: 3, days: 7, tests: [], unreadable: "not JSON" }) });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^move aside .*\/tickets\/flakes\.json$/);
});

test("A11-500: a ticket writer that cannot read the tracker has its read tools added to the tracker's connectors", async () => {
  const host = hostWith({ writer: { run: "Run the a11ign:create-ticket skill for this request: {request}, in {dir}." }, connectors: ["^mcp__claude_ai_Linear__save_"], terminal: TERMINAL });
  const { calls } = await repairedOn({ readFile: (path) => (path.endsWith("host.json") ? host : HOST) }, { host });
  assert.equal(calls.length, 1);
  const [edit] = JSON.parse(calls[0].replace(/^edit host /, "")) as { path: string[]; value: string[] }[];
  assert.deepEqual(edit.path, ["tickets", "connectors"], "the old key the file holds them under");
  assert.equal(edit.value[0], "^mcp__claude_ai_Linear__save_", "what was there is kept");
  assert.ok(edit.value.length > 1 && edit.value.slice(1).every((pattern) => /^\^mcp__.*\$$/.test(pattern)), "each read tool is added as an exact pattern");
});

test("A11-500: tickets.terminal unset is written as onboard writes it", async () => {
  const host = hostWithProviders({ exposure: { provider: "local", port: 4800, uiPort: 4801 } });
  const { calls } = await repairedOn({ readFile: (path) => (path.endsWith("host.json") ? host : HOST) }, { host });
  assert.deepEqual(calls, [`edit host ${JSON.stringify([{ path: ["tickets", "providers", "exposure", "terminal"], value: TERMINAL }])}`]);
});

/** A project that declares `a11ign/widgets`, which the host file holds no clone of. */
const DECLARES_WIDGETS: Partial<DoctorDeps> = { readFile: (path) => (path.endsWith("host.json") ? HOST_WITH_PROJECT : HOST), declaredRepositories: async () => [{ key: "widgets", repo: "a11ign/widgets" }] };

/** What `doctor --fix` says on that project when the clone fails with `why`. */
async function cloneFailing(why: string): Promise<string[]> {
  const { seams } = recordingSeams();
  const refusing = { ...seams, cloneRepository: () => Promise.reject(new Error(why)) };
  return repairAll(await diagnose(deps({ ...DECLARES_WIDGETS, repairs: refusing })), { context: "doctor", dryRun: false, runsLive: () => false });
}

test("A11-500: a declared repository with no clone is cloned, and a clone the code host refuses is left for a person (access)", async () => {
  assert.deepEqual((await repairedOn(DECLARES_WIDGETS)).calls, ["clone a11ign/widgets"]);
  const lines = await cloneFailing("remote: Repository not found.");
  assert.ok(lines.includes("could not repair clone of a11ign/widgets: left for a person (access): the clone of a11ign/widgets failed: remote: Repository not found."), lines.join("\n"));
});

test("A11-500: an organisation that cannot be listed is left for a person (access)", async () => {
  const { calls, lines } = await repairedOn({ unclonedRepositories: () => ({ unreadable: "HTTP 401" }) });
  assert.deepEqual(calls, []);
  assert.match(lines.join("\n"), /^left for a person \(access\): organisation clones: /);
});

test("A11-500: the UI build is fetched for a release, built in a checkout, and left alone on main", async () => {
  const missing = (version: string | null) => ({ uiBuild: () => ({ found: null, declared: true, looked: "/tool/ui-build", version }) });
  assert.deepEqual((await repairedOn(missing("v0.280.0"))).calls, ["fetch ui build"]);
  assert.equal((await repairedOn(missing(null))).calls.length, 1);
  assert.match((await repairedOn(missing(null))).calls[0], /^pnpm ui:build in /);
  assert.deepEqual((await repairedOn(missing("main-1a2b3c4d"))).calls, [], "leaving main is the person's choice of channel");
});

test("A11-500: a missing browser is downloaded, and missing system libraries are left for a person (access)", async () => {
  const missing: ChromiumReport = { builds: [{ build: "chromium", binary: null, missing: [] }, BROWSERS_READY.builds[1]], unchecked: null };
  const download = await repairedOn({ chromium: () => missing });
  assert.equal(download.calls.length, 1);
  assert.match(download.calls[0], /^node .*playwright-core\/cli\.js install chromium$/);
  const lacking: ChromiumReport = { builds: [BROWSERS_READY.builds[0], { build: "chromium-headless-shell", binary: "/cache/shell", missing: ["libcups.so.2"] }], unchecked: null };
  const root = await repairedOn({ chromium: () => lacking });
  assert.deepEqual(root.calls, []);
  assert.match(root.lines.join("\n"), /^left for a person \(access\): chromium headless shell: /);
  assert.deepEqual((await repairedOn({ chromium: () => ({ builds: [], unchecked: "no playwright-core" }) })).calls, ["agent-org update"]);
});

test("A11-500: a shell that runs another copy of agent-org is repaired by command:check --fix", async () => {
  assert.deepEqual((await repairedOn({ shellCommand: () => OLD_ALIAS })).calls, ["agent-org command:check --fix"]);
});

test("A11-500: a passing row carries no repair, and a reader given no seams gets none but the escalation items", async () => {
  const checks = await diagnose(deps({ serviceState: () => "not-registered", answers: async () => false, herdrVersion: () => "herdr 0.9.1" }));
  assert.ok(checks.filter((check) => check.ok && check.warning !== true).every((check) => check.repair === undefined));
  assert.deepEqual(checks.filter((check) => check.repair !== undefined).map((check) => [check.name, check.repair?.item]), [["herdr version", "frozen"]]);
});

test("A11-500: a host file edit never writes a provider block with no provider: with none, the repair fails and says onboard writes it", async () => {
  const writer = { run: "Run the a11ign:create-ticket skill for this request: {request}, in {dir}." };
  const noBlock = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { writer, providers: { exposure: { provider: "local", port: 4800, uiPort: 4801 } } } });
  const { calls, lines } = await repairedOn({ readFile: (path) => (path.endsWith("host.json") ? noBlock : HOST) }, { host: noBlock });
  assert.ok(lines.some((line) => line.startsWith("could not repair ticket writer: the host file has no tracker block that names its provider")), lines.join("\n"));
  assert.deepEqual(calls, [`edit host ${JSON.stringify([{ path: ["tickets", "providers", "exposure", "terminal"], value: TERMINAL }])}`], "only the terminal is written: the exposure block names its provider");
  const noExposure = JSON.stringify({ clones: { netbox: "/src/netbox" }, tickets: { providers: { tracker: { provider: "linear", key: { keychain: "agent-org-linear" }, ticketLabel: "Ticket mode" } } } });
  const terminal = await repairedOn({ readFile: (path) => (path.endsWith("host.json") ? noExposure : HOST) }, { host: noExposure });
  assert.ok(terminal.lines.some((line) => line.startsWith("could not repair terminal address: the host file has no exposure block that names its provider")), terminal.lines.join("\n"));
  assert.ok(!terminal.calls.some((call) => call.startsWith("edit host")));
});

test("A11-500: the connectors are added to both lists the tracker's patterns are read from, so the two never differ", async () => {
  const { connectorEdits } = await import("./doctor.ts");
  const host = { tickets: { connectors: ["^a$"], providers: { tracker: { provider: "linear", connectors: ["^a$"] } } } };
  assert.deepEqual(connectorEdits(host, ["^a$", "^b$"]), [
    { path: ["tickets", "providers", "tracker", "connectors"], value: ["^a$", "^b$"] },
    { path: ["tickets", "connectors"], value: ["^a$", "^b$"] },
  ]);
  assert.deepEqual(connectorEdits({ tickets: { providers: { tracker: { provider: "linear" } } } }, ["^b$"]), [{ path: ["tickets", "providers", "tracker", "connectors"], value: ["^b$"] }]);
  assert.deepEqual(connectorEdits(host, ["^a$"]), []);
});

test("A11-500: a running instance that does not answer is restarted only with no live run; one that is not running is started at once", async () => {
  const silent = { answers: async (port: number) => port === 4801 };
  const live = await repairedOn(silent, { runsLive: true });
  assert.deepEqual(live.calls, [], "a restart of the instance would end the runs in it");
  assert.match(live.lines.join("\n"), /waits until no run is live.*instance answering/);
  assert.deepEqual((await repairedOn(silent)).calls, ["agent-org start instance"]);
  const down = await repairedOn({ serviceState: (name) => (name === "instance" ? "not-registered" : "running"), answers: async (port) => port === 4801 }, { runsLive: true });
  assert.deepEqual(down.calls, ["agent-org start instance"], "an instance that is not running has no run to interrupt");
});

test("A11-500: a service that is not running is started by doctor --fix, and left as it is by the update, since it may be a person's choice", async () => {
  const stopped = { serviceState: (name: ServiceName): ServiceState => (name === "ui" ? "stopped" : "running"), answers: async (port: number) => port !== 4801 };
  assert.deepEqual((await repairedOn(stopped)).calls, ["agent-org start ui"]);
  const byUpdate = await repairedOn(stopped, { context: "update" });
  assert.deepEqual(byUpdate.calls, [], "the update undoes no `agent-org stop`");
  assert.match(byUpdate.lines.join("\n"), /left as it is by the update.*ui answering/);
  const optedOut = { serviceState: (name: ServiceName): ServiceState => (name === "terminal" || name === "auto-update" ? "not-registered" : "running"), healthy: async () => false };
  assert.deepEqual((await repairedOn(optedOut, { context: "update" })).calls, [], "`onboard --no-terminal` and `--no-auto-update` are not undone by the update");
  assert.deepEqual((await repairedOn(optedOut)).calls, ["agent-org start terminal", "agent-org start auto-update"]);
  const silentUi = { answers: async (port: number) => port !== 4801 };
  assert.deepEqual((await repairedOn(silentUi, { context: "update" })).calls, ["agent-org start ui"], "a running ui that does not answer is restarted by the update");
});

test("A11-500: only a clone the code host refuses is left for a person (access)", async () => {
  const lines = await cloneFailing("the clone of a11ign/widgets took more than 600 seconds");
  assert.ok(lines.includes("could not repair clone of a11ign/widgets: the clone of a11ign/widgets failed: the clone of a11ign/widgets took more than 600 seconds"), lines.join("\n"));
});

test("A11-500: a host file the reader refuses for another reason, with no old key, is not said to be repaired", async () => {
  const dir = tmpDirForFile("doctor-host-nothing-");
  const path = join(dir, "host.json");
  writeFileSync(path, "{}\n");
  const { seams } = recordingSeams();
  const lines = await repairAll(await diagnose(deps({ env: { AGENT_ORG_HOST: path, HOME: "/home/me", CODEX_HOME }, readFile: (file) => readFileSync(file, "utf8"), repairs: seams })), { context: "doctor", dryRun: false, runsLive: () => false });
  const hostLine = lines.find((line) => line.includes("host file:")) ?? "";
  assert.match(hostLine, /^could not repair host file: .*nothing is written/, lines.join("\n"));
  assert.equal(readFileSync(path, "utf8"), "{}\n", "the file is left as it was");
});

test("A11-500: a host file the reader refuses still carries the old keys' move, as --fix always ran it", async () => {
  const { seams } = recordingSeams();
  const checks = byName(await diagnose(deps({ readFile: () => "{ not json", repairs: seams })));
  assert.equal(checks["host file"].ok, false);
  assert.equal(checks["host file"].repair?.says, "move the old keys into tickets.providers, keeping the old host file beside it");
});
