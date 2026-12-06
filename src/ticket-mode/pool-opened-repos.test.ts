import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { poolFixture } from "./pool-fixture.ts";
import { herdrName } from "./pool.ts";
import { ticketDir, ticketFolder } from "./ticket-paths.ts";
import { loadReviewerGate } from "./reviewer-port.ts";
import { repositoriesOfTicket, sameCheckouts, splitOpened } from "./pool-opened-repos.ts";
import { OPENED_FILE } from "./worker-files.ts";

const NAME = herdrName("NBF-1");
const FIXTURE = { repo: "x/nbl-ui-netbox", url: "https://github.com/x/nbl-ui-netbox/pull/1" };
const REAL = { repo: "a11ign/agent-org", url: "https://github.com/a11ign/agent-org/pull/2191" };
const TOOLCHAIN = { repo: "a11ign/toolchain", url: "https://github.com/a11ign/toolchain/pull/60" };
const CLONES = { "agent-org": "/repos/agent-org", toolchain: "/repos/toolchain" };
const CLONE_OF: Readonly<Record<string, string>> = { "a11ign/agent-org": "agent-org", "a11ign/toolchain": "toolchain" };
const cloneOf = (repository: string) => CLONE_OF[repository];
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const line = (pull: object) => `${JSON.stringify(pull)}\n`;

test("A11-550: an address in no clone of this host is refused, one outside the ticket's repositories is refused, and one inside them is kept", () => {
  const split = splitOpened([FIXTURE, REAL, TOOLCHAIN], ["agent-org"], cloneOf);
  assert.deepEqual(split.kept, [REAL]);
  assert.deepEqual(split.refused.map(({ pull }) => pull), [FIXTURE, TOOLCHAIN]);
  assert.match(split.refused[0].why, /^x\/nbl-ui-netbox is not a repository this machine has a clone of$/);
  assert.match(split.refused[1].why, /^a11ign\/toolchain is not one of its repositories \(agent-org\)$/);
});

test("A11-550: a ticket with no repositories yet is held to the clones of this host alone, so a worker's first pull request is not refused for a worktree the board has not seen", () => {
  assert.deepEqual(splitOpened([REAL, TOOLCHAIN], [], cloneOf).kept, [REAL, TOOLCHAIN]);
  assert.deepEqual(splitOpened([FIXTURE], [], cloneOf).refused.map(({ pull }) => pull), [FIXTURE]);
  assert.deepEqual(repositoriesOfTicket({ repos: ["agent-org"], plannedRepo: "toolchain", projectRepo: null }), ["agent-org", "toolchain"]);
  assert.deepEqual(repositoriesOfTicket({ repos: [], plannedRepo: undefined, projectRepo: "agent-org" }), ["agent-org"]);
  assert.deepEqual(repositoriesOfTicket({ repos: ["agent-org"], plannedRepo: "agent-org", projectRepo: "agent-org" }), ["agent-org"]);
});

/** A running run of NBF-1 over the clones `agent-org` and `toolchain`, planned for `plannedRepo`, and what the board logs while it watches. */
async function runningRun(plannedRepo: string | null) {
  await loadReviewerGate();
  const made = poolFixture({ clones: CLONES });
  const pool = made.restart({ codeHost: createFakeCodeHost() });
  await pool.tick();
  made.status.set(NAME, "working");
  await pool.tick();
  if (plannedRepo !== null) made.store.set({ ...made.store.get(), entries: made.store.get().entries.map((entry) => ({ ...entry, plannedRepo })) });
  const dir = ticketDir(made.settings, "NBF-1");
  const logged: string[] = [];
  const pass = async () => { logged.push(await loggedBy(async () => { await pool.tick(); await flush(); })); };
  const record = (...pulls: object[]) => writeFileSync(join(dir, OPENED_FILE), pulls.map(line).join(""));
  const heldUrls = () => (made.entry("NBF-1").opened ?? []).map(({ url }) => url);
  return { made, pass, record, heldUrls, logged, worktree: (clone: string) => mkdirSync(join(ticketFolder(made.settings, "NBF-1"), clone, ".git"), { recursive: true }) };
}

/** What `body` wrote to the board's log (stderr). */
async function loggedBy(body: () => Promise<void>): Promise<string> {
  const written: string[] = [];
  const write = process.stderr.write;
  process.stderr.write = ((chunk: string) => { written.push(String(chunk)); return true; }) as typeof process.stderr.write;
  await body().finally(() => { process.stderr.write = write; });
  return written.join("");
}

test("A11-550: recording https://github.com/x/nbl-ui-netbox/pull/1 for a ticket whose repositories are [agent-org] is refused and logged once, and the real pull request is kept", async () => {
  const run = await runningRun("agent-org");
  run.record(FIXTURE, REAL);
  await run.pass();
  assert.deepEqual(run.heldUrls(), [REAL.url], "only the real address is the run's");
  await run.pass();
  await run.pass();
  const said = run.logged.join("").split("\n").filter((text) => text.includes(FIXTURE.url));
  assert.equal(said.length, 1, "the refusal is said once for the run and the address, not on every watch");
  assert.match(said[0], /NBF-1: https:\/\/github\.com\/x\/nbl-ui-netbox\/pull\/1 is in the record of pull requests the run opened, but x\/nbl-ui-netbox is not a repository this machine has a clone of, so the board does not watch it/);
  assert.deepEqual(run.heldUrls(), [REAL.url], "and it is still not the run's after more watches");
});

test("A11-550: an address in a clone the ticket has no worktree in is refused, and is kept once the worker has made one: the check is made on every read", async () => {
  const run = await runningRun("agent-org");
  run.record(TOOLCHAIN);
  await run.pass();
  assert.deepEqual(run.heldUrls(), [], "toolchain is a clone of this host, but no worktree of the ticket is in it");
  assert.match(run.logged.join(""), /a11ign\/toolchain is not one of its repositories \(agent-org\), so the board does not watch it/);
  run.worktree("agent-org");
  run.worktree("toolchain");
  await run.pass();
  assert.deepEqual(run.heldUrls(), [TOOLCHAIN.url], "the worktree in toolchain makes it one of the ticket's repositories");
});

test("A11-550: a ticket that names no repository yet watches the address of any clone of this host, and still refuses one that is no clone", async () => {
  const run = await runningRun(null);
  run.record(FIXTURE, TOOLCHAIN);
  await run.pass();
  assert.deepEqual(run.heldUrls(), [TOOLCHAIN.url]);
});

test("A11-550: two keys of the host's clones that name one folder are one repository of the ticket, so a pull request in `.github` is the ticket's whose worktree is `github`", () => {
  const clones = { ".github": "/repos/github", github: "/repos/github", toolchain: "/repos/toolchain" };
  assert.deepEqual(sameCheckouts(clones, ["github"]), ["github", ".github"]);
  assert.deepEqual(sameCheckouts(clones, ["toolchain"]), ["toolchain"]);
  assert.deepEqual(sameCheckouts(clones, ["gone"]), ["gone"], "a key the host does not list is kept as it is");
  const dotGithub = { repo: "a11ign/.github", url: "https://github.com/a11ign/.github/pull/9" };
  const mapped = (repository: string) => (repository === "a11ign/.github" ? ".github" : undefined);
  assert.deepEqual(splitOpened([dotGithub], ["github"], mapped).refused.map(({ pull }) => pull), [dotGithub], "by key alone it is refused");
  assert.deepEqual(splitOpened([dotGithub], sameCheckouts(clones, ["github"]), mapped).kept, [dotGithub], "by checkout it is kept");
});
