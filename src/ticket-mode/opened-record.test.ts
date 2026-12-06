// no-token: gh -- the record is a file in a temporary folder; nothing is spawned
// A11-358: a record of the pull requests a run opened that cannot be read whole says so, and is never read as "the run opened none"
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { createdPullOf, createsPull, readOpenedRecord, recordOpenedPull } from "./opened-record.ts";
import { OPENED_FILE } from "./worker-files.ts";

const LAB = { repo: "a11ign/lab", url: "https://github.com/a11ign/lab/pull/159" };
const TOOLCHAIN = { repo: "a11ign/toolchain", url: "https://github.com/a11ign/toolchain/pull/60" };
const line = (pull: object) => `${JSON.stringify(pull)}\n`;

test("A11-358: no record yet is no problem, and a whole one reads whole", () => {
  const dir = tmpDir("ticket-record-");
  assert.deepEqual(readOpenedRecord(dir), { pulls: [], problem: null });
  writeFileSync(join(dir, OPENED_FILE), line(LAB) + line(TOOLCHAIN));
  assert.deepEqual(readOpenedRecord(dir), { pulls: [LAB, TOOLCHAIN], problem: null });
});

test("A11-358: a line that is not a pull request is reported and the others are kept", () => {
  const dir = tmpDir("ticket-record-");
  writeFileSync(join(dir, OPENED_FILE), `${line(LAB)}{not json\n${line({ repo: 1 })}${line(TOOLCHAIN)}`);
  assert.deepEqual(readOpenedRecord(dir), { pulls: [LAB, TOOLCHAIN], problem: "2 of 4 lines of opened-pulls.jsonl are not a pull request" });
});

test("A11-358: a record that cannot be read at all is reported with the reason, not read as empty", () => {
  const dir = tmpDir("ticket-record-");
  mkdirSync(join(dir, OPENED_FILE));
  const record = readOpenedRecord(dir);
  assert.deepEqual(record.pulls, []);
  assert.match(record.problem ?? "", /^opened-pulls\.jsonl cannot be read \(EISDIR/);
});

/** What `pr:open create` printed in A11-495's run (2026-12-05): a suite's log, with the fixture addresses inside its lines, and the new pull request's address on a line of its own at the very end. */
const FIXTURE = "https://github.com/x/nbl-ui-netbox/pull/1";
const REAL = "https://github.com/a11ign/agent-org/pull/2191";
const suiteLog = (lines: number) => Array.from({ length: lines }, (_, n) => `ticket:serve: ${FIXTURE}: started ${n}, and ${FIXTURE} again`).join("\n");
const CREATE = "cd agent-org && node bin.ts pr:open create --title t --body-file b.md";

test("A11-550: the address a creating command printed on a line of its own is the pull request, not a fixture address a test log printed inside its lines", () => {
  const output = `${suiteLog(50)}\nrunning acceptance\n${FIXTURE}\n  x ${FIXTURE}\n${REAL}\n`;
  assert.deepEqual(createdPullOf(CREATE, { stdout: output }), { repo: "a11ign/agent-org", url: REAL });
  assert.deepEqual(createdPullOf("gh pr create --title t", `Creating pull request\n\n  ${REAL}  \r\n`), { repo: "a11ign/agent-org", url: REAL }, "a line of its own may have spaces around it, and a carriage return");
});

test("A11-550: an output cut short before the address (the hook is given 30,000 characters) records nothing, and the lines of fixture addresses are never taken for the pull request", () => {
  const full = `${suiteLog(400)}\n${REAL}\n`;
  assert.ok(full.length > 30_000, "the incident's shape: the real address is past the cut");
  assert.equal(createdPullOf(CREATE, { stdout: full.slice(0, 30_000) }), null);
  assert.deepEqual(createdPullOf(CREATE, { stdout: full }), { repo: "a11ign/agent-org", url: REAL }, "POSITIVE CONTROL: the whole output gives the real address");
  assert.equal(createdPullOf(CREATE, { stdout: `Created ${REAL}` }), null, "an address inside a longer line is not the creating command's own line");
});

test("A11-550: a command that creates a pull request is told apart from one that does not, so the hook can say when it read no address", () => {
  assert.equal(createsPull(CREATE), true);
  assert.equal(createsPull("gh pr create --title t"), true);
  assert.equal(createsPull("gh pr view 60"), false);
  assert.equal(createsPull("grep -rn 'gh pr create' docs/"), false);
});

test("A11-550: while a test runs, the record in the board's live state directory is not written, and nothing is created there; a temporary folder is", () => {
  const live = join(homedir(), ".local", "state", "agent-org", "tickets", "A11-550-never-exists");
  assert.notEqual(process.env.AGENT_ORG_UNDER_TEST, undefined, "the rstest config sets the mark for every test worker");
  assert.throws(() => recordOpenedPull(live, { repo: "x/nbl-ui-netbox", url: FIXTURE }), /live state directory/);
  assert.equal(existsSync(live), false, "nothing is created");
  assert.throws(() => recordOpenedPull(join(homedir(), ".local", "state", "agent-org", "tickets", "..", "tickets", "A11-550-never-exists"), { repo: "x/nbl-ui-netbox", url: FIXTURE }), /live state directory/, "a path that climbs back in is the same place");
  const dir = tmpDir("ticket-record-");
  recordOpenedPull(dir, { repo: "x/nbl-ui-netbox", url: FIXTURE });
  assert.deepEqual(readOpenedRecord(dir).pulls, [{ repo: "x/nbl-ui-netbox", url: FIXTURE }], "the tripwire holds the live directory alone");
});
