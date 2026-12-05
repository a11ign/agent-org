// @ts-check
/**
 * A person's read of one ticket's own text through the board (A11-507): `GET /api/tracker/<KEY>/text`, the ticket's title, address, state and description, and its comments, oldest first.
 *
 * THE BOARD'S TRACKER ADAPTER, NEVER A CLIENT OF ITS OWN. `agent-org mcp`'s `ticket` reads here with `text: true`, or for a ticket with no run on the board, and the route reads through the enabled tracker's source
 * (`TicketSource.read`, and `readComments` of contract 1.8 where the source has it): agent-org is tracker-agnostic, and the MCP server holds no tracker key.
 *
 * THE DESCRIPTION IS THE ANSWER. It holds the ticket's Decisions, which is what a person's session reads this for, so comments that cannot be read do not fail the read: the answer says `comments: null`, and why
 * under `commentsFailure` when the tracker refused them.
 *
 * IT LIVES IN `MCP_ROUTES`. It only reads, so the ticket hook lets it through, unlike the tracker writes beside it; a run reaches it only through the person's key, which the hook refuses.
 */
import { firstLine } from "./decision-route.ts";
import type { Ticket, TicketComment, TicketSource } from "./source.ts";

/** What the route reads through: the enabled tracker's source. */
export type TrackerReadDeps = Readonly<{ source: TicketSource }>;

/** A request as the route reads it: its method and its path. */
export type TrackerReadRequest = Readonly<{ method: string; path: string }>;

/** The comments as the route answers them: every one, oldest first, and whether the tracker gave them all. */
export type TextComments = Readonly<{ items: readonly TicketComment[]; complete: boolean }>;

/** The answer: the ticket's own fields, and its comments, or null with why when they were not read. */
export type TicketTextRead = Readonly<{ key: string; title: string; url: string; status: string; description: string; comments: TextComments | null; commentsFailure?: string }>;

type Answer = [number, unknown];

const TEXT_PATH = /^\/api\/tracker\/([A-Za-z0-9_-]+)\/text$/;

/** `comments` oldest first, by the ISO time each was written; comments of one time keep the tracker's order. PURE. */
const oldestFirst = (comments: readonly TicketComment[]): TicketComment[] => [...comments].sort((first, second) => first.createdAt.localeCompare(second.createdAt));

/** The text route over `deps`, for a request of `method` and `path`: its answer for `GET` of a ticket's text, undefined for any other request. */
export async function trackerReadRoute(deps: TrackerReadDeps, { method, path }: TrackerReadRequest): Promise<Answer | undefined> {
  const asked = method === "GET" ? TEXT_PATH.exec(path) : null;
  return asked === null ? undefined : textOf(deps.source, asked[1]);
}

/** `key`'s ticket as the tracker behind `source` holds it, with its comments: a 404 when it has no such ticket, and a 503 with its first line when it cannot be read. */
async function textOf(source: TicketSource, key: string): Promise<Answer> {
  try {
    return await answerOf(source, key, await source.read(key));
  } catch (err) {
    return [503, { error: `could not read ${key} from the tracker: ${firstLine(err)}` }];
  }
}

/** The answer for `ticket`, as `source` read it for `key`: a 404 when it is null, else its fields and its comments. */
async function answerOf(source: TicketSource, key: string, ticket: Ticket | null): Promise<Answer> {
  if (ticket === null) return [404, { error: `the tracker has no ticket ${key}` }];
  const { title, url, status, description } = ticket;
  return [200, { key: ticket.key, title, url, status, description, ...(await commentsOf(source, ticket.key)) }];
}

/** `key`'s comments through `source`, oldest first; null when the source reads none. */
const commentsOf = (source: TicketSource, key: string): Promise<Pick<TicketTextRead, "comments" | "commentsFailure">> =>
  source.readComments === undefined ? Promise.resolve({ comments: null }) : readCommentsOf(source, key);

/** `key`'s comments through `source`'s `readComments`, oldest first; null with the tracker's first line when it refused them. */
async function readCommentsOf(source: TicketSource, key: string): Promise<Pick<TicketTextRead, "comments" | "commentsFailure">> {
  try {
    const { comments, complete } = await source.readComments!(key);
    return { comments: { items: oldestFirst(comments), complete } };
  } catch (err) {
    return { comments: null, commentsFailure: firstLine(err) };
  }
}
