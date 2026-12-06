// no-token: gh -- the wrapper is RUN here, against a stub `gh-real` the test writes (`A11Y_GH_REAL`); no real `gh` starts and
// nothing reaches the network or any account's config.
//
// #3466: THE `gh` WRAPPER RECORDS EVERY CALL, so the burner of a GraphQL pool can be named (#3448 asked for it by
// measurement, and nothing recorded per-call cost). THE WRAPPER IS RUN, NOT READ, with the two things it spends injected the way
// `host-units.test.ts` injects its account paths: the exec (`A11Y_GH_REAL`, a stub that prints what a call prints) and the
// clock (`A11Y_GH_LEDGER_NOW`). The positive control for every "a line was written" assertion is the stub's own marker: a
// wrapper that never reached the stub also writes nothing.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { callerScript, SESSION_SHELL, parseLedger, parseLine, renderReport, topCallers } from "../gh-ledger.ts";
import { tmpDirForFile } from "../lib/tmp-fixture.ts";

const STUB_EXIT = 7; // a status nothing else here returns, so it can only have come from the stub
const NOW = "2026-10-04T14:00:00Z";
const WORKERS = "a11ign-ai-workers";
const COST = 3;
const GRAPHQL_BODY = `{"data":{"viewer":{"login":"x"}},"rateLimit":{"remaining":4990,"cost":${COST},"resetAt":"2026-10-04T15:00:00Z"}}`;

/**
 * The wrapper's own text, its `@@name@@` placeholders filled with paths nothing here uses: every one is overridden by an environment variable
 * (`A11Y_GH_REAL`, `GH_CONFIG_DIR`) in every call below. It is NOT rendered through `host-units.ts`, which needs the project's git history, and
 * the acceptance job that runs this file has none.
 */
const WRAPPER = (() => {
  const text = readFileSync(fileURLToPath(new URL("../../plugins/github/wrapper/gh", import.meta.url)), "utf8");
  const rendered = join(tmpDirForFile("gh-ledger-render-"), "gh");
  writeFileSync(rendered, text.replace(/@@([A-Za-z0-9]+)@@/g, "/nonexistent/$1"), { mode: 0o755 });
  return rendered;
})();

/**
 * A stub `gh-real`: prints a fixed body and a fixed stderr line, echoes its arguments and stdin, and exits as told. `STUB_BODY`
 * is what stdout carries for a graphql call, so a test chooses whether the response names a cost.
 * (agent-org#1395) It answers `-i` as `gh` does: a status line and the pool's headers (`STUB_USED`, `STUB_RESET`, `STUB_RESOURCE`) and a blank line before the body.
 * The `-i` the WRAPPER adds is not an argument the caller made, so the echoed line names the call as the caller made it; a test of its own pins that `-i` arrives.
 */
const host = () => {
  const root = mkdtempSync(join(tmpdir(), "gh-ledger-3466-"));
  const cfg = join(root, "cfg");
  mkdirSync(cfg);
  writeFileSync(join(cfg, "hosts.yml"), `github.com:\n    user: ${WORKERS}\n    oauth_token: not-a-token\n`);
  const stub = join(root, "gh-real");
  writeFileSync(stub, [
    "#!/bin/sh",
    `echo "$$" > "${root}/stub.pid"`,
    `[ -n "$STUB_SLEEP" ] && sleep "$STUB_SLEEP"`,
    `case " $* " in *" -i "*) [ -n "$STUB_USED" ] && printf 'HTTP/2.0 200 OK\\r\\nX-Ratelimit-Resource: %s\\r\\nX-Ratelimit-Used: %s\\r\\nX-Ratelimit-Reset: %s\\r\\n\\r\\n' "\${STUB_RESOURCE:-graphql}" "$STUB_USED" "\${STUB_RESET:-1791925000}" ;; esac`,
    `printf 'args=%s\\n' "$(printf '%s' "$*" | sed 's/^api graphql -i\\( \\|$\\)/api graphql\\1/')"`,
    `[ "$1 $2" = "api graphql" ] && printf '%s' "$STUB_BODY"`,
    `[ -n "$STUB_STDIN" ] && printf 'stdin=%s\\n' "$(cat)"`,
    `echo "stderr-line" >&2`,
    `exit \${STUB_STATUS:-0}`, ""].join("\n"), { mode: 0o755 });
  const ledger = join(cfg, "gh-calls.tsv");
  const env = (extra: Record<string, string> = {}) => ({ PATH: process.env.PATH ?? "", A11Y_GH_REAL: stub, GH_CONFIG_DIR: cfg,
    // (#4148) the read cache is OFF here: this file pins the LEDGER, and a cached read repeats stdout but not the stderr of the call that filled it (`gh-read-cache.test.ts` pins that)
    A11Y_GH_LEDGER_NOW: NOW, A11Y_GH_READ_CACHE: "off", STUB_BODY: GRAPHQL_BODY, ...extra });
  const run = (extra: Record<string, string>, ...args: string[]) => {
    const result = spawnSync("sh", [WRAPPER, ...args], { encoding: "utf8", env: env(extra), input: "" });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  /** The same call with NO wrapper: the stub run directly, which is what the wrapper must be indistinguishable from. */
  const direct = (extra: Record<string, string>, ...args: string[]) => {
    const result = spawnSync("sh", [stub, ...args], { encoding: "utf8", env: env(extra), input: "" });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  const lines = () => (existsSync(ledger) ? readFileSync(ledger, "utf8").split("\n").filter(Boolean) : []);
  return { root, cfg, ledger, env, run, direct, lines };
};

test("#3466: a `gh api graphql` call appends ONE line naming account, resource, cost, status and the CALLER", () => {
  const sandbox = host();
  try {
    writeFileSync(join(sandbox.root, "fake-caller.sh"), `#!/bin/sh\nsh "${WRAPPER}" api graphql -f query='{rateLimit{cost}}'\n`);
    // A SHORT path, from inside its directory: the ledger keeps the first 160 characters of the parent's cmdline, so an absolute path under a long TMPDIR would cut the script's name away.
    const result = spawnSync("sh", ["fake-caller.sh"], { cwd: sandbox.root, encoding: "utf8", env: sandbox.env({ HERDR_WORKSPACE_ID: "w3" }) });
    assert.equal(result.stdout, `args=api graphql -f query={rateLimit{cost}}\n${GRAPHQL_BODY}`, "POSITIVE CONTROL: the stub ran and its output came through");
    assert.equal(sandbox.lines().length, 1, "one call, one line");
    const entry = parseLine(sandbox.lines()[0]);
    assert.ok(entry, "the line is one the reader parses");
    assert.deepEqual({ ...entry, caller: callerScript(entry.caller) }, {
      time: NOW, account: WORKERS, resource: "graphql", cost: COST, status: 0, command: "api graphql", workspace: "w3",
      caller: "fake-caller.sh", cache: "-" });
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3589: the line carries the session id of the session that made the call as its 9th field, Claude's first, then Codex's, and `-` (read as no id) when there is none", () => {
  const sandbox = host();
  try {
    const CLAUDE = "593792d3-21f4-4deb-baa9-12403b79ecfe";
    const CODEX = "01a109e5-898a-7183-9545-94bb9ea0c2b3";
    sandbox.run({ CLAUDE_CODE_SESSION_ID: CLAUDE }, "pr", "list");
    sandbox.run({ CODEX_THREAD_ID: CODEX }, "pr", "list");
    sandbox.run({ CLAUDE_CODE_SESSION_ID: CLAUDE, CODEX_THREAD_ID: CODEX }, "pr", "list");
    sandbox.run({}, "pr", "list");
    sandbox.run({ CLAUDE_CODE_SESSION_ID: "a b\tc;$(x)" }, "pr", "list");
    const raw = sandbox.lines();
    assert.equal(raw.length, 5, "POSITIVE CONTROL: every call wrote a line");
    assert.ok(raw.every((line) => line.split("\t").length === 12), "twelve fields on every line (the 10th is the read cache's verdict, agent-org#742; a `pr list` is a read it looked at; the 11th and 12th the pool's counter, agent-org#1395), so a hostile id cannot add or remove one");
    assert.deepEqual(raw.map((line) => line.split("\t")[8]), [CLAUDE, CODEX, CLAUDE, "-", "abcx"], "the id is the 9th field, before the cache verdict; only [A-Za-z0-9-] survive (`a b<tab>c;$(x)` leaves `abcx`)");
    assert.deepEqual(sandbox.lines().map((line) => parseLine(line)?.sessionId), [CLAUDE, CODEX, CLAUDE, undefined, "abcx"], "the reader reads it, and a `-` is no id");
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3589: a line written BEFORE the id was added (8 fields) still parses, to the same entry it always did, and a 9-field line is the same entry plus the id", () => {
  const OLD = ["2026-10-04T14:00:00Z", WORKERS, "graphql", "3", "0", "api graphql", "w3", "/usr/bin/zsh -c source /home/agent/.claude/shell-snapshots/snapshot-zsh-1-a.sh"].join("\t");
  const before = { time: "2026-10-04T14:00:00Z", account: WORKERS, resource: "graphql", cost: 3, status: 0, command: "api graphql", workspace: "w3",
    caller: "/usr/bin/zsh -c source /home/agent/.claude/shell-snapshots/snapshot-zsh-1-a.sh" };
  assert.deepEqual(parseLine(OLD), before, "exactly the entry of before: no `sessionId` key, not even an undefined one");
  assert.deepEqual(parseLine(`${OLD}\tsess-1`), { ...before, sessionId: "sess-1" });
  assert.deepEqual(parseLine(`${OLD}\t-`), before, "a `-` is the wrapper's 'no id'");
  assert.equal(parseLedger(`${OLD}\n${OLD}\tsess-1\n`).length, 2, "a ledger holding both generations of line reads both");
});

test("#3466: the cost is the response's, SUMMED over pages, and absent when the query never asked for it", () => {
  const sandbox = host();
  try {
    sandbox.run({ STUB_BODY: `${GRAPHQL_BODY}${GRAPHQL_BODY}` }, "api", "graphql", "--paginate");
    sandbox.run({ STUB_BODY: '{"data":{"cost":99}}' }, "api", "graphql");
    assert.deepEqual(sandbox.lines().map((line) => parseLine(line)?.cost), [COST * 2, null],
      "two pages sum; a body whose only `cost` is DATA (not under rateLimit) is no reading");
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3466: the pool is read off the command where gh says it, and MARKED inferred where it does not", () => {
  const sandbox = host();
  try {
    for (const args of [["api", "repos/a/b/pulls"], ["pr", "list"], ["issue", "view", "1"], ["run", "list"]]) sandbox.run({}, ...args);
    assert.deepEqual(sandbox.lines().map((line) => { const e = parseLine(line); return [e?.command, e?.resource, e?.cost]; }), [
      ["api repos/a/b/pulls", "core", null], ["pr list", "graphql?", null], ["issue view", "graphql?", null], ["run list", "other", null]]);
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

/** What the stub received, which the echoed line does not say: the wrapper's `-i` is taken off it there. */
const received = (sandbox: ReturnType<typeof host>, extra: Record<string, string>, ...args: string[]) => {
  writeFileSync(join(sandbox.root, "argv.txt"), "");
  const spy = join(sandbox.root, "spy");
  writeFileSync(spy, `#!/bin/sh\nprintf '%s\\n' "$*" >> "${join(sandbox.root, "argv.txt")}"\nexec sh "${join(sandbox.root, "gh-real")}" "$@"\n`, { mode: 0o755 });
  const result = spawnSync("sh", [WRAPPER, ...args], { encoding: "utf8", env: { ...sandbox.env(extra), A11Y_GH_REAL: spy }, input: "" });
  return { ...result, argv: readFileSync(join(sandbox.root, "argv.txt"), "utf8").trim() };
};

test("agent-org#1395: an `api graphql` call is asked with `-i`, its head is read into the 11th and 12th fields and taken OUT of what the caller reads", () => {
  const sandbox = host();
  try {
    const extra = { STUB_USED: "412", STUB_RESET: "1791925000", STUB_BODY: '{"data":{"viewer":{"login":"x"}}}' };
    const result = received(sandbox, extra, "api", "graphql", "-f", "query=x");
    assert.equal(result.argv, "api graphql -i -f query=x", "POSITIVE CONTROL: the stub was ASKED for the head, or nothing below was read from one");
    assert.equal(result.stdout, 'args=api graphql -f query=x\n{"data":{"viewer":{"login":"x"}}}', "the caller reads the body alone, byte for byte what a call without -i printed");
    assert.equal(result.stderr, "stderr-line\n");
    const entry = parseLine(sandbox.lines()[0]);
    assert.deepEqual({ used: entry?.used, reset: entry?.reset, cost: entry?.cost }, { used: 412, reset: 1791925000, cost: null }, "the pool's counter, and no cost: the query never asked");
    assert.equal(sandbox.lines()[0].split("\t").length, 12);
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("agent-org#1395: `-i` is NOT added where it would change the call, and a head that is not there leaves the output alone", () => {
  const sandbox = host();
  try {
    const extra = { STUB_USED: "7", STUB_BODY: "{}" };
    assert.equal(received(sandbox, extra, "api", "graphql", "--paginate", "-f", "query=x").argv, "api graphql --paginate -f query=x", "--paginate prints one head per page");
    assert.equal(received(sandbox, extra, "api", "graphql", "--silent", "-f", "query=x").argv, "api graphql --silent -f query=x", "--silent prints nothing to read a head from");
    assert.equal(received(sandbox, extra, "api", "graphql", "-i", "-f", "query=x").argv, "api graphql -i -f query=x", "the caller's own -i is not doubled");
    assert.equal(received(sandbox, extra, "pr", "list").argv, "pr list", "only `api graphql`: another command's response is gh's own to shape");
    const own = sandbox.run(extra, "api", "graphql", "-i");
    assert.match(own.stdout, /^HTTP\/2\.0 200 OK\r\n/, "a head the CALLER asked for is theirs and stays in what they read");
    assert.equal(parseLine(sandbox.lines().at(-1) ?? "")?.used, undefined, "and is not read into the ledger either: the wrapper did not ask for it");
    // no head at all (a call that failed before GitHub answered), and a head of another pool
    const headless = sandbox.run({ STUB_BODY: "{}" }, "api", "graphql");
    assert.equal(headless.stdout, "args=api graphql\n{}", "no status line, so the copy is written back as it was");
    assert.equal(parseLine(sandbox.lines().at(-1) ?? "")?.used, undefined);
    const core = sandbox.run({ ...extra, STUB_RESOURCE: "core" }, "api", "graphql");
    assert.equal(core.stdout, "args=api graphql\n{}", "the head is still taken out");
    assert.equal(parseLine(sandbox.lines().at(-1) ?? "")?.used, undefined, "a counter of another pool is another pool's");
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3466: a FAILED call still appends, with its exit status", () => {
  const sandbox = host();
  try {
    const result = sandbox.run({ STUB_STATUS: String(STUB_EXIT) }, "api", "graphql");
    assert.equal(result.status, STUB_EXIT, "POSITIVE CONTROL: the failure is the stub's, passed through");
    assert.equal(parseLine(sandbox.lines()[0] ?? "")?.status, STUB_EXIT);
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3466: the file is TRIMMED at its bound, keeping the newest whole lines", () => {
  const sandbox = host();
  try {
    const max = 600;
    const CALLS = 30;
    for (let i = 0; i < CALLS; i += 1) sandbox.run({ A11Y_GH_LEDGER_MAX_BYTES: String(max), A11Y_GH_LEDGER_NOW: `2026-10-04T14:00:${String(i).padStart(2, "0")}Z` }, "pr", "list");
    const text = readFileSync(sandbox.ledger, "utf8");
    assert.ok(text.length <= max, `the file stays within its bound (${text.length} <= ${max})`);
    const entries = parseLedger(text);
    assert.equal(entries.length, text.split("\n").filter(Boolean).length, "every line left is a whole line the reader parses");
    assert.ok(entries.length > 1 && entries.length < CALLS, "POSITIVE CONTROL: it was trimmed, and not to nothing");
    assert.equal(entries[entries.length - 1].time, "2026-10-04T14:00:29Z", "the NEWEST call survives");
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3466: output and exit status are BYTE-IDENTICAL with the ledger, without it, and with no wrapper at all", () => {
  const sandbox = host();
  try {
    const cases: Array<[Record<string, string>, string[]]> = [
      [{}, ["api", "graphql", "-f", "query=x"]],
      [{ STUB_STATUS: String(STUB_EXIT) }, ["api", "graphql"]],
      [{ STUB_STATUS: "1" }, ["pr", "view", "9", "--json", "title"]],
      [{}, ["api", "repos/a/b", "--jq", ".name"]],
    ];
    for (const [extra, args] of cases) {
      const bare = sandbox.direct(extra, ...args);
      assert.equal(bare.stderr, "stderr-line\n", "POSITIVE CONTROL: the stub wrote on both streams");
      assert.deepEqual(sandbox.run(extra, ...args), bare, `ledger on: ${args.join(" ")}`);
      assert.deepEqual(sandbox.run({ ...extra, A11Y_GH_LEDGER: "off" }, ...args), bare, `ledger off: ${args.join(" ")}`);
    }
    assert.equal(sandbox.lines().length, cases.length, "the ledger-on runs wrote one line each, and the `off` runs none");
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3466: stdin reaches gh-real, as it did when the wrapper exec'd it", () => {
  const sandbox = host();
  try {
    const result = spawnSync("sh", [WRAPPER, "api", "graphql", "--input", "-"], { encoding: "utf8", env: sandbox.env({ STUB_STDIN: "1" }), input: "piped-body" });
    assert.match(result.stdout, /stdin=piped-body/);
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3466: a ledger that CANNOT be written never fails or alters the call", () => {
  const sandbox = host();
  try {
    const bare = sandbox.direct({}, "api", "graphql");
    for (const ledger of [join(sandbox.root, "no", "such", "dir", "gh-calls.tsv"), sandbox.root /* a directory */]) {
      assert.deepEqual(sandbox.run({ A11Y_GH_LEDGER: ledger }, "api", "graphql"), bare, `ledger at ${ledger}`);
    }
    const failing = sandbox.run({ A11Y_GH_LEDGER: sandbox.root, STUB_STATUS: String(STUB_EXIT) }, "api", "graphql");
    assert.equal(failing.status, STUB_EXIT, "and the call's OWN failure is still the status, not the ledger's");
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3466: a signal to the wrapper reaches gh-real (the wrapper no longer exec's it)", async () => {
  const sandbox = host();
  try {
    const child = spawn("sh", [WRAPPER, "api", "graphql"], { env: sandbox.env({ STUB_SLEEP: "30" }), stdio: ["ignore", "pipe", "pipe"] });
    const pidFile = join(sandbox.root, "stub.pid");
    for (let i = 0; i < 100 && !existsSync(pidFile); i += 1) await new Promise((ok) => setTimeout(ok, 50));
    assert.ok(existsSync(pidFile), "POSITIVE CONTROL: the stub started");
    const stubPid = Number(readFileSync(pidFile, "utf8"));
    child.kill("SIGTERM");
    await new Promise((ok) => child.on("exit", ok));
    await new Promise((ok) => setTimeout(ok, 200));
    assert.throws(() => process.kill(stubPid, 0), { code: "ESRCH" }, "the stub was ended with the wrapper, not left running");
  } finally { rmSync(sandbox.root, { recursive: true, force: true }); }
});

test("#3466: the report ranks callers by points, floors an unread graphql call at one, and counts what was READ", () => {
  const line = (caller: string, command: string, resource: string, cost: string, status = 0, account = "leads") =>
    [NOW, account, resource, cost, status, command, "w6", `node /x/src/${caller} --json`].join("\t");
  const entries = parseLedger([
    line("board-snapshot.ts", "api graphql", "graphql", "1"), line("board-snapshot.ts", "api graphql", "graphql", "1"),
    line("work-gate.ts", "pr list", "graphql?", "", 1), line("work-gate.ts", "pr list", "graphql?", ""),
    line("work-gate.ts", "pr list", "graphql?", ""), line("poll.ts", "api repos/a/b", "core", ""),
    line("other.mjs", "api graphql", "graphql", "40", 0, "workers"), "half a line\twith too few fields", ""].join("\n"));
  assert.equal(entries.length, 7, "the half line is skipped, not guessed at");
  assert.deepEqual(topCallers(entries, { account: "leads" }).map((r) => [r.caller, r.points, r.measured, r.calls, r.failed]), [
    ["work-gate.ts", 3, 0, 3, 1], ["board-snapshot.ts", 2, 2, 2, 0], ["poll.ts", 0, 0, 1, 0]]);
  assert.deepEqual(topCallers(entries, { resource: "graphql" }).map((r) => r.caller), ["other.mjs", "work-gate.ts", "board-snapshot.ts"],
    "`graphql?` is the graphql pool for the report; core is not");
  assert.match(renderReport(entries, { account: "leads" }), /3 pts \(\s*0 read\)\s+3 calls\s+1 failed\s+work-gate\.ts/);
  assert.equal(renderReport([]), "gh ledger: no calls recorded\n", "an empty ledger says so rather than printing an empty table");
});

test("#3590: callerScript names the UNIT behind a preload, and a session's shell for what it is, on lines copied from the ledger", () => {
  const cases: Array<[string, string, string]> = [
    ["--import file:// form", "/usr/bin/node --import file:///home/agent/repos/agent-org/src/lib/crash-exit.ts /home/agent/repos/agent-org/src/work-gate.ts", "work-gate.ts"],
    ["--import= form", "/usr/bin/node --import=./src/lib/crash-exit.ts src/work-tick.ts", "work-tick.ts"],
    ["a shell snapshot", "/usr/bin/zsh -c source /home/agent/.claude/shell-snapshots/snapshot-zsh-1791159858645-879xil.sh 2>/dev/null || true && setopt NO_EXTENDED_GLOB NO_BARE_GLOB_QUAL", SESSION_SHELL],
    ["two preloads, the second named like a script", "/usr/bin/node --import x.mjs --import=y.mjs z.mjs", "z.mjs"],
    ["no preload, the unchanged case", "node /x/src/work-gate.ts --json", "work-gate.ts"],
    ["no script at all", "herdr agent prompt", "herdr"],
  ];
  assert.deepEqual(cases.map(([, caller]) => callerScript(caller)), cases.map(([, , want]) => want), cases.map(([name]) => name).join(" / "));
  assert.equal(new Set(["snapshot-zsh-1-a.sh", "snapshot-zsh-2-b.sh"].map((f) => callerScript(`/usr/bin/zsh -c source /h/.claude/shell-snapshots/${f}`))).size, 1, "two session processes are ONE caller, not a name each");
});
