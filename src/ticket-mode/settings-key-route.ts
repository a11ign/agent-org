// @ts-check
// module: a person's read and change of one host setting through the board (A11-504) -- `GET /api/settings/keys?path=<dotted path>` and `POST /api/settings/set`
//
// NO SSH FOR A HOST SETTING. On 2026-12-05 `tickets.providers.tracker.ticketLabel` was unset, and setting it took ssh, a hand edit of `host.json` and a restart. `agent-org mcp`'s `config` reads and sets a key here.
//
// THE READ IS THE SETTINGS PAGE'S VIEW, MASKED HERE. The rows are `readSettingsView`'s, so a key reads as the page shows it. A secret's row, or a row whose key names a key path, token, secret or password, answers only
// whether it is set and, for a file, whether the file exists: a path to a key never leaves the instance through this route, and a secret's file is stat'ed, never read.
//
// THE SET IS THE PAGE'S OWN WRITER, IN A FIXED ORDER. It previews with `previewEdit`, so a value the readers refuse (a schema error above all) is refused before anything is recorded or written. Without
// `confirm: true` it answers the preview. With it, it records the old and new value in the named ticket's Decisions (`recordDecision`, A11-475's rule: record before acting), and only then saves with
// `saveEdit`, which backs the file up to `host.json.bak`, keeps its mode and checks the whole new file again. `confirm: true` is the person's confirmation of that one key, so a dangerous key is
// confirmed by the same call that the preview warned of. It writes with `plugins: true`, as `agent-org plugin` does, so a plugin's own setting the page keeps read-only (an object such as the tracker's
// `key`) can be set too. A plugin's block, its `provider` and `enabled`, and the exposure block are refused here before the preview (`PLUGIN_ONLY`): choosing or switching a plugin, and where the
// board is served, need `agent-org plugin`'s secret and tailnet steps. Any other key the page keeps read-only is refused with the page's sentence.
// Only `host.json`: a `project.json` save leaves the project's checkout dirty (`PROJECT_NOTE`).
//
// THE TICKET HOOK REFUSES BOTH PATHS TO EVERY RUN (`BOARD_SETTINGS_ROUTE_REFUSAL`): a worker never reads the host's settings through the person's key, nor changes one.
import type { Applies } from "./config-schema.ts";
import { type DecisionDeps, recordDecision } from "./decision-route.ts";
import { badName } from "./pool-answer.ts";
import { WHO_CHARS } from "./answer-decision.ts";
import { type ChangeShown, describedEntry, type EditFile, type EditOptions, type FileSystem, previewEdit, saveEdit, SettingsEditRefusal } from "./settings-edit.ts";
import type { Row, View } from "./settings-view.ts";

/** What the routes read and write through: the host file, the queue file (which says whether `tickets.max` is in force), the page's view, a stat, and the tracker the decision is recorded in. */
export type SettingsKeyDeps = Readonly<{
  hostPath: string;
  queuePath?: string;
  view: () => Promise<View>;
  exists: (path: string) => boolean;
  decision: DecisionDeps;
  fs?: FileSystem;
}>;

/** One setting as the read answers it: the page's words for its value, masked for a secret, where it comes from, and when a change to it is in force (null for a key the page does not change). */
export type KeyRow = Readonly<{ key: string; file: string; value: string; source: string; state: string; masked: boolean; applies: Applies | null; inForce: string | null; why: string | null }>;

/** What `GET /api/settings/keys` answers: the rows at or under `path` (every row when it names none), and, when none is, up to five keys that share its first segment. */
export type KeysRead = Readonly<{ path: string | null; rows: readonly KeyRow[]; near: readonly string[] }>;

/** What `POST /api/settings/set` answers: the change as previewed, and whether it was written, with its backup and the Decisions heading when it was. */
export type KeySet = Readonly<{ key: string; old: string; new: string; changed: boolean; applies: Applies; inForce: string; dangerous: string | null; written: boolean; ticket: string; heading?: string; backup?: string }>;

type Body = Readonly<Record<string, unknown>>;
type Answer = [number, unknown];

/** A key's last segment that names a secret or the path to one, whatever its schema says: a plugin's `key` object holds the path to its key file. */
const SECRET_NAME = /^key$|(keyPath|secretPath|token|secret|password)$/i;
/** The keys only `agent-org plugin` sets, though `plugins: true` would write them: a plugin's block, its `provider` and `enabled`, and anything in the exposure block. */
const PLUGIN_ONLY = /^tickets\.providers\.(?:[A-Za-z]+(?:\.(?:provider|enabled))?|exposure\..+)$/;
/** How many near keys a path that matches nothing is answered with. */
const NEAR = 5;
/** The most characters of the reason a set is recorded with: a Decisions entry's limit. */
const REASON_CHARS = 4_000;
const TICKET_KEY = /^[A-Za-z0-9_-]+$/;
/** The words a secret path's value ends with on the page and in a preview: whether its file exists, from a stat. */
const FILE_WORDS = /\(the file (exists|is missing)\)$/;

const refuse = (status: number, error: string): Answer => [status, { error }];

/** Whether `file` is one a save changes, and so one the schema describes keys of. PURE. */
const isEditFile = (file: string): file is EditFile => file === "host.json" || file === "project.json";

/** Whether `key` of `file` is masked: its name says it is a secret, or its schema marks it one. PURE apart from reading the schema. */
const isMasked = (file: string, key: string): boolean =>
  SECRET_NAME.test(key.slice(key.lastIndexOf(".") + 1)) || (isEditFile(file) && describedEntry(file, key)?.secret !== undefined);

/** What a preview's words of a masked key say: `not set` as they are, any value as {@link maskedSetWords}. */
const maskedPreviewWords = (words: string, exists: (path: string) => boolean): string => (words === "not set" ? words : maskedSetWords(words, exists));

/** A masked value that is set, in words: whether the file it names exists, from the page's own words or a stat of a path. Never the value. */
function maskedSetWords(words: string, exists: (path: string) => boolean): string {
  const file = FILE_WORDS.exec(words)?.[1];
  if (file !== undefined) return `set (masked; the file ${file})`;
  if (/^[/~]/.test(words)) return `set (masked; the file ${exists(words) ? "exists" : "is missing"})`;
  return "set (masked)";
}

/** Whether `key` is `path` or sits under it. PURE. */
const atOrUnder = (key: string, path: string): boolean => key === path || key.startsWith(`${path}.`);

/** The Decisions entry of a set: the key, its old and new value in the preview's words (masked for a secret), and the person's reason. PURE. */
const decisionText = (key: string, old: string, now: string, reason: string | undefined): string =>
  `Set \`${key}\` in host.json from \`${old}\` to \`${now}\`: ${reason === undefined || reason.trim() === "" ? "no reason given" : reason.trim()}`;

/** The edit options of the host file the routes change: `plugins: true`, so a plugin's own setting is written as `agent-org plugin` writes it ({@link PLUGIN_ONLY} keeps what it alone sets). PURE. */
const optionsOf = (deps: SettingsKeyDeps): EditOptions =>
  ({ hostPath: deps.hostPath, plugins: true, ...(deps.queuePath === undefined ? {} : { queuePath: deps.queuePath }), ...(deps.fs === undefined ? {} : { fs: deps.fs }) });

/** The setting routes, or undefined for any other request: `GET /api/settings/keys?path=` reads, `POST /api/settings/set` sets. A malformed or refused set is a 400, a decision that cannot be recorded the decision route's own status. */
export async function settingsKeyRoute(deps: SettingsKeyDeps | undefined, method: string, path: string, body: Body, query: URLSearchParams): Promise<Answer | undefined> {
  if (deps === undefined) return undefined;
  if (method === "GET" && path === "/api/settings/keys") {
    const named = query.get("path");
    return [200, keysOf(await deps.view(), named === null || named.trim() === "" ? null : named.trim(), deps.exists)];
  }
  if (method === "POST" && path === "/api/settings/set") return setKey(deps, body);
  return undefined;
}

/** `POST /api/settings/set` with `{ key, value, ticket, reason?, who?, confirm? }`: preview, then (with `confirm: true`, for a value that changes) the decision recorded, then the key saved. */
async function setKey(deps: SettingsKeyDeps, body: Body): Promise<Answer> {
  const refusal = setRefusal(body);
  if (refusal !== null) return refuse(400, refusal);
  const change = { key: body.key as string, value: body.value };
  let preview: Awaited<ReturnType<typeof previewEdit>>;
  try {
    preview = await previewEdit(optionsOf(deps), "host.json", [change]);
  } catch (err) {
    if (!(err instanceof SettingsEditRefusal)) throw err;
    return refuse(400, `${err.message}: nothing was written, and no decision was recorded`);
  }
  const answer = answerOf(preview.changes[0], body.ticket as string, deps.exists);
  if (body.confirm !== true || !answer.changed) return [200, { ...answer, written: false } satisfies KeySet];
  return recordThenSave(deps, body, change, preview.base, answer);
}

/** Why a set request is refused before anything is read, or null. PURE. */
function setRefusal(body: Body): string | null {
  if (typeof body.key !== "string" || !/^[A-Za-z0-9_.-]+$/.test(body.key)) return "key must be a dotted path of host.json, such as tickets.providers.tracker.ticketLabel";
  if (body.value === undefined) return `value must be the value ${body.key} is set to: any JSON value; removing a key is the Settings page's`;
  if (typeof body.ticket !== "string" || !TICKET_KEY.test(body.ticket)) return "ticket must be the key of the ticket whose Decisions record the change, such as A11-504";
  if (body.reason !== undefined && (typeof body.reason !== "string" || body.reason.length > REASON_CHARS)) return `reason must be text of at most ${REASON_CHARS} characters`;
  if (body.who !== undefined && (typeof body.who !== "string" || badName(body.who))) return `who is one line of at most ${WHO_CHARS} characters`;
  if (PLUGIN_ONLY.test(body.key)) return `${body.key} is set by agent-org plugin, which takes the plugin's secret and tailnet steps: nothing was written, and no decision was recorded`;
  return null;
}

/** The change as the set answers it and records it: the preview's words, masked for a secret, so a key path is never answered or written into a ticket. */
function answerOf(shown: ChangeShown, ticket: string, exists: (path: string) => boolean): Omit<KeySet, "written"> {
  const masked = isMasked("host.json", shown.key);
  const old = masked ? maskedPreviewWords(shown.old, exists) : shown.old;
  const now = masked ? maskedPreviewWords(shown.new, exists) : shown.new;
  return { key: shown.key, old, new: now, changed: shown.changed, applies: shown.applies, inForce: shown.inForce, dangerous: shown.dangerous, ticket };
}

/** The decision recorded in the ticket's Decisions, then the change saved against the `base` the preview read; each failure says what was and was not done. */
async function recordThenSave(deps: SettingsKeyDeps, body: Body, change: Readonly<{ key: string; value: unknown }>, base: string, answer: Omit<KeySet, "written">): Promise<Answer> {
  const decision = { text: decisionText(answer.key, answer.old, answer.new, body.reason as string | undefined), ...(typeof body.who === "string" ? { who: body.who } : {}) };
  const [status, written] = await recordDecision(deps.decision, answer.ticket, decision);
  if (status !== 200) return refuse(status, `${(written as { error: string }).error}; host.json was not changed`);
  const { heading } = written as { heading: string };
  try {
    const saved = await saveEdit(optionsOf(deps), "host.json", [change], { base, confirmed: [answer.key] });
    return [200, { ...answer, written: true, heading, backup: saved.backup } satisfies KeySet];
  } catch (err) {
    if (!(err instanceof SettingsEditRefusal)) throw err;
    return refuse(409, `the decision was recorded in ${answer.ticket}'s Decisions under "${heading}", but host.json was not changed: ${err.message}`);
  }
}

/** The rows of `view` at or under `path`, every row when it is null, and the near keys when none is. PURE apart from the stat of a masked path. */
export function keysOf(view: View, path: string | null, exists: (path: string) => boolean): KeysRead {
  const all = view.groups.flatMap(({ rows }) => rows);
  const rows = (path === null ? all : all.filter(({ key }) => atOrUnder(key, path))).map((row) => keyRowOf(row, exists));
  const first = path?.split(".")[0] ?? "";
  const near = rows.length > 0 || path === null ? [] : all.map(({ key }) => key).filter((key) => key.split(".")[0] === first).slice(0, NEAR);
  return { path, rows, near };
}

/** A row of the view as the read answers it. PURE apart from the stat of a masked path. */
function keyRowOf(row: Row, exists: (path: string) => boolean): KeyRow {
  const masked = row.secret || isMasked(row.file, row.key);
  const set = row.state === "enabled" || row.state === "disabled";
  const maskedValue = set ? maskedSetWords(row.value, exists) : "not set";
  const entry = row.editable && isEditFile(row.file) ? describedEntry(row.file, row.key) : undefined;
  const applies = entry?.edit.editable === true ? entry.edit.applies : null;
  return { key: row.key, file: row.file, value: masked ? maskedValue : row.value, source: row.source, state: row.state, masked, applies, inForce: row.inForce, why: row.why };
}
