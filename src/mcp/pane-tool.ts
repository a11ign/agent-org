// @ts-check
// module: `agent-org mcp`'s pane (A11-479) -- the end of a run's terminal, with its status and the prompt it shows, read only
//
// WHAT A RUN IS STOPPED ON. On 2026-12-04 the only way to see that A11-467 and A11-468 sat on Claude Code's folder-trust prompt was `herdr pane read` over ssh. `pane` reads the board's `GET /api/pane` (`pane-route.ts`):
// the board reads the pane and redacts it with the instance's leak patterns, and this server reads nothing of the host. CONCISE BY DEFAULT: a head line with the run's status (`runStatus`, the page's word), the prompt the
// pane shows and what was redacted, then the pane's lines newest last within 2 KB, the oldest dropped first; `detail: true` answers the read as JSON within 200 KB. READ ONLY: no tool here or anywhere types into a pane or
// answers a prompt, which stays with a person, and a run never reaches it: the hook refuses this server's tools and the route.
import { runStatus } from "../ticket-mode/board-view/pull-status-and-notes.ts";
import { DEFAULT_PANE_LINES, MAX_PANE_LINES } from "../ticket-mode/pane-lines.ts";
import type { PaneRead } from "../ticket-mode/pane-route.ts";
import { type Args, DETAIL_SCHEMA, KEY_SCHEMA, keyArg, objectSchema, optionalPositive, wantsDetail } from "./args.ts";
import { entryOf, type QueueRead, readPane, readQueue } from "./board-reads.ts";
import { CONCISE_BYTES, detailText, fitLines, type TrimmableList } from "./cap.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";
import { type ReadDeps, readTool } from "./read-tools.ts";

/** The most characters of one pane line the concise answer shows. */
const LINE_CHARS = 240;

/** Where the pane is, in words. PURE. */
const placeWords = (read: PaneRead): string =>
  (read.workspace === null ? "no workspace" : `pane ${read.pane ?? "unknown"} in workspace ${read.workspace}`);

/** The pane tool, over `deps`. */
export function paneTools(deps: ReadDeps): Tool[] {
  return [
    readTool(deps, { name: "pane", title: "Pane", inputSchema: objectSchema({ key: KEY_SCHEMA,
      lines: { type: "integer", minimum: 1, maximum: MAX_PANE_LINES, description: `how many of the pane's last lines to read; ${DEFAULT_PANE_LINES} when not given` },
      detail: DETAIL_SCHEMA }, ["key"]),
    description: "The end of a run's terminal pane, newest last, with the run's status and any prompt it shows (a safety prompt, Claude Code's folder-trust prompt or another dialog), as the board reads it through herdr, "
      + "with matches of the instance's leak patterns redacted. Read only: no tool answers a prompt or types into a pane; a person answers it in the run's terminal. "
      + "Concise by default; detail: true answers the read as JSON, its lines under textLines." }, pane),
  ];
}

/** `pane(key, lines?, detail?)`: the last lines of the terminal of `key`'s run, with its status and the prompt it shows. */
async function pane(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const lines = linesArg(args);
  const [read, queue] = await Promise.all([readPane(deps.board, key, lines), readQueue(deps.board)]);
  const status = statusOf(read, queue);
  if (!wantsDetail(args)) return { text: concisePane(read, status) };
  const { text, ...rest } = read;
  const textLines: TrimmableList = { path: ["textLines"], drop: "front", get: () => `pane with key: "${key}" and fewer lines` };
  return { text: detailText({ ...rest, status, textLines: text === null ? null : paneLines(text) }, [textLines], `pane with key: "${key}" without detail: true`) };
}

/** `args.lines` as a line count from 1 to {@link MAX_PANE_LINES}, {@link DEFAULT_PANE_LINES} when not given. THROWS a sentence naming the range for anything else. PURE. */
function linesArg(args: Args): number {
  const lines = optionalPositive(args, "lines") ?? DEFAULT_PANE_LINES;
  if (lines > MAX_PANE_LINES) throw new Error(`lines must be a whole number from 1 to ${MAX_PANE_LINES}`);
  return lines;
}

/** The run's status as the page says it, or its phase when the queue no longer lists it. PURE. */
function statusOf(read: PaneRead, queue: QueueRead): string {
  const entry = entryOf(queue, read.key);
  return entry === undefined ? read.phase : runStatus(entry, queue.entries);
}

/** The pane's lines, with the blank ones it ends on dropped. PURE. */
function paneLines(text: string | null): string[] {
  if (text === null) return [];
  const lines = text.split("\n");
  while (lines.length > 0 && lines.at(-1)?.trim() === "") lines.pop();
  return lines;
}

/** The concise answer: the head and its notes, then the pane's lines newest last within 2 KB, the oldest dropped first; a run with no pane says why. PURE. */
export function concisePane(read: PaneRead, status: string): string {
  const lines = paneLines(read.text);
  const head = headLine(read, status, lines.length);
  if (read.text === null) return `${head}: ${read.why ?? "the board has no pane for it"}.`;
  const shown = lines.map((line) => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS - 1)}…` : line));
  return fitLines([`${head}:`, ...noteLines(read)].join("\n"), shown, CONCISE_BYTES, { fromEnd: true });
}

/** The lines that follow the head: the prompt the pane shows, and what was redacted, each when there is one. PURE. */
function noteLines(read: PaneRead): string[] {
  const prompt = read.prompt === null ? [] : [`Prompt (${read.prompt.kind}): ${read.prompt.firstLine}. No tool answers it: a person does, in the run's terminal.`];
  const total = read.redactions.reduce((sum, { count }) => sum + count, 0);
  const redacted = total === 0 ? [] : [`${total} redacted (${read.redactions.map(({ name }) => name).join(", ")})`];
  return [...prompt, ...redacted];
}

/** The head line: the key, its status, its pane, how many lines and when they were read. PURE. */
function headLine(read: PaneRead, status: string, count: number): string {
  const at = `${new Date(read.readAt).toISOString().slice(11, 19)}Z`;
  return `${read.key}: ${status}, ${placeWords(read)}; ${count === 0 ? "no line" : `last ${count} line${count === 1 ? "" : "s"}, newest last`}, read at ${at}`;
}
