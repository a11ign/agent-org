// no-token: none -- every repair is a stand-in that records it ran: no program, service or file is touched
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpDirForFile } from "../lib/tmp-fixture.ts";
import { join } from "node:path";
import type { Repair } from "../plugins/manifest.ts";
import { agentOrgRepair, editHostFile, realRepairSeams, repairAll, type RepairableRow, type RepairSeams } from "./doctor-repair.ts";

/** A repair that records its name in `ran` when it runs, and answers `answer`. */
const recording = (ran: string[], name: string, over: Partial<Extract<Repair, { run: unknown }>> = {}, answer = { ok: true, line: `${name} done` }): Repair =>
  ({ says: `fix ${name}`, run: () => { ran.push(name); return Promise.resolve(answer); }, ...over });

const failing = (name: string, repair: Repair | undefined): RepairableRow => ({ name, ok: false, ...(repair === undefined ? {} : { repair }) });
const DOCTOR = { context: "doctor", dryRun: false, runsLive: () => false } as const;

test("A11-500: doctor --fix runs the repair of each failing row and diagnoses again", async () => {
  const ran: string[] = [];
  const rows: RepairableRow[] = [
    failing("instance service", recording(ran, "instance")),
    { name: "watchdog service", ok: true, warning: true, repair: recording(ran, "watchdog") },
    { name: "ui service", ok: true, repair: recording(ran, "passing row") },
    failing("node", undefined),
  ];
  const lines = await repairAll(rows, DOCTOR);
  assert.deepEqual(ran, ["instance", "watchdog"], "a failing row and a warning row are repaired, in order; a passing row and a row with no repair are not");
  assert.deepEqual(lines, ["repaired instance service: instance done", "repaired watchdog service: watchdog done"]);
});

test("A11-500: two rows that share one repair run it once", async () => {
  const ran: string[] = [];
  const shared = recording(ran, "instance");
  const lines = await repairAll([failing("instance service", shared), failing("instance answering", shared)], DOCTOR);
  assert.deepEqual(ran, ["instance"]);
  assert.deepEqual(lines, ["repaired instance service: instance done"]);
});

test("A11-500: the first row that carries a fix decides it, so core's service row, which reads the state, holds or runs a plugin row's copy; whether a run is live is read once", async () => {
  const ran: string[] = [];
  const asked: string[] = [];
  const live = { ...DOCTOR, runsLive: () => { asked.push("asked"); return true; } };
  const core = (runs?: "start" | "restart") => failing("instance answering", recording(ran, "instance", runs === undefined ? {} : { runs }));
  const plugin = (runs: "start" | "restart") => failing("local ports", recording(ran, "instance", { runs }));
  // A running instance while a run is live: core holds the restart, and the plugin's start is not run in its place.
  const held = await repairAll([core("restart"), plugin("start")], live);
  assert.deepEqual(ran, []);
  assert.equal(held.length, 2);
  for (const line of held) assert.match(line, /^waits until no run is live/);
  assert.deepEqual(asked, ["asked"], "the queue is read once for the whole run");
  // The update and a stopped instance: core leaves it, and the plugin's restart does not start it.
  for (const line of await repairAll([core("start"), plugin("restart")], { ...DOCTOR, context: "update" })) assert.match(line, /^left as it is by the update/);
  assert.deepEqual(ran, []);
  // doctor --fix and a dead instance while runs are live: core's start has no run to interrupt, so it runs, once, though the plugin's copy would wait.
  assert.deepEqual(await repairAll([core("start"), plugin("restart")], live), ["repaired instance answering: instance done"]);
  // The update and a running page that does not answer: core restarts it, though the plugin's copy is a start the update leaves.
  assert.deepEqual(await repairAll([core(), plugin("start")], { ...DOCTOR, context: "update" }), ["repaired instance answering: instance done"]);
  assert.deepEqual(ran, ["instance", "instance"]);
});

test("A11-500: a row whose repair names access or frozen is left alone, and said so", async () => {
  const rows: RepairableRow[] = [
    failing("chromium", { item: "access", says: "run the library install as root" }),
    { name: "herdr version", ok: true, warning: true, repair: { item: "frozen", says: "move herdr to the pin at a quiet moment" } },
  ];
  for (const context of ["doctor", "update"] as const) {
    assert.deepEqual(await repairAll(rows, { ...DOCTOR, context }), [
      "left for a person (access): chromium: run the library install as root",
      "left for a person (frozen): herdr version: move herdr to the pin at a quiet moment",
    ], context);
  }
});

test("A11-500: --dry-run runs no repair", async () => {
  const ran: string[] = [];
  const previewed: string[] = [];
  const rows: RepairableRow[] = [
    failing("instance service", recording(ran, "instance")),
    failing("alias tickets.port", recording(ran, "alias", { preview: () => { previewed.push("alias"); return Promise.resolve({ ok: true, line: "would move tickets.port" }); } })),
  ];
  const lines = await repairAll(rows, { ...DOCTOR, dryRun: true });
  assert.deepEqual(ran, [], "nothing runs");
  assert.deepEqual(previewed, ["alias"], "a repair that can preview itself says exactly what it would change");
  assert.deepEqual(lines, ["would repair instance service: fix instance", "would repair alias tickets.port: would move tickets.port"]);
});

test("A11-500: a repair that fails is one line, and the others still run", async () => {
  const ran: string[] = [];
  const rows: RepairableRow[] = [
    failing("herdr", recording(ran, "herdr", {}, { ok: false, line: "the download answered 503" })),
    failing("ui build", { says: "fetch it", run: () => Promise.reject(new Error("the lock is held\nsecond line")) }),
    failing("terminal service", recording(ran, "terminal")),
  ];
  const lines = await repairAll(rows, DOCTOR);
  assert.deepEqual(ran, ["herdr", "terminal"]);
  assert.deepEqual(lines, ["could not repair herdr: the download answered 503", "could not repair ui build: the lock is held", "repaired terminal service: terminal done"]);
});

test("A11-500: the --move repair waits while a run is live", async () => {
  const ran: string[] = [];
  const seams = { agentOrg: (args: readonly string[]) => { ran.push(args.join(" ")); return Promise.resolve({ status: 0, stdout: "", stderr: "" }); } } as unknown as RepairSeams;
  const rows = [failing("herdr scope", agentOrgRepair(seams, ["start", "herdr", "--move"], "restart"))];
  assert.deepEqual(await repairAll(rows, { ...DOCTOR, runsLive: () => true }), ["waits until no run is live, since it restarts what the live runs use: herdr scope: run `agent-org start herdr --move`"]);
  assert.deepEqual(ran, [], "no pane is restarted under a live run");
  assert.deepEqual(await repairAll(rows, DOCTOR), ["repaired herdr scope: `agent-org start herdr --move` ran"]);
  assert.deepEqual(ran, ["start herdr --move"]);
});

test("A11-500: the update does not run a repair that runs the update, and doctor --fix does", async () => {
  const ran: string[] = [];
  const seams = { agentOrg: (args: readonly string[]) => { ran.push(args.join(" ")); return Promise.resolve({ status: 1, stdout: "", stderr: "agent-org: the lock is held\n" }); } } as unknown as RepairSeams;
  const rows = [failing("update lag", agentOrgRepair(seams, ["update"], "update"))];
  assert.deepEqual(await repairAll(rows, { ...DOCTOR, context: "update" }), ["left to the update that is running now: update lag: run `agent-org update`"]);
  assert.deepEqual(ran, []);
  assert.deepEqual(await repairAll(rows, DOCTOR), ["could not repair update lag: `agent-org update` failed: agent-org: the lock is held"]);
  assert.deepEqual(ran, ["update"]);
});

test("A11-500: the update leaves a service that is not running as it is, since it may be a person's choice, and doctor --fix starts it", async () => {
  const ran: string[] = [];
  const seams = { agentOrg: (args: readonly string[]) => { ran.push(args.join(" ")); return Promise.resolve({ status: 0, stdout: "", stderr: "" }); } } as unknown as RepairSeams;
  const rows = [failing("ui answering", agentOrgRepair(seams, ["start", "ui"], "start"))];
  assert.deepEqual(await repairAll(rows, { ...DOCTOR, context: "update" }), ["left as it is by the update, since a service that is not running may be a person's choice (`agent-org stop`, an onboard opt-out); `agent-org doctor --fix` starts it: ui answering: run `agent-org start ui`"]);
  assert.deepEqual(ran, [], "the update starts nothing a person may have chosen to leave off");
  assert.deepEqual(await repairAll(rows, DOCTOR), ["repaired ui answering: `agent-org start ui` ran"]);
  assert.deepEqual(ran, ["start ui"]);
});

test("A11-500: the real seams start no program under the test runner", async () => {
  const seams = realRepairSeams({ env: { A11Y_PRIVATE_TMP_RUN: "/tmp/run" }, home: "/home/me", platform: "linux", arch: "x64" });
  assert.match((await seams.agentOrg(["start", "instance"])).stderr, /a test never runs a repair's real program/);
  assert.match((await seams.run("herdr", ["integration", "install", "claude"])).stderr, /a test never runs a repair's real program/);
  await assert.rejects(seams.installHerdr(), /a test never runs a repair's real program/);
  await assert.rejects(seams.cloneRepository("a11ign/x", {}), /a test never runs a repair's real program/);
  assert.throws(() => seams.moveAside("/home/me/flakes.json"), /a test never runs a repair's real program/);
  assert.throws(() => seams.editHostFile(() => []), /a test never runs a repair's real program/);
  assert.equal(seams.fetchUiBuild().failed, true);
});

test("A11-500: a host file edit keeps every other byte and the old file, writes through a link, and writes nothing when there is nothing to change", () => {
  const dir = tmpDirForFile("repair-host-");
  const real = join(dir, "real.json");
  const text = '{\n  "clones": { "x": "/src/x" },\n  "tickets": {}\n}\n';
  writeFileSync(real, text);
  const link = join(dir, "host.json");
  symlinkSync(real, link);
  const now = new Date("2026-12-05T10:00:00.000Z");
  assert.equal(editHostFile(link, () => [], now), null);
  const backup = editHostFile(link, () => [{ path: ["tickets", "providers", "exposure", "terminal"], value: "t" }], now);
  assert.equal(backup, `${real}.before-repair-2026-12-05T10-00-00-000Z`);
  assert.equal(readFileSync(backup, "utf8"), text);
  assert.deepEqual(JSON.parse(readFileSync(link, "utf8")), { clones: { x: "/src/x" }, tickets: { providers: { exposure: { terminal: "t" } } } });
  assert.match(readFileSync(link, "utf8"), /"clones": \{ "x": "\/src\/x" \}/, "the rest is spliced, not reformatted");
});
