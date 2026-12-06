// @ts-check
/**
 * The operator run's item list (A11-555): what `needs_attention` lists (`attentionItems`, the chairman's own list, imported and not edited), plus its own `filed-unqueued`, SORTED BY THE BOARD, NEVER BY THE MODEL, into three:
 *
 * - ROUTED TO THE CHAIRMAN, never shown to the model: a session ask, a trust defect, a run that needs you, a tracker near its limit and a held filing are each a person's answer, a dialog in a terminal, or an area of the escalation
 *   list (`access`, or a finding held for one). An item the operator acted on twice in 24 hours that is still listed is routed too, so it cannot loop.
 * - WAITING: an item the operator acted on in the last {@link WAIT_MS}, which the round it started needs time to answer.
 * - OFFERED, with the actions the board allows for its kind ({@link allowedFor}). An item whose allowed set is empty is left for the board's own machinery, and is neither offered nor routed.
 *
 * `leave` is allowed on every offered item: it takes no action, and names where the item goes (the deciding agent for a judgment call, the chairman for an item of the escalation list the sort missed, the filer for a defect that needs a ticket).
 */
import { DEPENDENCY_BOT_LOGIN } from "../../dependency-bot-login.ts";
import type { AttentionItem, AttentionKind } from "../../mcp/needs-attention.ts";
import { actingsOn, type ItemRef, type OperatorLedger, type Routed } from "./ledger.ts";

/** What the operator is offered besides `needs_attention`'s kinds: a ticket the board filed that is open, off the board and unqueued. */
export type OperatorKind = AttentionKind | "filed-unqueued";

/** One item of the operator's list: `needs_attention`'s, or `filed-unqueued`. */
export type OperatorItem = Readonly<Omit<AttentionItem, "kind"> & { kind: OperatorKind }>;

/** The actions the board carries out. */
export const ACTIONS = ["respond", "retry", "rerun", "queue", "rebase", "link", "comment"] as const;
export type Action = (typeof ACTIONS)[number];

/** Where an item the model leaves goes. */
export const ROUTES = ["deciding-agent", "chairman", "filer"] as const;
export type Route = (typeof ROUTES)[number];

/** One item offered to the model: the item, the actions the board allows for it, and the pull requests `rerun` and `rebase` apply to. */
export type Offer = Readonly<{ item: OperatorItem; allowed: readonly Action[]; pulls: readonly string[] }>;

/** An {@link Offer} with its number in the order the model is given. */
export type Offered = Offer & Readonly<{ n: number }>;

/** What the sort made of the list. */
export type Sorted = Readonly<{ offered: readonly Offered[]; routed: readonly Routed[] }>;

/** What the sort needs beyond the list: the pull requests an item's `rerun` applies to, and whether a pull request was opened by a dependency bot. */
export type Sorting = Readonly<{
  ledger: OperatorLedger; now: number;
  /** The open pull requests with a red check of the run of `key`. */
  redPullsOf: (key: string) => readonly string[];
  /** Whether the pull request at `url` was opened by a dependency bot: false when that cannot be read. */
  isBotPull: (url: string) => Promise<boolean>;
}>;

/** What the sort made of one item: an offer, a route, or neither (it waits, or the board's machinery has it). */
type Verdict = Readonly<{ offer?: Offer; route?: Routed }>;

/** The kinds that are a person's, and why each is. */
const PERSONS: Readonly<Record<string, string>> = {
  "session-ask": "a person's session runs it",
  "trust-defect": "a person answers a dialog in the run's terminal",
  "needs-you": "a person decides",
  "tracker-full": "access: the tracker's plan limit",
  "filing-held": "a finding held for the escalation list or the daily cap",
  "idle-fill-cap": "the daily cap on runs the board queues itself is a usage limit a person raises or queues past",
};

/** How long the operator waits on an item it acted on, and the window and count after which an item that is still listed is routed to the chairman. */
export const WAIT_MS = 2 * 60 * 60 * 1000;
const LOOP_WINDOW_MS = 24 * 60 * 60 * 1000;
const LOOP_ACTINGS = 2;

/** Kinds whose `act` names the verb the operator may use, when it is `respond(` or `retry(`. */
const ACT_NAMED: ReadonlySet<string> = new Set(["not-merging", "stalled", "queue-stalled", "unread-pull", "approval-not-covering-head", "target-missed", "not-starting"]);

/** Kinds of item of a pull request no ticket holds, which a dependency bot may have opened. */
const BOT_PULL_KINDS: ReadonlySet<string> = new Set(["stalled", "ticketless-pull"]);

/** The identity `item` has in the ledger: its kind and its subject, the ticket's key, else the target it is about, else null for the board itself. PURE. */
export const refOf = (item: OperatorItem): ItemRef => ({ kind: item.kind, key: item.key ?? item.target ?? null });

/** How `item` is named in the board's log: its subject, or `board`. PURE. */
export const nameOf = (item: ItemRef): string => item.key ?? "board";

/** Whether `author`, as a pull request names its author, is a dependency bot's login. PURE. */
export const isBotAuthor = (author: string): boolean => DEPENDENCY_BOT_LOGIN.test(author);

/**
 * `items` sorted into what is offered to the model, numbered from 1 in their order, and what is routed. Each item: a person's kind is routed; an item acted on in the last {@link WAIT_MS} waits; one acted on in
 * {@link LOOP_ACTINGS} runs of the last 24 hours and still listed is routed to the chairman; one with no allowed action is left for the board's machinery; any other is offered with its allowed actions. `sorting` holds the ledger,
 * the clock and the reads an item's actions depend on.
 */
export async function sortItems(items: readonly OperatorItem[], sorting: Sorting): Promise<Sorted> {
  const verdicts = await Promise.all(items.map((item) => sortOne(item, sorting)));
  const offered = verdicts.flatMap(({ offer }) => (offer === undefined ? [] : [offer])).map((offer, index) => ({ ...offer, n: index + 1 }));
  return { offered, routed: verdicts.flatMap(({ route }) => (route === undefined ? [] : [route])) };
}

/** What `item` is sorted to, given `sorting`'s ledger and clock. */
async function sortOne(item: OperatorItem, sorting: Sorting): Promise<Verdict> {
  const ref = refOf(item);
  const person = PERSONS[item.kind];
  if (person !== undefined) return { route: toChairman(ref, person) };
  const actings = actingsOn(sorting.ledger, { ref, now: sorting.now, windowMs: LOOP_WINDOW_MS });
  if (actings.some((at) => sorting.now - at < WAIT_MS)) return {};
  if (actings.length >= LOOP_ACTINGS) return { route: toChairman(ref, "the operator acted twice and it is still listed") };
  return offerOf(item, sorting);
}

/** The route of the item `ref` to the chairman, for `why`. PURE. */
const toChairman = (ref: ItemRef, why: string): Routed => ({ ...ref, to: "chairman", why });

/** The offer for `item`, with the pull requests `sorting` can name for it, or none when the board allows it no action. */
async function offerOf(item: OperatorItem, sorting: Sorting): Promise<Verdict> {
  const pulls = await pullsOf(item, sorting);
  const red = item.kind === "pull-red";
  const allowed = allowedFor(item, { botPull: !red && pulls.length > 0, redPulls: red ? pulls.length : 0 });
  return allowed.length === 0 ? {} : { offer: { item, allowed, pulls } };
}

/** The pull requests `rerun` and `rebase` apply to for `item`: a red item's red pull requests; a stalled or ticketless pull request's address when a dependency bot opened it; else none. `sorting` reads both. */
async function pullsOf(item: OperatorItem, sorting: Sorting): Promise<readonly string[]> {
  if (item.kind === "pull-red") return item.key === null ? [] : sorting.redPullsOf(item.key);
  const { target } = item;
  if (!BOT_PULL_KINDS.has(item.kind) || target === undefined || !target.startsWith("https://")) return [];
  return (await sorting.isBotPull(target)) ? [target] : [];
}

/** What the allowed actions of an item depend on beyond its kind: whether its target is a dependency bot's pull request, and how many red pull requests its run has. */
export type Context = Readonly<{ botPull: boolean; redPulls: number }>;

/**
 * The actions the board allows for `item`, before `leave`: by its kind (the plan's table), `rebase` and `rerun` for a pull request a dependency bot opened, `rerun` for a red pull request only when it has a red pull to name, and `link` and `comment`
 * for any item with a ticket key. `context` says which of those apply. PURE.
 */
export function allowedFor(item: OperatorItem, context: Context): readonly Action[] {
  const own = ownActions(item, context);
  const keyed: readonly Action[] = item.key !== null && item.kind !== "filing-held" ? ["link", "comment"] : [];
  return own.length === 0 ? [] : ACTIONS.filter((action) => [...own, ...keyed].includes(action));
}

/** The actions of the kind of `item` alone, without `link` and `comment`; `context` says whether its target is a bot's pull request and how many red pull requests its run has. PURE. */
function ownActions(item: OperatorItem, context: Context): readonly Action[] {
  const bot: readonly Action[] = context.botPull && BOT_PULL_KINDS.has(item.kind) ? ["rebase", "rerun"] : [];
  switch (item.kind) {
    case "crashed": return ["retry"];
    case "pull-red": return context.redPulls > 0 ? ["respond", "rerun"] : ["respond"];
    case "pull-conflict": return ["respond"];
    case "filed-unqueued": return ["queue"];
    default: return [...(ACT_NAMED.has(item.kind) ? verbOf(item.act) : []), ...bot];
  }
}

/** The `respond` or `retry` the `act` of an item names first, or none: an `act` that reads "no board action" names none. PURE. */
function verbOf(act: string): readonly Action[] {
  const named = /\b(respond|retry)\(/.exec(act);
  return named === null ? [] : [named[1] as Action];
}
