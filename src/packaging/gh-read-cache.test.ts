// no-token: gh -- the wrapper is RUN here, against a stub `gh-real` the test writes (`A11Y_GH_REAL`); no real `gh` starts and nothing reaches the network or any account's config.
//
// #4148: THE SAME READ, ASKED AGAIN, IS ANSWERED FROM DISK. `plugins/github/wrapper/gh` keeps an entry for an identical read for N seconds (20, never more than 30), and for a process the TICK started
// it stays good while the repository's generation has not moved. THE POSITIVE CONTROL for every "answered from the cache" assertion is the stub's own call log: a hit is a call the
// log does not have, and a cache that never stored anything is caught by the first test's second call reading the first call's counter.

import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpDir, tmpDirForFile } from "../lib/tmp-fixture.ts";

const WORKERS = "a11ign-ai-workers";
const NOW = "2026-10-08T15:00:00Z";
const MAX_TTL = 30;
const HIT = "stdout-of-call-";

const WRAPPER = (() => {
  const text = readFileSync(fileURLToPath(new URL("../../plugins/github/wrapper/gh", import.meta.url)), "utf8");
  const rendered = join(tmpDirForFile("gh-read-cache-render-"), "gh");
  writeFileSync(rendered, text.replace(/@@([A-Za-z0-9]+)@@/g, "/nonexistent/$1"), { mode: 0o755 });
  return rendered;
})();

/** A stub `gh-real` that numbers its calls, so the SECOND answer of an uncached read differs from the first and a cache hit is the first one repeated. */
const host = () => {
  const root = tmpDir("gh-read-cache-4148-");
  const cfg = join(root, "cfg");
  mkdirSync(cfg);
  writeFileSync(join(cfg, "hosts.yml"), `github.com:\n    user: ${WORKERS}\n    oauth_token: not-a-token\n`);
  const log = join(root, "calls.log");
  const stub = join(root, "gh-real");
  writeFileSync(stub, ["#!/bin/sh",
    `echo "$*" >> "${log}"`,
    `n=$(wc -l < "${log}" | tr -d ' ')`,
    `printf '${HIT}%s\\n' "$n"`,
    `echo "stderr-of-call-$n" >&2`,
    `exit \${STUB_STATUS:-0}`, ""].join("\n"), { mode: 0o755 });
  const ledger = join(cfg, "gh-calls.tsv");
  const rc = join(cfg, "read-cache");
  const call = (extra: Record<string, string>, ...args: string[]) => {
    const result = spawnSync("sh", [WRAPPER, ...args], { encoding: "utf8", input: "", cwd: extra.CWD ?? root,
      env: { PATH: process.env.PATH ?? "", A11Y_GH_REAL: stub, GH_CONFIG_DIR: cfg, A11Y_GH_LEDGER_NOW: NOW, ...extra } });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
  const ledgerLines = () => (existsSync(ledger) ? readFileSync(ledger, "utf8").split("\n").filter(Boolean) : []);
  /** Rewrite an entry's stored time, to age it without waiting. */
  const age = (seconds: number) => {
    for (const name of readdirSync(join(rc, "e"))) {
      const path = join(rc, "e", name);
      const [first, ...rest] = readFileSync(path, "utf8").split("\n");
      const [, gen] = first.split(" ");
      writeFileSync(path, [`${Math.floor(Date.now() / 1000) - seconds} ${gen}`, ...rest].join("\n"));
    }
  };
  return { root, cfg, rc, call, calls, ledgerLines, age };
};

test("#4148: an identical read inside N seconds is answered from disk: same bytes, no second call, nothing on stderr, a `cache` line in the ledger", () => {
  const sandbox = host();
  const first = sandbox.call({}, "pr", "list", "--json", "number");
  const second = sandbox.call({}, "pr", "list", "--json", "number");
  assert.equal(first.stdout, `${HIT}1\n`);
  assert.equal(second.stdout, first.stdout, "the bytes of the first answer");
  assert.equal(second.stderr, "", "a hit prints nothing on stderr (the first call's stderr was gh's own, and is not replayed)");
  assert.match(first.stderr, /stderr-of-call-1/, "POSITIVE CONTROL: the first call did reach the stub");
  assert.equal(sandbox.calls().length, 1, "the stub was called once");
  const resources = sandbox.ledgerLines().map((line) => line.split("\t")[2]);
  assert.deepEqual(resources, ["graphql?", "cache"], "a hit is recorded, as `cache`, which spends no point");
});

test("#4148: a different argument, directory or repository is a different read", () => {
  const sandbox = host();
  sandbox.call({}, "pr", "list", "--json", "number");
  sandbox.call({}, "pr", "list", "--json", "number,title");
  sandbox.call({ GH_REPO: "a11ign/agent-org" }, "pr", "list", "--json", "number");
  mkdirSync(join(sandbox.root, "sub"));
  sandbox.call({ CWD: join(sandbox.root, "sub") }, "pr", "list", "--json", "number");
  assert.equal(sandbox.calls().length, 4, "four distinct reads, four calls");
});

test("#4148: ANY write by this account drops the cache: the read after it goes to GitHub", () => {
  const sandbox = host();
  sandbox.call({}, "issue", "view", "7");
  assert.equal(sandbox.call({}, "issue", "view", "7").stdout, `${HIT}1\n`, "POSITIVE CONTROL: it was cached");
  sandbox.call({}, "issue", "edit", "7", "--add-label", "x");
  const after = sandbox.call({}, "issue", "view", "7");
  assert.equal(after.stdout, `${HIT}3\n`, "the read after the write is a new call");
  for (const write of [["pr", "merge", "1"], ["api", "-X", "PATCH", "repos/o/r/issues/1"], ["api", "repos/o/r/issues", "-f", "title=x"], ["auth", "login"], ["some-unknown-verb"]]) {
    sandbox.call({}, "issue", "view", "7"); // fill
    const before = sandbox.calls().length;
    sandbox.call({}, ...write);
    sandbox.call({}, "issue", "view", "7");
    assert.equal(sandbox.calls().length, before + 2, `${write.join(" ")}: the write and the re-read both ran`);
  }
  sandbox.call({}, "api", "graphql", "-f", "query=mutation { addLabel }");
  sandbox.call({}, "issue", "view", "8");
  sandbox.call({}, "api", "graphql", "-f", "query=mutation { addLabel }");
  assert.equal(sandbox.call({}, "issue", "view", "8").stdout.startsWith(HIT), true);
  assert.equal(sandbox.calls().filter((c) => c === "issue view 8").length, 2, "a graphql MUTATION is a write too");
});

test("#4148: what is never cached: -i, -H, rate_limit, graphql, --web, --watch, and a failed read", () => {
  const sandbox = host();
  const never: string[][] = [["api", "-i", "repos/o/r/pulls"], ["api", "-H", "If-None-Match: x", "repos/o/r/pulls"], ["api", "rate_limit"], ["api", "repos/o/r/rate_limit"],
    ["api", "graphql", "-f", "query=query { viewer { login } }"], ["pr", "view", "1", "--web"], ["pr", "checks", "1", "--watch"]];
  for (const args of never) {
    const before = sandbox.calls().length;
    sandbox.call({}, ...args);
    sandbox.call({}, ...args);
    assert.equal(sandbox.calls().length, before + 2, `${args.join(" ")} ran both times`);
  }
  const failing = { STUB_STATUS: "1" };
  sandbox.call(failing, "issue", "view", "99");
  sandbox.call({}, "issue", "view", "99");
  assert.equal(sandbox.calls().filter((c) => c === "issue view 99").length, 2, "an exit 1 is not stored");
});

test("#4148: N is 30 or less whatever is asked, and an aged entry is read again", () => {
  const sandbox = host();
  const env = { A11Y_GH_READ_CACHE_SECONDS: "999" };
  sandbox.call(env, "pr", "view", "1");
  sandbox.age(MAX_TTL - 5);
  assert.equal(sandbox.call(env, "pr", "view", "1").stdout, `${HIT}1\n`, "25 s old: still answered");
  sandbox.age(MAX_TTL + 5);
  assert.equal(sandbox.call(env, "pr", "view", "1").stdout, `${HIT}2\n`, "35 s old, with 999 asked: read again, so the bound is 30");
  const off = host();
  off.call({ A11Y_GH_READ_CACHE: "off" }, "pr", "view", "1");
  off.call({ A11Y_GH_READ_CACHE: "off" }, "pr", "view", "1");
  assert.equal(off.calls().length, 2, "A11Y_GH_READ_CACHE=off skips it");
  assert.ok(!existsSync(join(off.rc, "e")), "and stores nothing");
});

const writeGeneration = (rc: string, slug: string, counter: number, verifiedSecondsAgo: number) => {
  mkdirSync(join(rc, "gen"), { recursive: true });
  writeFileSync(join(rc, "gen", slug), `${counter} ${Math.floor(Date.now() / 1000) - verifiedSecondsAgo}\n`);
};

/** A tick call stores its entry under generation 1; 200 s later the repository sits at generation `next`. */
const storedThenAged = (sandbox: ReturnType<typeof host>, tick: Record<string, string>, next: number) => {
  writeGeneration(sandbox.rc, "a11ign_agent-org", 1, 5);
  sandbox.call(tick, "pr", "list");
  sandbox.age(200);
  writeGeneration(sandbox.rc, "a11ign_agent-org", next, 5);
};

test("#4148: the TICK's snapshot: an old entry is served to a tick process while the generation holds, and never to a session", () => {
  const stored = (sandbox: ReturnType<typeof host>) => {
    writeGeneration(sandbox.rc, "a11ign_agent-org", 1, 5);
    sandbox.call({ A11Y_TICK_SNAPSHOT: "1", GH_REPO: "a11ign/agent-org" }, "pr", "list", "--json", "number");
    sandbox.age(120); // far past the 20 s of the plain cache
  };
  const session = host();
  stored(session);
  assert.equal(session.call({ GH_REPO: "a11ign/agent-org" }, "pr", "list", "--json", "number").stdout, `${HIT}2\n`, "a SESSION (no A11Y_TICK_SNAPSHOT) is read afresh");
  const tick = host();
  stored(tick);
  assert.equal(tick.call({ A11Y_TICK_SNAPSHOT: "1", GH_REPO: "a11ign/agent-org" }, "pr", "list", "--json", "number").stdout, `${HIT}1\n`, "the tick's own process is served the 120 s old entry");
  assert.equal(tick.calls().length, 1);
});

test("#4148: the generation decides: unchanged is served, moved is read again, and a stale verification is not believed", () => {
  const sandbox = host();
  const tick = { A11Y_TICK_SNAPSHOT: "1", GH_REPO: "a11ign/agent-org" };
  storedThenAged(sandbox, tick, 1);
  assert.equal(sandbox.call(tick, "pr", "list").stdout, `${HIT}1\n`, "generation 1 still, verified 5 s ago: the entry from 200 s ago is served");
  assert.equal(sandbox.calls().length, 1);
  sandbox.age(200);
  writeGeneration(sandbox.rc, "a11ign_agent-org", 2, 5);
  assert.equal(sandbox.call(tick, "pr", "list").stdout, `${HIT}2\n`, "the repository CHANGED (generation 2): read again");
  sandbox.age(200);
  writeGeneration(sandbox.rc, "a11ign_agent-org", 2, 400);
  assert.equal(sandbox.call(tick, "pr", "list").stdout, `${HIT}3\n`, "generation 2 but last verified 400 s ago: a tick that stopped refreshing is not believed");
  const other = host();
  other.call({ ...tick, GH_REPO: "a11ign/lab" }, "pr", "list");
  other.age(200);
  assert.equal(other.call({ ...tick, GH_REPO: "a11ign/lab" }, "pr", "list").stdout, `${HIT}2\n`, "no generation file for the repository: no snapshot, only the 20 s");
});

// #4148 part 6: a11ign#4616 measured 561 store-dropping calls in 41.9 minutes, a median of 1 s apart, so the cache the tick's snapshot vouches for was empty when the next reader arrived.
// Two causes are pinned here: calls CLASSED as writes that write nothing, and a write that dropped every repository's entries. The first test is the classification, the second the scope.

const readOf = (h: ReturnType<typeof host>, repo: string) => h.call({}, "issue", "view", "7", "-R", repo);
const countOf = (h: ReturnType<typeof host>, repo: string) => h.calls().filter((c) => c === `issue view 7 -R ${repo}`).length;

test("#4148 part 6: a call that writes nothing to GitHub does not drop the cache: git-credential, and `api` with a named GET method", () => {
  const notWrites: Array<{ name: string; args: string[] }> = [
    { name: "auth git-credential get (the helper behind every git fetch and push)", args: ["auth", "git-credential", "get"] },
    { name: "api --method GET -f k=v", args: ["api", "--method", "GET", "-f", "k=v", "repos/o/x/issues"] },
    { name: "api -X GET", args: ["api", "-X", "GET", "repos/o/x/issues"] },
    { name: "api -XGET and a lower-case method", args: ["api", "-XGET", "--method=get", "repos/o/x/issues"] },
    { name: "api --method GET -F k=v", args: ["api", "repos/o/x/issues", "--method", "GET", "-F", "per_page=5"] },
  ];
  for (const { name, args } of notWrites) {
    const sandbox = host();
    readOf(sandbox, "o/x");
    sandbox.call({}, ...args);
    assert.equal(readOf(sandbox, "o/x").stdout, `${HIT}1\n`, `${name}: the second identical read is a cache hit`);
    assert.equal(countOf(sandbox, "o/x"), 1, `${name}: the read reached the stub once`);
  }
  // THE CONTROL, pointed the other way: a method that is not GET, or a body flag with no method (gh sends a POST), is still a write.
  const stillWrites = [["api", "-X", "PATCH", "repos/o/x/issues/1"], ["api", "--method", "POST", "-f", "k=v", "repos/o/x/issues"], ["api", "repos/o/x/issues", "-f", "k=v"],
    ["api", "-X", "GET", "--input", "-", "repos/o/x/issues"], ["auth", "login"]];
  for (const args of stillWrites) {
    const sandbox = host();
    readOf(sandbox, "o/x");
    sandbox.call({}, ...args);
    readOf(sandbox, "o/x");
    assert.equal(countOf(sandbox, "o/x"), 2, `${args.join(" ")}: a write, and the read after it went to GitHub`);
  }
});

test("#4148 part 6: a write to repository X drops X's reads and leaves Y's; a write that names no repository drops both", () => {
  const writes: Array<{ name: string; env: Record<string, string>; args: string[] }> = [
    { name: "issue edit -R o/x", env: {}, args: ["issue", "edit", "7", "-R", "o/x", "--add-label", "l"] },
    { name: "issue edit with GH_REPO=o/x", env: { GH_REPO: "o/x" }, args: ["issue", "edit", "7", "--add-label", "l"] },
    { name: "api -X PATCH repos/o/x/...", env: {}, args: ["api", "-X", "PATCH", "repos/o/x/issues/1", "-f", "state=closed"] },
    { name: "api -X PATCH /repos/O/X/... (a leading slash, and GitHub's names are case-insensitive)", env: {}, args: ["api", "-X", "PATCH", "/repos/O/X/issues/1"] },
    { name: "a graphql mutation with GH_REPO=o/x", env: { GH_REPO: "o/x" }, args: ["api", "graphql", "-f", "query=mutation { addLabelsToLabelable }"] },
  ];
  for (const { name, env, args } of writes) {
    const sandbox = host();
    readOf(sandbox, "o/x");
    readOf(sandbox, "o/y");
    sandbox.call(env, ...args);
    assert.equal(readOf(sandbox, "o/y").stdout.startsWith(HIT), true);
    assert.equal(countOf(sandbox, "o/y"), 1, `${name}: repository Y's cached read is still a hit`);
    readOf(sandbox, "o/x");
    assert.equal(countOf(sandbox, "o/x"), 2, `${name}: repository X's read was dropped and went to GitHub`);
  }
  // A read that named no repository could be X's (gh takes it from the directory's remote), so a write to X drops it too.
  const unknown = host();
  unknown.call({}, "issue", "view", "7");
  unknown.call({}, "issue", "edit", "7", "-R", "o/x", "--add-label", "l");
  unknown.call({}, "issue", "view", "7");
  assert.equal(unknown.calls().filter((c) => c === "issue view 7").length, 2, "a read naming no repository is dropped by a write to a named one");
  // THE CONTROL (the fail-safe): a write that names no repository may have changed any of them.
  for (const args of [["issue", "edit", "7", "--add-label", "l"], ["api", "-X", "PATCH", "user"], ["api", "graphql", "-f", "query=mutation { x }"], ["some-unknown-verb"]]) {
    const sandbox = host();
    readOf(sandbox, "o/x");
    readOf(sandbox, "o/y");
    sandbox.call({}, ...args);
    readOf(sandbox, "o/x");
    readOf(sandbox, "o/y");
    assert.equal(countOf(sandbox, "o/x") + countOf(sandbox, "o/y"), 4, `${args.join(" ")}: names no repository, so both X and Y were read again`);
  }
});

// agent-org#742 (a11ign#4148 residual): THE LEDGER'S 10th FIELD NAMES WHY A READ MISSED. Without it the three polling callers' misses (93% of their reads, measured 2026-10-11) could not be told
// apart as "the same question asked again" or "a different one every tick", because the ledger holds the subcommand and never the arguments.
const verdictOf = (h: ReturnType<typeof host>) => h.ledgerLines().map((line) => line.split("\t")[9]);
/** the verdict's `:`-separated parts: `<verdict>:<argument digest>:<key digest>:<repository slug>` */
const DIGEST_ARGV = 1;
const DIGEST_KEY = 2;

test("agent-org#742: the ledger's last field is the cache verdict: miss-absent, hit-ttl, then miss-generation-moved, and `-` for a call the cache never looked at", () => {
  const sandbox = host();
  const tick = { A11Y_TICK_SNAPSHOT: "1", GH_REPO: "a11ign/agent-org" };
  sandbox.call({}, "pr", "list", "--json", "number");
  sandbox.call({}, "pr", "list", "--json", "number");
  sandbox.call({}, "pr", "merge", "7");
  const [first, second, write] = verdictOf(sandbox);
  assert.match(first, /^miss-absent:[0-9a-f]{8}:[0-9a-f]{8}:default$/, "POSITIVE CONTROL: a read the cache looked at carries a verdict");
  assert.match(second, /^hit-ttl:/, "the identical read inside N seconds is a hit, and says which kind");
  assert.equal(second.split(":")[DIGEST_ARGV], first.split(":")[DIGEST_ARGV], "the same question has the same argument digest");
  assert.equal(write, "-", "a write is not a read the cache looked at");
  const movedSandbox = host();
  storedThenAged(movedSandbox, tick, 2);
  movedSandbox.call(tick, "pr", "list");
  assert.match(verdictOf(movedSandbox)[1], /^miss-generation-moved:[0-9a-f]{8}:[0-9a-f]{8}:a11ign_agent-org$/, "the repository changed since the entry was stored: that is the reason, named");
  const agedSandbox = host();
  agedSandbox.call({ GH_REPO: "a11ign/agent-org" }, "pr", "list");
  agedSandbox.age(200);
  agedSandbox.call({ GH_REPO: "a11ign/agent-org" }, "pr", "list");
  assert.match(verdictOf(agedSandbox)[1], /^miss-no-snapshot:/, "a session past N seconds is not a tick child: no snapshot, and the verdict says so rather than 'absent'");
});

test("agent-org#742: the same arguments from another directory keep their argument digest and change the key digest, which is how a key that moves between ticks is read", () => {
  const sandbox = host();
  const other = join(sandbox.root, "elsewhere");
  mkdirSync(other);
  sandbox.call({}, "issue", "list", "--state", "open");
  sandbox.call({ CWD: other }, "issue", "list", "--state", "open");
  sandbox.call({}, "issue", "list", "--state", "closed");
  const [openHere, openElsewhere, closedHere] = verdictOf(sandbox).map((v) => v.split(":"));
  assert.equal(openElsewhere[DIGEST_ARGV], openHere[DIGEST_ARGV], "one question");
  assert.notEqual(closedHere[DIGEST_ARGV], openHere[DIGEST_ARGV], "two questions have two digests: a digest that is always the same would pass the line above and name nothing");
  assert.notEqual(openElsewhere[DIGEST_KEY], openHere[DIGEST_KEY], "two entries");
  assert.match(openElsewhere[0], /^miss-absent$/, "and the second was not served by the first's entry");
});

test("A11-482: a read cache this process cannot write is skipped in silence: the read is answered, and stderr has no `cannot create`", () => {
  const sandbox = host();
  const cache = join(sandbox.root, "read-only-cache");
  mkdirSync(join(cache, "e"), { recursive: true });
  chmodSync(join(cache, "e"), 0o555);
  try {
    const read = sandbox.call({ A11Y_GH_READ_CACHE_DIR: cache }, "pr", "list", "--json", "number");
    assert.equal(read.status, 0, read.stderr);
    assert.equal(read.stdout, `${HIT}1\n`, "the read itself is unchanged");
    assert.equal(read.stderr, "stderr-of-call-1\n", "only gh's own stderr: the failed store prints nothing");
    assert.deepEqual(readdirSync(join(cache, "e")), [], "and nothing was stored");
  } finally {
    chmodSync(join(cache, "e"), 0o755);
  }
});
