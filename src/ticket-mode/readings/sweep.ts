// @ts-check
/**
 * The readings source of the board's signals (A11-548). Every {@link READ_EVERY_MS}, at a tracker refresh, it reads each reading there is: the `board-reading` artifact of every repository the board serves (code host contract 4.8,
 * `readArtifactFile`), and every `*.json` in `<stateDir>/readings/`, which `agent-org reading:put` writes for a reading a project builds on the host. Each valid reading is told to the chairman once (`announce.ts`), kept as the
 * latest period of its name (`state.ts`), and a target missed in two periods running is written as one `target-missed` signal (`../board-signals/store.ts`), which `needs_attention` lists. The source replaces its whole list at each
 * read, so a target met in the next period clears its signal.
 *
 * A WEEK WITH NO READING IS NOT A FAILURE THE BOARD CAN ATTRIBUTE: no artifact, or a code host that cannot be asked, sends nothing and logs nothing (the project's own red run is the signal). A reading that is not valid is ONE LOG
 * LINE naming where it came from and why, and is left out: a half-read table is worse than none.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setSignals } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import { log, messageOf } from "../pool-state.ts";
import { servedRepositories } from "../workflow-startups/sweep.ts";
import { announceReadings, readingKey } from "./announce.ts";
import { parseReadingText, periodStart, READING_ARTIFACT, READING_FILE, READINGS_DIRECTORY, type Reading } from "./reading.ts";
import { loadReadings, type ReadingsRecord, recordReading, repeatedMisses, saveReadings } from "./state.ts";

/** How often the readings are read: a week's reading is told within the hour it is published, and the code host is asked once for each repository each time. */
export const READ_EVERY_MS = 60 * 60 * 1000;
/** How far ahead of the board's clock a reading's period may start: a day, for a project in a later time zone. */
export const MAX_AHEAD_MS = 24 * 60 * 60 * 1000;

/** What the sweep reads beside the code host: the repositories the board serves (`owner/name`), the readings queued on the host, what tells the chairman, and where a line is said. A test gives its own. */
export type ReadingReads = Readonly<{
  repositories: (ctx: PoolContext) => Promise<readonly string[]>;
  queued: (stateDir: string) => readonly QueuedFile[];
  announce: (readings: readonly Reading[], ctx: PoolContext) => Promise<ReadonlySet<string>>;
  say: (line: string) => void;
}>;

/** A file `reading:put` queued: its path, for a log line, and its text, or null when it could not be read. */
export type QueuedFile = Readonly<{ source: string; text: string | null }>;

/** When each board last read its readings to the end: in memory, so a restarted board reads at its first refresh. */
const lastRead = new WeakMap<PoolContext, number>();
/** The ledger keys each board has told already, in memory: an hour's read tells only what is not in it, so the provider is built and the ledger read only when a reading is new. A restarted board asks once, and the ledger dedupes. */
const told = new WeakMap<PoolContext, Set<string>>();
/** The boards whose read is under way: a refresh that starts meanwhile leaves it to finish. */
const running = new WeakSet<PoolContext>();

/**
 * Write the readings signals of `ctx`'s board, when a read is due and none is under way, as `reads` says. A read that fails as a whole (the repositories could not be listed, the record could not be written) rejects, which the
 * board-signals sweep logs, and is tried again at the next refresh.
 */
export async function syncReadings(ctx: PoolContext, reads: ReadingReads = defaultReads): Promise<void> {
  if (running.has(ctx) || !isDue(lastRead.get(ctx), ctx.now())) return;
  running.add(ctx);
  await readAll(ctx, reads).finally(() => running.delete(ctx));
}

/** Whether a read is due at `now`, the last one having ended its read at `last` (ms, or undefined for none since the board started). PURE. */
const isDue = (last: number | undefined, now: number): boolean => last === undefined || now - last >= READ_EVERY_MS;

/** One read of every reading of `ctx`'s board, through `reads`: each told, the record and the signals written from it, and the time of the read kept. */
async function readAll(ctx: PoolContext, reads: ReadingReads): Promise<void> {
  const at = ctx.now();
  const readings = await readingsOf(ctx, reads);
  await tellNew(readings, ctx, reads);
  const { stateDir } = ctx.settings;
  const before = recordOrNone(stateDir, reads.say);
  if (readings.length > 0 || Object.keys(before).length > 0) writeRecord(stateDir, readings.reduce(recordReading, before), at);
  lastRead.set(ctx, at);
}

/** Keep `record` in `stateDir`, and write the signals it gives at `at`. A board that has never had a reading writes neither, so it never gains the source's key. */
function writeRecord(stateDir: string, record: ReadingsRecord, at: number): void {
  saveReadings(stateDir, record);
  setSignals(stateDir, "readings", repeatedMisses(record, at));
}

/** Tell the chairman those of `readings` that `ctx`'s board has not told, through `reads`, and keep which are told. */
async function tellNew(readings: readonly Reading[], ctx: PoolContext, reads: ReadingReads): Promise<void> {
  const kept = told.get(ctx) ?? new Set<string>();
  told.set(ctx, kept);
  const fresh = readings.filter((reading) => !kept.has(readingKey(reading)));
  for (const key of await reads.announce(fresh, ctx)) kept.add(key);
}

/** The record in `stateDir`; a file that cannot be read is said through `say` and read as none, because one the sweep cannot read would stop every reading being told until someone mended it, and the next write replaces it. */
function recordOrNone(stateDir: string, say: (line: string) => void): ReadingsRecord {
  try {
    return loadReadings(stateDir);
  } catch (error) {
    say(`readings: the record of the readings seen could not be read, so it starts again: ${messageOf(error)}`);
    return {};
  }
}

/** The valid readings of `ctx`'s board that `reads` finds, oldest period first, one for each name and period: those queued on the host, then each served repository's artifact. A reading that is not valid is said and left out. */
async function readingsOf(ctx: PoolContext, reads: ReadingReads): Promise<Reading[]> {
  const sources = [...reads.queued(ctx.settings.stateDir), ...await artifactsOf(ctx, reads)];
  const found = sources.flatMap((source) => readingFrom(source, { say: reads.say, now: ctx.now() }));
  return oneForEach(found).sort((first, second) => first.period.localeCompare(second.period) || first.name.localeCompare(second.name));
}

/** The reading in `source`, as a list of one, or none when its `text` is null or is not valid, which is said through `say`; `now` is the clock the period is held to. */
function readingFrom({ source, text }: QueuedFile, { say, now }: Readonly<{ say: (line: string) => void; now: number }>): Reading[] {
  if (text === null) return [];
  const parsed = parseReadingText(text);
  const problem = parsed.ok ? problemWithAge(parsed.reading, now) : parsed.reason;
  if (problem !== null) say(`readings: ${source} is not a valid reading, so it is left out: ${problem}`);
  return parsed.ok && problem === null ? [parsed.reading] : [];
}

/** What is wrong with the `period` of a reading at `now`: one that starts more than {@link MAX_AHEAD_MS} ahead is a typo that would shadow every real reading after it. PURE. */
const problemWithAge = ({ period }: Reading, now: number): string | null =>
  (periodStart(period) ?? 0) > now + MAX_AHEAD_MS ? `period ${period} is in the future, and a period is read only up to a day ahead` : null;

/** `readings` with the first of each name and period, so a reading both queued and published is told once. PURE. */
function oneForEach(readings: readonly Reading[]): Reading[] {
  const first = new Map<string, Reading>();
  for (const reading of readings) if (!first.has(`${reading.name}\t${reading.period}`)) first.set(`${reading.name}\t${reading.period}`, reading);
  return [...first.values()];
}

/** Each repository's `board-reading` artifact that `reads` lists as served, one after another; none when the code host of `ctx` cannot read artifacts. */
async function artifactsOf(ctx: PoolContext, reads: ReadingReads): Promise<QueuedFile[]> {
  if (ctx.codeHost.readArtifactFile === undefined) return [];
  const found: QueuedFile[] = [];
  for (const repository of await reads.repositories(ctx)) found.push(await artifactOf(ctx, repository));
  return found;
}

/** The `board-reading` artifact of `repository`, as a source named for a log line; its text is null when there is none or the code host of `ctx` could not be asked. */
async function artifactOf(ctx: PoolContext, repository: string): Promise<QueuedFile> {
  const file = await ctx.codeHost.readArtifactFile!(repository, READING_ARTIFACT, READING_FILE).catch(() => null);
  return { source: `${repository}'s ${READING_ARTIFACT} artifact`, text: file?.text ?? null };
}

/** The `*.json` files in `<stateDir>/readings/` of the board's `stateDir`, by name; none when the directory is not there. A file that cannot be read has a null text, and is left out without a line, as an artifact that is not there is. */
export function queuedFiles(stateDir: string): readonly QueuedFile[] {
  const directory = join(stateDir, READINGS_DIRECTORY);
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter((name) => name.endsWith(".json")).sort().map((name) => ({ source: join(directory, name), text: readOrNull(join(directory, name)) }));
}

/** The text of the file at `path`, or null when it cannot be read. */
function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** Tell the chairman `readings` through the messenger the board's project declares, with the checkout it names, and `ctx`'s clock. Nothing is loaded for no readings. */
async function announceThroughHost(readings: readonly Reading[], ctx: PoolContext): Promise<ReadonlySet<string>> {
  if (readings.length === 0) return new Set();
  return announceReadings(readings, { checkout: await projectCheckout(() => import("../../project-config.ts")), now: ctx.now, say: log });
}

/**
 * The checkout of the board's project, `HOME_CHECKOUT` of project-config, which resolves it when it is first loaded and THROWS on a host that declares no project. Such a host has no messaging declaration to read, so its checkout is
 * none (an empty text) and its readings are still judged: needs-attention does not depend on Telegram. `load` loads project-config.
 */
export async function projectCheckout(load: () => Promise<Readonly<{ HOME_CHECKOUT: string }>>): Promise<string> {
  return load().then(({ HOME_CHECKOUT }) => HOME_CHECKOUT, () => "");
}

const defaultReads: ReadingReads = { repositories: servedRepositories, queued: queuedFiles, announce: announceThroughHost, say: log };
