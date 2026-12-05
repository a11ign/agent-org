// @ts-check
// module: the board's own log lines, read by the board (A11-478) -- the instance's and the watchdog's, from the user journal under systemd and from the unit log files under launchd
//
// THE BOARD READS ITS OWN LOG, NOT THE MCP SERVER. `agent-org mcp` is a client of the board's API with no host access of its own, so `board_log` calls `GET /api/board-log` (`board-log-route.ts`), and the instance reads its
// journal as the user its units run as, as a person did over ssh. One `journalctl` call reads both units, asynchronously, so the board thread waits on no program.
//
// UNDER SYSTEMD a line's time and unit are journal fields, never parsed out of its text: `USER_UNIT` names the unit of systemd's own lines about it (`_SYSTEMD_USER_UNIT` is then `init.scope`), else `_SYSTEMD_USER_UNIT`
// names the unit that wrote it. Only the fields used are asked for, so a day of both units is a few MB and not the 12 MB of every field. The watchdog's timer adds three lines from systemd a minute that say only that it ran
// (`Starting`, `Finished`, `Consumed`): they are left out, so they do not crowd out the lines that say something. UNDER LAUNCHD the units write `<agent-org home>/logs/<name>.log` (`service.ts`); a watchdog line carries
// its own ISO time, an instance line none, so it is answered with `at: null` and counted under `unknownTimes`, and `since` cannot be applied to it.
//
// A READ THAT FAILS THROWS, naming the command and its first line of stderr: the route answers it as a 502, never as an empty log.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { agentOrgHome, type Env } from "../install/paths.ts";
import { kindsOf, type LogKind, type LogUnit } from "./board-log-kinds.ts";

/** One line of the board's log: when (null when its log does not say), whose, its kinds, and its text with the unit's own prefix and time taken off. */
export type BoardLogLine = Readonly<{ at: number | null; unit: LogUnit; kinds: readonly LogKind[]; text: string }>;

/** What a read asks: the lines after `sinceMs`, of `kind` when one is named. */
export type BoardLogAsk = Readonly<{ sinceMs: number; kind?: LogKind }>;

/** Where a read stopped short of `since`: the most lines it reads, and the time of the oldest line it read (null when that line has none). */
export type LogCut = Readonly<{ limit: number; reachesBackTo: number | null }>;

/** What a read answers: the lines, newest last; how many of them have no time; what was read (the command or the files); and where the read stopped short, or null when it reached `since`. */
export type BoardLogRead = Readonly<{ lines: readonly BoardLogLine[]; unknownTimes: number; source: string; cut: LogCut | null }>;

/** What the reader runs and reads through: the platform, `journalctl` with the arguments given (answering its stdout, throwing its first stderr line), a file's text (null when there is none), and where the agent-org home is. */
export type LogDeps = Readonly<{
  platform: NodeJS.Platform;
  journal: (args: readonly string[]) => Promise<string>;
  read: (path: string) => string | null;
  home: string;
  env: Env;
}>;

/** A read of the log that could not be made: its message names the command or file, and why. */
export class LogReadFailure extends Error {}

/** The most lines one read takes: of the journal in all, or of each launchd file. A day of both units on the agents host is about 8 600 lines, of which the watchdog timer's routine is half. */
export const JOURNAL_LINES = 20_000;
export const FILE_LINES = 5_000;
const RUN_TIMEOUT_MS = 10_000;
const RUN_MAX_BUFFER = 64 * 1024 * 1024;

const UNITS: Readonly<Record<string, LogUnit>> = { "agent-org-instance.service": "instance", "agent-org-watchdog.service": "watchdog" };

/** The instance's own prefix (`pool-state.ts`'s `log`), and the ISO time the watchdog's `log` puts first (`watchdog.ts`). */
const INSTANCE_PREFIX = /^ticket:serve: /;
const LEADING_ISO = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z) /;

/** systemd's lines that say only that the watchdog's timer ran. */
const TIMER_ROUTINE = /^(?:(?:Starting|Finished) agent-org-watchdog\.service\b|agent-org-watchdog\.service: Consumed )/;

/** The first line of `text` that says something. PURE. */
const firstLine = (text: string): string => text.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";

/** The `journalctl` arguments that choose what is read: both units, after `sinceMs`. These name the read in its `source`. PURE. */
const journalWindow = (sinceMs: number): string[] => ["--user", ...Object.keys(UNITS).flatMap((unit) => ["-u", unit]), "--since", `@${Math.floor(sinceMs / 1000)}`];

/** The `journalctl` arguments that read both units after `sinceMs`, newest {@link JOURNAL_LINES} at most, as JSON of the fields used. PURE. */
export function journalArgs(sinceMs: number): string[] {
  return [...journalWindow(sinceMs), "-n", String(JOURNAL_LINES), "-o", "json", "--output-fields=MESSAGE,USER_UNIT,UNIT,_SYSTEMD_USER_UNIT", "--no-pager"];
}

/** A journal field's text: journald stores a message that is not valid UTF-8 text as an array of bytes. Null for a field that is neither. PURE. */
function fieldText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((byte) => Number.isInteger(byte))) return Buffer.from(value as number[]).toString("utf8");
  return null;
}

/** `text` with its unit's own prefix taken off: the instance's `ticket:serve: `, the watchdog's leading ISO time. PURE. */
const ownText = (unit: LogUnit, text: string): string => (unit === "instance" ? text.replace(INSTANCE_PREFIX, "") : text.replace(LEADING_ISO, ""));

/** A line of `unit` at `at` from its raw `text`. PURE. */
function lineOf(unit: LogUnit, at: number | null, raw: string): BoardLogLine {
  const text = ownText(unit, raw.trimEnd());
  return { at, unit, kinds: kindsOf(unit, text), text };
}

/** One record of `journalctl -o json` as a line, or null for a record of no unit read here, with no message, or of the timer's routine. PURE. */
export function journalLine(record: Readonly<Record<string, unknown>>): BoardLogLine | null {
  const named = fieldText(record.USER_UNIT) ?? fieldText(record.UNIT) ?? fieldText(record._SYSTEMD_USER_UNIT);
  const unit = named === null ? undefined : UNITS[named];
  const message = fieldText(record.MESSAGE);
  const micros = Number(record.__REALTIME_TIMESTAMP);
  if (unit === undefined || message === null || TIMER_ROUTINE.test(message)) return null;
  return lineOf(unit, Number.isFinite(micros) ? Math.floor(micros / 1000) : null, message);
}

/** The JSON records of `journalctl`'s output, one a line; a line that is not a JSON object (`-- No entries --`) is passed over. PURE. */
function journalRecords(output: string): Readonly<Record<string, unknown>>[] {
  return output.split("\n").flatMap((text) => {
    if (!text.startsWith("{")) return [];
    try {
      return [JSON.parse(text) as Readonly<Record<string, unknown>>];
    } catch {
      return [];
    }
  });
}

/** The lines of the user journal after `sinceMs`. THROWS {@link LogReadFailure} naming the command when `journalctl` fails. */
async function journalLines(sinceMs: number, deps: LogDeps): Promise<Omit<BoardLogRead, "unknownTimes">> {
  const args = journalArgs(sinceMs);
  const source = `journalctl ${journalWindow(sinceMs).join(" ")}`;
  let output: string;
  try {
    output = await deps.journal(args);
  } catch (err) {
    throw new LogReadFailure(`${source}: ${firstLine(String((err as Error)?.message ?? err)) || "it failed with no message"}`);
  }
  const records = journalRecords(output);
  const lines = records.map(journalLine).filter((line): line is BoardLogLine => line !== null);
  const oldest = Number(records[0]?.__REALTIME_TIMESTAMP);
  return { lines, source, cut: records.length < JOURNAL_LINES ? null : { limit: JOURNAL_LINES, reachesBackTo: Number.isFinite(oldest) ? Math.floor(oldest / 1000) : null } };
}

/** A launchd log file's last {@link FILE_LINES} lines as `unit`'s, and whether it held more. A watchdog line's time is its leading ISO time. PURE. */
function fileLines(unit: LogUnit, text: string): Readonly<{ lines: BoardLogLine[]; more: boolean }> {
  const all = text.split("\n").filter((line) => line.trim() !== "");
  const tail = all.slice(-FILE_LINES);
  const lines = tail.map((raw) => {
    const stamped = unit === "watchdog" ? LEADING_ISO.exec(raw) : null;
    return lineOf(unit, stamped === null ? null : Date.parse(stamped[1]), raw);
  });
  return { lines, more: all.length > tail.length };
}

/**
 * The lines of the launchd log files: the watchdog's in time order, then the instance's, whose lines have no time, in the file's order, so the instance's newest line is last. Where either file held more than
 * {@link FILE_LINES}, the read is cut, and reaches back to the oldest watchdog line read. A file that is not there has no lines.
 */
function launchdLines(deps: LogDeps): Omit<BoardLogRead, "unknownTimes"> {
  const logs = join(agentOrgHome(deps.env, deps.home), "logs");
  const [watchdog, instance] = (["watchdog", "instance"] as const).map((unit) => fileLines(unit, deps.read(join(logs, `${unit}.log`)) ?? ""));
  const timed = [...watchdog.lines].sort((one, two) => (one.at ?? 0) - (two.at ?? 0));
  const cut = watchdog.more || instance.more ? { limit: FILE_LINES, reachesBackTo: timed[0]?.at ?? null } : null;
  return { lines: [...timed, ...instance.lines], source: `${join(logs, "instance.log")} and watchdog.log (the last ${FILE_LINES} lines of each)`, cut };
}

/** The board's own log lines after `ask.sinceMs` (a line with no time is kept), of `ask.kind` when one is named, newest last. THROWS {@link LogReadFailure} when the log cannot be read. */
export async function readBoardLog(ask: BoardLogAsk, deps: LogDeps = defaultLogDeps()): Promise<BoardLogRead> {
  if (deps.platform !== "linux" && deps.platform !== "darwin") throw new LogReadFailure(`the board's log is read from systemd's journal or launchd's log files, and this machine is ${deps.platform}`);
  const read = deps.platform === "linux" ? await journalLines(ask.sinceMs, deps) : launchdLines(deps);
  const lines = read.lines.filter(({ at, kinds }) => (at === null || at > ask.sinceMs) && (ask.kind === undefined || kinds.includes(ask.kind)));
  return { ...read, lines, unknownTimes: lines.filter(({ at }) => at === null).length };
}

/** `journalctl` run with `args`, its stdout answered; a failure throws its first line of stderr, else its message. */
function journalctl(args: readonly string[]): Promise<string> {
  return new Promise((done, fail) => {
    execFile("journalctl", [...args], { encoding: "utf8", timeout: RUN_TIMEOUT_MS, maxBuffer: RUN_MAX_BUFFER }, (err, stdout, stderr) => {
      if (err === null) return done(stdout);
      fail(new Error(firstLine(stderr) || err.message));
    });
  });
}

/** A log file's text, or null when there is no such file. A file that is there and cannot be read THROWS {@link LogReadFailure} naming it: an unreadable log is not an empty one. */
function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new LogReadFailure(`${path}: ${String((err as Error)?.message ?? err)}`);
  }
}

/** This machine's platform, `journalctl`, files and home. */
export function defaultLogDeps(): LogDeps {
  return { platform: process.platform, journal: journalctl, read: readOrNull, home: homedir(), env: process.env };
}
