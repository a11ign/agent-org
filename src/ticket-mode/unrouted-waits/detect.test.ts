// no-token: none -- pure reads of an in-memory queue
// A11-461: the waits on a person that name no item of the escalation list, and the thirty minutes after which one is the signal `unrouted-human-wait`
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyQueue } from "../queue.ts";
import { firingWaits, unroutedWaits, UNROUTED_WAIT_SIGNAL, WAIT_LIMIT_MS, type WaitCase } from "./detect.ts";
import { verdictNote } from "../board-view/pull-status-and-notes.ts";
import { holderMove } from "../board-view/long-waits.ts";
import { enqueue, type Entry, type Queue, type WorkingNote } from "../queue/queue-entries-and-outcomes.ts";
import { unansweredRuns } from "../session-answers.ts";
import { waitingRunAsks } from "../session-asks.ts";
import type { Ticket } from "../source.ts";
import { attentionItems } from "../../mcp/needs-attention.ts";

const NOW = 1_700_000_000_000;
const MIN = 60_000;
const PULL = "https://github.com/a11ign/agent-org/pull/2090";

const queueOf = (...entries: object[]) => ({ ...emptyQueue(2), entries: entries as unknown as Entry[] });
const only = (entries: object[]): WaitCase[] => unroutedWaits(queueOf(...entries), []);
/** A queued ticket that has waited 35 min on the files of A11-14, which holds `src/a.ts`. */
const waiterOnA11_14 = { ticket: { key: "A11-13" }, phase: "queued", paths: ["agent-org:src/a.ts"], waitSince: { on: "A11-14", since: NOW - 35 * MIN } };

test("A11-461: the signal has one name, `unrouted-human-wait`, and fires after more than thirty minutes", () => {
  assert.equal(UNROUTED_WAIT_SIGNAL, "unrouted-human-wait");
  assert.equal(WAIT_LIMIT_MS, 30 * MIN);
});

test("A11-461: a reviewer surfaced as \"verdict not posted\" is a wait, naming the run and the reason the board recorded", () => {
  const cases = only([{ ticket: { key: "A11-10" }, phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "agent-org", url: PULL }] }, verdictNotPosted: "verdict not posted: the reviewer ended without writing a verdict file" }]);
  assert.deepEqual(cases, [{ kind: "verdict-not-posted", id: "verdict-not-posted:A11-10", ticket: "A11-10", what: "the reviewer of A11-10's pull request", why: "verdict not posted: the reviewer ended without writing a verdict file", since: null }]);
});

test("A11-485: a \"verdict not posted\" run whose head has a retry scheduled is not firing while the pool can still move it on, and fires once that retry is overdue by the limit", () => {
  const line = "verdict not posted: the reviewer ended without writing a verdict file; the pool starts a fresh reviewer for it at 22:33 UTC";
  const run = (retryAt: number) => ({ ticket: { key: "A11-10" }, phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "agent-org", url: PULL }] }, verdictNotPosted: line, verdictRetryAt: retryAt });
  const longAgo = { "verdict-not-posted:A11-10": NOW - 120 * MIN };
  assert.deepEqual(firingWaits(only([run(NOW + 15 * MIN)]), longAgo, NOW), [], "a retry still to come: the pool moves it on, however long the case has been seen");
  assert.deepEqual(firingWaits(only([run(NOW - 10 * MIN)]), longAgo, NOW), [], "a retry due ten minutes ago is the next look's to start");
  assert.deepEqual(firingWaits(only([run(NOW - 31 * MIN)]), longAgo, NOW).map(({ id, since }) => [id, since]), [["verdict-not-posted:A11-10", NOW - 31 * MIN]], "a retry the pool has not made in thirty minutes is a wait nothing moves on");
});

test("A11-488: a \"verdict not posted\" run whose pull requests have all merged or closed owes no verdict: neither the signal nor the card says it, while one still open keeps it", () => {
  // As the board held A11-430, A11-452, A11-455 and A11-463 on 2026-12-05: the line a board from before A11-485 recorded, kept after the pull request merged, since the pool watches no run with nothing open.
  const line = "verdict not posted: the reviewer ended without writing a verdict file";
  const OTHER = "https://github.com/a11ign/agent-org/pull/2091";
  const run = (pullStates: Record<string, string>) => ({ ticket: { key: "A11-10" }, phase: "finished", outcome: { kind: "reviewed", prs: [{ repo: "agent-org", url: PULL }, { repo: "agent-org", url: OTHER }] }, pullStates, verdictNotPosted: line });
  const seenLongAgo = { "verdict-not-posted:A11-10": NOW - 180 * MIN };
  const fired = (pullStates: Record<string, string>) => firingWaits(only([run(pullStates)]), seenLongAgo, NOW).map(({ id }) => id);
  assert.deepEqual(fired({ [PULL]: "merged", [OTHER]: "closed" }), [], "every pull request merged or closed: nothing is waited on");
  assert.equal(verdictNote(run({ [PULL]: "merged", [OTHER]: "closed" }) as unknown as Entry), null, "and the card says nothing of it");
  assert.deepEqual(fired({ [PULL]: "merged", [OTHER]: "open" }), ["verdict-not-posted:A11-10"], "one still open is still owed its verdict");
  assert.equal(verdictNote(run({ [PULL]: "merged" }) as unknown as Entry), line, "as is one the board has not read as merged or closed");
});

test("A11-461: a run working with a wait on the person's session is a wait from the time its worker declared it", () => {
  const run = { key: "A11-11", keys: ["A11-11"], url: "https://linear.app/x/A11-11", pullRequests: [], ask: "run pnpm test on the host and read the result", at: NOW - 40 * MIN };
  const cases = unroutedWaits(queueOf(), [run]);
  assert.deepEqual(cases, [{ kind: "session-wait", id: "session-wait:A11-11", ticket: "A11-11", what: "A11-11 waits on the person's session", why: run.ask, since: NOW - 40 * MIN }]);
});

/** What the sweep fires for `queue`, whose asks nobody has answered, read as the board reads them (`board.ts`). */
function firedFor(queue: Queue): string[] {
  return firingWaits(unroutedWaits(queue, unansweredRuns(queue, { answers: [] })), {}, NOW).map(({ id }) => id);
}

/** A queue holding the run A11-508, working since 12:08:25 on a wait on the person's session that names `escalation` (none when undefined), as the board held it on 2026-12-05. */
function waitingOnSession(escalation: string | undefined): Queue {
  const ticket = { key: "A11-508", title: "A11-508", description: "", url: "https://linear.app/a11ign/issue/A11-508", branch: "a11-508", status: "In Progress", statusOrder: 0, team: "A11", project: null, priority: 0 } as Ticket;
  const queued = enqueue(emptyQueue(2), [ticket], { model: "sonnet", effort: "high" }, 0, null);
  const ask = "On the agents host run `crontab -l` and quote it; a pass lists no hourly chairman script";
  const note: WorkingNote = { reason: "needs the host's crontab", at: NOW - 41 * MIN, until: NOW + 24 * 60 * MIN, waits: [{ kind: "session", ask, ...(escalation === undefined ? {} : { escalation }) }] };
  return { ...queued, entries: queued.entries.map((entry) => ({ ...entry, working: note })) };
}

test("A11-520: a session wait that names an item of the escalation list, unanswered for 41 minutes, is routed: the signal does not fire, and the session's queue and needs_attention still list it", () => {
  const queue = waitingOnSession("access");
  assert.deepEqual(firedFor(queue), [], "the ask names `access`: it is routed to the person's session");
  const asks = waitingRunAsks(queue, { answers: [] });
  assert.deepEqual(asks.map(({ key, sentAt }) => [key, sentAt]), [["A11-508", NOW - 41 * MIN]], "GET /api/session-asks still lists it");
  const items = attentionItems({ asks, queue: emptyQueue(2), health: null }, NOW);
  assert.deepEqual(items.map(({ kind, key }) => [kind, key]), [["session-ask", "A11-508"]], "and needs_attention still lists it");
});

test("A11-520: a session wait that names no item, unanswered for 41 minutes, still fires the signal", () => {
  assert.deepEqual(firedFor(waitingOnSession(undefined)), ["session-wait:A11-508"]);
});

test("A11-520: a session wait that names an id not on the list, unanswered for 41 minutes, still fires the signal", () => {
  assert.deepEqual(firedFor(waitingOnSession("frobnicate")), ["session-wait:A11-508"]);
});

test("A11-461: an approved pull request with green checks, not in the merge queue, is a wait from the head's own stamp, stacked or not", () => {
  const entry = { ticket: { key: "A11-12" }, phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "agent-org", url: PULL }] }, pullStates: { [PULL]: "open" },
    pullHeads: { [PULL]: { head: "a".repeat(40), approved: true, review: "approved", unmergedSince: NOW - 50 * MIN } } };
  const [found] = only([entry]);
  assert.deepEqual([found?.kind, found?.id, found?.since, found?.why], ["approved-unqueued", `approved-unqueued:${PULL}`, NOW - 50 * MIN, "it is not in the merge queue, and no auto-merge puts it there"]);
});

test("A11-461: an approved pull request that is armed and about to be queued is no wait, and neither is one that merged", () => {
  const head = { head: "a".repeat(40), approved: true, review: "approved", unmergedSince: NOW - 50 * MIN };
  const base = { ticket: { key: "A11-12" }, phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "agent-org", url: PULL }] } };
  const armed = { ...base, pullStates: { [PULL]: "open" }, pullHeads: { [PULL]: { ...head, notMerging: "auto-merge is on, but it is not in the merge queue" } } };
  const merged = { ...base, pullStates: { [PULL]: "merged" }, pullHeads: { [PULL]: head } };
  assert.deepEqual(only([armed, merged]), []);
});

test("A11-461: a queued ticket held for the files of a run that has no pushed branch and cannot move is a wait from when it began; one held by a run that pushed is not", () => {
  const stuck = { ticket: { key: "A11-14" }, phase: "running", waiting: true, paths: ["agent-org:src/a.ts"] };
  assert.deepEqual(only([waiterOnA11_14, stuck]).map(({ kind, id, since, why }) => [kind, id, since, why]),
    [["held-by-unpushed-run", "held-by-unpushed-run:A11-13:A11-14", NOW - 35 * MIN, "A11-14's run holds the files and has no pushed branch: A11-14 is Needs you, so it cannot move by itself"]]);
  const pushed = { ...stuck, pushed: { repo: "agent-org", head: "b".repeat(40) } };
  assert.deepEqual(only([waiterOnA11_14, pushed]), []);
});

test("A11-486: a queued ticket held for 35 min by the files of an In progress run with no pushed branch is no wait: the holder's worker owns it", () => {
  const waiter = { ticket: { key: "A11-484" }, phase: "queued", paths: ["agent-org:src/a.ts"], waitSince: { on: "A11-482", since: NOW - 35 * MIN } };
  const running = { ticket: { key: "A11-482" }, phase: "running", paths: ["agent-org:src/a.ts"] };
  const cases = only([waiter, running]);
  assert.deepEqual(cases, []);
  assert.deepEqual(firingWaits(cases, {}, NOW), [], "the signal does not fire for it");
});

test("A11-510: a queued ticket held 35 min by the files of a run with no pushed branch that is Waiting on background work it declared is no wait: the pool wakes its worker", () => {
  // As the board held A11-508, A11-497, A11-498 and A11-501 behind A11-491 on 2026-12-05.
  const parked = { ticket: { key: "A11-14" }, phase: "running", working: { kind: "working", reason: "comparing test files", waiting: true, waitingOn: "base-vs-branch test comparison", at: NOW - 40 * MIN, until: NOW + 30 * MIN }, paths: ["agent-org:src/a.ts"] };
  const cases = only([waiterOnA11_14, parked]);
  assert.deepEqual(cases, []);
  assert.deepEqual(firingWaits(cases, {}, NOW), [], "the signal does not fire for it");
});

test("A11-516: A11-503 queued more than thirty minutes behind the files of A11-501, whose run has no pushed branch and waits on background work it declared, does not fire on a board that runs A11-510's fix", () => {
  // As the board held A11-503 behind A11-501 on 2026-12-05 from 11:04:48 UTC, read at 11:40 with A11-501's wait until 14:30.
  const at = Date.parse("2026-12-05T11:40:00Z");
  const a11_503 = { ticket: { key: "A11-503" }, phase: "queued", paths: ["agent-org:src/a.ts"], waitSince: { on: "A11-501", since: Date.parse("2026-12-05T11:04:48Z") } };
  const a11_501 = { ticket: { key: "A11-501" }, phase: "running", paths: ["agent-org:src/a.ts"],
    working: { kind: "working", reason: "npm run check:changed is running", waiting: true, waitingOn: "check:changed background shell", at: Date.parse("2026-12-05T11:10:00Z"), until: Date.parse("2026-12-05T14:30:00Z") } };
  const cases = only([a11_503, a11_501]);
  assert.deepEqual(cases, []);
  assert.deepEqual(firingWaits(cases, {}, at), [], "the signal does not fire for A11-503");
});

test("A11-510: a queued ticket held 35 min by the files of a run with no pushed branch that is Waiting for its Claude allowance is no wait: it resumes at the reset", () => {
  const out = { ticket: { key: "A11-14" }, phase: "running", allowance: { text: "You've hit your limit", until: NOW + 60 * MIN, since: NOW - 40 * MIN }, paths: ["agent-org:src/a.ts"] };
  assert.deepEqual(firingWaits(only([waiterOnA11_14, out]), {}, NOW), []);
});

test("A11-510: a queued ticket held 35 min by the files of a run with no pushed branch that is Waiting on another ticket is still a wait, naming that ticket", () => {
  const behind = { ticket: { key: "A11-14" }, phase: "running", working: { kind: "working", reason: "r", waiting: true, waits: [{ kind: "ticket", key: "A11-9" }] }, paths: ["agent-org:src/a.ts"] };
  assert.deepEqual(firingWaits(only([waiterOnA11_14, behind]), {}, NOW).map(({ id, why }) => [id, why]),
    [["held-by-unpushed-run:A11-13:A11-14", "A11-14's run holds the files and has no pushed branch: A11-14 is Waiting on A11-9, so it cannot move by itself"]]);
  const marked = { ticket: { key: "A11-14" }, phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "agent-org", url: PULL }] }, pullStates: { [PULL]: "open" }, paths: ["agent-org:src/a.ts"],
    waitingOnTicket: { key: "A11-9", reason: "its pull request changes the same module", since: NOW - 40 * MIN } };
  assert.deepEqual(firingWaits(only([waiterOnA11_14, marked]), {}, NOW).map(({ why }) => why),
    ["A11-14's run holds the files and has no pushed branch: A11-14 is Waiting on A11-9, so it cannot move by itself"], "and so is one the planner marked as waiting on that ticket");
});

/** A11-493, queued 41 min on the files of A11-508, whose run has no pushed branch and is `holder`, as the board held them on 2026-12-05 from 12:11:44 UTC. */
function heldBehindA11_508(holder: object): Queue {
  const waiter = { ticket: { key: "A11-493", url: "https://linear.app/a11ign/issue/A11-493" }, phase: "queued", paths: ["agent-org:src/a.ts"], waitSince: { on: "A11-508", since: NOW - 41 * MIN } };
  return queueOf(waiter, { ticket: { key: "A11-508", url: "https://linear.app/a11ign/issue/A11-508" }, paths: ["agent-org:src/a.ts"], ...holder });
}

/** A11-508 working on a wait on the person's session that names `escalation` (none when undefined), declared 41 minutes ago with `until` a day ahead. */
const onSessionAsk = (escalation: string | undefined): object => ({ phase: "running", working: { kind: "working", reason: "needs the host's crontab", waiting: true, at: NOW - 41 * MIN, until: NOW + 24 * 60 * MIN,
  waits: [{ kind: "session", ask: "On the agents host run `crontab -l` and quote it", ...(escalation === undefined ? {} : { escalation }) }] } });

/**
 * A11-508 as a Needs-you card for a stop that names `escalation` (none when undefined), finished 41 minutes ago: a round on its open pull request whose branch the board has not read pushed, so it still holds its files.
 */
const onNeedsYou = (escalation: string | undefined): object => ({ phase: "finished", finishedAt: NOW - 41 * MIN, review: [{ repo: "agent-org", url: PULL }], pullStates: { [PULL]: "open" },
  outcome: { kind: "needs-human", reason: "the crontab is the chairman's", ...(escalation === undefined ? {} : { escalation }) } });

const HELD = "held-by-unpushed-run:A11-493:A11-508";

test("A11-521: a queued ticket held 41 min on the files of a run with no pushed branch that waits on the person's session with an ask naming `access` is no wait, and the session's queue still lists the ask", () => {
  const queue = heldBehindA11_508(onSessionAsk("access"));
  assert.deepEqual(firedFor(queue), [], "the holder's ask is routed, and it owns the ticket queued behind it");
  assert.deepEqual(waitingRunAsks(queue, { answers: [] }).map(({ key, sentAt }) => [key, sentAt]), [["A11-508", NOW - 41 * MIN]], "GET /api/session-asks still lists the ask");
});

test("A11-521: a queued ticket held 41 min on the files of a run with no pushed branch whose Needs-you stop names an item of the list is no wait", () => {
  assert.deepEqual(firedFor(heldBehindA11_508(onNeedsYou("access"))), []);
});

test("A11-521: a queued ticket held 41 min on the files of a run with no pushed branch whose session ask names no item, or an id not on the list, is still a wait", () => {
  assert.deepEqual([undefined, "frobnicate"].map((escalation) => firedFor(heldBehindA11_508(onSessionAsk(escalation))).includes(HELD)), [true, true]);
});

test("A11-521: a queued ticket held 41 min on the files of a run with no pushed branch whose Needs-you stop names no item, or an id not on the list, is still a wait", () => {
  assert.deepEqual([undefined, "frobnicate"].map((escalation) => firedFor(heldBehindA11_508(onNeedsYou(escalation))).includes(HELD)), [true, true]);
});

test("A11-521: an earlier Needs-you stop that names an item does not route a holder whose current run waits on another ticket: the run the long-wait list reads is the one that counts", () => {
  const earlier = { ticket: { key: "A11-508" }, paths: ["agent-org:src/a.ts"], ...onNeedsYou("access") };
  const behind = { phase: "running", working: { kind: "working", reason: "r", waiting: true, waits: [{ kind: "ticket", key: "A11-9" }] } };
  const queue = heldBehindA11_508(behind);
  assert.deepEqual(firedFor({ ...queue, entries: [queue.entries[0], earlier as unknown as Entry, queue.entries[1]] }), [HELD]);
});

test("A11-521: the holder whose wait is routed still cannot move by itself, as the long-wait list and `doctor` read it", () => {
  assert.deepEqual(holderMove("A11-508", heldBehindA11_508(onSessionAsk("access")).entries), { moves: false, words: "A11-508 is Waiting on the person's session, so it cannot move by itself" });
  assert.deepEqual(holderMove("A11-508", heldBehindA11_508(onNeedsYou("access")).entries), { moves: false, words: "A11-508 is Needs you, so it cannot move by itself" });
});

test("A11-461: a Needs-you card whose stop names no escalation item is a wait; one that names an item is routed and is not", () => {
  const stop = { ticket: { key: "A11-15" }, phase: "finished", finishedAt: NOW - 90 * MIN, outcome: { kind: "needs-human", reason: "which of the two should I take?" } };
  assert.deepEqual(only([stop]).map(({ kind, since, why }) => [kind, since, why]), [["needs-you-off-list", NOW - 90 * MIN, "which of the two should I take?"]]);
  assert.deepEqual(only([{ ...stop, outcome: { ...stop.outcome, escalation: "outward" } }]), [], "a stop that names `outward` is on the list");
  assert.equal(only([{ ...stop, outcome: { ...stop.outcome, escalation: "a-made-up-item" } }]).length, 1, "an id that is not on the list names none");
});

test("A11-461: a case fires only after MORE than thirty minutes, from its own start or else the sweep's first sight of it", () => {
  const own: WaitCase = { kind: "session-wait", id: "own", ticket: "A", what: "a", why: "b", since: NOW - 30 * MIN };
  const sight: WaitCase = { kind: "verdict-not-posted", id: "sight", ticket: "B", what: "a", why: "b", since: null };
  assert.deepEqual(firingWaits([own, sight], { sight: NOW - 31 * MIN }, NOW).map(({ id }) => id), ["sight"], "exactly thirty minutes does not fire; 31 does");
  assert.deepEqual(firingWaits([own], {}, NOW + 1).map(({ id, since }) => [id, since]), [["own", NOW - 30 * MIN]]);
  assert.deepEqual(firingWaits([sight], {}, NOW), [], "a case the sweep has never seen is too new to count");
});
