// @ts-check
// module: a person's decision written into a ticket's Decisions with no run waiting on one (A11-467) -- `POST /api/queue/<KEY>/decision`
//
// THE TICKET RECORDS THE DECISION FIRST. `agent-org mcp`'s `add_decision` sends a decision here, and the board appends it to the ticket's Decisions through its tracker source, as `## Decisions (<who>, <date>)` with one
// `**Decision:**` bullet (`withDecision`), the form `decisionsOf` reads for reviewers, planners and workers. Unlike the answer route it needs no run on the board: a run whose ticket gains a decision while its pull requests
// are open is started on a round that answers it by the board's own sweep (A11-305), so nothing here touches the queue.
//
// IT LIVES UNDER `/api/queue/<KEY>/` ON PURPOSE. The ticket hook refuses every run a call of that shape (`BOARD_ROUTE_REFUSAL`), so a worker can never write a decision into its own ticket: only a person's key does, and the board itself, which writes the deciding agent's Decision through it after it read the agent's decision file (A11-553; the agent's reason is the one agent-written text the Decisions hold, under its own heading `the deciding agent`).
import { WHO_CHARS, withDecision } from "./answer-decision.ts";
import { ANSWER_CHARS, badName, dateOf, nameOf } from "./pool-answer.ts";
import { DECISIONS_BUSY, holdDecisions, releaseDecisions } from "./decisions-lock.ts";
import type { TicketSource } from "./source.ts";

/** What the route reads and writes the ticket through, and the clock its entry is dated by. */
export type DecisionDeps = Readonly<{ source: TicketSource; now: () => number }>;

/** What the route answers: whether the entry was added (false when it is already the ticket's latest), and the heading it stands under. */
export type DecisionWritten = Readonly<{ key: string; added: boolean; heading: string }>;

/** The first line of what an error says. PURE. */
export const firstLine = (err: unknown): string => String((err as Error)?.message ?? err).split("\n")[0];

/**
 * `POST /api/queue/<KEY>/decision` with `{ text, who? }`: the decision appended to the ticket's Decisions under `## Decisions (<who>, <date>)`, `who` defaulting to the tracker's name for the key's person. A malformed
 * request or a tracker that cannot edit text is a 400, a ticket the tracker does not have a 404, a tracker that cannot be read a 503, a decision for a ticket while another decision or an answer for it is being written (`decisions-lock.ts`) a 409, and a write the tracker refuses a 502.
 */
export async function decisionRoute(deps: DecisionDeps, key: string, body: Readonly<Record<string, unknown>>): Promise<[number, unknown]> {
  const refusal = requestRefusal(body);
  if (refusal !== null) return [400, { error: refusal }];
  return recordDecision(deps, key, { text: body.text as string, ...(typeof body.who === "string" ? { who: body.who } : {}) });
}

/**
 * Append the decision `given` to `key`'s Decisions, holding the ticket's Decisions lock (`decisions-lock.ts`) for the read and the write: the one way a route that records a person's decision before it acts writes it
 * (this route, and A11-476's state and link routes). A ticket whose Decisions another write holds is a 409; otherwise as {@link decisionRoute} answers.
 */
export async function recordDecision(deps: DecisionDeps, key: string, given: Readonly<{ text: string; who?: string }>): Promise<[number, unknown]> {
  if (!holdDecisions(key)) return [409, { error: DECISIONS_BUSY(key) }];
  try {
    return await writeDecision(deps, key, given);
  } finally {
    releaseDecisions(key);
  }
}

/** Append `text` to `key`'s Decisions, read fresh from the tracker; a decision that is already the latest entry is not written again. Answers the status and what was done or why not. */
async function writeDecision(deps: DecisionDeps, key: string, given: Readonly<{ text: string; who?: string }>): Promise<[number, unknown]> {
  const { source, now } = deps;
  if (source.updateTicketText === undefined) return [400, { error: `this tracker cannot edit ${key}'s text, so the decision cannot be recorded` }];
  let fresh: Awaited<ReturnType<TicketSource["read"]>>;
  try {
    fresh = await source.read(key);
  } catch (err) {
    return [503, { error: `could not read ${key} from the tracker (${firstLine(err)}): nothing was recorded` }];
  }
  if (fresh === null) return [404, { error: `the tracker has no ticket ${key}` }];
  const entered = withDecision(fresh.description, { text: given.text.trim(), who: await nameOf(source, given.who), date: dateOf(now()) });
  if (entered.added) {
    try {
      await source.updateTicketText(key, { description: entered.description });
    } catch (err) {
      return [502, { error: `${key}'s Decisions could not be written (${firstLine(err)}): nothing was recorded` }];
    }
  }
  const written: DecisionWritten = { key, added: entered.added, heading: entered.heading };
  return [200, written];
}

/** Why the request itself is refused, or null: `text` is a string of at most {@link ANSWER_CHARS} characters with something in it, and `who`, when given, one line of at most {@link WHO_CHARS}. PURE. */
function requestRefusal(body: Readonly<Record<string, unknown>>): string | null {
  const { text, who } = body;
  if (typeof text !== "string" || text.trim() === "") return "text must be the decision, and it is empty";
  if (text.trim().length > ANSWER_CHARS) return `the decision is over ${ANSWER_CHARS} characters`;
  if (who !== undefined && (typeof who !== "string" || badName(who))) return `who is one line of at most ${WHO_CHARS} characters`;
  return null;
}
