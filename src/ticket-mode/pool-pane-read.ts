// @ts-check
// module: the end of a run's terminal, read for a person (A11-479) -- one `herdr agent read --source recent`, and nothing that types into a pane
//
// READ ONLY. On 2026-12-04 the only way to see that A11-467 and A11-468 sat on Claude Code's folder-trust prompt was `herdr pane read` over ssh. The board reads the pane for the MCP's `pane` tool through `GET /api/pane`
// (`pane-route.ts`), with the read the org already uses for "the last 40 lines" (`wake/exit-and-limits.ts`): `agent read <target> --source recent --lines N`, over `herdrCall`, so the board's loop goes on while herdr
// answers. No herdr verb but `agent read` is ever called here, and a run with no workspace asks herdr nothing.
import { herdrReason } from "../herdr-agents.ts";
import type { PoolContext } from "./pool-context.ts";
import { agentTargetAsync } from "./pool-resume.ts";
import { runPlace } from "./pool-state.ts";
import type { Phase } from "./queue/queue-entries-and-outcomes.ts";
import { HERDR_CALL_MS } from "./pool-herdr.ts";
import { redact } from "./remote.ts";

/** A run's pane as the board read it: its phase, workspace and pane (null when it has none), and the text, or null with why there is none. The text is herdr's, not yet redacted. */
export type PaneTail = Readonly<{ key: string; phase: Phase; workspace: string | null; pane: string | null; text: string | null; why?: string }>;

/** herdr could not read a run's pane: the message names herdr, and its reason is redacted. */
export class PaneReadFailure extends Error {}

/** The arguments of the one read: the last `lines` lines of the agent at `target`, in the board's session. PURE. */
export const paneReadArgs = (session: string, target: string, lines: number): string[] => ["--session", session, "agent", "read", target, "--source", "recent", "--lines", String(lines)];

/**
 * The last `lines` lines of the terminal of `key`'s run, or null when the board has no run of `key`. A run with no workspace (queued, or ended and closed) answers `text: null` with why, and asks herdr nothing.
 * THROWS {@link PaneReadFailure} when herdr cannot read it, with herdr's reason redacted.
 */
export async function readPaneTail(ctx: PoolContext, key: string, lines: number): Promise<PaneTail | null> {
  const entry = ctx.store.get().entries.find((each) => each.ticket.key === key);
  if (entry === undefined) return null;
  const place = { key, phase: entry.phase, workspace: entry.workspace ?? null, pane: entry.pane ?? null };
  if (entry.workspace === undefined) return { ...place, text: null, why: noPaneWhy(key, entry.phase) };
  try {
    const target = await agentTargetAsync(ctx, runPlace(ctx, entry));
    return { ...place, pane: target, text: await ctx.herdrCall(paneReadArgs(ctx.settings.herdrSession, target, lines), HERDR_CALL_MS) };
  } catch (err) {
    throw new PaneReadFailure(`herdr could not read ${key}'s pane: ${redact(herdrReason(err))}`);
  }
}

/** Why a run that holds no workspace has no pane to read. PURE. */
function noPaneWhy(key: string, phase: Phase): string {
  if (phase === "queued") return `${key} is queued: its run has no terminal yet`;
  if (phase === "starting") return `${key} is starting: its terminal is not open yet`;
  return `${key}'s run has ended and its workspace is closed, so there is no terminal to read`;
}
