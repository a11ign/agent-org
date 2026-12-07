import type { Effects } from "./freshness.ts";

/** The standing row the incident is posted on (`fleet-watch`'s record, as `fleet-gated-nightly.ts` posts on its own), and the seat that owns the store. */
export const INCIDENT_ROW = "928";
export const OWNER_SEAT = "orchestrator";
/** How long the comment may take: a hung GitHub must not hold the unit past its next firing. */
const COMMENT_TIMEOUT_MS = 60_000;
/** The name the order is attributed to: a host unit is not a session, and an order with no sender is counted as an unidentified caller (the proxy for a chairman correction). */
export const SENDER = "a11ign-trace-ingest.service";

/**
 * The two effects against the real host: a comment through the routed `gh` (the account the unit declares), and `prompt:session`'s own delivery or queue. Everything they need is
 * imported when one runs, inside `landed`, so a declaration that cannot be read is a refused effect and the check itself has already been made and printed. `log` is where the
 * check's own lines go. Exported for its own test.
 */
export function hostEffects(log: (line: string) => void): Effects {
  return { log, comment: commentOnIncidentRow, order: orderOwnerSeat };
}

async function commentOnIncidentRow(body: string) {
  const { homeProjectDeclaration } = await import("../project-config.ts");
  const { rows } = await import("../plugins/rows.ts");
  const repo = homeProjectDeclaration().tracker[0].repo;
  try {
    rows().commentOnRowByInput({ repo, number: INCIDENT_ROW, body, timeoutMs: COMMENT_TIMEOUT_MS });
  } catch (cause) {
    throw new Error(`comment on ${repo}#${INCIDENT_ROW}: ${String((cause as Error).message).trim()}`, { cause });
  }
}

/** `text` sent with `STANCE.ORDER`: a real order that wakes its seat and asks for no answer. An undeclared or FYI order to a lead seat is HELD (`deliverOrQueue`), which an incident must not be. */
async function orderOwnerSeat(text: string) {
  const { EXIT, STANCE, defaultRun, promptOrQueue } = await import("../prompt-session.ts");
  const { handoffQueuePath, ledgerPathFrom } = await import("../wake/seat-reset.ts");
  const { readAgents } = await import("../herdr-agents.ts");
  const code = promptOrQueue({ run: defaultRun, label: OWNER_SEAT, text, agents: readAgents(defaultRun), path: handoffQueuePath(ledgerPathFrom(process.argv)), stance: STANCE.ORDER, sender: SENDER });
  if (code !== EXIT.OK && code !== EXIT.QUEUED) throw new Error(`prompt:session refused the order to ${OWNER_SEAT} (exit ${code}); nothing holds it`);
}
