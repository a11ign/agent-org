// @ts-check
// module: `agent-org mcp`'s action tools (A11-467): answer_session_ask, queue, retry, respond, approve, stop, remove, pause, unpause and add_decision
//
// EACH IS THE BOARD'S OWN ROUTE, AND A REFUSAL IS THE ROUTE'S OWN SENTENCE. The server changes nothing the board allows: it calls the route the page's button calls, and answers what the route did in one line with the run's
// phase after it, or the route's error, unchanged, as a refusal. It adds only the guards the ticket asks for, each worded as the board words a refusal, what was refused and why: `confirm: true` on what stops or removes
// work or pauses the board, `remove` refused while the ticket has an open pull request, and an ask named when a run waits on more than one.
import { pullLabel } from "../ticket-mode/board-view/pull-label.ts";
import { runStatus } from "../ticket-mode/board-view/pull-status-and-notes.ts";
import type { DecisionWritten } from "../ticket-mode/decision-route.ts";
import type { QueuedChoice } from "../ticket-mode/queue/queue-rechoose.ts";
import { openPulls } from "../ticket-mode/board-view/view-types-and-filters.ts";
import { type Args, CONFIRM_SCHEMA, confirmRefusal, KEY_SCHEMA, keyArg, keysArg, objectSchema, optionalFlag, optionalText, textArg } from "./args.ts";
import type { BoardClient } from "./board-client.ts";
import { entryOf, type QueueRead, readAsks, readConfig, readEntry } from "./board-reads.ts";
import { oneLine } from "./cap.ts";
import { answerOrRefusal, type Tool, type ToolAnswer } from "./protocol.ts";

/** What the action tools need: the board. */
export type ActionDeps = Readonly<{ board: BoardClient }>;

const refused = (text: string): ToolAnswer => ({ text, isError: true });

/** `pause(confirm)`: the board starts no new run while it holds. */
const pauseBoard = (deps: ActionDeps): Promise<ToolAnswer> => sendPaused(deps, { paused: true }, (queued) => `paused the board: it starts no new run; ${queued} queued`);

/** Send the board's pause as `body` says, and answer `said` of how many runs are queued after it. */
async function sendPaused(deps: ActionDeps, body: Readonly<{ paused: boolean }>, said: (queued: number) => string): Promise<ToolAnswer> {
  const queue = (await deps.board.send("/api/paused", body)) as QueueRead;
  return { text: said(queue.entries?.filter(({ phase }) => phase === "queued").length ?? 0) };
}

/** `unpause()`: the board starts queued runs again. */
const unpauseBoard = (deps: ActionDeps): Promise<ToolAnswer> => sendPaused(deps, { paused: false }, (queued) => `unpaused the board: it starts queued runs again; ${queued} queued`);

/** MCP's hints for a tool that changes the board's state but stops and removes nothing. */
export const CHANGES = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const DESTROYS = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
const KEY_ONLY = objectSchema({ key: KEY_SCHEMA }, ["key"]);
const KEY_CONFIRM = objectSchema({ key: KEY_SCHEMA, confirm: CONFIRM_SCHEMA }, ["key", "confirm"]);

/** The plain run actions: the page's Retry, Respond and Approve. */
const RUN_ACTIONS = [
  { name: "retry", title: "Retry", done: "retried", description: "Start a run again from its ticket, as the card's Retry does: for a crashed, failed or handed-back run. The board refuses a run it cannot retry, and says why." },
  { name: "respond", title: "Respond", done: "started a round for", description: "Start a round on a finished run's pull requests now, as the card's Respond does: it answers their reviews, comments, conflicts and failing checks." },
  { name: "approve", title: "Approve", done: "approved", description: "Approve a run's draft pull requests, as the card's Approve does: the board marks them ready and sees them through their checks and review." },
] as const;

/** The action tools, over `deps`. */
export function actionTools(deps: ActionDeps): Tool[] {
  return [
    actionTool({ name: "answer_session_ask", title: "Answer a session ask", annotations: CHANGES,
      inputSchema: objectSchema({ key: KEY_SCHEMA, result: { type: "string", description: "what the session saw when it ran the ask" }, ask: { type: "string", description: "the ask, exactly as needs_attention listed it; needed only when the run has more than one" } }, ["key", "result"]),
      description: "Post the result of something only the person's session can do (a session ask needs_attention lists) back to the run waiting on it. The board refuses an ask the run is not waiting on." }, (args) => answerSessionAsk(deps, args)),
    actionTool({ name: "queue", title: "Queue tickets", annotations: CHANGES,
      inputSchema: objectSchema({ keys: { type: "array", items: KEY_SCHEMA, minItems: 1 }, model: { type: "string", description: "the model; the person's saved choice when left out" },
        effort: { type: "string", description: "the effort; the person's saved choice when left out" }, plan: { type: "boolean", description: "plan unplanned tickets first, as the page does (default true)" } }, ["keys"]),
      description: "Queue tickets on the board as the page's Queue does, on the person's saved model and effort unless named. A ticket already on the board is queued again on the model and effort named (with neither named it keeps its own): a queued one changes now, a running or finished one from its next round, "
        + "and the answer says which, from what the board recorded. The board refuses a ticket another instance holds, and says why." }, (args) => queueTickets(deps, args)),
    ...RUN_ACTIONS.map(({ name, title, done, description }) => actionTool({ name, title, description, annotations: CHANGES, inputSchema: KEY_ONLY }, (args) => runAction(deps, keyArg(args), name, done))),
    actionTool({ name: "stop", title: "Stop a run", annotations: DESTROYS, inputSchema: KEY_CONFIRM,
      description: "Stop a run that is under way, as the card's Stop does. Needs confirm: true." }, async (args) => {
      const key = keyArg(args);
      return confirmRefusal(args, `stopping ${key}`) ?? runAction(deps, key, "stop", "stopped");
    }),
    actionTool({ name: "remove", title: "Remove a run", annotations: DESTROYS, inputSchema: KEY_CONFIRM,
      description: "Take a run off the board, as the card's Remove does. Needs confirm: true, and is refused while the ticket has an open pull request." }, (args) => remove(deps, args)),
    actionTool({ name: "pause", title: "Pause the board", annotations: DESTROYS, inputSchema: objectSchema({ confirm: CONFIRM_SCHEMA }, ["confirm"]),
      description: "Pause the board: it starts no new run until unpaused; runs under way go on. Needs confirm: true." }, async (args) => confirmRefusal(args, "pausing the board") ?? pauseBoard(deps)),
    actionTool({ name: "unpause", title: "Unpause the board", annotations: CHANGES, inputSchema: objectSchema({}),
      description: "Unpause the board: it starts queued runs again." }, () => unpauseBoard(deps)),
    actionTool({ name: "add_decision", title: "Record a decision", annotations: CHANGES,
      inputSchema: objectSchema({ key: KEY_SCHEMA, text: { type: "string", description: "the person's decision, as they gave it (at most 4000 characters)" },
        who: { type: "string", description: "the name the entry is headed with; the tracker's name for the key's person when left out" } }, ["key", "text"]),
      description: "Append a person's decision to the ticket's Decisions section through the board's tracker, so it is recorded in the ticket before anything acts on it. Needs no run on the board; "
        + "a run whose pull requests are open is started on a round that answers it. Then retry or respond to act on it." }, (args) => addDecision(deps, args)),
  ];
}

/** An action whose every failure is the board's own sentence, answered as a refusal. */
export function actionTool(spec: Omit<Tool, "call">, run: (args: Args) => Promise<ToolAnswer>): Tool {
  return { ...spec, call: (args) => answerOrRefusal(() => run(args)) };
}

/** `add_decision(key, text, who?)`: append a person's decision to the ticket's Decisions through the board's tracker, so it is recorded in the ticket first; the same decision twice in a row is written once. */
async function addDecision(deps: ActionDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const text = textArg(args, "text");
  const who = optionalText(args, "who");
  const written = (await deps.board.send(`/api/queue/${encodeURIComponent(key)}/decision`, { text, ...(who === undefined ? {} : { who }) })) as Partial<DecisionWritten>;
  const under = written.heading === undefined ? "" : ` under "${written.heading}"`;
  return { text: written.added === false ? `${key}'s Decisions already end with that decision${under}: nothing was written again` : `recorded the decision in ${key}'s Decisions${under}` };
}

/** A run action the page's button sends: `POST /api/queue/<key>/<verb>`, answered with the run's phase after it. */
async function runAction(deps: ActionDeps, key: string, verb: string, done: string): Promise<ToolAnswer> {
  const queue = await deps.board.send(`/api/queue/${encodeURIComponent(key)}/${verb}`, {});
  return { text: `${done} ${key}${phaseAfter(queue, key)}` };
}

/** The run of `key` as a queue answer has it after an action: its phase and the card's status, or that it left the board. PURE. */
function phaseAfter(queue: unknown, key: string): string {
  const read = queue as QueueRead | null;
  if (read === null || !Array.isArray(read?.entries)) return "";
  const entry = entryOf(read, key);
  return entry === undefined ? `; ${key} is no longer on the board` : `; ${key} is now ${entry.phase} (${runStatus(entry, read.entries)})`;
}

/** `remove(key, confirm)`: take a run off the queue; refused while its ticket has an open pull request, which remove would leave with no run to answer it. */
async function remove(deps: ActionDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const unconfirmed = confirmRefusal(args, `removing ${key}`);
  if (unconfirmed !== null) return unconfirmed;
  const { entry } = await readEntry(deps.board, key);
  const open = openPulls(entry);
  if (open.length > 0) return refused(`refused: ${key} has an open pull request (${open.map(({ url }) => pullLabel(url)).join(", ")}), and removing the run would leave it with nothing to answer it: close or merge it first, or stop the run`);
  return runAction(deps, key, "remove", "removed");
}

/** `queue(keys, model?, effort?, plan?)`: queue tickets as the page's Queue does, on the person's saved choice unless named; a ticket already on the board is queued again on it, unless neither is named: the saved choice is for new tickets, and one already there keeps its own (A11-543). */
async function queueTickets(deps: ActionDeps, args: Args): Promise<ToolAnswer> {
  const keys = keysArg(args);
  const named = { model: optionalText(args, "model"), effort: optionalText(args, "effort") };
  const choice = await choiceFor(deps, named);
  const plan = optionalFlag(args, "plan") ?? true;
  const keepExisting = named.model === undefined && named.effort === undefined;
  const queue = await deps.board.send("/api/queue", { keys, model: choice.model, effort: choice.effort, plan, ...(keepExisting ? { keepExisting } : {}) });
  const choices = queuedChoices(queue);
  if (choices === null) return { text: `the board did not say what it recorded for ${keys.join(", ")}; read ticket(<key>, detail) to check${keys.map((key) => phaseAfter(queue, key)).join("")}` };
  return { text: `${queuedWords(choices, plan ? ", planned first where unplanned" : "")}${choices.map(({ key }) => phaseAfter(queue, key)).join("")}` };
}

/** What the board's `answer` to a queue says it recorded for each key, or null when it says none (an older board): the tool's answer is read from it, never filled in from the request. PURE. */
function queuedChoices(answer: unknown): readonly QueuedChoice[] | null {
  const { choices } = (answer ?? {}) as { choices?: unknown };
  return Array.isArray(choices) && choices.length > 0 ? (choices as readonly QueuedChoice[]) : null;
}

/** The sentences for `choices`, as the board recorded them: the keys it added together (each group ends with `plannedNote`), then one for each key already on the board, which says whether its model changed, changes from its next round, or stayed. PURE. */
function queuedWords(choices: readonly QueuedChoice[], plannedNote: string): string {
  const said = (each: QueuedChoice): string => `${each.model} at ${each.effort} effort`;
  const added = choices.filter(({ outcome }) => outcome === "queued");
  const groups = [...new Set(added.map(said))].map((words) => `queued ${added.filter((each) => said(each) === words).map(({ key }) => key).join(", ")} on ${words}${plannedNote}`);
  return [...groups, ...choices.flatMap((each) => queuedAgainWords(each))].join("; ");
}

/** The sentence for one key that was already on the board, or none for a key `choice` says was added. PURE. */
function queuedAgainWords(choice: QueuedChoice): string[] {
  const { key, outcome, model, effort, from } = choice;
  const was = from === undefined ? "" : `${from.model} at ${from.effort} effort`;
  if (outcome === "changed") return [`${key} was queued on ${was}; now ${model} at ${effort}`];
  if (outcome === "next-round") return [`${key}'s current round is on ${was}; ${model} at ${effort} applies from its next round`];
  return outcome === "unchanged" ? [`${key} is already queued on ${model} at ${effort} effort; nothing changed`] : [];
}

/** The model and effort to queue on: each as named, else the person's saved choice, which is read only when one is not named. */
async function choiceFor(deps: ActionDeps, named: Readonly<{ model?: string; effort?: string }>): Promise<Readonly<{ model: string; effort: string }>> {
  if (named.model !== undefined && named.effort !== undefined) return { model: named.model, effort: named.effort };
  const saved = (await readConfig(deps.board)).choice;
  return { model: named.model ?? saved.model, effort: named.effort ?? saved.effort };
}

/** `answer_session_ask(key, result, ask?)`: post what the session saw for the run's ask; the ask defaults to the one the board lists for the key. */
async function answerSessionAsk(deps: ActionDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const result = textArg(args, "result");
  const named = optionalText(args, "ask");
  const chosen = named === undefined ? await onlyListedAsk(deps.board, key) : { ask: named };
  if ("text" in chosen) return chosen;
  await deps.board.send(`/api/session-asks/${encodeURIComponent(key)}/answer`, { ask: chosen.ask, result });
  return { text: `answered ${key}'s session ask "${oneLine(chosen.ask, 120)}": the board wakes the run with the result` };
}

/** The one session ask the board lists for `key`, or the refusal when `board` lists none or several. */
async function onlyListedAsk(board: BoardClient, key: string): Promise<Readonly<{ ask: string }> | ToolAnswer> {
  const listed = (await readAsks(board)).asks.filter((each) => each.key === key);
  if (listed.length === 0) return refused(`refused: the board lists no session ask for ${key}: needs_attention lists the open ones`);
  if (listed.length > 1) return refused(`refused: ${key} has ${listed.length} session asks, so name the one you answer as ask: ${listed.map((each) => JSON.stringify(each.ask)).join(" or ")}`);
  return { ask: listed[0].ask };
}
