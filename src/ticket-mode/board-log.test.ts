// no-token: none -- journalctl and the log files are recorded text the test hands the reader; nothing is run
//
// A11-478: the board reads its own log lines. The fixtures in `fixtures/board-log/` are recorded:
// - `journal.jsonl` is `journalctl --user -u agent-org-instance.service -u agent-org-watchdog.service -o json` on the agents host, 2026-12-04 20:55:00Z to 21:01:10Z, the window in which
//   `fill: 4 queued, and the host's load is past its 16 cores` was logged and the watchdog restarted the instance. Only the fields the reader asks for are kept, `/home/agent/` is written `/home/user/`, and the repository `a11ign/a11ign` is written `a11ign/web`.
//   The reviewer start of #2112 has its MESSAGE stored as an array of UTF-8 bytes, as journald stores a message it does not keep as text. Two lines the host has not logged are added, each in the exact form its
//   code writes: `start: A11-451 started in t-a11-451` (the line this ticket adds to `openRun`) and `ERROR watchdog: the restart was refused: …` (`watchdog.ts`).
// - `instance.log` and `watchdog.log` are the same lines as launchd's unit log files hold them: only what each process wrote, an instance line with no time, a watchdog line with its own ISO time first.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import { kindsOf, type LogKind, type LogUnit } from "./board-log-kinds.ts";
import { defaultLogDeps, JOURNAL_LINES, journalArgs, type LogDeps, LogReadFailure, readBoardLog } from "./board-log.ts";
import { tmpDir } from "../lib/tmp-fixture.ts";

const fixture = (name: string): string => readFileSync(new URL(`./fixtures/board-log/${name}`, import.meta.url), "utf8");
const JOURNAL = fixture("journal.jsonl");
const at = (iso: string): number => Date.parse(iso);
/** The window starts at 20:55:00Z on 2026-12-04, before every recorded line. */
const WINDOW = at("2026-12-04T20:55:00Z");

/** Deps over recorded text: `journalctl` answers `journal` and records its arguments; the files are `files` by name. */
function recorded(platform: NodeJS.Platform, journal: string | Error = JOURNAL, files: Readonly<Record<string, string>> = {}) {
  const runs: (readonly string[])[] = [];
  const deps: LogDeps = {
    platform, home: "/home/user", env: {},
    journal: async (args) => {
      runs.push(["journalctl", ...args]);
      if (journal instanceof Error) throw journal;
      return journal;
    },
    read: (path) => files[path] ?? null,
  };
  return { deps, runs };
}

const LAUNCHD_FILES = { "/home/user/.agent-org/logs/instance.log": fixture("instance.log"), "/home/user/.agent-org/logs/watchdog.log": fixture("watchdog.log") };

testEach("kindsOf names each kind by its rule", [
  { name: "fill: the reason fill starts nothing", unit: "instance", text: "fill: 4 queued, and the host's load is past its 16 cores", kinds: ["fill"] },
  { name: "watchdog: any line of the watchdog's unit", unit: "watchdog", text: "Starting agent-org-watchdog.service - agent-org watchdog", kinds: ["watchdog"] },
  { name: "watchdog: an instance line that starts watchdog: ", unit: "instance", text: "watchdog: no restart", kinds: ["watchdog"] },
  { name: "watchdog and error: ERROR watchdog: ", unit: "watchdog", text: "ERROR watchdog: the restart was refused: masked", kinds: ["watchdog", "error"] },
  { name: "reviewer: names a reviewer", unit: "instance", text: "https://github.com/a11ign/agent-org/pull/2112: started reviewer-agent-org-2112 for 59f7a9f2", kinds: ["reviewer"] },
  { name: "reviewer: names a verdict", unit: "instance", text: "A11-9: the verdict was posted", kinds: ["reviewer"] },
  { name: "start: the new start line", unit: "instance", text: "start: A11-451 started in t-a11-451", kinds: ["start"] },
  { name: "start: a run started again by the re-seat", unit: "instance", text: "A11-9 was started again in t-a11-9", kinds: ["start"] },
  { name: "error: says failed", unit: "instance", text: "Linear: a call failed (ETIMEDOUT), trying again", kinds: ["error"] },
  { name: "error: says could not", unit: "instance", text: "A11-9: the talk session could not start (gone)", kinds: ["error"] },
  { name: "error: systemd's failure line", unit: "instance", text: "agent-org-instance.service: Main process exited, code=exited, status=143/n/a", kinds: ["error"] },
  { name: "operator: a line of the operator run is of its own kind, whatever words the model's reason or a refusal holds (A11-555)", unit: "instance", text: "operator: A11-1: refused retry: the pull request could not be read; the review failed", kinds: ["operator"] },
  { name: "none: a line no rule names", unit: "instance", text: "github: sweep of 2026-12-04T20:54:49.642Z made 23 calls", kinds: [] },
] satisfies readonly { name: string; unit: LogUnit; text: string; kinds: LogKind[] }[], ({ unit, text, kinds }) => {
  assert.deepEqual(kindsOf(unit, text), kinds);
});

test("the journal call reads both units since the time asked, as JSON of the fields used, newest 20 000 at most", async () => {
  const { deps, runs } = recorded("linux");
  const read = await readBoardLog({ sinceMs: WINDOW }, deps);
  assert.deepEqual(runs, [["journalctl", ...journalArgs(WINDOW)]]);
  assert.deepEqual(journalArgs(WINDOW), ["--user", "-u", "agent-org-instance.service", "-u", "agent-org-watchdog.service", "--since", `@${WINDOW / 1000}`, "-n", String(JOURNAL_LINES), "-o", "json",
    "--output-fields=MESSAGE,USER_UNIT,UNIT,_SYSTEMD_USER_UNIT", "--no-pager"]);
  assert.equal(read.source, `journalctl --user -u agent-org-instance.service -u agent-org-watchdog.service --since @${WINDOW / 1000}`);
  assert.equal(read.cut, null);
});

test("the recorded fill reason of 2026-12-04 is read, with its time, unit and kind, and the instance's prefix taken off", async () => {
  const { deps } = recorded("linux");
  const { lines } = await readBoardLog({ sinceMs: WINDOW, kind: "fill" }, deps);
  assert.deepEqual(lines.map(({ text }) => text), [
    "fill: 3 queued, and the host's load is past its 16 cores",
    "fill: 4 queued, and the host's load is past its 16 cores",
    "fill: 1 queued with free slots, and none starts: A11-451 (blockers unread: not read yet)",
  ]);
  assert.deepEqual(lines[1], { at: at("2026-12-04T20:58:24.346Z"), unit: "instance", kinds: ["fill"], text: "fill: 4 queued, and the host's load is past its 16 cores" });
});

test("the watchdog's restart is read from its own unit with its ISO time taken off, and systemd's lines about each unit are that unit's", async () => {
  const { deps } = recorded("linux");
  const { lines } = await readBoardLog({ sinceMs: WINDOW, kind: "watchdog" }, deps);
  assert.deepEqual(lines.map(({ text }) => text), [
    "watchdog: restarting the instance (no-start): 4 queued runs could start, 5 slots are free, and nothing has started for 17.4 min. Restart 75 in all, 1 this hour",
    "ERROR watchdog: the restart was refused: Failed to restart agent-org-instance.service: Unit agent-org-instance.service is masked.",
  ], "the timer's Starting, Finished and Consumed lines are left out");
  const all = await readBoardLog({ sinceMs: WINDOW }, deps);
  assert.ok(!all.lines.some(({ text }) => /agent-org-watchdog\.service(?: -|: Consumed)/.test(text)), "no timer routine line in the unfiltered read either");
  assert.deepEqual(all.lines.filter(({ text }) => text.startsWith("agent-org-instance.service: ")).map(({ unit, kinds }) => [unit, kinds]),
    [["instance", ["error"]], ["instance", ["error"]], ["instance", []]], "Main process exited, Failed with result, Consumed: systemd's lines about the instance");
});

test("a message journald stored as bytes is read as its text", async () => {
  const { deps } = recorded("linux");
  const { lines } = await readBoardLog({ sinceMs: WINDOW, kind: "reviewer" }, deps);
  assert.ok(lines.some(({ text }) => text === "https://github.com/a11ign/agent-org/pull/2112: started reviewer-agent-org-2112 for 59f7a9f2"));
});

test("the lines are newest last, and since and kind are applied to the journal's answer", async () => {
  const { deps } = recorded("linux");
  const all = await readBoardLog({ sinceMs: WINDOW }, deps);
  const times = all.lines.map(({ at: time }) => time ?? 0);
  assert.deepEqual(times, [...times].sort((one, two) => one - two));
  assert.equal(all.lines.at(-1)?.text, "fill: 1 queued with free slots, and none starts: A11-451 (blockers unread: not read yet)");
  const late = await readBoardLog({ sinceMs: at("2026-12-04T21:00:30Z") }, deps);
  assert.deepEqual(late.lines.map(({ text }) => text), [
    "https://github.com/a11ign/agent-org/pull/2113: started reviewer-agent-org-2113 for e9cbe0ac",
    "https://github.com/a11ign/agent-org/pull/2113: the reviewer started 11 s after the checks of e9cbe0ac were first read green",
    "no reviewer for https://github.com/a11ign/auth-capture-check/pull/7: its author is outside the org, and the tickets' reviewer starts for the org's own pull requests only",
    "github: sweep of 2026-12-04T21:00:16.396Z made 21 calls",
    "start: A11-451 started in t-a11-451",
    "A11-451: the planner recorded a Decision and the board starts one more round with it",
    "fill: 1 queued with free slots, and none starts: A11-451 (blockers unread: not read yet)",
  ]);
  assert.deepEqual((await readBoardLog({ sinceMs: WINDOW, kind: "start" }, deps)).lines.map(({ text }) => text), ["start: A11-451 started in t-a11-451"]);
});

test("a read of the newest 20 000 lines says where it stopped", async () => {
  const record = JSON.stringify({ __REALTIME_TIMESTAMP: String(WINDOW * 1000), _SYSTEMD_USER_UNIT: "agent-org-instance.service", MESSAGE: "github: sweep made 1 calls" });
  const { deps } = recorded("linux", `${Array.from({ length: JOURNAL_LINES }, () => record).join("\n")}\n`);
  const read = await readBoardLog({ sinceMs: WINDOW - 1 }, deps);
  assert.deepEqual(read.cut, { limit: JOURNAL_LINES, reachesBackTo: WINDOW });
});

test("a journalctl that fails throws its first line of stderr with the command, never an empty log", async () => {
  const { deps } = recorded("linux", new Error("No journal files were found.\n-- No entries --"));
  await assert.rejects(readBoardLog({ sinceMs: WINDOW }, deps), (err: unknown) => {
    assert.ok(err instanceof LogReadFailure);
    assert.equal(err.message, `journalctl --user -u agent-org-instance.service -u agent-org-watchdog.service --since @${WINDOW / 1000}: No journal files were found.`);
    return true;
  });
});

test("under launchd the unit log files are read: a watchdog line by its own time, an instance line with none, counted and kept whatever since says, newest last", async () => {
  const { deps, runs } = recorded("darwin", JOURNAL, LAUNCHD_FILES);
  const read = await readBoardLog({ sinceMs: at("2026-12-04T20:30:00Z") }, deps);
  assert.deepEqual(runs, [], "no journalctl");
  assert.equal(read.source, "/home/user/.agent-org/logs/instance.log and watchdog.log (the last 5000 lines of each)");
  const watchdog = read.lines.filter(({ unit }) => unit === "watchdog");
  assert.deepEqual(watchdog.map(({ at: time }) => time), [at("2026-12-04T20:59:01.113Z"), at("2026-12-04T20:59:03.300Z")], "the 20:01Z line is before since");
  const instance = read.lines.filter(({ unit }) => unit === "instance");
  assert.ok(instance.every(({ at: time }) => time === null));
  assert.equal(read.unknownTimes, instance.length);
  assert.equal(read.lines.at(-1)?.text, "fill: 1 queued with free slots, and none starts: A11-451 (blockers unread: not read yet)");
  const fills = await readBoardLog({ sinceMs: at("2026-12-04T20:30:00Z"), kind: "fill" }, deps);
  assert.deepEqual([fills.lines.length, fills.unknownTimes], [3, 3]);
});

test("a machine with neither systemd nor launchd is refused by name", async () => {
  await assert.rejects(readBoardLog({ sinceMs: WINDOW }, recorded("win32").deps), /this machine is win32/);
});

test("a launchd log file that is not there has no lines, and one that cannot be read is a failure naming it, never an empty log", async () => {
  const dir = tmpDir("board-log-read-");
  const { read } = defaultLogDeps();
  assert.equal(read(`${dir}/instance.log`), null);
  assert.throws(() => read(dir), (err: unknown) => err instanceof LogReadFailure && err.message.startsWith(`${dir}: `) && /EISDIR/.test(err.message));
  mkdirSync(`${dir}/.agent-org/logs/instance.log`, { recursive: true });
  await assert.rejects(readBoardLog({ sinceMs: WINDOW }, { ...recorded("darwin").deps, home: dir, read }), LogReadFailure);
});
