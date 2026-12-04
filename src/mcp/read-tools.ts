// @ts-check
// module: `agent-org mcp`'s read tools (A11-467): board_status, needs_attention, ticket, search_tickets and run_log
//
// CONCISE BY DEFAULT. Each answers a few lines of at most 2 KB (`cap.ts`), the lines an agent acts on; `detail: true` answers the full record the routes gave, up to 200 KB. A board that does not answer is an answer to
// `board_status` ("not answering: <why>"), since whether the board is up is the question it is for; every other tool is refused with the reason.
import { currentStepOf } from "../ticket-mode/board-view/plan-steps.ts";
import { pullLabel } from "../ticket-mode/board-view/pull-label.ts";
import { runStatus, waitNote } from "../ticket-mode/board-view/pull-status-and-notes.ts";
import { reasonOf } from "../ticket-mode/board-view/run-reason.ts";
import { type PullHead, pullsOf, type ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import type { RunEvent } from "../ticket-mode/queue/run-log.ts";
import { type Args, DETAIL_SCHEMA, KEY_SCHEMA, keyArg, objectSchema, optionalText, sinceArg, textArg, wantsDetail } from "./args.ts";
import { type BoardClient, failureText } from "./board-client.ts";
import { type ConfigRead, entryOf, type EntryRead, type FoundTicket, type HealthRead, liveRuns, type QueueRead, readAsks, readConfig, readEntry, readHealth, readQueue, readSearch } from "./board-reads.ts";
import { agoWords, CONCISE_BYTES, detailText, fitLines, oneLine } from "./cap.ts";
import { attentionItems, type AttentionItem } from "./needs-attention.ts";
import { answerOrRefusal, type Tool, type ToolAnswer } from "./protocol.ts";

/** What the read tools need: the board, and the clock their "ago" and "since" are read against. */
export type ReadDeps = Readonly<{ board: BoardClient; now: () => number }>;

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const LOG_TAIL = 10;

/** A read that failed is null, with why, so one route down does not lose the rest of an answer. */
async function settled<T>(read: Promise<T>): Promise<Readonly<{ value: T | null; failure: string | null }>> {
  try {
    return { value: await read, failure: null };
  } catch (error) {
    return { value: null, failure: failureText(error) };
  }
}

/** Why a queued run is not starting, in the card's words: what the board's last pass held it for, else its wait note, else that it waits its turn. PURE. */
function queuedReason(entry: ViewEntry, queue: QueueRead, health: HealthRead | null): string {
  const held = health?.figures?.fill.held.find(({ key }) => key === entry.ticket.key)?.reason;
  if (held !== undefined) return held;
  if (queue.paused === true) return "the board is paused";
  const status = runStatus(entry, queue.entries);
  return waitNote(entry, queue.entries) ?? (status === "queued" ? "waits for a free slot" : status);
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

/** When a run last started, from how long ago the health figures say: unknown when they are unread, none since the board started when none has. PURE. */
function lastStartWords(sinceMs: number | null | undefined, now: number): string {
  if (sinceMs === undefined) return "unknown";
  if (sinceMs === null) return "none since the board started";
  return `${agoWords(now - sinceMs, now)} ago (${new Date(now - sinceMs).toISOString().slice(0, 16)}Z)`;
}

/** The concise status of a board that answered. PURE. */
function statusText(reads: Readonly<{ queue: QueueRead; config: ConfigRead | null; health: HealthRead | null; healthFailure: string | null }>, now: number): string {
  const { queue, config, health, healthFailure } = reads;
  const live = liveRuns(queue).length;
  const queued = queue.entries.filter(({ phase }) => phase === "queued");
  const runs = health?.figures?.runs;
  const free = runs?.freeSlots ?? Math.max(0, queue.max - live);
  const since = runs?.sinceLastStartMs;
  const head = [
    `Board: active, version ${config?.version ?? queue.update?.version ?? "unknown"}, ${queue.paused === true ? "PAUSED" : "not paused"}`,
    `Slots: ${queue.max - free} of ${queue.max} used, ${free} free`,
    `Runs: ${live} running, ${queued.length} queued${runs === undefined ? "" : ` (${runs.startable} startable)`}${runs?.holding ? `; holding: ${runs.holding}` : ""}`,
    `Last start: ${lastStartWords(since, now)}`,
    hourLine(health, healthFailure),
    ...(queued.length === 0 ? [] : ["Queued, and why each is not starting:"]),
  ].join("\n");
  return fitLines(head, queued.map((entry) => `  ${entry.ticket.key}: ${oneLine(queuedReason(entry, queue, health), 140)}`), CONCISE_BYTES);
}

/** `board_status`: whether the board is up, its version, slots, pause, runs and why each queued one waits, the last hour's failures, and the last start. */
async function boardStatus(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const [queue, config, health] = await Promise.all([settled(readQueue(deps.board)), settled(readConfig(deps.board)), settled(readHealth(deps.board))]);
  if (queue.value === null) return { text: `Board: not answering: ${queue.failure}` };
  if (wantsDetail(args)) return { text: detailText({ queue: queue.value, config: config.value, health: health.value }) };
  return { text: statusText({ queue: queue.value, config: config.value, health: health.value, healthFailure: health.failure }, deps.now()) };
}

/** One item as a line: kind, ticket, reason, how long, and what acts on it. PURE. */
const itemLine = (item: AttentionItem, now: number): string =>
  `- [${item.kind}] ${item.key ?? "board"}: ${oneLine(item.reason, 220)}${item.since === null ? "" : ` (${agoWords(item.since, now)})`} -> ${item.act}`;

/** `needs_attention`: the list of what to act on, most urgent first. */
async function needsAttention(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const [asks, queue, health] = await Promise.all([readAsks(deps.board), readQueue(deps.board), settled(readHealth(deps.board))]);
  const now = deps.now();
  const items = attentionItems({ asks: asks.asks, queue, health: health.value }, now);
  if (wantsDetail(args)) return { text: detailText({ items, healthFailure: health.failure }) };
  const unread = health.failure === null ? "" : ` (board health unread, so a board that starts nothing is not checked: ${oneLine(health.failure, 100)})`;
  const head = items.length === 0 ? `Nothing needs attention${unread}.` : `${items.length} item${items.length === 1 ? "" : "s"} need${items.length === 1 ? "s" : ""} attention, most urgent first${unread}:`;
  return { text: fitLines(head, items.map((item) => itemLine(item, now))) };
}

/** A pull request's required checks at its head as the last watch read them: unread, red, running or green. PURE. */
function checksWords(head: PullHead | undefined): string {
  if (head === undefined) return "unread";
  if ((head.red?.length ?? 0) > 0) return `red: ${head.red?.join(", ")}`;
  if ((head.pending?.length ?? 0) > 0) return `running: ${head.pending?.join(", ")}`;
  return "green";
}

/** A pull request of a run as one line: its state, review and checks, and a conflict. PURE. */
function pullLine(entry: ViewEntry, url: string): string {
  const head = entry.pullHeads?.[url];
  const conflict = head?.conflict === undefined ? "" : `, conflicts with ${head.conflict.base ?? "its base"}`;
  return `  ${pullLabel(url)}: ${entry.pullStates?.[url] ?? "state unread"}, review ${head?.review ?? (head?.approved ? "approved" : "none")}, checks ${checksWords(head)}${conflict}`;
}

/** A log event as one line: its time, kind and its other fields. PURE. */
function eventLine(event: RunEvent): string {
  const { at, kind, ...rest } = event as RunEvent & Readonly<Record<string, unknown>>;
  const fields = Object.entries(rest).filter(([, value]) => value !== null && value !== undefined).map(([name, value]) => `${name}=${typeof value === "string" ? value : JSON.stringify(value)}`);
  return oneLine(`${new Date(at).toISOString().slice(0, 16)}Z ${kind}${fields.length === 0 ? "" : ` ${fields.join(" ")}`}`, 160);
}

/** The concise read of one run. PURE. */
function ticketText({ entry, runLog }: EntryRead, now: number): string {
  const status = runStatus(entry, [entry]);
  const { line, question } = reasonOf(entry, now);
  const step = currentStepOf(entry);
  const outcome = entry.outcome === undefined ? "none yet" : `${entry.outcome.kind}${entry.outcome.reason ? `: ${oneLine(entry.outcome.reason, 200)}` : ""}`;
  const blockers = (entry.blockers ?? []).map(({ key, status: state }) => `${key} (${state})`);
  const lines = [
    `${entry.ticket.key}: ${oneLine(String(entry.ticket.title ?? ""), 120)}`,
    `Phase: ${entry.phase}; status: ${status}; outcome: ${outcome}`,
    ...(step === null ? [] : [`Plan step: ${step}${entry.planSteps ? ` of ${entry.planSteps}` : ""}${(entry.steps ?? []).length > 0 ? ` (merged: ${(entry.steps ?? []).map(({ step: done }) => done).join(", ")})` : ""}`]),
    ...(line === null ? [] : [`Card: ${oneLine(line, 240)}`]),
    ...(question === null ? [] : [`Question: ${oneLine(question, 240)}`]),
    ...(blockers.length === 0 ? [] : [`Blockers: ${blockers.join(", ")}`]),
    ...(pullsOf(entry).length === 0 ? [] : ["Pull requests:", ...pullsOf(entry).map(({ url }) => pullLine(entry, url))]),
    `Run log (last ${Math.min(LOG_TAIL, runLog.length)} of ${runLog.length}):`,
  ];
  return fitLines(lines.join("\n"), runLog.slice(-LOG_TAIL).map((event) => `  ${eventLine(event)}`), CONCISE_BYTES, { fromEnd: true });
}

/** `ticket(key)`: one run as the board holds it. */
async function ticket(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const read = await readEntry(deps.board, keyArg(args));
  return { text: wantsDetail(args) ? detailText(read) : ticketText(read, deps.now()) };
}

/** Whether a found ticket passes the filters: each named filter matches, case ignored, as a part of the field. PURE. */
function matchesFilters(found: FoundTicket, filters: Readonly<{ state?: string; project?: string; assignee?: string }>): boolean {
  const has = (field: string | null | undefined, wanted: string | undefined) => wanted === undefined || (field ?? "").toLowerCase().includes(wanted.toLowerCase());
  return (has(found.status, filters.state) || has(found.statusType, filters.state)) && has(found.project, filters.project) && has(found.assignee?.name, filters.assignee);
}

/** `search_tickets(query, filters?)`: the board's search, narrowed by the filters, with whether each ticket has a run on the board. */
async function searchTickets(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const query = textArg(args, "query");
  const filters = { state: optionalText(args, "state"), project: optionalText(args, "project"), assignee: optionalText(args, "assignee") };
  const [found, queue] = await Promise.all([readSearch(deps.board, query), settled(readQueue(deps.board))]);
  const shown = found.filter((each) => matchesFilters(each, filters));
  if (wantsDetail(args)) return { text: detailText(shown) };
  const onBoard = (key: string): string => {
    if (queue.value === null) return "board unread";
    const entry = entryOf(queue.value, key);
    return entry === undefined ? "not on the board" : `on the board: ${runStatus(entry, queue.value.entries)}`;
  };
  const head = `${shown.length} ticket${shown.length === 1 ? "" : "s"} match "${oneLine(query, 60)}"${shown.length < found.length ? ` (${found.length - shown.length} more filtered out)` : ""}:`;
  return { text: fitLines(head, shown.map((each) => `- ${each.key} [${each.status}] ${oneLine(each.title, 90)} (${each.taken ? `taken: ${each.taken}` : onBoard(each.key)})`)) };
}

/** `run_log(key, since?)`: the run's log after `since`, newest last. */
async function runLog(deps: ReadDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const since = sinceArg(args, deps.now());
  const read = await readEntry(deps.board, key);
  const events = since === undefined ? read.runLog : read.runLog.filter(({ at }) => at > since);
  if (wantsDetail(args)) return { text: detailText(events) };
  const head = `${key}: ${events.length} event${events.length === 1 ? "" : "s"}${since === undefined ? "" : ` since ${new Date(since).toISOString().slice(0, 16)}Z`}, newest last:`;
  return { text: fitLines(head, events.map(eventLine), CONCISE_BYTES, { fromEnd: true }) };
}

/** A tool whose every failure is the board's own sentence, answered as a refusal. */
function readTool(deps: ReadDeps, spec: Omit<Tool, "call" | "annotations">, run: (deps: ReadDeps, args: Args) => Promise<ToolAnswer>): Tool {
  return { ...spec, annotations: READ_ONLY, call: (args) => answerOrRefusal(() => run(deps, args)) };
}

/** The read tools, over `deps`. */
export function readTools(deps: ReadDeps): Tool[] {
  return [
    readTool(deps, { name: "board_status", title: "Board status", inputSchema: objectSchema({ detail: DETAIL_SCHEMA }),
      description: "Whether the agent-org board is up, its version, slots used and free, whether it is paused, running and queued counts with why each queued ticket is not starting, the last hour's failed outside calls, loop holds and watchdog restarts, and when a run last started." }, boardStatus),
    readTool(deps, { name: "needs_attention", title: "Needs attention", inputSchema: objectSchema({ detail: DETAIL_SCHEMA }),
      description: "Everything on the board to act on, most urgent first: session asks, Needs-you cards, crashed runs and the tickets they hold, approved pull requests stuck out of the merge queue, a board that starts nothing it could, and open pull requests that conflict or are red. Each item names the tool that acts on it." }, needsAttention),
    readTool(deps, { name: "ticket", title: "Ticket", inputSchema: objectSchema({ key: KEY_SCHEMA, detail: DETAIL_SCHEMA }, ["key"]),
      description: "One run on the board: its phase, status, outcome, plan step, card line, blockers, each pull request with its state, review and checks, and the last 10 run-log events." }, ticket),
    readTool(deps, { name: "search_tickets", title: "Search tickets", inputSchema: objectSchema({ query: { type: "string", description: "words to search the tracker's open tickets for" },
      state: { type: "string", description: "keep tickets whose state contains this" }, project: { type: "string", description: "keep tickets whose project contains this" },
      assignee: { type: "string", description: "keep tickets whose assignee's name contains this" }, detail: DETAIL_SCHEMA }, ["query"]),
      description: "Search the workspace's open tickets through the board (the board's /api/search), with each ticket's state and whether it has a run on the board." }, searchTickets),
    readTool(deps, { name: "run_log", title: "Run log", inputSchema: objectSchema({ key: KEY_SCHEMA, since: { type: "string", description: "an ISO time, or a duration back from now such as 30m, 2h or 1d" }, detail: DETAIL_SCHEMA }, ["key"]),
      description: "A run's log on the board, newest last, after `since` when it is given." }, runLog),
  ];
}
