// @ts-check
// module: `agent-org mcp`'s board_log (A11-478) -- the board's own log lines, the instance's and the watchdog's, without journalctl
//
// WHY THE BOARD DOES WHAT IT DOES. On 2026-12-04 why nothing started (`fill: 4 queued, and the host's load is past its 16 cores`) and the watchdog's restart were only in the user journal, read over ssh. `board_log` reads
// them through the board's `GET /api/board-log` (`board-log-route.ts`): the board reads its own journal, and this server reads nothing of the host. CONCISE BY DEFAULT: a head line, then one line per log line,
// newest last, within 2 KB, the oldest dropped first; `detail: true` answers the lines as JSON within 200 KB. READ ONLY, and a run never reaches it: the hook refuses this server's tools and the route.
import { isLogKind, LOG_KINDS, type LogKind } from "../ticket-mode/board-log-kinds.ts";
import type { BoardLogLine, BoardLogRead } from "../ticket-mode/board-log.ts";
import { type Args, DETAIL_SCHEMA, objectSchema, optionalText, timeArg, timeSchema, wantsDetail } from "./args.ts";
import { readBoardLog } from "./board-reads.ts";
import { CONCISE_BYTES, detailText, fitLines, oneLine, type TrimmableList } from "./cap.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";
import { type ReadDeps, readTool } from "./read-tools.ts";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** The most characters of one log line the concise answer shows. */
const LINE_CHARS = 200;

/** What an empty `fill` read adds: the board says a fill reason only when it changes, so a reason held for over the window has no line in it. */
const FILL_SAID_ONCE = "the board says a fill reason only when it changes (saidWhyIdle): board_status's Holding line says the reason now";

/** How a time is said: `HH:MMZ`, or `MM-DD HH:MMZ` for a window over a day, so lines of two days are told apart; `no time` for a line whose log has none. */
type TimeWords = (at: number | null) => string;

const clockOf = (at: number): string => `${new Date(at).toISOString().slice(11, 16)}Z`;
const clock: TimeWords = (at) => (at === null ? "no time" : clockOf(at));
const datedClock: TimeWords = (at) => (at === null ? "no time" : `${new Date(at).toISOString().slice(5, 10)} ${clockOf(at)}`);

/** One log line as the concise answer says it: its time in `timeWords`, unit and text, cut to {@link LINE_CHARS}. PURE. */
const lineWords = (line: BoardLogLine, timeWords: TimeWords): string => `${timeWords(line.at)} [${line.unit}] ${oneLine(line.text, LINE_CHARS)}`;

const LOG_LINES: TrimmableList = { path: ["lines"], drop: "front", get: () => "board_log with a later since, or with a kind" };

/** The log tool, over `deps`. */
export function logTools(deps: ReadDeps): Tool[] {
  return [
    readTool(deps, { name: "board_log", title: "Board log", inputSchema: objectSchema({ since: timeSchema("only lines after this; 1h when not given, and at most 7 days back"),
      kind: { type: "string", enum: [...LOG_KINDS], description: "only lines of this kind: fill (why the board starts nothing), watchdog, reviewer, start (a run started), error or operator (what the operator run routed, did and refused, A11-555); every line when not given" },
      detail: DETAIL_SCHEMA }),
    description: "The board's own log lines, the instance's and the watchdog's, newest last: why fill starts nothing, the watchdog's restarts, reviewers, run starts and errors, as the user journal holds them, without ssh or journalctl. "
      + "Concise by default; detail: true answers the lines as JSON." }, boardLog),
  ];
}

/** `board_log(since?, kind?, detail?)`: the board's own log lines since `since` (an hour when not given), of `kind` when named, newest last. */
async function boardLog(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const now = deps.now();
  const since = timeArg(args, "since", now) ?? now - HOUR_MS;
  const kind = kindArg(args);
  const read = await readBoardLog(deps.board, since, kind);
  if (wantsDetail(args)) return { text: detailText({ since: new Date(since).toISOString(), kind: kind ?? null, ...read }, [LOG_LINES], "board_log without detail: true") };
  return { text: conciseLog(read, kind, since, now) };
}

/** `args.kind` as a log kind, or undefined when not given. THROWS a sentence naming the kinds for anything else. PURE. */
function kindArg(args: Args): LogKind | undefined {
  const kind = optionalText(args, "kind");
  if (kind === undefined || isLogKind(kind)) return kind;
  throw new Error(`kind must be one of ${LOG_KINDS.join(", ")}`);
}

/** The concise answer: the head, then the lines newest last within 2 KB, the oldest dropped first; an empty `fill` read says why it may be empty. PURE. */
export function conciseLog(read: BoardLogRead, kind: LogKind | undefined, since: number, now: number): string {
  const head = headLine(read, kind, since);
  if (read.lines.length === 0) return `${head}${kind === "fill" ? `: ${FILL_SAID_ONCE}` : ""}.`;
  const timeWords = now - since > DAY_MS ? datedClock : clock;
  return fitLines(`${head}:`, read.lines.map((line) => lineWords(line, timeWords)), CONCISE_BYTES, { fromEnd: true });
}

/** The head line: how many lines of what since when, and what was read; with what has no time and where the read stopped short, when either is so. PURE. */
function headLine(read: BoardLogRead, kind: LogKind | undefined, since: number): string {
  const what = kind === undefined ? "" : ` ${kind}`;
  const sinceWords = `${new Date(since).toISOString().slice(0, 16)}Z`;
  const notes = [
    ...(read.unknownTimes === 0 ? [] : [`${read.unknownTimes} ${read.unknownTimes === 1 ? "has" : "have"} no time (the instance's log file carries none), so since is not applied to them`]),
    ...(read.cut === null ? [] : [`the read stopped at the newest ${read.cut.limit} lines${read.cut.reachesBackTo === null ? "" : `, reaching back to ${datedClock(read.cut.reachesBackTo)}`}: a later since reads a window it covers`]),
  ];
  const count = read.lines.length;
  const head = count === 0 ? `No${what} line since ${sinceWords} (${read.source})` : `${count}${what} line${count === 1 ? "" : "s"} since ${sinceWords} (${read.source}), newest last`;
  return [head, ...notes].join("; ");
}
