// no-token: gh -- pure reader, handed pane text
// A11-509: Claude Code's parse-safety prompt, on a command its bash parser cannot read (zsh's `${(f)…}`), is read as a safety prompt the board declines, and the message says to rewrite the
// command in plain bash. The pane is `PARSE_RM`, a capture of Claude Code 2.1.337.
import { test } from "node:test";
import assert from "node:assert/strict";
import { declineMessage, readSafetyPrompt } from "./safety-prompt.ts";
import { MAIN_RM, PANE_COLUMNS, PARSE_COMMAND, PARSE_RM, PARSE_WARNING_TEXT } from "./safety-prompt-fixture.ts";

test("A11-509: the 2.1.337 parse-safety prompt reads as a safety prompt, with its command and its warning, and without the countdown", () => {
  assert.deepEqual(readSafetyPrompt(PARSE_RM), { kind: "safety", command: PARSE_COMMAND, warning: PARSE_WARNING_TEXT, firstLine: "Do you want to proceed?" });
});

test("A11-509: a countdown that says \"automatically block\" is not quoted as the warning, as one that says \"automatically deny\" is not", () => {
  const deny = MAIN_RM.replace("automatically deny", "automatically block");
  const prompt = readSafetyPrompt(deny);
  assert.equal(prompt?.kind === "safety" && prompt.warning, "Dangerous rm operation on statically-unresolvable target: /tmp/scratch/cap/*");
});

test("A11-509: a dashed rule closes the description above it across one blank line, as 2.1.337 draws it, and not across two, or a frame", () => {
  const description = " Split empty file output into array and print it\n\n";
  const framed = PARSE_RM.replace(description, `${description.trimEnd()}\n${"─".repeat(PANE_COLUMNS)}\n`);
  assert.equal(readSafetyPrompt(framed)?.kind, "unrecognised", "a frame between the description and the rule is not the 2.1.337 layout, so the bare No is not declined");
  assert.equal(readSafetyPrompt(PARSE_RM.replace(description, `${description}\n`))?.kind, "unrecognised", "two blank lines do not join a block to the rule below them");
});

test("A11-509: the message for the parse warning says the command could not be parsed and to rewrite it in plain bash, for both wordings of the warning", () => {
  for (const warning of [PARSE_WARNING_TEXT, "This command could not be checked for dangerous rm operations: the shell may read it differently than it was parsed."]) {
    const message = declineMessage({ command: PARSE_COMMAND, warning });
    assert.match(message, /^The board answered No to a Claude Code safety prompt on your command `FILES=\(\$\{\(f\)/);
    assert.match(message, /Claude Code could not parse the command, so rewrite it in plain bash that zsh also reads/, warning);
    for (const part of ["`${(f)…}`", "`${=…}`", "`*(.)`", "`=(…)`", "xargs -d '\\n' cmd < file", "while IFS= read -r"]) assert.ok(message.includes(part), part);
    assert.ok(!message.includes("${VAR:?}"), "no guard advice: nothing here is a variable path");
  }
});
