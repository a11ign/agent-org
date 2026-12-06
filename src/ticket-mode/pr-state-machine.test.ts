// A11-437: random event sequences fed to the pull request's check transitions -- reruns of one check on one head stay within the bound, every state that waits gives a reason, and merged, closed and needs-a-person are reachable
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cancelledStep, checkStep, MAX_CANCELLED_RERUNS, RED_RERUNS_PER_HEAD, takenRerun, type CancelledTries, type CheckStep, type ReadCheck } from "./pr-state-machine.ts";
import type { CheckHead } from "./board-view/view-types-and-filters.ts";

const MINUTE = 60_000;
const CHECK = "suite";
const JOB = "https://github.com/a11ign/agent-org/actions/runs/1/job/2";
const SEQUENCES = 400;
const EVENTS_PER_SEQUENCE = 40;

/** What can happen to a pull request between two watches of the board. */
const EVENTS = ["red", "red-infra", "cancelled", "rerun-done", "push", "approval", "ejected", "reply", "refuse", "later", "busy", "merged", "closed"] as const;
type Event = (typeof EVENTS)[number];

/** The required check at the head as the code host shows it. */
type Check = "green" | "running" | "code" | "infrastructure" | "cancelled";

const headOf = (pushes: number): string => `h${pushes}`.padEnd(40, "0");

/** The red check's log as the board reads it: the infrastructure's when `infrastructure` says why, else the code's. */
const checkRead = (infrastructure?: string): ReadCheck =>
  ({ name: CHECK, lines: ["FAIL  src/a.test.ts > a test"], refusals: [], infrastructure: infrastructure ?? null, readable: true, detailsUrl: JOB });

/** The record a step leaves for the head, or null when it leaves the one there. */
const recordOf = (step: CheckStep): CheckHead | null => ("record" in step ? step.record : null);

/** Whether a record says why its head waits: a round is the reason itself, and any other record has its card note. */
const recordSaysWhy = (record: CheckHead): boolean => record.step === "round" || (record.note ?? "") !== "";

/** Counts one rerun of the check at `head` in `counts`, as the code host takes it. */
function countRerun(counts: Map<string, number>, head: string): void {
  counts.set(head, (counts.get(head) ?? 0) + 1);
}

/** The pull request as the code host shows it, what the board holds of it, and what the machine did: events move it, and each watch runs the machine over it. */
class CheckWorld {
  #head: string;
  #pushes = 0;
  #state: "open" | "merged" | "closed" = "open";
  #check: Check = "green";
  #failedAt: number | null = null;
  #approved = false;
  #reply = false;
  #refuseNext = false;
  #busy = false;
  #now = Date.parse("2026-11-14T00:00:00Z");
  #record: CheckHead | undefined;
  #lastWait: string | null = null;
  readonly #repliesRead = new Set<string>();
  readonly #tries = new Map<string, CancelledTries>();
  readonly #reruns = new Map<string, number>();
  readonly #cancelledReruns = new Map<string, number>();
  /** The ends the machine came to. */
  readonly ends = new Set<"merged" | "closed" | "needs-a-person">();

  /** A pull request whose checks are green at its first head, with the board holding `record` for it. */
  constructor(record?: CheckHead) {
    this.#head = record?.head ?? headOf(0);
    this.#record = record;
  }

  /** One `event`, as the code host and the people around the pull request make it happen; `random` picks how a rerun ends. */
  happen(event: Event, random: () => number): void {
    if (this.#state !== "open") return;
    if (event === "red" || event === "ejected") this.#red("code");
    else if (event === "red-infra") this.#red("infrastructure");
    else if (event === "cancelled") this.#check = "cancelled";
    else if (event === "rerun-done") this.#rerunDone(random);
    else if (event === "push") this.#push();
    else if (event === "approval") this.#approved = true;
    else if (event === "reply") this.#reply = true;
    else if (event === "refuse") this.#refuseNext = true;
    else if (event === "later") this.#now += 20 * MINUTE;
    else if (event === "busy") this.#busy = !this.#busy;
    else this.#state = event;
  }

  /** The check at the head turns red, for `kind`, now. */
  #red(kind: "code" | "infrastructure"): void {
    this.#check = kind;
    this.#failedAt = this.#now;
  }

  /** What the code host does when the rerun it took finishes: green, red again for either reason, or cancelled again, as `random` picks. */
  #rerunDone(random: () => number): void {
    if (this.#check !== "running") return;
    const outcome: Check = (["green", "code", "infrastructure", "cancelled"] as const)[Math.floor(random() * 4)];
    if (outcome === "code" || outcome === "infrastructure") this.#red(outcome);
    else this.#check = outcome;
  }

  /** A push: a new head whose checks run, unapproved and with no reply. */
  #push(): void {
    this.#pushes += 1;
    this.#head = headOf(this.#pushes);
    this.#check = "running";
    this.#failedAt = null;
    this.#approved = false;
    this.#reply = false;
  }

  /** One watch of the board: the red checks, then the cancelled runs, each as the pool answers them. */
  watch(): void {
    this.#lastWait = null;
    this.#watchChecks();
    this.#watchCancelled();
  }

  /** One watch of the pull request's red checks, as `answerChecks` makes it: the record it keeps or makes, and the end it comes to. */
  #watchChecks(): void {
    const failing = this.#isRed();
    const read = {
      state: this.#state, head: this.#head, failing: failing ? [CHECK] : [], failures: failing ? [{ name: CHECK, detailsUrl: JOB }] : [], failedAt: this.#failedAt,
      pendingRequired: this.#check === "running" ? [CHECK] : [],
    };
    const first = checkStep(this.#record, { on: "watch", read, now: this.#now });
    if (first.do === "end") {
      this.ends.add(first.as);
      this.#record = undefined;
      return;
    }
    const step = this.#perform(this.#readFor(first));
    if (step.do === "wait") this.#lastWait = step.reason;
    if (step.do === "name") this.ends.add("needs-a-person");
    this.#record = recordOf(step) ?? (this.#record?.head === this.#head ? this.#record : undefined);
  }

  /** The step a watch comes to once the logs or the replies `step` asks for are read, as `pool-checks.ts` reads them. */
  #readFor(step: CheckStep): CheckStep {
    if (step.do === "read-logs") {
      const check = this.#readCheck();
      const reds = check.infrastructure === null ? { own: [check], infrastructure: [], outside: 0 } : { own: [], infrastructure: [check], outside: 0 };
      return checkStep(this.#record, { on: "logs", head: this.#head, reds, now: this.#now });
    }
    return step.do === "read-replies" ? this.#readReplies() : step;
  }

  /** The red check as the board reads it. */
  #readCheck(): ReadCheck {
    return checkRead(this.#check === "infrastructure" ? "a runner was lost or a rate limit was hit" : undefined);
  }

  /** A round's replies, read once for a head: a rerun when the worker's reply says the failure is not its change's. */
  #readReplies(): CheckStep {
    if (this.#repliesRead.has(this.#head)) return { do: "nothing" };
    this.#repliesRead.add(this.#head);
    return this.#reply ? checkStep(this.#record, { on: "unrelated-reply", head: this.#head, checks: [this.#readCheck()], now: this.#now }) : { do: "nothing" };
  }

  /** Makes the rerun `step` names, or feeds the host's refusal back, as `pool-checks.ts` does. */
  #perform(step: CheckStep): CheckStep {
    if (step.do !== "rerun") return step;
    if (this.#refuses()) return checkStep(this.#record, { on: "refused", head: this.#head, rerun: step, why: "HTTP 403" });
    countRerun(this.#reruns, this.#head);
    this.#check = "running";
    return takenRerun(step, this.#now);
  }

  /** Whether the code host refuses the next rerun, once. */
  #refuses(): boolean {
    const refused = this.#refuseNext;
    this.#refuseNext = false;
    return refused;
  }

  /** One watch of the cancelled runs that block the head, as `rerunCancelledGate` makes it. */
  #watchCancelled(): void {
    if (this.#state !== "open" || !this.#approved || this.#check !== "cancelled") return;
    const tries = this.#tries.get(this.#head) ?? { taken: 0, refused: 0, stopped: false };
    const first = cancelledStep(tries, "unread");
    const step = first.do === "ask-busy" ? cancelledStep(tries, this.#busy) : first;
    if (step.do === "leave" || step.do === "wait") this.#lastWait = step.reason;
    if (step.do === "stop") {
      this.#tries.set(this.#head, { ...tries, stopped: true });
      this.ends.add("needs-a-person");
    }
    if (step.do !== "rerun") return;
    if (this.#refuses()) {
      // The refusal is logged with its reason, which the run's timeline shows (`cancelledRerunWords`), and asked again next watch.
      this.#lastWait = "could not rerun it (HTTP 403)";
      this.#tries.set(this.#head, { ...tries, refused: tries.refused + 1 });
      return;
    }
    this.#tries.set(this.#head, { ...tries, taken: tries.taken + 1 });
    countRerun(this.#cancelledReruns, this.#head);
    this.#check = "running";
  }

  /** Asserts the bounds and the reason after a watch: reruns of the red check and of the cancelled runs stay within their bounds at the head, and a wait shows why. `where` names the seed and event. */
  assertWithinBounds(where: string): void {
    assert.ok((this.#reruns.get(this.#head) ?? 0) <= RED_RERUNS_PER_HEAD, `${where}: the red check was rerun more than ${RED_RERUNS_PER_HEAD} times at one head`);
    assert.ok((this.#cancelledReruns.get(this.#head) ?? 0) <= MAX_CANCELLED_RERUNS, `${where}: the cancelled runs were rerun more than ${MAX_CANCELLED_RERUNS} times at one head`);
    if (this.#waits()) assert.ok((this.#shownReason() ?? "") !== "", `${where}: the pull request waits at ${this.#head.slice(0, 8)} with no reason shown (record ${JSON.stringify(this.#record)})`);
  }

  /** Whether the pull request waits on something at its head: a red check, or a cancelled one that blocks it once approved. */
  #waits(): boolean {
    return this.#state === "open" && (this.#isRed() || (this.#check === "cancelled" && this.#approved));
  }

  /** Whether the check at the head failed, for the code or the infrastructure. */
  #isRed(): boolean {
    return this.#check === "code" || this.#check === "infrastructure";
  }

  /** Why the pull request waits after a watch, or null when it waits silently: its record at the head says why (a round is the reason itself), or the watch's step gave one. */
  #shownReason(): string | null {
    const record = this.#record;
    if (record?.head === this.#head && recordSaysWhy(record)) return record.note ?? "a worker's round answers the red checks";
    if (this.#tries.get(this.#head)?.stopped === true) return "the board has stopped rerunning the cancelled runs";
    return this.#lastWait;
  }
}

/** Runs one random sequence from the seed `seed` and the board's `record`, asserting the bounds and the reasons after every watch, and returns the ends it came to. */
function assertSequenceWithinBounds(seed: number, record?: CheckHead): Set<string> {
  const random = generator(seed);
  const world = new CheckWorld(record);
  for (let index = 0; index < EVENTS_PER_SEQUENCE; index += 1) {
    const event = EVENTS[Math.floor(random() * EVENTS.length)];
    world.happen(event, random);
    world.watch();
    world.assertWithinBounds(`seed ${seed}, event ${index} (${event})`);
  }
  return world.ends;
}

/** A seeded generator (mulberry32): a failing sequence is found again from its seed. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

test("A11-437: in any random sequence of red, cancelled, rerun, ejected, push and approval events, a check is rerun within the bound at one head, and every wait shows a reason", () => {
  for (let seed = 1; seed <= SEQUENCES; seed += 1) assertSequenceWithinBounds(seed);
});

/** The start states of a pull request's checks the property enumerates: no record, and one of each step the machine records. */
const HEAD = headOf(0);
const START_STATES: Readonly<Record<string, CheckHead | undefined>> = {
  "no record": undefined,
  "a round": { head: HEAD, step: "round" },
  "a rerun of the code's checks": { head: HEAD, step: "rerun", note: "Reran suite", rerun: { for: "code", at: Date.parse("2026-11-14T00:00:00Z"), candidates: [{ test: "a", check: CHECK, run: JOB }] } },
  "a rerun a reply asked for": { head: HEAD, step: "rerun", note: "Reran suite", rerun: { for: "reply", at: Date.parse("2026-11-14T00:00:00Z"), candidates: [{ test: "a", check: CHECK, run: JOB }] } },
  "an infrastructure rerun": { head: HEAD, step: "rerun", note: "Reran suite: a runner was lost" },
  "named for a person": { head: HEAD, step: "named", note: "a person decides" },
};

test("A11-437: from every start state, merged, closed and needs-a-person are each reachable", () => {
  for (const [name, record] of Object.entries(START_STATES)) {
    const reached = new Set<string>(record?.step === "named" ? ["needs-a-person"] : []);
    for (let seed = 1; seed <= SEQUENCES && reached.size < 3; seed += 1) for (const end of assertSequenceWithinBounds(seed, record)) reached.add(end);
    assert.deepEqual([...reached].sort(), ["closed", "merged", "needs-a-person"], `from ${name}`);
  }
});

test("A11-437: the transition functions read no file, network or clock: the module imports only types, words and pure helpers", () => {
  const source = readFileSync(new URL("./pr-state-machine.ts", import.meta.url), "utf8");
  const imports = [...source.matchAll(/^import .* from "([^"]+)";$/gmu)].map(([, from]) => from);
  assert.deepEqual(imports, ["../plugins/contracts/code-host.ts", "./board-view/view-types-and-filters.ts", "./board-view/check-rerun-record.ts", "./board-view/queue-head.ts", "./board-view/cancelled-rerun-words.ts", "./failure-words.ts", "./board-view/pull-settled.ts", "./source.ts", "../lib/without-keys.ts"]);
  assert.doesNotMatch(source, /Date\.now|new Date\(|performance\.now|process\.|fetch\(|node:/u, "no clock, environment, network or node module");
  const realNow = Date.now;
  Date.now = () => { throw new Error("the transition read the clock"); };
  try {
    const step = checkStep(undefined, { on: "watch", read: { head: HEAD, failing: [CHECK], failures: [{ name: CHECK, detailsUrl: JOB }], failedAt: 1, pendingRequired: [] }, now: 2 });
    assert.equal(step.do, "read-logs");
    assert.equal(cancelledStep({ taken: 0, refused: 0, stopped: false }, false).do, "rerun");
  } finally {
    Date.now = realNow;
  }
});

test("A11-437: the bounds: a check red at a head is rerun before a round, a person is named after the rerun a reply asked for, and the cancelled runs are rerun twice and then stopped", () => {
  const read = { head: HEAD, failing: [CHECK], failures: [{ name: CHECK, detailsUrl: JOB }], failedAt: 1, pendingRequired: [] };
  const own = checkRead();
  assert.equal(checkStep(undefined, { on: "watch", read, now: 2 }).do, "read-logs");
  const first = checkStep(undefined, { on: "logs", head: HEAD, reds: { own: [own], infrastructure: [], outside: 0 }, now: 2 });
  assert.deepEqual([first.do, first.do === "rerun" ? first.for : null], ["rerun", "code"]);
  const again = checkStep(first.do === "rerun" ? first.record : undefined, { on: "logs", head: HEAD, reds: { own: [own], infrastructure: [], outside: 0 }, now: 20 * MINUTE });
  assert.equal(again.do, "round");
  const reply = checkStep({ head: HEAD, step: "round" }, { on: "unrelated-reply", head: HEAD, checks: [own], now: 30 * MINUTE });
  const named = checkStep(reply.do === "rerun" ? reply.record : undefined, { on: "logs", head: HEAD, reds: { own: [own], infrastructure: [], outside: 0 }, now: 60 * MINUTE });
  assert.deepEqual([reply.do, named.do], ["rerun", "name"]);
  const steps = [0, 1, 2].map((taken) => cancelledStep({ taken, refused: 0, stopped: false }, false).do);
  assert.deepEqual(steps, ["rerun", "rerun", "stop"]);
  assert.equal(cancelledStep({ taken: 0, refused: 0, stopped: false }, true).do, "wait");
});

