// @ts-check
// module: the pull requests a run opened while it ran (A11-358) -- the address the hook records, and how the hook and the board read the record back
//
// A RUN THAT WROTE `working` HAS NO OUTCOME THAT LISTS ITS PULL REQUESTS, so the board knew none of the ones it had opened: toolchain#60, opened by A11-254's worker in another repository, had a review asking for changes and nothing watched it.
// The PostToolUse hook appends the address a creating command printed to `opened-pulls.jsonl` beside the outcome file; the board reads it on every watch and keeps the addresses on the run (`Entry.opened`). Only the hook writes the file.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { OPENED_FILE } from "./worker-files.ts";

/** A pull request a run opened: its repository (`owner/name`) and its address. */
export type OpenedPull = Readonly<{ repo: string; url: string }>;

/** A command that creates a pull request and prints its address: `gh pr create`, and the tool's own `pr:open create`, at the head of a command (after `cd x &&`, a pipe or a new line), not named inside another's arguments. */
const CREATING = /(?:^|[;&|(\n])\s*(?:\w+=\S*\s+)*(?:gh\s+pr\s+create\b|(?:\S+\s+){0,2}\S*pr:open\b[^\n;&|]*\bcreate\b)/;

/**
 * A line of output that is a pull request's address and nothing else, and the repository it names. A creating command prints the new address on a line of its own (`gh pr create`, and `pr:open create`), whereas an address a test log or a
 * page prints sits inside a longer line (A11-550: the fixture addresses a suite printed were taken for the new pull request, since the hook was given only the first 30,000 characters of an output that ended with the real address).
 */
const PULL_LINE = /^\s*(https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+))\s*$/;

/** Whether `command` creates a pull request and prints its address: `gh pr create`, and the tool's own `pr:open create`. PURE. */
export const createsPull = (command: string): boolean => CREATING.test(command);

/**
 * The pull request a creating command made, read from what it printed: the last line that is a pull request address and nothing else, which is the new pull request's. Null when the command creates none, or printed no such line (it failed, or its
 * output was cut short before the address, or the address sits inside a longer line that is not the new pull request's): the caller tells the two apart with {@link createsPull}. PURE.
 */
export function createdPullOf(command: string, response: unknown): OpenedPull | null {
  if (!createsPull(command)) return null;
  const found = outputOf(response).split("\n").map((line) => PULL_LINE.exec(line)).filter((match) => match !== null).at(-1);
  return found === undefined ? null : { repo: found[2], url: found[1] };
}

/** The text a Bash tool response holds: its `stdout` when it is an object, else the response itself when it is a string. PURE. */
function outputOf(response: unknown): string {
  if (typeof response === "string") return response;
  const stdout = (response as { stdout?: unknown } | null)?.stdout;
  return typeof stdout === "string" ? stdout : "";
}

/**
 * Append `pull` to the record in `ticketDir`, once: an address already there is not written again. Throws when the record cannot be written, and, while `AGENT_ORG_UNDER_TEST` is set (the rstest config sets it for every test worker and child),
 * when `ticketDir` is inside the live state directory: nothing is written (A11-550, as A11-84's `writeGhWrapper` holds the real bin directory). A test takes its ticket folder from a temporary directory.
 */
export function recordOpenedPull(ticketDir: string, pull: OpenedPull): void {
  if (process.env.AGENT_ORG_UNDER_TEST !== undefined && insideLiveState(ticketDir)) {
    throw new Error(`${ticketDir} is in the board's live state directory, which a test run may not write: take the ticket folder from a temporary directory`);
  }
  if (readOpenedPulls(ticketDir).some(({ url }) => url === pull.url)) return;
  appendFileSync(join(ticketDir, OPENED_FILE), `${JSON.stringify(pull)}\n`);
}

/** The board's own state directory on this machine: where a test must never write. */
const liveStateDir = (): string => join(homedir(), ".local", "state", "agent-org");

/** Whether `path` is the live state directory or inside it. */
function insideLiveState(path: string): boolean {
  const from = relative(liveStateDir(), resolve(path));
  return from === "" || (!from.startsWith("..") && !isAbsolute(from));
}

/**
 * What the record in `ticketDir` holds, oldest first, and what is wrong with it: `problem` is null for a record that read whole (or is not there yet), and otherwise says why part of it was not read, so the caller can say so. A record that cannot be
 * read at all holds no pulls, and a line it cannot parse is left out; neither is read as "the run opened none".
 */
export type OpenedRecord = Readonly<{ pulls: readonly OpenedPull[]; problem: string | null }>;

/** The pull requests the record in `ticketDir` holds, for a caller that has nowhere to say what is wrong with it (the hook, which only lets a URL through when it is on the record). */
export const readOpenedPulls = (ticketDir: string): readonly OpenedPull[] => readOpenedRecord(ticketDir).pulls;

/** The pull requests the record in `ticketDir` holds, and the problem reading it had, if any. */
export function readOpenedRecord(ticketDir: string): OpenedRecord {
  const file = join(ticketDir, OPENED_FILE);
  if (!existsSync(file)) return { pulls: [], problem: null };
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    return { pulls: [], problem: `${OPENED_FILE} cannot be read (${String((err as Error)?.message ?? err).split("\n")[0]})` };
  }
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  const pulls = lines.flatMap((line) => pullOf(line));
  return { pulls, problem: pulls.length === lines.length ? null : `${lines.length - pulls.length} of ${lines.length} lines of ${OPENED_FILE} are not a pull request` };
}

/** The pull request a line of the record holds, as a list of none or one. */
function pullOf(line: string): readonly OpenedPull[] {
  try {
    const { repo, url } = JSON.parse(line) as Partial<OpenedPull>;
    return typeof repo === "string" && typeof url === "string" ? [{ repo, url }] : [];
  } catch {
    return [];
  }
}
