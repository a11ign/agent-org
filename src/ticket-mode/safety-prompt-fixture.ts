// no-token: gh -- text only
// module: Claude Code pane fixtures for the tests of the safety-prompt reader and of the pool's decline of it (A11-174)
//
// The older dangerous-rm panes are RECONSTRUCTIONS around the A11-160 command `rm -f $SC/*.done`, not a capture, as `LIMIT_MENU` in `pane-dialog.test.ts` is. Each negative control is a screen a looser
// reader would decline: the two start dialogs (their No means exit), the folder-trust dialog, a question menu, an idle prompt, a working pane, and a dialog the output has moved past.

export const BOX = (...rows: string[]): string => ["● Bash(…)", "╭────────────────────────────────────────────────────╮", ...rows.map((row) => `│ ${row.padEnd(50)} │`), "╰────────────────────────────────────────────────────╯"].join("\n");

/** The A11-160 prompt, reconstructed: the tool heading, the command and its description, the warning, the question and the choices. */
export const DANGEROUS_RM = BOX("Bash command", "", "  rm -f $SC/*.done", "  Remove the done markers", "", "Dangerous rm operation on possibly-empty variable path", "",
  "Do you want to proceed?", "❯ 1. Yes", "  2. No, and tell Claude what to do differently (esc)");
/** The same prompt with the warning directly above the question and no blank line between them. */
export const DANGEROUS_RM_CLOSE = BOX("Bash command", "", "  rm -f $SC/*.done", "", "Dangerous rm operation on possibly-empty variable path", "Do you want to proceed?", "❯ 1. Yes", "  2. No (esc)");
export const EDIT = BOX("Edit file", "", "  src/app.ts", "", "Do you want to make this edit to app.ts?", "❯ 1. Yes", "  2. Yes, allow all edits during this session (shift+tab)", "  3. No, and tell Claude what to do differently (esc)");
export const IMPORTS = "  Allow external CLAUDE.md file imports?\n\n  This project's CLAUDE.md imports files outside the current working directory.\n\n ❯ 1. Yes, allow external imports\n   2. No, disable external imports";
export const TRUST = " Quick safety check: Is this a project you created or one you trust? (Like your own code, a\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel";
export const ASK_USER = BOX("Which database should the migration use?", "", "❯ 1. Postgres", "  2. SQLite (esc)", "  3. Type something else");
export const IDLE = "● The change is in.\n\n╭────────────────────────────────╮\n│ > Try \"fix lint errors\"        │\n╰────────────────────────────────╯\n  ? for shortcuts";
export const WORKING = "Running the suite\n  1. parse passed\n  2. render passed\n\n✻ Working… (12s · esc to interrupt)";
export const MOVED_PAST = `${DANGEROUS_RM}\n\n● Skipped it, as asked.\n\n╭────────────────────────────────╮\n│ >                              │\n╰────────────────────────────────╯`;

// A11-209: TWO CAPTURES, not reconstructions. Claude Code 2.1.310, 2026-10-24, through herdr's `agent read --source visible`: a scratch session ran a general-purpose subagent, then the main
// agent, on `S=...; cd "$S/x" && rm -rf *`. Only the scratch folder's path is shortened to /tmp/scratch, and the lines above the dialog are cut. This Claude Code draws no side bars, a dashed
// rule (╌) round the command, `2. No` with no `(esc)`, and for a subagent the heading `Bash command · from the general-purpose agent`. The description sits under the heading, then the command,
// then the warning, each between dashed rules. Esc on the subagent's dialog denied it. `MAIN_RM` also carries the auto-deny line this version adds once the dialog has sat a while.

/** A general-purpose subagent's prompt, as captured. */
export const SUBAGENT_RM = [
  "✻ Waiting for 1 background agent to finish",
  "",
  "───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────",
  " Bash command · from the general-purpose agent",
  " Delete junk test files in the cap/x scratch directory",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " │ S=/tmp/scratch/cap; cd",
  " │ \"$S/x\" && rm -rf *",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " │ Dangerous rm operation on statically-unresolvable target:",
  " │ /tmp/scratch/cap/*",
  "",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. No",
  "",
  " Esc to cancel · Tab to amend · ctrl+x ctrl+k twice to stop background agents",
].join("\n");

/** The main agent's own prompt on the same command, as captured. */
export const MAIN_RM = [
  "  Deleting junk files inside the cap/x scratch folder",
  "  ⎿  $ S=/tmp/scratch/cap; cd",
  "     \"$S/x\" && rm -rf *",
  "",
  "───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────",
  " Bash command",
  " Delete junk files inside the cap/x scratch folder",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " │ S=/tmp/scratch/cap; cd",
  " │ \"$S/x\" && rm -rf *",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " │ Dangerous rm operation on statically-unresolvable target:",
  " │ /tmp/scratch/cap/*",
  " ⚠ Claude Code will automatically deny this request in 1:55, to avoid blocking progress on an unattended session",
  "",
  "",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. No",
  "",
  " Esc to cancel · Tab to amend",
].join("\n");

// A11-468: THE TRUST DIALOG `--add-dir` RAISES since Claude Code 2.1.326, for a directory its config holds no trust record for, even under `--dangerously-skip-permissions`.

/** The directory both add-dir panes name: A11-467's state directory, the one the ticket saw. */
export const ADD_DIR = "/home/agent/.local/state/agent-org/tickets/A11-467";

/**
 * A RECONSTRUCTION of the 2.1.326 dialog, from the screen the ticket quotes ("❯ No, exit / Yes, add it") and the strings in the 2.1.326 binary, laid out as the 2.1.336 capture below is:
 * the heading, the path, the question, the paragraph, the "Security guide" link and the choices.
 */
export const ADD_DIR_TRUST = [
  "───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────",
  " Adding a new directory:",
  "",
  ` ${ADD_DIR}`,
  "",
  " This session hasn't worked here before. Is this a directory you created or one you trust?",
  " Claude Code'll be able to read, edit, and execute files here. Its skills, commands, and agents load and can run",
  " commands, and so can the git settings of its repository. Your answer holds for this session.",
  "",
  " Security guide",
  "",
  " ❯ No, exit",
  "   Yes, add it",
  "",
  " Enter to confirm · Esc to exit",
].join("\n");

/**
 * A CAPTURE: Claude Code 2.1.336, 2026-12-04, `tmux capture-pane -p` of `claude --add-dir <D> --dangerously-skip-permissions` started in a trusted folder, with the blank lines under the
 * dialog cut. The path is replaced with {@link ADD_DIR}. tmux's plain capture leaves out the selector, which Claude Code draws in colour: the `❯` herdr's read shows on the first choice is put back.
 */
export const ADD_DIR_TRUST_CAPTURE = [
  "",
  "────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────",
  " Adding a new directory:",
  "",
  ` ${ADD_DIR}`,
  "",
  " This session hasn't worked here before. Is this a directory you created or one you trust?",
  " Claude Code'll be able to read, edit, and execute files here. Its skills, commands, and agents load and can run",
  " commands, and so can the git settings of its repository. Your answer holds for this session. Starting Claude Code in",
  " this directory and trusting it there lasts, and covers its whole repository or everything below it.",
  "",
  " Security guide",
  "",
  " ❯ No, start without it",
  "   Yes, add it",
  "",
  " Enter to confirm · Esc to exit",
].join("\n");

// A11-509: A CAPTURE, not a reconstruction. Claude Code 2.1.337, 2026-12-05, `tmux capture-pane -p` of a 200-column scratch session started with `--dangerously-skip-permissions`, asked to
// run the zsh-only `FILES=(${(f)"$(cat /dev/null)"}); echo $FILES`. Its bash parser cannot read `${(f)…}`, so it raises this prompt. The empty lines above the dialog are cut and each dashed
// rule is drawn with `RULE_200`; nothing else is changed. Unlike 2.1.310's `MAIN_RM`, a blank line sits between the description and the rule above the command, and the countdown says
// "block", not "deny" (the ticket quotes the same line at 1:41). Esc on it gave "Did not run 1 call".

/** The width of the scratch session the capture was taken in. */
export const PANE_COLUMNS = 200;
const RULE_200 = "╌".repeat(PANE_COLUMNS);

/** The parse-safety prompt on a zsh-only command, as captured. */
export const PARSE_RM = [
  "  Splitting empty file output into array and printing it",
  "  ⎿  $ FILES=(${(f)\"$(cat /dev/null)\"}); echo $FILES",
  "",
  "─".repeat(PANE_COLUMNS),
  " Bash command",
  " Split empty file output into array and print it",
  "",
  RULE_200,
  " FILES=(${(f)\"$(cat /dev/null)\"}); echo $FILES",
  RULE_200,
  "",
  " │ Claude Code can't be sure it read this command the way the shell will, so it can't rule out a dangerous removal. Read the command, and don't go ahead if you can't tell what it does.",
  " ⚠ Claude Code will automatically block this request in 1:33, to avoid holding up an unattended session",
  "",
  "",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. No",
  "",
  " Esc to cancel · Tab to amend · ctrl+x r to report unwanted prompt",
].join("\n");

/** The command and the warning the parse-safety prompt asks about. */
export const PARSE_COMMAND = 'FILES=(${(f)"$(cat /dev/null)"}); echo $FILES';
export const PARSE_WARNING_TEXT = "Claude Code can't be sure it read this command the way the shell will, so it can't rule out a dangerous removal. Read the command, and don't go ahead if you can't tell what it does.";
