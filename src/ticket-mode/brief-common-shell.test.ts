// no-token: gh -- pure builders over text; nothing is read or spawned
// A11-509: every brief's "Commands that stall an unattended run" says in one line that commands are checked as bash, names the zsh-only forms, and reads a file list with `xargs` or
// a `while read` loop, never `mapfile`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOTH_SHELLS_LINE, STALLING_COMMANDS } from "./brief-common.ts";
import { briefText } from "./worker-files.ts";
import type { Ticket } from "./source.ts";

const ticket = { key: "A11-1", title: "t", description: "d", url: "https://linear.app/x/issue/A11-1", branch: "a11-1", status: "Backlog", statusOrder: 0, team: "A11", project: null, priority: 1 } as Ticket;

test("A11-509: the shell line is one line, says commands are checked as bash, names the zsh-only forms, and reads file lists with xargs or a while-read loop", () => {
  assert.ok(!BOTH_SHELLS_LINE.includes("\n"), "one line");
  assert.match(BOTH_SHELLS_LINE, /^Claude Code checks each command as bash, and the shell that runs it may be zsh/);
  for (const form of ["`${(f)…}`", "`${=…}`", "`*(.)`", "`=(…)`"]) assert.ok(BOTH_SHELLS_LINE.includes(form), form);
  assert.ok(BOTH_SHELLS_LINE.includes("`xargs -d '\\n' cmd < file`"), "xargs, with the newline delimiter as the shell sees it");
  assert.ok(BOTH_SHELLS_LINE.includes("`while IFS= read -r f; do …; done < file`"));
  assert.match(BOTH_SHELLS_LINE, /never `mapfile`, which zsh lacks/);
});

test("A11-509: the stalling-commands section, and so the worker brief, carries the shell line", () => {
  assert.ok(STALLING_COMMANDS.endsWith(` ${BOTH_SHELLS_LINE}`));
  const work = briefText({ ticket, folder: "/f", ticketDir: "/d", attachments: [], clones: { "agent-org": "/work/agent-org" }, worktreeCommand: "w", prOpenCommand: "pr:open" });
  assert.ok(work.includes(`## Commands that stall an unattended run\n\n`), "the section is there");
  assert.ok(work.includes(BOTH_SHELLS_LINE), "the worker brief says it");
});
