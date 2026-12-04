// @ts-check
// module: the board's real cases, as `agent-org mcp`'s tests read them (A11-467) -- list-view runs and session asks shaped from the records
//
// A11-256 waited 14 hours on a session ask only `GET /api/session-asks` showed. A11-231 crashed on the network and sat two days with A11-232 queued behind it. #2017 sat approved and green but BLOCKED behind a
// cancelled `gate` run, which the board had stopped rerunning after three tries (A11-403). Each is the run as the list view sends it, with the fields the board's own functions read.
import type { ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import type { HealthRead, QueueRead } from "./board-reads.ts";
import type { SessionAsk } from "../ticket-mode/session-asks.ts";

export const NOW = Date.UTC(2026, 11, 4, 18, 0, 0);
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

const ticketOf = (key: string, title = `the ticket ${key}`) => ({ key, title, url: `https://linear.app/a11ign/issue/${key}/x`, branch: `admin/${key.toLowerCase()}-x` });

/** A11-256's ask: the run declared a wait on the person's session 14 hours ago. */
export const A11_256_ASK: SessionAsk = {
  kind: "waiting-run", key: "A11-256", url: "https://linear.app/a11ign/issue/A11-256/x", pullRequests: ["https://github.com/a11ign/agent-org/pull/1901"],
  ask: "Run `agent-org doctor` on the chairman's Mac; a pass prints no FAIL line", sentAt: NOW - 14 * HOUR, answer: "/api/session-asks/A11-256/answer",
};

/** A11-256's run, waiting on that ask. */
export const A11_256: ViewEntry = {
  ticket: ticketOf("A11-256"), phase: "running", startedAt: NOW - 15 * HOUR,
  working: { reason: "waits on the session", at: NOW - 14 * HOUR, waiting: true, waits: [{ kind: "session" }] },
};

/** A11-231: crashed on the network, its ticket still in progress, no retry scheduled. */
export const A11_231: ViewEntry = {
  ticket: ticketOf("A11-231"), phase: "finished", trackerState: "started", startedAt: NOW - 50 * HOUR, finishedAt: NOW - 48 * HOUR,
  outcome: { kind: "crashed", reason: "fetch failed: ECONNRESET" },
};

/** A11-232: queued behind A11-231. */
export const A11_232: ViewEntry = {
  ticket: ticketOf("A11-232"), phase: "queued", queuedAt: NOW - 47 * HOUR, trackerState: "unstarted",
  blockers: [{ key: "A11-231", state: "started", status: "In Progress" }],
};

export const PR_2017 = "https://github.com/a11ign/agent-org/pull/2017";
export const GATE_NOTE = "a11ign/agent-org #2017 is blocked behind a cancelled run of gate at 2f3f57e1: cancelled 3 times, the board has stopped rerunning it; a new push or a rerun clears it";

/** The run of #2017: approved and green at its head, out of the merge queue for 3 hours, held by the cancelled gate run the board stopped rerunning. */
export const PR_2017_RUN: ViewEntry = {
  ticket: ticketOf("A11-390"), phase: "finished", trackerState: "started", finishedAt: NOW - 4 * HOUR,
  outcome: { kind: "ready-pr", prs: [{ repo: "agent-org", url: PR_2017 }] }, pullStates: { [PR_2017]: "open" },
  pullHeads: { [PR_2017]: { head: "2f3f57e1c0ffee00", approved: true, review: "approved", red: [], pending: [], mergeable: true, unmergedSince: NOW - 3 * HOUR } },
  cancelledRerunStopped: { [PR_2017]: { head: "2f3f57e1c0ffee00", note: GATE_NOTE } },
};

/** A queue of `entries`, unpaused, with two slots. */
export const queueOf = (entries: readonly ViewEntry[], extra: Partial<QueueRead> = {}): QueueRead => ({ entries, max: 2, paused: false, update: { version: "v0.360.0" }, ...extra });

/** The health route's answer with the run figures given and the rest quiet. */
export function healthOf(runs: Partial<NonNullable<NonNullable<HealthRead["figures"]>["runs"]>> = {}, extra: Readonly<{ held?: readonly Readonly<{ key: string; reason: string }>[]; restarts?: number }> = {}): HealthRead {
  const call = { calls: 40, failures: 2, failuresPer100: 5 };
  return {
    figures: {
      at: NOW, uptimeMs: 10 * HOUR, loop: { lastMinute: { p50Ms: 1, p99Ms: 5 }, lastHour: { p50Ms: 1, p99Ms: 9 } }, syncHolds: { lastHour: 3, holdMs: 200 },
      calls: { linear: call, github: call, herdr: call } as never, outsideCalls: { calls: 120, failures: 6, failuresPer100: 5 },
      runs: { sinceLastStartMs: 5 * MINUTE, startable: 0, freeSlots: 1, starting: 0, oldestStartingMs: null, holding: null, ...runs },
      fill: { sinceLastCompletedMs: 1000, lastEarlyReturn: null, held: extra.held ?? [] },
    },
    watchdog: { restartsLastHour: extra.restarts ?? 0, restartsLastDay: 0, restartsTotal: 0, last: null },
  };
}

/** The real cases together: the board as it stood with all three open. */
export const REAL_CASES: readonly ViewEntry[] = [A11_256, A11_231, A11_232, PR_2017_RUN];
