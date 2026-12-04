// no-token: gh -- pure config edits, and a temp file
// A11-468: a run's folders are recorded as trusted in Claude Code's config before it starts, so `--add-dir` raises no trust dialog. No test here writes the real `~/.claude.json`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, readdirSync, symlinkSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { claudeConfigPath, defaultTrustDirs, trustDirs, withTrusted } from "./claude-trust.ts";

const TICKET = "/home/agent/.local/state/agent-org/tickets/A11-1";
const FOLDER = "/home/agent/repos/.tickets/A11-1";

/** A temporary directory with a config at `path` holding `config`, or with none when it is undefined. */
function configDir(config?: object): { dir: string; path: string } {
  const dir = tmpDir("claude-trust-");
  const path = join(dir, ".claude.json");
  if (config !== undefined) writeFileSync(path, JSON.stringify(config));
  return { dir, path };
}

test("A11-468: a new directory is recorded as trusted, and every other key and field is kept", () => {
  const config = { numStartups: 3, projects: { [FOLDER]: { allowedTools: ["Bash"], hasTrustDialogAccepted: false }, "/other": { hasTrustDialogAccepted: true, x: 1 } } };
  const { config: next, changed } = withTrusted(config, [FOLDER, TICKET]);
  assert.equal(changed, true);
  assert.deepEqual(next, {
    numStartups: 3,
    projects: { [FOLDER]: { allowedTools: ["Bash"], hasTrustDialogAccepted: true }, "/other": { hasTrustDialogAccepted: true, x: 1 }, [TICKET]: { hasTrustDialogAccepted: true } },
  });
  assert.equal(config.projects[FOLDER].hasTrustDialogAccepted, false, "the config read is not changed in place");
});

test("A11-468: a directory already trusted is left alone, so a second call changes nothing", () => {
  const once = withTrusted({}, [TICKET]).config;
  const twice = withTrusted(once, [TICKET]);
  assert.equal(twice.changed, false);
  assert.equal(twice.config, once);
});

test("A11-468: a directory is keyed by its absolute path, as Claude Code keys `projects`", () => {
  const { config } = withTrusted({}, [`${TICKET}/../A11-1/`]);
  assert.deepEqual(Object.keys(config.projects as object), [TICKET]);
});

test("A11-468: the config is `$CLAUDE_CONFIG_DIR/.claude.json`, else `~/.claude.json`", () => {
  assert.equal(claudeConfigPath({ CLAUDE_CONFIG_DIR: "/cfg" }, "/home/x"), "/cfg/.claude.json");
  assert.equal(claudeConfigPath({}, "/home/x"), "/home/x/.claude.json");
  assert.equal(claudeConfigPath({ CLAUDE_CONFIG_DIR: "" }, "/home/x"), "/home/x/.claude.json");
});

test("A11-468: trustDirs creates a missing config holding only `projects`, the owner's alone", () => {
  const path = join(tmpDir("claude-trust-"), ".claude.json");
  assert.equal(trustDirs([TICKET], { path }), true);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { projects: { [TICKET]: { hasTrustDialogAccepted: true } } });
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test("A11-468: trustDirs updates a config that exists, keeping its other keys, its mode, and no temp file beside it", () => {
  const dir = tmpDir("claude-trust-");
  const path = join(dir, ".claude.json");
  writeFileSync(path, JSON.stringify({ userID: "u", projects: { [FOLDER]: { lastCost: 2 } } }));
  chmodSync(path, 0o640);
  assert.equal(trustDirs([FOLDER, TICKET], { path }), true);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { userID: "u", projects: { [FOLDER]: { lastCost: 2, hasTrustDialogAccepted: true }, [TICKET]: { hasTrustDialogAccepted: true } } });
  assert.equal(statSync(path).mode & 0o777, 0o640);
  assert.deepEqual(readdirSync(dir), [".claude.json"]);
});

test("A11-468: trustDirs writes nothing when every directory is already trusted", () => {
  const path = join(tmpDir("claude-trust-"), ".claude.json");
  const text = JSON.stringify({ projects: { [TICKET]: { hasTrustDialogAccepted: true } } });
  writeFileSync(path, text);
  assert.equal(trustDirs([TICKET], { path }), false);
  assert.equal(readFileSync(path, "utf8"), text);
});

test("A11-468: a config that is not JSON, or not an object, is never overwritten: trustDirs throws, naming the path", () => {
  const dir = tmpDir("claude-trust-");
  const path = join(dir, ".claude.json");
  for (const text of ['{"projects": {', "[1, 2]"]) {
    writeFileSync(path, text);
    assert.throws(() => trustDirs([TICKET], { path }), (err: Error) => err.message.includes(path));
    assert.equal(readFileSync(path, "utf8"), text);
  }
});

test("A11-468: a symlinked config is written through its link, which stays a link; a link to nothing is refused and left", () => {
  const dir = tmpDir("claude-trust-");
  const real = join(dir, "dotfiles.json");
  const link = join(dir, ".claude.json");
  writeFileSync(real, JSON.stringify({ userID: "u" }));
  symlinkSync(real, link);
  assert.equal(trustDirs([TICKET], { path: link }), true);
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.deepEqual(JSON.parse(readFileSync(real, "utf8")), { userID: "u", projects: { [TICKET]: { hasTrustDialogAccepted: true } } });
  const dangling = join(dir, "dangling.json");
  symlinkSync(join(dir, "gone.json"), dangling);
  assert.throws(() => trustDirs([TICKET], { path: dangling }), (err: Error) => err.message.includes(dangling));
  assert.equal(lstatSync(dangling).isSymbolicLink(), true);
});

test("A11-468: in a test run the pool's default writes nothing; outside one it writes the config `CLAUDE_CONFIG_DIR` names", () => {
  const dir = tmpDir("claude-trust-");
  defaultTrustDirs({ AGENT_ORG_UNDER_TEST: "1", CLAUDE_CONFIG_DIR: dir })([TICKET]);
  defaultTrustDirs({ AGENT_ORG_UNDER_TEST: "", CLAUDE_CONFIG_DIR: dir })([TICKET]);
  assert.equal(existsSync(join(dir, ".claude.json")), false);
  defaultTrustDirs({ CLAUDE_CONFIG_DIR: dir })([TICKET]);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, ".claude.json"), "utf8")), { projects: { [TICKET]: { hasTrustDialogAccepted: true } } });
});

test("A11-468: a config whose `projects` is not an object is refused and left as it is", () => {
  assert.throws(() => withTrusted({ projects: "person-data" }, [TICKET]), /`projects` is not a JSON object/);
  const path = join(tmpDir("claude-trust-"), ".claude.json");
  for (const projects of ['"person-data"', "[1]", "null"]) {
    const text = `{"userID":"u","projects":${projects}}`;
    writeFileSync(path, text);
    assert.throws(() => trustDirs([TICKET], { path }), (err: Error) => err.message.includes(path) && err.message.includes("`projects` is not a JSON object"));
    assert.equal(readFileSync(path, "utf8"), text, `projects: ${projects} is kept`);
  }
});

test("A11-468: a change another writer makes between the read and the rename is kept, and the trust is made again on top of it", () => {
  const { dir, path } = configDir({ userID: "u" });
  let raced = 0;
  const beforeSwap = () => {
    if (raced++ === 0) writeFileSync(path, JSON.stringify({ userID: "u", theme: "dark", projects: { "/other": { hasTrustDialogAccepted: true } } }));
  };
  assert.equal(trustDirs([TICKET], { path, beforeSwap }), true);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { userID: "u", theme: "dark", projects: { "/other": { hasTrustDialogAccepted: true }, [TICKET]: { hasTrustDialogAccepted: true } } });
  assert.equal(raced, 2, "one try lost the race, the next won it");
  assert.deepEqual(readdirSync(dir), [".claude.json"]);
});

test("A11-468: a file that changes under every try is left as the other writer left it, and the write throws naming the path", () => {
  const { dir, path } = configDir({ n: 0 });
  let n = 0;
  const beforeSwap = () => { writeFileSync(path, JSON.stringify({ n: ++n })); };
  assert.throws(() => trustDirs([TICKET], { path, beforeSwap }), (err: Error) => err.message.includes(path) && err.message.includes("changed under each of 5 tries"));
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { n: 5 });
  assert.deepEqual(readdirSync(dir), [".claude.json"], "no temp file is left");
});

test("A11-468: a config another writer creates while a missing one is being made is kept", () => {
  const { path } = configDir();
  let raced = false;
  const beforeSwap = () => {
    if (!raced) writeFileSync(path, JSON.stringify({ userID: "made-meanwhile" }));
    raced = true;
  };
  trustDirs([TICKET], { path, beforeSwap });
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { userID: "made-meanwhile", projects: { [TICKET]: { hasTrustDialogAccepted: true } } });
});
