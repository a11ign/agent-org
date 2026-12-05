// no-token: none -- herdr, the tracker and the clock are all injected; nothing is spawned
/** A11-492: a planning run whose plan could not be attached gets one fresh planning run, briefed with why, before it parks; a plan that states a conflict with a person's decision names `contradicts`. */
import { createSettledPool } from "./pool-settled-fixture.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { batchDir, herdrName, type QueueStore } from "./pool.ts";
import { fakeHerdr } from "./pool-fixture.ts";
import { ATTACH_TRIES, ATTACH_WAITS_MS } from "./attach-retry.ts";
import { MAX_SEND_BACKS, SENT_BACK_FILE } from "./pool-plan-send-back.ts";
import { requeueFreshPlanner } from "./pool-replan-once.ts";
import { enqueue, find, type Entry, type Outcome, type Queue } from "./queue/queue-entries-and-outcomes.ts";
import { finish, markRunning, markStarting, pauseQueue, resumeQueue } from "./queue/queue-transitions.ts";
import { logOf } from "./queue/run-log.ts";
import { emptyQueue } from "./queue.ts";
import { parseTicketSettings } from "./settings.ts";
import type { Ticket, TicketSource } from "./source.ts";
import { ticketDir } from "./ticket-paths.ts";

const KEY = "NBF-1";
const OTHER = "NBF-2";
const DESCRIPTION = ["Fix it.", "", "## Done-when", "", "### Before merge", "", "* The tests pass.", ""].join("\n");
/** The pool's clock starts an hour ahead of the real one, so a file the test writes now is older than a run that ends on it, as a worker's is on a real clock. */
const START = Date.now() + 3_600_000;
const GOOD = "# Plan\n\n## Approach\n\nDo it.\n\n## Paths\n\n- `agent-org:src/a.ts`\n";
/** A plan the board refuses for a reason its planner can fix (A11-484): it moves a line the ticket does not hold. */
const UNHELD_MOVE = "# Plan\n\n## Moved to After merge\n\n- `A line the ticket never had.` — release — a verifier run\n\n## Paths\n\n- `agent-org:src/a.ts`\n";
const settled = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
const reasonOf = (outcome: Outcome | undefined): string => (outcome?.kind === "needs-human" ? outcome.reason : "");
const answered = (status: number, message: string) => Object.assign(new Error(message), { status });
const networkBlip = () => new TypeError("fetch failed", { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });
const ticket = (key: string) => ({ key, title: key, description: "", url: `https://linear.app/x/${key}`, branch: key.toLowerCase(), status: "Backlog", statusOrder: 0, team: "NBF", project: null, priority: 0 }) as Ticket;

/** What the tracker does with the nth attach (from 1) of ticket `key`: throws, or takes the plan. */
type Attempt = (n: number, key: string) => void;

/**
 * A pool over a planning run of NBF-1 (and NBF-2 with `batch`), whose tickets hold `description` and whose plan attaches go through `attempt`; herdr refuses every prompt while `herdrRefuses.on`. Paused after its first tick,
 * so a freed slot starts nothing. `writes` has the planner write its plans (by key; a member's folder under a batch's plan folder) and `planned`, in the folder of the run of `own` when that is given; `startFresh` starts
 * the queue again, so the fresh planning run of a ticket starts in its own folder, and returns its brief.
 */
async function planning({ batch = false, attempt = () => {}, description = DESCRIPTION }: { batch?: boolean; attempt?: Attempt; description?: string } = {}) {
  const root = tmpDir("ticket-replan-once-");
  const settings = parseTicketSettings({ clones: { "agent-org": "/repos/agent-org" }, stateDir: join(root, "state"),
    tickets: { plan: "-plan-[^/]*\\.md$", planner: { run: batch ? "plan {keys} into {dir}" : "plan {key} into {dir}", state: "Planned" } } });
  const tracker = createFakeTracker([fakeTicket(KEY, { description }), fakeTicket(OTHER, { description })]);
  const attached: string[] = [];
  let calls = 0;
  const source: TicketSource = { ...tracker, attachPlan: async (key, files, state) => {
    calls += 1;
    attempt(calls, key);
    attached.push(key);
    return tracker.attachPlan!(key, files, state);
  } };
  const keys = batch ? [KEY, OTHER] : [KEY];
  let queue: Queue = resumeQueue(enqueue(emptyQueue(2), keys.map((key) => tracker.ticketOf(key)!), { model: "sonnet", effort: "high" }, 0, { keys: new Set(keys), choice: { model: "opus", effort: "max" }, batch }));
  const store: QueueStore = { get: () => queue, set: (next: Queue) => { queue = next; } };
  const status = new Map<string, string>();
  const herdr = fakeHerdr(status);
  const herdrRefuses = { on: false };
  const run = (args: string[]): string => {
    if (herdrRefuses.on && args.includes("agent") && args.includes("prompt")) throw Object.assign(new Error("herdr exited 1"), { stdout: JSON.stringify({ error: { message: "agent_blocked" } }) });
    return herdr.run(args);
  };
  const clock = { now: START };
  const pool = createSettledPool(store, { settings, source, hook: { node: "/node", bin: "/tool/src/bin.ts" }, herdr: run, hostFile: "/work/.agent-org/host.json", now: () => clock.now, load: () => ({ load: 1, cores: 14 }),
    transcriptsRoot: join(root, "transcripts"), wait: async () => {}, pluginRecord: join(root, "no-plugin-record.json"), codeHost: createFakeCodeHost() });
  await pool.tick();
  store.set(pauseQueue(store.get()));
  const runDir = batch ? batchDir(settings, "b0-0") : ticketDir(settings, KEY);
  let written = Date.now() + 1000;
  const writes = async (plans: Readonly<Record<string, string>>, own?: string) => {
    const inBatch = batch && own === undefined;
    const dir = own === undefined ? runDir : ticketDir(settings, own);
    mkdirSync(join(dir, "plan"), { recursive: true });
    for (const [key, text] of Object.entries(plans)) writePlan(join(dir, "plan", ...(inBatch ? [key] : []), `${key}-0001-plan-fit.md`), text);
    const file = join(dir, "outcome.json");
    writeFileSync(file, JSON.stringify({ kind: "planned" }));
    written += 1000;
    utimesSync(file, new Date(written), new Date(written));
    status.set(herdrName(inBatch ? "b0-0" : own ?? KEY), "idle");
    clock.now += 60_000;
    await pool.tick();
    await settled();
  };
  const tick = async (after = 60_000) => { clock.now += after; await pool.tick(); await settled(); };
  const startFresh = async (key = KEY): Promise<string> => {
    store.set(resumeQueue(store.get()));
    await tick();
    store.set(pauseQueue(store.get()));
    assert.equal(entry(key).phase, "running", `${key}'s fresh planning run started`);
    return readFileSync(join(ticketDir(settings, key), "brief.md"), "utf8");
  };
  const prompts = () => herdr.calls.filter((args) => args.includes("agent") && args.includes("prompt"));
  const closed = (workspace: string) => herdr.calls.some((args) => args.includes("close") && args.includes(workspace));
  const entry = (key = KEY) => queue.entries.find((e) => e.ticket.key === key)!;
  const set = (key: string, change: (each: Entry) => Entry) => store.set({ ...store.get(), entries: store.get().entries.map((each) => (each.ticket.key === key ? change(each) : each)) });
  return { settings, store, pool, entry, set, writes, tick, startFresh, prompts, closed, attached, herdrRefuses, runDir, clock };
}

type Planning = Awaited<ReturnType<typeof planning>>;

/** The plan file `file`, with its folder, holding `text`. */
function writePlan(file: string, text: string): void {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
}

/** `run`'s ticket `key` was queued again as a fresh planning run (A11-492): queued, a planning run still, no outcome, no session, the fallback recorded, `refusal` for its brief, and the requeue logged as a fallback. */
function assertFreshPlanner(run: Planning, refusal: RegExp, key = KEY): void {
  const queued = run.entry(key);
  assert.deepEqual([queued.phase, queued.outcome, queued.plan !== undefined, queued.session, queued.batch], ["queued", undefined, true, undefined, undefined], `${key} is queued again as a planning run of its own`);
  assert.deepEqual(queued.fallbacks, ["fresh-planner"], "its fresh planner is recorded as taken");
  assert.match(queued.planRefused ?? "", refusal, "and its brief will quote why");
  assert.ok(logOf(run.store.get(), key).some((event) => event.kind === "requeued" && event.why === "fallback"), "the requeue is logged as a fallback");
}

/** The `brief` of a fresh planner quotes `words`, why the earlier run ended with no plan attached. */
function assertBriefQuotes(brief: string, words: string): void {
  assert.ok(brief.includes("## This is a re-plan"), "the brief is a re-plan's");
  assert.ok(brief.includes("An earlier planning run of this ticket ended with no plan attached"), "it says no plan was attached");
  assert.ok(brief.includes(words), `it quotes ${words}`);
}

test("A11-492: a plan the tracker refuses (a 4xx) gets one fresh planning run with the tracker's words in its brief; refused again, it parks as before", async () => {
  const run = await planning({ attempt: () => { throw answered(400, "Linear answered 400: Argument Validation Error"); } });
  await run.writes({ [KEY]: GOOD });
  assertFreshPlanner(run, /^the tracker refused to attach the plan \(Linear answered 400: Argument Validation Error\)$/);
  assert.ok(run.closed("w1"), "the planner's workspace is closed");
  assert.deepEqual(run.entry().previousPlan?.map((path) => readFileSync(path, "utf8").startsWith(GOOD.split("## Paths")[0])), [true], "the plan it wrote, as the board stamped it, is copied for the fresh planner");
  assertBriefQuotes(await run.startFresh(), "> the tracker refused to attach the plan (Linear answered 400: Argument Validation Error)");
  await run.writes({ [KEY]: GOOD });
  assert.equal(run.entry().outcome?.kind, "needs-human", "the second refusal parks");
  assert.match(reasonOf(run.entry().outcome), /^the plan could not be attached \(Linear answered 400: Argument Validation Error\): its files are in .*plan$/, "with today's reason");
});

test("A11-492: a plan attach out of tries gets one fresh planning run, and the run's retry count is dropped with it", async () => {
  const run = await planning({ attempt: () => { throw networkBlip(); } });
  await run.writes({ [KEY]: GOOD });
  for (const wait of ATTACH_WAITS_MS) await run.tick(wait);
  assert.equal(run.attached.length, 0);
  assertFreshPlanner(run, new RegExp(`^the tracker failed to attach the plan ${ATTACH_TRIES} times \\(fetch failed \\(ECONNRESET\\)\\)$`));
  assert.equal(run.entry().working, undefined, "no retry note is left on the card");
  await run.startFresh();
  assert.equal(run.entry().working, undefined, "the fresh run starts with no retry note");
  await run.writes({ [KEY]: GOOD });
  assert.equal(run.entry().working?.reason, "attaching the plan (retry 1)", "the fresh run's attach counts its tries from one again");
});

test("A11-492: a planning run that wrote no plan gets one fresh planning run, with nothing copied; the second time it parks", async () => {
  const run = await planning();
  await run.writes({});
  assertFreshPlanner(run, /^the planning run wrote no plan in .*plan$/);
  assert.deepEqual(run.entry().previousPlan, [], "nothing to copy");
  assertBriefQuotes(await run.startFresh(), "the planning run wrote no plan in");
  await run.writes({});
  assert.match(reasonOf(run.entry().outcome), /^the planning run wrote no plan in /, "the second time it parks as before");
});

test("A11-492: a refusal the planner can fix, past the send-back cap, gets one fresh planning run whose send-backs start again at none", async () => {
  const run = await planning();
  for (let n = 0; n <= MAX_SEND_BACKS; n += 1) await run.writes({ [KEY]: UNHELD_MOVE });
  assert.equal(run.prompts().length, MAX_SEND_BACKS, "sent back twice, as before");
  assertFreshPlanner(run, /^the plan moves "A line the ticket never had\." .* \(the plan was sent back to its planner 2 times already\)$/);
  assertBriefQuotes(await run.startFresh(), "the plan was sent back to its planner 2 times already");
  assert.equal(existsSync(join(run.runDir, SENT_BACK_FILE)), false, "the fresh run's folder holds no send-back count");
  await run.writes({ [KEY]: UNHELD_MOVE });
  assert.deepEqual([run.entry().phase, run.entry().outcome, run.prompts().length], ["running", undefined, MAX_SEND_BACKS + 1], "the fresh planner is sent the refusal back, as any planner is");
  for (let n = 1; n <= MAX_SEND_BACKS; n += 1) await run.writes({ [KEY]: UNHELD_MOVE });
  assert.match(reasonOf(run.entry().outcome), /\(the plan was sent back to its planner 2 times already\)$/, "past the cap a second time, it parks");
});

test("A11-492: a refusal the planner can fix whose planner cannot be prompted gets one fresh planning run", async () => {
  const run = await planning();
  run.herdrRefuses.on = true;
  await run.writes({ [KEY]: UNHELD_MOVE });
  assertFreshPlanner(run, /\(it could not be sent back to its planner: /);
});

test("A11-492: a plan that states a conflict with a person's decision ends naming contradicts, with no fresh planner and no send-back, and the resettle leaves it", async () => {
  const run = await planning({ description: `${DESCRIPTION}\n## Decisions\n\n* Keep the old route.\n` });
  await run.writes({ [KEY]: `${GOOD}\n## Ticket decisions\n\n- Conflicts: the plan drops the old route.\n` });
  const { outcome } = run.entry();
  assert.deepEqual([run.entry().phase, outcome?.kind, outcome?.kind === "needs-human" ? outcome.escalation : "none"], ["finished", "needs-human", "contradicts"], "it names the item");
  assert.match(reasonOf(outcome), /^contradicts a recorded decision — the plan does not follow the ticket's Decisions: the plan conflicts with a decision of the ticket/);
  assert.deepEqual([run.entry().fallbacks, run.prompts(), run.attached], [undefined, [], []], "no fallback taken, nothing sent back, nothing attached");
  run.set(KEY, (each) => ({ ...each, workspace: undefined, pane: undefined, toolVersion: "v0.1.0" }));
  await run.tick();
  assert.deepEqual([run.entry().phase, run.entry().resettledOn, reasonOf(run.entry().outcome)], ["finished", undefined, reasonOf(outcome)], "the release's resettle leaves the card alone");
});

test("A11-492: a batch member that wrote nothing gets a fresh planning run of its own; the other is attached, and the batch's workspace is closed", async () => {
  const run = await planning({ batch: true });
  await run.writes({ [KEY]: GOOD });
  assert.deepEqual(run.attached, [KEY]);
  assert.deepEqual([run.entry(KEY).planned, run.entry(KEY).outcome], [true, undefined], "NBF-1 goes to work");
  assertFreshPlanner(run, /^the planning run wrote nothing for NBF-2: no plan and no QUESTION\.md/, OTHER);
  assert.deepEqual(run.entry(OTHER).previousPlan, []);
  assert.ok(!logOf(run.store.get(), OTHER).some((event) => event.kind === "needs-you" || event.kind === "finished"), "no hand-back to a person is logged for it");
  assert.ok(run.closed("w1"), "no ticket was handed to a person, so the batch's workspace is closed");
  assertBriefQuotes(await run.startFresh(OTHER), "the planning run wrote nothing for NBF-2");
  await run.writes({}, OTHER);
  assert.match(reasonOf(run.entry(OTHER).outcome), /^the planning run wrote no plan in /, "its own run that writes nothing parks");
});

test("A11-492: a batch member that left a link for its folder gets a fresh planning run of its own, and nothing behind the link is copied", async () => {
  const run = await planning({ batch: true });
  const elsewhere = join(run.runDir, "..", "elsewhere");
  mkdirSync(elsewhere, { recursive: true });
  writeFileSync(join(elsewhere, `${OTHER}-0001-plan-secret.md`), "lin_api_secret");
  mkdirSync(join(run.runDir, "plan"), { recursive: true });
  symlinkSync(elsewhere, join(run.runDir, "plan", OTHER));
  await run.writes({ [KEY]: GOOD });
  assert.deepEqual(run.attached, [KEY], "nothing behind the link is uploaded");
  assertFreshPlanner(run, /NBF-2, which is not a plain folder$/, OTHER);
  assert.deepEqual(run.entry(OTHER).previousPlan, [], "nothing behind the link is copied");
});

test("A11-492: a batch the tracker refuses for one member gives that member a fresh planning run of its own, and the other goes to work", async () => {
  const run = await planning({ batch: true, attempt: (_n, key) => { if (key === OTHER) throw answered(400, "Linear answered 400: bad"); } });
  await run.writes({ [KEY]: GOOD, [OTHER]: GOOD });
  assert.deepEqual([run.entry(KEY).planned, run.entry(KEY).outcome], [true, undefined]);
  assertFreshPlanner(run, /^the plan could not be attached \(Linear answered 400: bad\)/, OTHER);
  assert.deepEqual(run.entry(OTHER).previousPlan?.map((path) => readFileSync(path, "utf8").startsWith(GOOD.split("## Paths")[0])), [true], "its plan is copied for its fresh planner");
});

test("A11-492: a batch out of attach tries gives the members not attached in the failing pass a fresh planning run each; one attached in it waits for a person, as its order was never recorded", async () => {
  const run = await planning({ batch: true, attempt: (n, key) => { if (key === OTHER || n === 1) throw networkBlip(); } });
  await run.writes({ [KEY]: GOOD, [OTHER]: GOOD });
  for (const wait of ATTACH_WAITS_MS) await run.tick(wait);
  assert.deepEqual([run.entry(KEY).phase, run.entry(KEY).planned], ["finished", undefined], "NBF-1, attached before the last failure, does not start without the batch's order");
  assert.match(reasonOf(run.entry(KEY).outcome), /^the plans could not be attached after 4 tries/);
  assertFreshPlanner(run, new RegExp(`^the tracker failed to attach the plan ${ATTACH_TRIES} times`), OTHER);
  assert.equal(run.closed("w1"), false, "a member left to a person keeps the run's workspace");
});

test("A11-492: a batch out of attach tries never re-plans a member the failing pass did not reach whose folder holds a question, and never copies the question as a plan", async () => {
  const run = await planning({ batch: true, attempt: () => { throw networkBlip(); } });
  writePlan(join(run.runDir, "plan", OTHER, "QUESTION.md"), "**Escalation:** legal\n\nMay we ship this licence?\n");
  await run.writes({ [KEY]: GOOD });
  for (const wait of ATTACH_WAITS_MS) await run.tick(wait);
  assertFreshPlanner(run, new RegExp(`^the tracker failed to attach the plan ${ATTACH_TRIES} times`), KEY);
  assert.deepEqual([run.entry(OTHER).phase, run.entry(OTHER).fallbacks], ["finished", undefined], "NBF-2 asked a person, so it is theirs");
  assert.equal(run.closed("w1"), false, "its question is answered in the run's pane");
  assert.ok(run.entry(KEY).previousPlan?.every((path) => !path.endsWith("QUESTION.md")), "no question is copied");
});

test("A11-492: a question is never copied for a fresh planner, beside the plan", async () => {
  const run = await planning({ attempt: () => { throw answered(400, "Linear answered 400: bad"); } });
  writePlan(join(run.runDir, "plan", "QUESTION.md"), "a question");
  await run.writes({ [KEY]: GOOD });
  assert.deepEqual(run.entry().previousPlan?.map((path) => path.split("/").at(-1)), [`${KEY}-0001-plan-fit.md`]);
});

test("A11-492: a batch out of attach tries whose members have used their fresh planners parks every member as before", async () => {
  const run = await planning({ batch: true, attempt: () => { throw networkBlip(); } });
  for (const key of [KEY, OTHER]) run.set(key, (each) => ({ ...each, fallbacks: ["fresh-planner"] }));
  await run.writes({ [KEY]: GOOD, [OTHER]: GOOD });
  for (const wait of ATTACH_WAITS_MS) await run.tick(wait);
  for (const key of [KEY, OTHER]) assert.match(reasonOf(run.entry(key).outcome), /^the plans could not be attached after 4 tries/, key);
});

test("A11-492: a person's Retry gives the ticket its fresh planner again", async () => {
  const run = await planning({ attempt: () => { throw answered(400, "Linear answered 400: bad"); } });
  await run.writes({ [KEY]: GOOD });
  await run.startFresh();
  await run.writes({ [KEY]: GOOD });
  assert.equal(run.entry().outcome?.kind, "needs-human", "the fresh planner spent, it parks");
  run.set(KEY, (each) => ({ ...each, workspace: undefined, pane: undefined }));
  run.pool.retry(KEY);
  await settled();
  assert.deepEqual([run.entry().phase, run.entry().fallbacks], ["queued", undefined], "the person's Retry clears the record");
  await run.startFresh();
  await run.writes({ [KEY]: GOOD });
  assertFreshPlanner(run, /^the tracker refused to attach the plan/);
});

test("A11-492: a talk session, and a parked run a person answered, park as before", async () => {
  const talk = await planning();
  talk.set(KEY, (each) => ({ ...each, talk: true }));
  await talk.writes({});
  assert.deepEqual([talk.entry().phase, talk.entry().fallbacks], ["finished", undefined], "a talk session is a person's");
  const answeredRun = await planning();
  answeredRun.set(KEY, (each) => ({ ...each, startedAt: 0, outcomeRun: { rounds: [{ endedAt: 1 }] } as unknown as Entry["outcomeRun"] }));
  await answeredRun.writes({});
  assert.deepEqual([answeredRun.entry().phase, answeredRun.entry().fallbacks], ["finished", undefined], "a run a person answered is their conversation");
  assert.match(reasonOf(answeredRun.entry().outcome), /^the planning run wrote no plan in /);
});

test("A11-492: the requeue is a pure step: a live run is stopped where it was, a finished one is retried alone, and a spent ticket is left", () => {
  const live = markRunning(markStarting(resumeQueue(enqueue(emptyQueue(2), [ticket(KEY)], { model: "sonnet", effort: "high" }, 0, { keys: new Set([KEY]), choice: { model: "opus", effort: "max" } })), KEY, 10), KEY, "w1", "w1:p1");
  const withSession = { ...live, entries: live.entries.map((each) => ({ ...each, session: "s-old" })) };
  const fresh = find(requeueFreshPlanner(withSession, KEY, { copies: ["/p/a.md"], refusal: "why", at: 900 }), KEY)!;
  assert.deepEqual([fresh.phase, fresh.queuedAt, fresh.session, fresh.workspace, fresh.previousPlan, fresh.planRefused, fresh.fallbacks], ["queued", 900, undefined, undefined, ["/p/a.md"], "why", ["fresh-planner"]]);
  const ended = finish({ ...live, entries: live.entries.map((each) => ({ ...each, batch: "b0-0" })) }, KEY, { kind: "needs-human", reason: "why" }, 500);
  const retried = find(requeueFreshPlanner(ended, KEY, { copies: [], refusal: "why", at: 900 }), KEY)!;
  assert.deepEqual([retried.phase, retried.batch, retried.outcome, retried.fallbacks], ["queued", undefined, undefined, ["fresh-planner"]], "a batch member is planned alone");
  const spent = { ...live, entries: live.entries.map((each) => ({ ...each, fallbacks: ["fresh-planner" as const] })) };
  assert.equal(requeueFreshPlanner(spent, KEY, { copies: [], refusal: "why", at: 900 }), spent);
});
