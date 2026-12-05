// no-token: gh -- pure reader, handed pane text
// A11-174: what a running agent's pane shows when Claude Code stops to ask a person, and the one message that tells the agent its prompt was answered No.
//
// The panes are in `safety-prompt-fixture.ts`: reconstructions, and the two captures of Claude Code 2.1.310 (A11-209).
import { test } from "node:test";
import assert from "node:assert/strict";
import { declineMessage, DIALOG_TEXT_CHARS, readSafetyPrompt } from "./safety-prompt.ts";
import { ASK_USER, BOX, DANGEROUS_RM, DANGEROUS_RM_CLOSE, EDIT, IDLE, IMPORTS, MAIN_RM, MOVED_PAST, SUBAGENT_RM, TRUST, WORKING } from "./safety-prompt-fixture.ts";
import { ADD_DIR, ADD_DIR_TRUST, ADD_DIR_TRUST_CAPTURE } from "./safety-prompt-fixture.ts";

test("A11-174: the dangerous-rm pane reads as a safety prompt, with its command and its warning", () => {
  assert.deepEqual(readSafetyPrompt(DANGEROUS_RM), {
    kind: "safety", command: "rm -f $SC/*.done Remove the done markers", warning: "Dangerous rm operation on possibly-empty variable path", firstLine: "Do you want to proceed?",
  });
});

test("A11-174: a warning drawn directly above the question is still the warning, and the prompt is still a safety prompt", () => {
  assert.deepEqual(readSafetyPrompt(DANGEROUS_RM_CLOSE), {
    kind: "safety", command: "rm -f $SC/*.done", warning: "Dangerous rm operation on possibly-empty variable path", firstLine: "Dangerous rm operation on possibly-empty variable path",
  });
});

test("A11-174: an edit confirmation is a safety prompt too, with no warning", () => {
  assert.deepEqual(readSafetyPrompt(EDIT), { kind: "safety", command: "src/app.ts", warning: "", firstLine: "Do you want to make this edit to app.ts?" });
});

test("A11-174: a command is cut to 200 characters", () => {
  const long = BOX("Bash command", "", `  echo ${"x".repeat(300)}`, "", "Do you want to proceed?", "❯ 1. Yes", "  2. No (esc)");
  const prompt = readSafetyPrompt(long);
  assert.equal(prompt?.kind === "safety" && prompt.command.length, 200);
});

test("A11-174: NEGATIVE CONTROLS: a dialog that is not Claude Code's permission prompt is unrecognised, with its first line, and anything that is not a dialog is null", () => {
  for (const [name, pane, firstLine] of [
    ["the external CLAUDE.md imports dialog", IMPORTS, "This project's CLAUDE.md imports files outside the current working directory."],
    ["a question menu", ASK_USER, "Which database should the migration use?"],
  ] as const) {
    const prompt = readSafetyPrompt(pane);
    assert.deepEqual(prompt?.kind === "unrecognised" ? { kind: prompt.kind, firstLine: prompt.firstLine } : prompt, { kind: "unrecognised", firstLine }, `${name} is left for a person`);
  }
  for (const [name, pane] of [["an idle prompt", IDLE], ["a working pane", WORKING], ["a dialog the output has moved past", MOVED_PAST], ["an empty pane", ""], ["a pane that could not be read", null]] as const) {
    assert.equal(readSafetyPrompt(pane), null, `${name} shows no dialog`);
  }
});

test("A11-496: an unrecognised dialog carries its text, the dialog's own lines, its question and its choices, for the log", () => {
  assert.deepEqual(readSafetyPrompt(IMPORTS), {
    kind: "unrecognised", firstLine: "This project's CLAUDE.md imports files outside the current working directory.",
    text: "Allow external CLAUDE.md file imports?\n\nThis project's CLAUDE.md imports files outside the current working directory.\nYes, allow external imports\nNo, disable external imports",
  });
  const asked = readSafetyPrompt(ASK_USER);
  assert.equal(asked?.kind === "unrecognised" && asked.text, "Which database should the migration use?\nPostgres\nSQLite (esc)\nType something else");
});

test("A11-496: an unrecognised dialog's text is cut to 1000 characters", () => {
  const long = [`Which database should the migration use? ${"Postgres or SQLite ".repeat(80)}`, "❯ 1. Postgres", "  2. SQLite", "Enter to confirm"].join("\n");
  const prompt = readSafetyPrompt(long);
  assert.equal(prompt?.kind, "unrecognised");
  assert.equal(prompt?.kind === "unrecognised" && prompt.text.length, DIALOG_TEXT_CHARS);
  assert.equal(DIALOG_TEXT_CHARS, 1000);
});

test("A11-174: a first line is cut to 120 characters", () => {
  const prompt = readSafetyPrompt(BOX("x".repeat(200), "❯ 1. Yes", "  2. No"));
  assert.equal(prompt?.kind, "unrecognised");
  assert.equal(prompt?.firstLine.length, 120);
});

test("A11-174: the message names the command and the warning, and says to guard variable paths for the empty-variable warning", () => {
  const message = declineMessage({ command: "rm -f $SC/*.done", warning: "Dangerous rm operation on possibly-empty variable path" });
  assert.equal(message, 'The board answered No to a Claude Code safety prompt on your command `rm -f $SC/*.done`: "Dangerous rm operation on possibly-empty variable path". '
    + 'Nobody answers prompts on an unattended run. Guard variable paths with ${VAR:?}, for example rm -rf "${DIR:?}/x", run it again that way, and carry on.');
});

test("A11-174: any other safety prompt is told to do it another way, with no guard advice, and a prompt with no warning quotes none", () => {
  const message = declineMessage({ command: "src/app.ts", warning: "" });
  assert.equal(message, "The board answered No to a Claude Code safety prompt on your command `src/app.ts`. Nobody answers prompts on an unattended run. Do it another way that raises no prompt, and carry on.");
  assert.ok(!declineMessage({ command: "curl x", warning: "Some other warning" }).includes("${VAR:?}"));
});

const RM_COMMAND = 'S=/tmp/scratch/cap; cd "$S/x" && rm -rf *';
const RM_WARNING = "Dangerous rm operation on statically-unresolvable target: /tmp/scratch/cap/*";

test("A11-209: a subagent's captured prompt reads as a safety prompt with its command, its warning and the subagent's name", () => {
  assert.deepEqual(readSafetyPrompt(SUBAGENT_RM), { kind: "safety", command: RM_COMMAND, warning: RM_WARNING, agent: "general-purpose", firstLine: "Do you want to proceed?" });
});

test("A11-209: the main agent's captured prompt reads the same, with no agent key and without the auto-deny notice in its warning", () => {
  assert.deepEqual(readSafetyPrompt(MAIN_RM), { kind: "safety", command: RM_COMMAND, warning: RM_WARNING, firstLine: "Do you want to proceed?" });
});

test("A11-209: a subagent's name is kept whatever it is, and a heading without ` from the ... agent` has none", () => {
  const agentOf = (heading: string): string | undefined => {
    const prompt = readSafetyPrompt(SUBAGENT_RM.replace("Bash command · from the general-purpose agent", heading));
    assert.equal(prompt?.kind, "safety");
    return prompt?.kind === "safety" ? prompt.agent : undefined;
  };
  assert.equal(agentOf("Bash command · from the code-reviewer agent"), "code-reviewer");
  assert.equal(agentOf("Bash command · from the Plan agent"), "Plan");
  assert.equal(agentOf("Bash command"), undefined);
});

test("A11-209: a bare `No` is a safety prompt's only in a tool's ruled box: a heading-like line, a start dialog or a longer No elsewhere stays unrecognised", () => {
  const headless = SUBAGENT_RM.replace("Bash command · from the general-purpose agent", "Something else");
  assert.equal(readSafetyPrompt(headless)?.kind, "unrecognised", "no tool heading");
  const unrecognised = (name: string, pane: string): void => assert.equal(readSafetyPrompt(pane)?.kind, "unrecognised", name);
  unrecognised("a question with no heading", BOX("Do you want to leave?", "❯ 1. Yes", "  2. No"));
  unrecognised("a heading far above an unrelated question", ["Read file", "notes.md", "", "● Done reading.", "", "Do you want to use the staging database?", "❯ 1. Yes", "  2. No", "Esc to cancel"].join("\n"));
  unrecognised("a prose block that starts with a heading word", ["Fetch", "the release notes then summarise", "", "Do you want to ship it today?", "❯ 1. Yes", "  2. No"].join("\n"));
  unrecognised("a trust question whose No means exit", ["Tool use", "", "Do you want to trust this folder?", "1. Yes, proceed", "2. No, exit", "Enter to confirm · Esc to cancel"].join("\n"));
  unrecognised("a No that is longer than No, under a ruled box", SUBAGENT_RM.replace("  2. No", "  2. No (recommended)"));
  unrecognised("an edit with a bare No and no ruled box", BOX("Edit file", "", "  src/app.ts", "", "Do you want to make this edit to app.ts?", "❯ 1. Yes", "  2. No"));
});

test("A11-209: a rule that closes the command itself leaves the command where it was, and the text after it is the warning", () => {
  const prompt = readSafetyPrompt(["Bash command", "  rm -rf $X/y", "╌╌╌╌╌╌╌╌", "Dangerous rm operation on possibly-empty variable path", "", "Do you want to proceed?", "❯ 1. Yes", "  2. No"].join("\n"));
  assert.deepEqual(prompt, { kind: "safety", command: "rm -rf $X/y", warning: "Dangerous rm operation on possibly-empty variable path", firstLine: "Do you want to proceed?" });
});

test("A11-209: the message for a subagent's prompt names the subagent and the command, quotes the warning, says to name a guarded path and that subagents follow the same rules", () => {
  assert.equal(declineMessage({ command: RM_COMMAND, warning: RM_WARNING, agent: "general-purpose" }),
    `The board answered No to a Claude Code safety prompt on the command \`${RM_COMMAND}\` that your \`general-purpose\` subagent ran: "${RM_WARNING}". Nobody answers prompts on an unattended run. `
    + 'Name an explicit path guarded with ${VAR:?}, for example rm -rf "${S:?}/x", never a bare * after cd, run it again that way, and carry on. '
    + "Subagents follow the same rules on an unattended run: tell your subagent, or run the command yourself, guarded.");
  assert.equal(declineMessage({ command: "", warning: "", agent: "Plan" }),
    "The board answered No to a Claude Code safety prompt on the last command your `Plan` subagent ran. Nobody answers prompts on an unattended run. Do it another way that raises no prompt, and carry on. "
    + "Subagents follow the same rules on an unattended run: tell your subagent, or run the command yourself, guarded.");
});

test("A11-209: the main agent's message gives the explicit-path advice for the unresolvable-target warning, and no word of subagents", () => {
  const message = declineMessage({ command: RM_COMMAND, warning: RM_WARNING });
  assert.ok(message.includes('Name an explicit path guarded with ${VAR:?}, for example rm -rf "${S:?}/x", never a bare * after cd'));
  assert.ok(!message.includes("subagent"));
});

const ASKING = `Claude Code is asking to trust ${ADD_DIR}: answer it in the terminal`;

test("A11-468: the add-dir trust dialog reads as a trust prompt naming its directory, in the reconstruction of 2.1.326 and the capture of 2.1.336", () => {
  assert.deepEqual(readSafetyPrompt(ADD_DIR_TRUST), { kind: "trust", dir: ADD_DIR, firstLine: ASKING });
  assert.deepEqual(readSafetyPrompt(ADD_DIR_TRUST_CAPTURE), { kind: "trust", dir: ADD_DIR, firstLine: ASKING });
});

test("A11-468: a path the pane wraps is joined, and a path on the heading's own line is read there", () => {
  const wrapped = ADD_DIR_TRUST.replace(` ${ADD_DIR}`, " /home/agent/.local/state/agent-org/\n tickets/A11-467");
  assert.deepEqual(readSafetyPrompt(wrapped), { kind: "trust", dir: ADD_DIR, firstLine: ASKING });
  const inline = ADD_DIR_TRUST.replace(` Adding a new directory:\n\n ${ADD_DIR}`, ` Moving to a new directory: ${ADD_DIR}`);
  assert.deepEqual(readSafetyPrompt(inline), { kind: "trust", dir: ADD_DIR, firstLine: ASKING });
});

test("A11-468: a trust dialog with no readable path, and the start dialog, ask to trust a directory", () => {
  const unnamed = ADD_DIR_TRUST.replace(` Adding a new directory:\n\n ${ADD_DIR}\n`, "");
  const sentence = "Claude Code is asking to trust a directory: answer it in the terminal";
  assert.deepEqual(readSafetyPrompt(unnamed), { kind: "trust", dir: null, firstLine: sentence });
  assert.deepEqual(readSafetyPrompt(TRUST), { kind: "trust", dir: null, firstLine: sentence }, "the start dialog is no longer \"unrecognised\"");
});

test("A11-468: a safety prompt stays one, even when the agent's output above its box quotes the trust question", () => {
  assert.equal(readSafetyPrompt(DANGEROUS_RM)?.kind, "safety");
  const quoted = `● The ticket says the pane read "Is this a directory you created or one you trust?"\n\n${MAIN_RM}`;
  assert.equal(readSafetyPrompt(quoted)?.kind, "safety");
});

test("A11-468: a command, a description, an agent's output or a question that quotes the trust question is not a trust prompt", () => {
  const QUOTED = '"Is this a directory you created or one you trust?"';
  const grep = readSafetyPrompt(DANGEROUS_RM.replace("rm -f $SC/*.done", `grep -rn ${QUOTED} src`));
  assert.equal(grep?.kind, "safety", "a command that quotes it is still declined");
  assert.equal(readSafetyPrompt(MAIN_RM.replace("Delete junk files inside the cap/x scratch folder", `Is this a directory you created or one you trust? check`))?.kind, "safety",
    "a safety prompt is read first, whatever its description says");
  const frameless = readSafetyPrompt(["● I will look for " + QUOTED, "", "Which database?", "❯ 1. Postgres", "  2. SQLite", "Enter to confirm"].join("\n"));
  assert.deepEqual([frameless?.kind, frameless?.firstLine], ["unrecognised", "Which database?"], "an agent's output above a frameless menu");
  assert.equal(readSafetyPrompt(BOX(`Should I answer ${QUOTED} Yes?`, "❯ 1. Yes", "  2. No (esc)"))?.kind, "unrecognised", "a question that quotes it");
});
