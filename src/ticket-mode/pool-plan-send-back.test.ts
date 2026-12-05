// no-token: gh -- herdr, the tracker and the clock are all injected; nothing is spawned
// A11-288, A11-493: a refused `## After-merge checks` section goes back to its planner twice, the second time to convert its checks to agent checks; never to the person's session
import { createSettledPool } from "./pool-settled-fixture.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { batchDir, herdrName, type QueueStore } from "./pool.ts";
import { fakeHerdr } from "./pool-fixture.ts";
import { AFTER_MERGE_CHECKS_FORMAT, AFTER_MERGE_CHECKS_HEADING } from "./after-merge/plan-section.ts";
import { CONVERT_TO_AGENT, MAX_SEND_BACKS, SENT_BACK_FILE } from "./pool-plan-send-back.ts";
import { clearRunDir } from "./pool-prepare.ts";
import { waitingRuns } from "./session-answers.ts";
import { escalationReason, OFF_LIST_PREFIX } from "./escalation.ts";
import { firingWaits, unroutedWaits, WAIT_LIMIT_MS } from "./unrouted-waits/detect.ts";
import { enqueue, type Outcome, type Queue } from "./queue/queue-entries-and-outcomes.ts";
import { pauseQueue, resumeQueue } from "./queue/queue-transitions.ts";
import { emptyQueue } from "./queue.ts";
import { parseTicketSettings } from "./settings.ts";
import type { TicketSource } from "./source.ts";
import { ticketDir } from "./ticket-paths.ts";

const KEY = "NBF-1";
const OTHER = "NBF-2";
const LINE = "Chairman session: the next release reaches every machine with its UI build.";
const DESCRIPTION = ["Fix it.", "", "## Done-when", "", "### Before merge", "", "* The tests pass.", "", "### After merge", "", `* ${LINE}`, ""].join("\n");
/** The pool's clock starts an hour ahead of the real one, so a file the test writes now is older than a run that ends on it, as a worker's is on a real clock. */
const START = Date.now() + 3_600_000;
const settled = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
const reasonOf = (outcome: Outcome | undefined): string => (outcome?.kind === "needs-human" ? outcome.reason : "");

const planWith = (evidence: string): string => `# Plan\n\n## Approach\n\nDo it.\n\n${AFTER_MERGE_CHECKS_HEADING}\n\n- \`${LINE}\`\n  - Runner: agent\n  - Evidence: ${evidence}\n\n## Paths\n\n- \`agent-org:src/a.ts\`\n`;
const GOOD = planWith("each machine's update log");
const TOO_LONG = planWith("x".repeat(250));

test("A11-288: an over-long Evidence line is sent back to the planner, which fixes it and has the plan attached, with no Needs you", async () => {
  const run = await planning();
  await run.writes({ [KEY]: TOO_LONG });
  assert.equal(run.entry().phase, "running", "the run goes on");
  assert.equal(run.entry().outcome, undefined, "it is not Needs you");
  assert.deepEqual(run.attached, [], "nothing is attached");
  const prompts = run.prompts();
  assert.equal(prompts.length, 1, "one prompt to the planner's pane");
  assert.match(prompts[0], /gives evidence of 250 characters, more than 200: shorten it to one line of at most 200/);
  assert.match(prompts[0], /send-back 1 of 2/);
  const file = join(run.dir, "plan-refused-1.md");
  assert.ok(prompts[0].includes(file), "the prompt names the file");
  assert.ok(!prompts[0].includes("\n"), "one line, as every board prompt is");
  assert.doesNotMatch(prompts[0], /person's session|session's answer/, "no prompt mentions the person's session (A11-493)");
  const text = readFileSync(file, "utf8");
  assert.ok(text.includes(AFTER_MERGE_CHECKS_FORMAT), "the file holds the exact format");
  assert.ok(text.includes(`${KEY}`) && text.includes(`- ${LINE}`), "and the ticket's After-merge line, with the ticket's key");
  assert.equal(run.sent().count, 1);
  await run.writes({ [KEY]: GOOD });
  assert.deepEqual(run.attached, [KEY], "the fixed plan is attached");
  assert.deepEqual([run.entry().phase, run.entry().planned, run.entry().outcome], ["queued", true, undefined]);
  assert.equal(run.prompts().length, 1, "and the planner is not prompted again");
});

test("A11-489: a planner seen working whose pane is still idle on the pass after a send-back is not ended as one that stopped with no outcome", async () => {
  const run = await planning();
  run.status.set(herdrName(KEY), "working");
  await run.tick();
  await run.writes({ [KEY]: TOO_LONG });
  await run.tick();
  assert.deepEqual([run.entry().phase, run.entry().outcome, run.prompts().length], ["running", undefined, 1]);
});

test("A11-288: the same planned outcome is not settled again while the planner works on the send-back", async () => {
  const run = await planning();
  await run.writes({ [KEY]: TOO_LONG });
  for (let i = 0; i < 3; i += 1) await run.tick();
  assert.equal(run.prompts().length, 1);
  assert.equal(run.sent().count, 1);
});

/** No ticket of `run` named in `keys` carries a `session` wait, and the session's queue lists none (A11-493). */
function assertNoSessionWait(run: Planning, keys: readonly string[] = [KEY]): void {
  assert.deepEqual(waitingRuns(run.store.get()), [], "the session's queue lists no wait");
  for (const key of keys) assert.equal(run.entry(key).working?.waits, undefined, `${key} carries no wait`);
}

/** `run`'s last prompt is the conversion round (A11-493): send-back 2 of 2, on one line, asking for `agent` checks and saying nothing of the person's session. */
function assertConversionPrompt(run: Planning): void {
  const prompt = run.prompts().at(-1)!;
  assert.match(prompt, /send-back 2 of 2\)/);
  assert.ok(prompt.includes(CONVERT_TO_AGENT), "the prompt asks the planner to convert the refused checks to agent checks");
  assert.ok(!prompt.includes("\n"), "on one line, as every board prompt is");
  assert.doesNotMatch(prompt, /person's session|session's answer/, "and says nothing of the person's session");
}

test("A11-493: a second refusal of the After-merge checks section asks the planner to convert the refused checks to agent checks, with no session wait", async () => {
  const run = await planning();
  await run.writes({ [KEY]: TOO_LONG });
  assert.ok(!run.prompts()[0].includes(CONVERT_TO_AGENT), "the first send-back only fixes the format");
  await run.writes({ [KEY]: TOO_LONG });
  assert.equal(run.prompts().length, 2);
  assertConversionPrompt(run);
  const text = readFileSync(join(run.dir, "plan-refused-2.md"), "utf8");
  assert.match(text, /^# The board refused your plan \(send-back 2 of 2: convert the refused checks to agent checks\)/);
  assert.ok(text.includes(CONVERT_TO_AGENT), "the file holds the conversion instructions");
  assert.deepEqual([run.entry().phase, run.entry().outcome], ["running", undefined], "the run goes on, with no Needs you");
  assertNoSessionWait(run);
  await run.writes({ [KEY]: GOOD });
  assert.deepEqual(run.attached, [KEY], "the converted plan is attached");
});

test("A11-493: after two send-backs the third refusal of the After-merge checks section ends the run, Off the escalation list, with no session wait", async () => {
  const run = await planning({ spent: true });
  for (let n = 0; n <= MAX_SEND_BACKS; n += 1) await run.writes({ [KEY]: TOO_LONG });
  assert.equal(run.prompts().length, MAX_SEND_BACKS, "no third prompt to the planner");
  const { outcome } = run.entry();
  assert.deepEqual([run.entry().phase, outcome?.kind, outcome?.kind === "needs-human" ? outcome.escalation : "none"], ["finished", "needs-human", undefined], "it ends, naming no item of the escalation list");
  assert.match(escalationReason(undefined, reasonOf(outcome)), new RegExp(`^${OFF_LIST_PREFIX} .*gives evidence of 250 characters.* \\(the plan was sent back to its planner 2 times already\\)$`));
  assertNoSessionWait(run);
  assert.equal(run.sent().count, MAX_SEND_BACKS, "the refusal that ended the run is not counted as a send-back");
});

type Planning = Awaited<ReturnType<typeof planning>>;

/** Three passes while herdr has not answered the held prompt: none sends a second one. */
async function passesWhileHeld(run: Planning): Promise<void> {
  for (let i = 0; i < 3; i += 1) await run.tick();
  assert.equal(run.heldPrompts.waiting.length, 1, "the passes meanwhile send no second prompt");
}

/** herdr answers the held prompt: the send is counted once, for the one prompt. */
async function releaseAndCount(run: Planning): Promise<void> {
  run.heldPrompts.release();
  await run.tick();
  assert.equal(run.sent().count, 1, "the send is counted once herdr answers");
  assert.equal(run.prompts().length, 1);
}

test("A11-433: the send-back prompt goes over the async herdr, and a pass while herdr answers settles the same planned outcome no second time", async () => {
  const run = await planning({ asyncPrompts: true });
  run.heldPrompts.on = true;
  await run.writes({ [KEY]: TOO_LONG });
  assert.equal(run.heldPrompts.waiting.length, 1, "the prompt is asked over the async herdr, and waits for its answer");
  assert.equal(existsSync(join(run.dir, SENT_BACK_FILE)), false, "no send is counted before herdr answers");
  await passesWhileHeld(run);
  await releaseAndCount(run);
  for (let i = 0; i < 3; i += 1) await run.tick();
  assert.equal(run.prompts().length, 1, "and the stale outcome is not sent back again");
  assert.equal(run.entry().outcome, undefined);
});

test("A11-433: a batch's send-back holds the run while herdr answers: passes meanwhile send no second prompt, and the send is counted once", async () => {
  const run = await planning({ batch: true, asyncPrompts: true });
  run.heldPrompts.on = true;
  await run.writes({ [KEY]: GOOD, [OTHER]: TOO_LONG });
  assert.equal(run.heldPrompts.waiting.length, 1, "the batch's prompt is asked over the async herdr, and waits for its answer");
  await passesWhileHeld(run);
  assert.deepEqual(run.attached, [], "and attach no member");
  await releaseAndCount(run);
  assert.match(run.prompts()[0], /NBF-2: .*gives evidence of 250 characters/);
});

test("A11-433: a run stopped while herdr answers the send-back is left as it is: the send is not counted", async () => {
  const run = await planning({ asyncPrompts: true });
  run.heldPrompts.on = true;
  await run.writes({ [KEY]: TOO_LONG });
  assert.equal(run.heldPrompts.waiting.length, 1);
  const queue = run.store.get();
  run.store.set({ ...queue, entries: queue.entries.map((e) => (e.ticket.key === KEY ? { ...e, phase: "queued" as const } : e)) });
  run.heldPrompts.release();
  await run.tick();
  assert.equal(existsSync(join(run.dir, SENT_BACK_FILE)), false, "no send is counted for a run that is no longer the queue's");
});

test("A11-288: a prompt herdr refuses counts no send, and the next pass sends it", async () => {
  const run = await planning();
  run.herdrRefuses.on = true;
  await run.writes({ [KEY]: TOO_LONG });
  assert.equal(existsSync(join(run.dir, SENT_BACK_FILE)), false, "no send was counted");
  assert.equal(run.entry().outcome, undefined);
  run.herdrRefuses.on = false;
  await run.writes({ [KEY]: TOO_LONG });
  assert.equal(run.sent().count, 1);
  assert.equal(run.prompts().length, 1);
});

/** A plan whose move to After merge quotes a line the ticket does not hold: the refusal A11-473's planning run was parked on (A11-484). */
const UNHELD_MOVE = `# Plan\n\n## Moved to After merge\n\n- \`A line the ticket never had.\` — release — a verifier run\n\n## Paths\n\n- \`agent-org:src/a.ts\`\n`;

test("A11-484: a move to After merge quoting a line the ticket does not hold goes back to the planner with the board's words, and the run stays running", async () => {
  const run = await planning();
  await run.writes({ [KEY]: UNHELD_MOVE });
  assert.deepEqual([run.entry().phase, run.entry().outcome], ["running", undefined], "no Needs-you card");
  const prompts = run.prompts();
  assert.equal(prompts.length, 1, "one prompt to the planner's pane");
  assert.match(prompts[0], /^The board refused your plan \(send-back 1 of 2\): NBF-1: the plan moves "A line the ticket never had\." to After merge, but the ticket holds no such line/);
  assert.ok(!prompts[0].includes("session's answer"), "a refusal that never goes to the session says nothing of its answer");
  const text = readFileSync(join(run.dir, "plan-refused-1.md"), "utf8");
  assert.match(text, /The board's words: the plan moves "A line the ticket never had\."/);
  assert.ok(!text.includes(AFTER_MERGE_CHECKS_FORMAT), "and no After-merge checks format it has nothing to do with");
  assert.equal(run.sent().count, 1);
  await run.writes({ [KEY]: GOOD });
  assert.deepEqual([run.attached, run.entry().planned, run.entry().outcome], [[KEY], true, undefined], "the fixed plan is attached");
});

test("A11-484: past the send-back cap, a refusal the planner can fix ends the run as before, Off the escalation list", async () => {
  const run = await planning({ spent: true });
  for (let n = 1; n <= MAX_SEND_BACKS; n += 1) await run.writes({ [KEY]: UNHELD_MOVE });
  assert.deepEqual([run.prompts().length, run.entry().outcome], [MAX_SEND_BACKS, undefined]);
  await run.writes({ [KEY]: UNHELD_MOVE });
  assert.equal(run.prompts().length, MAX_SEND_BACKS, "no third prompt");
  const { outcome } = run.entry();
  assert.equal(outcome?.kind, "needs-human");
  assert.equal(outcome?.kind === "needs-human" ? outcome.escalation : "none", undefined, "it names no item of the escalation list");
  assert.match(escalationReason(undefined, reasonOf(outcome)), new RegExp(`^${OFF_LIST_PREFIX} the plan moves "A line the ticket never had\\." .* \\(the plan was sent back to its planner 2 times already\\)$`));
  assert.equal(waitingRuns(run.store.get()).length, 0, "and it is not handed to the session");
});

test("A11-484, A11-493: other send-backs before it never cost an After-merge checks refusal its own two: the second converts, and the third ends the run", async () => {
  const run = await planning({ spent: true });
  for (let n = 1; n <= MAX_SEND_BACKS; n += 1) await run.writes({ [KEY]: UNHELD_MOVE });
  await run.writes({ [KEY]: TOO_LONG });
  assert.equal(run.prompts().length, MAX_SEND_BACKS + 1, "the planner is prompted with it");
  assert.match(run.prompts().at(-1)!, /send-back 1 of 2\): NBF-1: .*gives evidence of 250 characters/);
  assert.ok(!run.prompts().at(-1)!.includes(CONVERT_TO_AGENT), "the first of its rounds only fixes the format");
  assert.deepEqual([waitingRuns(run.store.get()).length, run.entry().outcome], [0, undefined], "no session wait, and no Needs you");
  assert.deepEqual([run.sent().count, run.sent().afterMerge], [MAX_SEND_BACKS + 1, 1]);
  await run.writes({ [KEY]: TOO_LONG });
  assertConversionPrompt(run);
  assert.deepEqual([run.entry().outcome, run.sent().afterMerge], [undefined, 2]);
  await run.writes({ [KEY]: TOO_LONG });
  assert.equal(run.prompts().length, MAX_SEND_BACKS + 2, "no prompt after the conversion");
  assert.equal(run.entry().outcome?.kind, "needs-human");
  assertNoSessionWait(run);
});

test("A11-484: a refusal the planner can fix whose planner cannot be prompted ends the run as before, saying why, and is not retried for ever", async () => {
  const run = await planning({ spent: true });
  run.herdrRefuses.on = true;
  await run.writes({ [KEY]: UNHELD_MOVE });
  assert.equal(run.entry().outcome?.kind, "needs-human");
  assert.match(reasonOf(run.entry().outcome), /^the plan moves "A line the ticket never had\." .* \(it could not be sent back to its planner: /);
  assert.equal(existsSync(join(run.dir, SENT_BACK_FILE)), false, "no send was counted");
  await run.tick();
  assert.deepEqual([run.entry().phase, run.entry().resettledOn], ["finished", undefined], "a card that holds its pane on this release is left to whoever answers it there (A11-487)");
});

test("A11-484: a refused plan sent back to its planner is no Needs-you card the unrouted-human-wait signal fires for, however long it waits", async () => {
  const run = await planning();
  await run.writes({ [KEY]: UNHELD_MOVE });
  assert.equal(run.prompts().length, 1, "the planner has been sent the refusal");
  const later = run.clock.now + WAIT_LIMIT_MS + 60_000;
  const cases = unroutedWaits(run.store.get(), waitingRuns(run.store.get()));
  assert.deepEqual(firingWaits(cases, Object.fromEntries(cases.map(({ id }) => [id, run.clock.now])), later), []);
});

test("A11-484, A11-492: a refusal the planner cannot fix is never sent back: no plan parks once its fresh planner is spent, and a stated conflict with a person's decision ends naming contradicts", async () => {
  const empty = await planning({ spent: true });
  await empty.writes({});
  assert.match(reasonOf(empty.entry().outcome), /^the planning run wrote no plan in /);
  assert.deepEqual(empty.prompts(), []);
  const decided = await planning({ description: `${DESCRIPTION}\n## Decisions\n\n* Keep the old route.\n` });
  await decided.writes({ [KEY]: `${GOOD}\n## Ticket decisions\n\n- Conflicts: the plan drops the old route.\n` });
  assert.match(reasonOf(decided.entry().outcome), /^contradicts a recorded decision — the plan does not follow the ticket's Decisions: the plan conflicts with a decision of the ticket/);
  const conflict = decided.entry().outcome;
  assert.equal(conflict?.kind === "needs-human" ? conflict.escalation : "none", "contradicts", "the card names the item of the escalation list");
  assert.deepEqual(decided.prompts(), [], "a conflict with a person's decision is not the planner's to settle");
});

test("A11-484: a plan with no Ticket decisions section, which the ticket's Decisions require, goes back to the planner", async () => {
  const run = await planning({ description: `${DESCRIPTION}\n## Decisions\n\n* Keep the old route.\n` });
  await run.writes({ [KEY]: GOOD });
  assert.deepEqual([run.entry().phase, run.entry().outcome], ["running", undefined]);
  assert.match(run.prompts()[0] ?? "", /NBF-1: the plan does not follow the ticket's Decisions: the plan has no `## Ticket decisions` section/);
  await run.writes({ [KEY]: `${GOOD}\n## Ticket decisions\n\n- Follows: Keep the old route.\n` });
  assert.deepEqual(run.attached, [KEY]);
});

test("A11-484: a batch member's plan refused for a reason the planner can fix sends the run back; past the cap that member ends and the other is attached", async () => {
  const run = await planning({ batch: true, spent: true });
  for (let n = 1; n <= MAX_SEND_BACKS; n += 1) await run.writes({ [KEY]: GOOD, [OTHER]: UNHELD_MOVE });
  assert.deepEqual([run.attached, run.prompts().length, run.entry(KEY).outcome, run.entry(OTHER).outcome], [[], MAX_SEND_BACKS, undefined, undefined]);
  assert.match(run.prompts()[0], /NBF-2: the plan moves "A line the ticket never had\."/);
  await run.writes({ [KEY]: GOOD, [OTHER]: UNHELD_MOVE });
  assert.deepEqual(run.attached, [KEY], "the good plan is attached");
  assert.match(reasonOf(run.entry(OTHER).outcome), /^the plan moves "A line the ticket never had\."/);
  assert.equal(run.prompts().length, MAX_SEND_BACKS);
});

test("A11-288: a batch with one member's section refused attaches neither member in that pass, and attaches both once it is fixed", async () => {
  const run = await planning({ batch: true });
  await run.writes({ [KEY]: GOOD, [OTHER]: TOO_LONG });
  assert.deepEqual(run.attached, [], "NBF-1's good plan is not attached alone");
  assert.equal(run.prompts().length, 1, "one prompt for the run");
  assert.match(run.prompts()[0], /NBF-2: .*gives evidence of 250 characters/);
  assert.ok(!run.prompts()[0].includes("NBF-1:"), "only the refused member is named");
  assert.deepEqual([run.entry(KEY).outcome, run.entry(OTHER).outcome], [undefined, undefined]);
  await run.writes({ [KEY]: GOOD, [OTHER]: GOOD });
  assert.deepEqual([...run.attached].sort(), [KEY, OTHER]);
  assert.deepEqual([run.entry(KEY).planned, run.entry(OTHER).planned, run.entry(KEY).outcome, run.entry(OTHER).outcome], [true, true, undefined, undefined]);
});

test("A11-493: a batch whose section is refused three times ends the refused member, attaches the other, and records no session wait on any ticket of the run", async () => {
  const run = await planning({ batch: true, spent: true });
  for (let n = 1; n <= MAX_SEND_BACKS; n += 1) await run.writes({ [KEY]: GOOD, [OTHER]: TOO_LONG });
  assertConversionPrompt(run);
  assert.match(run.prompts().at(-1)!, /NBF-2: .*gives evidence of 250 characters/);
  await run.writes({ [KEY]: GOOD, [OTHER]: TOO_LONG });
  assert.equal(run.prompts().length, MAX_SEND_BACKS);
  assert.deepEqual(run.attached, [KEY], "the good plan is attached");
  assert.equal(run.entry(OTHER).outcome?.kind, "needs-human", "the refused member ends");
  assert.match(reasonOf(run.entry(OTHER).outcome), /gives evidence of 250 characters/);
  assertNoSessionWait(run, [KEY, OTHER]);
});

test("A11-288: a new run starts again at no send-backs: its folder is cleared of the count", async () => {
  const run = await planning();
  await run.writes({ [KEY]: TOO_LONG });
  assert.equal(existsSync(join(run.dir, SENT_BACK_FILE)), true);
  const ctx = { settings: run.settings, deps: { pluginRecord: join(run.root, "no-plugin-record.json") } } as Parameters<typeof clearRunDir>[0];
  clearRunDir(ctx, run.ctxFolder, run.dir);
  assert.equal(existsSync(join(run.dir, SENT_BACK_FILE)), false);
});

/** A11-473's Done-when, which names no part: the board now reads it as Before merge (A11-484). */
const A11_473_LINE = "Merged, and on the host `agent-org mcp` → `board_status` prints the load reason while the board logs `load is past`.";
const A11_473_DESCRIPTION = `\`board_status\` reports the wrong reason when queued runs are not starting.\n\n## Done-when\n\n${A11_473_LINE}\n`;
/** A11-473's plan, as its planning run wrote it: the Done-when moved to After merge, and a runner for it. */
const A11_473_PLAN = `# Plan\n\n## Approach\n\nServe the board-wide hold.\n\n## Moved to After merge\n\n- \`\`${A11_473_LINE}\`\` — release — a verifier run once the release is installed\n\n${AFTER_MERGE_CHECKS_HEADING}\n\n- \`\`${A11_473_LINE}\`\`\n  - Runner: agent\n  - Evidence: board_status's \`Holding: … host's load is past …\` line quoted beside the journal's \`fill: … load is past\` line of the same minute\n\n## Paths\n\n- \`agent-org:src/mcp/read-tools.ts\`\n`;
/** The reason A11-473's card has carried since 2026-12-04 21:47 UTC. */
const A11_473_REASON = `the plan moves "${A11_473_LINE}" to After merge, but the ticket holds no such line under its \`### Before merge\` heading`;
const UNHELD_REASON = `the plan moves "A line the ticket never had." to After merge, but the ticket holds no such line under its \`### Before merge\` heading`;

/**
 * NBF-1's planning run, parked as the board parked A11-473's before A11-484 reached the host: its planner wrote `plan` and `{"kind":"planned"}`, and the board ended the run on `reason`, a Needs-you card naming no item of the
 * escalation list. With `paneGone` the card holds no workspace any more.
 */
async function parkedOn(plan: string, reason: string, { description = DESCRIPTION, paneGone = false, outcome = { kind: "planned" } as object } = {}) {
  const run = await planning({ description });
  mkdirSync(join(run.dir, "plan"), { recursive: true });
  writeFileSync(join(run.dir, "plan", `${KEY}-0001-plan-fit.md`), plan);
  writeFileSync(join(run.dir, "outcome.json"), JSON.stringify(outcome));
  const parked = (entry: Queue["entries"][number]) => ({ ...entry, phase: "finished" as const, outcome: { kind: "needs-human" as const, reason }, finishedAt: run.clock.now, toolVersion: "v0.360.2", ...(paneGone ? { workspace: undefined, pane: undefined } : {}) });
  run.store.set({ ...run.store.get(), entries: run.store.get().entries.map((entry) => (entry.ticket.key === KEY ? parked(entry) : entry)) });
  return run;
}

/**
 * A pool over a planning run of NBF-1 (and NBF-2 with `batch`) over a tracker that holds both with a ticket whose After-merge line is {@link LINE}; herdr refuses every prompt while `herdrRefuses.on`. With `asyncPrompts`, the
 * synchronous herdr refuses every prompt (a prompt over it would hold the board loop, A11-433), and an async prompt waits while `heldPrompts.on`, until `heldPrompts.release()`.
 * With `spent`, the tickets have used their fresh planners (A11-492), so a refused plan parks as it did before.
 */
async function planning({ batch = false, asyncPrompts = false, description = DESCRIPTION, spent = false }: { batch?: boolean; asyncPrompts?: boolean; description?: string; spent?: boolean } = {}) {
  const root = tmpDir("ticket-plan-send-back-");
  const settings = parseTicketSettings({ clones: { "agent-org": "/repos/agent-org" }, stateDir: join(root, "state"),
    tickets: { plan: "-plan-[^/]*\\.md$", planner: { run: batch ? "plan {keys} into {dir}" : "plan {key} into {dir}", state: "Planned" } } });
  const tracker = createFakeTracker([fakeTicket(KEY, { description }), fakeTicket(OTHER, { description })]);
  const attached: string[] = [];
  const source: TicketSource = { ...tracker, attachPlan: async (key, files, state) => { attached.push(key); return tracker.attachPlan!(key, files, state); } };
  const keys = batch ? [KEY, OTHER] : [KEY];
  let queue: Queue = resumeQueue(enqueue(emptyQueue(2), keys.map((key) => tracker.ticketOf(key)!), { model: "sonnet", effort: "high" }, 0, { keys: new Set(keys), choice: { model: "opus", effort: "max" }, batch }));
  if (spent) queue = { ...queue, entries: queue.entries.map((each) => ({ ...each, fallbacks: ["fresh-planner" as const] })) };
  const store: QueueStore = { get: () => queue, set: (next: Queue) => { queue = next; } };
  const status = new Map<string, string>();
  const herdr = fakeHerdr(status);
  const herdrRefuses = { on: false };
  const run = (args: string[]): string => {
    if (herdrRefuses.on && args.includes("agent") && args.includes("prompt")) throw Object.assign(new Error("herdr exited 1"), { stdout: JSON.stringify({ error: { message: "agent_blocked" } }) });
    return herdr.run(args);
  };
  const isPrompt = (args: readonly string[]): boolean => args.includes("agent") && args.includes("prompt");
  const heldPrompts = { on: false, waiting: [] as (() => void)[], release: () => { heldPrompts.on = false; heldPrompts.waiting.splice(0).forEach((go) => go()); } };
  const syncRun = (args: string[]): string => {
    if (isPrompt(args)) throw new Error("the synchronous herdr was asked for a prompt");
    return run(args);
  };
  const asyncRun = async (args: string[]): Promise<string> => {
    if (heldPrompts.on && isPrompt(args)) await new Promise<void>((go) => { heldPrompts.waiting.push(go); });
    return run(args);
  };
  const clock = { now: START };
  const pool = createSettledPool(store, { settings, source, hook: { node: "/node", bin: "/tool/src/bin.ts" }, ...(asyncPrompts ? { herdr: syncRun, herdrAsync: asyncRun } : { herdr: run }), hostFile: "/work/.agent-org/host.json", now: () => clock.now, load: () => ({ load: 1, cores: 14 }),
    transcriptsRoot: join(root, "transcripts"), wait: async () => {}, pluginRecord: join(root, "no-plugin-record.json"), codeHost: createFakeCodeHost() });
  await pool.tick();
  store.set(pauseQueue(store.get()));
  const dir = batch ? batchDir(settings, "b0-0") : ticketDir(settings, KEY);
  const planOf = (key: string): string => join(dir, "plan", ...(batch ? [key] : []), `${key}-0001-plan-fit.md`);
  let written = Date.now() + 1000;
  /** The planner writes `plans` (by key) and `planned`; the board settles it. The outcome file is dated after every earlier one, as a worker's later write is. */
  const writes = async (plans: Readonly<Record<string, string>>) => {
    for (const [key, text] of Object.entries(plans)) {
      mkdirSync(join(planOf(key), ".."), { recursive: true });
      writeFileSync(planOf(key), text);
    }
    const file = join(dir, "outcome.json");
    writeFileSync(file, JSON.stringify({ kind: "planned" }));
    written += 1000;
    utimesSync(file, new Date(written), new Date(written));
    status.set(herdrName(batch ? "b0-0" : KEY), "idle");
    clock.now += 60_000;
    await pool.tick();
    await settled();
  };
  const tick = async () => { clock.now += 60_000; await pool.tick(); await settled(); };
  const prompts = () => herdr.calls.filter((args) => args.includes("agent") && args.includes("prompt")).map((args) => String(args.at(-1)));
  const entry = (key = KEY) => queue.entries.find((e) => e.ticket.key === key)!;
  return { root, dir, settings, status, tick, clock, herdrRefuses, heldPrompts, writes, prompts, entry, attached, store, ctxFolder: ticketDir(settings, KEY), sent: () => JSON.parse(readFileSync(join(dir, SENT_BACK_FILE), "utf8")) as { count: number; afterMerge: number; refusals: string[] } };
}

/** The needs-you-off-list cases the signal reads in `queue`. */
const offList = (queue: Queue) => unroutedWaits(queue, waitingRuns(queue)).filter(({ kind }) => kind === "needs-you-off-list");

test("A11-487: A11-473's parked planning run is checked again: its plan is attached, the ticket queued to be worked, and the card is no longer Needs you", async () => {
  const run = await parkedOn(A11_473_PLAN, A11_473_REASON, { description: A11_473_DESCRIPTION });
  assert.equal(offList(run.store.get()).length, 1, "before the pass, the card is a case of the signal");
  await run.tick();
  assert.deepEqual(run.attached, [KEY], "the plan is attached to the ticket");
  assert.deepEqual([run.entry().phase, run.entry().planned, run.entry().outcome, run.entry().plan], ["queued", true, undefined, undefined], "queued to be worked, with no Needs-you outcome");
  assert.deepEqual(offList(run.store.get()), [], "and the unrouted-human-wait signal has nothing to fire for");
});

test("A11-487: a parked plan still refused for a reason the planner can fix, with send-backs left and its pane gone, queues a fresh planning run with the refusal in its brief", async () => {
  const run = await parkedOn(UNHELD_MOVE, UNHELD_REASON, { paneGone: true });
  await run.tick();
  assert.deepEqual(run.attached, [], "nothing is attached");
  const queued = run.entry();
  assert.deepEqual([queued.phase, queued.outcome, queued.plan !== undefined, queued.planRefused], ["queued", undefined, true, UNHELD_REASON], "a planning run is queued, carrying the board's words");
  assert.deepEqual(queued.previousPlan?.map((path) => readFileSync(path, "utf8")), [UNHELD_MOVE], "with the refused plan copied for its planner");
  assert.deepEqual(offList(run.store.get()), []);
  run.store.set(resumeQueue(run.store.get()));
  await run.tick();
  const brief = readFileSync(join(run.dir, "brief.md"), "utf8");
  assert.ok(brief.includes("ended with no plan attached") && brief.includes(`> ${UNHELD_REASON}`), "the fresh planner's brief quotes the refusal");
});

test("A11-487: a parked plan refused after MAX_SEND_BACKS send-backs stays as it is, and is not checked again on the same release", async () => {
  const run = await parkedOn(UNHELD_MOVE, UNHELD_REASON, { paneGone: true });
  writeFileSync(join(run.dir, SENT_BACK_FILE), `${JSON.stringify({ count: MAX_SEND_BACKS, afterMerge: 0, refusals: [] })}\n`);
  const before = run.entry();
  await run.tick();
  assert.deepEqual([run.entry().phase, run.entry().outcome, run.entry().finishedAt], [before.phase, before.outcome, before.finishedAt], "the card stays as it is today");
  assert.equal(typeof run.entry().resettledOn, "string", "the release that checked it is recorded");
  // A plan the board would take now is never read on this release: it was checked once already.
  writeFileSync(join(run.dir, "plan", `${KEY}-0001-plan-fit.md`), GOOD);
  await run.tick();
  assert.deepEqual([run.attached, run.entry().phase, run.entry().outcome], [[], "finished", before.outcome], "the plan is not checked again");
});

test("A11-487: a planning run that ended on its own question is not touched: only a plan the board refused is checked again", async () => {
  const run = await parkedOn(GOOD, "Which route should it keep?", { paneGone: true, outcome: { kind: "needs-human", reason: "Which route should it keep?" } });
  await run.tick();
  assert.deepEqual([run.attached, run.entry().phase, run.entry().resettledOn], [[], "finished", undefined]);
});

test("A11-487: a planning run that ended because the tracker would not attach its plan is not checked again, so the tracker is not asked again", async () => {
  const run = await parkedOn(GOOD, "the plan could not be attached after 4 tries (503): its files are in /x", { paneGone: true });
  await run.tick();
  assert.deepEqual([run.attached, run.entry().phase, run.entry().resettledOn], [[], "finished", undefined]);
});

test("A11-487: a fresh planning run queued for a parked refusal that parks again on the same release stays: one fresh planner per release", async () => {
  const run = await parkedOn(UNHELD_MOVE, UNHELD_REASON, { paneGone: true });
  await run.tick();
  const release = run.entry().resettledOn;
  assert.equal(run.entry().phase, "queued");
  run.store.set({ ...run.store.get(), entries: run.store.get().entries.map((e) => (e.ticket.key === KEY ? { ...e, phase: "finished", outcome: { kind: "needs-human", reason: UNHELD_REASON }, finishedAt: run.clock.now } : e)) });
  await run.tick();
  assert.deepEqual([run.entry().phase, run.entry().resettledOn], ["finished", release], "the fresh run's card is not re-planned again");
});
