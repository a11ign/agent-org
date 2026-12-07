// no-token: none -- git runs in a remote this file builds; the services, `systemctl` and the dependency install are stand-ins (`update-fixture.ts`)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { update } from "./update.ts";
import { toolEntryOf, toolVersionAt, versionNameOf } from "./tool-versions.ts";
import { currentVersionName, withUpdateLock } from "./tool-install.ts";
import { unitFor, type ServiceName } from "./service.ts";
import { updateFixture } from "./update-fixture.ts";

/** An install at v0.1.0 in version folders, with the process running from it, and v0.2.0 cut since. */
function installedAtFirst(options: Parameters<typeof updateFixture>[0] = {}) {
  const rig = updateFixture(options);
  rig.release("0.1.0");
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  rig.runFromVersion("v0.1.0");
  rig.said.length = 0;
  rig.restarted.length = 0;
  rig.calls.length = 0;
  rig.release("0.2.0");
  return rig;
}

test("an update builds versions/<tag>, swaps current, and restarts the instance and the ui but never herdr, the terminal or the updater", () => {
  const rig = installedAtFirst({ states: { herdr: "running", instance: "running", ui: "running", terminal: "running", "auto-update": "running" } });
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  assert.equal(currentVersionName(rig.tool), "v0.2.0");
  assert.equal(lstatSync(join(rig.tool, "current")).isSymbolicLink(), true);
  assert.equal(readFileSync(join(rig.tool, "versions", "v0.2.0", "src", "bin.ts"), "utf8"), "// agent-org 0.2.0\n");
  assert.equal(existsSync(join(rig.tool, "versions", "v0.2.0", "node_modules")), true, "the release's dependencies are installed in its own folder");
  assert.equal(existsSync(join(rig.tool, "versions", "v0.2.0.partial")), false, "no half folder is left beside it");
  assert.deepEqual(rig.restarted, ["instance", "ui"]);
  assert.equal(rig.calls.some((call) => call.includes("herdr")), false, "no systemctl call names herdr");
  assert.equal(rig.statuses.at(-1)?.installed, "v0.2.0");
});

test("an update leaves the folder of the version a live run started on, and removes one no run names", () => {
  const rig = installedAtFirst({ states: { instance: "running" } });
  const old = join(rig.tool, "versions", "v0.1.0");
  rig.state.inUse = [old];
  update({ version: undefined, channel: "release" }, rig.deps());
  rig.runFromVersion("v0.2.0");
  assert.equal(existsSync(old), true, "a run that started on v0.1.0 still has its hooks and commands there");
  rig.said.length = 0;
  rig.state.inUse = [];
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.equal(existsSync(old), false, "no live or parked run names it any more");
  assert.equal(existsSync(join(rig.tool, "versions", "v0.2.0")), true, "current is never pruned");
  assert.match(rig.said.join("\n"), /removed v0\.1\.0, which no run uses/);
});

test("the folder of the process that prunes is kept, and nothing is pruned when the queue cannot be read", () => {
  const rig = installedAtFirst({ states: { instance: "running" } });
  const old = join(rig.tool, "versions", "v0.1.0");
  rig.state.inUse = [];
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.equal(existsSync(old), true, "this process runs from v0.1.0, so the folder it is running from stays");
  rig.runFromVersion("v0.2.0");
  rig.state.inUse = null;
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.equal(existsSync(old), true, "a queue that cannot be read says nothing about what is in use");
});

test("a failed build leaves current and the services untouched, and no drain record", () => {
  const rig = installedAtFirst({ states: { instance: "running", ui: "running" } });
  rig.state.failBuild = true;
  assert.throws(() => update({ version: undefined, channel: "release" }, rig.deps()), /agent-org stays at v0\.1\.0, not moved to v0\.2\.0, because building it failed: pnpm could not reach the registry/);
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
  assert.deepEqual(rig.restarted, []);
  assert.equal(existsSync(rig.drainFile), false);
});

test("a build killed half way leaves no folder that looks built, and the next update builds it whole", () => {
  const rig = installedAtFirst({ states: { instance: "running" } });
  const partial = join(rig.tool, "versions", "v0.2.0.partial");
  mkdirSync(join(partial, "src"), { recursive: true });
  writeFileSync(join(partial, "src", "bin.ts"), "// half\n");
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);
  assert.equal(readFileSync(join(rig.tool, "versions", "v0.2.0", "src", "bin.ts"), "utf8"), "// agent-org 0.2.0\n");
  assert.equal(existsSync(partial), false);
});

test("the first update from a checkout builds the first folder and rewrites the units, the launcher and the host file's tool once", () => {
  const rig = updateFixture({ states: { instance: "running", ui: "running", "auto-update": "running" } });
  rig.release("0.1.0");
  mkdirSync(rig.checkout, { recursive: true });
  const registered = ["instance", "ui", "auto-update", "herdr"] as const;
  for (const name of registered) registerFromCheckout(rig, name);
  const launcher = join(rig.binDir, "agent-org");
  mkdirSync(rig.binDir, { recursive: true });
  writeFileSync(launcher, `#!/bin/sh\nexec node '${rig.checkout}/src/bin.ts' "$@"\n`, { mode: 0o755 });
  writeFileSync(rig.hostPath, `${JSON.stringify({ clones: {}, tool: rig.checkout }, null, 2)}\n`);
  rig.files.set(rig.hostPath, readFileSync(rig.hostPath, "utf8"));
  rig.calls.length = 0;

  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), true);

  const entry = join(rig.tool, "current");
  assert.equal(currentVersionName(rig.tool), "v0.1.0");
  for (const name of ["instance", "ui"] as const) assertRunsThrough(entry, rig, name);
  assert.ok((rig.files.get(unitFor("auto-update", { ...rig.services, toolRoot: entry }).companion?.path ?? "") ?? "").includes(`"${entry}/src/bin.ts"`), "the updater runs through current too");
  assert.equal(readFileSync(launcher, "utf8"), `#!/bin/sh\nexec node '${entry}/src/bin.ts' "$@"\n`);
  assert.equal(JSON.parse(readFileSync(rig.hostPath, "utf8")).tool, entry);
  assert.equal(rig.calls.filter((call) => call === "systemctl --user daemon-reload").length, 1, "systemd reads the new units once");
  assert.deepEqual(rig.restarted, ["instance", "ui"]);
  assert.equal(existsSync(join(rig.checkout)), true, "the old checkout is left where it is");

  // The old checkout's own timer firing again, before the timer was re-armed: nothing is rewritten and nothing restarts.
  rig.calls.length = 0;
  rig.restarted.length = 0;
  assert.equal(update({ version: undefined, channel: "release" }, rig.deps()), false);
  assert.deepEqual([rig.calls, rig.restarted], [[], []]);
});

test("node started through current has TOOL_ROOT = the version folder, and a unit and the hook path name the folder, not the link", () => {
  const rig = installedAtFirst();
  update({ version: undefined, channel: "release" }, rig.deps());
  // The real expression, pinned: the probe below is its replica, because the real module's imports are the whole tool.
  const real = readFileSync(fileURLToPath(new URL("./paths.ts", import.meta.url)), "utf8");
  const expression = "export const TOOL_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));";
  assert.ok(real.includes(expression), "paths.ts still derives TOOL_ROOT from its own real path");
  const folder = join(rig.tool, "versions", "v0.2.0");
  mkdirSync(join(folder, "src", "install"), { recursive: true });
  writeFileSync(join(folder, "src", "install", "paths.ts"), `import { dirname } from "node:path";\nimport { fileURLToPath } from "node:url";\n${expression}\n`);
  writeFileSync(join(folder, "src", "probe.ts"), `import { TOOL_ROOT } from "./install/paths.ts";\nprocess.stdout.write(TOOL_ROOT);\n`);
  const ran = spawnSync(process.execPath, [join(rig.tool, "current", "src", "probe.ts")], { encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(ran.stdout, realpathSync(folder));
  assert.equal(versionNameOf(ran.stdout), "v0.2.0");
  assert.equal(toolVersionAt(ran.stdout), "v0.2.0");
  assert.equal(toolEntryOf(ran.stdout), join(rig.tool, "current"), "a unit written by a process running from a version folder names the link");
  assert.equal(readlinkSync(join(rig.tool, "current")), join("versions", "v0.2.0"));
});

test("a checkout's version is its package's, and a main build is main-<sha>", () => {
  const rig = updateFixture({ states: { instance: "running" } });
  rig.release("0.1.0");
  rig.onMain("one more commit");
  update({ version: undefined, channel: "main" }, rig.deps());
  assert.equal(currentVersionName(rig.tool), rig.mainName());
  assert.match(currentVersionName(rig.tool) ?? "", /^main-[0-9a-f]{8}$/);
  assert.equal(toolVersionAt(rig.work), "v0.1.0", "a checkout is named by its package.json's version");
});

test("two updates never run at once: the lock refuses a live holder by name, and a holder that is gone is taken over", () => {
  const rig = updateFixture();
  const lock = join(rig.tool, "update.lock");
  mkdirSync(rig.tool, { recursive: true });
  const ran: string[] = [];
  withUpdateLock(rig.tool, () => {
    ran.push("first");
    assert.throws(() => withUpdateLock(rig.tool, () => ran.push("second"), () => true), /another agent-org update is running \(pid \d+\)/);
  });
  assert.deepEqual(ran, ["first"]);
  assert.equal(existsSync(lock), false, "released when the work ends");
  writeFileSync(lock, "999999\n");
  withUpdateLock(rig.tool, () => ran.push("taken over"), () => false);
  assert.deepEqual(ran, ["first", "taken over"]);
  assert.throws(() => withUpdateLock(rig.tool, () => { throw new Error("work failed"); }), /work failed/);
  assert.equal(existsSync(lock), false, "released when the work throws");
});

test("the migration registers herdr's unit, written and not started, so an instance that finds no server starts the unit and never spawns one", () => {
  const rig = updateFixture({ states: { instance: "running" } });
  rig.release("0.1.0");
  assert.equal(rig.files.has(unitFor("herdr", rig.services).path), false);
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.equal(rig.files.has(unitFor("herdr", rig.services).path), true);
  assert.equal(rig.calls.some((call) => call.includes("start") && call.includes("herdr")), false, "written, never started or restarted by an update");
});

test("an org host (one that declares a primary project) keeps its tool and its launcher: they name the git checkout update-tool moves", () => {
  const rig = updateFixture({ states: { instance: "running" } });
  rig.release("0.1.0");
  mkdirSync(rig.checkout, { recursive: true });
  mkdirSync(rig.binDir, { recursive: true });
  const launcher = join(rig.binDir, "agent-org");
  writeFileSync(launcher, `#!/bin/sh\nexec node "${rig.checkout}/src/bin.ts" "$@"\n`, { mode: 0o755 });
  writeFileSync(rig.hostPath, `${JSON.stringify({ primary: "p", tool: rig.checkout })}\n`);
  update({ version: undefined, channel: "release" }, rig.deps());
  assert.equal(JSON.parse(readFileSync(rig.hostPath, "utf8")).tool, rig.checkout);
  assert.ok(readFileSync(launcher, "utf8").includes(rig.checkout));
});

function registerFromCheckout(rig: ReturnType<typeof updateFixture>, name: ServiceName): void {
  const unit = unitFor(name, { ...rig.services, toolRoot: rig.checkout });
  rig.files.set(unit.path, unit.text);
  if (unit.companion !== null) rig.files.set(unit.companion.path, unit.companion.text);
}

function assertRunsThrough(entry: string, rig: ReturnType<typeof updateFixture>, name: ServiceName): void {
  const unit = unitFor(name, { ...rig.services, toolRoot: entry });
  assert.equal(rig.files.get(unit.path), unit.text, `${name}'s unit runs through current`);
  assert.ok((rig.files.get(unit.path) ?? "").includes(`"${entry}/src/bin.ts"`));
}
