import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeTicket } from "../../plugins/fakes/tracker.ts";
import { emptyQueue } from "../queue.ts";
import { enqueue } from "../queue/queue-entries-and-outcomes.ts";
import { markRunning, markStarting, recordPaths, resumeQueue } from "../queue/queue-transitions.ts";
import type { Ticket } from "../source.ts";
import { chooseFill, inFillOrder, isOpenBlocker, notReadyReason } from "./detect.ts";

const LABEL = "Ticket mode";
const SECTIONS = "## Acceptance\n\nA test.\n\n## Done-when\n\nIt holds.\n";
const ready = (key: string, over: Partial<Ticket> = {}): Ticket => fakeTicket(key, { description: SECTIONS, labels: [{ name: LABEL, group: null }], status: "Todo", statusType: "unstarted", ...over });
const choice = { model: "sonnet", effort: "high" };

test("A11-559: a ticket is ready by its own text when it has the label, has not started, has both sections, no do-not-queue label, and no open sub-issue", () => {
  assert.equal(notReadyReason(ready("A11-1"), LABEL), null);
  assert.equal(notReadyReason(ready("A11-1", { statusType: "backlog", status: "Backlog" }), LABEL), null, "Backlog is ready too");
  assert.match(notReadyReason(ready("A11-1", { labels: [] }), LABEL) ?? "", /does not carry the label Ticket mode/);
  assert.equal(notReadyReason(ready("A11-1", { labels: [{ name: "ticket MODE", group: null }] }), LABEL), null);
  assert.match(notReadyReason(ready("A11-1", { status: "In Progress", statusType: "started" }), LABEL) ?? "", /In Progress, not Backlog or Todo/);
  assert.match(notReadyReason(ready("A11-1", { statusType: undefined }), LABEL) ?? "", /not Backlog or Todo/, "a state the tracker did not type is not taken on trust");
  assert.match(notReadyReason(ready("A11-1", { labels: [{ name: LABEL, group: null }, { name: "Do Not Queue", group: null }] }), LABEL) ?? "", /do not queue/);
  assert.match(notReadyReason(ready("A11-1", { description: "## Acceptance\n\nA test.\n" }), LABEL) ?? "", /Acceptance and Done-when/);
  assert.match(notReadyReason(ready("A11-1", { description: "## Done-when\n\nIt holds.\n" }), LABEL) ?? "", /Acceptance and Done-when/);
  assert.equal(notReadyReason(ready("A11-1", { description: "### Acceptance\n\nx\n\n## Done when\n\ny\n" }), LABEL), null, "any heading level, and Done when");
  assert.match(notReadyReason(ready("A11-1", { children: ["A11-2"] }), LABEL) ?? "", /parent/);
});

test("A11-559: a blocker is open unless the tracker holds it completed, canceled or a duplicate", () => {
  assert.deepEqual(["backlog", "unstarted", "started"].map((state) => isOpenBlocker({ state })), [true, true, true]);
  assert.deepEqual(["completed", "canceled", "duplicate"].map((state) => isOpenBlocker({ state })), [false, false, false]);
});

test("A11-559: tickets are taken by priority (urgent, high, medium, low, none), then the oldest, those with no age last, then by key", () => {
  const order = inFillOrder([
    ready("A11-5", { priority: 0, createdAt: "2026-01-01T00:00:00.000Z" }), ready("A11-4", { priority: 4 }), ready("A11-3", { priority: 3, createdAt: "2026-12-02T00:00:00.000Z" }),
    ready("A11-2", { priority: 3, createdAt: "2026-12-01T00:00:00.000Z" }), ready("A11-6", { priority: 3 }), ready("A11-1", { priority: 1 }), ready("A11-7", { priority: 3 }),
  ]);
  assert.deepEqual(order.map(({ key }) => key), ["A11-1", "A11-2", "A11-3", "A11-6", "A11-7", "A11-4", "A11-5"]);
});

const regionOf = (key: string, file: string): Ticket => ready(key, { description: `## Region\n\n\`agent-org:${file}\`\n\n${SECTIONS}` });
const request = (tickets: Ticket[], room: number, queue = resumeQueue(emptyQueue(5))) => ({ ready: tickets, room, queue, clones: ["agent-org"], choice, now: 1 });

test("A11-559: two tickets whose files overlap are not both taken as disjoint: the second comes after a disjoint third", () => {
  const taken = chooseFill(request([regionOf("A11-1", "src/a.ts"), regionOf("A11-2", "src/a.ts"), regionOf("A11-3", "src/b.ts")], 2));
  assert.deepEqual(taken.map(({ key }) => key), ["A11-1", "A11-3"]);
  assert.deepEqual(chooseFill(request([regionOf("A11-1", "src/a.ts"), regionOf("A11-2", "src/a.ts")], 2)).map(({ key }) => key), ["A11-1", "A11-2"], "an overlapping ticket is still taken when no disjoint one is left");
  assert.deepEqual(chooseFill(request([regionOf("A11-1", "src/a.ts")], 0)), [], "no room, none taken");
});

test("A11-559: a ticket whose Region overlaps a run at work comes after one that does not, and a ticket with no Region overlaps a run in its project's repository", () => {
  const busy = markRunning(markStarting(recordPaths(resumeQueue(enqueue(emptyQueue(5), [ready("A11-90")], choice, 0)), new Map([["A11-90", ["agent-org:src/a.ts"]]])), "A11-90", 1), "A11-90", "w", "w:p");
  assert.deepEqual(chooseFill(request([regionOf("A11-1", "src/a.ts"), regionOf("A11-2", "src/b.ts")], 1, busy)).map(({ key }) => key), ["A11-2"]);
  const wide = ready("A11-3", { projectSummary: "github.com/a11ign/agent-org" });
  assert.deepEqual(chooseFill(request([wide, regionOf("A11-4", "docs/x.md")], 1, busy)).map(({ key }) => key), ["A11-4"]);
});
