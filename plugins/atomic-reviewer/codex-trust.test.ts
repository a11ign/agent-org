// no-token: none -- a temporary CODEX_HOME and temporary clones; nothing reads or writes the real ~/.codex, and `git` runs only in temporary folders
//
// CODEX'S TRUST (A11-221): the host file's repositories are trusted before a review starts, an entry that exists is left alone, and a path the host file does not name is never trusted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { parse as parseToml } from "smol-toml";

/** A parse as plain data: `smol-toml`'s tables have no prototype, which `deepEqual` tells apart from an object literal. */
const parse = (text: string): any => JSON.parse(JSON.stringify(parseToml(text)));
import { tmpDir } from "../../src/lib/tmp-fixture.ts";
import { canonicalPath, cloneRootOf, codexConfigFile, codexTrustSeam, ensureTrusted, readTrustConfig, trustLevelOf, untrustedHostRepositories } from "./codex-trust.ts";

/** A machine: a CODEX_HOME, and two clones the host file names. */
function machine() {
  const root = tmpDir("codex-trust-");
  const codexHome = join(root, "codex");
  const clones = { alpha: join(root, "repos", "alpha"), beta: join(root, "repos", "beta") };
  for (const clone of Object.values(clones)) mkdirSync(clone, { recursive: true });
  const file = join(root, "codex", "config.toml");
  const seams = { env: { CODEX_HOME: codexHome }, clones };
  const write = (text: string) => { mkdirSync(codexHome, { recursive: true }); writeFileSync(file, text); };
  return { root, codexHome, clones, file, seams, write };
}

/** What {@link machine} makes. */
type Workstation = ReturnType<typeof machine>;

const ROOMY = `# my settings
model = "gpt-5"   # the one I like

[projects."/elsewhere"]
trust_level = "trusted"
`;

test("an untrusted host-file repository gets one trusted entry, and the person's comments and every other key are as they were", () => {
  const workstation = machine();
  workstation.write(ROOMY);
  const answer = ensureTrusted(workstation.clones.alpha, workstation.seams);
  assert.deepEqual(answer, { kind: "added", root: workstation.clones.alpha, file: workstation.file });
  const text = readFileSync(workstation.file, "utf8");
  assert.ok(text.startsWith(ROOMY), "the old text, comments and all, is untouched");
  assert.equal(text.split(`[projects."${workstation.clones.alpha}"]`).length - 1, 1, "exactly one table for the clone");
  assert.deepEqual(parse(text), { model: "gpt-5", projects: { "/elsewhere": { trust_level: "trusted" }, [workstation.clones.alpha]: { trust_level: "trusted" } } });
});

test("asked twice, the entry is added once", () => {
  const workstation = machine();
  workstation.write(ROOMY);
  assert.equal(ensureTrusted(workstation.clones.alpha, workstation.seams).kind, "added");
  assert.equal(ensureTrusted(workstation.clones.alpha, workstation.seams).kind, "present");
  assert.equal(readFileSync(workstation.file, "utf8").split(`[projects."${workstation.clones.alpha}"]`).length - 1, 1);
});

test("a missing config, and a missing CODEX_HOME, are created with only the new entry, the folder private and the file mode 600", () => {
  const workstation = machine();
  assert.equal(existsSync(workstation.codexHome), false);
  assert.equal(ensureTrusted(workstation.clones.alpha, workstation.seams).kind, "added");
  assert.equal(readFileSync(workstation.file, "utf8"), `[projects."${workstation.clones.alpha}"]\ntrust_level = "trusted"\n`);
  assert.equal(statSync(workstation.codexHome).mode & 0o777, 0o700);
  assert.equal(statSync(workstation.file).mode & 0o777, 0o600);
});

test("the old file's mode is kept, and no temporary file is left beside it", () => {
  const workstation = machine();
  workstation.write(ROOMY);
  chmodSync(workstation.file, 0o640);
  ensureTrusted(workstation.clones.alpha, workstation.seams);
  assert.equal(statSync(workstation.file).mode & 0o777, 0o640);
  assert.deepEqual(readdirSync(workstation.codexHome), ["config.toml"]);
});

test("a config that is a symlink is written through, and stays a symlink", () => {
  const workstation = machine();
  mkdirSync(workstation.codexHome, { recursive: true });
  const real = join(workstation.root, "dotfiles-config.toml");
  writeFileSync(real, ROOMY);
  symlinkSync(real, workstation.file);
  assert.equal(ensureTrusted(workstation.clones.alpha, workstation.seams).kind, "added");
  assert.ok(statSync(workstation.file).isFile());
  assert.match(readFileSync(real, "utf8"), new RegExp(`\\[projects\\."${workstation.clones.alpha}"\\]`));
  assert.equal(readFileSync(workstation.file, "utf8"), readFileSync(real, "utf8"));
});

test("an existing entry is left alone: trusted, untrusted and one with no trust_level are byte-identical afterwards, and the file is not rewritten", () => {
  for (const [level, body] of [["trusted", 'trust_level = "trusted"'], ["untrusted", 'trust_level = "untrusted"'], ["unset", "# decided later"]] as const) assertEntryLeftAlone(machine(), level, body);
});

/** Asserts that on `workstation` an entry whose table holds `body` is found as `level`, and that the file is byte-identical and not rewritten. */
function assertEntryLeftAlone(workstation: Workstation, level: string, body: string): void {
  const text = `${ROOMY}\n[projects."${workstation.clones.alpha}"]\n${body}\n`;
  workstation.write(text);
  const past = new Date("2020-01-01T00:00:00Z");
  utimesSync(workstation.file, past, past);
  const answer = ensureTrusted(workstation.clones.alpha, workstation.seams);
  assert.deepEqual(answer, { kind: "present", root: workstation.clones.alpha, file: workstation.file, level }, level);
  assert.equal(readFileSync(workstation.file, "utf8"), text, level);
  assert.equal(statSync(workstation.file).mtimeMs, past.getTime(), `${level}: not rewritten`);
}

test("an entry written as an inline table, or as a dotted key, is found and not duplicated", () => {
  for (const text of [(alpha: string) => `projects = { "${alpha}" = { trust_level = "trusted" } }\n`, (alpha: string) => `[projects]\n"${alpha}".trust_level = "trusted"\n`]) assertFoundNotDuplicated(machine(), text);
});

/** Asserts that the config `text` writes for the clone `alpha` of `workstation` has that entry found, and the file is as it was. */
function assertFoundNotDuplicated(workstation: Workstation, text: (alpha: string) => string): void {
  workstation.write(text(workstation.clones.alpha));
  assert.equal(ensureTrusted(workstation.clones.alpha, workstation.seams).kind, "present");
  assert.equal(readFileSync(workstation.file, "utf8"), text(workstation.clones.alpha));
}

test("a path outside the host file is never trusted: a root not in clones, a folder under a clone, and a symlink to a folder outside clones leave the file untouched", () => {
  const workstation = machine();
  workstation.write(ROOMY);
  const outside = join(workstation.root, "repos", "gamma");
  mkdirSync(outside);
  const underneath = join(workstation.clones.alpha, "packages", "app");
  mkdirSync(underneath, { recursive: true });
  const link = join(workstation.root, "repos", "alpha-link");
  symlinkSync(outside, link);
  for (const root of [outside, underneath, link, "/", workstation.root, join(workstation.clones.alpha, "..", "gamma"), `${outside}/`]) {
    const answer = ensureTrusted(root, workstation.seams);
    assert.equal(answer.kind, "not-host", root);
  }
  assert.equal(readFileSync(workstation.file, "utf8"), ROOMY);
});

test("a root that differs from a clone only by a trailing slash, or by a symlink that leads to it, is that clone", () => {
  const workstation = machine();
  workstation.write(ROOMY);
  const link = join(workstation.root, "repos", "alpha-link");
  symlinkSync(workstation.clones.alpha, link);
  assert.equal(ensureTrusted(`${workstation.clones.alpha}/`, workstation.seams).kind, "added");
  assert.equal(ensureTrusted(link, workstation.seams).kind, "present");
  assert.equal(Object.keys(parse(readFileSync(workstation.file, "utf8")).projects).filter((key) => key.includes("alpha")).length, 1);
});

test("a host that names no clones trusts nothing", () => {
  const workstation = machine();
  assert.equal(ensureTrusted(workstation.clones.alpha, { env: workstation.seams.env, clones: {} }).kind, "not-host");
  assert.equal(existsSync(workstation.file), false);
});

test("a config that does not parse, or that defines projects as something that cannot take a table, is a refusal that names the file, and nothing is written", () => {
  for (const [text, why] of [["model = \n[projects\n", /does not parse/], ["projects = 3\n", /`projects`/]] as const) assertRefusedAndUnwritten(machine(), text, why);
});

/** Asserts that on `workstation` the config `text` is refused with a reason that names the file and matches `why`, and that the file is left as it was. */
function assertRefusedAndUnwritten(workstation: Workstation, text: string, why: RegExp): void {
  workstation.write(text);
  const answer = ensureTrusted(workstation.clones.alpha, workstation.seams);
  assert.ok(answer.kind === "refused");
  assert.ok(answer.reason.includes(workstation.file), answer.reason);
  assert.match(answer.reason, why);
  assert.equal(readFileSync(workstation.file, "utf8"), text);
}

test("a config that is a folder cannot be read, and is a refusal naming the file", () => {
  const workstation = machine();
  mkdirSync(workstation.file, { recursive: true });
  const answer = ensureTrusted(workstation.clones.alpha, workstation.seams);
  assert.ok(answer.kind === "refused");
  assert.match(answer.reason, /could not be read/);
});

test("a root whose name needs escaping is written as a TOML string that reads back as the same root", () => {
  const workstation = machine();
  const odd = join(workstation.root, "repos", 'we"ird\\name');
  mkdirSync(odd);
  workstation.write(ROOMY);
  assert.equal(ensureTrusted(odd, { env: workstation.seams.env, clones: { odd } }).kind, "added");
  assert.deepEqual(parse(readFileSync(workstation.file, "utf8")).projects[odd], { trust_level: "trusted" });
});

test("the config is CODEX_HOME's config.toml, else HOME's .codex/config.toml, from the env given and not the process's", () => {
  assert.equal(codexConfigFile({ CODEX_HOME: "/c", HOME: "/h" }), "/c/config.toml");
  assert.equal(codexConfigFile({ HOME: "/h" }), "/h/.codex/config.toml");
  assert.equal(codexConfigFile({ CODEX_HOME: "", HOME: "/h" }), "/h/.codex/config.toml");
});

test("reading a missing config answers an empty one", () => {
  const workstation = machine();
  const config = readTrustConfig(workstation.file);
  assert.ok(!("refusal" in config));
  assert.deepEqual([config.file, config.text, Object.keys(config.parsed), Object.keys(config.projects)], [workstation.file, "", [], []]);
});

test("untrustedHostRepositories lists a clone with no entry and one that is not trusted, with what each holds, and not a trusted one", () => {
  const workstation = machine();
  const third = join(workstation.root, "repos", "third");
  mkdirSync(third);
  const clones = { ...workstation.clones, third };
  workstation.write(`[projects."${workstation.clones.alpha}"]\ntrust_level = "trusted"\n\n[projects."${third}"]\ntrust_level = "untrusted"\n`);
  assert.deepEqual(untrustedHostRepositories({ env: workstation.seams.env, clones }), { file: workstation.file, untrusted: [{ root: workstation.clones.beta, level: "absent" }, { root: third, level: "untrusted" }] });
});

test("untrustedHostRepositories names the config when it cannot be parsed, and writes nothing", () => {
  const workstation = machine();
  workstation.write("[[[");
  const answer = untrustedHostRepositories(workstation.seams);
  assert.ok("refusal" in answer);
  assert.equal(answer.file, workstation.file);
  assert.equal(readFileSync(workstation.file, "utf8"), "[[[");
});

/** Runs `git` as the plugin's `execAsync` does: a status and the output, as a promise. */
const gitExec = async (file: string, args: readonly string[]) => {
  const run = spawnSync(file, [...args], { encoding: "utf8" });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
};

test("a linked worktree's clone root is its main clone, not the worktree, and that is the root the seam trusts", async () => {
  const workstation = machine();
  const git = (cwd: string, ...args: string[]) => { const run = spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" }); assert.equal(run.status, 0, run.stderr); };
  git(workstation.clones.alpha, "init", "-q", "-b", "main");
  git(workstation.clones.alpha, "commit", "-q", "--allow-empty", "-m", "first");
  const worktree = join(workstation.root, "reviews", "reviewer-7");
  git(workstation.clones.alpha, "worktree", "add", "-q", "--detach", worktree);
  assert.equal(await cloneRootOf(worktree, gitExec), canonicalPath(workstation.clones.alpha));
  const seam = codexTrustSeam({ ...workstation.seams, execAsync: gitExec, log: () => undefined });
  assert.equal(await seam.rootOf(worktree), canonicalPath(workstation.clones.alpha));
  assert.equal(seam.ensure((await seam.rootOf(worktree))!).kind, "added");
  const config = readTrustConfig(workstation.file);
  assert.ok(!("refusal" in config));
  assert.equal(trustLevelOf(config.projects, canonicalPath(workstation.clones.alpha)), "trusted");
});

test("a folder that is no git checkout, and a bare repository, have no clone root", async () => {
  const workstation = machine();
  assert.equal(await cloneRootOf(workstation.root, gitExec), null);
  const bare = join(workstation.root, "bare.git");
  assert.equal(spawnSync("git", ["init", "-q", "--bare", bare]).status, 0);
  assert.equal(await cloneRootOf(bare, gitExec), null);
  assert.equal(await cloneRootOf(workstation.root, async () => ({ status: null, stdout: "", stderr: "git cannot start" })), null);
});
