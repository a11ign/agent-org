import { test } from "node:test";
import assert from "node:assert/strict";
import { claimOf, heldClaims, holderClaimOf, overlapWait } from "../board-view/overlap-hold.ts";
import { waitNote } from "../board-view/pull-status-and-notes.ts";
import { enqueue } from "../queue/queue-entries-and-outcomes.ts";
import { markRunning, markStarting, recordPaths, resumeQueue } from "../queue/queue-transitions.ts";
import { emptyQueue, nextStarts } from "../queue.ts";
import type { Ticket } from "../source.ts";

const ticket = (key: string) => ({ key, title: key, description: "", url: "", branch: key.toLowerCase(), status: "Backlog", statusOrder: 0, team: "NBF", project: null, priority: 0 }) as Ticket;
const choice = { model: "opus", effort: "high" };
const SUPPRESSIONS = "agent-org:eslint-suppressions.json";

/** A11-1 running beside A11-2 queued, from `plans` and the `generated` files as `queued` builds them. */
const running = (plans: Record<string, string[]>, generated?: string[]) => markRunning(markStarting(queued(plans, generated), "A11-1", 2), "A11-1", "w1", "w1:p1").entries;

/** A queue of `plans`' tickets (key to paths), each plan read, with room for all of them; `generated` is stamped on each when given, as the pass stamps it. */
function queued(plans: Record<string, string[]>, generated?: string[]) {
  const queue = recordPaths(resumeQueue(enqueue(emptyQueue(Object.keys(plans).length), Object.keys(plans).map(ticket), choice, 1)), new Map(Object.entries(plans)));
  return generated === undefined ? queue : { ...queue, entries: queue.entries.map((entry) => ({ ...entry, generated })) };
}

test("A11-558: two tickets whose only shared file is a declared generated file both start, and neither card has an overlap note", () => {
  const both = queued({ "A11-1": [SUPPRESSIONS, "agent-org:src/a.ts"], "A11-2": [SUPPRESSIONS, "agent-org:src/b.ts"] }, [SUPPRESSIONS]);
  assert.deepEqual(nextStarts(both, 0, 14).map((e) => e.ticket.key), ["A11-1", "A11-2"]);
  assert.deepEqual(both.entries.map((e) => waitNote(e, both.entries)), [null, null]);
  const holder = running({ "A11-1": [SUPPRESSIONS, "agent-org:src/a.ts"], "A11-2": [SUPPRESSIONS, "agent-org:src/b.ts"] }, [SUPPRESSIONS]);
  assert.equal(overlapWait(holder[1], holder), null, "and a running one does not hold the other");
});

test("A11-558: two tickets that share a source file still wait, and the note names the source file and not the generated one", () => {
  const entries = running({ "A11-1": [SUPPRESSIONS, "agent-org:src/x.ts"], "A11-2": [SUPPRESSIONS, "agent-org:src/x.ts"] }, [SUPPRESSIONS]);
  const wait = overlapWait(entries[1], entries);
  assert.equal(wait?.key, "A11-1");
  assert.deepEqual(wait?.overlaps.map(({ path }) => path), ["src/x.ts"]);
  assert.equal(waitNote(entries[1], entries), "Waits on A11-1: both touch src/x.ts");
});

test("A11-558: with no declaration stamped, a shared eslint-suppressions.json still holds the second ticket, and the note names it", () => {
  const entries = running({ "A11-1": [SUPPRESSIONS], "A11-2": [SUPPRESSIONS] });
  assert.equal(overlapWait(entries[1], entries)?.key, "A11-1");
  assert.equal(waitNote(entries[1], entries), "Waits on A11-1: both touch eslint-suppressions.json");
});

test("A11-558: a file the repository did not declare still counts, beside one it did", () => {
  const entries = running({ "A11-1": [SUPPRESSIONS, "agent-org:pnpm-lock.yaml"], "A11-2": [SUPPRESSIONS, "agent-org:pnpm-lock.yaml"] }, [SUPPRESSIONS]);
  assert.deepEqual(overlapWait(entries[1], entries)?.overlaps.map(({ path }) => path), ["pnpm-lock.yaml"]);
});

test("A11-558: a declaration stamped on one run alone is enough: its claim leaves the file out, so the pair does not overlap on it", () => {
  const plain = running({ "A11-1": [SUPPRESSIONS], "A11-2": [SUPPRESSIONS] });
  const entries = [plain[0], { ...plain[1], generated: [SUPPRESSIONS] }];
  assert.equal(overlapWait(entries[1], entries), null);
});

test("A11-558: a holder with an open pull request whose files include the generated file does not hold a ticket that shares only that file", () => {
  const url = "https://github.com/a11ign/agent-org/pull/7";
  const both = markRunning(markStarting(queued({ "A11-1": ["agent-org:src/a.ts"], "A11-2": [SUPPRESSIONS] }, [SUPPRESSIONS]), "A11-1", 2), "A11-1", "w1", "w1:p1");
  const holder = { ...both.entries[0], phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "agent-org", url }] }, pullFiles: { [url]: ["eslint-suppressions.json", "src/a.ts"] } };
  const entries = [holder, both.entries[1]] as never[];
  assert.equal(overlapWait(entries[1], entries), null);
  assert.deepEqual(holderClaimOf(entries[0]).paths, ["agent-org:src/a.ts"]);
});

test("A11-558: the same holder, with no declaration, holds the ticket on that file", () => {
  const url = "https://github.com/a11ign/agent-org/pull/7";
  const both = markRunning(markStarting(queued({ "A11-1": ["agent-org:src/a.ts"], "A11-2": [SUPPRESSIONS] }), "A11-1", 2), "A11-1", "w1", "w1:p1");
  const holder = { ...both.entries[0], phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "agent-org", url }] }, pullFiles: { [url]: ["eslint-suppressions.json", "src/a.ts"] } };
  const entries = [holder, both.entries[1]] as never[];
  assert.equal(overlapWait(entries[1], entries)?.key, "A11-1");
});

test("A11-558: the paths a planner is shown as held leave the generated file out", () => {
  const entries = queued({ "A11-1": [SUPPRESSIONS, "agent-org:src/a.ts"], "A11-2": ["agent-org:src/b.ts"] }, [SUPPRESSIONS]).entries;
  assert.deepEqual(heldClaims(entries, [entries[1]]).map(({ paths }) => paths), [["agent-org:src/a.ts"]]);
  const undeclared = queued({ "A11-1": [SUPPRESSIONS, "agent-org:src/a.ts"], "A11-2": ["agent-org:src/b.ts"] }).entries;
  assert.deepEqual(heldClaims(undeclared, [undeclared[1]]).map(({ paths }) => paths), [[SUPPRESSIONS, "agent-org:src/a.ts"]], "with none declared it is listed as before");
});

test("A11-558: a ticket whose plan names only generated files claims nothing, not its whole repository", () => {
  const entries = queued({ "A11-1": [SUPPRESSIONS] }, [SUPPRESSIONS]).entries.map((entry) => ({ ...entry, projectRepo: "agent-org" }));
  assert.deepEqual(claimOf(entries[0]), { paths: [], repoWide: null });
  const undeclared = queued({ "A11-1": [SUPPRESSIONS] }).entries.map((entry) => ({ ...entry, projectRepo: "agent-org" }));
  assert.deepEqual(claimOf(undeclared[0]), { paths: [SUPPRESSIONS], repoWide: null }, "with none declared it claims the file, as before");
});

test("A11-558: a running ticket whose plan names only generated files does not hold its whole repository", () => {
  const running = markRunning(markStarting(queued({ "A11-1": [SUPPRESSIONS], "A11-2": ["agent-org:src/b.ts"] }, [SUPPRESSIONS]), "A11-1", 2), "A11-1", "w1", "w1:p1");
  const entries = running.entries.map((entry) => ({ ...entry, projectRepo: "agent-org" }));
  assert.deepEqual(holderClaimOf(entries[0]), { paths: [], repoWide: null });
  assert.equal(overlapWait(entries[1], entries), null);
  const undeclared = markRunning(markStarting(queued({ "A11-1": [SUPPRESSIONS], "A11-2": ["agent-org:src/b.ts"] }), "A11-1", 2), "A11-1", "w1", "w1:p1");
  assert.deepEqual(holderClaimOf(undeclared.entries.map((entry) => ({ ...entry, projectRepo: "agent-org" }))[0]).paths, [SUPPRESSIONS], "with none declared it holds the file, as before");
});

test("A11-558: a running ticket with no plan, whose commits are only generated files, holds nothing of them and not its whole repository", () => {
  const live = running({ "A11-1": [SUPPRESSIONS], "A11-2": ["agent-org:src/b.ts"] }, [SUPPRESSIONS]).map((entry) => ({ ...entry, projectRepo: "agent-org", paths: undefined, committedFiles: [SUPPRESSIONS] }));
  assert.deepEqual(holderClaimOf(live[0]), { paths: [], repoWide: null });
  const undeclared = running({ "A11-1": [SUPPRESSIONS] }).map((entry) => ({ ...entry, projectRepo: "agent-org", paths: undefined, committedFiles: [SUPPRESSIONS] }));
  assert.deepEqual(holderClaimOf(undeclared[0]), { paths: [SUPPRESSIONS], repoWide: null }, "with none declared it holds the file, as before");
});
