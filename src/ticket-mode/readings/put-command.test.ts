import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { GOOD } from "./reading.test.support.ts";
import { parseReadingText } from "./reading.ts";
import { putReading, type PutFiles } from "./put-command.ts";

const STATE = "/state";

/** A file holding `text` is refused with exit 2 and a line that matches `reason`, and nothing is written. */
function assertRefused(text: string, reason: RegExp): void {
  const files = memory({ "/tmp/reading.json": text });
  const answer = putReading("/tmp/reading.json", STATE, files);
  assert.equal(answer.code, 2);
  assert.match(answer.out, reason);
  assert.match(answer.out, /\/tmp\/reading\.json is not a reading/);
  assert.deepEqual(files.written, {});
}

/** Files held in memory, `held` by path: what `reading:put` read from and wrote to. */
function memory(held: Record<string, string>): PutFiles & { written: Record<string, string> } {
  const written: Record<string, string> = {};
  return {
    written,
    read: (path) => { if (path in held) return held[path]; throw new Error(`ENOENT: no such file ${path}`); },
    writeAtomically: (path, text) => { written[path] = text; },
  };
}

test("A11-548: a good file is queued as <stateDir>/readings/<name>.json and the command says so", () => {
  const files = memory({ "/tmp/reading.json": JSON.stringify(GOOD) });
  assert.deepEqual(putReading("/tmp/reading.json", STATE, files), { code: 0, out: "reading ci-health 2026-11-30 queued for the board" });
  assert.deepEqual(Object.keys(files.written), ["/state/readings/ci-health.json"]);
  assert.deepEqual(parseReadingText(files.written["/state/readings/ci-health.json"]), { ok: true, reading: GOOD }, "what is queued reads back as the reading");
});

test("A11-548: a bad file is exit 2 with the validator's reason and nothing is written", () => {
  assertRefused(JSON.stringify({ ...GOOD, period: "soon" }), /period must be a UTC date/);
  assertRefused("{ nope", /not valid JSON/);
  assertRefused(JSON.stringify({ ...GOOD, schema: 9 }), /schema is 9/);
  assertRefused(JSON.stringify({ ...GOOD, text: "| a |" }), /no markdown table/);
});

test("A11-548: no --file, an empty one, and a file that cannot be read are exit 2 and write nothing", () => {
  const files = memory({});
  assert.deepEqual([putReading(undefined, STATE, files).code, putReading("", STATE, files).code], [2, 2]);
  assert.match(putReading(undefined, STATE, files).out, /usage: reading:put --file=/);
  const missing = putReading("/tmp/absent.json", STATE, files);
  assert.equal(missing.code, 2);
  assert.match(missing.out, /\/tmp\/absent\.json could not be read: ENOENT/);
  assert.deepEqual(files.written, {});
});

test("A11-548: a newer reading of the same name replaces the older, and a reading of another name is a file of its own", () => {
  const files = memory({ "/a": JSON.stringify(GOOD), "/b": JSON.stringify({ ...GOOD, period: "2026-12-07" }), "/c": JSON.stringify({ ...GOOD, name: "token-cost" }) });
  for (const file of ["/a", "/b", "/c"]) putReading(file, STATE, files);
  assert.deepEqual(Object.keys(files.written).sort(), ["/state/readings/ci-health.json", "/state/readings/token-cost.json"]);
  assert.match(files.written["/state/readings/ci-health.json"], /2026-12-07/);
});

test("A11-548: run as `agent-org reading:put`, a good file lands in the host's state directory, and a bad one exits 2 naming the reason", () => {
  const home = tmpDir("reading-put-home-");
  const stateDir = join(home, "state");
  const hostFile = join(home, "host.json");
  writeFileSync(hostFile, JSON.stringify({ clones: { "a11ign": home }, stateDir }));
  const file = join(home, "reading.json");
  writeFileSync(file, JSON.stringify(GOOD));
  const bin = fileURLToPath(new URL("../../bin.ts", import.meta.url));
  const run = (...args: string[]) => spawnSync(process.execPath, [bin, "reading:put", ...args], { encoding: "utf8", env: { ...process.env, AGENT_ORG_HOST: hostFile, AGENT_ORG_TICKET_HOST: hostFile } });
  const good = run(`--file=${file}`);
  assert.equal(good.status, 0, good.stderr);
  assert.equal(good.stdout, "reading ci-health 2026-11-30 queued for the board\n");
  assert.deepEqual(JSON.parse(readFileSync(join(stateDir, "readings", "ci-health.json"), "utf8")).period, "2026-11-30");
  writeFileSync(file, JSON.stringify({ ...GOOD, name: "Bad Name" }));
  const bad = run(`--file=${file}`);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /name must be lower-case words/);
  assert.equal(existsSync(join(stateDir, "readings", "Bad Name.json")), false);
  mkdirSync(join(home, "unused"), { recursive: true });
  assert.equal(run().status, 2, "no --file");
  assert.equal(run("--fiel=x").status !== 0, true, "a flag the command does not read is refused");
});
