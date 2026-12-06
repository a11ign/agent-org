import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { herdrName } from "./pool-herdr.ts";
import { clock, HEAD, MINUTE, settled, standoffRun } from "./pool-standoff-fixture.ts";
import { recordBlockAsked } from "./queue/queue-pull-heads.ts";
import { REVIEWER_LOGIN } from "./reviewer-port.ts";
import { STANDOFF_DECISION_FILE } from "./standoff-files.ts";
import { ticketDir } from "./ticket-paths.ts";

type Options = Parameters<typeof standoffRun>[0] & Readonly<{ block?: string; files?: readonly string[] }>;
type Standing = Awaited<ReturnType<typeof standoffRun>>;

/**
 * The deciding agent's round (A11-553) for a block the worker contested: the worker was asked to answer the block once, answered with `text` and no push, and the block still stands at the head, past the stale-block limit. `options` are those of `standoffRun`, with the text of the
 * reviewer's `block` and the paths of the pull request's `files`. `start` watches (which opens the stand-off) and starts the round; `end` writes what the deciding agent leaves and lets the board settle it.
 */
export async function contestedRun(text: string, options: Options = {}) {
  const { block, files, ...over } = options;
  const run = await standoffRun(over);
  if (block !== undefined) run.pull.view = { reviews: [{ author: { login: REVIEWER_LOGIN }, state: "CHANGES_REQUESTED", body: block }] };
  if (files !== undefined) run.pull.files = [...files];
  await answerBlock(run, text);
  await endSummonedRereview(run);
  const dir = ticketDir(run.fixture.settings, "NBF-1");
  const end = (decision: "amended" | "upheld" | "overridden", reason: string, plan?: string): Promise<void> => endRound(run, dir, { decision, reason, plan });
  return { ...run, dir, start: () => startRound(run), end };
}

/** The worker's answer to a stale block on `run`: the board asked for it, and the worker replied `text` with no push, 35 minutes in. */
async function answerBlock(run: Standing, text: string): Promise<void> {
  await run.pool.watchFeedback();
  run.fixture.store.set(recordBlockAsked(run.fixture.store.get(), "NBF-1", { [run.url]: HEAD }));
  run.reply(text, 35);
}

/** The reply summoned a re-review of the head (A11-156) and its reviewer ended without a verdict the door refused, so no stand-off of A11-290's kind was recorded: the case of A11-534. `run` is the stand-off run. */
async function endSummonedRereview(run: Standing): Promise<void> {
  clock.ms = 36 * MINUTE;
  await run.pool.reviewNewHeads();
  run.reviewer.wrote(run.ref, null);
  clock.ms = 70 * MINUTE;
}

/** The next watch of `run` opens the stand-off and queues the deciding agent's round; the tick starts it. */
async function startRound(run: Standing): Promise<void> {
  await run.pool.watchFeedback();
  clock.ms += MINUTE;
  await run.pool.tick();
  await settled();
}

/** What the deciding agent leaves for `run` when it ends its round: its `decided` decision and reason, and the plan it amended when it gave one, in the ticket's folder `dir`; then the board settles the round. */
async function endRound(run: Standing, dir: string, decided: Readonly<{ decision: string; reason: string; plan?: string }>): Promise<void> {
  const { decision, reason, plan } = decided;
  clock.ms = Date.now() + MINUTE;
  writeFileSync(join(dir, STANDOFF_DECISION_FILE), JSON.stringify({ decision, reason }));
  if (plan !== undefined) writeFileSync(join(dir, "plan", "NBF-1-0001-plan-first.md"), plan);
  writeFileSync(join(dir, "outcome.json"), JSON.stringify({ kind: "reviewed" }));
  run.fixture.status.set(herdrName("NBF-1"), "idle");
  await run.pool.tick();
  await settled();
}
