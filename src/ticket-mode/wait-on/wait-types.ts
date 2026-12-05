// A leaf of ticket mode, run by no command: what a worker's `working` outcome may declare it waits on, and what the board reads of each item (A11-245). Types, and the two words every other file of this folder
// spells an item with. It imports a type or two and nothing else, so the outcome file's check, the board's watcher and the card all share one vocabulary.
import type { CiRun } from "../../plugins/contracts/code-host.ts";

/** A fleet job, by the ID the job service gave it. */
export type FleetJobWait = Readonly<{ kind: "fleetJob"; id: string }>;
/** A workflow run, by its repository (`owner/name`) and run ID. */
export type CiRunWait = Readonly<{ kind: "ciRun"; repository: string; runId: number }>;
/** A pull request, by its address, until it has merged or until a review has landed on its current head. */
export type PullRequestWait = Readonly<{ kind: "pullRequest"; url: string; until: "merged" | "reviewed" }>;
/** A ticket, by its key, until the tracker has it done. */
export type TicketWait = Readonly<{ kind: "ticket"; key: string; until: "done" }>;

/** Something only the person's own session can do (run a command on their machine, read the board): the exact ask, and the session answers it through the board's API (A11-275). */
export type SessionWait = Readonly<{ kind: "session"; ask: string; escalation?: string }>;

/** One event a worker declared it waits on. */
export type Wait = FleetJobWait | CiRunWait | PullRequestWait | TicketWait | SessionWait;

/** Why the board woke a worker: what it waited on finished, one of it failed, or the wait passed its deadline (`on` says what was still pending then, when the wait was declared). */
export type Woke = Readonly<{ at: number; why: "finished" | "failed" | "late"; on?: string }>;

/** How much of a job's or a run's work is done: pages of a fleet job, jobs of a CI run. */
export type Progress = Readonly<{ done: number; total: number }>;

/** What the job service says of a fleet job. `estimatedFinish` is epoch milliseconds; `reason` is why it failed or was cancelled, and `results` where its results are. */
export type JobFacts = Readonly<{ state: string; reason: string | null; results: string | null; progress: Progress | null; estimatedFinish: number | null }>;

/** What the code host says of a pull request: its state, and the review on its current head (only read for a `reviewed` wait on an open one). */
export type PullFacts = Readonly<{ state: "OPEN" | "MERGED" | "CLOSED"; review: "APPROVED" | "CHANGES_REQUESTED" | null }>;

/** Where an item that could be read stands: not yet over, over well, or over badly. */
export type Settled = "pending" | "finished" | "failed";

/**
 * One item as the board last read it. An item that could not be read (the read said nothing, threw or timed out) is `unreadable`: it is neither finished nor failed, so a flaky read never wakes a worker with a
 * false alarm, and the card says why it could not be read.
 */
export type Reading =
  | Readonly<{ wait: Wait; status: "unreadable"; why: string }>
  | Readonly<{ wait: FleetJobWait; status: Settled; job: JobFacts }>
  | Readonly<{ wait: CiRunWait; status: Settled; run: CiRun }>
  | Readonly<{ wait: PullRequestWait; status: Settled; pull: PullFacts }>
  | Readonly<{ wait: TicketWait; status: Settled; stateType: string }>
  | Readonly<{ wait: SessionWait; status: "pending" | "finished"; result: string | null }>;

/** An item's identity, the same for the same event however it was spelt: what a reading is remembered by, and what a repeated declaration is compared on. PURE. */
export function waitKey(wait: Wait): string {
  switch (wait.kind) {
    case "fleetJob": return `fleetJob:${wait.id}`;
    case "ciRun": return `ciRun:${wait.repository}#${wait.runId}`;
    case "pullRequest": return `pullRequest:${wait.url}:${wait.until}`;
    case "ticket": return `ticket:${wait.key}:${wait.until}`;
    case "session": return `${wait.kind}:${wait.ask}`;
  }
}

/** The longest ask a card or a prompt quotes. */
const ASK_CHARS = 80;

/** How a failed ticket wait names what the tracker did to the ticket: "marked a duplicate" for a duplicate (A11-497), else "canceled". PURE. */
export const failedWord = (stateType: string): string => (stateType === "duplicate" ? "marked a duplicate" : "canceled");

/** Text on one line: every run of white space, a new line among it, becomes one space. The wake prompt is typed into a pane, where a new line submits it early. PURE. */
export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** An ask as the card and the wake prompt quote it: on one line, cut to {@link ASK_CHARS} characters. PURE. */
export const askCut = (ask: string): string => {
  const line = oneLine(ask);
  return line.length > ASK_CHARS ? `${line.slice(0, ASK_CHARS)}...` : line;
};

/** What an item is, in the words the card and the wake prompt use for it: `fleet job fj-1`, `CI run owner/repo#9`, `pull request <address>`, `ticket A11-1`, `the person's session: <ask>`. PURE. */
export function subjectOf(wait: Wait): string {
  switch (wait.kind) {
    case "fleetJob": return `fleet job ${wait.id}`;
    case "ciRun": return `CI run ${wait.repository}#${wait.runId}`;
    case "pullRequest": return `pull request ${wait.url}`;
    case "ticket": return `ticket ${wait.key}`;
    case "session": return `the person's session: ${askCut(wait.ask)}`;
  }
}

/**
 * What the board told an idle worker of one pull request it waits on or opened (A11-358), by URL: `sig` is the head and the kinds of trouble it was told of (a changes-requested review, red required checks, a conflict), `since` when the board first
 * saw that trouble at that head, and `told` when it delivered the prompt (absent while herdr refuses it). Kept through the worker's newer `working` notes, so a worker that declares its wait again is not told of the same trouble again, and cleared
 * when the pull request is clear of it. A changes-requested review that stands for an hour with the worker idle reads Needs you (`pool-wait-pulls.ts`).
 */
export type FedTrouble = Readonly<{ sig: string; since: number; told?: number; refusal?: string }>;
