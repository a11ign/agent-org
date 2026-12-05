// no-token: gh -- the queue and the board's words, in memory; nothing is read or spawned
import { test } from "node:test";
import assert from "node:assert/strict";
import { heldClaims, holderClaimOf, overlapWait } from "./board-view/overlap-hold.ts";
import { waitsOnPerson } from "./board-view/person-wait.ts";
import { runStatus, waitNote } from "./board-view/pull-status-and-notes.ts";
import type { ViewEntry } from "./board-view/view-types-and-filters.ts";

const REPO = "agent-org";
const ASK = "check needs_attention hourly for the next 24 hours";
const queuedRun = (key: string, over: Record<string, unknown> = {}) => ({ ticket: { key }, phase: "queued", projectRepo: REPO, ...over }) as unknown as ViewEntry;
const working = (key: string, over: Record<string, unknown> = {}) => ({ ticket: { key }, phase: "running", projectRepo: REPO, ...over }) as unknown as ViewEntry;
const sessionWait = { reason: "waits on the chairman's session", at: 1, waiting: true, waits: [{ kind: "session" }] };
/** A run shaped like A11-508's on 2026-12-05, with `over` laid on it: running in a declared session wait, no plan, no Region, a worktree read with no commit, no branch, no pull request. */
const personWaiting = (over: Record<string, unknown> = {}) => working("A11-508", { working: sessionWait, committedFiles: [], ...over });

test("A11-533: a queued ticket with plan paths beside a run waiting on a person with no file known is startable", () => {
  const waiting = queuedRun("A11-600", { paths: [`${REPO}:src/a.ts`] });
  const entries = [personWaiting(), waiting];
  assert.equal(overlapWait(waiting, entries), null);
  assert.equal(waitNote(waiting, entries), null, "the card says nothing of a wait");
  assert.equal(runStatus(waiting, entries), "queued");
});

test("A11-533: the A11-508 morning: every queued agent-org ticket, with plan paths or none, starts beside the run waiting on a 24-hour ask", () => {
  const holder = personWaiting({ working: { ...sessionWait, waitText: ASK } });
  const queue = [
    queuedRun("A11-601", { paths: [`${REPO}:src/a.ts`] }),
    queuedRun("A11-602", { paths: [`${REPO}:src/mcp/`] }),
    queuedRun("A11-603", { paths: [`${REPO}:docs/x.md`] }),
    queuedRun("A11-604"),
    queuedRun("A11-605", { paths: [] }),
  ];
  const entries = [holder, ...queue];
  assert.deepEqual(queue.map((entry) => overlapWait(entry, entries)), [null, null, null, null, null]);
  assert.deepEqual(holderClaimOf(holder), { paths: [], repoWide: null }, "it holds nothing");
  assert.deepEqual(heldClaims(entries, [queue[0]]).map(({ key }) => key).filter((key) => key === "A11-508"), [], "and a planner is shown no hold of it");
});

test("A11-533: a run waiting on a person whose worktree is unread, or could not be read, still holds its repository: its commits are unknown", () => {
  const waiting = queuedRun("A11-600", { paths: [`${REPO}:src/a.ts`] });
  const unread = personWaiting({ committedFiles: undefined });
  assert.equal(overlapWait(waiting, [unread, waiting])?.repoWide, REPO);
  assert.equal(waitNote(waiting, [unread, waiting]), "Waits on A11-508: same repository, files not known");
});

test("A11-533: the control: the same run at work, not waiting on a person, still holds its repository", () => {
  const waiting = queuedRun("A11-600", { paths: [`${REPO}:src/a.ts`] });
  const entries = [working("A11-508", { committedFiles: [] }), waiting];
  assert.equal(overlapWait(waiting, entries)?.repoWide, REPO);
  assert.equal(waitNote(waiting, entries), "Waits on A11-508: same repository, files not known");
});

test("A11-533: only a declared session wait is a wait on a person: a dialog, a fleet job, a CI run, a pull request and a ticket keep the repository hold", () => {
  const waiting = queuedRun("A11-600", { paths: [`${REPO}:src/a.ts`] });
  const holders = [
    working("A11-508", { waiting: true, committedFiles: [] }),
    working("A11-508", { committedFiles: [], working: { ...sessionWait, waits: [{ kind: "fleetJob" }] } }),
    working("A11-508", { committedFiles: [], working: { ...sessionWait, waits: [{ kind: "ciRun" }] } }),
    working("A11-508", { committedFiles: [], working: { ...sessionWait, waits: [{ kind: "pullRequest", url: "https://github.com/a11ign/agent-org/pull/1" }] } }),
    working("A11-508", { committedFiles: [], working: { ...sessionWait, waits: [{ kind: "ticket", key: "A11-1" }] } }),
    working("A11-508", { committedFiles: [], working: { ...sessionWait, waiting: false } }),
  ];
  for (const holder of holders) {
    assert.equal(waitsOnPerson(holder), false);
    assert.equal(overlapWait(waiting, [holder, waiting])?.repoWide, REPO);
  }
  assert.equal(waitsOnPerson(personWaiting({ phase: "starting" })), false, "a run not yet running waits on nobody");
  assert.equal(waitsOnPerson(personWaiting({ working: { ...sessionWait, waits: [{ kind: "ciRun" }, { kind: "session" }] } })), true, "a session item among others is a wait on a person");
});

test("A11-533: a run waiting on a person still holds the files it named: its plan's paths, its Region and its commits", () => {
  const waiting = queuedRun("A11-600", { paths: [`${REPO}:src/a.ts`] });
  for (const named of [{ paths: [`${REPO}:src/a.ts`] }, { regionPaths: [":src/a.ts"] }, { committedFiles: [`${REPO}:src/a.ts`] }]) {
    const holder = personWaiting(named);
    assert.equal(overlapWait(waiting, [holder, waiting])?.path, "src/a.ts", JSON.stringify(named));
  }
  assert.equal(overlapWait(queuedRun("A11-600", { paths: [`${REPO}:src/b.ts`] }), [personWaiting({ paths: [`${REPO}:src/a.ts`] })]), null, "and no file it did not name");
});
