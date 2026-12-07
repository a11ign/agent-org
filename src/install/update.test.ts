// no-token: none -- git runs in a remote this file builds; the dependency installs and the services are stand-ins (`update-fixture.ts`)
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { herdrWiring, runUpdate, STARTING_POLL_MS, STARTING_WAIT_MS, update, UpdateRefusal, watchdogWiring } from "./update.ts";
import { readLiveRuns, readStartingRuns } from "./instance-queue.ts";
import { currentVersionName } from "./tool-install.ts";
import { pluginUpkeep } from "./plugin-upkeep.ts";
import { fakePluginDeps } from "../plugins/fakes/deps.ts";
import type { PluginDeps, RepairRuns } from "../plugins/manifest.ts";
import type { RepairableRow } from "./doctor-repair.ts";
import { parseTicketSettings } from "../ticket-mode/settings.ts";
import { stubServices, updateFixture } from "./update-fixture.ts";
import { herdrStatusPath, readHerdrStatus } from "./herdr-upkeep.ts";
import { unitFor, type RunResult } from "./service.ts";
import { herdrConfigDir } from "./terminal.ts";
import { bsdtarLikeExec, publishUiAsset, startReleaseServer } from "./fixtures/release-server.ts";
import { swapCurrent, uiBuildReleased } from "./tool-install.ts";

test("update moves to the newest release by numeric order, and restarts only the service that was running", () => {
  const rig = installed({ states: { instance: "running", ui: "stopped" } });
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  assert.equal(currentVersionName(rig.tool), "v0.10.0", "v0.10.0 is newer than v0.2.0, which a lexical sort gets backwards");
  assert.deepEqual(rig.restarted, ["instance"]);
});

test("update --version moves to that release, and restarts nothing when no service runs", () => {
  const rig = installed({ states: { instance: "stopped" } });
  update({ version: "v0.2.0", channel: "release" }, rig.deps());
  assert.equal(currentVersionName(rig.tool), "v0.2.0");
  assert.deepEqual(rig.restarted, []);
});

test("update at the release it is at restarts nothing, builds nothing, and says nothing is newer", () => {
  const rig = installed();
  update({ version: undefined, channel: "release" }, rig.deps());
  rig.restarted.length = 0;
  rig.installs.length = 0;
  rig.said.length = 0;
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), false);
  assert.deepEqual([rig.restarted, rig.installs], [[], []]);
  assert.deepEqual(rig.said, ["agent-org is at v0.10.0: nothing newer"]);
});

test("a host.json toolVersion pins the release when no --version is given, and --version wins", () => {
  const rig = installed();
  update({ version: undefined, channel: "release" }, rig.deps({ pinned: () => "v0.2.0" }));
  assert.equal(currentVersionName(rig.tool), "v0.2.0");
  update({ version: "v0.10.0", channel: "release" }, rig.deps({ pinned: () => "v0.2.0" }));
  assert.equal(currentVersionName(rig.tool), "v0.10.0");
});

test("update refuses a tag that is not a release, --version with --channel main, a release the remote does not hold, and says it does not fall back to main", () => {
  const rig = installed();
  assert.throws(() => update({ version: "v0.2", channel: "release" }, rig.deps()), /not a release tag/);
  assert.throws(() => update({ version: "v0.2.0", channel: "main" }, rig.deps()), /give one of them/);
  assert.throws(() => update({ version: "v9.9.9", channel: "release" }, rig.deps()), /v9\.9\.9 is not a release it holds.*does not fall back to main/);
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
});

test("the status the update leaves says what is installed and what is newest, with the date it was cut", () => {
  const rig = installed();
  update({ version: undefined, channel: "release" }, rig.deps());
  const status = rig.statuses.at(-1);
  assert.deepEqual([status?.channel, status?.installed, status?.latest], ["release", "v0.10.0", "v0.10.0"]);
  assert.match(status?.latestSince ?? "", /^\d{4}-\d{2}-\d{2}T/);
});

// A11-90: a status that cannot be written must not leave a moved install's services on the old modules.
test("A11-90: a status that cannot be written after the move still restarts the services that ran the old version", () => {
  const rig = installed({ states: { instance: "running", ui: "running" } });
  assert.throws(() => update({ version: undefined, channel: "release" }, rig.deps({ status: { write: () => { throw new Error("EACCES: status"); } } })), /EACCES: status/);
  assert.equal(currentVersionName(rig.tool), "v0.10.0");
  assert.deepEqual(rig.restarted, ["instance", "ui"]);
});

test("update restarts the services that run the tool, not herdr, the web terminal or the auto-update timer that ran it", () => {
  const rig = installed({ states: { herdr: "running", instance: "running", ui: "running", terminal: "running", "auto-update": "running" } });
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  assert.deepEqual(rig.restarted, ["instance", "ui"]);
});

/** A host file naming a state directory with a `tickets` folder for the queue file, and a maker of queue entries: what the readers of the queue file are tested against. */
function queueDirectory(prefix: string) {
  const root = tmpDir(prefix);
  const host = join(root, "host.json");
  const stateDir = join(root, "state");
  writeFileSync(host, JSON.stringify({ clones: { a: "/r/a" }, stateDir }));
  mkdirSync(join(stateDir, "tickets"), { recursive: true });
  const entry = (key: string, phase: string, batch?: string) => ({ ticket: { key }, repos: [], model: "opus", effort: "high", phase, queuedAt: 0, ...(batch ? { batch } : {}) });
  return { root, host, stateDir, entry };
}

// A11-294: a restart that finds a run `starting` has nothing of it in herdr, so the update holds the restart back for a moment.
/** An install with `starting` runs that the poll `startingAfter` says have cleared, and the pauses seen when each service was restarted. */
function restartedWhileStarting(starting: number | null, startingAfter?: (pauses: number) => number | null) {
  const rig = installed({ states: { instance: "running", ui: "running" } });
  rig.restarted.length = 0;
  rig.state.starting = starting;
  rig.state.startingAfter = startingAfter;
  const pausesAtRestart: number[] = [];
  const deps = rig.deps({ restart: (name) => { rig.restarted.push(name); pausesAtRestart.push(rig.state.pauses.length); } });
  assert.equal(update({ version: undefined, channel: "release" }, deps), true);
  return { rig, pausesAtRestart };
}

/** An install at v0.1.0 in version folders, running from it, with v0.2.0 and v0.10.0 cut since. */
function installed(states: Parameters<typeof updateFixture>[0] = { states: { instance: "running" } }) {
  const rig = updateFixture(states);
  rig.release("0.1.0");
  update({ version: "v0.1.0", channel: "release" }, rig.deps());
  rig.runFromVersion("v0.1.0");
  rig.release("0.2.0");
  rig.release("0.10.0");
  rig.said.length = 0;
  rig.restarted.length = 0;
  rig.statuses.length = 0;
  return rig;
}

test("A11-294: the update restarts the instance only once no run is starting: it polls until the count is zero", () => {
  const { rig, pausesAtRestart } = restartedWhileStarting(2, (pauses) => (pauses >= 3 ? 0 : 2));
  assert.deepEqual(rig.state.pauses, [STARTING_POLL_MS, STARTING_POLL_MS, STARTING_POLL_MS], "polled three times, each a pause of the poll interval");
  assert.deepEqual(rig.restarted, ["instance", "ui"]);
  assert.deepEqual(pausesAtRestart, [3, 3], "both restarts came after the third poll found no run starting");
  assert.ok(rig.said.some((line) => /2 runs are starting, so the restart of the instance waits/.test(line)));
});

test("A11-294: the wait is capped at two minutes: a run still starting then does not hold the restart, and the update says so", () => {
  const { rig, pausesAtRestart } = restartedWhileStarting(1);
  assert.equal(STARTING_WAIT_MS, 120_000);
  assert.equal(rig.state.pauses.length, STARTING_WAIT_MS / STARTING_POLL_MS, "polled until two minutes had passed");
  assert.equal(rig.state.pauses.reduce((total, ms) => total + ms, 0), 120_000);
  assert.deepEqual(rig.restarted, ["instance", "ui"], "and then restarted");
  assert.deepEqual(pausesAtRestart, [24, 24]);
  assert.ok(rig.said.some((line) => /1 run is still starting after 120 seconds, so the instance restarts and the board queues it again/.test(line)));
});

test("A11-294: with no run starting, or a queue that cannot be read, the update restarts at once and waits for nothing", () => {
  for (const starting of [0, null]) {
    const { rig, pausesAtRestart } = restartedWhileStarting(starting);
    assert.deepEqual([rig.state.pauses, pausesAtRestart], [[], [0, 0]], `starting ${starting}`);
  }
});

test("A11-294: `--force` applies at once: it waits for no start before it restarts", () => {
  const rig = installed({ states: { instance: "running", ui: "running" } });
  rig.state.starting = 1;
  rig.release("0.11.0", "Breaking: the queue file moves");
  rig.restarted.length = 0;
  assert.equal(update({ version: undefined, channel: "release", force: true }, rig.deps()), true);
  assert.deepEqual([rig.state.pauses, rig.restarted], [[], ["instance", "ui"]]);
});

test("A11-294: a service list without the instance (the ui alone ran) waits for no start", () => {
  const rig = installed({ states: { ui: "running" } });
  rig.state.starting = 1;
  rig.restarted.length = 0;
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.deepEqual([rig.state.pauses, rig.restarted], [[], ["ui"]]);
});

test("A11-294: the starting runs are read from the queue file: a batch is one run, and the publish run and a new-ticket run count while they start", () => {
  const { root, host, stateDir, entry } = queueDirectory("update-starting-");
  const queue = { max: 3, paused: false, entries: [entry("A-1", "running"), entry("A-2", "starting"), entry("A-3", "queued"), entry("A-4", "starting", "b1"), entry("A-5", "starting", "b1")] };
  const write = (extra: object) => writeFileSync(join(stateDir, "tickets", "queue.json"), JSON.stringify({ ...queue, ...extra }));
  const env = { AGENT_ORG_HOST: host, HOME: root };
  write({});
  assert.equal(readStartingRuns(env), 2, "one run and one batch's run; running and queued are not starting");
  write({ publish: { id: "p1", keys: [], prs: [], phase: "starting", queuedAt: 0 } });
  assert.equal(readStartingRuns(env), 3, "the publish run counts");
  assert.equal(readStartingRuns({ AGENT_ORG_HOST: join(root, "none.json"), HOME: root }), null);
});

test("the live runs are read from the queue file in the state directory the host file names, and none is null without a host file", () => {
  const { root, host, stateDir, entry } = queueDirectory("update-live-");
  writeFileSync(join(stateDir, "tickets", "queue.json"), JSON.stringify({ max: 3, paused: false,
    entries: [entry("A-1", "running"), entry("A-2", "starting"), entry("A-3", "queued"), entry("A-4", "finished"), entry("A-5", "running", "b1"), entry("A-6", "running", "b1")] }));
  assert.equal(readLiveRuns({ AGENT_ORG_HOST: host, HOME: root }), 3, "two runs and one batch's run; queued and finished are not live");
  assert.equal(readLiveRuns({ AGENT_ORG_HOST: join(root, "none.json"), HOME: root }), null);
});

test("A11-106: update keeps what the plugins keep true, the stacking extension among it, whether `current` moved or did not, with runs live or none", () => {
  for (const [live, moved] of [[0, true], [3, true]] as const) assertPluginsKept({ live, moved });
});

function assertPluginsKept({ live, moved }: { live: number; moved: boolean }): void {
  const rig = installed();
  rig.state.live = live;
  const ensured: string[] = [];
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps({ upkeep: () => { ensured.push("ensured"); return []; } })), moved);
  assert.deepEqual(ensured, ["ensured"], `live ${live}, moved ${moved}`);
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps({ upkeep: () => { ensured.push("again"); return []; } })), false);
  assert.equal(ensured.length, 2, "and when nothing moved");
}

test("A11-106: an extension that was installed is said, and one that could not be installed is said as missing, without failing the update", () => {
  const installedNow = installed();
  assert.equal(update({ version: undefined, channel: "release" }, installedNow.deps({ upkeep: () => [{ ok: true, detail: "installed the github/gh-stack extension (v0.2.1)" }] })), true);
  assert.ok(installedNow.said.includes("agent-org update: installed the github/gh-stack extension (v0.2.1)"));

  const missing = installed({});
  assert.equal(update({ version: undefined, channel: "release" }, missing.deps({ upkeep: () => [{ ok: false, detail: "the github/gh-stack extension is missing and could not be installed: could not reach github.com" }] })), true, "the move still happens: a failed extension does not stop it");
  assert.deepEqual(missing.errors, ["agent-org update: the github/gh-stack extension is missing and could not be installed: could not reach github.com"]);
});

test("A11-106: what the plugins keep is kept even when the update refuses, and its failure never replaces the refusal", () => {
  const refused = installed({});
  assert.throws(() => update({ version: "v0.2", channel: "release" }, refused.deps({ upkeep: () => [{ ok: false, detail: "the github/gh-stack extension is missing and could not be installed: no network" }] })), /not a release tag/);
  assert.equal(refused.errors.length, 1);
});

// A11-160: what the plugins keep true is asked of each enabled plugin that says it keeps something, from the code loaded before the checkout moves.
const settingsFor = (tickets: Record<string, unknown> = {}) => parseTicketSettings({ clones: { netbox: "/src/netbox" }, stateDir: "/state", tickets });

test("A11-160: the upkeep asks the code host plugin to keep the stacking extension, as the workers' account, and reads no tracker key for it", async () => {
  const programs: { file: string; args: readonly string[]; env: unknown }[] = [];
  const exec: PluginDeps["exec"] = (file, args, options) => {
    programs.push({ file, args, env: options?.env });
    return { status: 0, stdout: "", stderr: "" };
  };
  const upkeep = await pluginUpkeep(settingsFor(), {}, { deps: fakePluginDeps({ exec }) });
  assert.equal(programs.length, 0, "nothing runs until the update is done: the modules are imported, not built");
  const said = upkeep();
  assert.deepEqual([...new Set(programs.map(({ file }) => file))], ["gh"], "only gh is run: the Linear key is not read from the Keychain to ask what it keeps");
  assert.deepEqual(programs.map(({ args }) => args.join(" ")), ["extension list", "extension install github/gh-stack", "extension list"], "the extension is missing, so it is installed, and read back");
  assert.deepEqual(said.map(({ ok }) => ok), [false], "and the read-back found none, which is said as an error");
  assert.match(said[0].detail, /the github\/gh-stack extension is missing and could not be installed: the install succeeded, but the extension list does not show github\/gh-stack/);
});

test("A11-160: a host whose extension is listed keeps nothing to say, and one that names the workers' account runs gh as it", async () => {
  const programs: { args: readonly string[]; env: unknown }[] = [];
  const exec: PluginDeps["exec"] = (_file, args, options) => {
    programs.push({ args, env: options?.env });
    return { status: 0, stdout: "gh stack  github/gh-stack  v0.2.1\n", stderr: "" };
  };
  const upkeep = await pluginUpkeep(settingsFor({ providers: { codeHost: { provider: "github", gh: { workers: "/home/agent/workers" } } } }), {}, { deps: fakePluginDeps({ exec }) });
  assert.deepEqual(upkeep(), []);
  assert.deepEqual(programs, [{ args: ["extension", "list"], env: { GH_CONFIG_DIR: "/home/agent/workers/gh" } }]);
});

test("A11-160: a host file that does not read as ticket settings still has the extension kept, for the account it names or the person's own, as update always kept it", async () => {
  const runs: { args: readonly string[]; env: unknown }[] = [];
  const exec: PluginDeps["exec"] = (_file, args, options) => {
    runs.push({ args, env: options?.env });
    return { status: 0, stdout: "x  github/gh-" + "stack  v0.2.1\n", stderr: "" };
  };
  const keepFor = async (hostText: string | null) => (await pluginUpkeep(null, {}, { deps: fakePluginDeps({ exec }), hostText }))();
  runs.length = 0;
  assert.deepEqual(await keepFor(JSON.stringify({ gh: { workers: "/home/agent/workers" }, tickets: { providers: { codeHost: { provider: "github" } } } })), []);
  assert.deepEqual(runs, [{ args: ["extension", "list"], env: { GH_CONFIG_DIR: "/home/agent/workers/gh" } }], "a file with no clones, which the settings reader refuses, still names the workers' account");
  const runsFor = async (hostText: string | null) => {
    runs.length = 0;
    await keepFor(hostText);
    return runs;
  };
  for (const text of [null, "{ not json", JSON.stringify({ tickets: { providers: { codeHost: { provider: "gitlab" } } } })]) {
    assert.deepEqual(await runsFor(text), [{ args: ["extension", "list"], env: {} }], `${text}: no host file, one that is not JSON, and one the reader refuses are the person's own gh account`);
  }
});

test("A11-160: a plugin that cannot be imported, and a keep that throws, are said as errors and never raised", async () => {
  const importing = async (url: string): Promise<unknown> => {
    if (url.endsWith("/plugins/linear/index.ts")) throw new Error("cannot import");
    return { create: () => ({}), doctorChecks: () => [], onboardSteps: [], keep: () => { throw new Error("gh exploded"); } };
  };
  const said = (await pluginUpkeep(settingsFor(), {}, { deps: fakePluginDeps(), importModule: importing }))();
  assert.deepEqual(said.map(({ ok, detail }) => [ok, detail]), [
    [false, "the tracker plugin linear was refused: cannot import"],
    [false, "the github plugin could not be kept up: gh exploded"],
    [false, "the local plugin could not be kept up: gh exploded"],
  ], "and the exposure the host enables is imported to ask what it keeps too");
});

// A11-184: herdr's integrations and plugins are kept current at the end of every update, whatever the move did.
const HERDR_LINES = { newFailures: 0, said: ["reinstalled herdr's claude integration (it was outdated (v8 < v10); now current (v10))"], failed: ["the herdr plugin devswha/herdr-web-ui is at @35bf28fa and `herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y` failed: no"] };

test("A11-184: update logs what herdr's upkeep changed as it does the plugins' and the conventions', and a failure is an error that fails nothing", () => {
  const rig = installed();
  let ran = 0;
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps({ herdr: () => { ran += 1; return HERDR_LINES; } })), true);
  assert.equal(ran, 1);
  assert.ok(rig.said.includes(`agent-org update: ${HERDR_LINES.said[0]}`));
  assert.deepEqual(rig.errors, [`agent-org update: ${HERDR_LINES.failed[0]}`]);
});

test("A11-287: an update whose herdr upkeep met a new plugin failure exits 1 after the tool moved, and one with a held failure exits 0", async () => {
  const rig = installed();
  const failure = { said: [], failed: ["the herdr plugin devswha/herdr-web-ui is at v0.4.13 and `herdr plugin install` failed (exit 1); herdr said:\nboom"], newFailures: 1 };
  assert.equal(await runUpdate({ version: undefined, channel: "release" }, rig.deps({ herdr: () => failure })), 1);
  assert.equal(currentVersionName(rig.tool), "v0.10.0", "the move of the tool stays applied");
  assert.deepEqual(rig.errors, [`agent-org update: ${failure.failed[0]}`], "and the failure is one error line");
  const held = installed();
  assert.equal(await runUpdate({ version: undefined, channel: "release" }, held.deps({ herdr: () => ({ said: [], failed: [], newFailures: 0 }) })), 0);
  assert.equal(await runUpdate({ version: undefined, channel: "release" }, held.deps({ herdr: () => ({ said: [], failed: ["the terminal service did not restart"], newFailures: 0 }) })), 0, "a failure that is not new does not fail the run");
});

test("A11-184: herdr's upkeep runs when nothing is newer, when the build fails, and while a breaking release drains", () => {
  const quiet = installed();
  update({ version: undefined, channel: "release" }, quiet.deps());
  let ran = 0;
  const count = () => { ran += 1; return { said: [], failed: [], newFailures: 0 }; };
  update({ version: undefined, channel: "release" }, quiet.deps({ herdr: count }));
  assert.equal(ran, 1, "nothing newer");
  const broken = installed();
  broken.state.failBuild = true;
  assert.throws(() => update({ version: undefined, channel: "release" }, broken.deps({ herdr: count })), /building it failed/);
  assert.equal(ran, 2, "a failed build");
  const draining = updateFixture({ states: { instance: "running" }, live: 0 });
  draining.release("0.1.0");
  update({ version: undefined, channel: "release" }, draining.deps());
  draining.runFromVersion("v0.1.0");
  draining.release("0.2.0", "Breaking: the queue file moves");
  draining.state.live = 2;
  assert.equal(update({ version: undefined, channel: "release" }, draining.deps({ herdr: count })), false, "the breaking release waits on the live runs");
  assert.equal(ran, 3, "a drain");
});

test("A11-184: the production wiring moves the web UI, rewrites the terminal's unit from the new plugin_root, restarts only the terminal, and records the newest versions", () => {
  const rig = updateFixture({ states: { instance: "running", ui: "running" } });
  rig.release("0.1.0");
  const stub = stubServices(rig.home);
  const plugins = join(herdrConfigDir(stub.services.env, rig.home), "plugins.json");
  const entry = (root: string, ref: string | null) => JSON.stringify([{ plugin_id: "devswha.herdr-web-ui", plugin_root: root, source: { kind: "github", owner: "devswha", repo: "herdr-web-ui", ...(ref === null ? {} : { requested_ref: ref }), resolved_commit: "35bf28fa1234" } }]);
  stub.files.set(plugins, entry("/h/herdr/plugins/old", null));
  stub.files.set("/opt/bin/bun", "");
  const calls: string[] = [];
  const services = { ...stub.services, run: (file: string, args: string[]): RunResult => { calls.push([file, ...args].join(" ")); return { status: 0, stdout: args[1] === "is-active" ? "active\n" : "", stderr: "" }; } };
  const unit = unitFor("terminal", services);
  stub.files.set(unit.path, "the old unit");
  assert.match(unit.text, /\/h\/herdr\/plugins\/old/);
  const herdr = (args: string[], env?: Record<string, string | undefined>): RunResult => {
    calls.push(`herdr ${args.join(" ")}${env?.PATH === undefined ? "" : ` [PATH ${env.PATH}]`}`);
    if (args[0] === "plugin") {
      stub.files.set(plugins, entry("/h/herdr/plugins/new", args[args.indexOf("--ref") + 1]));
      for (const folder of ["node_modules", "dist"]) stub.files.set(`/h/herdr/plugins/new/${folder}`, "");
    }
    return { status: 0, stdout: "", stderr: "" };
  };
  const remoteTags = () => `${"a".repeat(40)}\trefs/tags/v0.4.12\n${"b".repeat(40)}\trefs/tags/v0.4.13\n`;
  const wiring = herdrWiring({ version: "0.9.5" }, services, { herdr, remoteTags });
  update({ version: undefined, channel: "release" }, rig.deps({ ...wiring }));
  assert.ok(rig.said.includes("agent-org update: moved the herdr plugin devswha/herdr-web-ui from @35bf28fa to v0.4.13"), rig.said.join("\n"));
  assert.ok(rig.said.includes("agent-org update: restarted the terminal service so it runs herdr web ui v0.4.13"));
  assert.ok(calls.includes("herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y [PATH /opt/bin:/opt/bin:/usr/bin]"), calls.join("\n"));
  assert.match(stub.files.get(unit.path) ?? "", /\/h\/herdr\/plugins\/new/, "the unit names the plugin_root that is installed now");
  assert.ok(calls.includes("systemctl --user daemon-reload") && calls.includes("systemctl --user restart agent-org-terminal.service"));
  assert.deepEqual(calls.filter((call) => /restart|stop|kill/.test(call) && !call.includes("agent-org-terminal")), [], "herdr, the instance and the ui are not restarted by upkeep");
  const status = readHerdrStatus(herdrStatusPath(services.env, rig.home));
  assert.deepEqual(status.kind === "status" ? [status.status.herdr, status.status.plugins] : status, [{ newest: "0.9.5" }, [{ repo: "devswha/herdr-web-ui", newest: "v0.4.13" }]]);
});

// A11-191: a release ships its UI build, and update fetches it, verifies it and unpacks it into the version folder before the version becomes current.
const SHIPS = { shipsUiBuild: true };

const versionDir = (f: { tool: string }, name: string) => join(f.tool, "versions", name);
const versionNames = (f: { tool: string }) => readdirSync(join(f.tool, "versions")).toSorted();

/** Every file under `dir` with its content's hash: what "byte-identical" compares. */
function treeOf(dir: string): Record<string, string> {
  return Object.fromEntries(readdirSync(dir, { recursive: true, encoding: "utf8" }).toSorted().map((path) => {
    const file = join(dir, path);
    return [path, statSync(file).isDirectory() ? "dir" : createHash("sha256").update(readFileSync(file)).digest("hex")];
  }));
}

test("A11-191: update downloads the UI build of the release it moves to, verifies it, and has it in the version folder BEFORE current moves", async () => {
  const made = await shippingInstalledAt("0.1.0");
  const { rig, server } = made;
  shipRelease(made, "0.2.0");
  rig.said.length = 0;
  const atSwap: boolean[] = [];
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps({ swap: (name) => { atSwap.push(existsSync(join(versionDir(rig, name), "ui-build", "index.html"))); swapCurrent(rig.tool, name); } })), true);
  assert.deepEqual(atSwap, [true], "the build was in the folder when current was pointed at it");
  assert.equal(currentVersionName(rig.tool), "v0.2.0");
  assert.equal(readFileSync(join(versionDir(rig, "v0.2.0"), "ui-build", "index.html"), "utf8"), "<title>v0.2.0</title>\n");
  assert.ok(rig.said.includes("agent-org update: ✓ UI build for v0.2.0 installed (2 files)"), rig.said.join("\n"));
  assert.deepEqual(server.requests(), ["/v0.2.0/agent-org-ui-v0.2.0.tar.gz.sha256", "/v0.2.0/agent-org-ui-v0.2.0.tar.gz.sha256", "/v0.2.0/agent-org-ui-v0.2.0.tar.gz"], "the checksum is asked for once to see the release is released, then fetched with its tarball");
});

test("A11-191: a release before the marker installs as it always did: no request is made and no ui-build is made", async () => {
  const { rig, server } = await shipping();
  rig.release("0.1.0");
  rig.release("0.2.0");
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  assert.equal(currentVersionName(rig.tool), "v0.2.0");
  assert.deepEqual(server.requests(), []);
  assert.equal(existsSync(join(versionDir(rig, "v0.2.0"), "ui-build")), false);
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.deepEqual(server.requests(), [], "and the update that finds nothing newer asks for nothing either");
});

/** v0.1.0 installed, v0.2.0 released with its build, and v0.3.0 cut with no build attached yet. */
async function installedWithLateRelease() {
  const made = await shippingInstalledAt("0.1.0");
  shipRelease(made, "0.2.0");
  made.rig.release("0.3.0", "a fix", SHIPS);
  return made;
}

/** CI cutting `version` with a UI build: the release, and its build attached to it. */
function shipRelease({ rig, attach }: Pick<Awaited<ReturnType<typeof shipping>>, "rig" | "attach">, version: string): void {
  rig.release(version, "a fix", SHIPS);
  attach(`v${version}`);
}

/** An update fixture whose UI builds come from a stand-in for GitHub's downloads: `attach(tag)` is CI attaching that release's build. */
async function shipping(states: Parameters<typeof updateFixture>[0] = { states: { instance: "running" } }) {
  const rig = updateFixture(states);
  const server = await startReleaseServer(join(rig.root, "releases"));
  rig.fetchUiFrom(server.url);
  const attach = (tag: string) => publishUiAsset(server.root, tag, distFor(rig.root, tag));
  return { rig, server, attach };
}

/** A UI build for `tag`, whose page says which release it is. */
function distFor(root: string, tag: string): string {
  const dist = join(root, `dist-${tag}`);
  mkdirSync(join(dist, "_astro"), { recursive: true });
  writeFileSync(join(dist, "index.html"), `<title>${tag}</title>\n`);
  writeFileSync(join(dist, "_astro", "app.js"), `console.log("${tag}");\n`);
  return dist;
}

/** `shipping()` with `version` installed and current, running from its folder; it ships a UI build, attached, when `ships` is true. */
async function shippingInstalledAt(version: string, { ships = false }: { ships?: boolean } = {}) {
  const made = await shipping();
  made.rig.release(version, "a fix", ships ? SHIPS : {});
  if (ships) made.attach(`v${version}`);
  update({ version: undefined, channel: "release" }, made.rig.deps());
  made.rig.runFromVersion(`v${version}`);
  return made;
}

test("A11-284: a release whose declared build is not attached yet is not released: the update stays on the current version without an error, restarts nothing, and moves once the build is attached", async () => {
  const { rig, server, attach } = await shippingInstalledAt("0.1.0");
  rig.states.ui = "running";
  rig.release("0.2.0", "a fix", SHIPS);
  for (const record of [rig.installs, rig.restarted, rig.said, rig.statuses]) record.length = 0;
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), false);
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
  assert.deepEqual(versionNames(rig), ["v0.1.0"], "no v0.2.0 and no .partial is left");
  assert.deepEqual(rig.installs, [], "the dependency install is not spent on it");
  assert.deepEqual(rig.restarted, [], "no service restarts onto a version without its build");
  assert.ok(rig.said.includes("agent-org update: v0.2.0 has not attached its UI build yet, so it is not released until it has; agent-org stays at v0.1.0 and the next update tries again"), rig.said.join("\n"));
  assert.deepEqual(rig.errors, []);
  assert.deepEqual(rig.statuses.map(({ installed, latest }) => [installed, latest]), [["v0.1.0", "v0.1.0"]], "the status reports no release newer than the installed one");
  assert.deepEqual(server.requests(), ["/v0.2.0/agent-org-ui-v0.2.0.tar.gz.sha256"], "one probe, and no download");
  attach("v0.2.0");
  rig.said.length = 0;
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  assert.equal(currentVersionName(rig.tool), "v0.2.0");
  assert.deepEqual(rig.restarted, ["instance", "ui"], "the services restart once, after the build is in place");
  assert.equal(readFileSync(join(versionDir(rig, "v0.2.0"), "ui-build", "index.html"), "utf8"), "<title>v0.2.0</title>\n");
  assert.equal(rig.said.some((line) => /not released/.test(line)), false);
});

test("A11-284: only the release whose build is late is skipped: the update moves to the newest release that has its build", async () => {
  const { rig } = await installedWithLateRelease();
  rig.said.length = 0;
  rig.statuses.length = 0;
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  assert.equal(currentVersionName(rig.tool), "v0.2.0");
  assert.ok(rig.said.includes("agent-org update: v0.3.0 has not attached its UI build yet, so it is not released until it has; the next update tries again"), rig.said.join("\n"));
  assert.deepEqual(rig.statuses.map(({ installed, latest }) => [installed, latest]), [["v0.2.0", "v0.2.0"]]);
});

test("A11-284: the walk stops at the installed version and never asks about it, and a release before the marker is released without a request", async () => {
  const { rig, server } = await shippingInstalledAt("0.1.0", { ships: true });
  const before = server.requests().length;
  rig.release("0.2.0", "a fix", SHIPS);
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), false);
  assert.deepEqual(server.requests().slice(before), ["/v0.2.0/agent-org-ui-v0.2.0.tar.gz.sha256"], "v0.2.0 is asked about, and the installed v0.1.0 is not");
  rig.release("0.3.0");
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  assert.equal(currentVersionName(rig.tool), "v0.3.0");
  assert.equal(server.requests().length, before + 1, "v0.3.0 declares no build, so no request was made for it");
});

test("A11-284: every 404 is not released, however long ago the tag was cut: the update stays put and exits 0 until the build is attached", async () => {
  const { rig, attach } = await shippingInstalledAt("0.1.0");
  rig.release("0.2.0", "a fix", SHIPS);
  rig.state.now = Date.now() + 48 * 3600e3;
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), false);
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
  assert.deepEqual(rig.errors, []);
  attach("v0.2.0");
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  assert.equal(currentVersionName(rig.tool), "v0.2.0");
});

test("A11-284: an installed version that is not one of the tags is not walked: the newest tag is targeted, and a missing build fails as before, never a move to an older release", async () => {
  const { rig } = await installedWithLateRelease();
  rig.runFromVersion("v0.9.9");
  rmSync(join(rig.tool, "current"), { force: true });
  rig.said.length = 0;
  assert.throws(() => update({ version: undefined, channel: "release" }, rig.deps()), (err: Error) => err instanceof UpdateRefusal && /not moved to v0\.3\.0, because building it failed/.test(err.message));
  assert.equal(rig.said.some((line) => /not released/.test(line)), false);
});

test("A11-284: a version folder that already holds its build is released whatever the release answers now", async () => {
  const { rig, server } = await shippingInstalledAt("0.1.0", { ships: true });
  const ui = { releases: () => server.url, exec: execFileSync };
  assert.equal(uiBuildReleased({ tool: rig.tool, tag: "v0.1.0", ui }), "attached");
  rmSync(join(server.root, "v0.1.0"), { recursive: true });
  assert.equal(uiBuildReleased({ tool: rig.tool, tag: "v0.1.0", ui }), "attached", "the asset is gone, the folder has its build");
  assert.equal(uiBuildReleased({ tool: rig.tool, tag: "v0.7.0", ui }), "not-yet", "a folder that is not there is asked for");
});

test("A11-284: a probe that cannot tell (HTTP 503, no server) is not 'not released': the tag is targeted and the build fails the update as before, with current unchanged", async () => {
  for (const breakServer of [({ rig, server }: Awaited<ReturnType<typeof shipping>>) => rig.fetchUiFrom(server.url, () => "503"), ({ rig }: Awaited<ReturnType<typeof shipping>>) => rig.fetchUiFrom("http://127.0.0.1:1/dl")]) {
    await assertBuildFailureKeepsCurrent(breakServer);
  }
});

async function assertBuildFailureKeepsCurrent(breakServer: (made: Awaited<ReturnType<typeof shipping>>) => void): Promise<void> {
  const made = await shippingInstalledAt("0.1.0");
  made.rig.release("0.2.0", "a fix", SHIPS);
  breakServer(made);
  assert.throws(() => update({ version: undefined, channel: "release" }, made.rig.deps()), (err: Error) => err instanceof UpdateRefusal && /^agent-org stays at v0\.1\.0, not moved to v0\.2\.0, because building it failed: UI build download failed/.test(err.message));
  assert.equal(currentVersionName(made.rig.tool), "v0.1.0");
}

test("A11-284: a version named with --version is not walked: an unattached one is refused as before and current stays", async () => {
  const { rig } = await shippingInstalledAt("0.1.0");
  rig.release("0.2.0", "a fix", SHIPS);
  rig.installs.length = 0;
  assert.throws(() => update({ version: "v0.2.0", channel: "release" }, rig.deps()), (err: Error) => err instanceof UpdateRefusal && /stays at v0\.1\.0, not moved to v0\.2\.0.*v0\.2\.0 has not attached its UI build yet \(CI attaches it a few minutes after the release\)/.test(err.message));
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
  assert.deepEqual(versionNames(rig), ["v0.1.0"], "no v0.2.0 and no .partial is left");
  assert.deepEqual(rig.installs, [], "the missing build is found before pnpm runs");
});

test("A11-191: a checksum that does not match fails the move, leaves current where it was, and leaves no folder", async () => {
  const { rig, attach } = await shippingInstalledAt("0.1.0");
  rig.release("0.2.0", "a fix", SHIPS);
  const { checksum } = attach("v0.2.0");
  writeFileSync(checksum, `${"0".repeat(64)}  agent-org-ui-v0.2.0.tar.gz\n`);
  assert.throws(() => update({ version: undefined, channel: "release" }, rig.deps()), /because building it failed: UI build checksum failed: agent-org-ui-v0\.2\.0\.tar\.gz did not match its checksum, so it was not installed/);
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
  assert.deepEqual(versionNames(rig), ["v0.1.0"]);
});

test("A11-191: the update that finds nothing newer completes the current folder's missing build, which is how the first release that ships one gets it (its install was made by an update that did not know)", async () => {
  const made = await shippingInstalledAt("0.1.0");
  const { rig, server } = made;
  shipRelease(made, "0.2.0");
  rig.state.inUse = [versionDir(rig, "v0.1.0")];
  update({ version: undefined, channel: "release" }, rig.deps());
  rmSync(join(versionDir(rig, "v0.2.0"), "ui-build"), { recursive: true });
  const others = treeOf(versionDir(rig, "v0.1.0"));
  rig.said.length = 0;
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), false);
  assert.deepEqual(rig.said.slice(0, 2), ["agent-org is at v0.2.0: nothing newer", "agent-org update: ✓ UI build for v0.2.0 installed (2 files)"]);
  assert.equal(readFileSync(join(versionDir(rig, "v0.2.0"), "ui-build", "index.html"), "utf8"), "<title>v0.2.0</title>\n");
  assert.deepEqual(treeOf(versionDir(rig, "v0.1.0")), others, "no other folder was touched");
  assert.equal(currentVersionName(rig.tool), "v0.2.0");
  const asked = server.requests().length;
  rig.said.length = 0;
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.deepEqual(rig.said, ["agent-org is at v0.2.0: nothing newer", "agent-org update: the UI build of v0.2.0 is in place"], "once it has its build, an update asks for nothing, and says the build is in place");
  assert.equal(server.requests().length, asked);
});

test("A11-266: a build that cannot be fetched for the folder that is already current fails the update, after the status is written and the upkeep has run", async () => {
  const { rig } = await shippingInstalledAt("0.1.0", { ships: true });
  rmSync(join(versionDir(rig, "v0.1.0"), "ui-build"), { recursive: true });
  rmSync(join(rig.root, "releases", "v0.1.0"), { recursive: true });
  rig.statuses.length = 0;
  const upkeep: string[] = [];
  const refusal = (err: Error) => err instanceof UpdateRefusal && err.message === "agent-org is at v0.1.0, but it has no UI build, so the board shows \"The UI build is missing\": UI build download failed: v0.1.0 has not attached its UI build yet (CI attaches it a few minutes after the release), so it is not installed; the next update tries again";
  assert.throws(() => update({ version: undefined, channel: "release" }, rig.deps({ upkeep: () => { upkeep.push("ran"); return []; } })), refusal);
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
  assert.equal(rig.statuses.length, 1, "the status file was written before the refusal");
  assert.deepEqual(upkeep, ["ran"], "the plugins' upkeep ran");
  assert.deepEqual(versionNames(rig), ["v0.1.0"], "no staging folder is left");
});

// A11-266: a declared build that cannot be fetched fails the update, naming the step and the error, and leaves current where it was.
const DOWNLOADS: readonly (readonly [string, (shipped: Awaited<ReturnType<typeof shipping>>) => void, RegExp])[] = [
  ["a 503", ({ rig, server }) => rig.fetchUiFrom(server.url, () => "503"), /because building it failed: UI build download failed: .*agent-org-ui-v0\.2\.0\.tar\.gz\.sha256 could not be downloaded \(HTTP 503\)/],
  ["no server", ({ rig }) => rig.fetchUiFrom("http://127.0.0.1:1/dl"), /because building it failed: UI build download failed: http:\/\/127\.0\.0\.1:1\/dl\/v0\.2\.0\/agent-org-ui-v0\.2\.0\.tar\.gz\.sha256 could not be downloaded \(.*[Cc]onnect/],
];

for (const [label, breakServer, message] of DOWNLOADS) {
  test(`A11-266: ${label} fails the update, naming the step and the error, and leaves current, the folders and the services alone`, async () => {
    const made = await shippingInstalledAt("0.1.0");
    made.rig.release("0.2.0", "a fix", SHIPS);
    breakServer(made);
    made.rig.restarted.length = 0;
    assert.throws(() => update({ version: undefined, channel: "release" }, made.rig.deps()), (err: Error) => err instanceof UpdateRefusal && message.test(err.message));
    assert.equal(currentVersionName(made.rig.tool), "v0.1.0");
    assert.deepEqual(versionNames(made.rig), ["v0.1.0"], "no v0.2.0, no .partial, no ui-build");
    assert.deepEqual(made.rig.restarted, [], "nothing was restarted on a version that did not become current");
  });
}

test("A11-266: a nothing-newer update whose build is missing and whose server cannot be reached fails too", async () => {
  const { rig } = await shippingInstalledAt("0.1.0", { ships: true });
  rmSync(join(versionDir(rig, "v0.1.0"), "ui-build"), { recursive: true });
  rig.fetchUiFrom("http://127.0.0.1:1/dl");
  assert.throws(() => update({ version: undefined, channel: "release" }, rig.deps()), (err: Error) => err instanceof UpdateRefusal && /^agent-org is at v0\.1\.0, but it has no UI build.*UI build download failed: http:\/\/127\.0\.0\.1:1\/dl\/v0\.1\.0\//.test(err.message));
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
});

test("A11-266: a folder that is built and in place, but declares a UI build and has none, is never pointed at by current", async () => {
  const { rig } = await shippingInstalledAt("0.1.0");
  rig.release("0.2.0", "a fix", SHIPS);
  const folder = versionDir(rig, "v0.2.0");
  mkdirSync(join(folder, "src"), { recursive: true });
  writeFileSync(join(folder, "src", "bin.ts"), "// agent-org 0.2.0\n");
  writeFileSync(join(folder, "package.json"), `${JSON.stringify({ name: "agent-org", version: "0.2.0", agentOrg: SHIPS })}\n`);
  assert.throws(() => swapCurrent(rig.tool, "v0.2.0"), /^Error: versions\/v0\.2\.0 declares a UI build and has none, so current stays where it is$/);
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
});

test("A11-266: a swap that is refused fails the update as a refusal that says current stayed, and nothing restarts", async () => {
  const { rig } = await shippingInstalledAt("0.1.0");
  rig.release("0.2.0");
  rig.restarted.length = 0;
  const refusing = rig.deps({ swap: () => { throw new Error("versions/v0.2.0 declares a UI build and has none, so current stays where it is"); } });
  assert.throws(() => update({ version: undefined, channel: "release" }, refusing), (err: Error) => err instanceof UpdateRefusal && /^agent-org stays at v0\.1\.0, not moved to v0\.2\.0, because current could not be moved to it: versions\/v0\.2\.0 declares a UI build and has none/.test(err.message));
  assert.deepEqual(rig.restarted, []);
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
});

test("A11-266: on macOS (launchd services, bsdtar), an update installs ui-build/ before current moves, and prints the line for it with its file count", async () => {
  const { rig, server, attach } = await shipping({ states: { instance: "running", ui: "running" }, platform: "darwin" });
  rig.fetchUiFrom(server.url, bsdtarLikeExec());
  rig.release("0.1.0");
  update({ version: undefined, channel: "release" }, rig.deps());
  rig.runFromVersion("v0.1.0");
  rig.release("0.2.0", "a fix", SHIPS);
  attach("v0.2.0");
  rig.said.length = 0;
  rig.restarted.length = 0;
  const atSwap: boolean[] = [];
  assert.equal(rig.services.platform, "darwin");
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps({ swap: (name) => { atSwap.push(existsSync(join(versionDir(rig, name), "ui-build", "index.html"))); swapCurrent(rig.tool, name); } })), true);
  assert.deepEqual(atSwap, [true], "ui-build/index.html was in the folder when current was pointed at it");
  assert.equal(readFileSync(join(versionDir(rig, "v0.2.0"), "ui-build", "_astro", "app.js"), "utf8"), "console.log(\"v0.2.0\");\n");
  assert.deepEqual(rig.said.filter((line) => /UI build/.test(line)), ["agent-org update: ✓ UI build for v0.2.0 installed (2 files)"]);
  assert.ok(rig.said.indexOf("agent-org update: ✓ UI build for v0.2.0 installed (2 files)") < rig.said.findIndex((line) => line.startsWith("agent-org v0.2.0 is current")), "the UI line comes before 'is current'");
  assert.deepEqual(rig.restarted, ["instance", "ui"]);
  assert.deepEqual(rig.errors, []);
});

test("A11-191 pinning: a folder a run still names keeps its own build across an update, byte for byte, and the new folder has its own", async () => {
  const made = await shippingInstalledAt("0.1.0", { ships: true });
  const { rig } = made;
  const pinned = treeOf(versionDir(rig, "v0.1.0"));
  shipRelease(made, "0.2.0");
  rig.state.inUse = [versionDir(rig, "v0.1.0")];
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.deepEqual(versionNames(rig), ["v0.1.0", "v0.2.0"], "the pruned set keeps the folder a run names");
  assert.deepEqual(treeOf(versionDir(rig, "v0.1.0")), pinned);
  assert.equal(readFileSync(join(versionDir(rig, "v0.1.0"), "ui-build", "index.html"), "utf8"), "<title>v0.1.0</title>\n");
  assert.equal(readFileSync(join(versionDir(rig, "v0.2.0"), "ui-build", "index.html"), "utf8"), "<title>v0.2.0</title>\n");
  rig.runFromVersion("v0.2.0");
  rig.state.inUse = [];
  rig.release("0.3.0");
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.deepEqual(versionNames(rig), ["v0.2.0", "v0.3.0"], "v0.1.0, which no run names any more, is pruned with its build");
});

test("A11-191: the main channel has no Release, so it asks for nothing and says so", async () => {
  const { rig, server } = await shipping();
  rig.release("0.1.0", "a fix", SHIPS);
  rig.onMain("a commit on main");
  assert.equal(update({ version: undefined, channel: "main" }, rig.deps()), true);
  assert.equal(currentVersionName(rig.tool), rig.mainName());
  assert.deepEqual(server.requests(), []);
  assert.ok(rig.said.some((line) => /^agent-org update: main-[0-9a-f]{8} is not a release, so it has no UI build to fetch/.test(line)), rig.said.join("\n"));
});

// A11-363: every board with an instance service is watched without a person remembering to start the watchdog.
test("the update registers the watchdog service on a machine that runs the instance and has none, and says so", () => {
  const rig = updateFixture();
  rig.release("0.1.0");
  const stub = stubServices(rig.home);
  const calls: string[] = [];
  stub.files.set(unitFor("instance", stub.services).path, "the instance's unit");
  const services = { ...stub.services, run: (file: string, args: string[]): RunResult => { calls.push([file, ...args].join(" ")); return { status: 0, stdout: args[1] === "is-active" ? "active\n" : "", stderr: "" }; } };
  update({ version: undefined, channel: "release" }, rig.deps({ ...watchdogWiring(services) }));
  assert.ok(rig.said.includes("agent-org update: registered the watchdog service, which restarts the instance when it stalls: `agent-org stop watchdog` turns it off"), rig.said.join("\n"));
  assert.ok(stub.files.has(unitFor("watchdog", services).path), "the timer is written");
  assert.ok(calls.includes("systemctl --user enable agent-org-watchdog.timer") && calls.includes("systemctl --user restart agent-org-watchdog.timer"), calls.join("\n"));
});

test("the update leaves the watchdog alone where it is registered (a person's stop of it stays a stop), and where there is no instance service to watch", () => {
  const registered = stubServices(tmpDir("watchdog-wiring-"));
  registered.files.set(unitFor("instance", registered.services).path, "x");
  registered.files.set(unitFor("watchdog", registered.services).path, "x");
  assert.deepEqual(watchdogWiring(registered.services).watchdog(), { said: [], failed: [] });
  assert.deepEqual(registered.calls.filter((call) => /enable|restart/.test(call)), [], "a registered watchdog is not enabled or restarted");
  const alone = stubServices(tmpDir("watchdog-wiring-"));
  assert.deepEqual(watchdogWiring(alone.services).watchdog(), { said: [], failed: [] });
  assert.equal(alone.files.has(unitFor("watchdog", alone.services).path), false, "a machine with no instance service gets no watchdog");
});

test("a watchdog that cannot be registered is said as an error with the command that does it, and fails nothing", () => {
  const stub = stubServices(tmpDir("watchdog-wiring-"));
  stub.files.set(unitFor("instance", stub.services).path, "x");
  const refusing = { ...stub.services, run: (): RunResult => ({ status: 1, stdout: "", stderr: "Failed to connect to bus" }) };
  const { said, failed } = watchdogWiring(refusing).watchdog();
  assert.deepEqual(said, []);
  assert.match(failed[0]!, /^the watchdog service could not be registered: .*Failed to connect to bus\. Run `agent-org start watchdog`$/);
});

// A11-500: the update runs the repair each failing doctor row carries, as `doctor --fix` does, with the update's own rules.
/** A row that failed, and whose repair records `name` in `ran` and answers ok, or not ok when it `fails`. */
const repairRow = (ran: string[], name: string, { fails = false, runs }: { fails?: boolean; runs?: RepairRuns } = {}): RepairableRow => ({
  name, ok: false,
  repair: { says: `fix ${name}`, ...(runs === undefined ? {} : { runs }), run: () => { ran.push(name); return Promise.resolve({ ok: !fails, line: fails ? `${name} broke` : `${name} done` }); } },
});

/** An install already at the newest release, so an update moves nothing. */
function atNewest() {
  const rig = installed();
  update({ version: undefined, channel: "release" }, rig.deps());
  rig.said.length = 0;
  return rig;
}

const reading = (rows: readonly RepairableRow[], read?: () => void) => ({ diagnose: () => { read?.(); return Promise.resolve(rows); }, runsLive: () => false });

test("A11-500: the update runs the doctor repairs after its keep steps, skips access and frozen rows and rows that would run the update again, and a failing repair does not fail the update", async () => {
  const rig = atNewest();
  const order: string[] = [];
  const ran: string[] = [];
  const rows: RepairableRow[] = [
    repairRow(ran, "instance service"),
    { name: "chromium", ok: false, repair: { item: "access", says: "install the libraries as root" } },
    { name: "herdr version", ok: true, warning: true, repair: { item: "frozen", says: "move herdr to its pin" } },
    repairRow(ran, "update lag", { runs: "update" }),
    repairRow(ran, "flake log", { fails: true }),
    repairRow(ran, "terminal answering", { runs: "start" }),
    repairRow(ran, "watchdog service"),
  ];
  const deps = rig.deps({
    watchdog: () => { order.push("watchdog"); return { said: [], failed: [] }; },
    repair: reading(rows, () => order.push("diagnose")),
  });
  const lock = (work: () => void) => { order.push("lock"); work(); order.push("unlock"); };
  assert.equal(await runUpdate({ version: undefined, channel: "release" }, deps, lock), 0, "a repair that fails does not fail the update");
  assert.deepEqual(order, ["lock", "watchdog", "unlock", "diagnose"], "the rows are read after the keep steps, once the lock is released");
  assert.deepEqual(ran, ["instance service", "flake log", "watchdog service"], "only the rows the update may repair run, and the one after a failure still runs");
  assert.deepEqual(rig.said.slice(-7), [
    "agent-org update: repaired instance service: instance service done",
    "agent-org update: left for a person (access): chromium: install the libraries as root",
    "agent-org update: left for a person (frozen): herdr version: move herdr to its pin",
    "agent-org update: left to the update that is running now: update lag: fix update lag",
    "agent-org update: could not repair flake log: flake log broke",
    "agent-org update: left as it is by the update, since a service that is not running may be a person's choice (`agent-org stop`, an onboard opt-out); `agent-org doctor --fix` starts it: terminal answering: fix terminal answering",
    "agent-org update: repaired watchdog service: watchdog service done",
  ]);
  assert.deepEqual(rig.errors, []);
});

test("A11-500: the repairs run after a refused update too", async () => {
  const rig = atNewest();
  const ran: string[] = [];
  await assert.rejects(runUpdate({ version: "v9.9.9", channel: "release" }, rig.deps({ repair: reading([repairRow(ran, "instance service")]) })), /v9\.9\.9 is not a release it holds/);
  assert.deepEqual(ran, ["instance service"], "the move was refused, and the machine is still repaired");
});

test("A11-500: an update that moved current leaves the repairs to the next update, which runs the new release", async () => {
  const rig = installed();
  const ran: string[] = [];
  assert.equal(await runUpdate({ version: undefined, channel: "release" }, rig.deps({ repair: reading([repairRow(ran, "ui answering")]) })), 0);
  assert.equal(currentVersionName(rig.tool), "v0.10.0");
  assert.deepEqual(ran, [], "the code running is v0.1.0's, whose own `start` the guard refuses, and the services it just restarted may not answer yet");
  assert.equal(rig.said.at(-1), "agent-org update: the doctor's repairs wait for the next update, which runs v0.10.0: this one runs the release it moved from");
});

test("A11-500: an update refused its lock runs no repair, since another update is moving the tool", async () => {
  const rig = atNewest();
  const ran: string[] = [];
  const held = () => { throw new Error("another agent-org update is running (pid 7)"); };
  await assert.rejects(runUpdate({ version: undefined, channel: "release" }, rig.deps({ repair: reading([repairRow(ran, "instance service")]) }), held), /another agent-org update is running/);
  assert.deepEqual(ran, []);
});

test("A11-500: doctor rows that cannot be read are one error line, and fail nothing", async () => {
  const rig = atNewest();
  const unreadable = rig.deps({ repair: { diagnose: () => Promise.reject(new Error("the host file is not JSON\nat line 3")), runsLive: () => false } });
  assert.equal(await runUpdate({ version: undefined, channel: "release" }, unreadable), 0);
  assert.deepEqual(rig.errors, ["agent-org update: the doctor's repairs stopped: the host file is not JSON"]);
});
