import type { PlannerDecision } from "./queue/standoff-types.ts";

/** The decisions a stand-off's round may take. */
export const STANDOFF_DECISIONS = ["amended", "upheld", "overridden"] as const;

/** Where the round's plan folder is, and how many files it holds: an `amended` decision needs one. */
type PlanFolder = Readonly<{ dir: string; files: number }>;

/**
 * What `text`, the contents of `file`, decides: the decision, or the words that refuse it. The deciding agent's `standoff-decision.json` is `{ "decision": "amended" | "upheld" | "overridden", "reason": "<one or two sentences>" }`;
 * the Stop hook and the board both read it here, so the two cannot drift. `plan`, when given, says where the round's plan folder is and how many files it holds. PURE.
 */
export function parseStandoffDecision(text: string, file: string, plan?: PlanFolder): PlannerDecision | string {
  const parsed = parseJson(text);
  if (parsed === null) return `${file} cannot be read: it is not a JSON object`;
  const { reason } = parsed;
  const decision = STANDOFF_DECISIONS.find((each) => each === parsed.decision);
  if (decision === undefined) return `${file} needs decision: "amended", "upheld" or "overridden"`;
  if (typeof reason !== "string" || reason.trim() === "") return `${file} needs a reason, in words`;
  if (decision === "amended" && plan?.files === 0) return `${file} says amended, but the plan folder ${plan.dir} holds no amended plan file`;
  return { decision, reason: reason.trim() };
}

/** The object `text` holds, or null when it is not JSON or not an object. */
function parseJson(text: string): Readonly<{ decision?: unknown; reason?: unknown }> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}
