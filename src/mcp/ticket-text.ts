// @ts-check
/**
 * `ticket`'s read of the ticket's own text (A11-507): its description with its Decisions, and its comments, through the board's tracker adapter.
 *
 * THE BOARD READS THE TRACKER, NEVER THIS SERVER. The text comes from the board's text route (`tracker-read-route.ts`), which reads through the enabled tracker's source: agent-org is tracker-agnostic, and this server
 * holds no tracker key.
 *
 * THE DECISIONS COME FIRST. They are the ticket's `## Decisions (...)` sections, which sit at the end of a description, so a head-cut would lose them: the concise answer keeps them, newest last, dropping the oldest when
 * they do not fit, and then cuts the rest of the description to what is left. The newest three comments follow. Whatever is cut, the last line says that `detail: true` gives all of it.
 */
import type { TextComments, TicketTextRead } from "../ticket-mode/tracker-read-route.ts";
import { type Line, linesOf, sectionEnd } from "../ticket-mode/ticket-decisions.ts";
import type { BoardClient } from "./board-client.ts";
import type { EntryRead } from "./board-reads.ts";
import { agoWords, capText, CONCISE_BYTES, detailText, oneLine, type TrimmableList } from "./cap.ts";

/** A description split into its Decisions sections, in the order it holds them (newest last), and the rest of it. */
export type DescriptionParts = Readonly<{ decisions: readonly string[]; rest: string }>;

/** What the concise text is made of: the run's lines (or the tracker's, for a ticket with no run), the ticket's text, and the time its comments are aged from. */
type Concise = Readonly<{ head: readonly string[]; read: TicketTextRead; now: number }>;

/** A run of a description's lines: a Decisions section whole, or one other line, and the index past it. */
type Part = Readonly<{ text: string; decision: boolean; end: number }>;

/** Some lines of the answer, and whether anything was left out or cut to make them. */
type Block = Readonly<{ lines: readonly string[]; cut: boolean }>;

/** How many comments the concise text shows, newest, and the most characters of each. */
const COMMENTS_SHOWN = 3;
const COMMENT_CHARS = 240;

/** The line that ends a concise text that cut anything. */
export const DETAIL_LINE = "detail: true gives the whole description and every comment";

/** What the description says when it is only Decisions. */
const NO_DESCRIPTION = "(nothing beside the Decisions)";

/** A `## Decisions (...)` heading, the form `decisionHeading` (`answer-decision.ts`) writes; its section runs to the next heading of this level or higher. */
const DECISIONS_HEADING = /^##\s+Decisions\b/i;
const DECISIONS_LEVEL = 2;

const bytesOf = (text: string): number => Buffer.byteLength(text, "utf8");

/** The board's read of the text of the ticket `key`, through `board`. THROWS the board's refusal, such as its 404 for a ticket the tracker has none of. */
export const readTicketText = async (board: BoardClient, key: string): Promise<TicketTextRead> => (await board.read(`/api/tracker/${encodeURIComponent(key)}/text`)) as TicketTextRead;

/** The lines `ticket` answers for a ticket with no run on the board, from the tracker's `read`: its key and title, its state, and its address. PURE. */
export const noRunLines = (read: TicketTextRead): string[] => [`${read.key}: ${oneLine(read.title, 120)}`, `State: ${read.status}; no run on the board`, read.url];

/**
 * The concise answer with the ticket's text: `head`, then the Decisions, the rest of the description and the newest comments of `read` (their age told from `now`), within {@link CONCISE_BYTES}. The Decisions are kept
 * before the description, and the oldest of them dropped first; the last line says `detail: true` gives everything whenever anything was cut. PURE.
 */
export function conciseTicketText({ head, read, now }: Concise): string {
  const { decisions, rest } = splitDecisions(read.description);
  const comments = commentLines(read, now);
  const left = CONCISE_BYTES - bytesOf([...head, ...comments.lines, "Decisions:", "Description:", DETAIL_LINE].join("\n")) - 1;
  const kept = keptDecisions(decisions, left);
  const body = fitted(rest === "" ? NO_DESCRIPTION : rest, left - bytesOf(kept.lines.join("\n")) - 1);
  const cut = kept.cut || (rest !== "" && body !== rest) || comments.cut;
  const text = [...head, ...(kept.lines.length === 0 ? [] : ["Decisions:", ...kept.lines]), "Description:", body, ...comments.lines, ...(cut ? [DETAIL_LINE] : [])];
  return capText(text.join("\n"), CONCISE_BYTES);
}

/** `description`'s `## Decisions (...)` sections, each to the next heading of level 2 or higher outside a code fence, and the rest of it, trimmed. PURE. */
export function splitDecisions(description: string): DescriptionParts {
  const parts = partsOf(linesOf(description));
  const rest = parts.filter(({ decision }) => !decision).map(({ text }) => text).join("\n");
  return { decisions: parts.filter(({ decision }) => decision).map(({ text }) => text), rest: rest.replace(/\n{3,}/g, "\n\n").trim() };
}

/** `lines` cut into parts, in order: each Decisions section whole, and each other line alone. PURE. */
function partsOf(lines: readonly Line[]): Part[] {
  const parts: Part[] = [];
  for (let at = 0; at < lines.length; at = parts.at(-1)!.end) parts.push(partAt(lines, at));
  return parts;
}

/** The part of `lines` that starts at `at`: the Decisions section it heads, trimmed, or that line alone, as it is. PURE. */
function partAt(lines: readonly Line[], at: number): Part {
  const decision = !lines[at].fenced && DECISIONS_HEADING.test(lines[at].text);
  const end = decision ? sectionEnd(lines, at, DECISIONS_LEVEL) : at + 1;
  const text = lines.slice(at, end).map((line) => line.text).join("\n");
  return { text: decision ? text.trim() : text, decision, end };
}

/** The newest of `decisions` that fit in `bytes`, whole, after a line that says how many older ones were left out; the newest alone, cut, when even it does not fit. PURE. */
function keptDecisions(decisions: readonly string[], bytes: number): Block {
  const count = newestThatFit(decisions, bytes);
  const dropped = decisions.length - count;
  if (count > 0 || dropped === 0) return { lines: [...omitted(dropped), ...decisions.slice(dropped)], cut: dropped > 0 };
  const note = omitted(dropped - 1);
  return { lines: [...note, fitted(decisions.at(-1)!, bytes - bytesOf(note.join("\n")) - 1)], cut: true };
}

/** How many of the newest `decisions` fit in `bytes` together with the line that says how many older ones were left out. PURE. */
function newestThatFit(decisions: readonly string[], bytes: number): number {
  const fits = (count: number): boolean => bytesOf([...omitted(decisions.length - count), ...decisions.slice(decisions.length - count)].join("\n")) <= bytes;
  let count = 0;
  while (count < decisions.length && fits(count + 1)) count += 1;
  return count;
}

/** The line that says `count` older Decisions sections were left out, or none when `count` is 0. PURE. */
const omitted = (count: number): string[] => (count === 0 ? [] : [`(${count} older Decisions section${count === 1 ? "" : "s"} left out)`]);

/** `text` cut to `bytes` of UTF-8, never inside a character, ending in `…` when cut; the text itself when it fits. PURE. */
function fitted(text: string, bytes: number): string {
  if (bytesOf(text) <= bytes) return text;
  let kept = text.slice(0, Math.max(0, Math.floor(bytes)));
  while (kept !== "" && bytesOf(kept) + bytesOf("…") > bytes) kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

/** The comments block of `read`: a header, and the newest {@link COMMENTS_SHOWN}, each one line of at most {@link COMMENT_CHARS} characters, aged from `now`; or why they were not read. PURE. */
function commentLines(read: TicketTextRead, now: number): Block {
  if (read.comments === null) return { lines: [`Comments not read: ${oneLine(read.commentsFailure ?? "this instance's tracker reads no comments", 200)}`], cut: false };
  const { items, complete } = read.comments;
  const some = complete ? "" : " (the tracker gave only some)";
  if (items.length === 0) return { lines: [`Comments: none${some}`], cut: !complete };
  const shown = items.slice(-COMMENTS_SHOWN).map(({ author, createdAt, body }) => `- ${oneLine(`${author}, ${ago(createdAt, now)}: ${body.replace(/\s+/g, " ")}`, COMMENT_CHARS)}`);
  const cut = !complete || items.length > shown.length || shown.some((line) => line.endsWith("…"));
  return { lines: [`Comments (last ${shown.length} of ${items.length})${some}:`, ...shown], cut };
}

/** How long before `now` the ISO time `at` was, in the board's words, or `at` itself when it does not parse. PURE. */
function ago(at: string, now: number): string {
  const time = Date.parse(at);
  return Number.isNaN(time) ? at : `${agoWords(time, now)} ago`;
}

/**
 * The `detail: true` answer: the `run` as the board holds it (or null), the fields of `read` with its whole description, and every comment, oldest first, as JSON within the detail cap. A record over the cap drops
 * the oldest events of `runLog` first, then the oldest comments; the description is never trimmed. PURE.
 */
export function detailTicketText(run: EntryRead | null, read: TicketTextRead, runLog: TrimmableList): string {
  const { key, title, url, status, description } = read;
  const record = { run, ticket: { key, title, url, status, description }, ...commentsRecord(read.comments), ...(read.commentsFailure === undefined ? {} : { commentsFailure: read.commentsFailure }) };
  const comments: TrimmableList = { path: ["comments"], drop: "front", get: () => `the tracker's own page of ${key}, ${url}, for the older comments` };
  return detailText(record, [runLog, comments], `ticket with key: "${key}" and text: true`);
}

/** The `comments` of the detail answer, and whether the tracker gave them all; both null when they were not read. PURE. */
const commentsRecord = (comments: TextComments | null): Readonly<{ comments: TextComments["items"] | null; complete: boolean | null }> =>
  comments === null ? { comments: null, complete: null } : { comments: comments.items, complete: comments.complete };
