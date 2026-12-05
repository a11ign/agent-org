// @ts-check
// module: a run's terminal text, made fit for a person's MCP session (A11-479) -- ANSI escapes stripped, every leak-pattern match replaced and counted
//
// REDACT, NEVER REFUSE. A pane that shows a private address or a key file's path is still the pane a person needs to read, so each match is replaced with `[redacted: <name>]` and counted, and the reader knows something was
// cut and what kind. The patterns are the instance's own (`leakPatterns()`): the tool's two generic ones and the project's. The tracker's LAN exemption (`leakRefusalReason`) is a rule of what may be refused, and is not
// applied here: redacting too much of a terminal costs nothing.
//
// THE PROJECT'S PATTERNS ARE IMPORTED ON THE FIRST READ, NOT AT START. `leak-patterns.ts` imports `project-config.ts`, which resolves the home project at import and refuses on a host that serves none; `ticket:serve`
// on such a host must start without it (`serve-ticket-only-host.test.ts`). A board that resolves no project has no project patterns, so it holds a pane to the generic two, which import nothing (#3039).
import { GENERIC_LEAK_PATTERNS } from "../lib/generic-leak-patterns.ts";
import { type PanePrompt, readSafetyPrompt } from "./safety-prompt.ts";

/** A leak pattern as `leakPatterns()` names it. */
export type LeakPattern = Readonly<{ name: string; pattern: RegExp }>;

/** How many matches of one pattern were replaced. */
export type Redaction = Readonly<{ name: string; count: number }>;

/** Text with every match replaced, and what was replaced, one entry per pattern that matched. */
export type Redacted = Readonly<{ text: string; redactions: readonly Redaction[] }>;

/** Every ANSI escape a terminal read can carry: CSI sequences (colour, cursor) and OSC sequences (titles, links). */
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

/** `text` without its ANSI escapes. PURE. */
export const stripAnsi = (text: string): string => text.replace(ANSI, "");

/** The refusal `project-config.ts` throws when this process serves no project: its field is `AGENT_ORG_HOST`. Any other refusal is a project declaration that is wrong, and is thrown on. PURE. */
export const servesNoProject = (err: unknown): boolean => err instanceof Error && err.name === "ProjectDeclarationRefusal" && (err as Error & { field?: unknown }).field === "AGENT_ORG_HOST";

/**
 * The instance's leak patterns: the tool's generic two and the project's own (`leakPatterns()`), imported on the first call; the generic two alone on a host that serves no project. THROWS a project declaration that
 * cannot be read for any other reason.
 */
export async function instanceLeakPatterns(): Promise<readonly LeakPattern[]> {
  try {
    return (await import("../lib/leak-patterns.ts")).leakPatterns();
  } catch (err) {
    if (servesNoProject(err)) return GENERIC_LEAK_PATTERNS;
    throw err;
  }
}

/** A pane's text as a person is sent it: ANSI escapes stripped, then every match of `patterns` replaced. PURE. */
export const redactPane = (text: string, patterns: readonly LeakPattern[]): Redacted => redactLeaks(stripAnsi(text), patterns);

/** `text` with every match of every pattern replaced by `[redacted: <name>]`, and how many of each. A pattern without the `g` flag still replaces every match. PURE. */
export function redactLeaks(text: string, patterns: readonly LeakPattern[]): Redacted {
  const redactions: Redaction[] = [];
  let out = text;
  for (const { name, pattern } of patterns) {
    let count = 0;
    out = out.replace(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`), () => {
      count += 1;
      return `[redacted: ${name}]`;
    });
    if (count > 0) redactions.push({ name, count });
  }
  return { text: out, redactions };
}

/** `text` from a pane as the board's log may hold it (A11-496): private addresses and key files redacted with the generic patterns, which need no project. PURE. */
export const redactForLog = (text: string): string => redactLeaks(text, GENERIC_LEAK_PATTERNS).text;

/** One field of a prompt, redacted. PURE. */
const clean = (value: string, patterns: readonly LeakPattern[]): string => redactLeaks(value, patterns).text;

/**
 * The prompt the pane shows, read from its text before redaction (`readSafetyPrompt`, the pool's own reader), with every field it carries redacted the same way, so no field says what the text no longer does; null when it
 * shows none. PURE.
 */
export function panePrompt(text: string, patterns: readonly LeakPattern[]): PanePrompt | null {
  const prompt = readSafetyPrompt(stripAnsi(text));
  if (prompt === null) return null;
  const firstLine = clean(prompt.firstLine, patterns);
  if (prompt.kind === "safety") return { ...prompt, firstLine, command: clean(prompt.command, patterns), warning: clean(prompt.warning, patterns) };
  if (prompt.kind === "trust") return { ...prompt, firstLine, dir: prompt.dir === null ? null : clean(prompt.dir, patterns) };
  return { ...prompt, firstLine, text: clean(prompt.text, patterns) };
}
