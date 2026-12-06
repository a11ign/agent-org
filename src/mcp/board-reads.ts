// @ts-check
// module: what `agent-org mcp` reads of the board's answers (A11-467) -- the fields of each route's JSON the tools use, typed by the board's own types
//
// The routes answer the board's own views (`queue-view.ts`, `health-route.ts`, `session-asks.ts`, `read-routes.ts`, `board-log-route.ts`, `host-route.ts`, `pane-route.ts`); these are the parts of them a tool reads. A field an older instance does not send is optional here,
// so a tool says less of an older board rather than fails on it.
import type { BoardClient } from "./board-client.ts";
import type { IdleFillFigure } from "../ticket-mode/board-view/idle-fill-text.ts";
import type { ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import type { LiveRun } from "../ticket-mode/queue/live-runs.ts";
import type { LogKind } from "../ticket-mode/board-log-kinds.ts";
import type { BoardLogRead } from "../ticket-mode/board-log.ts";
import type { HostRead } from "../ticket-mode/host-route.ts";
import type { PaneRead } from "../ticket-mode/pane-route.ts";
import type { HealthFigures } from "../ticket-mode/health-figures.ts";
import type { RunEvent } from "../ticket-mode/queue/run-log.ts";
import type { SessionAsk } from "../ticket-mode/session-asks.ts";
import type { BoardSignalsView } from "../ticket-mode/board-signals/route.ts";
import type { WatchdogView } from "../ticket-mode/watchdog-record.ts";

/**
 * What `GET /api/queue` answers that the tools read: the runs as the list sends them, whether the queue is paused, its cap, why runs are held (`tickets.preflight`), and the version; and every live run by the board's own
 * rule, writer and publish runs among them (`live`, A11-504), which an older board does not send.
 */
export type QueueRead = Readonly<{
  entries: readonly ViewEntry[];
  live?: readonly LiveRun[];
  paused?: boolean;
  max: number;
  held?: unknown;
  update?: Readonly<{ version: string | null }>;
  /** The idle fill's count of the day beside its cap, or whether it is off (A11-559): absent from a board older than it, and from one whose ledger cannot be read. */
  idleFill?: IdleFillFigure;
}>;

/** What `GET /api/queue/<key>` answers: the run in full and its log, oldest event first. */
export type EntryRead = Readonly<{ entry: ViewEntry & Readonly<{ ticket: Readonly<{ title?: string }> }>; runLog: readonly RunEvent[] }>;

/** What `GET /api/health` answers that the tools read: the rolling figures and the watchdog's record, each null when the board has none yet. */
export type HealthRead = Readonly<{ figures?: HealthFigures | null; watchdog?: WatchdogView | null }>;

/** What `GET /api/config` answers that the tools read: the saved choice and the version. */
export type ConfigRead = Readonly<{ choice: Readonly<{ model: string; effort: string }>; version?: string | null; max?: number }>;

/** What `GET /api/session-asks` answers. */
export type AsksRead = Readonly<{ at: number; asks: readonly SessionAsk[] }>;

/** A ticket as `GET /api/search` answers it: the parts the search tool shows and filters by. */
export type FoundTicket = Readonly<{ key: string; title: string; status: string; statusType?: string; project: string | null; assignee?: Readonly<{ name: string }> | null; url?: string; taken?: string }>;

export const readQueue = async (board: BoardClient): Promise<QueueRead> => (await board.read("/api/queue")) as QueueRead;
export const readEntry = async (board: BoardClient, key: string): Promise<EntryRead> => (await board.read(`/api/queue/${encodeURIComponent(key)}`)) as EntryRead;
export const readHealth = async (board: BoardClient): Promise<HealthRead> => (await board.read("/api/health")) as HealthRead;
export const readConfig = async (board: BoardClient): Promise<ConfigRead> => (await board.read("/api/config")) as ConfigRead;
export const readAsks = async (board: BoardClient): Promise<AsksRead> => (await board.read("/api/session-asks")) as AsksRead;
/** The signals the reads of `board`'s own found (A11-533): a tracker near its issue limit, a workflow whose runs never start. */
export const readBoardSignals = async (board: BoardClient): Promise<BoardSignalsView> => (await board.read("/api/board-signals")) as BoardSignalsView;
/** The board's search of `query`: open tickets only, or with `closed` (A11-476) completed, canceled and duplicate ones too. */
export const readSearch = async (board: BoardClient, query: string, options: Readonly<{ closed?: boolean }> = {}): Promise<readonly FoundTicket[]> =>
  (await board.read(`/api/search?q=${encodeURIComponent(query)}${options.closed === true ? "&closed=1" : ""}`)) as readonly FoundTicket[];

/** The board's own log lines after `sinceMs`, of `kind` when one is named (A11-478). */
export const readBoardLog = async (board: BoardClient, sinceMs: number, kind: LogKind | undefined): Promise<BoardLogRead> =>
  (await board.read(`/api/board-log?since=${sinceMs}${kind === undefined ? "" : `&kind=${kind}`}`)) as BoardLogRead;
/** The host's load, cores, services and last update (A11-478). */
export const readHost = async (board: BoardClient): Promise<HostRead> => (await board.read("/api/host")) as HostRead;
/** The last `lines` lines of the terminal of `key`'s run, redacted, with the prompt it shows (A11-479). */
export const readPane = async (board: BoardClient, key: string, lines: number): Promise<PaneRead> =>
  (await board.read(`/api/pane?key=${encodeURIComponent(key)}&lines=${lines}`)) as PaneRead;

/** The run of `key` in a queue read, or undefined. PURE. */
export const entryOf = (queue: QueueRead, key: string): ViewEntry | undefined => queue.entries.find((entry) => entry.ticket.key === key);

/** The runs that hold a slot or are taking one: starting or running. PURE. */
export const liveRuns = (queue: QueueRead): readonly ViewEntry[] => queue.entries.filter(({ phase }) => phase === "starting" || phase === "running");
