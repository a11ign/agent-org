// @ts-check
// module: a person's tracker writes through the board (A11-476) -- `POST /api/tracker/tickets`, `/api/tracker/<KEY>/comment`, `/state`, `/link` and `/unlink` (A11-507)
//
// THE BOARD'S TRACKER ADAPTER, NEVER A CLIENT OF ITS OWN. The MCP server's `file_ticket`, `comment`, `set_state`, `link` and `unlink` send here, and each route writes through the enabled tracker's source (`TicketSource`, contract
// 1.10, and 1.12 for `unlink`), as the decision route does: agent-org is tracker-agnostic, and the MCP server holds no tracker key. A tracker whose plugin lacks the write is a 400 that says so.
//
// EACH WRITE NEEDS `confirm: true`, checked here a second time behind the MCP's own check, so a script that calls the route by hand cannot write on a default.
//
// THE PERSON'S DECISION IS RECORDED BEFORE THE WRITE (A11-475's rule). A state move, a link and an unlink write `<KEY>`'s Decisions first, through `recordDecision` and its lock; when that fails, nothing acts. A filed ticket carries its
// entry in the description it is created with, so the record exists from its first moment. A comment is its own record on the ticket and writes no Decisions entry (a reviewer may change that by calling `recordDecision`).
//
// IT LIVES UNDER `/api/tracker/`, WHICH THE TICKET HOOK REFUSES TO EVERY RUN (`BOARD_ROUTE_REFUSAL`): runs never write the tracker this way, and workers never call these routes: the board files their findings through `fileWith` (A11-554).
import { WHO_CHARS, withDecision } from "./answer-decision.ts";
import { firstLine, recordDecision } from "./decision-route.ts";
import { badName, dateOf, nameOf } from "./pool-answer.ts";
import { type FiledTicket, LINK_KINDS, type LinkKind, PRIORITIES, type Priority, type TicketSource } from "./source.ts";

/**
 * What the routes write through, and the clock a Decisions entry is dated by. `noteRefused` is told the tracker's words when it refuses a new ticket for its plan's limit, and `noteFiled` when it files one (A11-535), so
 * the board reports a full tracker at once and stops once it takes tickets again; a board that reports none passes neither. Each answers null once recorded, else the sentence why not, which the answer carries: the
 * answer is still the tracker's.
 */
export type TrackerWriteDeps = Readonly<{ source: TicketSource; now: () => number; noteRefused?: (message: string) => string | null; noteFiled?: () => string | null }>;

/** The words a tracker refuses a new ticket with when its plan's limit is reached: Linear's "usage limit exceeded" (2026-12-05). */
export const LIMIT_REFUSAL = /usage limit exceeded/i;

type Body = Readonly<Record<string, unknown>>;
/** What a route answers: the status, and the body. */
export type Answer = [number, unknown];

/** The most characters of a title (one line), and of a description or a comment. */
export const TITLE_CHARS = 200;
export const TEXT_CHARS = 50_000;
/** The most characters of the reason a state move, a link or an unlink is recorded with: a Decisions entry's limit. */
const REASON_CHARS = 4_000;
const TICKET_KEY = /^[A-Za-z0-9_-]+$/;

/** How a relation reads in a Decisions entry and an answer. */
export const LINK_WORDS: Readonly<Record<LinkKind, string>> = { blocks: "blocks", related: "is related to", duplicate: "is a duplicate of" };

const refuse = (status: number, error: string): Answer => [status, { error }];
const isText = (value: unknown, most: number): value is string => typeof value === "string" && value.trim() !== "" && value.length <= most;
const isLine = (value: unknown, most: number): value is string => isText(value, most) && !/[\r\n]/.test(value);

/** `body.who` when it is given. PURE. */
export const whoOf = (body: Body): Readonly<{ who?: string }> => (typeof body.who === "string" ? { who: body.who } : {});

/** Whether `value` is a ticket's key, or not given at all. PURE. */
const isKeyOrNone = (value: unknown): boolean => value === undefined || value === null || (typeof value === "string" && TICKET_KEY.test(value));

/**
 * The tracker write routes: `POST /api/tracker/tickets` files a ticket, and `POST /api/tracker/<KEY>/comment`, `/state`, `/link` and `/unlink` comment on, move, relate and unrelate one. Undefined for any other request. A malformed
 * request, a missing `confirm: true` or a tracker without the write is a 400, a ticket the tracker does not have a 404, a ticket whose Decisions another write holds a 409, a write the tracker refuses a 502 with its
 * own sentence, and a tracker that cannot be read a 503.
 */
export async function trackerWriteRoute(deps: TrackerWriteDeps, method: string, path: string, body: Body): Promise<Answer | undefined> {
  if (method !== "POST" || !path.startsWith("/api/tracker/")) return undefined;
  if (path === "/api/tracker/tickets") return fileTicket(deps, body);
  const write = /^\/api\/tracker\/([A-Za-z0-9_-]+)\/(comment|state|link|unlink)$/.exec(path);
  if (write === null) return undefined;
  const [, key, verb] = write;
  if (verb === "comment") return commentOn(deps, key, body);
  if (verb === "state") return moveState(deps, key, body);
  if (verb === "unlink") return unlinkTickets(deps, key, body);
  return linkTickets(deps, key, body);
}

/**
 * `POST /api/tracker/<KEY>/unlink` with `body` `{ other, kind, reason, who?, confirm }` (A11-507): `Removed the relation: <KEY> <relation> <OTHER>: <reason>` recorded in `key`'s Decisions through `deps`, then the
 * relation removed through its source. A relation the tracker does not have answers `removed: false`, with the decision still recorded.
 */
async function unlinkTickets(deps: TrackerWriteDeps, key: string, body: Body): Promise<Answer> {
  const refusal = relationRefusal(body, `removing a relation of ${key}`);
  if (refusal !== null) return refuse(400, refusal);
  const { source } = deps;
  if (source.unlink === undefined) return refuse(400, `this instance's tracker cannot remove a relation: nothing was recorded or removed on ${key}`);
  const { other, kind } = body as Readonly<{ other: string; kind: LinkKind }>;
  const unchecked = await relationOtherRefusal(source, { key, other }, "nothing was recorded or removed");
  if (unchecked !== null) return unchecked;
  const said = `${key} ${LINK_WORDS[kind]} ${other}`;
  return decidedThen(deps, key, { text: `Removed the relation: ${said}: ${(body.reason as string).trim()}`, ...whoOf(body) },
    async () => ({ other, kind, ...(await source.unlink!(key, other, kind)) }), `did not remove the relation: ${said}`);
}

/** Why a link's or an unlink's `body` is refused before anything is read: what {@link commonRefusal} refuses for `what`, an `other` that is no key, a kind not of {@link LINK_KINDS}, or no reason. Null when none. PURE. */
function relationRefusal(body: Body, what: string): string | null {
  return commonRefusal(body, what)
    ?? (typeof body.other === "string" && TICKET_KEY.test(body.other) ? null : "other must be a ticket's key, such as A11-475")
    ?? ((LINK_KINDS as readonly unknown[]).includes(body.kind) ? null : `kind must be one of ${LINK_KINDS.join(", ")}`)
    ?? (isText(body.reason, REASON_CHARS) ? null : `reason must say why, in at most ${REASON_CHARS} characters`);
}

/**
 * The refusal of a relation between the `pair`'s `key` and `other`, ending in `then`: `other` is `key` itself (400), or a ticket the tracker behind `source` lacks (404, or 503 when it cannot be read). Null when neither.
 */
async function relationOtherRefusal(source: TicketSource, { key, other }: Readonly<{ key: string; other: string }>, then: string): Promise<Answer | null> {
  if (other.toUpperCase() === key.toUpperCase()) return refuse(400, `a ticket is not linked to itself: ${key}`);
  return refusalIfMissing(source, other, then);
}

/** `POST /api/tracker/<KEY>/link` with `{ other, kind, reason, who?, confirm }`: `<KEY> <relation> <OTHER>: <reason>` recorded in the Decisions, then the relation made. */
async function linkTickets(deps: TrackerWriteDeps, key: string, body: Body): Promise<Answer> {
  const refusal = relationRefusal(body, `linking ${key}`);
  if (refusal !== null) return refuse(400, refusal);
  const { source } = deps;
  if (source.link === undefined) return refuse(400, `this instance's tracker cannot relate tickets: nothing was recorded or linked on ${key}`);
  const { other, kind } = body as Readonly<{ other: string; kind: LinkKind }>;
  const absent = await relationOtherRefusal(source, { key, other }, "nothing was recorded or linked");
  if (absent !== null) return absent;
  const said = `${key} ${LINK_WORDS[kind]} ${other}`;
  return decidedThen(deps, key, { text: `${said}: ${(body.reason as string).trim()}`, ...whoOf(body) }, async () => ({ other, kind, ...(await source.link!(key, other, kind)) }), `did not record that ${said}`);
}

/** The refusal when the tracker lacks `key`, or null when it has it: the refusal (404 for no ticket, 503 for a tracker that cannot be read). */
async function refusalIfMissing(source: TicketSource, key: string, then: string): Promise<Answer | null> {
  try {
    return (await source.read(key)) === null ? refuse(404, `the tracker has no ticket ${key}: ${then}`) : null;
  } catch (err) {
    return refuse(503, `could not read ${key} from the tracker (${firstLine(err)}): ${then}`);
  }
}

/** The decision recorded in `key`'s Decisions, then `act`: what the decision route refused, else what `act` answered, else the tracker's refusal, saying the decision was written. */
async function decidedThen(deps: TrackerWriteDeps, key: string, decision: Readonly<{ text: string; who?: string }>, act: () => Promise<Record<string, unknown>>, refused: string): Promise<Answer> {
  const [status, written] = await recordDecision(deps, key, decision);
  if (status !== 200) return [status, written];
  const { heading } = written as { heading: string };
  try {
    return [200, { key, heading, ...(await act()) }];
  } catch (err) {
    return refuse(502, `the decision was recorded in ${key}'s Decisions under "${heading}", but the tracker ${refused}: ${firstLine(err)}`);
  }
}

/** Why `body` is refused before anything else is read: no `confirm: true`, or a `who` that is not one short line. Null when neither. PURE. */
export function commonRefusal(body: Body, what: string): string | null {
  if (body.confirm !== true) return `refused: ${what} needs confirm: true, so it is never done by a default or a guess`;
  if (body.who !== undefined && (typeof body.who !== "string" || badName(body.who))) return `who is one line of at most ${WHO_CHARS} characters`;
  return null;
}

/** `POST /api/tracker/<KEY>/state` with `{ state, reason, who?, confirm }`: `Moved to <state>: <reason>` recorded in the Decisions, then the ticket moved. */
async function moveState(deps: TrackerWriteDeps, key: string, body: Body): Promise<Answer> {
  const refusal = commonRefusal(body, `moving ${key}`)
    ?? (isLine(body.state, TITLE_CHARS) ? null : "state must be the name of a state of the ticket's team, on one line")
    ?? (isText(body.reason, REASON_CHARS) ? null : `reason must say why, in at most ${REASON_CHARS} characters`);
  if (refusal !== null) return refuse(400, refusal);
  const { source } = deps;
  if (source.setState === undefined) return refuse(400, `this instance's tracker cannot move a ticket to a named state: nothing was recorded or moved on ${key}`);
  const state = (body.state as string).trim();
  return decidedThen(deps, key, { text: `Moved to ${state}: ${(body.reason as string).trim()}`, ...whoOf(body) }, async () => ({ ...(await source.setState!(key, state)) }), `did not move ${key} to ${state}`);
}

/** `POST /api/tracker/<KEY>/comment` with `{ body, confirm }`: one comment posted on the ticket. */
async function commentOn(deps: TrackerWriteDeps, key: string, body: Body): Promise<Answer> {
  const refusal = commonRefusal(body, `commenting on ${key}`) ?? (isText(body.body, TEXT_CHARS) ? null : `body must be the comment, of at most ${TEXT_CHARS} characters, and it is empty or longer`);
  if (refusal !== null) return refuse(400, refusal);
  const { source } = deps;
  if (source.comment === undefined) return refuse(400, `this instance's tracker cannot post comments: nothing was posted on ${key}`);
  const absent = await refusalIfMissing(source, key, "nothing was posted");
  if (absent !== null) return absent;
  try {
    await source.comment(key, body.body as string);
  } catch (err) {
    return refuse(502, `the tracker did not post the comment on ${key}: ${firstLine(err)}`);
  }
  return [200, { key }];
}

/** `POST /api/tracker/tickets` with `{ title, description, priority?, parent?, who?, confirm }`: the ticket filed, its Decisions entry already in its description. */
async function fileTicket(deps: TrackerWriteDeps, body: Body): Promise<Answer> {
  const refusal = commonRefusal(body, "filing a ticket") ?? ticketRefusal(body);
  if (refusal !== null) return refuse(400, refusal);
  const { source } = deps;
  if (source.createTicket === undefined) return refuse(400, NO_FILING);
  const parent = typeof body.parent === "string" ? body.parent : null;
  const absent = parent === null ? null : await refusalIfMissing(source, parent, "nothing was filed");
  if (absent !== null) return absent;
  return fileWith(deps, { title: (body.title as string).trim(), description: body.description as string, priority: (body.priority as Priority | undefined) ?? "none", parent,
    who: await nameOf(source, whoOf(body).who), decision: "filed this ticket through agent-org mcp" });
}

/** The sentence for a tracker whose plugin cannot file. */
const NO_FILING = "this instance's tracker cannot file tickets (its plugin does not implement createTicket, tracker contract 1.10): nothing was filed";

/** What {@link fileWith} files: the ticket's fields, and the Decisions entry its description is created with (`decision` is the entry's text, `who` the name it is recorded under). */
export type TicketFiling = Readonly<{ title: string; description: string; priority: Priority; parent: string | null; who: string; decision: string }>;

/**
 * File `filing` through `deps`' tracker, the one write behind `file_ticket` and the board's own filings (A11-554): the ticket is created with its Decisions entry in its description, and with the instance's ticket label, which
 * `createTicket` gives it. A refusal for the plan's limit is told to `deps.noteRefused`, and a ticket filed to `deps.noteFiled`, as the tracker's full report needs (A11-535). Answers `[200, { key, url, team, label, title, heading }]` for the
 * ticket filed, `[400, { error }]` for a tracker that cannot file, and `[502, { error }]` for one that refused.
 */
export async function fileWith(deps: TrackerWriteDeps, filing: TicketFiling): Promise<Answer> {
  const { source, now } = deps;
  if (source.createTicket === undefined) return refuse(400, NO_FILING);
  const entered = withDecision(filing.description, { text: filing.decision, who: filing.who, date: dateOf(now()) });
  const { title, priority, parent } = filing;
  try {
    return filedAnswer(deps, { ...(await source.createTicket({ title, description: entered.description, priority, parent })), title }, entered.heading);
  } catch (err) {
    return refusedFiling(deps, firstLine(err));
  }
}

/** The answer to a ticket the tracker filed, `filed` with its title, under the Decisions `heading`: told to `deps`, which ends a report of a full tracker, and with a note when that could not be recorded. */
function filedAnswer(deps: TrackerWriteDeps, filed: FiledTicket & Readonly<{ title: string }>, heading: string): Answer {
  const unrecorded = deps.noteFiled?.() ?? null;
  return [200, { ...filed, heading, ...(unrecorded === null ? {} : { note: unrecorded }) }];
}

/** The answer to a ticket the tracker refused with `words`: a refusal for its plan's limit is told to `deps`, which reports it at once, and the answer says when that could not be recorded. */
function refusedFiling(deps: TrackerWriteDeps, words: string): Answer {
  const unrecorded = LIMIT_REFUSAL.test(words) ? deps.noteRefused?.(words) ?? null : null;
  return refuse(502, `the tracker did not file the ticket: ${words}${unrecorded === null ? "" : `; ${unrecorded}`}`);
}

/** Why a new ticket's fields are refused, or null. PURE. */
function ticketRefusal(body: Body): string | null {
  if (!isLine(body.title, TITLE_CHARS)) return `title must be one line of at most ${TITLE_CHARS} characters`;
  if (typeof body.description !== "string" || body.description.length > TEXT_CHARS) return `description must be text of at most ${TEXT_CHARS} characters`;
  if (body.priority !== undefined && !(PRIORITIES as readonly unknown[]).includes(body.priority)) return `priority must be one of ${PRIORITIES.join(", ")}`;
  if (!isKeyOrNone(body.parent)) return "parent must be a ticket's key, such as A11-475";
  return null;
}
