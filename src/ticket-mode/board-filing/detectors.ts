// @ts-check
/**
 * Which board signals the board files a ticket for, and what the ticket says (A11-554). PURE.
 *
 * Three kinds are filed: `workflow-not-starting`, `ticketless-pull` and `stalled`, each a detector's item that nothing else acts on. Never `tracker-full`, which is about the tracker's paid plan (the escalation list's `access`
 * item), and never a run kind (`needs-you`, `crashed`, `not-merging`, `pull-red`, `pull-conflict`, `session-ask`), each about a ticket that already exists. The held items the sweep writes itself (`filing-held`) are never filed
 * either: a ticket for a held ticket would be filed from the guard rail that held it. A `stalled` item that names a ticket (`key` is not null: a run, or a pull request a run holds) is about a ticket that exists, so it is left to
 * that ticket's own run and the operator run; only a stalled pull request no ticket holds is filed.
 *
 * AN ITEM IS (kind, target). The target is what the signal says it is about (`BoardSignal.target`), else its key, else the first line of its reason: that covers a signal written before the field existed.
 */
import { escapeRegExp } from "../../lib/escape-regexp.ts";
import type { BoardSignal, BoardSignalKind } from "../board-signals/store.ts";
import { TITLE_CHARS } from "../tracker-write-route.ts";
import { detectorId } from "./ledger.ts";

/** The kinds of signal the board files a ticket for. */
export const FILED_KINDS: readonly BoardSignalKind[] = ["workflow-not-starting", "ticketless-pull", "stalled"];

/** One detector item the board may file: its kind and target, the signal's words, what acts on it, and since when (ms, or null). */
export type Candidate = Readonly<{ id: string; kind: BoardSignalKind; target: string; reason: string; act: string; since: number | null }>;

/** The most characters of a signal's reason in a ticket: its description is far below the tracker's limit with it. */
const REASON_CHARS = 10_000;

/**
 * The first line of `text` that is not blank, trimmed. PURE.
 * @param text the text whose first line with anything in it is wanted
 */
const firstLineOf = (text: string): string => text.split(/\r?\n/).find((line) => line.trim() !== "")?.trim() ?? "";

/**
 * The detector items among `signals`, each once: the first signal of a (kind, target) names it, and a signal with no target at all is left out. PURE.
 * @param signals the board's signals
 */
export function candidatesOf(signals: readonly BoardSignal[]): Candidate[] {
  const items = signals.filter(isFiledSignal).map(candidateOf).filter(({ target }) => target !== "");
  return items.filter((item, index) => items.findIndex(({ id }) => id === item.id) === index);
}

/**
 * Whether the board files a ticket for `signal`: one of the filed kinds, and not a stall of a ticket that exists. PURE.
 * @param signal the board signal
 */
const isFiledSignal = (signal: BoardSignal): boolean => FILED_KINDS.includes(signal.kind) && !(signal.kind === "stalled" && signal.key !== null);

/**
 * The detector item `signal` is. PURE.
 * @param signal the board signal, of one of the filed kinds
 */
function candidateOf(signal: BoardSignal): Candidate {
  const target = targetOf(signal);
  return { id: detectorId(signal.kind, target), kind: signal.kind, target, reason: signal.reason, act: signal.act, since: signal.since };
}

/**
 * What `signal` is about: its target, else its key, else the first line of its reason. PURE.
 * @param signal the signal's target, key and reason
 */
export function targetOf(signal: Pick<BoardSignal, "target" | "key" | "reason">): string {
  const named = [signal.target, signal.key].find((each) => typeof each === "string" && firstLineOf(each) !== "");
  return firstLineOf(named ?? signal.reason);
}

/**
 * The line a ticket filed for `candidate` carries, which a search for the ticket finds again: `Detector target: <kind> <target>`. PURE.
 * @param candidate the item
 */
export const evidenceLine = (candidate: Pick<Candidate, "kind" | "target">): string => `Detector target: ${candidate.kind} ${candidate.target}`;

/**
 * The title of the ticket filed for `candidate`: `<kind>: <target>`, cut to the tracker route's limit. PURE.
 * @param candidate the item
 */
export const titleOf = (candidate: Pick<Candidate, "kind" | "target">): string => `${candidate.kind}: ${candidate.target}`.slice(0, TITLE_CHARS);

/**
 * The description of the ticket filed for `candidate`: the item's reason and what acts on it, then the evidence line. The Decisions entry is added by the write. PURE.
 * @param candidate the item
 */
export const descriptionOf = (candidate: Candidate): string =>
  `${candidate.reason.slice(0, REASON_CHARS)}\n\nWhat acts on it: ${firstLineOf(candidate.act)}\n\n${evidenceLine(candidate)}\n`;

/**
 * The Decisions entry's text for a ticket filed from `kind`. PURE.
 * @param kind the detector's kind
 */
export const decisionOf = (kind: BoardSignalKind): string => `filed by the board from detector ${kind}`;

/**
 * Whether `text` names `target` as a whole: not as the start or the end of a longer key or address (`A11-1` is not named by `A11-10`). PURE.
 * @param text the text of a ticket
 * @param target the key, address or title
 */
export const namesTarget = (text: string, target: string): boolean => new RegExp(`(?<![A-Za-z0-9_-])${escapeRegExp(target)}(?![A-Za-z0-9_-])`).test(text);
