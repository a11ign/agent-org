import type { RunEvent } from "../../../src/ticket-mode/queue/run-log.ts";
import { detailStand, RUNS_OF, STATES, type RunFields, type State } from "../../test/run-detail/run-detail-stand.ts";
import { pageFor, screen, textOf, within } from "./run-detail-harness.tsx";
import { timelineOf } from "./run-timeline-model.ts";
import type { RunEntry } from "../runs/runs-model.ts";

const MINUTE = 60_000;
const NOW = 1_000 * MINUTE;
const PULL = "https://github.com/a11ign/lab/pull/150";

const entry = (more: Record<string, unknown> = {}): RunEntry =>
  ({ ticket: { key: "A11-1", title: "t", url: "" }, phase: "running", model: "sonnet", effort: "high", queuedAt: NOW - 60 * MINUTE, ...more }) as unknown as RunEntry;
const rowsOf = (events: readonly RunEvent[], more: Record<string, unknown> = {}) => timelineOf(entry(more), events, NOW);

describe("the Timeline's rows", () => {
  it("are newest first, each worded from its own event", () => {
    const rows = rowsOf([
      { at: NOW - 50 * MINUTE, kind: "queued", model: "sonnet", effort: "high", planFirst: true },
      { at: NOW - 40 * MINUTE, kind: "planned", link: null },
      { at: NOW - 30 * MINUTE, kind: "started", model: "opus", effort: "max", instance: "agents" },
      { at: NOW - 25 * MINUTE, kind: "pr-opened", url: PULL },
      { at: NOW - 20 * MINUTE, kind: "verdict", url: PULL, head: "1f6009d3a5c0", review: "approved" },
      { at: NOW - 10 * MINUTE, kind: "finished", outcome: "reviewed" },
    ], { phase: "finished", startedAt: NOW - 30 * MINUTE });
    expect(rows.map(({ text, when, tone }) => [text, when, tone])).toEqual([
      ["Run finished", "after 20m", "grey"],
      ["Approved at 1f6009d", "a11ign/lab #150 · 20 min ago", "green"],
      ["Pull request opened", "a11ign/lab #150 · 25 min ago", "violet"],
      ["Started", "30 min ago · opus/max", "grey"],
      ["Plan written", "40 min ago", "grey"],
      ["Queued", "50 min ago · sonnet/high, plan first", "grey"],
    ]);
  });

  it("word a run the board queued to fill an idle slot as that, and a run a person queued as Queued (A11-559)", () => {
    const rows = rowsOf([
      { at: NOW - 50 * MINUTE, kind: "queued", model: "sonnet", effort: "high", planFirst: false, by: "board", reason: "idle-fill" },
      { at: NOW - 40 * MINUTE, kind: "queued", model: "opus", effort: "high", planFirst: false },
    ], { phase: "queued" });
    expect(rows.map(({ text, when }) => [text, when])).toEqual([["Queued", "40 min ago · opus/high"], ["Queued by the board to fill an idle slot", "50 min ago · sonnet/high"]]);
  });

  it("word every other kind of event, and a failed run in red", () => {
    const rows = rowsOf([
      { at: NOW - 9 * MINUTE, kind: "round", cause: "checks", reason: "lint is red" },
      { at: NOW - 8 * MINUTE, kind: "verdict", url: PULL, head: "abcdef0123", review: "changes-requested" },
      { at: NOW - 7 * MINUTE, kind: "needs-you", reason: "Overwrite?" },
      { at: NOW - 6 * MINUTE, kind: "answered", by: "respond" },
      { at: NOW - 5 * MINUTE, kind: "published", link: null },
      { at: NOW - 4 * MINUTE, kind: "merged", url: PULL },
      { at: NOW - 3 * MINUTE, kind: "requeued", why: "next-step" },
      { at: NOW - 2 * MINUTE, kind: "dismissed" },
      { at: NOW - 1 * MINUTE, kind: "removed" },
      { at: NOW - 30_000, kind: "finished", outcome: "crashed", reason: "out of memory" },
    ], { phase: "finished" });
    expect(rows.map(({ text, when, tone }) => [text, when, tone])).toEqual([
      ["Run failed", "just now", "red"],
      ["Removed", "1 min ago", "grey"],
      ["Dismissed", "2 min ago", "grey"],
      ["Queued again", "3 min ago · the next plan step", "grey"],
      ["Pull request merged", "a11ign/lab #150 · 4 min ago", "violet"],
      ["Published", "5 min ago", "violet"],
      ["Answered", "6 min ago · Respond", "grey"],
      ["Waiting on a person", "7 min ago", "amber"],
      ["Changes requested at abcdef0", "a11ign/lab #150 · 8 min ago", "amber"],
      ["Fixing red checks", "9 min ago · lint is red", "amber"],
    ]);
  });

  it("show the newest Started of a run still going in amber, and say a rebuilt event is from the run's times", () => {
    const going = timelineOf(entry({ startedAt: NOW - 52 * MINUTE }), [], NOW);
    expect(going.map(({ text, tone }) => [text, tone])).toEqual([["Started", "amber"], ["Queued", "grey"]]);
    expect(going[0]?.when).toContain("from the run's times");
    expect(timelineOf(entry({ startedAt: NOW - 52 * MINUTE, planned: true }), [], NOW)[0]?.when).toBe("52 min ago · sonnet/high, unattended plan · from the run's times");
  });

  it("end a run that asked a person in the Handed back board's words, in amber", () => {
    const rows = rowsOf([{ at: NOW - 3 * MINUTE, kind: "started", model: "sonnet", effort: "high", instance: null }, { at: NOW - 30_000, kind: "finished", outcome: "needs-human", reason: "which plan?" }], { phase: "finished" });
    expect(rows[0]).toEqual({ text: "Handed back to a person", when: "just now", tone: "amber" });
  });

  it("end a canceled ticket's run in the Cancelled board's words, and draw nothing for a run with no event", () => {
    const events: RunEvent[] = [{ at: NOW - 3 * MINUTE, kind: "started", model: "sonnet", effort: "high", instance: null }, { at: NOW - 30_000, kind: "finished", outcome: "stopped" }];
    expect(rowsOf(events, { phase: "finished", trackerState: "canceled" })[0]?.text).toBe("Ticket canceled in the tracker");
    expect(rowsOf(events, { phase: "finished" })[0]?.text).toBe("Run finished");
    expect(timelineOf({ ticket: { key: "A11-1" }, phase: "running" } as unknown as RunEntry, [], NOW)).toEqual([]);
  });
});

/** The words of each board's Timeline, newest first: the first and the last row. */
const BOARD_ROWS: Readonly<Record<Exclude<State, "loading" | "missing">, readonly [string, string]>> = {
  running: ["Started", "Started"], queued: ["Queued", "Queued"], blocked: ["Queued", "Queued"], needs: ["Waiting on a person", "Started"], handback: ["Handed back to a person", "Started"],
  awaiting: ["Pull request opened", "Started"], ready: ["Approved at 1f6009d", "Started"], done: ["Pull request merged", "Started"], failed: ["Run failed", "Started"], cancelled: ["Ticket canceled in the tracker", "Started"],
};

describe("the Timeline's round-cap rows", () => {
  it("word what the board did at the round cap (A11-343): the planner's round, its Decision, the wait on a ticket, and the round that follows", () => {
    const rows = rowsOf([
      { at: NOW - 6 * MINUTE, kind: "round", cause: "cap-planner", reason: "capture is red" },
      { at: NOW - 5 * MINUTE, kind: "cap", step: "decided", detail: "answer the comment and say capture is A11-61's" },
      { at: NOW - 4 * MINUTE, kind: "round", cause: "cap-round", reason: "capture is red" },
      { at: NOW - 3 * MINUTE, kind: "cap", step: "waiting", detail: "A11-341: capture stays red until its Auth0 fix merges" },
      { at: NOW - 2 * MINUTE, kind: "cap", step: "resumed", detail: "A11-341 merged its pull request" },
      { at: NOW - 1 * MINUTE, kind: "round", cause: "wait-ended", reason: "A11-341 merged its pull request" },
      { at: NOW - 30_000, kind: "cap", step: "planner", detail: null },
    ]);
    expect(rows.map(({ text, when, tone }) => [text, when, tone])).toEqual([
      ["Sent to the planner at the round cap", "just now", "amber"],
      ["Round after the ticket it waited on merged", "1 min ago · A11-341 merged its pull request", "amber"],
      ["The ticket it waited on merged", "2 min ago · A11-341 merged its pull request", "green"],
      ["Planner marked the run as waiting on a ticket", "3 min ago · A11-341: capture stays red until its Auth0 fix merges", "amber"],
      ["One more round, with the planner's Decision", "4 min ago · capture is red", "amber"],
      ["Planner recorded a Decision", "5 min ago · answer the comment and say capture is A11-61's", "amber"],
      ["Planner deciding at the round cap", "6 min ago · capture is red", "amber"],
    ]);
  });
});

describe("the Timeline's base-merge rows", () => {
  it("word each base-merge step of a pull request the board brings up to date, and the step queued again after its conflict round (A11-286)", () => {
    const rows = rowsOf([
      { at: NOW - 6 * MINUTE, kind: "base-merge", url: PULL, base: "main", step: "merging" },
      { at: NOW - 5 * MINUTE, kind: "base-merge", url: PULL, base: "main", step: "behind" },
      { at: NOW - 4 * MINUTE, kind: "base-merge", url: PULL, base: "main", step: "round" },
      { at: NOW - 3 * MINUTE, kind: "base-merge", url: PULL, base: "main", step: "waiting" },
      { at: NOW - 2 * MINUTE, kind: "base-merge", url: PULL, base: "release/2", step: "capped" },
      { at: NOW - 1 * MINUTE, kind: "requeued", why: "conflict-round" },
      { at: NOW - 30_000, kind: "base-merge", url: PULL, base: null, step: "merging" },
    ], { phase: "queued" });
    expect(rows.map(({ text, when, tone }) => [text, when, tone])).toEqual([
      ["a11ign/lab #150 conflicts with its base: merging its base in", "just now", "violet"],
      ["Queued again", "1 min ago · after its conflict round", "grey"],
      ["a11ign/lab #150 conflicts with release/2: the board's rounds are used up; Respond to review starts another", "2 min ago", "amber"],
      ["a11ign/lab #150 conflicts with main: waits for the running worker", "3 min ago", "amber"],
      ["a11ign/lab #150 conflicts with main: conflict round started", "4 min ago", "amber"],
      ["a11ign/lab #150 is behind main: merging main in", "5 min ago", "violet"],
      ["a11ign/lab #150 conflicts with main: merging main in", "6 min ago", "violet"],
    ]);
  });
});

describe("the Timeline's model-change rows", () => {
  it("word a ticket queued again on another model, and say a run under way takes it from its next round (A11-543)", () => {
    const rows = rowsOf([
      { at: NOW - 2 * MINUTE, kind: "requeued", why: "choice", from: { model: "opus", effort: "medium" }, to: { model: "sonnet", effort: "high" } },
      { at: NOW - 1 * MINUTE, kind: "requeued", why: "choice", from: { model: "sonnet", effort: "high" }, to: { model: "opus", effort: "max" }, next: true },
    ], { phase: "running" });
    expect(rows.map(({ text, when, tone }) => [text, when, tone])).toEqual([
      ["Model changed from sonnet/high to opus/max (from its next round)", "1 min ago", "grey"],
      ["Model changed from opus/medium to sonnet/high", "2 min ago", "grey"],
    ]);
  });
});

describe("the Timeline's cancelled-rerun rows", () => {
  it("word the rerun of a cancelled run that blocked an approved, armed pull request, and a rerun the code host refused (A11-342)", () => {
    const rows = rowsOf([
      { at: NOW - 3 * MINUTE, kind: "cancelled-rerun", url: PULL, head: "8b3d0ba9d1b24e3b5828da68e14db3d2540d87f3", checks: ["gate"], refused: "run 40438392613 cannot be rerun" },
      { at: NOW - 30_000, kind: "cancelled-rerun", url: PULL, head: "8b3d0ba9d1b24e3b5828da68e14db3d2540d87f3", checks: ["gate"] },
    ], { phase: "queued" });
    expect(rows.map(({ text, when, tone }) => [text, when, tone])).toEqual([
      ["a11ign/lab #150 is blocked behind a cancelled run of gate at 8b3d0ba9: reran it", "just now", "violet"],
      ["a11ign/lab #150 is blocked behind a cancelled run of gate at 8b3d0ba9: could not rerun it (run 40438392613 cannot be rerun)", "3 min ago", "amber"],
    ]);
  });

  it("word the stop, once the head's third cancelled run was read, in amber (A11-403)", () => {
    const rows = rowsOf([
      { at: NOW - 30_000, kind: "cancelled-rerun", url: PULL, head: "2f3f57e1d1b24e3b5828da68e14db3d2540d87f3", checks: ["gate"], stopped: true },
    ], { phase: "queued" });
    expect(rows.map(({ text, when, tone }) => [text, when, tone])).toEqual([
      ["a11ign/lab #150 is blocked behind a cancelled run of gate at 2f3f57e1: cancelled 3 times, the board has stopped rerunning it; a new push or a rerun clears it", "just now", "amber"],
    ]);
  });
});

describe("the Timeline's tracker-write rows", () => {
  it("word each failed write of the run's result to the tracker, with the error it gave (A11-304)", () => {
    const rows = rowsOf([
      { at: NOW - 3 * MINUTE, kind: "tracker-write", step: "retrying", failures: 1, error: "fetch failed" },
      { at: NOW - 2 * MINUTE, kind: "tracker-write", step: "refused", failures: 2, error: "Linear answered 400: Argument Validation Error" },
      { at: NOW - 1 * MINUTE, kind: "tracker-write", step: "gave-up", failures: 9, error: "fetch failed" },
    ], { phase: "running" });
    expect(rows.map(({ text, when, tone }) => [text, when, tone])).toEqual([
      ["Recording the result in the tracker kept failing", "1 min ago · fetch failed", "red"],
      ["The tracker refused the result", "2 min ago · Linear answered 400: Argument Validation Error", "red"],
      ["Recording the result in the tracker failed, trying again", "3 min ago · fetch failed", "amber"],
    ]);
  });
});

describe("the Timeline's push-check rows", () => {
  it("word the board's own push when a worker handed back on lost push access: that it worked, and git's error when it failed twice (A11-346)", () => {
    const rows = rowsOf([
      { at: NOW - 2 * MINUTE, kind: "push-check", step: "failed", detail: "remote: Permission denied" },
      { at: NOW - 1 * MINUTE, kind: "push-check", step: "passed", detail: "announcement-emulator" },
    ], { phase: "running" });
    expect(rows.map(({ text, when, tone }) => [text, when, tone])).toEqual([
      ["Push access checked by the board: it works", "1 min ago · announcement-emulator", "green"],
      ["Push access checked by the board: the push failed", "2 min ago · remote: Permission denied", "red"],
    ]);
  });
});

describe("the Timeline on Run detail", () => {
  it.each(STATES.filter((state): state is Exclude<State, "loading" | "missing"> => state !== "loading" && state !== "missing"))("%s draws a Timeline of what the board recorded, after the pull requests", async (state) => {
    await pageFor(state);
    const heading = screen.getByRole("heading", { name: "Timeline" });
    const rows = [...within(heading.closest("section") as HTMLElement).getAllByRole("listitem")].map((row) => textOf(row.querySelector(".timeline-text > div")));
    expect([rows[0], rows.at(-1)]).toEqual([...BOARD_ROWS[state]]);
    const headings = [...document.querySelectorAll("h2")].map((each) => textOf(each));
    expect(headings.indexOf("Timeline")).toBeGreaterThan(headings.indexOf("Pull requests"));
    expect(textOf(heading.closest("section"))).not.toContain("from the run's times");
  });

  it("draws the events a run's own times rebuild when the board recorded none, and says so", async () => {
    const run = RUNS_OF.done.runs[0] as RunFields;
    await pageFor("done", detailStand("done", { runs: [run] }));
    const section = screen.getByRole("heading", { name: "Timeline" }).closest("section") as HTMLElement;
    expect(textOf(section)).toContain("from the run's times");
    expect(within(section).getAllByRole("listitem").length).toBeGreaterThan(1);
  });
});
