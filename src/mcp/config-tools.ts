// @ts-check
// module: `agent-org mcp`'s config (A11-504) -- a host setting read by dotted path, or one key of `host.json` set, through the board's own routes
//
// NO SSH FOR A HOST SETTING. On 2026-12-05 setting `tickets.providers.tracker.ticketLabel` took ssh and a hand edit of `host.json`. `config` reads the board's `GET /api/settings/keys` and sets through its
// `POST /api/settings/set` (`settings-key-route.ts`), which masks secrets and key paths before they leave the instance, records the change in the named ticket's Decisions before it writes, and writes through the
// Settings page's own writer (backup, mode kept, the whole file checked). A refusal is the route's own sentence.
//
// A SET WITHOUT `confirm: true` IS A PREVIEW: the route is still called, so the person sees the old and new values, and any danger, before they confirm. A key read only when the board starts says so, and names
// `restart_board`, which puts it in force.
import type { Applies } from "../ticket-mode/config-schema.ts";
import type { KeyRow, KeySet, KeysRead } from "../ticket-mode/settings-key-route.ts";
import { actionTool } from "./action-tools.ts";
import { type Args, DETAIL_SCHEMA, KEY_SCHEMA, keyArg, objectSchema, optionalFlag, optionalText, textArg, wantsDetail } from "./args.ts";
import type { BoardClient } from "./board-client.ts";
import { CONCISE_BYTES, detailText, fitLines } from "./cap.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";

/** What `config` needs: the board. */
export type ConfigDeps = Readonly<{ board: BoardClient }>;

/** What a key read only when the board starts needs, as the concise answer says it. */
export const BOARD_START = "read only when the board starts: restart_board puts a change in force";
/** What a unit's key needs beyond its own sentence. */
const NOT_BY_RESTART = "restart_board alone does not put it in force";

const bytesOf = (text: string): number => Buffer.byteLength(text, "utf8");

/** The config tool, over `deps`. */
export function configTools(deps: ConfigDeps): Tool[] {
  return [
    actionTool({ name: "config", title: "Read or set a host setting", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      inputSchema: objectSchema({
        path: { type: "string", description: "a dotted path of the settings, such as tickets.providers.tracker or tickets.providers.tracker.ticketLabel; every setting when left out of a read" },
        set: { description: "the value to set the key at path to: any JSON value. Leave it out to read" },
        ticket: { ...KEY_SCHEMA, description: "with set: the ticket whose Decisions record the change, before it is written" },
        reason: { type: "string", description: "with set: why, in the person's words (at most 4000 characters)" },
        who: { type: "string", description: "with set: the name the Decisions entry is headed with; the tracker's name for the key's person when left out" },
        confirm: { type: "boolean", description: "with set: true writes the key; without it the change is only previewed" },
        detail: DETAIL_SCHEMA,
      }),
      description: "Read the host's settings by dotted path, as the Settings page shows them: secrets and key paths are masked, and each key says what puts a change in force. With set, ticket and confirm: true, "
        + "set one key of host.json: the old and new value are recorded in the ticket's Decisions first, the old file is kept as host.json.bak, the file keeps its mode, and a value the config's readers "
        + "refuse writes nothing. Without confirm: true, a set is a preview. A key read only when the board starts names restart_board." },
    (args) => (args.set === undefined ? readKeys(deps, args) : setKey(deps, args))),
  ];
}

/** `config(path, set, ticket, reason?, who?, confirm?)`: one key of `host.json` previewed, or, with `confirm: true`, recorded in the ticket's Decisions and written. */
async function setKey(deps: ConfigDeps, args: Args): Promise<ToolAnswer> {
  const key = textArg(args, "path");
  const ticket = keyArg(args, "ticket");
  const reason = optionalText(args, "reason");
  const who = optionalText(args, "who");
  const confirm = optionalFlag(args, "confirm") === true;
  const set = (await deps.board.send("/api/settings/set", { key: key.trim(), value: args.set, ticket, ...(reason === undefined ? {} : { reason }), ...(who === undefined ? {} : { who }), confirm })) as KeySet;
  return { text: wantsDetail(args) ? detailText(set) : conciseSet(set) };
}

/** The concise answer of a set: what was written and where it was recorded, the preview and how to confirm it, or that the key already holds the value. PURE. */
function conciseSet(set: KeySet): string {
  const change = `${set.key} in host.json from ${set.old} to ${set.new}`;
  if (!set.changed) return `${set.key} is already ${set.new}: nothing was written, and no decision was recorded`;
  if (set.written) return [`set ${change}`, `recorded the decision in ${set.ticket}'s Decisions under "${set.heading ?? ""}"; the old file is kept at ${set.backup ?? "host.json.bak"}`, afterSet(set)].join("\n");
  return [`would set ${change}`, ...(set.dangerous === null ? [] : [`dangerous: ${set.dangerous}`]), set.inForce,
    `nothing written: call again with confirm: true, which records the change in ${set.ticket}'s Decisions first`].join("\n");
}

/** What a written key needs to be in force, after the set: `restart_board` for a key read when the board starts. PURE. */
function afterSet(set: KeySet): string {
  if (set.applies === "board") return "read only when the board starts: run restart_board to put it in force";
  return inForceLine(set.applies, set.inForce) ?? set.inForce;
}

/** The sentence that says what puts a key of `applies` in force, from its schema's `inForce`, or null for one in force now or not changed here. PURE. */
function inForceLine(applies: Applies | null, inForce: string | null): string | null {
  if (applies === "board") return BOARD_START;
  if (applies === "unit") return `${inForce ?? "in force after the units are reinstalled and restarted."} ${NOT_BY_RESTART}`;
  if (applies === "none") return inForce;
  return null;
}

/** `config(path?, detail?)`: the settings at or under `path`, or every one. */
async function readKeys(deps: ConfigDeps, args: Args): Promise<ToolAnswer> {
  const path = optionalText(args, "path");
  const read = (await deps.board.read(`/api/settings/keys${path === undefined || path.trim() === "" ? "" : `?path=${encodeURIComponent(path.trim())}`}`)) as KeysRead;
  if (wantsDetail(args)) return { text: detailText(read, [{ path: ["rows"], drop: "back", get: () => "config with a narrower path" }]) };
  return { text: conciseKeys(read) };
}

/** The concise read: one line per row, then what puts them in force, within the cap; or that no setting is at the path, with the keys near it. PURE. */
function conciseKeys(read: KeysRead): string {
  if (read.rows.length === 0) return `no setting at ${read.path ?? "the host"}${read.near.length === 0 ? "" : `; keys that start alike: ${read.near.join(", ")}`}`;
  const head = `${read.rows.length} setting${read.rows.length === 1 ? "" : "s"}${read.path === null ? "" : ` at ${read.path}`}:`;
  const footer = inForceLines(read.rows).join("\n");
  const lines = read.rows.map(({ key, value, source }) => `${key} = ${value} (${source})`);
  const body = fitLines(head, lines, CONCISE_BYTES - (footer === "" ? 0 : bytesOf(footer) + 1));
  return footer === "" ? body : `${body}\n${footer}`;
}

/** What puts the rows in force: each distinct sentence once, prefixed with how many rows it is for when it is not all of them. PURE. */
function inForceLines(rows: readonly KeyRow[]): string[] {
  const counts = new Map<string, number>();
  for (const { applies, inForce } of rows) {
    const line = inForceLine(applies, inForce);
    if (line !== null) counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return [...counts].map(([line, count]) => (count === rows.length ? line : `${count} of these: ${line}`));
}
