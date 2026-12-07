/**
 * THE AGENT LABEL: WHICH PRODUCT A ROW IS ASSIGNED TO (2026-12-06). A row labelled `agent:opencode/<provider/model>` or `agent:codex/<model>` is spawned as THAT product, not as
 * the org's claude engineers. The label spells the model because the row must: nothing here hardcodes anyone's model -- `agent:codex/<model>`'s model reaches the worker as `-m`
 * (a spawned worker does not depend on a config file it did not write), and `agent:opencode`'s is what the row EXPECTS its host's opencode config to serve, because the TUI takes
 * no measured `--model` flag (`agent-kinds.ts`'s `opencodeArgs`). Routes (#4629) cannot carry this: `ROUTES` are claude tiers ("haiku/high", "sonnet/medium", "sonnet/high"),
 * one product's cost rungs, not another's.
 *
 * THE RULES, all fail-safe: no label is the common case and is silent; every refusal is logged with the fix and yields the ordinary profile, so a mislabelled row still spawns --
 * the claim has already landed and a refused spawn here would release a row over a label.
 */
import {
  AUTOCOMPACT_WINDOW_TOKENS, clampWindow, EFFORTS, HAIKU_TIER_LABEL, ordinaryWorkerEffort, type TierProfile, whyLoweringRefused,
} from "./worker-profile.ts";
import { modelRefusal } from "./agent-kinds.ts";

/** The label prefix that names a row's agent. */
export const AGENT_LABEL_PREFIX = "agent:";

/** The kinds an `agent:` label may name: the products a row can be assigned to beside the org's own claude engineers. */
export const AGENT_KINDS = Object.freeze(["opencode", "codex"] as const);

type AgentKind = (typeof AGENT_KINDS)[number];
type AgentRow = { number: number; labels: readonly string[]; body: string };
type Log = (line: string) => void;

/** Whether any of `labels` names an agent: the one test the tick and the spawn share, so both read the label the same way. */
export function namesAgent(labels: readonly string[]): boolean {
  return labels.some((label) => label.startsWith(AGENT_LABEL_PREFIX));
}

/**
 * The profile the `agent:` label of `row` names, or `null` for the ordinary one. Mirrors `haikuTierProfile`: the label is read from the row's own labels, every refusal is said
 * through `log` with its reason, and `null` never blocks a spawn. A row carrying ANY `agent:` label is routed by that name or not at all -- the Haiku trial is not consulted beside
 * it, because an agent label and a cost tier is a contradiction a person must resolve, and silently giving the labelled row `tier:haiku`'s claude profile would resolve it by
 * ignoring the label.
 */
export function agentTierProfile(row: AgentRow, { log = () => {} }: { log?: Log } = {}): TierProfile | null {
  const named = [...new Set(row.labels.filter((label) => label.startsWith(AGENT_LABEL_PREFIX)))];
  if (named.length === 0) return null;
  const parsed = parseAgentLabel(row, named);
  if (typeof parsed === "string") {
    log(`worker-profile: #${row.number} carries ${named.join(", ")} but gets the ordinary profile: ${parsed}`);
    return null;
  }
  return agentProfile(parsed, log);
}

/**
 * The kind and model the one `agent:` label in `named` gives `row`, or why it gives none. Beside the label's own shape, `row` takes the SAME refusals the Haiku trial applies
 * (`whyLoweringRefused`, PR review 2026-12-06): a tier lowers cost, never what a row is allowed to touch -- and an agent worker is the LESS trusted product, an OpenCode one started
 * with `--auto` approving every permission itself, so a `needs-chairman` or CI-touching row given to one breaks the rule harder than a cheap claude tier would.
 */
function parseAgentLabel(row: AgentRow, named: readonly string[]): { label: string; kind: AgentKind; model: string } | string {
  if (named.length > 1) return `it names ${named.length} agents (${named.join(", ")}) -- one row, one agent; a person must resolve it`;
  const [label] = named;
  const { kind, model } = splitLabel(label);
  const refused = kindRefusal(kind) ?? (model === "" ? `it names no model -- write \`${AGENT_LABEL_PREFIX}${kind}/<model>\`` : null)
    ?? modelRefusal(kind as AgentKind, model)
    ?? (row.labels.includes(HAIKU_TIER_LABEL) ? `the row also carries ${HAIKU_TIER_LABEL}: an agent label and a cost tier is a contradiction a person must resolve` : null)
    ?? whyLoweringRefused(row);
  return refused ?? { label, kind: kind as AgentKind, model };
}

/** The kind and model `label` spells: `agent:<kind>/<model>`, the model being everything after the first `/` (an opencode model holds slashes of its own). */
function splitLabel(label: string): { kind: string; model: string } {
  const rest = label.slice(AGENT_LABEL_PREFIX.length);
  const cut = rest.indexOf("/");
  return cut === -1 ? { kind: rest, model: "" } : { kind: rest.slice(0, cut), model: rest.slice(cut + 1) };
}

/** Why `kind` is not one an `agent:` label may name, or `null` when it is. */
function kindRefusal(kind: string): string | null {
  if (kind === "claude") return `${AGENT_LABEL_PREFIX}claude names the kind every engineer already is; leave the label off`;
  if (!(AGENT_KINDS as readonly string[]).includes(kind)) return `"${kind}" is not an agent kind this org can spawn; known kinds: ${AGENT_KINDS.join(", ")}`;
  return null;
}

/** The profile for the parsed `label`'s `kind` and `model`, with its effort said through `log` when it had to be substituted. */
function agentProfile({ label, kind, model }: { label: string; kind: AgentKind; model: string }, log: Log): TierProfile {
  const hostDefault = "; the worker runs its host's opencode DEFAULT model -- the TUI takes no measured --model flag -- and this is the model the row expects that default to be";
  return { kind, model, effort: agentEffortFor(kind, log), autocompactWindow: clampWindow(model, AUTOCOMPACT_WINDOW_TOKENS),
    why: `the row carries ${label}${kind === "opencode" ? hostDefault : ""}` };
}

/**
 * The effort an `agent:<kind>` row starts with, for the given `kind`: the ordinary workers' own when the kind accepts it (`codex` does -- `high` today), else the kind's highest,
 * SAID through `log` (`opencode`'s vocabulary is the one entry `none` -- thinking is the model's -- and needs no substitution and no line). Read from the ordinary profile, never
 * typed a second time, as the Haiku effort is.
 *
 * THE SUBSTITUTE IS THE HIGHEST THE KIND ACCEPTS, NEVER THE CHEAPEST (PR review, 2026-12-06): codex's lowest is `minimal`, so if the ordinary effort ever moves to `xhigh` or `max`
 * -- both claude efforts, neither codex's -- every `agent:codex` row would have started at the floor in silence. The highest allowed IS the highest at or below the requested one for
 * every value this can be reached with: the only claude efforts outside codex's vocabulary sit ABOVE its `high`.
 */
function agentEffortFor(kind: AgentKind, log: Log): string {
  const allowed = EFFORTS[kind] as readonly string[];
  const ordinary = ordinaryWorkerEffort();
  if (allowed.length === 1 || allowed.includes(ordinary)) return allowed.length === 1 ? allowed[0] : ordinary;
  const highest = allowed[allowed.length - 1];
  log(`worker-profile: the ordinary effort "${ordinary}" is not one of ${allowed.join(", ")} for a ${kind} worker; the kind's highest, "${highest}", is used`);
  return highest;
}
