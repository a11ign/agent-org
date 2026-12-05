// a11ign/agent-org A11-174, A11-209: READING A RUNNING AGENT'S PANE FOR A CLAUDE CODE PERMISSION OR CONFIRMATION PROMPT, so the pool can answer it No on an unattended run and say so.
//
// Claude Code asks a person before some commands even with permissions bypassed (an `rm` on a path built from a variable that could be empty, A11-160), and nobody answers on an unattended
// run. Two results, and a pane that shows no dialog gives neither:
//   - a SAFETY PROMPT: a dialog whose question starts `Do you want to` and that offers a `No` choice, with the command it asks about and its warning line, and, for a subagent's,
//     the subagent's name. Older Claude Code drew `No ... (esc)`; 2.1.310 draws a bare `No`, which counts only in a tool's ruled box (A11-209);
//   - a TRUST PROMPT: Claude Code asking whether a directory is trusted ("Is this a directory you created or one you trust?", A11-468), with the directory when the pane shows it. Its first
//     line is the sentence the card shows, "Claude Code is asking to trust <dir>: answer it in the terminal". It is never answered here: trusting a directory is a person's call;
//   - an UNRECOGNISED PROMPT: any other dialog, with its first line and its text. Nothing is pressed in it: the pool restarts the agent once (`pool-dialog-restart.ts`, A11-496), then leaves it for a person.
// The two start dialogs ("Is this a project you created or one you trust?", "Allow external CLAUDE.md file imports?") have another shape, and their No means exit: the pool answers them Yes
// first (`pool-start.ts`) and they are never read as safety prompts here. A start trust dialog the pool does not answer (not its own folder, or out of answers) reads as a trust prompt.
//
// PURE, and a leaf: the dialog reader it builds on (`pane-dialog-read.ts`) imports nothing.
import { isFrame, readDialogLines } from "../pane-dialog-read.ts";

/** The longest command quoted: a pasted script is cut. */
const COMMAND_CHARS = 200;
/** The longest first line the board shows for a prompt it does not recognise. */
const FIRST_LINE_CHARS = 120;
/** The most characters of an unrecognised dialog's text the board logs (A11-496): enough for its question and choices, not a screen of the agent's output. */
export const DIALOG_TEXT_CHARS = 1000;

const QUESTION = /^Do you want to\b/;
/** The choice older Claude Code draws for No: `No, and tell Claude what to do differently (esc)`. */
const NO_CHOICE_ESC = /^No\b.*\(esc\)$/i;
/** The choice Claude Code 2.1.310 draws for No: exactly `No`. It is a safety prompt's only inside a tool's ruled box, because the start dialogs' No means exit (`No, exit`). */
const NO_CHOICE = /^No$/i;
/**
 * The heading of the box a tool asks about: `Bash command`, `Edit file`. The command is under it. A subagent's tool call adds ` · from the <name> agent`, and `<name>` is kept.
 */
const TOOL_HEADING = /^(?:Bash command|(?:Edit|Create|Write|Read|Update|Delete) files?|Fetch|Web fetch|Web search|Tool use)(?: · from the (.+?) agent)?$/i;
/** A line that is only a dashed rule, which 2.1.310 draws above and below the command. */
const RULE = /^[╌╍┄┅┈┉╎╏\s]+$/;
/** The line 2.1.310 adds to a dialog that has sat a while ("automatically deny"), and 2.1.337 ("automatically block", A11-509): it is neither the command nor the warning. */
const AUTO_DENY_NOTICE = /^⚠.*automatically (?:deny|block)/i;
/** The warning Claude Code gives for an `rm` on a path built from a variable that could be empty. */
export const EMPTY_VARIABLE_WARNING = /possibly-empty variable/i;
/** The warning Claude Code gives for an `rm` on a path it cannot resolve before the command runs, such as `*` after `cd "$S/x"` (A11-209). */
const UNRESOLVABLE_TARGET_WARNING = /statically-unresolvable target/i;
/** The warning Claude Code gives for a command its bash parser cannot read, such as zsh's `${(f)…}` (A11-509): 2.1.337's wording, and the older one. */
const PARSE_WARNING = /can't be sure it read this command the way the shell will|the shell may read it differently than it was parsed/i;

/**
 * The question of every Claude Code trust dialog: the start dialog's ("a project", "is" in 2.1.336) and the one `--add-dir` and `/cd` raise since 2.1.326 ("a directory"). It starts its
 * line, after only the dialog's own lead-in: a command, a description or an agent's output that quotes it does not.
 */
const TRUST_QUESTION = /^(?:This session hasn't worked here before\.\s+|Quick safety check:\s+)?is this a (?:project|directory) you created or one you trust\?/i;
/** The heading the directory is drawn under, on its own line or the next: `--add-dir`'s, `/cd`'s, and the one for a session that moved. */
const NEW_DIRECTORY = /^(?:Adding a new directory|Moving to a new directory|Now in a new directory):\s*(.*)$/;

/** What a pane's dialog is. An `unrecognised` one carries its `text` (A11-496): its own lines above the question, the question and the choices, cut to {@link DIALOG_TEXT_CHARS}, for the board's log. */
export type PanePrompt =
  | { kind: "safety"; command: string; warning: string; firstLine: string; agent?: string }
  | { kind: "trust"; dir: string | null; firstLine: string }
  | { kind: "unrecognised"; firstLine: string; text: string };

const squeeze = (lines: readonly string[], chars: number): string => lines.join(" ").replace(/\s+/g, " ").trim().slice(0, chars);

/**
 * A run of lines with no blank line, frame or dashed rule between them. `ruled` is whether a dashed rule closes it, with at most one blank line between: 2.1.337 draws a blank line between the
 * description and the rule above the command, where 2.1.310 drew none (A11-509).
 */
type Block = { lines: string[]; ruled: boolean };

/** The lines of a dialog wrapped in more than four paragraph lines are not all in its paragraph: they are the lines above it, back to the rule Claude Code draws on top of a dialog. */
const BOX_LINES = 12;

/** The sentence the card shows for a trust prompt (A11-468). PURE. */
export const trustSentence = (dir: string | null): string => `Claude Code is asking to trust ${dir ?? "a directory"}: answer it in the terminal`;

/**
 * What a running agent's pane shows, or null when it shows no dialog (or could not be read). PURE. @param {string | null} pane
 */
export function readSafetyPrompt(pane: string | null): PanePrompt | null {
  const read = readDialogLines(pane);
  if (read === null) return null;
  const { dialog, paragraph, above } = read;
  const firstLine = paragraph[0].slice(0, FIRST_LINE_CHARS);
  const asked = paragraph.findIndex((line) => QUESTION.test(line));
  if (asked >= 0) {
    const { boxed, ...what } = whatIsAsked(above, paragraph.slice(0, asked));
    const declinable = dialog.choices.some((choice) => NO_CHOICE_ESC.test(choice)) || (boxed && dialog.choices.some((choice) => NO_CHOICE.test(choice)));
    if (declinable) return { kind: "safety", ...what, firstLine };
  }
  const box = dialogBox(above);
  return trustPrompt([...box, ...paragraph]) ?? { kind: "unrecognised", firstLine, text: [...box, ...paragraph, ...dialog.choices].join("\n").slice(0, DIALOG_TEXT_CHARS) };
}

/**
 * The dialog's own lines above its paragraph: those under the last frame line, or the last {@link BOX_LINES} when none is on screen. Never the agent's output above the dialog, which may
 * quote any question. PURE.
 */
function dialogBox(above: readonly string[]): readonly string[] {
  const top = above.findLastIndex((line) => isFrame(line));
  return top < 0 ? above.slice(-BOX_LINES) : above.slice(top + 1);
}

/**
 * The command and the warning of a prompt, and the subagent that raised it. The command is the block under the tool's heading, and the warning is the text between it and the question:
 * the blocks after the command, and the paragraph lines above the question's own. 2.1.310 puts a description under the heading, closed by a dashed rule, and the command between two
 * rules: then the description is not the command. A pane whose heading is not on screen has no command to name: the block nearest the question stands for it, with no warning.
 * `boxed` is whether the heading is the top of a box drawn with a dashed rule under it, which is what makes a bare `No` a safety prompt's.
 */
function whatIsAsked(above: readonly string[], preface: readonly string[]): { command: string; warning: string; agent?: string; boxed: boolean } {
  const blocks = blocksOf(above);
  const heading = blocks.findLastIndex((block) => TOOL_HEADING.test(block.lines[0]));
  if (heading < 0) return { command: squeeze(blocks.at(-1)?.lines ?? [], COMMAND_CHARS), warning: squeeze(preface, COMMAND_CHARS), boxed: false };
  const beside = blocks[heading].lines.slice(1);
  // A description under the heading is closed by a rule and the command after it is closed by another; one rule only closes the command itself.
  const described = beside.length > 0 && blocks[heading].ruled && blocks[heading + 1]?.ruled === true;
  const inline = beside.length > 0 && !described;
  const command = inline ? beside : (blocks[heading + 1]?.lines ?? []);
  const warned = [...blocks.slice(heading + (inline ? 1 : 2)).flatMap((block) => block.lines), ...preface].filter((line) => !AUTO_DENY_NOTICE.test(line));
  const agent = TOOL_HEADING.exec(blocks[heading].lines[0])?.[1];
  return { command: squeeze(command, COMMAND_CHARS), warning: squeeze(warned, COMMAND_CHARS), boxed: blocks[heading].ruled, ...(agent === undefined ? {} : { agent }) };
}

/** The lines above the question in blocks, nearest the question last. */
function blocksOf(above: readonly string[]): Block[] {
  const blocks: Block[] = [{ lines: [], ruled: false }];
  /** The block a dashed rule here would close: the last one with lines, while at most one blank line has followed it. */
  let open: Block | undefined;
  let blanks = 0;
  for (const line of above) {
    if (RULE.test(line) && open !== undefined && blanks <= 1) open.ruled = true;
    if (line === "" || isFrame(line) || RULE.test(line)) blocks.push({ lines: [], ruled: false });
    else blocks[blocks.length - 1].lines.push(line);
    blanks = line === "" ? blanks + 1 : 0;
    if (line !== "") open = blocks[blocks.length - 1].lines.length > 0 ? blocks[blocks.length - 1] : undefined;
  }
  return blocks.filter((block) => block.lines.length > 0);
}

/** A trust prompt, when the dialog's own lines ask Claude Code's trust question, with the directory they name. Null for any other dialog. PURE. */
function trustPrompt(box: readonly string[]): PanePrompt | null {
  if (!box.some((line) => TRUST_QUESTION.test(line))) return null;
  const dir = askedDir(box);
  return { kind: "trust", dir, firstLine: trustSentence(dir) };
}

/**
 * The directory a trust dialog names: the text after its heading, or the lines under it, joined, since a pane wraps a long path. A path holds no space here, so the first line that does
 * (the question) ends it, as does a blank line after it. Null when the pane shows no heading or nothing under it. PURE.
 */
function askedDir(lines: readonly string[]): string | null {
  const heading = lines.findLastIndex((line) => NEW_DIRECTORY.test(line));
  if (heading < 0) return null;
  const parts: string[] = [];
  const inline = NEW_DIRECTORY.exec(lines[heading])?.[1].trim() ?? "";
  if (inline !== "") parts.push(inline);
  for (const line of lines.slice(heading + 1)) {
    if (line === "" && parts.length === 0) continue;
    if (line === "" || /\s/.test(line) || isFrame(line)) break;
    parts.push(line);
  }
  return parts.length === 0 ? null : parts.join("");
}

const GUARD_ADVICE = 'Guard variable paths with ${VAR:?}, for example rm -rf "${DIR:?}/x", run it again that way, and carry on.';
const EXPLICIT_PATH_ADVICE = 'Name an explicit path guarded with ${VAR:?}, for example rm -rf "${S:?}/x", never a bare * after cd, run it again that way, and carry on.';
const PARSE_ADVICE = "Claude Code could not parse the command, so rewrite it in plain bash that zsh also reads, with no zsh-only syntax such as `${(f)…}`, `${=…}`, `*(.)` or `=(…)`: "
  + "read a file list with `xargs -d '\\n' cmd < file` or a `while IFS= read -r` loop, run it again that way, and carry on.";
const SUBAGENT_ADVICE = "Subagents follow the same rules on an unattended run: tell your subagent, or run the command yourself, guarded.";

/** How the message names the main agent's own command. PURE. */
const ownCommand = (command: string): string => (command === "" ? "your last command" : `your command \`${command}\``);

/**
 * The one message that tells the agent what was refused and why. A rewrite in plain bash for the parse warning, guard advice for the empty-variable warning, an explicit guarded path for the unresolvable-target one, and "another way"
 * for any other prompt. PURE. The warning is quoted when there is one, and the command is named. A subagent's prompt names the subagent and says it follows the same rules (A11-209).
 */
export function declineMessage({ command, warning, agent }: { command: string; warning: string; agent?: string }): string {
  const named = agent === undefined ? ownCommand(command) : subagentCommand(command, agent);
  const why = warning === "" ? "." : `: "${warning}".`;
  return `The board answered No to a Claude Code safety prompt on ${named}${why} Nobody answers prompts on an unattended run. ${adviceFor(warning)}${agent === undefined ? "" : ` ${SUBAGENT_ADVICE}`}`;
}

/** How the message names a command one of the main agent's subagents ran. PURE. */
function subagentCommand(command: string, agent: string): string {
  const ranBy = `your \`${agent}\` subagent ran`;
  return command === "" ? `the last command ${ranBy}` : `the command \`${command}\` that ${ranBy}`;
}

/**
 * The advice for the warning: rewrite in plain bash a command that could not be parsed, guard a path that could be empty, name an explicit path where one cannot be resolved, and "another
 * way" for any other prompt. PURE.
 */
function adviceFor(warning: string): string {
  if (PARSE_WARNING.test(warning)) return PARSE_ADVICE;
  if (EMPTY_VARIABLE_WARNING.test(warning)) return GUARD_ADVICE;
  return UNRESOLVABLE_TARGET_WARNING.test(warning) ? EXPLICIT_PATH_ADVICE : "Do it another way that raises no prompt, and carry on.";
}
