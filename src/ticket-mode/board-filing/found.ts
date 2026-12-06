// @ts-check
/**
 * A worker's findings outside its ticket's Region (A11-554): `found-on-path.json` in its ticket's folder, beside `outcome.json`. A worker never calls a tracker write route, so it writes what it found here and the board files it
 * through the same write `file_ticket` uses (`sweep.ts`).
 *
 * The file is an array of at most {@link MAX_FINDINGS} objects, `{ "title": "<one line>", "description": "<markdown: what, where, evidence>", "existing": "<KEY>" | null, "escalation": "<id>" | null }`. A worker searches the open
 * tickets first and names the one that already covers a defect in `existing`; it names the escalation list's item in `escalation` when the defect is in one of its areas, since the board does not judge free text.
 *
 * THE FILE IS A RUN'S, SO IT IS READ STRICTLY. A file that cannot be read as an array is skipped whole and said; a finding that breaks a limit is dropped and said; the rest are read. Nothing in it is run or fetched.
 */
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { escalationItem } from "../escalation.ts";
import { TEXT_CHARS, TITLE_CHARS } from "../tracker-write-route.ts";

/** The file's name in a ticket's folder. */
export const FOUND_FILE = "found-on-path.json";

/** The most findings read from one run's file: one run cannot spend the day's cap alone. */
export const MAX_FINDINGS = 3;

/** The most characters of a finding's description, leaving room under the tracker route's limit for what the filing adds. */
export const DESCRIPTION_CHARS = Math.min(20_000, TEXT_CHARS - 2_000);

/** The most bytes of the file that are read: a file over it is not read. */
export const FILE_BYTES = 200_000;

/** The shape of a ticket's key: the team's letters or digits, a hyphen and a number. */
const KEY = /^[A-Za-z0-9]+-\d+$/;

/** One finding as the board files it. */
export type Finding = Readonly<{ title: string; description: string; existing: string | null; escalation: string | null }>;

/** What a read of one run's file found: its findings, and a line for each thing it had to skip or drop. */
export type FoundRead = Readonly<{ findings: readonly Finding[]; skipped: readonly string[] }>;

/**
 * The findings in the run `key`'s file in `dir`, its ticket's folder: none for a folder with no file; a file that is no regular file, is over {@link FILE_BYTES} or cannot be read is one skip, with the reason.
 * @param dir the ticket's folder
 * @param key the run's ticket key
 */
export function readFindings(dir: string, key: string): FoundRead {
  const path = join(dir, FOUND_FILE);
  const size = regularFileSize(path);
  if (size === null) return { findings: [], skipped: [] };
  if (typeof size === "object") return { findings: [], skipped: [`${path} could not be read (${size.unreadable}): its findings are not filed`] };
  if (size === "not-regular" || size > FILE_BYTES) return { findings: [], skipped: [`${path} is not a regular file of at most ${FILE_BYTES} bytes`] };
  const text = textOf(path);
  return typeof text === "string" ? parseFindings(text, key) : { findings: [], skipped: [`${path} could not be read (${text.unreadable}): its findings are not filed`] };
}

/**
 * The findings in `text`, the content of the run `key`'s file, as a read of it: at most {@link MAX_FINDINGS}, each valid. A text that is not an array is one skip. PURE.
 * @param text the file's text
 * @param key the run's ticket key
 */
export function parseFindings(text: string, key: string): FoundRead {
  const parsed = parsedArray(text);
  if (parsed === null) return { findings: [], skipped: [`${FOUND_FILE} of ${key} is not an array of findings`] };
  const read = parsed.slice(0, MAX_FINDINGS).map((entry, index) => readOne(entry, key, index + 1));
  const over = parsed.length > MAX_FINDINGS ? [`${FOUND_FILE} of ${key} holds ${parsed.length} findings: only the first ${MAX_FINDINGS} are read`] : [];
  return { findings: read.flatMap(({ finding }) => (finding === null ? [] : [finding])), skipped: [...over, ...read.flatMap(({ skip }) => (skip === null ? [] : [skip]))] };
}

/**
 * The id of a finding titled `title`: its hash, so the same finding is the same id in every pass. PURE.
 * @param title the finding's title
 */
export const findingHash = (title: string): string => createHash("sha256").update(title.trim()).digest("hex");

/** Why a file could not be read: the error's code, or its name when it has none. */
type Unreadable = Readonly<{ unreadable: string }>;

/**
 * The size of the file at `path` when it is a regular file, "not-regular" when it is another kind of file, null when there is none (the folder or the file is missing), or why it cannot be looked at.
 * @param path the file's path
 */
function regularFileSize(path: string): number | "not-regular" | Unreadable | null {
  try {
    const stat = lstatSync(path);
    return stat.isFile() ? stat.size : "not-regular";
  } catch (err) {
    return unreadableOrMissing(err);
  }
}

/**
 * The text of the file at `path`, or why it cannot be read.
 * @param path the file's path
 */
function textOf(path: string): string | Unreadable {
  try {
    return readFileSync(path, "utf8");
  } catch (err) {
    return { unreadable: unreadableOrMissing(err)?.unreadable ?? "ENOENT" };
  }
}

/**
 * Why the error `err` is no more than a missing file (null), or what it is (an unreadable file).
 * @param err what the file system threw
 */
function unreadableOrMissing(err: unknown): Unreadable | null {
  const code = (err as { code?: unknown }).code;
  return code === "ENOENT" || code === "ENOTDIR" ? null : { unreadable: typeof code === "string" ? code : String(err) };
}

/**
 * The array `text` is as JSON, or null when it is not JSON or no array. PURE.
 * @param text the file's content, to be read as JSON
 */
function parsedArray(text: string): unknown[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** One entry of the file as read: the finding, or null with the line that says why it was dropped. */
type EntryRead = Readonly<{ finding: Finding | null; skip: string | null }>;

/**
 * The finding `entry` is, the `number`th of the run `key`'s file, or why it is dropped. PURE.
 * @param entry the entry of the file's array
 * @param key the run's ticket key
 * @param number the entry's place in the file, from 1
 */
function readOne(entry: unknown, key: string, number: number): EntryRead {
  const refusal = refusalOf(entry, key);
  if (refusal !== null) return { finding: null, skip: `finding ${number} of ${key} ${refusal}: dropped` };
  const { title, description, existing = null, escalation = null } = entry as Record<string, string | null>;
  return { finding: { title: (title as string).trim(), description: description as string, existing, escalation }, skip: null };
}

/**
 * Why `entry` is not a finding of the run `key`, or null when it is one. PURE.
 * @param entry one element of the file's array, of any shape
 * @param key the run's ticket key
 */
function refusalOf(entry: unknown, key: string): string | null {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return "is not an object";
  const fields = entry as Record<string, unknown>;
  return titleRefusal(fields.title) ?? descriptionRefusal(fields.description) ?? existingRefusal(fields.existing ?? null, key) ?? escalationRefusal(fields.escalation ?? null);
}

/**
 * Why `title` is no finding's title, or null.
 * @param title the field
 */
function titleRefusal(title: unknown): string | null {
  const ok = typeof title === "string" && title.trim() !== "" && !/[\r\n]/.test(title) && title.length <= TITLE_CHARS;
  return ok ? null : `has no title of one line of at most ${TITLE_CHARS} characters`;
}

/**
 * Why `description` is no finding's description, or null.
 * @param description the field
 */
function descriptionRefusal(description: unknown): string | null {
  const ok = typeof description === "string" && description.trim() !== "" && description.length <= DESCRIPTION_CHARS;
  return ok ? null : `has no description of at most ${DESCRIPTION_CHARS} characters`;
}

/**
 * Why `existing` is no ticket other than the run `key`'s, or null for a key of another ticket or none.
 * @param existing the field, null when absent
 * @param key the run's ticket key
 */
function existingRefusal(existing: unknown, key: string): string | null {
  if (existing === null) return null;
  const ok = typeof existing === "string" && KEY.test(existing) && existing.toUpperCase() !== key.toUpperCase();
  return ok ? null : "names an existing ticket that is no key of another ticket, such as A11-9";
}

/**
 * Why `escalation` is no item of the escalation list, or null for an item or none.
 * @param escalation the field, null when absent
 */
function escalationRefusal(escalation: unknown): string | null {
  return escalation === null || escalationItem(escalation) !== undefined ? null : "names an escalation that is not an item of the escalation list";
}
