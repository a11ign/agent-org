// @ts-check
/**
 * The MCP server's read of a repository's file (A11-505): `repo_file` reads one file or directory of a repository the board works in.
 *
 * EVERY READ IS THE BOARD'S CODE HOST'S, NEVER A `gh` OF THE SERVER'S. The tool reads the board's `/api/repo-file` route (`repo-file-route.ts`), which reads through the enabled code host plugin, as the workers' GitHub App, and refuses a
 * repository outside the board's organisation before anything is read: this server runs no program and holds no token. A refusal is the route's own sentence, unchanged.
 *
 * A FILE IS ITS OWN RECORD, SO IT IS ANSWERED WITHIN `DETAIL_BYTES` (200 KB), not the 2 KB concise cap: a head line naming where it was read, the range and the size, then the lines verbatim, with no prefixes, so they can be quoted or
 * diffed. A file over the cap is cut by whole lines, and its last line says which lines were left out and the `lines` that reads them; a line longer than the cap is named with its size, never cut. `lines` ("a-b", "a-" or "a", 1-based and inclusive) picks a range before the cap. A DIRECTORY'S
 * LISTING follows the usual rule: concise within 2 KB, `detail: true` as JSON. A binary file and a file over 10 MiB are named, never answered.
 *
 * A RUN NEVER REACHES IT: the server refuses to start under `AGENT_ORG_TICKET`, `repo_file` is one of `OWN_TOOL_NAMES`, and the hook refuses the route.
 */
import { REPO_FILE_MAX_BYTES, type RepoPathEntry, type RepoPathRead } from "../plugins/contracts/code-host-repo-path.ts";
import { actionTool } from "./action-tools.ts";
import { type Args, DETAIL_SCHEMA, objectSchema, optionalText, textArg, wantsDetail } from "./args.ts";
import type { BoardClient } from "./board-client.ts";
import { CONCISE_BYTES, DETAIL_BYTES, detailText, fitLines } from "./cap.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";

/** What the tool needs: the board. */
export type RepoFileToolDeps = Readonly<{ board: BoardClient }>;

/** A range of a file's lines, 1-based and inclusive; `last` is null for "to the end". */
export type LineRange = Readonly<{ first: number; last: number | null }>;

/** How a read is answered: the lines of a file it picks (null for all of them), and whether a listing is answered in full as JSON. */
export type AnswerAsk = Readonly<{ range: LineRange | null; detail: boolean }>;

type FileRead = Extract<RepoPathRead, { kind: "file" }>;
type Where = Pick<RepoPathRead, "repository" | "path" | "ref">;
/** The lines of a file a range picks: the file's lines, the first picked (1-based), the last picked, and whether the range runs to the file's end. */
type Picked = Readonly<{ lines: readonly string[]; first: number; last: number; toEnd: boolean }>;

const READS_HOST = { readOnlyHint: true, openWorldHint: true } as const;

const LINES = /^(\d+)(?:-(\d*))?$/;

const INPUT_SCHEMA = objectSchema({
  repo: { type: "string", description: "a repository the board works in: owner/name, or its name alone when only one of the board's repositories has it" },
  path: { type: "string", description: "the file or folder in the repository, such as docs/human-waits.md; \"\" or / for its root" },
  ref: { type: "string", description: "a branch, tag or commit to read at; the repository's default branch when left out" },
  lines: { type: "string", description: "the lines of a file to answer, 1-based and inclusive: \"10-20\", \"200-\" (to the end) or \"7\"; the whole file, cut at 200 KB, when left out" },
  detail: DETAIL_SCHEMA,
}, ["repo", "path"]);

const DESCRIPTION = "Read one file of a repository of the board's organisation through the board's code host, as the workers' GitHub identity, at a ref or the default branch. A file answers its lines verbatim under a head line, "
  + "up to 200 KB; a longer one says which lines were left out and how to read them with lines. A folder answers its listing (detail: true as JSON). A binary file or one over 10 MiB is named, not answered.";

/** What a directory's dropped entries say in a `detail: true` answer. */
const ENTRIES = [{ path: ["entries"], drop: "back" as const, get: (dropped: readonly unknown[]) => `${dropped.length} entries are left out: read a folder below this one` }];

const bytesOf = (text: string): number => Buffer.byteLength(text, "utf8");
const short = (sha: string): string => sha.slice(0, 7);
const whereOf = ({ repository, path, ref }: Where): string => `${repository}:${path === "" ? "/" : path} at ${ref ?? "the default branch"}`;

/** The tool, over the board `deps` names. */
export function repoFileTools(deps: RepoFileToolDeps): Tool[] {
  return [actionTool({ name: "repo_file", title: "Repository file", annotations: READS_HOST, inputSchema: INPUT_SCHEMA, description: DESCRIPTION }, (args) => readRepoFile(deps, args))];
}

/** `repo_file(repo, path, ref?, lines?, detail?)`, as `args` gives it: one path read through the board `deps` names. */
async function readRepoFile(deps: RepoFileToolDeps, args: Args): Promise<ToolAnswer> {
  const range = rangeOf(optionalText(args, "lines"));
  const ref = optionalText(args, "ref")?.trim() ?? "";
  const query = new URLSearchParams({ repo: textArg(args, "repo").trim(), path: pathArg(args), ...(ref === "" ? {} : { ref }) });
  const read = (await deps.board.read(`/api/repo-file?${query.toString()}`)) as RepoPathRead;
  return answerOf(read, { range, detail: wantsDetail(args) });
}

/** The `path` of `args`, trimmed, "" for the root. THROWS when it is not a string. */
function pathArg(args: Args): string {
  const { path } = args;
  if (typeof path !== "string") throw new Error("path must be a path in the repository, such as docs/human-waits.md, or \"\" for its root");
  return path.trim();
}

/** The range `lines` names, or null when it is not given. THROWS a sentence for one that is not "a-b", "a-" or "a" with 1 ≤ a ≤ b. PURE. */
export function rangeOf(lines: string | undefined): LineRange | null {
  if (lines === undefined || lines.trim() === "") return null;
  const match = LINES.exec(lines.trim());
  const range = match === null ? null : { first: Number(match[1]), last: lastOf(match) };
  if (range === null || !isOrdered(range)) throw new Error(`lines must be "a-b", "a-" or "a", counted from 1 with a no greater than b, such as "10-20", not ${JSON.stringify(lines.slice(0, 40))}`);
  return range;
}

/** The last line a `match` of {@link LINES} names: its first when it names one line, null for "to the end". PURE. */
function lastOf(match: RegExpExecArray): number | null {
  if (match[2] === undefined) return Number(match[1]);
  return match[2] === "" ? null : Number(match[2]);
}

/** Whether a range's `first` line is line 1 or later and its `last` (null for the end) is no earlier than its first. PURE. */
const isOrdered = ({ first, last }: LineRange): boolean => first >= 1 && (last === null || last >= first);

/** The answer to one `read`, as `ask` asks it. PURE. */
export function answerOf(read: RepoPathRead, ask: AnswerAsk): ToolAnswer {
  switch (read.kind) {
    case "file": return fileAnswer(read, ask.range);
    case "directory": return directoryAnswer(read, ask);
    case "binary": return { text: `${whereOf(read)} (${short(read.sha)}) is ${read.size} bytes that are not text: repo_file answers only a text file's lines` };
    case "too-large": return { text: `${whereOf(read)} (${short(read.sha)}) is ${read.size} bytes, over the ${REPO_FILE_MAX_BYTES} bytes repo_file reads: it cannot be read through repo_file` };
    case "missing": return { text: `the code host has no ${whereOf(read)}`, isError: true };
  }
}

/** A folder's answer to `read`, as `ask` asks it: refused with a range, its listing as JSON with `detail`, else one line per entry within the concise cap. PURE. */
function directoryAnswer(read: Extract<RepoPathRead, { kind: "directory" }>, ask: AnswerAsk): ToolAnswer {
  if (ask.range !== null) return { text: `refused: lines reads a file's lines, and ${whereOf(read)} is a folder: call again without lines`, isError: true };
  if (ask.detail) return { text: detailText(read, ENTRIES, "repo_file without detail: true") };
  return { text: fitLines(`${whereOf(read)}: ${read.entries.length} entries`, read.entries.map(entryLine), CONCISE_BYTES) };
}

/** The listing's line for `entry`: `dir  name/`, `file name (size)`, `link name` or `sub  name`. PURE. */
function entryLine(entry: RepoPathEntry): string {
  switch (entry.type) {
    case "dir": return `dir  ${entry.name}/`;
    case "file": return `file ${entry.name} (${entry.size} bytes)`;
    case "symlink": return `link ${entry.name}`;
    case "submodule": return `sub  ${entry.name}`;
  }
}

/** A file's answer to `read`: refused when `range` starts past its end, a line saying so when it is empty, else its picked lines. PURE. */
function fileAnswer(read: FileRead, range: LineRange | null): ToolAnswer {
  const lines = linesOf(read.text);
  if (lines.length === 0) return { text: `${whereOf(read)} (${short(read.sha)}): empty, ${read.size} bytes` };
  const first = range?.first ?? 1;
  if (first > lines.length) return { text: `refused: ${whereOf(read)} has ${lines.length} lines, so lines ${first}- is past its end`, isError: true };
  const last = Math.min(range?.last ?? lines.length, lines.length);
  return { text: pickedText(read, { lines, first, last, toEnd: last === lines.length }) };
}

/** The lines of `text`: a final newline ends the last line and opens none. PURE. */
function linesOf(text: string): string[] {
  const lines = text === "" ? [] : text.split("\n");
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}

/**
 * The `picked` lines of `read`, verbatim under a head line, cut by whole lines to {@link DETAIL_BYTES}, with a closing line naming the lines left out and the `lines` that reads them. A first line too long for one answer is named,
 * never cut. PURE.
 */
function pickedText(read: FileRead, picked: Picked): string {
  const wanted = picked.lines.slice(picked.first - 1, picked.last);
  const shown = wanted.slice(0, fittingCount(wanted, DETAIL_BYTES - frameBytes(read, picked)));
  if (shown.length === 0) return overlongText(read, picked);
  const end = picked.first + shown.length - 1;
  return [headOf(read, picked, end), ...shown, ...restOf(picked, end)].join("\n");
}

/** The head line of `read`'s `picked` lines when they are shown up to line `end`. PURE. */
const headOf = (read: FileRead, picked: Picked, end: number): string => `${whereOf(read)} (${short(read.sha)}): lines ${picked.first}-${end} of ${picked.lines.length}, ${read.size} bytes`;

/** The closing line of `picked` lines shown up to line `end`: the lines left out and the `lines` that reads them, or none when none are. PURE. */
const restOf = (picked: Picked, end: number): string[] => (end >= picked.last ? [] : [`lines ${end + 1}-${picked.last} not shown: call again with lines: "${end + 1}-${picked.toEnd ? "" : picked.last}"`]);

/**
 * The most bytes the head line and the closing line of `read`'s `picked` lines take, with their newlines: each written with the last picked line's number, the longest number either can hold, so the lines' share is never
 * overdrawn. PURE.
 */
const frameBytes = (read: FileRead, picked: Picked): number => bytesOf(headOf(read, picked, picked.last)) + bytesOf(restOf(picked, picked.last - 1).join("")) + 2;

/** The answer when the first of the `picked` lines of `read` is longer than one answer holds: the line named with its size, never cut, and the `lines` that reads the lines after it. PURE. */
function overlongText(read: FileRead, picked: Picked): string {
  const { first, lines } = picked;
  const head = `${whereOf(read)} (${short(read.sha)}): line ${first} of ${lines.length} is ${bytesOf(lines[first - 1])} bytes, more than the ${DETAIL_BYTES} bytes one answer holds, so it is not shown: repo_file answers whole lines only`;
  return [head, ...restOf(picked, first)].join("\n");
}

/** How many of the first `lines`, each with its newline, fit in `limit` bytes. PURE. */
function fittingCount(lines: readonly string[], limit: number): number {
  let used = 0;
  for (const [index, line] of lines.entries()) {
    used += bytesOf(line) + 1;
    if (used > limit) return index;
  }
  return lines.length;
}
