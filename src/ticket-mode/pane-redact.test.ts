// no-token: none -- pure functions over strings; nothing is run
// A11-479: a pane's text is passed through the instance's leak patterns before a person is sent it: each match replaced and counted, ANSI escapes stripped
import assert from "node:assert/strict";
import { test } from "node:test";
import { GENERIC_LEAK_PATTERNS } from "../lib/generic-leak-patterns.ts";
import { OTHER_ADDRESSES, paneFixture, PRIVATE_ADDRESS, SSH_KEY_FILE } from "./fixtures/pane/pane-fixtures.ts";
import { instanceLeakPatterns, panePrompt, redactLeaks, redactPane, servesNoProject, stripAnsi } from "./pane-redact.ts";

const LAN = "private LAN IPv4 address";
const KEY_FILE = "a named SSH private key file";

test("every match of every pattern is replaced with its name, and counted per pattern", () => {
  const { text, redactions } = redactLeaks(`ssh -i ${SSH_KEY_FILE} ${OTHER_ADDRESSES.ten} and ${OTHER_ADDRESSES.home}`, GENERIC_LEAK_PATTERNS);
  assert.equal(text, `ssh -i [redacted: ${KEY_FILE}] [redacted: ${LAN}] and [redacted: ${LAN}]`);
  assert.deepEqual(redactions, [{ name: LAN, count: 2 }, { name: KEY_FILE, count: 1 }]);
});

test("a pattern without the g flag still replaces every match, and one with it is not changed", () => {
  const once = [{ name: "token", pattern: /tok_\d+/ }];
  const global = [{ name: "token", pattern: /tok_\d+/g }];
  assert.equal(redactLeaks("tok_1 tok_2 tok_3", once).text, "[redacted: token] [redacted: token] [redacted: token]");
  assert.deepEqual(redactLeaks("tok_1 tok_2", global).redactions, [{ name: "token", count: 2 }]);
  assert.equal(once[0].pattern.lastIndex, 0);
});

test("the tracker's LAN exemption is not applied: an address on its bridge is redacted too", () => {
  assert.equal(redactLeaks(`worker at ${OTHER_ADDRESSES.bridge}`, GENERIC_LEAK_PATTERNS).text, `worker at [redacted: ${LAN}]`);
});

test("ANSI escapes are stripped, colour, cursor and title alike", () => {
  assert.equal(stripAnsi("\x1b[1;32m●\x1b[0m done\x1b[2K\x1b]0;title\x07"), "● done");
  assert.equal(redactPane(`\x1b[31m${PRIVATE_ADDRESS}\x1b[0m`, GENERIC_LEAK_PATTERNS).text, `[redacted: ${LAN}]`);
});

test("a text with no match comes back unchanged, with nothing redacted", () => {
  const idle = paneFixture("idle");
  assert.deepEqual(redactPane(idle, GENERIC_LEAK_PATTERNS), { text: idle, redactions: [] });
});

test("the recorded working pane loses its private address, and keeps the rest", () => {
  const { text, redactions } = redactPane(paneFixture("working-with-lan-address"), GENERIC_LEAK_PATTERNS);
  assert.ok(!text.includes(PRIVATE_ADDRESS));
  assert.match(text, /Reading the worker log at http:\/\/\[redacted: private LAN IPv4 address\]:8765\/capture/);
  assert.deepEqual(redactions, [{ name: LAN, count: 1 }]);
});

test("the prompt is read before redaction, and its fields are redacted the same way", () => {
  const trust = panePrompt(paneFixture("trust"), GENERIC_LEAK_PATTERNS);
  assert.deepEqual(trust, { kind: "trust", dir: "/home/agent/.local/state/agent-org/tickets/A11-467",
    firstLine: "Claude Code is asking to trust /home/agent/.local/state/agent-org/tickets/A11-467: answer it in the terminal" });
  const dirPattern = [{ name: "state folder", pattern: /\/home\/agent\/\.local\/state/ }];
  const redacted = panePrompt(paneFixture("trust"), dirPattern);
  assert.equal(redacted?.kind === "trust" ? redacted.dir : null, "[redacted: state folder]/agent-org/tickets/A11-467");
  assert.ok(!redacted?.firstLine.includes("/home/agent"));
  assert.equal(panePrompt(paneFixture("idle"), GENERIC_LEAK_PATTERNS), null);
  assert.equal(panePrompt(paneFixture("working-with-lan-address"), GENERIC_LEAK_PATTERNS), null);
  assert.equal(panePrompt(paneFixture("safety-rm"), GENERIC_LEAK_PATTERNS)?.kind, "safety");
});

test("A11-496: an unrecognised prompt's text is redacted like its first line", () => {
  const pane = [`● Reading the worker log at http://${PRIVATE_ADDRESS}:8765/capture`, "", "Which worker should the capture use?", `❯ 1. The one at ${PRIVATE_ADDRESS}`, "  2. Another", "Enter to confirm"].join("\n");
  const prompt = panePrompt(pane, GENERIC_LEAK_PATTERNS);
  assert.equal(prompt?.kind, "unrecognised");
  const text = prompt?.kind === "unrecognised" ? prompt.text : "";
  assert.ok(text.includes("Which worker should the capture use?"));
  assert.ok(!text.includes(PRIVATE_ADDRESS), "no address is left in the text");
  assert.match(text, /\[redacted: private LAN IPv4 address\]/);
});

test("the instance's patterns are the project's leakPatterns(), the generic two among them, read on the first call", async () => {
  const names = (await instanceLeakPatterns()).map(({ name }) => name);
  assert.deepEqual(names.slice(0, 2), [LAN, KEY_FILE]);
});

test("only the refusal of a process that serves no project falls back to the generic patterns: a wrong declaration is thrown on", () => {
  const refusal = (field: string) => Object.assign(new Error("REFUSED"), { name: "ProjectDeclarationRefusal", field });
  assert.equal(servesNoProject(refusal("AGENT_ORG_HOST")), true);
  assert.equal(servesNoProject(refusal("leakPatterns[0]")), false);
  assert.equal(servesNoProject(new Error("AGENT_ORG_HOST")), false);
});
