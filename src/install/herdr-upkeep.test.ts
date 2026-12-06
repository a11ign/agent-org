// no-token: none -- herdr, `git ls-remote`, herdr.dev and the service manager are stand-ins; the status file is written into a temporary directory
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpDir } from "../lib/tmp-fixture.ts";
import type { RunResult } from "./service.ts";
import {
  describeInstalled, fetchHerdrNewest, reinstallPlugin, herdrBehind, herdrOutput, herdrStatusPath, herdrUpkeep, herdrVersionOf, installedPlugin, integrationStates, isBehind, newestPluginTag, newestReleaseTag, pluginEntries,
  readHerdrStatus, writeHerdrStatus, type HerdrStatus, type HerdrStatusFile, type PluginFailure,
} from "./herdr-upkeep.ts";
import { REPO, OK, TAGS, OLD_ID, NEW_ID, OLD_ROOT, webUi, pluginsJson, statusText, afterRun, world, installs, NEWER } from "./herdr-upkeep-fixture.ts";


test("A11-184: the integration status is read per agent: current, outdated (v8 < v10), not installed, no line, and a line that is not a state", () => {
  const states = (text: string) => integrationStates(text).map(({ name, state, detail }) => [name, state, detail]);
  assert.deepEqual(states(statusText("current (v10)", "current (v8)")), [["claude", "current", "current (v10)"], ["codex", "current", "current (v8)"], ["opencode", "current", "current (v13)"]]);
  assert.deepEqual(states("claude: outdated (v8 < v10)\ncodex: current (v8) (/h/.codex/x.sh)\n"), [["claude", "outdated", "outdated (v8 < v10)"], ["codex", "current", "current (v8)"], ["opencode", "missing", "not listed by herdr"]]);
  assert.deepEqual(states("claude: not installed (/h/.claude/hooks/x.sh)\n"), [["claude", "missing", "not installed"], ["codex", "missing", "not listed by herdr"], ["opencode", "missing", "not listed by herdr"]]);
  assert.deepEqual(states("claude: currently broken\ncodex: ???\n"), [["claude", "missing", "currently broken"], ["codex", "missing", "???"], ["opencode", "missing", "not listed by herdr"]], "unknown is never read as current: an install is idempotent");
  assert.deepEqual(states("pi: current (v3)\n").map(([, state]) => state), ["missing", "missing", "missing"], "only the three agent-org agents are read");
});

test("A11-184: an installed plugin is read from plugins.json by its source, and is where its release tag or its commit says", () => {
  const pinned = installedPlugin(pluginsJson(null), REPO);
  assert.deepEqual(pinned, { pluginId: OLD_ID, ref: null, commit: "35bf28fa1234567890abcdef1234567890abcdef", root: OLD_ROOT });
  assert.equal(describeInstalled(pinned!), "@35bf28fa");
  assert.equal(describeInstalled(installedPlugin(pluginsJson("v0.4.13"), REPO)!), "v0.4.13");
  assert.equal(describeInstalled(installedPlugin(pluginsJson("main"), REPO)!), "@35bf28fa", "a branch is not where it is: the commit is");
  assert.equal(installedPlugin(pluginsJson(null), "someone/else"), null);
  assert.equal(installedPlugin(null, REPO), null);
  assert.equal(installedPlugin("not json", REPO), null);
  assert.equal(installedPlugin("{}", REPO), null);
});

test("A11-184: a plugin is behind when it is on no release tag, or an older one", () => {
  const at = (ref: string | null) => installedPlugin(pluginsJson(ref), REPO)!;
  assert.deepEqual([null, "35bf28fa", "main", "v0.4.12", "v0.4.9", "v0.4.13", "v0.5.0"].map((ref) => isBehind(at(ref), "v0.4.13")), [true, true, true, true, true, false, false]);
});

test("A11-184: the newest release tag is numeric and release-only: a branch, a pre-release and a moving name are never chosen, and a remote with none is a refusal", () => {
  assert.equal(newestReleaseTag(TAGS), "v0.4.13", "v0.4.13 is newer than v0.4.9, which git's lexical order puts last");
  const none = "aaa\trefs/tags/v0.5.0-rc1\nbbb\trefs/tags/latest\nccc\trefs/tags/main\nddd\trefs/heads/main\n";
  assert.equal(newestReleaseTag(none), null);
  assert.throws(() => newestPluginTag(REPO, () => none), /devswha\/herdr-web-ui has no release tag, and agent-org installs a plugin only at a release tag, never a branch/);
  assert.throws(() => newestPluginTag(REPO, () => { throw new Error("fatal: could not resolve host\nmore"); }), /^Error: could not list the release tags of devswha\/herdr-web-ui: fatal: could not resolve host$/);
  assert.equal(newestPluginTag(REPO, () => TAGS), "v0.4.13");
});

test("A11-184: herdr is behind when its bare version is older than the newest; a version that is not x.y.z is not known, never behind", () => {
  assert.equal(herdrVersionOf("herdr 0.9.3\n"), "0.9.3");
  assert.equal(herdrVersionOf("no version"), null);
  assert.deepEqual([herdrBehind("0.9.3", "0.9.5"), herdrBehind("0.9.5", "0.9.5"), herdrBehind("0.10.0", "0.9.5"), herdrBehind("0.9.3", "0.9.5-rc1"), herdrBehind("x", "0.9.5")], [true, false, false, false, false]);
});

test("A11-184: auto-update re-installs an outdated claude integration, says what changed, and does not touch a current codex or opencode integration", () => {
  const upkeep = world({ claude: "outdated (v8 < v10)" });
  const { said, failed } = upkeep.run();
  assert.deepEqual(said, ["reinstalled herdr's claude integration (it was outdated (v8 < v10); now current (v10))"]);
  assert.deepEqual(failed, []);
  assert.ok(upkeep.calls.includes("integration install claude"));
  assert.ok(!upkeep.calls.includes("integration install codex"), "a current integration is left alone");
  assert.ok(!upkeep.calls.includes("integration install opencode"), "a current integration is left alone");
});

test("A11-184: auto-update installs a missing codex integration and an outdated opencode one, and with all three current runs no install and says nothing", () => {
  const missing = world({ codex: "not installed" });
  assert.deepEqual(missing.run().said, ["reinstalled herdr's codex integration (it was not installed; now current (v8))"]);
  const outdatedOpencode = world({ opencode: "outdated (v12 < v13)" });
  assert.deepEqual(outdatedOpencode.run().said, ["reinstalled herdr's opencode integration (it was outdated (v12 < v13); now current (v13))"]);
  assert.ok(outdatedOpencode.calls.includes("integration install opencode"));
  const quiet = world();
  assert.deepEqual(quiet.run(), { said: [], failed: [], newFailures: 0 }, "a quiet ten-minute run adds no line to the log");
  assert.deepEqual(quiet.calls.filter((call) => call.includes("install")), []);
  assert.deepEqual(quiet.restarts, []);
});

test("A11-184: a herdr build that prints NO opencode line is left alone by the upkeep -- the install cannot teach a herdr that does not know the name, and doctor owns the warning (PR review, 2026-12-06)", () => {
  const preOpenCode = world({ unlisted: ["opencode"] });
  const { said, failed } = preOpenCode.run();
  assert.deepEqual(said, [], "nothing is reinstalled and nothing is said: the quiet ten-minute run stays quiet on a herdr that predates OpenCode");
  assert.deepEqual(failed, [], "unlisted is not a failure the upkeep retries: a failed reinstall every ten minutes is the noise `unknownToHerdr` exists to avoid");
  assert.ok(!preOpenCode.calls.some((call) => call.includes("integration install")), `no install is attempted: ${preOpenCode.calls.join(", ")}`);
  // The control: the SAME world with herdr LISTING opencode outdated does reinstall it -- the skip is the missing line, not the agent.
  const listed = world({ opencode: "outdated (v12 < v13)" });
  listed.run();
  assert.ok(listed.calls.includes("integration install opencode"));
});

test("A11-184: an integration that fails to install, or installs and is still not current, is a failure naming the command; a status that cannot be read stops the integrations only", () => {
  const refused = world({ claude: "outdated (v8 < v10)", fail: ["integration install claude"] });
  assert.deepEqual(refused.run().failed, ["herdr's claude integration is outdated (v8 < v10), and `herdr integration install claude` failed: herdr: integration install claude refused"]);
  const stuck = world({ claude: "outdated (v8 < v10)", unchanged: true });
  assert.deepEqual(stuck.run().failed, ["`herdr integration install claude` ran, but herdr's claude integration is still outdated (v8 < v10)"]);
  const unreadable = world({ fail: ["integration status"] });
  const { failed } = unreadable.run();
  assert.match(failed[0], /^could not read `herdr integration status` \(herdr: integration status refused\), so herdr's claude, codex and opencode integrations were not checked$/);
  assert.equal(unreadable.statuses.length, 1, "the plugins and the status file are still done");
});

test("A11-184: a plugin pinned to a commit moves to the newest release tag with `herdr plugin install <repo> --ref <tag> -y`, bun leading PATH, and only the terminal restarts", () => {
  const upkeep = world({ ref: null });
  const { said, failed } = upkeep.run();
  assert.ok(upkeep.calls.includes("plugin install devswha/herdr-web-ui --ref v0.4.13 -y"));
  assert.deepEqual(upkeep.envs, [{ PATH: "/h/.bun/bin:/usr/bin:/bin" }]);
  assert.deepEqual(said, ["moved the herdr plugin devswha/herdr-web-ui from @35bf28fa to v0.4.13", "restarted the terminal service so it runs herdr web ui v0.4.13"]);
  assert.deepEqual(failed, []);
  assert.deepEqual(upkeep.restarts, ["terminal after v0.4.13"]);
  assert.ok(!upkeep.calls.some((call) => /^(update|server|stop|start|restart)/.test(call)), "herdr itself is never upgraded or restarted");
});

test("A11-184: a plugin on an older release tag moves to the newest one", () => {
  const upkeep = world({ ref: "v0.4.12" });
  assert.deepEqual(upkeep.run().said[0], "moved the herdr plugin devswha/herdr-web-ui from v0.4.12 to v0.4.13");
  assert.equal(upkeep.state.ref, "v0.4.13");
});

test("A11-184: a plugin already at the newest tag runs no install and no restart", () => {
  const upkeep = world({ ref: "v0.4.13" });
  assert.deepEqual(upkeep.run(), { said: [], failed: [], newFailures: 0 });
  assert.ok(!upkeep.calls.some((call) => call.startsWith("plugin install")));
  assert.deepEqual(upkeep.restarts, []);
});

test("A11-184: a terminal that is stopped or not registered is not started when the web UI moves", () => {
  for (const terminal of ["stopped", "not-registered"] as const) {
    const upkeep = world({ ref: null, terminal });
    assert.deepEqual(upkeep.run().said, ["moved the herdr plugin devswha/herdr-web-ui from @35bf28fa to v0.4.13"]);
    assert.deepEqual(upkeep.restarts, [], terminal);
  }
});

test("A11-184: a terminal that refuses to restart is a failure with the command to run; the move stands", () => {
  const upkeep = world({ ref: null });
  const deps = { ...upkeep.deps, restartTerminal: () => { throw new Error("systemctl --user restart agent-org-terminal.service failed: no\nmore"); } };
  const { said, failed } = herdrUpkeep(deps);
  assert.deepEqual(said, ["moved the herdr plugin devswha/herdr-web-ui from @35bf28fa to v0.4.13"]);
  assert.deepEqual(failed, ["the herdr web ui moved, but the terminal service did not restart: systemctl --user restart agent-org-terminal.service failed: no. Run `agent-org start terminal`"]);
});

test("A11-184: a remote with only main, a pre-release and `latest` moves nothing and logs the refusal", () => {
  const upkeep = world({ ref: null, remote: "aaa\trefs/tags/v0.5.0-rc1\nbbb\trefs/tags/latest\nccc\trefs/heads/main\n" });
  const { said, failed } = upkeep.run();
  assert.deepEqual(said, []);
  assert.deepEqual(failed, ["devswha/herdr-web-ui has no release tag, and agent-org installs a plugin only at a release tag, never a branch, so the herdr plugin devswha/herdr-web-ui stays at @35bf28fa"]);
  assert.ok(!upkeep.calls.some((call) => call.startsWith("plugin install")));
  assert.deepEqual(upkeep.restarts, []);
});

test("A11-184: a plugin that fails to install stays where it is, and nothing restarts", () => {
  const refused = world({ ref: null, fail: ["plugin install devswha/herdr-web-ui --ref v0.4.13 -y"] });
  const { failed, newFailures } = refused.run();
  assert.deepEqual(failed, ["the herdr plugin devswha/herdr-web-ui is at @35bf28fa and `herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y` failed (exit 1); herdr said:\nherdr: plugin install devswha/herdr-web-ui --ref v0.4.13 -y refused\nmore"]);
  assert.equal(newFailures, 1);
  assert.deepEqual(refused.restarts, []);
});

test("A11-184: with no bun the plugin is not moved, and the failure says how to get one", () => {
  const upkeep = world({ ref: null, bun: null });
  const { failed } = upkeep.run();
  assert.match(failed[0], /^the herdr plugin devswha\/herdr-web-ui is at @35bf28fa, and v0\.4\.13 is out; it builds with bun, which this machine has none of.*agent-org onboard/);
  assert.ok(!upkeep.calls.some((call) => call.startsWith("plugin install")));
});

test("A11-184: a plugin that is not installed is not installed by upkeep, and a plugin a person installed by hand is never touched", () => {
  const absent = world({ installed: false });
  assert.deepEqual(absent.run(), { said: [], failed: [], newFailures: 0 });
  assert.ok(!absent.calls.some((call) => call.startsWith("plugin install") || call.startsWith("git ls-remote")));
  const byHand = { plugin_id: "someone.else", source: { kind: "github", owner: "someone", repo: "else", resolved_commit: "abc" } };
  const upkeep = world({ ref: "v0.4.13", extraPlugins: [byHand] });
  upkeep.run();
  assert.deepEqual(upkeep.calls.filter((call) => call.includes("someone")), []);
  assert.deepEqual(upkeep.statuses[0].plugins.map((entry) => entry.repo), [REPO]);
});

test("A11-184: it records the newest versions in the status file, and a herdr version that cannot be read is a failure and a recorded reason", () => {
  const upkeep = world({ ref: null });
  upkeep.run();
  assert.deepEqual(upkeep.statuses, [{ checkedAt: "2026-10-24T10:00:00.000Z", herdr: { newest: "0.9.5" }, plugins: [{ repo: REPO, newest: "v0.4.13" }] }]);
  const unread = world({ newest: { why: "https://herdr.dev/latest.json answered 503" } });
  const { failed } = unread.run();
  assert.deepEqual(failed, ["could not read herdr's newest version: https://herdr.dev/latest.json answered 503"]);
  assert.deepEqual(unread.statuses[0].herdr, { why: "https://herdr.dev/latest.json answered 503" });
});

test("A11-184: on a machine where herdr cannot start, upkeep does nothing and says nothing, run after run", () => {
  const upkeep = world({ claude: "outdated (v8 < v10)", ref: null });
  const quiet = herdrUpkeep({ ...upkeep.deps, herdr: () => ({ status: null, stdout: "", stderr: "spawn herdr ENOENT" }) });
  assert.deepEqual(quiet, { said: [], failed: [], newFailures: 0 });
  assert.deepEqual(upkeep.statuses, [], "and no status file is written for it");
});

test("A11-184: upkeep never throws: a herdr that cannot start, or a status file that cannot be written, is a line", () => {
  const upkeep = world({ ref: "v0.4.13" });
  const broken = herdrUpkeep({ ...upkeep.deps, herdr: () => { throw new Error("spawn herdr ENOENT"); } });
  assert.deepEqual(broken, { said: [], failed: ["herdr upkeep stopped: spawn herdr ENOENT"], newFailures: 0 });
  const unwritable = herdrUpkeep({ ...upkeep.deps, writeStatus: () => { throw new Error("EACCES: permission denied"); } });
  assert.deepEqual(unwritable.failed, ["could not write herdr-status.json: EACCES: permission denied"]);
});

test("A11-184: herdr's newest version is read from the file its channel names: stable from latest.json, preview from preview.json", async () => {
  const asked: string[] = [];
  const recordingJson = async (url: string) => { asked.push(url); return { version: "0.9.5", notes: "x" }; };
  const channel = (name: string) => (args: string[]): RunResult => (args.join(" ") === "channel show" ? { status: 0, stdout: `${name}\n`, stderr: "" } : OK);
  assert.deepEqual(await fetchHerdrNewest(channel("stable"), recordingJson), { version: "0.9.5" });
  await fetchHerdrNewest(channel("preview"), recordingJson);
  await fetchHerdrNewest(() => ({ status: 1, stdout: "", stderr: "no" }), recordingJson);
  assert.deepEqual(asked, ["https://herdr.dev/latest.json", "https://herdr.dev/preview.json", "https://herdr.dev/latest.json"]);
  assert.deepEqual(await fetchHerdrNewest(channel("stable"), async () => ({ version: "nightly" })), { why: "https://herdr.dev/latest.json gives no version of the form x.y.z" });
  assert.deepEqual(await fetchHerdrNewest(channel("stable"), async () => { throw new Error("fetch failed"); }), { why: "fetch failed" });
  const noHerdr = await fetchHerdrNewest(() => ({ status: null, stdout: "", stderr: "spawn herdr ENOENT" }), async () => { throw new Error("must not be asked"); });
  assert.deepEqual(noHerdr, { why: "herdr cannot run: spawn herdr ENOENT" }, "no HTTP call for a machine without herdr");
});

test("A11-184: the status file is written whole and read back as absent, unreadable or the status", () => {
  const path = herdrStatusPath({ AGENT_ORG_HOME: tmpDir("herdr-status-") }, "/unused");
  assert.ok(path.endsWith("/herdr-status.json"));
  assert.deepEqual(readHerdrStatus(path), { kind: "absent" });
  const status: HerdrStatus = { checkedAt: "2026-10-24T10:00:00.000Z", herdr: { newest: "0.9.5" }, plugins: [{ repo: REPO, newest: "v0.4.13" }, { repo: "a/b", why: "no release tag" }] };
  writeHerdrStatus(path, status);
  assert.deepEqual(readHerdrStatus(path), { kind: "status", status });
  assert.deepEqual(readHerdrStatus(path, () => "{"), { kind: "unreadable", why: "it is not valid JSON" });
  assert.deepEqual(readHerdrStatus(path, () => "{\"checkedAt\":\"x\",\"herdr\":{},\"plugins\":[]}"), { kind: "unreadable", why: "it is not a herdr status" });
  assert.deepEqual(readHerdrStatus(path, () => { throw new Error("EACCES"); }), { kind: "unreadable", why: "EACCES" });
});

// A11-287: the web UI's manifest id changed at v0.4.16, so an install ADDS an entry; plugins are read by their source repository, a stale copy is removed, and a step that does not take is said once.


test("A11-287: an install that adds the renamed entry is read back at the new tag, the terminal restarts onto it, and then the stale entry is uninstalled", () => {
  const upkeep = world({ ref: "v0.4.12", rename: true });
  const { said, failed, newFailures } = upkeep.run();
  assert.deepEqual(said, [
    "moved the herdr plugin devswha/herdr-web-ui from v0.4.12 to v0.4.13",
    "restarted the terminal service so it runs herdr web ui v0.4.13",
    "removed the stale herdr plugin devswha.herdr-web-ui, which v0.4.13 replaced",
  ]);
  assert.deepEqual([failed, newFailures], [[], 0]);
  assert.deepEqual(upkeep.calls.filter((call) => /^(plugin|terminal)/.test(call)), ["plugin install devswha/herdr-web-ui --ref v0.4.13 -y", "terminal restarted", "plugin uninstall devswha.herdr-web-ui"], "the terminal runs the new copy before the old one goes");
  assert.deepEqual(upkeep.state.plugins.map((plugin) => (plugin as { plugin_id: string }).plugin_id), [NEW_ID]);
  const again = world({ plugins: upkeep.state.plugins, ref: "v0.4.13" });
  assert.deepEqual(again.run(), { said: [], failed: [], newFailures: 0 });
  assert.deepEqual(installs(again.calls), [], "the second run installs nothing and adds no line");
});

test("A11-287, A11-500: an install that exits 0 and leaves plugins.json unchanged is one failure with herdr's own output; the next run tries it again quietly, and a newer tag tries once more", () => {
  const first = world({ ref: "v0.4.12", unchanged: true });
  const { said, failed, newFailures } = first.run();
  const command = "herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y";
  assert.deepEqual(said, []);
  assert.equal(failed.length, 1);
  assert.equal(failed[0], `\`${command}\` ran, but herdr's plugins.json does not list devswha/herdr-web-ui at v0.4.13; herdr said:\nbuilding devswha/herdr-web-ui\nbun install\ninstalled devswha.ovis\nwarning: the manifest id changed`);
  assert.equal(newFailures, 1);
  const failure: PluginFailure = { command, tag: "v0.4.13", output: "building devswha/herdr-web-ui\nbun install\ninstalled devswha.ovis\nwarning: the manifest id changed", at: "2026-10-24T10:00:00.000Z" };
  assert.deepEqual(first.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13", failed: failure }]);
  const retried = world({ ref: "v0.4.12", unchanged: true, last: afterRun(first) });
  assert.deepEqual(retried.run(), { said: [], failed: [], newFailures: 0 }, "a repeat of the same failure adds no line");
  assert.deepEqual(installs(retried.calls), [`plugin install ${REPO} --ref v0.4.13 -y`], "A11-500: the same tag is tried again, once");
  assert.deepEqual(retried.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13", failed: failure }], "and the first record stands");
  const newer = world({ ref: "v0.4.12", unchanged: true, last: afterRun(first), remote: NEWER });
  const onNewer = newer.run();
  assert.deepEqual(installs(newer.calls), ["plugin install devswha/herdr-web-ui --ref v0.4.14 -y"]);
  assert.equal(onNewer.newFailures, 1);
  assert.equal(newer.statuses[0].plugins[0].failed?.tag, "v0.4.14");
});

test("A11-287, A11-500: an install that exits non-zero is retried the same way, and its line holds herdr's stderr", () => {
  const fail = ["plugin install devswha/herdr-web-ui --ref v0.4.13 -y"];
  const first = world({ ref: "v0.4.12", fail });
  const { failed, newFailures } = first.run();
  assert.match(failed[0], /failed \(exit 1\); herdr said:\nherdr: plugin install devswha\/herdr-web-ui --ref v0\.4\.13 -y refused\nmore$/);
  assert.equal(newFailures, 1);
  const retried = world({ ref: "v0.4.12", fail, last: afterRun(first) });
  assert.deepEqual(retried.run(), { said: [], failed: [], newFailures: 0 });
  assert.deepEqual(installs(retried.calls), [`plugin install ${REPO} --ref v0.4.13 -y`]);
  const recovered = world({ ref: "v0.4.12", last: afterRun(first) });
  assert.deepEqual(recovered.run().said[0], "moved the herdr plugin devswha/herdr-web-ui from v0.4.12 to v0.4.13", "A11-500: a failure whose cause has passed is not held for ever");
  assert.deepEqual(recovered.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13" }], "and its record is cleared");
});

test("A11-287: a record of a failure is cleared once plugins.json shows the plugin current with no stale copy", () => {
  const stale: PluginFailure = { command: "herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y", tag: "v0.4.13", output: "it broke", at: "2026-10-24T09:00:00.000Z" };
  const last: HerdrStatusFile = { kind: "status", status: { checkedAt: "2026-10-24T09:00:00.000Z", herdr: { newest: "0.9.5" }, plugins: [{ repo: REPO, newest: "v0.4.13", failed: stale }] } };
  const fixed = world({ ref: "v0.4.13", last });
  assert.deepEqual(fixed.run(), { said: [], failed: [], newFailures: 0 });
  assert.deepEqual(fixed.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13" }]);
  const unfixed = world({ ref: "v0.4.12", unchanged: true, last });
  unfixed.run();
  assert.deepEqual(unfixed.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13", failed: stale }], "still behind: the record stands");
});

test("A11-287: a release tag that cannot be read keeps the record of an earlier failure", () => {
  const failed: PluginFailure = { command: "herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y", tag: "v0.4.13", output: "it broke", at: "2026-10-24T09:00:00.000Z" };
  const last: HerdrStatusFile = { kind: "status", status: { checkedAt: "x", herdr: { newest: "0.9.5" }, plugins: [{ repo: REPO, newest: "v0.4.13", failed }] } };
  const upkeep = world({ ref: "v0.4.12", last, remote: "aaa\trefs/heads/main\n" });
  upkeep.run();
  assert.equal(upkeep.statuses[0].plugins[0].failed, failed);
});

test("A11-287: with both entries already listed and the newest installed, no install runs: the terminal restarts onto the new root, then the stale entry is uninstalled", () => {
  const plugins = [webUi(OLD_ID, "v0.4.12", { commit: "a".repeat(40), installedAt: 1000 }), webUi(NEW_ID, "v0.4.13", { commit: "b".repeat(40), installedAt: 2000 })];
  const upkeep = world({ plugins });
  const { said, failed, newFailures } = upkeep.run();
  assert.deepEqual(installs(upkeep.calls), []);
  assert.deepEqual(said, ["restarted the terminal service so it runs herdr web ui v0.4.13", "removed the stale herdr plugin devswha.herdr-web-ui, which v0.4.13 replaced"]);
  assert.deepEqual([failed, newFailures], [[], 0]);
  assert.deepEqual(upkeep.calls.filter((call) => /^(plugin|terminal)/.test(call)), ["terminal restarted", "plugin uninstall devswha.herdr-web-ui"]);
  assert.deepEqual(upkeep.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13" }]);
});

test("A11-287, A11-500: a terminal that will not restart leaves the stale entry installed, says so once and records it; the next run restarts it again, stopped or running", () => {
  const plugins = [webUi(OLD_ID, "v0.4.12", { commit: "a".repeat(40), installedAt: 1000 }), webUi(NEW_ID, "v0.4.13", { commit: "b".repeat(40), installedAt: 2000 })];
  const upkeep = world({ plugins, restartFails: true });
  const { said, failed, newFailures } = upkeep.run();
  assert.deepEqual(upkeep.calls.filter((call) => call.startsWith("plugin uninstall")), []);
  assert.deepEqual(said, []);
  assert.deepEqual(failed, ["the herdr web ui is at v0.4.13, but the terminal service did not restart: the service manager refused the restart. The old copy stays until it does. Run `agent-org start terminal`"]);
  assert.equal(newFailures, 1);
  const failure: PluginFailure = { command: "agent-org start terminal", tag: "v0.4.13", output: "the service manager refused the restart", at: "2026-10-24T10:00:00.000Z" };
  assert.deepEqual(upkeep.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13", failed: failure }]);
  const refusedAgain = world({ plugins: [...plugins], restartFails: true, last: afterRun(upkeep) });
  assert.deepEqual(refusedAgain.run(), { said: [], failed: [], newFailures: 0 }, "a repeat is quiet");
  assert.deepEqual(refusedAgain.statuses[0].plugins[0].failed, failure);
  const stopped = world({ plugins: [...plugins], terminal: "stopped", last: afterRun(upkeep) });
  assert.deepEqual(stopped.run().said, ["restarted the terminal service so it runs herdr web ui v0.4.13", "removed the stale herdr plugin devswha.herdr-web-ui, which v0.4.13 replaced"], "a refused restart may have left it stopped: it is started again");
  assert.deepEqual(stopped.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13" }]);
});

test("A11-500: a terminal that did not restart onto a moved web UI is restarted by the next run, with nothing else to do", () => {
  const first = world({ ref: "v0.4.12", restartFails: true });
  assert.equal(first.run().newFailures, 1);
  const next = world({ ref: "v0.4.13", last: afterRun(first) });
  assert.deepEqual(next.run(), { said: ["restarted the terminal service so it runs herdr web ui v0.4.13"], failed: [], newFailures: 0 });
  assert.deepEqual(installs(next.calls), [], "the plugin is current: only the restart is owed");
  assert.deepEqual(next.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13" }]);
});

test("A11-287: a stopped terminal is not started and its stale copy stays, since its unit may still name it; with no terminal registered the stale copy goes", () => {
  const plugins = [webUi(OLD_ID, "v0.4.12", { commit: "a".repeat(40), installedAt: 1000 }), webUi(NEW_ID, "v0.4.13", { commit: "b".repeat(40), installedAt: 2000 })];
  const stopped = world({ plugins, terminal: "stopped" });
  assert.deepEqual(stopped.run(), { said: [], failed: [], newFailures: 0 });
  assert.deepEqual(stopped.restarts, []);
  assert.deepEqual(stopped.calls.filter((call) => call.startsWith("plugin uninstall")), []);
  const none = world({ plugins: [...plugins], terminal: "not-registered" });
  assert.deepEqual(none.run().said, ["removed the stale herdr plugin devswha.herdr-web-ui, which v0.4.13 replaced"]);
  assert.deepEqual(none.restarts, []);
});

test("A11-287: a recorded install failure does not hold the cleanup once a hand install made the plugin current", () => {
  const plugins = [webUi(OLD_ID, "v0.4.12", { commit: "a".repeat(40), installedAt: 1000 }), webUi(NEW_ID, "v0.4.13", { commit: "b".repeat(40), installedAt: 2000 })];
  const failed: PluginFailure = { command: "herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y", tag: "v0.4.13", output: "it broke", at: "2026-10-24T09:00:00.000Z" };
  const upkeep = world({ plugins, last: { kind: "status", status: { checkedAt: "x", herdr: { newest: "0.9.5" }, plugins: [{ repo: REPO, newest: "v0.4.13", failed }] } } });
  assert.equal(upkeep.run().said.at(-1), "removed the stale herdr plugin devswha.herdr-web-ui, which v0.4.13 replaced");
  assert.deepEqual(upkeep.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13" }]);
});

test("A11-287, A11-500: an uninstall that fails, or exits 0 and leaves the entry, is one failure with herdr's output, and is tried again quietly with no second restart", () => {
  const plugins = [webUi(OLD_ID, "v0.4.12", { commit: "a".repeat(40), installedAt: 1000 }), webUi(NEW_ID, "v0.4.13", { commit: "b".repeat(40), installedAt: 2000 })];
  const command = "herdr plugin uninstall devswha.herdr-web-ui";
  const refused = world({ plugins, fail: ["plugin uninstall devswha.herdr-web-ui"] });
  const first = refused.run();
  assert.deepEqual(first.failed, ["the herdr plugin devswha/herdr-web-ui is at v0.4.13, but its stale copy devswha.herdr-web-ui stays: `herdr plugin uninstall devswha.herdr-web-ui` failed (exit 1); herdr said:\nherdr: plugin uninstall devswha.herdr-web-ui refused\nmore"]);
  assert.equal(first.newFailures, 1);
  assert.equal(refused.statuses[0].plugins[0].failed?.command, command);
  const retried = world({ plugins, fail: ["plugin uninstall devswha.herdr-web-ui"], last: afterRun(refused) });
  assert.deepEqual(retried.run(), { said: [], failed: [], newFailures: 0 });
  assert.deepEqual(retried.calls.filter((call) => /^(plugin|terminal)/.test(call)), ["plugin uninstall devswha.herdr-web-ui"], "the uninstall again, and no restart: the terminal restarted in the run that recorded it");
  const lingering = world({ plugins, lingers: true });
  assert.match(lingering.run().failed[0], /`herdr plugin uninstall devswha\.herdr-web-ui` ran, but herdr's plugins\.json still lists devswha\.herdr-web-ui; herdr said:\nexit 0$/);
});

test("A11-287: a plugin a person installed by hand is not touched when the web UI has stale copies", () => {
  const byHand = { plugin_id: "someone.else", source: { kind: "github", owner: "someone", repo: "else", resolved_commit: "abc" } };
  const plugins = [webUi(OLD_ID, "v0.4.12", { commit: "a".repeat(40), installedAt: 1000 }), webUi(NEW_ID, "v0.4.13", { commit: "b".repeat(40), installedAt: 2000 }), byHand];
  const upkeep = world({ plugins });
  upkeep.run();
  assert.deepEqual(upkeep.calls.filter((call) => call.startsWith("plugin uninstall")), ["plugin uninstall devswha.herdr-web-ui"]);
});

test("A11-287: of several copies of a repository the current one has the highest release tag, then the latest install, then the last in the file; an entry with no source matches on its id", () => {
  const ids = (json: object[]) => {
    const found = pluginEntries(JSON.stringify(json), REPO)!;
    return [found.current.pluginId, found.stale.map(({ pluginId }) => pluginId)];
  };
  const entry = (id: string, ref: string | null, at?: number) => webUi(id, ref, { commit: "c".repeat(40), installedAt: at });
  assert.deepEqual(ids([entry("a", "v0.4.16", 1), entry("b", "v0.4.13", 9)]), ["a", ["b"]], "the higher tag wins over the later install");
  assert.deepEqual(ids([entry("a", "v0.4.9", 1), entry("b", "v0.4.10", 1)]), ["b", ["a"]], "numeric, not lexical");
  assert.deepEqual(ids([entry("a", "v0.4.13", 5), entry("b", "v0.4.13", 2), entry("c", "v0.4.13", 3)]), ["a", ["b", "c"]], "a tie goes to the latest install");
  assert.deepEqual(ids([entry("a", "v0.4.13", 2), entry("b", "v0.4.13", 2)]), ["b", ["a"]], "then to the last in the file");
  assert.deepEqual(ids([entry("a", null, 9), entry("b", "v0.4.1", 1)]), ["b", ["a"]], "a release tag beats none");
  assert.deepEqual(ids([entry("a", "main", 2), entry("b", null, 5)]), ["b", ["a"]], "no release tag on either: the latest install");
  assert.deepEqual(ids([{ plugin_id: "devswha.herdr-web-ui", plugin_root: "/r" }]), ["devswha.herdr-web-ui", []], "no source: the id names the repository");
  assert.deepEqual(ids([entry("a", "v0.4.13", 1), { plugin_id: "someone.else", source: { owner: "someone", repo: "else" } }]), ["a", []]);
  assert.deepEqual(ids([{ plugin_id: "devswha.herdr-web-ui", plugin_root: "/linked" }, entry(NEW_ID, "v0.4.16", 2)]), [NEW_ID, []], "a copy with no source is a link or a fixture, never stale");
  assert.deepEqual(ids([entry(NEW_ID, "v0.4.16", 2), { plugin_id: "devswha.herdr-web-ui", plugin_root: "/linked", source: { kind: "local", owner: "me", repo: "fork" } }]), [NEW_ID, []], "a copy from another repository is not this plugin");
  assert.equal(pluginEntries(JSON.stringify([{ plugin_id: "someone.else", source: { owner: "someone", repo: "else" } }]), REPO), null);
  assert.equal(installedPlugin(JSON.stringify([entry(OLD_ID, "v0.4.12", 1), entry(NEW_ID, "v0.4.16", 2)]), REPO)?.ref, "v0.4.16");
});

test("A11-287: herdr's output is stdout then stderr, trimmed, the last 20 lines and at most 2,000 characters, and says the exit when it printed nothing", () => {
  assert.equal(herdrOutput({ status: 1, stdout: "out\n", stderr: "err\n" }), "out\nerr");
  const many = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join("\n");
  assert.equal(herdrOutput({ status: 1, stdout: many, stderr: "" }).split("\n").join(","), Array.from({ length: 20 }, (_, index) => `line ${index + 11}`).join(","));
  const long = herdrOutput({ status: 1, stdout: "x".repeat(5000), stderr: "tail" });
  assert.equal(long.length, 2000);
  assert.ok(long.endsWith("x\ntail"), "the tail is kept");
  assert.equal(herdrOutput({ status: 7, stdout: "", stderr: "" }), "exit 7");
});

test("A11-287: the status file is read with and without a recorded failure, and a failure that is not one makes it unreadable", () => {
  const failed: PluginFailure = { command: "herdr plugin install devswha/herdr-web-ui --ref v0.4.13 -y", tag: "v0.4.13", output: "a\nb", at: "2026-10-24T10:00:00.000Z" };
  const path = herdrStatusPath({ AGENT_ORG_HOME: tmpDir("herdr-status-") }, "/unused");
  const status = (plugin: object) => JSON.stringify({ checkedAt: "x", herdr: { newest: "0.9.5" }, plugins: [plugin] });
  writeHerdrStatus(path, { checkedAt: "2026-10-24T10:00:00.000Z", herdr: { newest: "0.9.5" }, plugins: [{ repo: REPO, newest: "v0.4.13", failed }, { repo: "a/b", why: "no release tag", failed }] });
  const read = readHerdrStatus(path);
  assert.deepEqual(read.kind === "status" ? read.status.plugins : read, [{ repo: REPO, newest: "v0.4.13", failed }, { repo: "a/b", why: "no release tag", failed }]);
  const without = readHerdrStatus(path, () => status({ repo: REPO, newest: "v0.4.13" }));
  assert.deepEqual(without.kind === "status" ? without.status.plugins : without, [{ repo: REPO, newest: "v0.4.13" }]);
  assert.deepEqual(readHerdrStatus(path, () => status({ repo: REPO, newest: "v0.4.13", failed: { command: "x" } })), { kind: "unreadable", why: "it is not a herdr status" });
  assert.deepEqual(readHerdrStatus(path, () => status({ repo: REPO, newest: "v0.4.13", failed: "no" })), { kind: "unreadable", why: "it is not a herdr status" });
});

/** Asserts that upkeep reinstalls a plugin at the newest tag whose root lacks the `unbuilt` folders, with bun leading PATH, and restarts the terminal onto it. */
function assertReinstalled(unbuilt: string[]): void {
  const upkeep = world({ ref: "v0.4.13", unbuilt });
  const { said, failed, newFailures } = upkeep.run();
  assert.deepEqual(installs(upkeep.calls), [`plugin install ${REPO} --ref v0.4.13 -y`], unbuilt.join(","));
  assert.deepEqual(upkeep.envs, [{ PATH: "/h/.bun/bin:/usr/bin:/bin" }], "bun leads PATH, as for a move");
  assert.deepEqual(said, [`reinstalled the herdr plugin ${REPO} at v0.4.13, since it had ${unbuilt.map((folder) => `no ${folder}`).join(" and ")}`, "restarted the terminal service so it runs herdr web ui v0.4.13"]);
  assert.deepEqual([failed, newFailures], [[], 0]);
  assert.deepEqual(upkeep.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.13" }]);
}

test("A11-500, A11-469: a herdr plugin with no node_modules or no dist is reinstalled by the update, which took it for current while the web terminal was down", () => {
  for (const unbuilt of [["node_modules", "dist"], ["node_modules"], ["dist"]]) assertReinstalled(unbuilt);
  const built = world({ ref: "v0.4.13" });
  assert.deepEqual(built.run(), { said: [], failed: [], newFailures: 0 });
  assert.deepEqual(installs(built.calls), [], "a built plugin at the newest tag is left alone");
});

test("A11-500: a plugin behind with no build moves to the newest tag, which builds it", () => {
  const upkeep = world({ ref: "v0.4.12", unbuilt: ["dist"] });
  assert.deepEqual(upkeep.run().said[0], "moved the herdr plugin devswha/herdr-web-ui from v0.4.12 to v0.4.13");
  assert.deepEqual(installs(upkeep.calls), [`plugin install ${REPO} --ref v0.4.13 -y`]);
});

test("A11-500: a reinstall that leaves the build missing is one recorded failure, tried again quietly; with no bun it says how to get one", () => {
  const first = world({ ref: "v0.4.13", unbuilt: ["dist"], buildFails: true });
  const { failed, newFailures } = first.run();
  assert.match(failed[0], /^`herdr plugin install devswha\/herdr-web-ui --ref v0\.4\.13 -y` ran, but the herdr plugin devswha\/herdr-web-ui at v0\.4\.13 still has no dist in \/h\/\.config\/herdr\/plugins\/github\/devswha\.herdr-web-ui-210f; herdr said:/);
  assert.equal(newFailures, 1);
  assert.equal(first.statuses[0].plugins[0].failed?.command, `herdr plugin install ${REPO} --ref v0.4.13 -y`);
  assert.deepEqual(first.restarts, [], "a plugin that cannot run is not restarted onto");
  const again = world({ ref: "v0.4.13", unbuilt: ["dist"], buildFails: true, last: afterRun(first) });
  assert.deepEqual(again.run(), { said: [], failed: [], newFailures: 0 });
  assert.deepEqual(installs(again.calls), [`plugin install ${REPO} --ref v0.4.13 -y`]);
  const noBun = world({ ref: "v0.4.13", unbuilt: ["dist"], bun: null });
  assert.match(noBun.run().failed[0], /^the herdr plugin devswha\/herdr-web-ui at v0\.4\.13 has no dist; it builds with bun, which this machine has none of.*agent-org onboard/);
});

test("A11-500: reinstallPlugin, doctor's repair, reinstalls at the plugin's tag and restarts the terminal, and throws what did not take", () => {
  const upkeep = world({ ref: "v0.4.13", unbuilt: ["node_modules", "dist"] });
  assert.equal(reinstallPlugin(upkeep.deps, REPO), `reinstalled the herdr plugin ${REPO} at v0.4.13, since it had no node_modules and no dist; restarted the terminal service so it runs herdr web ui v0.4.13`);
  assert.deepEqual(installs(upkeep.calls), [`plugin install ${REPO} --ref v0.4.13 -y`]);
  assert.ok(!upkeep.calls.some((call) => call.startsWith("git ls-remote")), "a plugin on a release tag is reinstalled there, with no network read for the newest");
  assert.deepEqual(upkeep.statuses, [], "it records nothing: the next upkeep run reads plugins.json and the folder");
  const pinned = world({ ref: null, unbuilt: ["dist"] });
  reinstallPlugin(pinned.deps, REPO);
  assert.deepEqual(installs(pinned.calls), [`plugin install ${REPO} --ref v0.4.13 -y`], "a plugin on no release tag goes to the newest");
  const broken = world({ ref: "v0.4.13", unbuilt: ["dist"], fail: [`plugin install ${REPO} --ref v0.4.13 -y`] });
  assert.throws(() => reinstallPlugin(broken.deps, REPO), /^Error: the herdr plugin devswha\/herdr-web-ui at v0\.4\.13 has no dist and `herdr plugin install devswha\/herdr-web-ui --ref v0\.4\.13 -y` failed \(exit 1\)/);
  assert.throws(() => reinstallPlugin(world({ installed: false }).deps, REPO), /herdr's plugins\.json does not list devswha\/herdr-web-ui/);
});

test("A11-500: a plugin on a tag ahead of the newest one the remote lists is reinstalled at its own tag, and a repeat failure there is quiet", () => {
  const fail = [`plugin install ${REPO} --ref v0.4.14 -y`];
  const first = world({ ref: "v0.4.14", unbuilt: ["dist"], fail });
  const { failed, newFailures } = first.run();
  assert.deepEqual(installs(first.calls), [`plugin install ${REPO} --ref v0.4.14 -y`], "never moved back to the remote's older newest tag");
  assert.equal(newFailures, 1);
  assert.match(failed[0], /^the herdr plugin devswha\/herdr-web-ui at v0\.4\.14 has no dist and /);
  const again = world({ ref: "v0.4.14", unbuilt: ["dist"], fail, last: afterRun(first) });
  assert.deepEqual(again.run(), { said: [], failed: [], newFailures: 0 }, "the record names v0.4.14, the tag the step ran at");
  assert.deepEqual(world({ ref: "v0.4.14", unbuilt: ["dist"] }).run().said, [`reinstalled the herdr plugin ${REPO} at v0.4.14, since it had no dist`, "restarted the terminal service so it runs herdr web ui v0.4.14"]);
});

test("A11-500: a restart owed for an older tag is still owed when a newer tag is out: the stopped terminal is restarted onto the move", () => {
  const first = world({ ref: "v0.4.12", restartFails: true });
  first.run();
  const newer = world({ ref: "v0.4.13", terminal: "stopped", last: afterRun(first), remote: NEWER });
  assert.deepEqual(newer.run().said, ["moved the herdr plugin devswha/herdr-web-ui from v0.4.13 to v0.4.14", "restarted the terminal service so it runs herdr web ui v0.4.14"]);
  assert.deepEqual(newer.statuses[0].plugins, [{ repo: REPO, newest: "v0.4.14" }]);
});
