// @ts-check
/**
 * What the operator asks its model, and how the answer is read (A11-555). The order is short and carries the item list, not a statement of who the model is: one numbered line for each offered item (its kind, its subject, the board's
 * reason, its `act`, and the actions the board allows), then the answer's shape. The answer is ONE JSON OBJECT, checked with `checkAgainstSchema` (the decision run's own check) and then for the entries that need another field. The model has no tool and
 * cannot act: the board carries out what it answers (`carry-out.ts`), under the caps.
 *
 * A reply that holds no object is `unreadable`, one that breaks the shape is `schema-mismatch`, a run `claude` cut at its budget is `over-budget`, one it cut at the timeout is `timeout`, and a failed one is `exit-nonzero`. Each takes no action.
 */
import { checkAgainstSchema, type JsonSchema } from "../../decision-run/run.ts";
import type { ExecResult } from "../../plugins/manifest.ts";
import { objectIn, replyOf } from "../retro/retro-prompt.ts";
import { LINK_KINDS } from "../source.ts";
import { type Action, ACTIONS, nameOf, type Offered, type Route, ROUTES } from "./items.ts";
import type { OperatorState } from "./ledger.ts";

/** The most characters of an item's reason the order carries, and of a comment's body, and the most entries an answer may have. */
const REASON_CHARS = 400;
export const BODY_CHARS = 2000;
const MAX_ENTRIES = 24;

/** One entry of the answer, as the model gives it. */
export type Entry = Readonly<{ item: number; do: Action | "leave"; route?: Route; other?: string; kind?: (typeof LINK_KINDS)[number]; body?: string; why: string }>;

/** The answer: its entries. */
type Answer = Readonly<{ actions: readonly Entry[] }>;

/** The answer's JSON schema, as far as `checkAgainstSchema` reads one. */
export const ANSWER_SCHEMA: JsonSchema = {
  type: "object", required: ["actions"], additionalProperties: false,
  properties: {
    actions: { type: "array", items: {
      type: "object", required: ["item", "do", "why"], additionalProperties: false,
      properties: {
        item: { type: "integer" }, do: { type: "string", enum: [...ACTIONS, "leave"] }, route: { type: "string", enum: [...ROUTES] },
        other: { type: "string" }, kind: { type: "string", enum: [...LINK_KINDS] }, body: { type: "string" }, why: { type: "string" },
      },
    } },
  },
};

const INSTRUCTIONS = [
  "These items of the board's needs-attention list are routine. For each one you act on, answer one entry; leave out an item to do nothing. An entry's `do` must be one of the item's allowed actions.",
  "respond starts a round on a finished run's pull requests; retry starts a crashed run again; rerun reruns a pull request's failed checks (only when the failure looks transient or was another run's); rebase asks a dependency bot to rebase;",
  "queue queues a filed ticket on the saved choice; link relates two tickets (other, kind: blocks, related or duplicate); comment posts body on the ticket. leave takes no action and names where the item goes (route): deciding-agent for a judgment call,",
  "chairman for anything about money, access, security, publishing or contacting someone, filer for a defect that needs its own ticket.",
];

const SHAPE = `Answer with JSON only, no prose: {"actions": [{"item": <number>, "do": "<action>", "why": "<one line>", "route": "<with leave>", "other": "<ticket key, with link>", "kind": "<with link>", "body": "<with comment>"}]}`;

const oneLine = (text: string, max: number): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

/** The order for `offered`: the instructions and the cap `actionsPerRun`, the items, then the shape of the answer. PURE. */
export function orderFor(offered: readonly Offered[], actionsPerRun: number): string {
  return [...INSTRUCTIONS, `At most ${actionsPerRun} actions are carried out, in order; later ones are refused.`, "", ...offered.map(lineOf), "", SHAPE].join("\n");
}

/** The line of an offered item in the order: its number `n`, the `item`'s kind and subject, the board's reason and `act`, and the `allowed` actions. PURE. */
function lineOf({ n, item, allowed }: Offered): string {
  return `${n}. [${item.kind}] ${nameOf({ kind: item.kind, key: item.key })}: ${oneLine(item.reason, REASON_CHARS)} | act: ${oneLine(item.act, 200)} | allowed: ${[...allowed, "leave"].join(", ")}`;
}

/** How a run's `result` ended and what it cost, and, when it ended `ok`, the answer's entries. */
export type Reading = Readonly<{ state: OperatorState; costUsd: number; entries: readonly Entry[] }>;

/** What the reply of a run came to: its entries, or the state that ended it without any. */
type Read = Readonly<{ state: "ok"; entries: readonly Entry[] }> | Readonly<{ state: Exclude<OperatorState, "ok" | "asking"> }>;

/**
 * How `claude`'s `run` ended, its cost, and the entries of its answer when it is one the board will read: the run's budget stop and its timeout and failure first (each named, each with no entry), then the reply's object, then its shape. PURE.
 */
export function readRun(run: ExecResult): Reading {
  const result = resultOf(run.stdout);
  const read = answerOf(run, result);
  return { state: read.state, costUsd: costOf(result), entries: read.state === "ok" ? read.entries : [] };
}

/** What `run` came to, given its parsed `result`: a budget stop, a timeout or a failure, else what its reply holds. PURE. */
function answerOf(run: ExecResult, result: Record<string, unknown> | null): Read {
  if (result?.subtype === "error_max_budget_usd") return { state: "over-budget" };
  if (run.status === null) return { state: cutAtTimeout(run) ? "timeout" : "exit-nonzero" };
  if (run.status !== 0 || result === null || result.is_error === true) return { state: "exit-nonzero" };
  return entriesOf(replyOf(run.stdout));
}

/** The entries of the model's `reply`, or `unreadable` when it holds no JSON object, or `schema-mismatch` when the object breaks the answer's shape. PURE. */
function entriesOf(reply: string | null): Read {
  const answer = reply === null ? null : objectIn(reply);
  if (answer === null) return { state: "unreadable" };
  return answerProblem(answer) === null ? { state: "ok", entries: (answer as Answer).actions } : { state: "schema-mismatch" };
}

/** The first thing wrong with `answer`: its schema, then the entries that need another field. Null when nothing is. PURE. */
const answerProblem = (answer: unknown): string | null => checkAgainstSchema(ANSWER_SCHEMA, answer) ?? entryProblem(answer as Answer);

/** The first thing wrong with the entries of `answer` beyond its schema, or null: too many, or one with the wrong fields for its `do`. PURE. */
function entryProblem(answer: Answer): string | null {
  if (answer.actions.length > MAX_ENTRIES) return `more than ${MAX_ENTRIES} entries`;
  return answer.actions.map(shapeProblem).find((problem) => problem !== null) ?? null;
}

/** The fields each `do` needs: `route` with `leave`, `other` and `kind` with `link`, `body` with `comment`; no other `do` takes one. */
const FIELDS_OF: Readonly<Record<string, readonly (keyof Entry)[]>> = { leave: ["route"], link: ["other", "kind"], comment: ["body"] };
const CONDITIONAL: readonly (keyof Entry)[] = ["route", "other", "kind", "body"];

/** Why `entry` has the wrong fields for its `do`: one missing, or one given that its `do` does not take. Null when it has the right ones. PURE. */
function shapeProblem(entry: Entry): string | null {
  const wanted = FIELDS_OF[entry.do] ?? [];
  const wrong = CONDITIONAL.find((field) => (entry[field] !== undefined) !== wanted.includes(field));
  return wrong === undefined ? null : `${wrong} ${wanted.includes(wrong) ? "is missing" : "is given"} with ${entry.do}`;
}

/** The last line of `stdout`, `claude`'s JSON output, as an object, or null when it is not one. PURE. */
function resultOf(stdout: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(stdout.trim().split("\n").pop() ?? "");
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Whether `run` was ended by the bound it was given (node's `ETIMEDOUT` kill, or a signal), rather than failing to start. PURE. */
const cutAtTimeout = (run: ExecResult): boolean => run.spawnError?.includes("ETIMEDOUT") === true || (typeof run.signal === "string" && run.signal !== "");

/** The dollars the parsed `result` says the run cost, or 0. PURE. */
const costOf = (result: Record<string, unknown> | null): number => (typeof result?.total_cost_usd === "number" && Number.isFinite(result.total_cost_usd) && result.total_cost_usd >= 0 ? result.total_cost_usd : 0);
