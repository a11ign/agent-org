// A11-437, step 2 of 3: random event sequences fed to the merge queue's transition -- the merge group's jobs are rerun within the bound at one head, the arm bot is asked within its bound, at most one round starts at a head, every pull request the queue removed shows why it waits, and merged, closed and needs-a-person are reachable
import { test } from "node:test";
import assert from "node:assert/strict";
import type { CiRun, QueueRemoval } from "../plugins/contracts/code-host.ts";
import type { QueueHead } from "./board-view/queue-head.ts";
import { HOLD_AFTER, MAX_REARMS, QUEUE_RERUNS_PER_HEAD, queueStep, type QueueEvent, type QueuePull, type QueueStep, type ReadCheck } from "./pr-state-machine.ts";

const MINUTE = 60_000;
const URL = "https://github.com/a11ign/agent-org/pull/7";
const RUN = 40192667644;
const JOB = `https://github.com/a11ign/agent-org/actions/runs/${RUN}/job/121166812239`;
const SEQUENCES = 400;
const EVENTS_PER_SEQUENCE = 40;

/** What can happen to a pull request between two watches of the board: the queue ejects it (for the code, for the infrastructure, for a conflict, or a person dequeues it), it is armed, the merge group's rerun ends, a push, an approval, a conflict with the base, a refusal by the code host, time passing, the round handed back, merged or closed. */
const EVENTS = ["ejected", "ejected-infra", "conflict", "dequeued", "armed", "rerun-done", "push", "approval", "conflicting", "refuse", "later", "handed-back", "merged", "closed"] as const;
type Event = (typeof EVENTS)[number];

/** Why the merge group behind a removal failed. */
type Cause = "code" | "infrastructure";

const headOf = (pushes: number): string => `q${pushes}`.padEnd(40, "0");

/** A failed_checks removal, with the merge group it was in. */
const failedRemoval = (n: number, at: number): QueueRemoval => ({ at, reason: "failed_checks", actor: "github-merge-queue", groupCommit: `g${n}`.padEnd(40, "0") });

const count = (counts: Map<string, number>, head: string): void => void counts.set(head, (counts.get(head) ?? 0) + 1);

/** The log of the merge group's failed job, as the board reads it. */
const jobCheck = (cause: Cause | undefined): ReadCheck =>
  ({ name: "suite", lines: ["FAIL  src/a.test.ts > a test"], refusals: [], infrastructure: cause === "infrastructure" ? "a runner was lost" : null, readable: true, detailsUrl: JOB });

/** The pull request as the code host shows it, what the board holds of it, and what the machine did: events move it, and each watch runs the machine over it. */
class QueueWorld {
  #head: string;
  #pushes = 0;
  #state: "open" | "merged" | "closed" = "open";
  #queued: boolean;
  #removals: QueueRemoval[];
  #approved = true;
  #conflicting = false;
  #label: boolean;
  #groupRun: "none" | "running" | "success" | "failure";
  #refuseNext = false;
  #roundOver = true;
  #now = Date.parse("2026-11-15T00:00:00Z");
  #record: QueueHead | undefined;
  readonly #canRearm: boolean;
  readonly #canReadRuns: boolean;
  readonly #causes: Map<string, Cause>;
  readonly #reruns = new Map<string, number>();
  readonly #asks = new Map<string, number>();
  readonly #rounds = new Map<string, number>();
  /** The ends the machine came to. */
  readonly ends = new Set<"merged" | "closed" | "needs-a-person">();

  /** A pull request the board holds `record` for (in the queue when there is none); `random` picks whether the arm bot and the runs can be reached. */
  constructor(random: () => number, record?: QueueHead) {
    this.#removals = Array.from({ length: record?.removals ?? 0 }, (_, n) => failedRemoval(n, n));
    this.#head = record?.head ?? headOf(0);
    this.#queued = record === undefined;
    this.#causes = new Map(this.#removals.map(({ groupCommit }) => [groupCommit!, "code" as const]));
    this.#label = record?.held === true;
    this.#groupRun = record?.step === "retrying" ? "running" : "none";
    this.#canRearm = random() < 0.85;
    this.#canReadRuns = random() < 0.85;
    this.#record = record;
  }

  /** One `event`, as the code host, the queue and the people around the pull request make it happen; `random` picks how the merge group's rerun ends. */
  happen(event: Event, random: () => number): void {
    if (this.#state !== "open") return;
    if (event === "ejected" || event === "ejected-infra") this.#remove("failed_checks", "github-merge-queue", event === "ejected" ? "code" : "infrastructure");
    else if (event === "conflict") this.#remove("merge_conflict", "github-merge-queue");
    else if (event === "dequeued") this.#remove("dequeued", "a-person");
    else if (event === "armed") this.#arm();
    else if (event === "rerun-done" && this.#groupRun === "running") this.#groupRun = random() < 0.5 ? "success" : "failure";
    else if (event === "push") this.#push();
    else if (event === "approval") this.#approved = true;
    else if (event === "conflicting") this.#conflicting = !this.#conflicting;
    else if (event === "refuse") this.#refuseNext = true;
    else if (event === "later") this.#now += 20 * MINUTE;
    else if (event === "handed-back") this.#roundOver = !this.#roundOver;
    else if (event === "merged" && this.#queued) this.#state = "merged";
    else if (event === "closed") this.#state = "closed";
  }

  /** The queue removes the pull request for `reason` by `actor`, when it is in it; a failed merge group's `cause` is kept for its log. */
  #remove(reason: string, actor: string, cause?: Cause): void {
    if (!this.#queued) return;
    const removal = cause === undefined ? { at: this.#now, reason, actor, groupCommit: null } : failedRemoval(this.#removals.length, this.#now);
    if (cause !== undefined) this.#causes.set(removal.groupCommit!, cause);
    this.#queued = false;
    this.#removals = [...this.#removals, removal];
  }

  /** The arm bot, or a person, arms the pull request: it goes in the queue only when it is approved, held by nobody and clean. */
  #arm(): void {
    if (this.#approved && !this.#label && !this.#conflicting) this.#queued = true;
  }

  /** A push: a new head out of the queue, unapproved, clean, with no removal and no merge group run. */
  #push(): void {
    this.#pushes += 1;
    this.#head = headOf(this.#pushes);
    this.#queued = false;
    this.#removals = [];
    this.#approved = false;
    this.#conflicting = false;
    this.#groupRun = "none";
  }

  /** One watch of the pull request, as `answerQueue` makes it: the machine's steps made one after the other until it answers. A pull request no longer open has no record. */
  watch(): void {
    if (this.#state !== "open") {
      this.ends.add(this.#state);
      this.#record = undefined;
      return;
    }
    const pull: QueuePull = {
      url: URL, read: { head: this.#head, queue: { queued: this.#queued, removals: this.#removals }, approvedAtHead: this.#approved, conflicting: this.#conflicting }, canRearm: this.#canRearm, canReadRuns: this.#canReadRuns, roundOver: this.#roundOver,
    };
    let step = queueStep(pull, { on: "watch", known: this.#record });
    for (let made = 0; step.do !== "answer"; made += 1) {
      assert.ok(made < 10, `the machine made ${made} steps in one watch and did not answer`);
      step = queueStep(pull, this.#perform(step));
    }
    if (step.round !== undefined) count(this.#rounds, this.#head);
    this.#record = step.record;
    if (step.record?.step === "named" || step.record?.step === "held") this.ends.add("needs-a-person");
  }

  /** Makes what `step` names, as `pool-merge-queue.ts` does, and returns the code host's answer. */
  #perform(step: Exclude<QueueStep, { do: "answer" }>): QueueEvent {
    switch (step.do) {
      case "release": {
        if (this.#refuses()) return { on: "released", record: step.record, why: "HTTP 502" };
        this.#label = false;
        return { on: "released", record: step.record, why: null };
      }
      case "read-runs": return { on: "runs", known: step.known, runs: this.#runsOf(step.known.retry.runs), now: this.#now };
      case "read-failure": {
        const cause = this.#causes.get(step.removal.groupCommit ?? "");
        const job = { name: "suite", step: "Run tests", detailsUrl: JOB };
        return { on: "failure", seen: { removal: step.removal, count: step.count, prior: step.prior, failure: { runId: RUN, runUrl: JOB, jobs: [job] }, jobs: [{ job, check: jobCheck(cause) }] } };
      }
      case "read-jobs": return { on: "jobs", known: step.known, count: step.count, names: ["suite"] };
      case "rerun-jobs": {
        if (this.#refuses()) return { on: "rerun-jobs", seen: step.seen, runs: step.runs, refused: "HTTP 403", now: this.#now };
        count(this.#reruns, this.#head);
        this.#groupRun = "running";
        return { on: "rerun-jobs", seen: step.seen, runs: step.runs, refused: null, now: this.#now };
      }
      case "record-flakes": return { on: "flakes-written", then: step.then };
      case "ask-arm-bot": {
        if (this.#refuses()) return { on: "armed", record: step.record, because: step.because, refused: "HTTP 500" };
        count(this.#asks, this.#head);
        this.#arm();
        return { on: "armed", record: step.record, because: step.because, refused: null };
      }
      case "hold": {
        if (this.#refuses()) return { on: "held", record: step.record, count: step.count, then: step.then, why: "HTTP 502" };
        this.#label = true;
        return { on: "held", record: step.record, count: step.count, then: step.then, why: null };
      }
    }
  }

  /** Whether the code host refuses the next call, once. */
  #refuses(): boolean {
    const refused = this.#refuseNext;
    this.#refuseNext = false;
    return refused;
  }

  /** The merge group's runs `ids` a rerun waits on, as the code host shows them. */
  #runsOf(ids: readonly number[]): CiRun[] {
    return ids.map(() => ({ status: this.#groupRun === "running" ? "in_progress" : "completed", conclusion: this.#groupRun === "success" ? "success" : "failure", url: JOB, name: "suite", jobs: null }));
  }

  /** Asserts the bounds and the reason after a watch: the merge group's reruns, the arm bot's asks and the rounds stay within their bounds at the head, and a removal shows why it waits. `where` names the seed and event. */
  assertWithinBounds(where: string): void {
    assert.ok((this.#reruns.get(this.#head) ?? 0) <= QUEUE_RERUNS_PER_HEAD, `${where}: the merge group's jobs were rerun more than ${QUEUE_RERUNS_PER_HEAD} time at one head`);
    assert.ok((this.#asks.get(this.#head) ?? 0) <= MAX_REARMS, `${where}: the arm bot was asked more than ${MAX_REARMS} times at one head`);
    assert.ok((this.#rounds.get(this.#head) ?? 0) <= 1, `${where}: more than one round was started at one head`);
    if (this.#waits()) assert.ok((this.#shownReason() ?? "") !== "", `${where}: the pull request is out of the queue at ${this.#head.slice(0, 8)} with no reason shown (record ${JSON.stringify(this.#record)})`);
  }

  /** Whether the pull request waits on the queue at its head: open, out of the queue, and removed from it since its head last moved. */
  #waits(): boolean {
    return this.#state === "open" && !this.#queued && this.#removals.length > 0;
  }

  /** Why it waits, as the card shows it: the record's note at the head, or a round, which is the reason itself. */
  #shownReason(): string | null {
    const record = this.#record;
    if (record?.head !== this.#head) return null;
    return record.step === "round" ? record.note ?? "a worker's round answers the removal" : record.note ?? null;
  }
}

/** Runs one random sequence from the seed `seed` and the board's `record`, asserting the bounds and the reasons after every watch, and returns the ends it came to. */
function assertSequenceWithinBounds(seed: number, record?: QueueHead): Set<string> {
  const random = generator(seed);
  const world = new QueueWorld(random, record);
  for (let index = 0; index < EVENTS_PER_SEQUENCE; index += 1) {
    const event = EVENTS[Math.floor(random() * EVENTS.length)];
    world.happen(event, random);
    world.watch();
    world.assertWithinBounds(`seed ${seed}, event ${index} (${event})`);
  }
  return world.ends;
}

/** A seeded generator (mulberry32), as `pr-state-machine.test.ts` uses: a failing sequence is found again from its seed. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

test("A11-437: in any random sequence of ejections, pushes, approvals, reruns and refusals, the merge group is rerun and the arm bot asked within their bounds at one head, one round at most starts, and every removal shows why it waits", () => {
  for (let seed = 1; seed <= SEQUENCES; seed += 1) assertSequenceWithinBounds(seed);
});

/** The start states of a pull request's removals the property enumerates: no record, and one of each step the machine records. */
const HEAD = headOf(0);
const START_STATES: Readonly<Record<string, QueueHead | undefined>> = {
  "no record": undefined,
  "a round": { head: HEAD, step: "round", removals: 1, jobs: ["suite"], roundStarted: true },
  "named for another reason": { head: HEAD, step: "named", removals: 0, note: "removed from the merge queue by a-person: dequeued" },
  "re-armed": { head: HEAD, step: "rearmed", removals: 1, jobs: ["suite"], rearms: 1, note: "removed from the merge queue: suite failed for an infrastructure reason; the arm bot was asked to arm it again (1 of 2)" },
  "retrying": { head: HEAD, step: "retrying", removals: 1, jobs: ["suite"], retried: true, retry: { at: Date.parse("2026-11-15T00:00:00Z"), runs: [RUN], candidates: [{ test: "a", check: "suite", run: JOB }] }, note: "ejected from the merge queue: suite, retrying" },
  "held": { head: HEAD, step: "held", removals: HOLD_AFTER, jobs: ["suite"], held: true, note: `removed from the merge queue ${HOLD_AFTER} times: suite` },
};

test("A11-437: from every start state of the merge queue, merged, closed and needs-a-person are each reachable", () => {
  for (const [name, record] of Object.entries(START_STATES)) {
    const reached = new Set<string>(record?.step === "held" || record?.step === "named" ? ["needs-a-person"] : []);
    for (let seed = 1; seed <= SEQUENCES && reached.size < 3; seed += 1) for (const end of assertSequenceWithinBounds(seed, record)) reached.add(end);
    assert.deepEqual([...reached].sort(), ["closed", "merged", "needs-a-person"], `from ${name}`);
  }
});

test("A11-437: the merge queue's transition reads no clock", () => {
  const realNow = Date.now;
  Date.now = () => { throw new Error("the transition read the clock"); };
  try {
    for (let seed = 1; seed <= 20; seed += 1) assertSequenceWithinBounds(seed);
  } finally {
    Date.now = realNow;
  }
});
