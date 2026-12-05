// @ts-check
// module: what the board has asked the ticket writer for on a dependency update's behalf, in one file (A11-255)
//
// `dependency-tickets.json` in the board's tickets directory, replaced whole by rename as the queue is. `tickets` maps a key (`majorKey`, `redGroupKey`) to where its request is: `requested` (a writer run was queued and has not
// ended), `filed` (the run made a ticket), or `failed` (it made none). A key in the file is never requested again, except a `failed` one, which is asked again after a wait and a few times only, and a `filed` one the board could
// not queue, which is asked again once, at once, with the refusal's words (A11-498). `reruns` maps a pull request
// to the head whose failed checks were rerun once, so a red head is rerun once and the second red files. To let a ticket be requested again, delete its entry from the file.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Why the board could not queue what an earlier run of this request made, in one line (`refusal`), and whether the writer has been asked again with it (`reasked`) (A11-498). Both are absent on an entry no refusal touched, and on
 * every entry written before A11-498.
 */
export type Refused = Readonly<{ refusal?: string; reasked?: boolean }>;
/** What a re-ask of `entry` carries: the refusal recorded on it, and that the writer is asked again with it; nothing for an entry no refusal touched. PURE. */
export const reaskOf = (entry: Refused | undefined): Refused => (entry?.refusal === undefined ? {} : { refusal: entry.refusal, reasked: true });

/** A request the writer has not finished. `attempts` counts the runs that ended making no ticket before this one. A re-ask carries the refusal it was asked with. */
export type Requested = Readonly<{ state: "requested"; writerRun: string; at: number; attempts: number }> & Refused;
/** A request that made a ticket: its key, whether the board is to queue it (a run that made exactly one, ending well), and whether it has; a ticket it could not queue carries the refusal. */
export type Filed = Readonly<{ state: "filed"; ticket: string; queue: boolean; queued: boolean }> & Refused;
/** A request whose run ended making no ticket, why, when, and how many runs have. A re-ask that made none keeps the refusal it was asked with. */
export type Failed = Readonly<{ state: "failed"; attempts: number; at: number; reason: string }> & Refused;
export type Entry = Requested | Filed | Failed;

export type DependencyState = { tickets: Record<string, Entry>; reruns: Record<string, string> };

export const emptyState = (): DependencyState => ({ tickets: {}, reruns: {} });

/** The state on disk, or an empty one when there is no file. A file that cannot be read THROWS, whatever part of it is wrong: reading it as empty would ask for every ticket, or rerun every head, again. */
export function loadState(path: string): DependencyState {
  if (!existsSync(path)) return emptyState();
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isStateRecord(parsed)) throw new Error(`${path} is not a dependency ticket record`);
  return parsed;
}

const STATES: readonly unknown[] = ["requested", "filed", "failed"];

/** Whether `value` is a plain object, not a list and not null. */
const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether `value` is an entry {@link saveState} writes: a known state, and a refusal (text) and a re-ask (true or false) only when present. */
const isEntry = (entry: unknown): boolean =>
  isPlainObject(entry) && STATES.includes(entry.state) && (entry.refusal === undefined || typeof entry.refusal === "string") && (entry.reasked === undefined || typeof entry.reasked === "boolean");

/** Whether `value` is what {@link saveState} writes: `tickets` maps keys to entries of a known state, and `reruns` maps keys to the head (text) rerun. Both maps are required: a part that is missing or malformed is not empty. */
function isStateRecord(value: unknown): value is DependencyState {
  if (!isPlainObject(value) || !isPlainObject(value.tickets) || !isPlainObject(value.reruns)) return false;
  return Object.values(value.tickets).every(isEntry) && Object.values(value.reruns).every((head) => typeof head === "string");
}

/** Replace the file whole: write beside it, then rename over it. */
export function saveState(path: string, state: DependencyState): void {
  mkdirSync(dirname(path), { recursive: true });
  const next = `${path}.next`;
  writeFileSync(next, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(next, path);
}
