// no-token: none -- herdr, git, the tracker and the clock are injected; the pool is driven over fakes and nothing is spawned
/**
 * A11-496: a worker's pane stopped on a dialog the board cannot classify gets the run one fresh agent in a fresh pane, its text logged; the second time it waits for a person as before. Trust and safety prompts are
 * never restarted, and nothing is pressed in any of them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { boardLogOf } from "./board-log-capture.ts";
import { PRIVATE_ADDRESS } from "./fixtures/pane/pane-fixtures.ts";
import { poolFixture } from "./pool-fixture.ts";
import { herdrName } from "./pool.ts";
import { ticketDir } from "./ticket-paths.ts";
import { BRIEF_FILE } from "./worker-files.ts";
import { logOf } from "./queue/run-log.ts";
import { replace } from "./queue/queue-entries-and-outcomes.ts";
import { replacedLine } from "./fallback-once.ts";
import { MAX_SAFETY_DECLINES } from "./pool-decline.ts";
import { ADD_DIR_TRUST, ASK_USER, BOX, DANGEROUS_RM, IMPORTS } from "./safety-prompt-fixture.ts";

const KEY = "NBF-1";
const ASKED = "Which database should the migration use?";
const ASK_TEXT = `${ASKED}\nPostgres\nSQLite (esc)\nType something else`;
const WHY = `its pane stopped on a dialog the board cannot classify ("${ASKED}")`;

/** NBF-1 started in workspace w1, its agent blocked on a pane showing `pane`. */
async function blockedOn(pane: string) {
  const made = poolFixture({ keys: [KEY] });
  await made.pool.tick();
  made.status.set(herdrName(KEY), "blocked");
  made.herdr.screens.set("w1:p1", pane);
  return { ...made, run: () => made.entry(KEY) };
}

const keysSent = (calls: readonly string[][]): string[][] => calls.filter((args) => args.includes("send-keys"));
const closed = (calls: readonly string[][], workspace: string): boolean => calls.some((args) => args.includes("workspace") && args.includes("close") && args.includes(workspace));
const dialogLogged = (lines: readonly string[], text: string): boolean => lines.some((line) => line.includes(`${KEY}: its pane stopped on a dialog the board cannot classify: ${text}`));

test("A11-496: a dialog the board cannot classify, seen on two passes, gets the run one fresh agent in a fresh pane, with the dialog's text logged and nothing pressed", async () => {
  const made = await blockedOn(ASK_USER);
  const first = await boardLogOf(() => made.pool.tick());
  assert.ok(dialogLogged(first, ASK_TEXT), "the dialog's whole text is logged when it is first seen");
  assert.deepEqual([made.run().phase, made.run().waiting, made.run().fallbacks], ["running", undefined, undefined], "one pass is not enough, since the start path may be answering it, and no person is asked meanwhile");
  const second = await boardLogOf(() => made.pool.tick());
  assert.ok(!dialogLogged(second, ASK_TEXT), "the same dialog in the same pane is logged once");
  assert.ok(closed(made.herdr.calls, "w1"), "the stuck pane's workspace is closed");
  const events = logOf(made.store.get(), KEY);
  const requeued = events.findIndex((event) => event.kind === "requeued" && event.why === "fallback");
  assert.ok(requeued > 0, "the requeue is logged as a fallback");
  assert.equal(events.slice(0, requeued).some((event) => event.kind === "needs-you"), false, "no person is asked before the fresh agent");
  await made.pool.tick();
  const fresh = made.run();
  assert.deepEqual([fresh.phase, fresh.fallbacks, fresh.freshAgent?.why, fresh.session], ["running", ["unknown-dialog"], WHY, undefined]);
  assert.notEqual(fresh.workspace, "w1", "a fresh pane, in a workspace of its own");
  const starts = made.herdr.calls.filter((args) => args.includes("workspace") && args.includes("create"));
  assert.equal(starts.length, 2);
  assert.ok(!starts[1].join(" ").includes("--resume"), "the fresh agent resumes no session");
  assert.ok(readFileSync(join(ticketDir(made.settings, KEY), BRIEF_FILE), "utf8").includes(replacedLine(WHY)), "its brief says why, with the dialog's first line");
  assert.deepEqual(keysSent(made.herdr.calls), [], "nothing is pressed in the dialog");
});

test("A11-496: the same dialog on the fresh agent's pane is not restarted again: the run waits for a person with its first line, and the text is logged again", async () => {
  const made = await blockedOn(ASK_USER);
  await made.pool.tick();
  await made.pool.tick();
  await made.pool.tick();
  const pane = `${made.run().workspace}:p1`;
  made.herdr.screens.set(pane, ASK_USER);
  const lines = await boardLogOf(async () => {
    for (let pass = 0; pass < 3; pass += 1) await made.pool.tick();
  });
  assert.ok(dialogLogged(lines, ASK_TEXT), "the fresh pane's dialog is logged too");
  assert.deepEqual([made.run().phase, made.run().waiting, made.run().prompt, made.run().fallbacks], ["running", true, ASKED, ["unknown-dialog"]], "Needs you, as before");
  assert.equal(made.herdr.calls.filter((args) => args.includes("workspace") && args.includes("create")).length, 2, "no third agent");
  assert.deepEqual(keysSent(made.herdr.calls), []);
});

test("A11-496: a dialog that clears between two passes is not restarted", async () => {
  const made = await blockedOn(ASK_USER);
  await made.pool.tick();
  made.herdr.screens.set("w1:p1", "");
  await made.pool.tick();
  made.herdr.screens.set("w1:p1", ASK_USER);
  await made.pool.tick();
  assert.deepEqual([made.run().workspace, made.run().fallbacks], ["w1", undefined], "two passes in a row are needed");
});

test("A11-496: a start dialog still standing after the board's four answers gets one fresh agent", async () => {
  const made = await blockedOn(IMPORTS);
  for (let pass = 0; pass < 4; pass += 1) await made.pool.tick();
  assert.equal(keysSent(made.herdr.calls).length, 4, "the start dialog is answered four times, as before");
  assert.equal(made.run().fallbacks, undefined);
  await made.pool.tick();
  await made.pool.tick();
  assert.equal(keysSent(made.herdr.calls).length, 4, "no fifth answer");
  assert.ok(closed(made.herdr.calls, "w1"));
  assert.deepEqual(made.run().fallbacks, ["unknown-dialog"]);
});

test("A11-496: a trust prompt is never restarted nor answered, and the card names it as before", async () => {
  const made = await blockedOn(ADD_DIR_TRUST);
  for (let pass = 0; pass < 3; pass += 1) await made.pool.tick();
  assert.deepEqual([made.run().workspace, made.run().fallbacks, made.run().waiting], ["w1", undefined, true]);
  assert.match(made.run().prompt ?? "", /^Claude Code is asking to trust /);
  assert.deepEqual(keysSent(made.herdr.calls), []);
});

test("A11-496: a safety prompt past the board's declines is not restarted: it waits for a person, as before", async () => {
  const made = await blockedOn(DANGEROUS_RM);
  made.store.set(replace(made.store.get(), KEY, (entry) => ({ ...entry, declined: { command: "rm", warning: "", at: 0, count: MAX_SAFETY_DECLINES, told: true } })));
  for (let pass = 0; pass < 3; pass += 1) await made.pool.tick();
  assert.deepEqual([made.run().workspace, made.run().fallbacks, made.run().waiting], ["w1", undefined, true]);
  assert.deepEqual(keysSent(made.herdr.calls), []);
});

test("A11-496: a talk session on a dialog the board cannot classify is not restarted, and the text is still logged", async () => {
  const made = await blockedOn(ASK_USER);
  made.store.set(replace(made.store.get(), KEY, (entry) => ({ ...entry, talk: true })));
  const lines = await boardLogOf(async () => {
    for (let pass = 0; pass < 3; pass += 1) await made.pool.tick();
  });
  assert.ok(dialogLogged(lines, ASK_TEXT));
  assert.deepEqual([made.run().workspace, made.run().fallbacks, made.run().waiting], ["w1", undefined, true], "a person is at its terminal");
  assert.equal(closed(made.herdr.calls, "w1"), false);
});

test("A11-496: a dialog whose first line changes from pass to pass, such as one with a clock, still gets its fresh agent on the second pass", async () => {
  const made = await blockedOn(BOX("Waiting for your answer: 0:30 left", "❯ 1. Go on", "  2. Stop"));
  await made.pool.tick();
  made.herdr.screens.set("w1:p1", BOX("Waiting for your answer: 0:29 left", "❯ 1. Go on", "  2. Stop"));
  await made.pool.tick();
  assert.deepEqual(made.run().fallbacks, ["unknown-dialog"]);
});

test("A11-496: the dialog's text is logged with private addresses redacted", async () => {
  const made = await blockedOn(BOX(`Capture from the worker at ${PRIVATE_ADDRESS}?`, "❯ 1. Yes", "  2. Pick another"));
  const lines = await boardLogOf(() => made.pool.tick());
  assert.ok(dialogLogged(lines, "Capture from the worker at [redacted: private LAN IPv4 address]?"));
  assert.ok(!lines.some((line) => line.includes(PRIVATE_ADDRESS)));
});
