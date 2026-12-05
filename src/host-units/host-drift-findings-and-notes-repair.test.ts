// no-token: none -- every finding is built from text handed in, and the only program a repair runs is the test's own `run`; nothing reaches `codex`, `gh`, `git`, `sudo` or the network
/**
 * A11-500 step 5: A HOST-DRIFT FINDING CARRIES ITS FIX, and `host:check --fix` runs it through the doctor's own runner, unless the fix is a person's.
 *
 * - The stopped Codex daemon is started (`codex app-server daemon start`), through the same reader the check asked with.
 * - Codex missing is `frozen` (Codex has a pin); the root `sysctl`, kdump and pstore commands, the github.com credential helper and a person's `gh` login are `access`.
 * - A finding no command can know the fix of (an unreadable gitconfig) carries nothing, and the runner says nothing of it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { codexClientDaemonDrift } from "../codex-drift.ts";
import { HANG_CONF, HANG_CONF_PATH, HANG_SETTINGS, PSTORE_ROOT, crashRecordsFindings, hangConfFindings, kdumpFindings, type HostReads } from "../host-kernel.ts";
import type { HostConfig } from "../host-config.ts";
import { credentialHelperDrift, humanLoginOnHost } from "./host-drift-findings-and-notes.ts";
import { repairFlagsRefusal, repairHostFindings, withoutRepair } from "./host-finding-repairs.ts";

const HOME = "/h";
const STOPPED = JSON.stringify({ status: "stopped", cliVersion: "0.157.0" });

/** A Codex host whose daemon is stopped: `version` says so, and `start` answers `startsWith` (a text, or an error it throws). Every program run is recorded. */
function stoppedDaemon(startsWith: string | Error = "started\n") {
  const ran: string[] = [];
  const run = (program: string, args: string[]): string => {
    ran.push([program, ...args].join(" "));
    if (args.join(" ") === "app-server daemon version") return STOPPED;
    if (args.join(" ") === "app-server daemon start") {
      if (startsWith instanceof Error) throw startsWith;
      return startsWith;
    }
    throw new Error(`unexpected program: ${program} ${args.join(" ")}`);
  };
  return { ran, findings: codexClientDaemonDrift({ home: HOME, run, readCodexConfig: () => "" }) };
}

const errno = (code: string, message = code) => Object.assign(new Error(message), { code });

/** Kernel reads where the hang file is absent, kdump is not loaded and the newest crash record is refused: one finding of each that names a root command. */
function rootOnlyHost(): HostReads {
  const record = `${PSTORE_ROOT}/1/001/dmesg.txt`;
  const files: Record<string, string> = { "/sys/kernel/kexec_crash_loaded": "0\n", ...Object.fromEntries(HANG_SETTINGS.map(({ key, value }) => [`/proc/sys/kernel/${key}`, `${value}\n`])) };
  return {
    readFile: (path) => {
      if (path === record) throw Object.assign(errno("EACCES"), { path });
      if (path in files) return files[path];
      throw errno("ENOENT");
    },
    listDir: (path) => ({ [PSTORE_ROOT]: ["1"], [`${PSTORE_ROOT}/1`]: ["001"], [`${PSTORE_ROOT}/1/001`]: ["dmesg.txt"] })[path] ?? [],
  };
}

const WRAPPER = "!/bin/dir/gh auth git-credential";
const helperFinding = (helpers: string[] | null) => credentialHelperDrift({ scriptDir: "/bin/dir", gitConfigPath: "/h/.gitconfig", gitConfig: () => helpers });

test("A11-500: host:check --fix starts a stopped Codex daemon through the check's own reader, and says it did", async () => {
  const { ran, findings } = stoppedDaemon();
  assert.deepEqual(findings.map((f) => f.problem), ["CODEX DAEMON NOT RUNNING"]);
  const lines = await repairHostFindings(findings, { dryRun: false });
  assert.deepEqual(lines, ["repaired codex: CODEX DAEMON NOT RUNNING: `codex app-server daemon start` ran"]);
  assert.deepEqual(ran, ["codex app-server daemon version", "codex app-server daemon start"], "the start goes through the injected `run`, to the `codex` the check found");
});

test("A11-500: a daemon start that fails is one line, and the repairs after it still run", async () => {
  const failing = stoppedDaemon(Object.assign(new Error("Command failed"), { status: 1, stderr: "socket in use\n" }));
  let afterRan = false;
  const after = { unit: "later", problem: "ANOTHER FINDING", repair: { says: "run the later fix", run: async () => { afterRan = true; return { ok: true, line: "the later fix ran" }; } } };
  const lines = await repairHostFindings([...failing.findings, after], { dryRun: false });
  assert.deepEqual(lines, [
    "could not repair codex: CODEX DAEMON NOT RUNNING: `codex app-server daemon start` failed: socket in use",
    "repaired later: ANOTHER FINDING: the later fix ran",
  ]);
  assert.equal(afterRan, true);
});

test("A11-500: host:check --fix --dry-run says the start and runs nothing", async () => {
  const { ran, findings } = stoppedDaemon();
  assert.deepEqual(await repairHostFindings(findings, { dryRun: true }), ["would repair codex: CODEX DAEMON NOT RUNNING: run `codex app-server daemon start`"]);
  assert.deepEqual(ran, ["codex app-server daemon version"], "only the check's own read ran");
});

test("A11-500: Codex missing is left for a person as frozen, and nothing is installed", async () => {
  const ran: string[] = [];
  const findings = codexClientDaemonDrift({ home: HOME, readCodexConfig: () => "", run: (program, args) => {
    ran.push([program, ...args].join(" "));
    throw errno("ENOENT");
  } });
  assert.deepEqual(findings.map((f) => [f.problem, f.repair?.item]), [["CODEX NOT FOUND", "frozen"]]);
  const before = ran.length;
  assert.deepEqual(await repairHostFindings(findings, { dryRun: false }), ["left for a person (frozen): codex: CODEX NOT FOUND: install Codex at its pin with `agent-org agent-tool:update`"]);
  assert.equal(ran.length, before, "no program ran for it");
});

test("A11-500: the root hang, kdump and crash-record commands are left for a person as access, each naming its command", async () => {
  const reads = rootOnlyHost();
  const findings = [...hangConfFindings(reads), ...kdumpFindings(reads), ...crashRecordsFindings(reads)];
  assert.deepEqual(findings.map((f) => [f.problem, f.repair?.item]),
    [["HANG SETTINGS DIFFER", "access"], ["KDUMP NOT LOADED", "access"], ["CRASH RECORDS NOT READABLE", "access"]]);
  const lines = await repairHostFindings(findings, { dryRun: false });
  assert.equal(lines.length, 3);
  for (const line of lines) assert.match(line, /^left for a person \(access\): kernel [a-z ]+: [A-Z ]+: as root: `.*sudo /);
  assert.ok(lines[0].includes(HANG_CONF_PATH), "the hang line names the file it writes");
});

test("A11-500: hang settings that match the file raise nothing, so nothing is left for anyone", () => {
  const reads = rootOnlyHost();
  const matching: HostReads = { ...reads, readFile: (path) => (path === HANG_CONF_PATH ? HANG_CONF : reads.readFile(path)) };
  assert.deepEqual(hangConfFindings(matching), []);
});

test("A11-500: the github.com credential helper is access; an unreadable gitconfig carries no fix, and the runner says nothing of it", async () => {
  const [diverged] = helperFinding(["", "!/usr/bin/gh auth git-credential"]);
  assert.equal(diverged.problem, "DIVERGED");
  assert.deepEqual(await repairHostFindings([diverged], { dryRun: false }),
    [`left for a person (access): /h/.gitconfig: DIVERGED: set the github.com credential helper to exactly \`${WRAPPER}\``]);
  const [unreadable] = helperFinding(null);
  assert.equal(unreadable.problem, "UNREADABLE");
  assert.equal(unreadable.repair, undefined, "no command can know what the unreadable file should hold");
  assert.deepEqual(await repairHostFindings([unreadable], { dryRun: false }), []);
  assert.deepEqual(helperFinding(["", WRAPPER]), [], "the wrapper alone is no finding");
});

test("A11-500: a person's gh login on the host is left for a person as access", async () => {
  const host = { home: HOME, gh: { workers: "/w", leads: "/l" } } as HostConfig;
  const logins: Record<string, string> = { "/h/.config/gh/hosts.yml": "github.com:\n    user: a-person\n", "/w/gh/hosts.yml": "github.com:\n    user: workers-bot\n", "/l/gh/hosts.yml": "github.com:\n    user: leads-bot\n" };
  const readGhHosts = ((path: string) => logins[path]) as never;
  const findings = humanLoginOnHost({ host, readGhHosts });
  assert.deepEqual(findings.map((f) => f.repair?.item), ["access"]);
  assert.deepEqual(await repairHostFindings(findings, { dryRun: false }),
    ["left for a person (access): /h/.config/gh: HUMAN LOGIN ON THE HOST: log the person's account out with `gh auth logout`, as that person"]);
});

test("A11-500: a finding leaves the process (host:check --json) without its repair", () => {
  const { findings: [stopped] } = stoppedDaemon();
  assert.equal(typeof stopped.repair, "object");
  const out = withoutRepair(stopped);
  assert.equal("repair" in out, false);
  assert.deepEqual(out, { unit: stopped.unit, problem: stopped.problem, detail: stopped.detail, manualFix: true });
});

test("A11-500: --fix and --dry-run are modes of host:check only; host:install --dry-run still refuses rather than install for real", () => {
  assert.equal(repairFlagsRefusal([]), null);
  assert.equal(repairFlagsRefusal(["--fix"]), null);
  assert.equal(repairFlagsRefusal(["--fix", "--dry-run"]), null);
  assert.equal(repairFlagsRefusal(["--install", "--allow-no-apps"]), null, "the install's own flags are untouched");
  for (const args of [["--install", "--dry-run"], ["--install", "--unattended", "--dry-run"], ["--install", "--fix"], ["--json", "--fix"], ["--json", "--dry-run"]]) {
    assert.match(repairFlagsRefusal(args) ?? "", /cannot go with --(install|unattended|json)/, args.join(" "));
  }
  assert.match(repairFlagsRefusal(["--dry-run"]) ?? "", /--dry-run is a mode of the repairs/);
});
