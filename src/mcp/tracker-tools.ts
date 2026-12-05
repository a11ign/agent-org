// @ts-check
// module: the MCP server's tracker tools (A11-476): file_ticket, comment, set_state, link and unlink (A11-507)
//
// EACH WRITE IS THE BOARD'S TRACKER ADAPTER'S, NEVER A TRACKER CLIENT OF THE SERVER'S. A tool sends its write to the board's `/api/tracker/` route (`tracker-write-route.ts`), which writes through the enabled tracker's
// source: agent-org is tracker-agnostic, and this server holds no tracker key. A refusal is the route's own sentence, unchanged.
//
// EACH NEEDS `confirm: true`, refused here with the sentence every action tool uses (`confirmRefusal`), and checked again by the route. `set_state`, `link` and `unlink` take the person's `reason`, which the route records in the
// ticket's Decisions before it acts; `file_ticket` puts its entry in the new ticket's own description. Every answer is one line.
//
// A RUN NEVER REACHES THEM: the server refuses to start under `AGENT_ORG_TICKET`, the hook refuses this server's tools (`tool-names.ts`) and the `/api/tracker/` routes.
import { LINK_KINDS, PRIORITIES } from "../ticket-mode/source.ts";
import { LINK_WORDS } from "../ticket-mode/tracker-write-route.ts";
import { actionTool } from "./action-tools.ts";
import { type Args, CONFIRM_SCHEMA, confirmRefusal, KEY_SCHEMA, keyArg, objectSchema, optionalText, textArg } from "./args.ts";
import type { BoardClient } from "./board-client.ts";
import { oneLine } from "./cap.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";

/** What the tracker tools need: the board. */
export type TrackerToolDeps = Readonly<{ board: BoardClient }>;

/** What the routes answer that the tools read. */
type Filed = Readonly<{ key: string; url: string; team: string; label: string; title: string }>;
type Moved = Readonly<{ from: string; to: string; heading?: string }>;
type Linked = Readonly<{ added: boolean; heading?: string }>;
type Unlinked = Readonly<{ removed: boolean; heading?: string }>;

/** The writes change the tracker, which is outside the board; `set_state` can cancel a ticket and `unlink` removes a relation, so each is marked destructive. */
const WRITES_TRACKER = { readOnlyHint: false, destructiveHint: false, openWorldHint: true } as const;
const DESTRUCTIVE_WRITE = { readOnlyHint: false, destructiveHint: true, openWorldHint: true } as const;

const WHO_SCHEMA = { type: "string", description: "the name the Decisions entry is headed with; the tracker's name for the key's person when left out" } as const;
const OTHER_SCHEMA = { ...KEY_SCHEMA, description: "the other ticket's key" } as const;
const KIND_SCHEMA = { type: "string", enum: [...LINK_KINDS], description: "blocks: key blocks other; related; duplicate: key is a duplicate of other" } as const;
const REASON_SCHEMA = { type: "string", description: "why, in the person's words: recorded in the ticket's Decisions before the write (at most 4000 characters)" } as const;

/** `body` with `who` when the call gave one. */
const withWho = (args: Args, body: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> => {
  const who = optionalText(args, "who");
  return who === undefined ? body : { ...body, who };
};

/** The tracker path of `key`'s write `verb`. */
const pathOf = (key: string, verb: string): string => `/api/tracker/${encodeURIComponent(key)}/${verb}`;

/** The tracker tools, over `deps`. */
export function trackerTools(deps: TrackerToolDeps): Tool[] {
  return [
    actionTool({ name: "file_ticket", title: "File a ticket", annotations: WRITES_TRACKER,
      inputSchema: objectSchema({ title: { type: "string", description: "the ticket's title, one line of at most 200 characters" }, description: { type: "string", description: "the ticket's description, in markdown" },
        priority: { type: "string", enum: [...PRIORITIES], description: "the ticket's priority; none when left out" }, parent: { ...KEY_SCHEMA, description: "the key of the ticket this one is part of, such as A11-475" },
        who: WHO_SCHEMA, confirm: CONFIRM_SCHEMA }, ["title", "description", "confirm"]),
      description: "File a ticket in the tracker through the board's tracker adapter, in the parent's team (else tickets.pick's team, else the workspace's only one), with the instance's ticket label "
        + "(tickets.providers.tracker.ticketLabel) and a Decisions entry saying it was filed here. Refused, filing nothing, when that label is unset or the team lacks it. Needs confirm: true." }, (args) => fileTicket(deps, args)),
    actionTool({ name: "comment", title: "Comment on a ticket", annotations: WRITES_TRACKER,
      inputSchema: objectSchema({ key: KEY_SCHEMA, body: { type: "string", description: "the comment, in markdown" }, confirm: CONFIRM_SCHEMA }, ["key", "body", "confirm"]),
      description: "Post a comment on a ticket through the board's tracker adapter. The comment is its own record, so no Decisions entry is written. Needs confirm: true." }, (args) => commentOn(deps, args)),
    actionTool({ name: "set_state", title: "Move a ticket", annotations: DESTRUCTIVE_WRITE,
      inputSchema: objectSchema({ key: KEY_SCHEMA, state: { type: "string", description: "the name of a state of the ticket's team, such as Todo, In Progress or Canceled" },
        reason: REASON_SCHEMA, who: WHO_SCHEMA, confirm: CONFIRM_SCHEMA }, ["key", "state", "reason", "confirm"]),
      description: "Move a ticket to the state of that name in its team, through the board's tracker adapter. Records \"Moved to <state>: <reason>\" in the ticket's Decisions first; if that cannot be written, "
        + "nothing moves. A name the team lacks is refused with the team's state names. Needs confirm: true." }, (args) => setState(deps, args)),
    actionTool({ name: "link", title: "Link two tickets", annotations: WRITES_TRACKER,
      inputSchema: objectSchema({ key: KEY_SCHEMA, other: OTHER_SCHEMA, kind: KIND_SCHEMA, reason: REASON_SCHEMA, who: WHO_SCHEMA, confirm: CONFIRM_SCHEMA }, ["key", "other", "kind", "reason", "confirm"]),
      description: "Relate two tickets through the board's tracker adapter: key blocks other, they are related, or key is a duplicate of other. Records the relation and the reason in key's Decisions first; "
        + "a relation the tracker already has is not written again. Needs confirm: true." }, (args) => link(deps, args)),
    actionTool({ name: "unlink", title: "Remove a relation between two tickets", annotations: DESTRUCTIVE_WRITE,
      inputSchema: objectSchema({ key: KEY_SCHEMA, other: OTHER_SCHEMA, kind: KIND_SCHEMA, reason: REASON_SCHEMA, who: WHO_SCHEMA, confirm: CONFIRM_SCHEMA }, ["key", "other", "kind", "reason", "confirm"]),
      description: "Remove a relation link made, through the board's tracker adapter, such as a stale blocker: kind means what it means to link (blocks: key blocks other). Records \"Removed the relation: ...\" and the reason "
        + "in key's Decisions first; if that cannot be written, nothing is removed. Says so when the tracker had no such relation. Needs confirm: true." }, (args) => unlink(deps, args)),
  ];
}

/** `unlink(key, other, kind, reason, who?, confirm)` of `args`, sent to the board of `deps`: the decision recorded, then the relation removed, or the answer that there was none. */
async function unlink(deps: TrackerToolDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const other = keyArg(args, "other");
  const kind = choiceArg(args, "kind", LINK_KINDS);
  const reason = textArg(args, "reason");
  const said = `${key} ${LINK_WORDS[kind]} ${other}`;
  const unconfirmed = confirmRefusal(args, `removing the relation ${said}`);
  if (unconfirmed !== null) return unconfirmed;
  const unlinked = (await deps.board.send(pathOf(key, "unlink"), withWho(args, { other, kind, reason, confirm: true }))) as Unlinked;
  return { text: unlinked.removed ? `removed: ${said}; recorded the decision` : `no relation: ${said} was not in the tracker, so nothing was removed; recorded the decision` };
}

/** `link(key, other, kind, reason, who?, confirm)`: the decision recorded, then the relation made, unless the tracker has it already. */
async function link(deps: TrackerToolDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const other = keyArg(args, "other");
  const kind = choiceArg(args, "kind", LINK_KINDS);
  const reason = textArg(args, "reason");
  const said = `${key} ${LINK_WORDS[kind]} ${other}`;
  const unconfirmed = confirmRefusal(args, `recording that ${said}`);
  if (unconfirmed !== null) return unconfirmed;
  const linked = (await deps.board.send(pathOf(key, "link"), withWho(args, { other, kind, reason, confirm: true }))) as Linked;
  return { text: linked.added ? `${said}; recorded the decision` : `already linked: ${said}; recorded the decision` };
}

/** `args[name]` when it is one of `names`, else `fallback` when it is not given. THROWS a sentence naming the choices otherwise. */
function choiceArg<T extends string>(args: Args, name: string, names: readonly T[], fallback?: T): T {
  const value = args[name];
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "string" || !(names as readonly string[]).includes(value)) throw new Error(`${name} must be one of ${names.join(", ")}`);
  return value as T;
}

/** `set_state(key, state, reason, who?, confirm)`: the decision recorded, then the ticket moved to the state of that name. */
async function setState(deps: TrackerToolDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const state = textArg(args, "state");
  const reason = textArg(args, "reason");
  const unconfirmed = confirmRefusal(args, `moving ${key} to ${oneLine(state, 40)}`);
  if (unconfirmed !== null) return unconfirmed;
  const moved = (await deps.board.send(pathOf(key, "state"), withWho(args, { state, reason, confirm: true }))) as Moved;
  return { text: moved.from === moved.to ? `${key} is already in ${moved.to}: nothing was moved; recorded the decision` : `moved ${key} from ${moved.from} to ${moved.to}; recorded the decision` };
}

/** `comment(key, body, confirm)`: one comment posted on the ticket. */
async function commentOn(deps: TrackerToolDeps, args: Args): Promise<ToolAnswer> {
  const key = keyArg(args);
  const body = textArg(args, "body");
  const unconfirmed = confirmRefusal(args, `commenting on ${key}`);
  if (unconfirmed !== null) return unconfirmed;
  await deps.board.send(pathOf(key, "comment"), { body, confirm: true });
  return { text: `commented on ${key}` };
}

/** `file_ticket(title, description, priority?, parent?, who?, confirm)`: a ticket filed in the instance's team with its ticket label. */
async function fileTicket(deps: TrackerToolDeps, args: Args): Promise<ToolAnswer> {
  const title = textArg(args, "title");
  const description = textArg(args, "description");
  const priority = choiceArg(args, "priority", PRIORITIES, "none");
  const parent = args.parent === undefined ? undefined : keyArg(args, "parent");
  const unconfirmed = confirmRefusal(args, `filing "${oneLine(title, 80)}"`);
  if (unconfirmed !== null) return unconfirmed;
  const filed = (await deps.board.send("/api/tracker/tickets", withWho(args, { title, description, priority, ...(parent === undefined ? {} : { parent }), confirm: true }))) as Filed;
  return { text: `filed ${filed.key} "${oneLine(filed.title, 90)}" in ${filed.team} with label ${filed.label}: ${filed.url}` };
}
