// no-token: none -- herdr, git, the tracker and the clock are injected; the pool is driven over fakes and nothing is spawned
/** A11-490: a stacked review round whose blocker branch the board could not merge starts anyway, once, with the merge left to its worker; the second time it parks for a person as before. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { poolFixture } from "./pool-fixture.ts";
import { ticketDir } from "./ticket-paths.ts";
import { BRIEF_FILE } from "./worker-files.ts";
import { logOf } from "./queue/run-log.ts";
import type { FallbackSite } from "./fallback-once.ts";

const KEY = "A11-510";
const BASE = { key: "A11-509", repo: "agent-org", branch: "admin/a11-509", sha: "1".repeat(40) };
const FEEDBACK = "New review feedback on https://github.com/a11ign/agent-org/pull/1, the newest from a-human.";

/** A queued review round of `KEY` stacked on `BASE`, whose blocker branch moved on and whose fetch fails, so the board's merge of it is held (not a conflict); `fallbacks` are those the ticket has taken. */
async function heldMergeRound(fallbacks?: readonly FallbackSite[]) {
  const fixture = poolFixture({ keys: [KEY], clones: { "agent-org": "/repos/agent-org" } });
  fixture.store.set({ ...fixture.store.get(), entries: fixture.store.get().entries.map((entry) => ({ ...entry, blockers: [], blockersReadAt: Date.now(), stackBase: BASE, feedback: FEEDBACK,
    review: [{ repo: "agent-org", url: "https://github.com/a11ign/agent-org/pull/1" }], ...(fallbacks === undefined ? {} : { fallbacks }) })) });
  const git = async (_cwd: string, args: readonly string[]): Promise<string> => {
    if (args[0] === "ls-remote") return `${"2".repeat(40)}\trefs/heads/${BASE.branch}\n`;
    throw new Error("could not read from remote repository");
  };
  const pool = fixture.restart({ git });
  await pool.tick();
  return { ...fixture, entry: () => fixture.entry(KEY) };
}

test("A11-490: a stacked round whose blocker branch the board could not merge starts anyway, once, told why and the command that merges it", async () => {
  const run = await heldMergeRound();
  assert.deepEqual([run.entry().phase, run.entry().outcome, run.entry().fallbacks], ["running", undefined, ["blocker-merge"]], "the round starts, and no person is asked");
  assert.equal(logOf(run.store.get(), KEY).some((event) => event.kind === "needs-you"), false);
  const brief = readFileSync(join(ticketDir(run.settings, KEY), BRIEF_FILE), "utf8");
  assert.ok(brief.includes(FEEDBACK), "the round's own feedback is kept");
  assert.ok(brief.includes(`The board could not merge ${BASE.key}'s branch into yours before this round: Merging ${BASE.key} into the branch`), "it says the board's merge failed, and why");
  assert.ok(brief.includes(`git fetch origin ${BASE.branch} && git merge origin/${BASE.branch}`), "and the command that merges it");
});

test("A11-490: the second held merge of the blocker branch parks the round for a person, as before", async () => {
  const run = await heldMergeRound(["blocker-merge"]);
  const ended = run.entry();
  assert.deepEqual([ended.phase, ended.outcome?.kind], ["finished", "needs-human"]);
  assert.match(ended.outcome?.kind === "needs-human" ? ended.outcome.reason : "", new RegExp(`^Merging ${BASE.key} into the branch`));
});
