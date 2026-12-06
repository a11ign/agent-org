// no-token: gh -- the wrapper is RUN here, against a stub `gh-real` (`A11Y_GH_REAL`) and a stub `herdr` (`HERDR_BIN_PATH`) the test writes; no real
// `gh` or herdr starts and nothing reaches the network or any account's config.
//
// agent-org#486 (Move 0 of a11ign/a11ign#4505): A DECISION COMMENT, A REVIEW AND A CLAIM REPORT POSTED THROUGH `gh` CARRY THE ROLE AND RUN THAT POSTED
// THEM. `ceo`, `product-manager` and `orchestrator` post as one account, so a comment cannot say which of them decided; the wrapper (`plugins/github/wrapper/gh`) is the
// one place every post passes, and it appends `<!-- decided-by: <role> run: <id> -->` to the body of `issue comment`, `pr comment` and `pr review`.
//
// THE POSITIVE CONTROL for every "reached the stub unchanged" assertion is the stub's own record of its arguments: a wrapper that never ran the stub
// records nothing, and every case below first asserts that the record exists. THE NEGATIVE CONTROL is the herdr stub's own marker: `issue list`
// and `pr view` must reach gh-real unchanged AND never ask herdr, so the attribution cannot have cost a call the wrapper did not need to make.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpDirForFile } from "../lib/tmp-fixture.ts";

const SESSION = "593792d3-21f4-4deb-baa9-12403b79ecfe";
const WORKSPACE = "w6";
const ROLE = "product-manager";
const MARK = `<!-- decided-by: ${ROLE} run: ${SESSION} -->`;
const STUB_EXIT = 7; // a status nothing else here returns, so it can only have come from the stub

/** The wrapper's own text with its `@@name@@` placeholders filled by paths nothing here uses (every one is overridden by an environment variable below). */
const WRAPPER = (() => {
  const text = readFileSync(fileURLToPath(new URL("../../plugins/github/wrapper/gh", import.meta.url)), "utf8");
  const rendered = join(tmpDirForFile("gh-attribution-render-"), "gh");
  writeFileSync(rendered, text.replace(/@@([A-Za-z0-9]+)@@/g, "/nonexistent/$1"), { mode: 0o755 });
  return rendered;
})();

const host = () => {
  const root = mkdtempSync(join(tmpdir(), "gh-attribution-486-"));
  const cfg = join(root, "cfg");
  const scratch = join(root, "tmp");
  mkdirSync(cfg);
  mkdirSync(scratch);
  writeFileSync(join(cfg, "hosts.yml"), "github.com:\n    user: a11ign-ai-leads\n    oauth_token: not-a-token\n");
  // gh-real: each argument NUL-terminated into `args`, the content of the file named by a body-file flag into `bodyfile`, its stdin into `stdin`.
  const stub = join(root, "gh-real");
  writeFileSync(stub, [
    "#!/bin/sh",
    `: > "${root}/args"`,
    `for a; do printf '%s\\0' "$a" >> "${root}/args"; done`,
    `prev=`,
    `for a; do`,
    `  f=`,
    `  case "$prev" in --body-file|-F) f=$a ;; esac`,
    `  case "$a" in --body-file=*) f=\${a#--body-file=} ;; -F=*) f=\${a#-F=} ;; -F?*) f=\${a#-F} ;; esac`,
    `  [ -n "$f" ] && cat -- "$f" > "${root}/bodyfile" 2>/dev/null`,
    `  prev=$a`,
    `done`,
    `cat > "${root}/stdin"`,
    `echo "stderr-line" >&2`,
    `exit \${STUB_STATUS:-0}`, ""].join("\n"), { mode: 0o755 });
  // herdr: answers `workspace get <id>` with the label and workspace id the test chose, and leaves a marker when it is asked at all.
  const herdr = join(root, "herdr");
  writeFileSync(herdr, [
    "#!/bin/sh",
    `echo "$*" >> "${root}/herdr-asked"`,
    `[ -n "$STUB_HERDR_STATUS" ] && exit "$STUB_HERDR_STATUS"`,
    `printf '{"id":"cli:workspace:get","result":{"type":"workspace_info","workspace":{"active_tab_id":"%s:t1","label":"%s","number":1,"workspace_id":"%s"}}}\\n' "\${STUB_HERDR_ID:-$3}" "\${STUB_LABEL:-${ROLE}}" "\${STUB_HERDR_ID:-$3}"`,
    ""].join("\n"), { mode: 0o755 });
  const env = (extra: Record<string, string>) => ({
    PATH: process.env.PATH ?? "", A11Y_GH_REAL: stub, GH_CONFIG_DIR: cfg, HERDR_BIN_PATH: herdr, TMPDIR: scratch,
    A11Y_GH_LEDGER: "off", A11Y_GH_READ_CACHE: "off", ...extra });
  /** A call from a known seat unless `extra` removes it (an empty string unsets nothing, so a test passes a different environment through `bare`). */
  const run = (extra: Record<string, string>, input: string, ...args: string[]) => {
    const environment: Record<string, string> = { HERDR_WORKSPACE_ID: WORKSPACE, CLAUDE_CODE_SESSION_ID: SESSION, ...extra };
    for (const k of Object.keys(environment)) if (environment[k] === "") delete environment[k];
    const result = spawnSync("sh", [WRAPPER, ...args], { encoding: "utf8", env: env(environment), input });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  /** The arguments the stub received. NULL when it was never run, which is not "no arguments". */
  const received = (): string[] | null => (existsSync(join(root, "args")) ? readFileSync(join(root, "args"), "utf8").split("\0").slice(0, -1) : null);
  const bodyfile = () => (existsSync(join(root, "bodyfile")) ? readFileSync(join(root, "bodyfile"), "utf8") : null);
  const herdrAsked = () => existsSync(join(root, "herdr-asked"));
  return { root, scratch, run, received, bodyfile, herdrAsked, stubStdin: () => readFileSync(join(root, "stdin"), "utf8") };
};

const withHost = (fn: (h: ReturnType<typeof host>) => void) => () => {
  const sandbox = host();
  try { fn(sandbox); } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
};

test("#486: `issue comment --body X` from a known session reaches gh-real with X plus the trailing line naming the role and that session", withHost((sandbox) => {
  const result = sandbox.run({}, "", "issue", "comment", "12", "--body", "the decision");
  assert.deepEqual(sandbox.received(), ["issue", "comment", "12", "--body", `the decision\n\n${MARK}`]);
  assert.equal(result.stderr, "stderr-line\n", "POSITIVE CONTROL: the stub ran, and its stderr came through unchanged");
}));

test("#486: `--body-file <path>` reaches gh-real as a file holding the body plus the line, and the caller's own file is left as it was", withHost((sandbox) => {
  const path = join(sandbox.root, "body.md");
  writeFileSync(path, "line one\nline two\n");
  sandbox.run({}, "", "issue", "comment", "12", "--body-file", path);
  const args = sandbox.received();
  assert.ok(args, "POSITIVE CONTROL: gh-real was reached");
  assert.deepEqual([args.slice(0, 4), args.length], [["issue", "comment", "12", "--body-file"], 5]);
  assert.notEqual(args[4], path, "gh is given the scratch copy");
  assert.equal(sandbox.bodyfile(), `line one\nline two\n\n${MARK}\n`);
  assert.equal(readFileSync(path, "utf8"), "line one\nline two\n", "the caller's file is not rewritten");
}));

test("#486: `--body-file -` reads the body from stdin and gh-real gets it, with the line, as a file", withHost((sandbox) => {
  sandbox.run({}, "from stdin\n", "issue", "comment", "12", "--body-file", "-");
  const args = sandbox.received();
  assert.ok(args, "POSITIVE CONTROL: gh-real was reached");
  assert.equal(args[3], "--body-file");
  assert.notEqual(args[4], "-");
  assert.equal(sandbox.bodyfile(), `from stdin\n\n${MARK}\n`);
}));

test("#486: `pr review --body X` and `pr comment --body X` are rewritten the same way", withHost((sandbox) => {
  sandbox.run({}, "", "pr", "review", "34", "--approve", "--body", "lgtm");
  assert.deepEqual(sandbox.received(), ["pr", "review", "34", "--approve", "--body", `lgtm\n\n${MARK}`]);
  sandbox.run({}, "", "pr", "comment", "34", "-b", "a note");
  assert.deepEqual(sandbox.received(), ["pr", "comment", "34", "-b", `a note\n\n${MARK}`]);
}));

test("#486: every spelling of the body flag is rewritten: `--body=X`, `-bX`, `-b=X`, `--body-file=P`, `-FP`, `-F P`", withHost((sandbox) => {
  const path = join(sandbox.root, "body.md");
  writeFileSync(path, "from a file");
  for (const [flag, expected] of [["--body=X", `--body=X\n\n${MARK}`], ["-bX", `-bX\n\n${MARK}`], ["-b=X", `-b=X\n\n${MARK}`]] as const) {
    sandbox.run({}, "", "issue", "comment", "12", flag);
    assert.deepEqual(sandbox.received(), ["issue", "comment", "12", expected], flag);
  }
  for (const flag of [`--body-file=${path}`, `-F${path}`, `-F=${path}`]) {
    rmSync(join(sandbox.root, "bodyfile"), { force: true });
    sandbox.run({}, "", "issue", "comment", "12", flag);
    const args = sandbox.received();
    assert.ok(args, "POSITIVE CONTROL: gh-real was reached");
    assert.equal(args.length, 4, flag);
    assert.ok(!args[3].includes(path), `${flag}: the argument names the scratch copy, not the caller's file`);
    assert.equal(sandbox.bodyfile(), `from a file\n\n${MARK}\n`, flag);
  }
  rmSync(join(sandbox.root, "bodyfile"), { force: true });
  sandbox.run({}, "", "issue", "comment", "12", "-F", path);
  assert.equal(sandbox.bodyfile(), `from a file\n\n${MARK}\n`);
}));

test("#486: a call with no known session reaches gh-real with the body UNCHANGED, whichever way it is unknown", withHost((sandbox) => {
  const body = ["issue", "comment", "12", "--body", "x"];
  // no workspace id at all: a unit or script outside any seat
  sandbox.run({ HERDR_WORKSPACE_ID: "" }, "", ...body);
  assert.deepEqual(sandbox.received(), body, "no workspace id");
  assert.equal(sandbox.herdrAsked(), false, "and herdr was not asked");
  // herdr does not answer
  sandbox.run({ STUB_HERDR_STATUS: "1" }, "", ...body);
  assert.deepEqual(sandbox.received(), body, "herdr failed");
  assert.equal(sandbox.herdrAsked(), true, "POSITIVE CONTROL: herdr was asked, so the unchanged body is its failure and not a wrapper that never looked");
  // herdr answers for another workspace
  sandbox.run({ STUB_HERDR_ID: "w99" }, "", ...body);
  assert.deepEqual(sandbox.received(), body, "an answer for another workspace");
  // a label that is not a name: guessing a role from `a b` would be a guess
  sandbox.run({ STUB_LABEL: "a b" }, "", ...body);
  assert.deepEqual(sandbox.received(), body, "a label with a space");
  sandbox.run({ STUB_LABEL: "x-->y" }, "", ...body);
  assert.deepEqual(sandbox.received(), body, "a label that would close the comment");
}));

test("#486: with a role and NO run id the line carries the role only, and a Codex thread id names the run when there is no Claude session", withHost((sandbox) => {
  sandbox.run({ CLAUDE_CODE_SESSION_ID: "" }, "", "issue", "comment", "12", "--body", "x");
  assert.deepEqual(sandbox.received(), ["issue", "comment", "12", "--body", `x\n\n<!-- decided-by: ${ROLE} -->`]);
  sandbox.run({ CLAUDE_CODE_SESSION_ID: "", CODEX_THREAD_ID: "01a109e5-898a" }, "", "issue", "comment", "12", "--body", "x");
  assert.deepEqual(sandbox.received(), ["issue", "comment", "12", "--body", `x\n\n<!-- decided-by: ${ROLE} run: 01a109e5-898a -->`]);
}));

test("#486: NEGATIVE CONTROL: `issue list` and `pr view` reach gh-real with their arguments unchanged, and herdr is never asked", withHost((sandbox) => {
  for (const args of [["issue", "list", "--label", "ready", "--json", "number"], ["pr", "view", "34", "--json", "body", "--jq", ".body"]]) {
    sandbox.run({}, "", ...args);
    assert.deepEqual(sandbox.received(), args);
  }
  assert.equal(sandbox.herdrAsked(), false);
  // the same for a write the row does not name: a body flag on `issue create` is not a decision comment
  sandbox.run({}, "", "issue", "create", "--title", "t", "--body", "b");
  assert.deepEqual(sandbox.received(), ["issue", "create", "--title", "t", "--body", "b"]);
  assert.equal(sandbox.herdrAsked(), false);
}));

test("#486: a body that cannot be rewritten is posted UNCHANGED and never refused", withHost((sandbox) => {
  // already ends in a line: a nested call does not stack a second one
  const marked = `done\n\n<!-- decided-by: ceo run: abc -->`;
  sandbox.run({}, "", "issue", "comment", "12", "--body", marked);
  assert.deepEqual(sandbox.received(), ["issue", "comment", "12", "--body", marked]);
  // an unreadable file: gh-real is handed the path as given and reports it itself
  const missing = join(sandbox.root, "no-such-file.md");
  sandbox.run({}, "", "issue", "comment", "12", "--body-file", missing);
  assert.deepEqual(sandbox.received(), ["issue", "comment", "12", "--body-file", missing]);
  // no body named at all
  sandbox.run({}, "", "issue", "comment", "12", "--edit-last");
  assert.deepEqual(sandbox.received(), ["issue", "comment", "12", "--edit-last"]);
  // no scratch directory to put a file body in: the stub is handed the path as given
  const path = join(sandbox.root, "body.md");
  writeFileSync(path, "x");
  sandbox.run({ TMPDIR: join(sandbox.root, "no-such-dir") }, "", "issue", "comment", "12", "--body-file", path);
  assert.deepEqual(sandbox.received(), ["issue", "comment", "12", "--body-file", path]);
}));

test("#486: the exit status and stderr pass through, an argument with a space or a quote arrives intact, and no scratch file is left behind", withHost((sandbox) => {
  const path = join(sandbox.root, "body.md");
  writeFileSync(path, "x");
  const result = sandbox.run({ STUB_STATUS: String(STUB_EXIT) }, "", "pr", "comment", "34", "--body-file", path, "--repo", "a b/c'd");
  assert.equal(result.status, STUB_EXIT);
  const args = sandbox.received();
  assert.ok(args, "POSITIVE CONTROL: gh-real was reached");
  assert.deepEqual(args.slice(-2), ["--repo", "a b/c'd"]);
  assert.deepEqual(readdirSync(sandbox.scratch), [], "the scratch directory the wrapper made is gone");
}));
