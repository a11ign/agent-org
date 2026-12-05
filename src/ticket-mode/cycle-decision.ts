// @ts-check
// module: what the planner's round for a wait cycle decided (A11-497), read from the files the round was given and wrote -- PURE apart from the read the caller makes
import { isTicketKey } from "./queue/queue-cap.ts";
import { breaksAnEdgeOf, type CycleDecision, type CycleEdge } from "./queue/queue-cycle.ts";

/** The words that list a cycle's blocker relations, as the planner may name one: `NBF-2 blocks NBF-1; NBF-1 blocks NBF-2`. PURE. */
export const relationsWords = (edges: readonly CycleEdge[]): string => edges.map(({ from, to }) => `${to} blocks ${from}`).join("; ");

/** Whether a value is a ticket key, as text with nothing around it. */
const isKey = (value: unknown): value is string => typeof value === "string" && isTicketKey(value.trim());

/**
 * The decision in `text`, the content of `cycle-decision.json`, or the words that say why it is none: `from` and `blocker` must be ticket keys, the reason must be words, and the two keys must be one of the cycle's blocker
 * relations `edges` (`from` blocked by `blocker`). PURE.
 */
export function parseCycleDecision(text: string, file: string, edges: readonly CycleEdge[]): CycleDecision | string {
  let parsed: { from?: unknown; blocker?: unknown; reason?: unknown };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    return `${file} cannot be read as JSON`;
  }
  const { from, blocker, reason } = parsed ?? {};
  if (!isKey(from) || !isKey(blocker)) return `${file} needs from and blocker: the keys of the run that waits and of the blocker it stops waiting on, such as "A11-341"`;
  if (typeof reason !== "string" || reason.trim() === "") return `${file} needs a reason, in words`;
  const decision = { from: from.trim(), blocker: blocker.trim(), reason: reason.trim() };
  if (!breaksAnEdgeOf(edges, decision)) return `${file} names ${decision.blocker} blocking ${decision.from}, which is not a blocker relation of the cycle: name one of ${relationsWords(edges)}`;
  return decision;
}

/** The cycle's blocker relations as the mark `cycle-planner-run` holds them, or the words that say why they cannot be read. PURE. */
export function parseCycleMark(text: string, file: string): readonly CycleEdge[] | string {
  let parsed: { edges?: unknown };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    return `${file} cannot be read as JSON`;
  }
  const edges = parsed?.edges;
  const isEdge = (edge: unknown): edge is CycleEdge => typeof edge === "object" && edge !== null && isKey((edge as CycleEdge).from) && isKey((edge as CycleEdge).to);
  return Array.isArray(edges) && edges.length > 0 && edges.every(isEdge) ? edges : `${file} lists no blocker relation of the cycle`;
}
