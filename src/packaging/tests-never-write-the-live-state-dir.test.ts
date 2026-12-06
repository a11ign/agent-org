/**
 * A11-550: A TEST NEVER REACHES THE BOARD'S LIVE STATE DIRECTORY (`~/.local/state/agent-org`), where the queue, each ticket's folder and its record of the pull requests a run opened are kept. A fixture address written there is watched by the board as
 * the run's own (A11-495, 2026-12-05). Two things hold it, as A11-84 holds the bin directory: `recordOpenedPull` refuses a ticket folder inside the live state directory while `AGENT_ORG_UNDER_TEST` is set (the rstest config sets it for every
 * worker and child), and this file, which reads the test source and fails on a test that BUILDS the live path from the machine's home directory.
 *
 * THE RULE: a test takes its state directory from a temporary one (`tmpDir`), never from `homedir()` or `$HOME`. A path written out as text, such as the one a trust prompt or a hook's refusal names, is not a path the test reaches, and is not
 * flagged. The tripwire's own test, which builds the live path on purpose to see it refused, and this file, whose fixture sources hold the path in strings, are the exemptions, by file name.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "@a11ign/toolchain/lib/source-text";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL_ROOT = dirname(SRC);

/** The machine's home directory, then on the same line the live state directory, written out or as the segments of a `join`: the path a test builds to reach it. */
const BUILDS_LIVE_STATE = /(?:\bhomedir\s*\(|process\.env\.(?:HOME|USERPROFILE)\b|process\.env\[\s*["'](?:HOME|USERPROFILE)["']\s*\])[^;\n]{0,120}?(?:\.local\/state\/agent-org|["']state["']\s*,\s*["']agent-org["'])/;
/** The test that builds the live path to see the tripwire refuse it. */
const TRIPWIRE_TEST = "src/ticket-mode/opened-record.test.ts";
/** This file, whose fixture sources name the live path inside strings. */
const THIS_FILE = "src/packaging/tests-never-write-the-live-state-dir.test.ts";

/**
 * Whether a test file's code builds the live state directory from the machine's home. Comments are not code. PURE.
 * @param source the text of one test file
 */
export function reachesLiveState(source: string): boolean {
  return BUILDS_LIVE_STATE.test(stripComments(source));
}

/**
 * Every test file under `dir`, as a path relative to the tool's root.
 * @param dir the folder to walk
 */
function testFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (entry === "node_modules") return [];
    if (statSync(path).isDirectory()) return testFiles(path);
    return /\.test\.(?:ts|mjs)$/.test(entry) ? [relative(TOOL_ROOT, path)] : [];
  });
}

const ALL = [...testFiles(SRC), ...testFiles(join(TOOL_ROOT, "plugins"))];

test("A11-550: no test file builds the board's live state directory from the machine's home, the tripwire's own test and this file apart", () => {
  const offenders = ALL.filter((path) => path !== TRIPWIRE_TEST && path !== THIS_FILE && reachesLiveState(readFileSync(join(TOOL_ROOT, path), "utf8")));
  assert.deepEqual(offenders, [], "a test takes its state directory from a temporary one: see the rule at the top of this file");
});

test("A11-550 POSITIVE CONTROL: a fixture source that names the live state directory and takes the machine's home is flagged, in each way of writing it", () => {
  assert.equal(reachesLiveState("import { homedir } from \"node:os\";\nconst live = join(homedir(), \".local/state/agent-org\");\n"), true);
  assert.equal(reachesLiveState("const live = join(homedir(), \".local\", \"state\", \"agent-org\", \"tickets\");\n"), true);
  assert.equal(reachesLiveState("const live = `${process.env.HOME}/.local/state/agent-org/tickets`;\n"), true);
  assert.equal(reachesLiveState("const live = join(process.env[\"HOME\"] ?? \"\", \".local\", 'state', 'agent-org');\n"), true);
});

test("A11-550 CONTROL: a path written out as text, a temporary state directory, and a comment that names the live one are not flagged", () => {
  assert.equal(reachesLiveState("const prompt = \"asking to trust /home/agent/.local/state/agent-org/tickets/A11-467\";\n"), false, "text a test matches is not a path it reaches");
  assert.equal(reachesLiveState("const state = join(tmpDir(\"state-\"), \"tickets\");\nconst home = homedir();\n"), false, "the home directory alone is not the live state");
  assert.equal(reachesLiveState("// join(homedir(), \".local/state/agent-org\") is the live one, which a test must not use\ntest(\"x\", () => {});\n"), false);
});

test("A11-550: the walk reads today's test files, so the guard is a reading of the tree and not a list kept by hand", () => {
  assert.ok(ALL.length > 300, `the walk found ${ALL.length} test files`);
  assert.ok(ALL.includes(TRIPWIRE_TEST), "and the exempt file is one it reads");
});
