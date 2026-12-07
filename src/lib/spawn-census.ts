// THE CENSUS OF EVERY PROCESS A TICK STARTS, BY COMMAND (a11ign/a11ign#3566). A tick is a `node` that starts a gate, which starts `gh`, `git` and
// `herdr`; the tick's own CPU and wall say nothing about which of those it waited on, and a profile of the node process alone under-reads the tick
// by exactly the children (the row's first paragraph). So every `node` the tick runs is preloaded with this file, and each synchronous spawn
// leaves one line: what ran and how long it took.
//
// WHY A PATCH AND NOT A WRAPPER AT EACH CALL SITE. The tick path has about forty spawn sites across `work-gate.mjs`, `wake.mjs` and their helpers,
// and a census that needs each of them edited is one a new site silently escapes. `syncBuiltinESMExports()` is what makes patching the builtin
// reach modules that already imported `execFileSync` by name.
//
// NOTHING HERE MAY CHANGE WHAT A SPAWN DOES: the original runs, its result or its throw comes back untouched, and a line that cannot be written is
// said once on stderr and never thrown into the caller.
import childProcess from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { promisify } from "node:util";

/** Linux's `USER_HZ`: `/proc/<pid>/stat` counts CPU in these, and it is 100 on every kernel configuration this host runs. */
const CLOCK_TICKS_PER_SECOND = 100;
const MS_PER_SECOND = 1000;

/** Where each process of the tick appends its lines. Set by the tick, inherited by every child it starts. */
export const CENSUS_ENV = "AGENT_ORG_TICK_CENSUS";

/** How many of the slowest (and the hottest) command lines one reading keeps: the row asks for the top 5 by wall, and by CPU. */
export const SLOWEST_KEPT = 5;

/** How many subcommands one reading names (the slowest by wall); the rest are summed into `other`, so a line stays short and the total still adds up. */
export const SUBCOMMANDS_KEPT = 10;

/**
 * The programs whose first words say what they did, and how many: `gh pr list` and `herdr agent list` take two (and `gh api <path>` needs its path), while
 * `git rev-parse HEAD` is `rev-parse` and its argument is not part of the name. A `node` is named by its script, in `slowest`.
 */
const SUBCOMMAND_WORDS = { gh: 2, git: 1, herdr: 2 };
/**
 * Options of those programs that take their value as the NEXT word, which is therefore not a subcommand: git's `-C` and `-c`, gh's `-R`, herdr's `--session`.
 * `--session org` is on all 75 of a tick's `herdr` calls, and without it the value `org` was read as the first subcommand word: every call was named
 * `herdr org agent`, which filed `agent start` (30 s each) beside `agent list` and `agent read` (agent-org#1025).
 */
const VALUE_OPTIONS = new Set(["-C", "-c", "-R", "--repo", "--session"]);

/** One argument and one command line are cut here: an order's prompt is an argument and has no business in a cost record. */
const ARG_CHARS = 40;
const LINE_CHARS = 120;

const INSTALLED = Symbol.for("agent-org.spawn-census.installed");

/**
 * An argument is cut to its TAIL: a path's last segment (`work-gate.mjs`) says what ran, and an order's prompt, which is also an argument, has
 * its end cut off with the rest of it.
 */
const tail = (arg: unknown): string => String(arg).length > ARG_CHARS ? `…${String(arg).slice(-ARG_CHARS)}` : String(arg);

/**
 * The phase the tick is in, kept on `globalThis` for the reason the install mark is: this file can be loaded twice under two URLs, and the setter
 * the tick calls must be the one the patched spawns read. Only this process's own spawns see it; a child's census (the gate's, the wake's) is another
 * process and records no phase.
 */
const PHASE = Symbol.for("agent-org.spawn-census.phase");

/** @param name the phase now running, or `undefined` when none is */
export function setCensusPhase(name: string | undefined) {
  (globalThis as any)[PHASE] = name;
}

/**
 * Patch the synchronous spawns (timed: the caller is blocked for exactly that long) and the asynchronous ones (counted, with no wall: the call
 * returns before the child does). Idempotent, so the tick can install in-process and its preload can install again.
 */
export function installSpawnCensus(path: string) {
  // THE DEFAULT EXPORT, NOT THE NAMESPACE: the namespace object is frozen, and `module.exports` is what `syncBuiltinESMExports` copies from.
  // The mark is on `globalThis`, since this file can be loaded twice under two URLs (the tick's own import and the preload's).
  const target = (childProcess as any);
  const marked = (globalThis as any);
  if (marked[INSTALLED]) return;
  marked[INSTALLED] = true;
  for (const name of ["spawnSync", "execFileSync", "execSync"]) {
    const original = target[name];
    target[name] = function (...args: any[]) {
      const started = performance.now();
      const cpuBefore = childrenCpuMs();
      try {
        return original.apply(this, args);
      } finally {
        // The caller is blocked until the child is reaped, so the move in `cutime + cstime` is that child's CPU and its descendants' -- a record's
        // `cpuMs` is INCLUSIVE, as its `ms` is. `null` when `/proc` was unreadable: an unknown CPU is not zero.
        const cpuMs = Math.round(childrenCpuMs() - cpuBefore);
        appendRecord(path, { ...describeSpawn(args[0], args[1], args[2]), ...phaseField(), ms: Math.round(performance.now() - started), cpuMs: Number.isNaN(cpuMs) ? null : cpuMs, pid: process.pid });
      }
    };
  }
  // NOT `exec`: Node's `exec` starts its child through `module.exports.execFile`, which is patched here, so wrapping it too records every `exec` twice.
  for (const name of ["spawn", "execFile"]) {
    const original = target[name];
    target[name] = countedWithPromisified(path, original);
  }
  syncBuiltinESMExports();
}

function appendRecord(path: string, entry: object) {
  try {
    appendFileSync(path, `${JSON.stringify(entry)}\n`);
  } catch (error) {
    process.stderr.write(`SPAWN CENSUS NOT RECORDED at ${path}: ${String((error as any)?.message ?? error)}\n`);
  }
}

/** The phase field of a record: absent outside every phase, so an unattributed call is never filed under an empty name. */
function phaseField(): { phase?: string; } {
  const phase = currentCensusPhase();
  return phase === undefined ? {} : { phase };
}

export function currentCensusPhase(): string | undefined {
  return (globalThis as any)[PHASE];
}

/**
 * What ran, as `{ cmd, line }`: `cmd` is the program's basename (`gh`, `git`, `herdr`, `node`) and `line` the program plus its arguments, cut.
 * `execSync` hands over one string, whose first word is the program and the rest its arguments. A `gh` aimed by `GH_REPO` also carries `repo`;
 * a `gh`, `git` or `herdr` also carries `sub`, the subcommand.
 *   @param [options] the spawn's options, where `env.GH_REPO` aims a `gh` call
 */
export function describeSpawn(file: string, argv: unknown, options?: unknown): { cmd: string; line: string; repo?: string; sub?: string; } {
  const [program = "", ...inline] = String(file).trim().split(/\s+/);
  const cmd = basename(program);
  const words = Array.isArray(argv) ? argv : inline;
  const repo = cmd === "gh" ? aimedRepo([argv, options]) : undefined;
  const sub = subcommandOf(cmd, words);
  return { cmd, line: [cmd, ...words.map(tail)].join(" ").slice(0, LINE_CHARS), ...(repo === undefined ? {} : { repo }), ...(sub === undefined ? {} : { sub }) };
}

/**
 * The repository a `gh` call was aimed at. The gate aims by `GH_REPO` in the spawn's `env` and not by an argument, so without it nine
 * `gh pr list --state open` lines look identical and the census cannot say whether they read nine repositories or one nine times
 * (the 2026-10-05 reading, a11ign/a11ign#3566). The options object is the last non-array object among the arguments.
 */
function aimedRepo(args: unknown[]): string | undefined {
  const options = (args.filter((arg) => arg !== null && typeof arg === "object" && !Array.isArray(arg)).at(-1) as any);
  const repo = options?.env?.GH_REPO;
  return typeof repo === "string" && repo !== "" ? repo : undefined;
}

/**
 * What a `gh`, `git` or `herdr` call DID, by its first words that are not options (two for `gh` and `herdr`, one for `git`): `pr list`, `issue view`, `api repos/<owner>/<repo>/issues/#/timeline`.
 * A path segment that is only digits is `#` and a query string is dropped, so an issue number does not make every call its own name -- that is
 * what a count by subcommand is for, and the line's per-command total cannot say which of 66 `gh` calls took the 50 s (a11ign/a11ign#3566).
 * `undefined` for any other program, and for a call with only options.
 */
function subcommandOf(cmd: string, words: unknown[]): string | undefined {
  const wanted = (SUBCOMMAND_WORDS as Record<string, number>)[cmd];
  if (wanted === undefined) return undefined;
  const named: string[] = [];
  for (let at = 0; at < words.length && named.length < wanted; at += 1) {
    const word = String(words[at]);
    if (VALUE_OPTIONS.has(word)) at += 1;
    else if (!word.startsWith("-")) named.push(word.split("?")[0].replace(/(?<=^|\/)\d+(?=\/|$)/g, "#"));
  }
  return named.length === 0 ? undefined : named.join(" ");
}

/**
 * `original` counted as `countedBefore` counts it into `path`, with its `util.promisify.custom` counted too when it has one.
 * `execFile` carries its own `util.promisify.custom`, which is what makes `promisify(execFile)` resolve `{ stdout, stderr }`. A wrapper
 * without it falls back to the generic promisify and resolves a bare string, so callers destructuring the result silently get `undefined`
 * (ceo's review of agent-org#208). Node's custom function starts the child through its own internal `execFile`, not the patched one, so it is
 * counted here rather than relied on to reach the wrapper. (`exec` needs none of this: it is not wrapped, and reaches the patched `execFile`.)
 */
function countedWithPromisified(path: string, original: any) {
  const counted = countedBefore(path, original);
  const custom = original[promisify.custom];
  return typeof custom === "function" ? Object.assign(counted, { [promisify.custom]: countedBefore(path, custom) }) : counted;
}

/**
 * `original` wrapped so each call leaves one untimed line first. Untimed: the call returns before the child does.
 */
function countedBefore(path: string, original: Function) {
  return function (...args: any[]) {
    appendRecord(path, { ...describeSpawn(args[0], args[1], args[2]), ...phaseField(), ms: null, pid: process.pid });
    // @ts-ignore -- `this` is whatever the caller bound, passed through untouched
    return original.apply(this, args);
  };
}

/**
 * CPU this process's CHILDREN used, in ms, from the `cutime` and `cstime` fields of `/proc/self/stat` -- which count every child this process has waited
 * for, and each of those counts the ones it waited for. `process.cpuUsage()` cannot say it: it is this process alone, and systemd's `CPU:` figure,
 * which the row's table quotes, is the whole tree. Reading the two against each other is how "starved" is told from "waiting".
 *
 * The command name is field 2 and may hold spaces and brackets, so the fields are counted from the LAST `)`. `NaN` (`null` in the line) when the
 * file is unreadable: an unknown CPU is not zero CPU.
 */
export function childrenCpuMs(readStat: () => string = () => readFileSync("/proc/self/stat", "utf8")): number {
  try {
    return reapedCpuMs(readStat());
  } catch {
    return Number.NaN;
  }
}

function reapedCpuMs(stat: string): number {
  const afterName = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const [cutimeAt, cstimeAt] = [13, 14]; // fields 16 and 17 of proc(5); `afterName` starts at field 3
  return (Number(afterName[cutimeAt]) + Number(afterName[cstimeAt])) * (MS_PER_SECOND / CLOCK_TICKS_PER_SECOND);
}

/**
 * The lines of a census file. A line that does not parse is skipped and counted, never fatal: a census must not stop the tick that wrote it.
 */
export function readCensus(path: string): { cmd: string; line: string; ms: number | null; }[] {
  return censusText(path).split("\n").filter(Boolean).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      process.stderr.write(`SPAWN CENSUS: skipped an unreadable line in ${path}: ${line.slice(0, 60)}\n`);
      return [];
    }
  });
}

function censusText(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as any)?.code === "ENOENT") return "";
    throw error;
  }
}

/** `<program> <subcommand>`; a record with no `sub` (a `node`, or a record from before the field) is left out. */
const bySubcommand = ({ cmd, sub }: { cmd: string; sub?: string; }) => (sub === undefined ? undefined : `${cmd} ${sub}`);

/** `<program> <subcommand>`, or the program alone when it has none (`systemctl`, `ps`): inside one phase every call is wanted. */
const bySubcommandOrProgram = ({ cmd, sub }: { cmd: string; sub?: string; }) => (sub === undefined ? cmd : `${cmd} ${sub}`);

/**
 * The reading the cost line carries: per command, how many were started and how long the timed ones took (an asynchronous spawn adds to the count
 * and not to the wall), and the slowest command lines by wall.
 * `ghRepos` is the same count for the `gh` calls aimed by `GH_REPO`, per repository: how many reads each repository took in one tick.
 * `subcommands` is the same count per `gh pr list`, `git rev-parse`, `herdr agent list`: which of a command's calls the wall went to.
 * `phaseCalls` is that split per tick phase (`tearDownSpares`, ...), for the calls the tick's OWN process started inside one: a child's calls are in no phase.
 * `hottest` is the same cut by CPU, the other half of the row's question (wall far above CPU is waiting, CPU near wall is work): a timed spawn's
 * `cpuMs` is inclusive of its descendants, so a `node` that starts `gh` is listed with the `gh`'s CPU in it.
 */
export function summariseCensus(records: { cmd: string; line: string; ms: number | null; cpuMs?: number | null; repo?: string; sub?: string; }[]): {
    commands: Record<string, { n: number; wallMs: number; }>; ghRepos: Record<string, { n: number; wallMs: number; }>;
    subcommands: Record<string, { n: number; wallMs: number; }>; phaseCalls: Record<string, Record<string, { n: number; wallMs: number; }>>;
    slowest: { line: string; ms: number; }[]; hottest: { line: string; cpuMs: number; ms: number; }[];
} {
  const commands: Record<string, { n: number; wallMs: number; }> = {};
  const ghRepos: Record<string, { n: number; wallMs: number; }> = {};
  for (const { cmd, ms, repo } of records) {
    const entries = repo === undefined ? [commands[cmd] ??= { n: 0, wallMs: 0 }] : [commands[cmd] ??= { n: 0, wallMs: 0 }, ghRepos[repo] ??= { n: 0, wallMs: 0 }];
    for (const entry of entries) {
      entry.n += 1;
      entry.wallMs += ms ?? 0;
    }
  }
  const slowest = records.filter((r) => r.ms !== null).map((r) => ({ line: r.line, ms: (r.ms as number) }))
    .sort((a, b) => b.ms - a.ms).slice(0, SLOWEST_KEPT);
  const hottest = records.filter((r) => typeof r.cpuMs === "number" && r.ms !== null)
    .map((r) => ({ line: r.line, cpuMs: (r.cpuMs as number), ms: (r.ms as number) }))
    .sort((a, b) => b.cpuMs - a.cpuMs).slice(0, SLOWEST_KEPT);
  return { commands, ghRepos, subcommands: summariseNamed(records, bySubcommand), phaseCalls: summarisePhases(records), slowest, hottest };
}

/**
 * Per name: how many were started and their wall, the `SUBCOMMANDS_KEPT` slowest by wall, the rest summed into `other`.
 *
 * @param nameOf `undefined` leaves a record out rather than counting it under an empty name
 */
function summariseNamed(records: { cmd: string; sub?: string; ms: number | null; }[], nameOf: (record: { cmd: string; sub?: string; }) => string | undefined): Record<string, { n: number; wallMs: number; }> {
  const totals: Map<string, { n: number; wallMs: number; }> = new Map();
  for (const record of records) {
    const name = nameOf(record);
    if (name !== undefined) addSpawn(totals, name, record.ms);
  }
  const ranked = [...totals].sort(([, a], [, b]) => b.wallMs - a.wallMs || b.n - a.n);
  const named = Object.fromEntries(ranked.slice(0, SUBCOMMANDS_KEPT));
  const rest = ranked.slice(SUBCOMMANDS_KEPT);
  if (rest.length === 0) return named;
  return { ...named, other: { n: rest.reduce((sum, [, e]) => sum + e.n, 0), wallMs: rest.reduce((sum, [, e]) => sum + e.wallMs, 0) } };
}

function addSpawn(totals: Map<string, { n: number; wallMs: number }>, name: string, ms: number | null): void {
  const entry = totals.get(name) ?? { n: 0, wallMs: 0 };
  entry.n += 1;
  entry.wallMs += ms ?? 0;
  totals.set(name, entry);
}

/**
 * The same split, per phase, for the calls this process started while a phase was running: which of a phase's calls its wall went to.
 */
function summarisePhases(records: { cmd: string; sub?: string; ms: number | null; phase?: string; }[]): Record<string, Record<string, { n: number; wallMs: number; }>> {
  const phases = [...new Set(records.flatMap(({ phase }) => (phase === undefined ? [] : [phase])))];
  return Object.fromEntries(phases.map((phase) => [phase, summariseNamed(records.filter((record) => record.phase === phase), bySubcommandOrProgram)]));
}

// ---- THE GATE'S OWN SPANS (agent-org#1050)
// The census above names every process the gate starts and cannot say which of the gate's reads started it: 534 `gh` calls and 181 s of a 300 s gate
// were `other`, and the read it was killed in was a `node -e` with no name. The gate says where it is instead. `main` ends a span at each step with
// `endGateSpan(name, value)`, so the spans PARTITION the gate's wall from process start to the last step and sum to the call, and nothing between two
// steps is unattributed.

/** Where the tick names the file the gate appends its spans to, in the gate's environment only. Unset (the gate run by hand), the gate writes nothing. */
export const GATE_SPANS_ENV = "AGENT_ORG_GATE_SPANS";

/** How many spans the cost line keeps, largest wall first: the row asks for the five largest. */
export const GATE_SPANS_KEPT = 5;

/** `cpuMs` is the gate's own CPU plus its children's, `null` when `/proc` was unreadable; `ghCalls` is the `gh` calls the census saw start in the span, `null` with no census to count. */
export type GateSpan = { name: string; wallMs: number; cpuMs: number | null; ghCalls: number | null };

/**
 * Where the last span ended, on the clocks the next one is measured from. Wall and CPU begin at the process's start, which is zero on both. The census
 * file is the whole TICK's, so the count of `gh` calls begins at what the file already holds when the gate loads this module: the tick's earlier phases are not the gate's.
 */
const spanEnd: { wallMs: number; cpuMs: number | null; ghCalls: number | null } = { wallMs: 0, cpuMs: 0, ghCalls: process.env[GATE_SPANS_ENV] ? ghCallsSeen() : null };

/** `later - earlier`, or `null` when either was not read: an unknown is never a difference of zero. */
const between = (later: number | null, earlier: number | null): number | null => (later === null || earlier === null ? null : later - earlier);

/**
 * Ends the span that began where the last one ended and RETURNS `value` untouched, so it wraps an expression in place (or stands alone as a statement, where a test pins the text of the one before it). It appends one line to the
 * file `GATE_SPANS_ENV` names and does nothing when none is named. It never throws and never writes to stdout, which is the gate's orders.
 */
export function endGateSpan<T = undefined>(name: string, value?: T): T {
  const path = process.env[GATE_SPANS_ENV];
  if (path) recordGateSpan(path, name);
  return value as T;
}

function recordGateSpan(path: string, name: string): void {
  try {
    appendGateSpan(path, name);
  } catch (error) {
    process.stderr.write(`GATE SPAN NOT RECORDED at ${path}: ${String((error as any)?.message ?? error)}\n`);
  }
}

function appendGateSpan(path: string, name: string): void {
  const now = spanReadingNow();
  const cpuMs = between(now.cpuMs, spanEnd.cpuMs);
  const span: GateSpan = { name, wallMs: Math.round(now.wallMs - spanEnd.wallMs), cpuMs: cpuMs === null ? null : Math.round(cpuMs), ghCalls: between(now.ghCalls, spanEnd.ghCalls) };
  Object.assign(spanEnd, now);
  appendFileSync(path, `${JSON.stringify(span)}\n`);
}

function spanReadingNow(): { wallMs: number; cpuMs: number | null; ghCalls: number | null } {
  const usage = process.cpuUsage();
  const children = childrenCpuMs();
  return { wallMs: performance.now(), cpuMs: Number.isNaN(children) ? null : (usage.user + usage.system) / MS_PER_SECOND + children, ghCalls: ghCallsSeen() };
}

/** `gh` calls the census file holds so far, by their `"cmd":"gh"` field (a record's `line` escapes its quotes, so it cannot match); `null` when it cannot be read. */
function ghCallsSeen(): number | null {
  const path = process.env[CENSUS_ENV];
  if (!path) return null;
  return ghCallsIn(path);
}

function ghCallsIn(path: string): number | null {
  try {
    return (readFileSync(path, "utf8").match(/"cmd":"gh"/g) ?? []).length;
  } catch (error) {
    return (error as any)?.code === "ENOENT" ? 0 : null; // no file yet is no call yet; any other failure is not a count
  }
}

/**
 * The spans a gate left, in the order it ended them. A line that is not a span (a name and a wall in ms) is skipped, never fatal. `null` when the
 * file is missing, unreadable or holds no span: a gate that did not report is not a gate that was free, and `[]` would say it was.
 */
export function readGateSpans(path: string): GateSpan[] | null {
  const text = textOrNull(path);
  if (text === null) return null;
  const spans = text.split("\n").flatMap(spansIn);
  return spans.length === 0 ? null : spans;
}

function textOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function spansIn(line: string): GateSpan[] {
  try {
    return spanOf(JSON.parse(line));
  } catch {
    return [];
  }
}

function spanOf({ name, wallMs, cpuMs, ghCalls }: Record<string, unknown>): GateSpan[] {
  if (typeof name !== "string" || typeof wallMs !== "number" || !Number.isFinite(wallMs)) return [];
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  return [{ name, wallMs, cpuMs: count(cpuMs), ghCalls: count(ghCalls) }];
}

/** The `GATE_SPANS_KEPT` largest by wall (CPU breaks a tie, then the order the gate ended them in), which are what the cost line carries. */
export function largestSpans(spans: GateSpan[]): GateSpan[] {
  return spans.map((span, at) => ({ span, at }))
    .sort((a, b) => b.span.wallMs - a.span.wallMs || (b.span.cpuMs ?? 0) - (a.span.cpuMs ?? 0) || a.at - b.at)
    .slice(0, GATE_SPANS_KEPT).map(({ span }) => span);
}

if (process.env[CENSUS_ENV]) installSpawnCensus(process.env[CENSUS_ENV]);
