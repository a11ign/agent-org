// @ts-check
// module: `agent-org mcp`'s read tools (A11-467): board_status, needs_attention, ticket, search_tickets and run_log (board_log is `log-tools.ts`'s)
//
// CONCISE BY DEFAULT. Each answers a few lines of at most 2 KB (`cap.ts`), the lines an agent acts on; `detail: true` answers the full record the routes gave as JSON of at most 200 KB, trimmed to fit
// by whole items with an `omitted` note that says how to read the rest (A11-474). `board_status`'s detail leaves the finished runs out unless `finished: true` asks for a page of them. A board that does not answer is an answer to
// `board_status` ("not answering: <why>"), since whether the board is up is the question it is for; every other tool is refused with the reason.
import { currentStepOf } from "../ticket-mode/board-view/plan-steps.ts";
import { idleFillText } from "../ticket-mode/board-view/idle-fill-text.ts";
import { pullLabel } from "../ticket-mode/board-view/pull-label.ts";
import { runStatus, waitNote } from "../ticket-mode/board-view/pull-status-and-notes.ts";
import { reasonOf } from "../ticket-mode/board-view/run-reason.ts";
import { type PullHead, pullsOf, type ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import type { RunFigures } from "../ticket-mode/health-figures.ts";
import type { RunEvent } from "../ticket-mode/queue/run-log.ts";
import { type Args, DETAIL_SCHEMA, KEY_SCHEMA, keyArg, objectSchema, optionalFlag, optionalPositive, optionalText, textArg, timeArg, timeSchema, wantsDetail } from "./args.ts";
import { type BoardClient, BoardRefusal, failureText } from "./board-client.ts";
import type { HostRead } from "../ticket-mode/host-route.ts";
import { type ConfigRead, entryOf, type EntryRead, type FoundTicket, type HealthRead, liveRuns, type QueueRead, readAsks, readBoardSignals, readConfig, readEntry, readHealth, readHost, readQueue, readSearch } from "./board-reads.ts";
import { agoWords, CONCISE_BYTES, detailText, FINISHED_PAGE, fitLines, oneLine, type TrimmableList } from "./cap.ts";
import { hostLines } from "./host-lines.ts";
import { attentionItems, type AttentionItem } from "./needs-attention.ts";
import { answerOrRefusal, type Tool, type ToolAnswer } from "./protocol.ts";
import { conciseTicketText, detailTicketText, noRunLines, readTicketText } from "./ticket-text.ts";

/** What the read tools need: the board, and the clock their "ago" and "since" are read against. */
export type ReadDeps = Readonly<{ board: BoardClient; now: () => number }>;

export const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const MINUTE_MS = 60_000;
const LOG_TAIL = 10;

/** The longest `board_status` waits for the host's health (A11-478): the board thread answers `/api/host`, and a status must not wait on a busy board thread for the queue it already has. */
export const HOST_READ_MS = 5_000;

/** What a queued run's line says while the board holds every queued run on purpose: the reason itself is printed once, on the Holding line (A11-473). */
const HELD_BY_BOARD = "held by the board (see Holding)";

/** What `board_status` read: the queue, and each other read or null with why it failed. */
type StatusReads = Readonly<{ queue: QueueRead; config: ConfigRead | null; health: HealthRead | null; healthFailure: string | null; host: HostRead | null; hostFailure: string | null }>;

/** Which finished runs a `board_status` detail lists: none, or one page of them. */
type FinishedAsk = Readonly<{ finished: boolean; page: number }>;

const isFinished = (entry: ViewEntry): boolean => entry.phase === "finished";

/** Two times in ascending order, an unknown time first; never NaN. PURE. */
const ascending = (one: number | undefined, two: number | undefined): number => Math.sign((one ?? -Infinity) - (two ?? -Infinity)) || 0;

/** Newest finished first; a run with no finish time last. PURE. */
const newestFinishedFirst = (first: ViewEntry, second: ViewEntry): number => ascending(second.finishedAt, first.finishedAt);

/** Which runs a too-large detail drops first: finished, then queued, then the runs that are starting or running. PURE. */
const dropRank = (entry: ViewEntry): number => (isFinished(entry) ? 0 : entry.phase === "queued" ? 1 : 2);

/** The order a too-large `board_status` detail drops its runs in: finished runs, oldest finished first; then queued runs, oldest queued first; live runs last. PURE. */
function dropFirst(first: unknown, second: unknown): number {
  const [one, two] = [first as ViewEntry, second as ViewEntry];
  const rank = dropRank(one) - dropRank(two);
  if (rank !== 0) return rank;
  return isFinished(one) ? ascending(one.finishedAt, two.finishedAt) : ascending(one.queuedAt ?? one.startedAt, two.queuedAt ?? two.startedAt);
}

const BOARD_RUNS: TrimmableList = {
  path: ["queue", "entries"], drop: dropFirst, keyOf: (entry) => (entry as ViewEntry).ticket.key,
  get: () => "ticket with each key under keys",
};

/** One item as a line: kind, ticket, reason, how long, and what acts on it. PURE. */
const itemLine = (item: AttentionItem, now: number): string =>
  `- [${item.kind}] ${item.key ?? "board"}: ${oneLine(item.reason, 220)}${item.since === null ? "" : ` (${agoWords(item.since, now)})`} -> ${item.act}`;

const ATTENTION_ITEMS: TrimmableList = {
  path: ["items"], drop: "back", keyOf: (item) => (item as AttentionItem).key ?? undefined, get: () => "ticket with each key under keys; an item with no key is about the board itself, which board_status reads",
};

const FOUND_TICKETS: TrimmableList = { path: [], drop: "back", get: () => "search_tickets with a narrower query, or with the state, project or assignee filters" };

/** The state `search_tickets` is asked with that keeps every ticket, closed ones included (A11-476). */
const ANY_STATE = "any";

/** The read tools, over `deps`. */
export function readTools(deps: ReadDeps): Tool[] {
  return [
    readTool(deps, { name: "board_status", title: "Board status", inputSchema: objectSchema({ detail: DETAIL_SCHEMA,
      finished: { type: "boolean", description: `with detail: true, also list finished runs, ${FINISHED_PAGE} a page, newest finished first; the detail leaves them out otherwise and counts them under finishedRuns` },
      page: { type: "integer", minimum: 1, description: "with finished: true, which page of finished runs; 1 when not given" } }),
      description: "Whether the agent-org board is up, its version, slots used and free, whether it is paused, running and queued counts, why the board holds every queued run on purpose when it does, and why each queued ticket is not starting, the last hour's failed outside calls, loop holds and watchdog restarts, when a run last started, "
        + "and the host: its load against its cores, each agent-org service's state, the deployed version against the newest release, and when auto-update last ran." }, boardStatus),
    readTool(deps, { name: "needs_attention", title: "Needs attention", inputSchema: objectSchema({ detail: DETAIL_SCHEMA }),
      description: "Everything on the board to act on, most urgent first: session asks, Needs-you cards, crashed runs and the tickets they hold, approved pull requests stuck out of the merge queue (green and unqueued, armed and BLOCKED, or not armed, for more than 20 minutes), a board that starts nothing it could, a board that holds every queued run on purpose for longer than the watchdog's no-start window, a queue held behind a run waiting on a person, a tracker near or at its issue limit, a workflow whose runs never start, an open pull request no ticket holds that a review or a red check has blocked for more than 20 minutes, a pull request approved at an older commit whose head no reviewer has started on, for more than 20 minutes, any run or open pull request with no new event for longer than its stall timeout (3 h by default), a ticket the board or a worker would file that a guard rail holds, and open pull requests that conflict or are red. Each item names the tool that acts on it." }, needsAttention),
    readTool(deps, { name: "ticket", title: "Ticket", inputSchema: objectSchema({ key: KEY_SCHEMA,
      text: { type: "boolean", description: "also the ticket's own text, read from the tracker through the board: its Decisions sections, the rest of its description cut to fit, and its newest 3 comments" },
      detail: DETAIL_SCHEMA }, ["key"]),
      description: "One run on the board: its phase, status, outcome, plan step, card line, blockers, each pull request with its state, review and checks, and the last 10 run-log events. A ticket with no run on the board is "
        + "read from the tracker instead: its title, state and address. text: true adds the ticket's Decisions, description and newest comments (the run-log tail then left out); detail: true gives the whole "
        + "description and every comment as JSON." }, ticket),
    readTool(deps, { name: "search_tickets", title: "Search tickets", inputSchema: objectSchema({ query: { type: "string", description: "words to search the tracker's tickets for" },
      state: { type: "string", description: "\"any\" to include closed tickets (completed, canceled, duplicate) in every state; another value, such as \"Done\", includes closed tickets and keeps those whose state contains it; left out, open tickets only" },
      project: { type: "string", description: "keep tickets whose project contains this" },
      assignee: { type: "string", description: "keep tickets whose assignee's name contains this" }, detail: DETAIL_SCHEMA }, ["query"]),
      description: "Search the workspace's tickets through the board (the board's /api/search): open ones only, unless state is given (state: \"any\" includes closed ones, to check whether work was already done). Answers each ticket's state and whether it has a run on the board. "
        + "With detail: true the answer is the list of tickets, or `{ items, omitted }` when it is trimmed to fit." }, searchTickets),
    readTool(deps, { name: "run_log", title: "Run log", inputSchema: objectSchema({ key: KEY_SCHEMA, since: timeSchema("only events after this"), until: timeSchema("only events at or before this"), detail: DETAIL_SCHEMA }, ["key"]),
      description: "A run's log on the board, newest last, after `since` and up to `until` when they are given. With detail: true the answer is the list of events, or `{ items, omitted }` when it is trimmed to fit, oldest dropped first." }, runLog),
  ];
}

/** A read-only tool whose every failure is the board's own sentence, answered as a refusal. */
export function readTool(deps: ReadDeps, spec: Omit<Tool, "call" | "annotations">, run: (deps: ReadDeps, args: Args) => Promise<ToolAnswer>): Tool {
  return { ...spec, annotations: READ_ONLY, call: (args) => answerOrRefusal(() => run(deps, args)) };
}

/** `run_log(key, since?, until?)`: the run's log after `since` and up to `until`, newest last. */
async function runLog(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const since = timeArg(args, "since", deps.now());
  const until = timeArg(args, "until", deps.now());
  const read = await readEntry(deps.board, key);
  const events = read.runLog.filter(({ at }) => (since === undefined || at > since) && (until === undefined || at <= until));
  if (wantsDetail(args)) return { text: detailText(events, [runLogList(key, [])], "run_log with a later since or an earlier until") };
  const head = `${key}: ${events.length} event${events.length === 1 ? "" : "s"}${windowWords(since, until)}, newest last:`;
  return { text: fitLines(head, events.map(eventLine), CONCISE_BYTES, { fromEnd: true }) };
}

/** The trimmable run log at `path` of a run's record: oldest first, read again by `run_log` up to the newest event dropped. */
function runLogList(key: string, path: readonly string[]): TrimmableList {
  const newest = (dropped: readonly unknown[]): number => dropped.reduce<number>((latest, event) => Math.max(latest, Number((event as RunEvent).at)) || latest, -Infinity);
  return {
    path, drop: "front",
    get: (dropped) => {
      const until = newest(dropped);
      return Number.isFinite(until) ? `run_log with key: "${key}", detail: true and until: "${new Date(until).toISOString()}"` : `run_log with key: "${key}" and an earlier since`;
    },
  };
}

/** A log event as one line: its time, kind and its other fields. PURE. */
function eventLine(event: RunEvent): string {
  const { at, kind, ...rest } = event as RunEvent & Readonly<Record<string, unknown>>;
  const fields = Object.entries(rest).filter(([, value]) => value !== null && value !== undefined).map(([name, value]) => `${name}=${typeof value === "string" ? value : JSON.stringify(value)}`);
  return oneLine(`${new Date(at).toISOString().slice(0, 16)}Z ${kind}${fields.length === 0 ? "" : ` ${fields.join(" ")}`}`, 160);
}

/** The log's words for the window it was read in, such as ` since 2026-12-04T14:59Z`. PURE. */
function windowWords(since: number | undefined, until: number | undefined): string {
  const at = (time: number): string => `${new Date(time).toISOString().slice(0, 16)}Z`;
  return `${since === undefined ? "" : ` since ${at(since)}`}${until === undefined ? "" : ` until ${at(until)}`}`;
}

/**
 * `search_tickets(query, filters?)`: the board's search, narrowed by the filters, with whether each ticket has a run on the board. With no state it reads open tickets only; `state: "any"` reads closed ones too and
 * keeps every state; any other state reads closed ones too and keeps the tickets in that state, so a closed state such as Done can be named (A11-476).
 */
async function searchTickets(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const query = textArg(args, "query");
  const state = optionalText(args, "state");
  const filters = { state: state?.trim().toLowerCase() === ANY_STATE ? undefined : state, project: optionalText(args, "project"), assignee: optionalText(args, "assignee") };
  const [found, queue] = await Promise.all([state === undefined ? readSearch(deps.board, query) : openThenClosed(deps.board, query), settled(readQueue(deps.board))]);
  const shown = found.filter((each) => matchesFilters(each, filters));
  if (wantsDetail(args)) return { text: detailText(shown, [FOUND_TICKETS], "search_tickets with a narrower query") };
  const onBoard = (key: string): string => {
    if (queue.value === null) return "board unread";
    const entry = entryOf(queue.value, key);
    return entry === undefined ? "not on the board" : `on the board: ${runStatus(entry, queue.value.entries)}`;
  };
  const head = `${shown.length} ticket${shown.length === 1 ? "" : "s"} match "${oneLine(query, 60)}"${shown.length < found.length ? ` (${found.length - shown.length} more filtered out)` : ""}:`;
  return { text: fitLines(head, shown.map((each) => `- ${each.key} [${each.status}] ${oneLine(each.title, 90)} (${each.taken ? `taken: ${each.taken}` : onBoard(each.key)})`)) };
}

/** A read that failed is null, with why, so one route down does not lose the rest of an answer. */
async function settled<T>(read: Promise<T>): Promise<Readonly<{ value: T | null; failure: string | null }>> {
  try {
    return { value: await read, failure: null };
  } catch (error) {
    return { value: null, failure: failureText(error) };
  }
}

/** Whether a found ticket passes the filters: each named filter matches, case ignored, as a part of the field. PURE. */
function matchesFilters(found: FoundTicket, filters: Readonly<{ state?: string; project?: string; assignee?: string }>): boolean {
  const has = (field: string | null | undefined, wanted: string | undefined) => wanted === undefined || (field ?? "").toLowerCase().includes(wanted.toLowerCase());
  return (has(found.status, filters.state) || has(found.statusType, filters.state)) && has(found.project, filters.project) && has(found.assignee?.name, filters.assignee);
}

/**
 * The open matches, then the closed search's matches that are not among them (A11-476). The closed search is a bounded first page that closed tickets can fill, so it alone could crowd out the open
 * tickets a named state such as Todo keeps: the open search is read too, as it always was.
 */
async function openThenClosed(board: ReadDeps["board"], query: string): Promise<readonly FoundTicket[]> {
  const [open, closed] = await Promise.all([readSearch(board, query), readSearch(board, query, { closed: true })]);
  const seen = new Set(open.map(({ key }) => key));
  return [...open, ...closed.filter(({ key }) => !seen.has(key))];
}

/**
 * `ticket(key, text?, detail?)` of `args`, read from the board of `deps`: one run as the board holds it, unchanged when there is one and no `text`. With `text: true`, or for a ticket with no run on the board, the
 * ticket's own text is read from the board's tracker route too (A11-507).
 */
async function ticket(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const withText = optionalFlag(args, "text") === true;
  const run = await runOrNone(deps.board, key);
  if (run !== null && !withText) return { text: wantsDetail(args) ? detailText(run, [runLogList(key, ["runLog"])], `ticket without detail, or run_log with key: "${key}"`) : ticketText(run, deps.now()) };
  const read = await readTicketText(deps.board, key);
  if (wantsDetail(args)) return { text: detailTicketText(run, read, runLogList(key, ["run", "runLog"])) };
  if (!withText) return { text: noRunLines(read).join("\n") };
  const head = run === null ? noRunLines(read) : runLines(run, deps.now());
  return { text: conciseTicketText({ head, read, now: deps.now() }) };
}

/** `key`'s run as `board` holds it, or null when it has none (its 404). THROWS every other refusal, and a board that does not answer. */
async function runOrNone(board: BoardClient, key: string): Promise<EntryRead | null> {
  try {
    return await readEntry(board, key);
  } catch (error) {
    if (error instanceof BoardRefusal && error.status === 404) return null;
    throw error;
  }
}

/** The concise `read` of one run, its card read at `now`: its lines, then the tail of its run log. PURE. */
function ticketText(read: EntryRead, now: number): string {
  const { runLog } = read;
  const head = [...runLines(read, now), `Run log (last ${Math.min(LOG_TAIL, runLog.length)} of ${runLog.length}):`];
  return fitLines(head.join("\n"), runLog.slice(-LOG_TAIL).map((event) => `  ${eventLine(event)}`), CONCISE_BYTES, { fromEnd: true });
}

/** The lines of a run's `entry` without its run log, its card read at `now`: title, phase and outcome, plan step, card, question, blockers and pull requests. PURE. */
function runLines({ entry }: EntryRead, now: number): string[] {
  const status = runStatus(entry, [entry]);
  const { line, question } = reasonOf(entry, now);
  const step = currentStepOf(entry);
  const outcome = entry.outcome === undefined ? "none yet" : `${entry.outcome.kind}${entry.outcome.reason ? `: ${oneLine(entry.outcome.reason, 200)}` : ""}`;
  const blockers = (entry.blockers ?? []).map(({ key, status: state }) => `${key} (${state})`);
  return [
    `${entry.ticket.key}: ${oneLine(String(entry.ticket.title ?? ""), 120)}`,
    `Phase: ${entry.phase}; status: ${status}; outcome: ${outcome}`,
    ...(step === null ? [] : [`Plan step: ${step}${entry.planSteps ? ` of ${entry.planSteps}` : ""}${(entry.steps ?? []).length > 0 ? ` (merged: ${(entry.steps ?? []).map(({ step: done }) => done).join(", ")})` : ""}`]),
    ...(line === null ? [] : [`Card: ${oneLine(line, 240)}`]),
    ...(question === null ? [] : [`Question: ${oneLine(question, 240)}`]),
    ...(blockers.length === 0 ? [] : [`Blockers: ${blockers.join(", ")}`]),
    ...(pullsOf(entry).length === 0 ? [] : ["Pull requests:", ...pullsOf(entry).map(({ url }) => pullLine(entry, url))]),
  ];
}

/** A pull request of a run as one line: its state, review and checks, and a conflict. PURE. */
function pullLine(entry: ViewEntry, url: string): string {
  const head = entry.pullHeads?.[url];
  const conflict = head?.conflict === undefined ? "" : `, conflicts with ${head.conflict.base ?? "its base"}`;
  return `  ${pullLabel(url)}: ${entry.pullStates?.[url] ?? "state unread"}, review ${head?.review ?? (head?.approved ? "approved" : "none")}, checks ${checksWords(head)}${conflict}`;
}

/** A pull request's required checks at its head as the last watch read them: unread, red, running or green. PURE. */
function checksWords(head: PullHead | undefined): string {
  if (head === undefined) return "unread";
  if ((head.red?.length ?? 0) > 0) return `red: ${head.red?.join(", ")}`;
  if ((head.pending?.length ?? 0) > 0) return `running: ${head.pending?.join(", ")}`;
  return "green";
}

/** `needs_attention`: the list of what to act on, most urgent first. */
async function needsAttention(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const [asks, queue, health, signals] = await Promise.all([readAsks(deps.board), readQueue(deps.board), settled(readHealth(deps.board)), settled(readBoardSignals(deps.board))]);
  const now = deps.now();
  const items = attentionItems({ asks: asks.asks, queue, health: health.value, signals: signals.value?.signals ?? null }, now);
  if (wantsDetail(args)) return { text: detailText({ items, healthFailure: health.failure, signalsFailure: signals.failure }, [ATTENTION_ITEMS], "needs_attention without detail") };
  const unread = unreadWords(health.failure, signals.failure);
  const head = items.length === 0 ? `Nothing needs attention${unread}.` : `${items.length} item${items.length === 1 ? "" : "s"} need${items.length === 1 ? "s" : ""} attention, most urgent first${unread}:`;
  return { text: fitLines(head, items.map((item) => itemLine(item, now))) };
}

/** What `needs_attention` could not check, given why the health read (`healthFailure`) and the signals read (`signalsFailure`) failed, each null when it did not: a clause per failed read, or nothing. PURE. */
function unreadWords(healthFailure: string | null, signalsFailure: string | null): string {
  const health = healthFailure === null ? "" : ` (board health unread, so a board that starts nothing is not checked: ${oneLine(healthFailure, 100)})`;
  const signals = signalsFailure === null ? "" : ` (board signals unread: ${oneLine(signalsFailure, 100)})`;
  return `${health}${signals}`;
}

/** `board_status`: whether the board is up, its version, slots, pause, runs and why each queued one waits, the last hour's failures, the last start, and the host's health (A11-478). */
async function boardStatus(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const ask = finishedAsk(args);
  const [queue, config, health, host] = await Promise.all([settled(readQueue(deps.board)), settled(readConfig(deps.board)), settled(readHealth(deps.board)), settled(within(readHost(deps.board), HOST_READ_MS))]);
  if (queue.value === null) return { text: `Board: not answering: ${queue.failure}` };
  if (wantsDetail(args)) {
    return { text: detailText({ ...queueDetail(queue.value, ask), config: config.value, health: health.value, host: host.value }, [BOARD_RUNS], "board_status without detail, or ticket with a run's key") };
  }
  return { text: statusText({ queue: queue.value, config: config.value, health: health.value, healthFailure: health.failure, host: host.value, hostFailure: host.failure }, deps.now()) };
}

/** `read`, or a failure that says the board thread did not answer within `ms`. */
function within<T>(read: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_done, fail) => { timer = setTimeout(() => fail(new Error(`no answer within ${ms / 1000} s: the board thread is busy`)), ms); });
  return Promise.race([read, late]).finally(() => clearTimeout(timer));
}

/** The concise status of a board that answered. PURE. */
function statusText(reads: StatusReads, now: number): string {
  const { queue, config, health, healthFailure } = reads;
  const live = liveRuns(queue).length;
  const queued = queue.entries.filter(({ phase }) => phase === "queued");
  const runs = health?.figures?.runs;
  const free = runs?.freeSlots ?? Math.max(0, queue.max - live);
  const since = runs?.sinceLastStartMs;
  const head = [
    `Board: active, version ${config?.version ?? queue.update?.version ?? "unknown"}, ${queue.paused === true ? "PAUSED" : "not paused"}`,
    `Slots: ${queue.max - free} of ${queue.max} used, ${free} free`,
    `Runs: ${live} running, ${queued.length} queued${runs === undefined ? "" : ` (${runs.startable} startable)`}`,
    ...holdingLines(runs),
    ...(queue.idleFill === undefined ? [] : [idleFillText(queue.idleFill)]),
    `Last start: ${lastStartWords(since, now)}`,
    hourLine(health, healthFailure),
    ...hostLines(reads.host, reads.hostFailure, now),
    ...(queued.length === 0 ? [] : ["Queued, and why each is not starting:"]),
  ].join("\n");
  return fitLines(head, queued.map((entry) => `  ${entry.ticket.key}: ${oneLine(queuedReason(entry, queue, health, free), 140)}`), CONCISE_BYTES);
}

/** When a run last started, from how long ago the health figures say: unknown when they are unread, none since the board started when none has. PURE. */
function lastStartWords(sinceMs: number | null | undefined, now: number): string {
  if (sinceMs === undefined) return "unknown";
  if (sinceMs === null) return "none since the board started";
  return `${agoWords(now - sinceMs, now)} ago (${new Date(now - sinceMs).toISOString().slice(0, 16)}Z)`;
}

/** The figures line of the last hour: outside calls that failed, loop holds and watchdog restarts. PURE. */
function hourLine(health: HealthRead | null, failure: string | null): string {
  if (health === null) return `Last hour: unknown (/api/health: ${failure ?? "not served"})`;
  const calls = health.figures?.outsideCalls;
  const parts = [calls === undefined ? "outside calls unknown" : `${calls.failures} of ${calls.calls} outside calls failed`,
    health.figures ? `${health.figures.syncHolds.lastHour} loop holds` : "loop holds unknown",
    health.watchdog ? `${health.watchdog.restartsLastHour} watchdog restarts` : "0 watchdog restarts on record"];
  return `Last hour: ${parts.join(", ")}`;
}

/** The line that says why the board holds every queued run on purpose, and for how long when it says so, or none when nothing holds (A11-473). PURE. */
function holdingLines(runs: RunFigures | undefined): string[] {
  if (!runs?.holding) return [];
  const forWords = typeof runs.holdingForMs === "number" ? ` (for ${Math.round(runs.holdingForMs / MINUTE_MS)} min)` : "";
  return [`Holding: ${runs.holding}${forWords}`];
}

/**
 * Why a queued run is not starting, in the card's words: what the board's last pass held it for; that the board is paused; its wait note (a blocker, an overlap or a stack, which outlasts a board-wide hold); that the
 * board holds every queued run on purpose; else that it waits for a free slot when none is free, or for the board's next pass when one is (A11-473). PURE.
 */
function queuedReason(entry: ViewEntry, queue: QueueRead, health: HealthRead | null, free: number): string {
  const held = health?.figures?.fill.held.find(({ key }) => key === entry.ticket.key)?.reason;
  if (held !== undefined) return held;
  if (queue.paused === true) return "the board is paused";
  const note = waitNote(entry, queue.entries);
  if (note !== null) return note;
  if (health?.figures?.runs.holding) return HELD_BY_BOARD;
  const status = runStatus(entry, queue.entries);
  if (status !== "queued") return status;
  return free === 0 ? "waits for a free slot" : "waits for the board's next pass";
}

/** The finished-run arguments of `board_status`. THROWS a sentence naming the argument when one is given without what it needs. PURE. */
function finishedAsk(args: Args): FinishedAsk {
  const finished = optionalFlag(args, "finished") === true;
  const page = optionalPositive(args, "page");
  if (!wantsDetail(args) && (finished || page !== undefined)) throw new Error(`${finished ? "finished" : "page"} needs detail: true: the short answer lists no finished runs`);
  if (page !== undefined && !finished) throw new Error("page needs finished: true: it pages the finished runs");
  return { finished, page: page ?? 1 };
}

/** The queue as `board_status`'s detail lists it: the unfinished runs, then the page of finished runs asked for, and what `finishedRuns` says of them. PURE. */
function queueDetail(queue: QueueRead, { finished, page }: FinishedAsk): Readonly<{ queue: QueueRead; finishedRuns: Readonly<Record<string, unknown>> }> {
  const done = queue.entries.filter(isFinished).sort(newestFinishedFirst);
  const unfinished = queue.entries.filter((entry) => !isFinished(entry));
  if (!finished) return { queue: { ...queue, entries: unfinished }, finishedRuns: { total: done.length, shown: 0, get: "board_status with detail: true, finished: true and page: 1; needs_attention lists the finished runs that need acting on" } };
  const shown = done.slice((page - 1) * FINISHED_PAGE, page * FINISHED_PAGE);
  return { queue: { ...queue, entries: [...unfinished, ...shown] }, finishedRuns: { total: done.length, page, pages: Math.ceil(done.length / FINISHED_PAGE), perPage: FINISHED_PAGE } };
}
