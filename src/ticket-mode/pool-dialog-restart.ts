// @ts-check
/**
 * One fresh agent in a fresh pane before a dialog the board cannot classify waits for a person (A11-496, F8 of `docs/human-waits.md`).
 *
 * A WORKER'S PANE STOPPED ON A DIALOG THAT IS NOT A START DIALOG, A SAFETY PROMPT OR A TRUST PROMPT PARKED THE RUN FOR A PERSON, although nothing on the escalation list was involved: a question menu the agent raised, a
 * dialog a new Claude Code shows, or a start dialog still standing after the board's `MAX_DIALOG_ANSWERS` answers (it reads as unrecognised once the start path stops answering it). Such a dialog now gets the run one
 * fresh agent, through A11-490's `freshAgentOnce`, which closes the pane's workspace and queues the run again with no session to resume, once per ticket. Its text is logged first, every time a run's pane shows it, so a
 * later classifier can learn it; the second time, the run waits for a person as before.
 *
 * NOTHING IS PRESSED IN THE DIALOG. A trust prompt is a person's call (`access`, A11-468 and A11-511) and a safety prompt has its own bound (`pool-decline.ts`): neither is restarted.
 *
 * SEEN ON TWO PASSES IN A ROW. Just after a start, the start path answers its dialogs one at a time (`settleStart`), and the watch that reads the same pane meanwhile finds the dialog still there and not its own to
 * answer. The agent is replaced only when the watch finds such a dialog in the same workspace on the pass before too, with no dialog answered or declined between: a dialog the start path is about to answer is gone
 * by then. Its first line is not compared, since a dialog with a clock or a counter in it would never match.
 */
import { type PoolContext } from "./pool-context.ts";
import { fallbackLeft } from "./fallback-once.ts";
import { freshAgentOnce, replaceable } from "./pool-fresh-agent.ts";
import { log, runPlace } from "./pool-state.ts";
import { type Entry, find } from "./queue/queue-entries-and-outcomes.ts";
import { type PanePrompt } from "./safety-prompt.ts";
import { redactForLog } from "./pane-redact.ts";

/** The site of this fallback in `Entry.fallbacks`. */
const SITE = "unknown-dialog";

/**
 * What the pool remembers of the dialogs it read, by pool: the workspace of each run whose pane showed a dialog the board cannot classify on the last pass, by run name, and the dialogs whose text is logged already, by
 * run, workspace and first line.
 */
type Seen = Readonly<{ last: Map<string, string>; logged: Set<string> }>;

const seenBy = new WeakMap<PoolContext, Seen>();

/**
 * Restart the agent of the running `entry` in a fresh pane, once per ticket, when its pane shows `prompt`, a dialog the board cannot classify, on this pass and the one before. The dialog's text is logged once per run
 * and dialog first, whether or not the agent is replaced. `ctx` is the pool's. True when the agent was replaced, or when this is the first pass that saw the dialog and the next one would replace it: the caller then
 * does not observe the run, so no person is asked meanwhile. False otherwise, and the caller observes it as it did: Needs you, with the dialog's first line.
 */
export function restartOnDialog(ctx: PoolContext, entry: Entry, prompt: PanePrompt | null): boolean {
  if (prompt?.kind !== "unrecognised") {
    dialogGone(ctx, entry);
    return false;
  }
  logDialog(ctx, entry, prompt);
  if (!seenAgain(ctx, entry)) return mayRestart(ctx, entry);
  return freshAgentOnce(ctx, entry, { site: SITE, why: `its pane stopped on a dialog the board cannot classify ("${prompt.firstLine}")` });
}

/** Records that the pane of `entry`'s run shows a dialog the board cannot classify on this pass of the pool `ctx`, and answers whether it showed one in the same workspace on the pass before. */
function seenAgain(ctx: PoolContext, entry: Entry): boolean {
  const { last } = seenOf(ctx);
  const { name } = runPlace(ctx, entry);
  const pane = entry.workspace ?? "";
  const again = last.get(name) === pane;
  last.set(name, pane);
  return again;
}

/** The pane of `entry`'s run showed no dialog the board cannot classify on this pass of the pool `ctx`, or one the board answered or declined: the next such dialog is seen afresh. */
export function dialogGone(ctx: PoolContext, entry: Entry): void {
  seenOf(ctx).last.delete(runPlace(ctx, entry).name);
}

/**
 * Log the text of the dialog `prompt` that the pane of `entry`'s run shows, with private addresses and key files redacted, the first time the pool `ctx` sees it in this workspace.
 */
function logDialog(ctx: PoolContext, entry: Entry, prompt: Extract<PanePrompt, { kind: "unrecognised" }>): void {
  const { logged } = seenOf(ctx);
  const dialog = `${runPlace(ctx, entry).name}@${entry.workspace ?? ""}#${prompt.firstLine}`;
  if (!logged.has(dialog)) log(`${entry.ticket.key}: its pane stopped on a dialog the board cannot classify: ${redactForLog(prompt.text)}`);
  logged.add(dialog);
}

/** Whether the run of `entry`, as the pool `ctx` holds it now, would get a fresh agent for the dialog on its next pass: then this pass does not mark it as waiting for a person. */
function mayRestart(ctx: PoolContext, entry: Entry): boolean {
  const live = find(ctx.store.get(), entry.ticket.key);
  return live !== undefined && replaceable(live) && fallbackLeft(live, SITE);
}

/** What the pool `ctx` remembers of the dialogs it read, made on first use. */
function seenOf(ctx: PoolContext): Seen {
  const held = seenBy.get(ctx) ?? { last: new Map<string, string>(), logged: new Set<string>() };
  seenBy.set(ctx, held);
  return held;
}
