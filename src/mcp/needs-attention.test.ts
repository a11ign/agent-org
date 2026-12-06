// no-token: none -- pure functions over fixture runs; nothing is run and no network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PullHead, ViewEntry } from "../ticket-mode/board-view/view-types-and-filters.ts";
import { testEach } from "../lib/test-each.ts";
import { A11_231, A11_232, A11_256, A11_256_ASK, GATE_NOTE, healthOf, HOUR, MINUTE, NOW, PR_2017, PR_2017_RUN, queueOf, REAL_CASES } from "./board-cases.test.support.ts";
import { attentionItems, STUCK_MINUTES } from "./needs-attention.ts";
import type { BoardSignal } from "../ticket-mode/board-signals/store.ts";
import { defectSentence } from "../ticket-mode/trust-defect.ts";
import { trustSentence } from "../ticket-mode/safety-prompt.ts";

const quiet = healthOf();

test("A11-256: a session ask the run has waited 14 hours on is listed first, with the tool that answers it", () => {
  const items = attentionItems({ asks: [A11_256_ASK], queue: queueOf([A11_256]), health: quiet }, NOW);
  assert.deepEqual(items, [{ kind: "session-ask", key: "A11-256", reason: `waits on your session: ${A11_256_ASK.ask}`, since: NOW - 14 * HOUR,
    act: "answer_session_ask(key: \"A11-256\", result: \"<what you saw>\") once you have run it" }]);
});

test("A11-231: a crashed run whose ticket is not done is listed with the ticket it holds, A11-232, and retry names it", () => {
  const items = attentionItems({ asks: [], queue: queueOf([A11_231, A11_232]), health: quiet }, NOW);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "crashed");
  assert.equal(items[0].key, "A11-231");
  assert.equal(items[0].reason, "A11-232 waits on A11-231, which crashed; a person retries it");
  assert.equal(items[0].act, "retry(key: \"A11-231\")");
});

test("a crashed run whose ticket is Done, or whose ticket has a run at work again, is not listed", () => {
  const done = { ...A11_231, trackerState: "completed" };
  const rerun: ViewEntry = { ...A11_231, phase: "running", outcome: undefined, finishedAt: undefined };
  assert.deepEqual(attentionItems({ asks: [], queue: queueOf([done, A11_232]), health: quiet }, NOW), []);
  assert.deepEqual(attentionItems({ asks: [], queue: queueOf([A11_231, rerun]), health: quiet }, NOW).filter(({ kind }) => kind === "crashed"), []);
});

test("#2017: an approved, green pull request BLOCKED behind a cancelled gate run is listed in the board's words", () => {
  const items = attentionItems({ asks: [], queue: queueOf([PR_2017_RUN]), health: quiet }, NOW);
  assert.equal(items.length, 1);
  const { kind, key, reason, since } = items[0];
  assert.deepEqual({ kind, key, reason, since }, { kind: "not-merging", key: "A11-390", reason: GATE_NOTE, since: NOW - 3 * HOUR });
  assert.equal(items[0].act, "respond(key: \"A11-390\") to start a round on it");
});

test("a stuck pull request the board has already put to a person (its mergeNote) names no board action", () => {
  const noted: ViewEntry = { ...PR_2017_RUN, mergeNote: "Escalation access: a11ign/agent-org #2017 has been approved for more than 60 minutes and is not merging: a person decides" };
  const [item] = attentionItems({ asks: [], queue: queueOf([noted]), health: quiet }, NOW).filter(({ kind }) => kind === "not-merging");
  assert.match(item.act, /^no board action: Escalation access: .*a person decides$/);
});

test("an approved pull request out of the merge queue is listed only past 20 minutes, and respond acts on it before the hour", () => {
  const at = (minutes: number): ViewEntry => ({ ...PR_2017_RUN, cancelledRerunStopped: undefined,
    pullHeads: { [PR_2017]: { ...PR_2017_RUN.pullHeads![PR_2017], unmergedSince: NOW - minutes * MINUTE, notMerging: "auto-merge is on, but it is not in the merge queue" } } });
  assert.deepEqual(attentionItems({ asks: [], queue: queueOf([at(STUCK_MINUTES - 1)]), health: quiet }, NOW), []);
  const [item] = attentionItems({ asks: [], queue: queueOf([at(STUCK_MINUTES + 5)]), health: quiet }, NOW);
  assert.equal(item.kind, "not-merging");
  assert.equal(item.reason, "Approved, not merging: a11ign/agent-org #2017 at 2f3f57e1, auto-merge is on, but it is not in the merge queue");
  assert.equal(item.act, "respond(key: \"A11-390\") to start a round on it");
});

test("the real cases together come back most urgent first: the session ask, the crash, the stuck merge", () => {
  const items = attentionItems({ asks: [A11_256_ASK], queue: queueOf(REAL_CASES), health: quiet }, NOW);
  assert.deepEqual(items.map(({ kind, key }) => `${kind} ${key}`), ["session-ask A11-256", "crashed A11-231", "not-merging A11-390"]);
});

const NEEDS_YOU: ViewEntry = { ticket: { key: "A11-500", url: "u", branch: "b" }, phase: "finished", trackerState: "started", finishedAt: NOW - 2 * HOUR,
  outcome: { kind: "needs-human", reason: "Which retention period: 30 or 90 days?" } };
const CONFLICT_URL = "https://github.com/a11ign/agent-org/pull/1933";
const CONFLICTING: ViewEntry = { ticket: { key: "A11-501", url: "u", branch: "b" }, phase: "finished", trackerState: "started", finishedAt: NOW - HOUR,
  outcome: { kind: "ready-pr", prs: [{ url: CONFLICT_URL }] }, pullStates: { [CONFLICT_URL]: "open" }, pullHeads: { [CONFLICT_URL]: { head: "aa", approved: false, conflict: { base: "main" } } } };
const RED_URL = "https://github.com/a11ign/agent-org/pull/1950";
const RED: ViewEntry = { ticket: { key: "A11-502", url: "u", branch: "b" }, phase: "finished", trackerState: "started", finishedAt: NOW - HOUR,
  outcome: { kind: "ready-pr", prs: [{ url: RED_URL }] }, pullStates: { [RED_URL]: "open" }, pullHeads: { [RED_URL]: { head: "bb", approved: false, red: ["suite (3)"], pending: [] } } };
const QUEUED: ViewEntry = { ticket: { key: "A11-503", url: "u", branch: "b" }, phase: "queued", queuedAt: NOW - HOUR };

testEach("each other kind is listed with its reason and the tool that acts on it", [
  { name: "a Needs-you card", entries: [NEEDS_YOU], health: quiet, kind: "needs-you", reason: /Which retention period/, act: /retry\(key: "A11-500"\) or respond\(key: "A11-500"\)/ },
  { name: "a pull request that conflicts", entries: [CONFLICTING], health: quiet, kind: "pull-conflict", reason: /^a11ign\/agent-org #1933 conflicts with main$/, act: /^respond\(key: "A11-501"\)$/ },
  { name: "a pull request that is red", entries: [RED], health: quiet, kind: "pull-red", reason: /#1950 is red: suite \(3\)/, act: /^respond\(key: "A11-502"\)$/ },
  { name: "a board that starts nothing it could for 20 minutes", entries: [QUEUED], health: healthOf({ startable: 1, freeSlots: 1, sinceLastStartMs: 45 * MINUTE }), kind: "not-starting",
    reason: /^1 queued run could start and 1 slot is free, but no run has started for 45 min$/, act: /^no board action: the watchdog restarts/ },
  { name: "a paused board with queued runs", entries: [QUEUED], health: healthOf({ sinceLastStartMs: 45 * MINUTE }), paused: true, kind: "not-starting", reason: /paused with 1 queued run$/, act: /^unpause\(\)$/ },
], ({ entries, health, kind, reason, act, paused }) => {
  const items = attentionItems({ asks: [], queue: queueOf(entries, { paused: paused === true }), health }, NOW);
  assert.equal(items.length, 1, JSON.stringify(items));
  assert.equal(items[0].kind, kind);
  assert.match(items[0].reason, reason);
  assert.match(items[0].act, act);
});

testEach("a board that is starting runs, or could not, is not listed as not starting", [
  { name: "a start 10 minutes ago", runs: { startable: 1, freeSlots: 1, sinceLastStartMs: 10 * MINUTE } },
  { name: "nothing startable", runs: { startable: 0, freeSlots: 1, sinceLastStartMs: 45 * MINUTE } },
  { name: "no free slot", runs: { startable: 1, freeSlots: 0, sinceLastStartMs: 45 * MINUTE } },
], ({ runs }) => {
  assert.deepEqual(attentionItems({ asks: [], queue: queueOf([QUEUED]), health: healthOf(runs) }, NOW), []);
});

test("with the health route unread, the not-starting check is skipped and the rest still listed", () => {
  const items = attentionItems({ asks: [A11_256_ASK], queue: queueOf([QUEUED]), health: null }, NOW);
  assert.deepEqual(items.map(({ kind }) => kind), ["session-ask"]);
});

/** The one item `entry` alone is listed as, asserted to be a Needs-you item. */
function needsYouItemOf(entry: ViewEntry) {
  const [item] = attentionItems({ asks: [], queue: queueOf([entry]), health: quiet }, NOW);
  assert.equal(item.kind, "needs-you");
  return item;
}

test("A11-479: a running run that reads Needs you on a dialog names its pane, and points at pane for the text", () => {
  const item = needsYouItemOf({ ticket: { key: "A11-468", url: "u", branch: "b" }, phase: "running", startedAt: NOW - HOUR, workspace: "w8", pane: "w8-1", waiting: true,
    prompt: "Claude Code is asking to trust /home/agent/.local/state/agent-org/tickets/A11-468: answer it in the terminal" });
  assert.match(item.reason, /Claude Code is asking to trust \/home\/agent\/.local\/state\/agent-org\/tickets\/A11-468/);
  assert.match(item.reason, /; pane w8-1 in workspace w8$/);
  assert.equal(item.act, "pane(key: \"A11-468\") shows it; no board action: answer the dialog in the run's terminal");
});

test("A11-479: a finished Needs-you run names no pane, and its act is unchanged", () => {
  const item = needsYouItemOf({ ...NEEDS_YOU, workspace: "w9", pane: "w9-1" });
  assert.doesNotMatch(item.reason, /pane/);
  assert.match(item.act, /^record the person's decision/);
});

test("A11-479: a Needs-you run that holds no workspace is not pointed at pane, which would answer that it has no terminal", () => {
  const item = needsYouItemOf({ ticket: { key: "A11-469", url: "u", branch: "b" }, phase: "starting", startedAt: NOW - HOUR, waiting: true, prompt: "a dialog" });
  assert.doesNotMatch(item.reason, /pane/);
  assert.equal(item.act, "no board action: answer the dialog in the run's terminal");
});

const ARMED_URL = "https://github.com/a11ign/agent-org/pull/2140";
/** A finished run whose one pull request is approved at its head and carries `head`'s readings (A11-481). */
const outOfQueueRun = (head: Partial<PullHead>, over: Partial<ViewEntry> = {}): ViewEntry => ({ ticket: { key: "A11-510", url: "u", branch: "b" }, phase: "finished", trackerState: "started", finishedAt: NOW - 2 * HOUR,
  outcome: { kind: "ready-pr", prs: [{ url: ARMED_URL }] }, pullStates: { [ARMED_URL]: "open" }, pullHeads: { [ARMED_URL]: { head: "c0ffee1234567890", approved: true, review: "approved", red: [], pending: [], ...head } }, ...over });
const notMergingOf = (entry: ViewEntry) => attentionItems({ asks: [], queue: queueOf([entry]), health: quiet }, NOW).filter(({ kind }) => kind === "not-merging");

test("A11-481: an approved pull request armed and BLOCKED on a check that has not passed is listed past 20 minutes, with respond; at exactly 20 it is not", () => {
  const [item, ...rest] = notMergingOf(outOfQueueRun({ pending: ["gate"], armedBlockedSince: NOW - (STUCK_MINUTES + 1) * MINUTE }));
  assert.deepEqual(rest, []);
  assert.deepEqual(item, { kind: "not-merging", key: "A11-510", reason: "a11ign/agent-org #2140 at c0ffee12 is approved and armed, and GitHub reads it BLOCKED: checks not passed: gate",
    since: NOW - (STUCK_MINUTES + 1) * MINUTE, act: "respond(key: \"A11-510\") to start a round on it" });
  assert.deepEqual(notMergingOf(outOfQueueRun({ pending: ["gate"], armedBlockedSince: NOW - STUCK_MINUTES * MINUTE })), [], "exactly 20 minutes is not more");
});

testEach("A11-481: an approved pull request auto-merge is not on for is listed past 20 minutes, green or with a check still running; at exactly 20 it is not", [
  { name: "green", pending: [] },
  { name: "a check still running", pending: ["suite (1)"] },
], ({ pending }) => {
  const [item] = notMergingOf(outOfQueueRun({ pending, unarmedSince: NOW - (STUCK_MINUTES + 1) * MINUTE }));
  assert.equal(item.reason, "a11ign/agent-org #2140 at c0ffee12 is approved and auto-merge is not on for it");
  assert.equal(item.act, "respond(key: \"A11-510\") to start a round on it");
  assert.deepEqual(notMergingOf(outOfQueueRun({ pending, unarmedSince: NOW - STUCK_MINUTES * MINUTE })), []);
});

test("A11-481: a crashed run that holds no queued ticket is listed in its own words, and retry names it", () => {
  const [item] = attentionItems({ asks: [], queue: queueOf([A11_231]), health: quiet }, NOW);
  assert.deepEqual(item, { kind: "crashed", key: "A11-231", reason: "A11-231 crashed: fetch failed: ECONNRESET", since: NOW - 48 * HOUR, act: "retry(key: \"A11-231\")" });
});

test("A11-481: #2017, also stamped armed and BLOCKED, is listed once, in the cancelled gate's words", () => {
  const stamped: ViewEntry = { ...PR_2017_RUN, pullHeads: { [PR_2017]: { ...PR_2017_RUN.pullHeads![PR_2017], armedBlockedSince: NOW - 3 * HOUR } } };
  const items = attentionItems({ asks: [], queue: queueOf([stamped]), health: quiet }, NOW);
  assert.deepEqual(items.map(({ kind, reason }) => ({ kind, reason })), [{ kind: "not-merging", reason: GATE_NOTE }]);
});

test("A11-481: one run's pull request found the old way and another found armed and BLOCKED are one item, each named once, since the earliest stamp", () => {
  const blocked = { head: "c0ffee1234567890", approved: true, review: "approved", red: [], pending: ["gate"], armedBlockedSince: NOW - 5 * HOUR } as const;
  const both: ViewEntry = { ...PR_2017_RUN, outcome: { kind: "ready-pr", prs: [{ url: PR_2017 }, { url: ARMED_URL }] }, pullStates: { [PR_2017]: "open", [ARMED_URL]: "open" },
    pullHeads: { ...PR_2017_RUN.pullHeads, [ARMED_URL]: blocked } };
  const [item] = notMergingOf(both);
  assert.equal(item.reason, `${GATE_NOTE}; a11ign/agent-org #2140 at c0ffee12 is approved and armed, and GitHub reads it BLOCKED: checks not passed: gate`);
  assert.equal(item.since, NOW - 5 * HOUR);
});

testEach("A11-481: a stamped pull request is not listed as not merging when the run is a draft, parked, or red (which pull-red lists)", [
  { name: "a draft", entry: outOfQueueRun({ armedBlockedSince: NOW - HOUR }, { outcome: { kind: "draft-pr", prs: [{ url: ARMED_URL }] } }), red: false },
  { name: "parked", entry: outOfQueueRun({ armedBlockedSince: NOW - HOUR }, { workspace: "w3" }), red: false },
  { name: "red, with no stamp, as the watch records it", entry: outOfQueueRun({ red: ["suite (2)"] }), red: true },
], ({ entry, red }) => {
  const items = attentionItems({ asks: [], queue: queueOf([entry]), health: quiet }, NOW);
  assert.deepEqual(items.filter(({ kind }) => kind === "not-merging"), []);
  assert.equal(items.some(({ kind }) => kind === "pull-red"), red);
});

test("A11-511: a running run on a trust dialog for a folder the board made is listed once, as a trust defect, and not as Needs you", () => {
  const dir = "/home/agent/.local/state/agent-org/tickets/A11-510";
  const entry: ViewEntry = { ticket: { key: "A11-510", url: "u", branch: "b" }, phase: "running", startedAt: NOW - HOUR, workspace: "w8", pane: "w8-1", waiting: true, prompt: defectSentence(dir) };
  const items = attentionItems({ asks: [], queue: queueOf([entry]), health: quiet }, NOW);
  assert.deepEqual(items.map(({ kind, key }) => `${kind} ${key}`), ["trust-defect A11-510"]);
  assert.match(items[0].reason, /a defect of the board's pre-trust \(A11-511\)/);
  assert.ok(items[0].reason.includes(dir), items[0].reason);
  assert.match(items[0].reason, /; pane w8-1 in workspace w8$/);
  assert.equal(items[0].act, "pane(key: \"A11-510\") shows it; no board action: a person answers the dialog in the run's terminal, and the board's pre-trust (claude-trust.ts) is at fault");
});

test("A11-511: a trust defect is listed after a session ask and before Needs you; a plain trust dialog for another directory is still Needs you", () => {
  const defect: ViewEntry = { ticket: { key: "A11-510", url: "u", branch: "b" }, phase: "running", startedAt: NOW - HOUR, workspace: "w8", pane: "w8-1", waiting: true, prompt: defectSentence(null) };
  const plain: ViewEntry = { ticket: { key: "A11-468", url: "u", branch: "b" }, phase: "running", startedAt: NOW - HOUR, workspace: "w9", pane: "w9-1", waiting: true, prompt: trustSentence("/home/agent/other") };
  const items = attentionItems({ asks: [A11_256_ASK], queue: queueOf([plain, defect, A11_256]), health: quiet }, NOW);
  assert.deepEqual(items.map(({ kind, key }) => `${kind} ${key}`), ["session-ask A11-256", "trust-defect A11-510", "needs-you A11-468"]);
});

const FREE_PULL = "https://github.com/a11ign/a11ign/pull/5755";
const stalledSignal = (target: string, key: string | null = null): BoardSignal => ({ kind: "stalled", key, target, reason: `${target} has had no new event for 5 h 0 min (stall timeout 3 h): last pull request updated at 13:00Z`, since: NOW - 5 * HOUR, act: "a" });

test("A11-552: a stalled item and a ticketless-pull item for the same pull request are listed once, as the ticketless-pull", () => {
  const ticketless: BoardSignal = { kind: "ticketless-pull", key: null, target: FREE_PULL, reason: "a11ign/a11ign #5755 (no ticket holds it): changes requested", since: NOW - HOUR, act: "a" };
  const items = attentionItems({ asks: [], queue: queueOf([]), health: quiet, signals: [stalledSignal(FREE_PULL), ticketless] }, NOW);
  assert.deepEqual(items.map(({ kind, target }) => [kind, target]), [["ticketless-pull", FREE_PULL]]);
});

test("A11-552: a stalled pull request that a signal without a target names in its words, or an item worked out here names, is listed once, as that item", () => {
  const approval: BoardSignal = { kind: "approval-not-covering-head", key: null, reason: "a11ign/a11ign #5755 is approved at abc1234, its head is def5678", since: NOW - HOUR, act: "a" };
  const bySignal = attentionItems({ asks: [], queue: queueOf([]), health: quiet, signals: [stalledSignal(FREE_PULL), approval] }, NOW);
  assert.deepEqual(bySignal.map(({ kind }) => kind), ["approval-not-covering-head"]);
  const worked = attentionItems({ asks: [], queue: queueOf([PR_2017_RUN]), health: quiet }, NOW);
  assert.equal(worked.length, 1, "#2017 is listed as not merging");
  const again = attentionItems({ asks: [], queue: queueOf([PR_2017_RUN]), health: quiet, signals: [stalledSignal(PR_2017, "A11-390")] }, NOW);
  assert.deepEqual(again.map(({ kind }) => kind), ["not-merging"]);
});

test("A11-552: a stalled run is dropped when another item is about the same ticket, and kept when no item is", () => {
  const crashed = attentionItems({ asks: [], queue: queueOf([A11_231]), health: quiet, signals: [stalledSignal("A11-231", "A11-231"), stalledSignal("A11-77", "A11-77")] }, NOW);
  assert.deepEqual(crashed.map(({ kind, key }) => [kind, key]), [["crashed", "A11-231"], ["stalled", "A11-77"]]);
  assert.deepEqual(attentionItems({ asks: [A11_256_ASK], queue: queueOf([A11_256]), health: quiet, signals: [stalledSignal("A11-256", "A11-256")] }, NOW).map(({ kind }) => kind), ["session-ask"]);
});

test("A11-552: a stall ranks below every specific detector of the same weight: after ticketless-pull and before a conflict or a red pull request", () => {
  const ticketless: BoardSignal = { kind: "ticketless-pull", key: null, target: "https://github.com/a11ign/a11ign/pull/1", reason: "a11ign/a11ign #1 (no ticket holds it): red", since: NOW, act: "a" };
  const red: ViewEntry = { ...PR_2017_RUN, pullHeads: { [PR_2017]: { ...PR_2017_RUN.pullHeads![PR_2017], red: ["suite"] } } };
  const kinds = attentionItems({ asks: [], queue: queueOf([red]), health: quiet, signals: [stalledSignal(FREE_PULL), ticketless] }, NOW).map(({ kind }) => kind);
  assert.deepEqual(kinds.filter((kind) => kind === "ticketless-pull" || kind === "stalled" || kind === "pull-red"), ["ticketless-pull", "stalled", "pull-red"]);
});

test("A11-554: a filing-held item is listed after a stalled one and before a conflict, with its target", () => {
  const held: BoardSignal = { kind: "filing-held", key: null, target: "stalled:A11-77", reason: "held by the daily cap of 10 agent-filed tickets: would file stalled: A11-77", since: NOW - HOUR, act: "no board action" };
  const items = attentionItems({ asks: [], queue: queueOf([]), health: quiet, signals: [held, stalledSignal(FREE_PULL)] }, NOW);
  assert.deepEqual(items.map(({ kind }) => kind), ["stalled", "filing-held"]);
  assert.equal(items[1].target, "stalled:A11-77");
});

test("A11-559: an idle-fill-cap item is listed after a stalled one and before a filing-held one, and says what to do", () => {
  const cap: BoardSignal = { kind: "idle-fill-cap", key: null, reason: "Idle fill reached its cap of 10 runs today (UTC); 1 ready ticket waits: A11-11", since: NOW - HOUR, act: "queue(keys: [A11-11]) to queue them yourself, or raise tickets.idleFill.perDay" };
  const held: BoardSignal = { kind: "filing-held", key: null, target: "stalled:A11-77", reason: "held by the daily cap", since: NOW - HOUR, act: "no board action" };
  const items = attentionItems({ asks: [], queue: queueOf([]), health: quiet, signals: [held, cap, stalledSignal(FREE_PULL)] }, NOW);
  assert.deepEqual(items.map(({ kind }) => kind), ["stalled", "idle-fill-cap", "filing-held"]);
});
