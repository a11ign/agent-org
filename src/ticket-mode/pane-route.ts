// @ts-check
// module: the end of a run's terminal for a person (A11-479) -- `GET /api/pane?key=<KEY>&lines=<N>`
//
// READ ONLY. `agent-org mcp`'s `pane` reads here; the route answers the pool's `readPane` (`pool-pane-read.ts`), with the text's ANSI escapes stripped and every match of the instance's leak patterns replaced
// (`pane-redact.ts`), so the unredacted text never leaves the board. The prompt the pane shows is read from the text before redaction, by the pool's own reader, and its fields are redacted the same way. A bad key or line
// count is a 400 that says what is allowed, a key with no run a 404, a failed herdr read a 502 that names herdr (never an empty text), and a board whose pool reads no pane a 501. No route here or anywhere types into a
// pane: answering a prompt stays with a person. The ticket hook refuses this path to every run (`BOARD_HOST_ROUTE_REFUSAL`), as it does every route in `mcp-routes.ts`.
import { DEFAULT_PANE_LINES, MAX_PANE_LINES } from "./pane-lines.ts";
import { instanceLeakPatterns, type LeakPattern, type Redaction, panePrompt, redactPane } from "./pane-redact.ts";
import { type PaneTail, PaneReadFailure } from "./pool-pane-read.ts";
import type { PanePrompt } from "./safety-prompt.ts";
import type { Phase } from "./queue/queue-entries-and-outcomes.ts";

/** What the route reads through: the board's clock, and the pool's pane read, absent on a board whose pool reads none. */
export type PaneRouteDeps = Readonly<{ now: () => number; pane?: (key: string, lines: number) => Promise<PaneTail | null> }>;

/** What `GET /api/pane` answers: the run's place, the lines asked for, the redacted text (null when it has no pane, with why), what was redacted, the prompt the pane shows (or null), and when it was read. */
export type PaneRead = Readonly<{
  key: string; phase: Phase; workspace: string | null; pane: string | null; lines: number;
  text: string | null; why?: string; redactions: readonly Redaction[]; prompt: PanePrompt | null; readAt: number;
}>;

type Answer = [number, unknown];

const refuse = (status: number, error: string): Answer => [status, { error }];

const KEY = /^[A-Za-z0-9_-]+$/;

/** `GET /api/pane`: the last lines of a run's terminal, redacted, with the prompt it shows. Undefined for any other request. */
export async function paneRoute(deps: PaneRouteDeps, method: string, path: string, _body: unknown, query: URLSearchParams): Promise<Answer | undefined> {
  if (method !== "GET" || path !== "/api/pane") return undefined;
  const asked = paneAskOf(query);
  if ("error" in asked) return refuse(400, asked.error);
  if (deps.pane === undefined) return refuse(501, "this board's pool reads no pane");
  try {
    const tail = await deps.pane(asked.key, asked.lines);
    if (tail === null) return refuse(404, `${asked.key} has no run on the board`);
    return [200, paneRecord(tail, asked.lines, deps.now(), await instanceLeakPatterns())];
  } catch (err) {
    if (err instanceof PaneReadFailure) return refuse(502, err.message);
    throw err;
  }
}

/** What a pane read answers, with the text and the prompt it shows redacted by `patterns`. PURE. */
function paneRecord(tail: PaneTail, lines: number, readAt: number, patterns: readonly LeakPattern[]): PaneRead {
  const { text, ...place } = tail;
  if (text === null) return { ...place, lines, text: null, redactions: [], prompt: null, readAt };
  const redacted = redactPane(text, patterns);
  return { ...place, lines, text: redacted.text, redactions: redacted.redactions, prompt: panePrompt(text, patterns), readAt };
}

/** The key and line count `query` names, or why it names none. PURE. */
export function paneAskOf(query: URLSearchParams): Readonly<{ key: string; lines: number }> | Readonly<{ error: string }> {
  const key = query.get("key") ?? "";
  if (!KEY.test(key)) return { error: "key must be a ticket's key, such as A11-479: letters, digits, - and _ only" };
  const lines = query.get("lines");
  if (lines === null) return { key, lines: DEFAULT_PANE_LINES };
  const count = Number(lines);
  if (!/^\d+$/.test(lines) || count < 1 || count > MAX_PANE_LINES) return { error: `lines must be a whole number from 1 to ${MAX_PANE_LINES}; ${DEFAULT_PANE_LINES} when not given` };
  return { key, lines: count };
}
