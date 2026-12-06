import { test } from "node:test";
import assert from "node:assert/strict";
import type { OpenedPull } from "./opened-record.ts";
import type { PoolContext } from "./pool-context.ts";
import { watchableOpened } from "./pool-opened-repos.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";

/**
 * This file never loads the reviewer's gate, so mapping a repository to a clone THROWS ("the gate is not loaded"): the case where the board cannot say which clone an address is in. It is its own file because the gate, once loaded by any
 * test of a file, stays loaded for the rest of it.
 */
const FIXTURE: OpenedPull = { repo: "x/nbl-ui-netbox", url: "https://github.com/x/nbl-ui-netbox/pull/1" };

/** What `body` wrote to the board's log (stderr). */
async function loggedBy(body: () => Promise<void>): Promise<string> {
  const written: string[] = [];
  const write = process.stderr.write;
  process.stderr.write = ((chunk: string) => { written.push(String(chunk)); return true; }) as typeof process.stderr.write;
  await body().finally(() => { process.stderr.write = write; });
  return written.join("");
}

test("A11-550: an address whose repository cannot be mapped to a clone (the reviewer's gate does not load) is kept, and the log says once that it was not checked", async () => {
  const ctx = { recordSaid: new Set<string>(), settings: { clones: { "agent-org": "/repos/agent-org" } } } as unknown as PoolContext;
  const entry = { ticket: { key: "NBF-1" }, repos: ["agent-org"] } as unknown as Entry;
  const kept: (readonly OpenedPull[])[] = [];
  const logged = await loggedBy(async () => {
    kept.push(await watchableOpened(ctx, entry, [FIXTURE]));
    kept.push(await watchableOpened(ctx, entry, [FIXTURE]));
  });
  assert.deepEqual(kept, [[FIXTURE], [FIXTURE]], "an unknown is not a refusal");
  assert.equal(logged.split("\n").filter((text) => text.includes("could not be mapped")).length, 1, "and it is said once");
  assert.match(logged, /NBF-1: the repositories of the pull requests it opened could not be mapped to this machine's clones \(the gate is not loaded: loadReviewerGate runs first\), so they were not checked and are watched/);
});
