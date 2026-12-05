// no-token: none -- the snapshots are a table (`pull-snapshot-fixture.ts`); nothing spawns `gh` or reaches GitHub
// A11-477: one pull request read in full, from the snapshot the other readers share
import { test } from "node:test";
import assert from "node:assert/strict";
import { corePolicy } from "../../src/plugins/policy.ts";
import { readPullRecord } from "./pull-record.ts";
import type { PullNode } from "./pull-snapshot.ts";
import { snapshotsOf } from "./pull-snapshot-fixture.ts";

const REPOSITORY = "o/r";
const URL = "https://github.com/o/r/pull/40";
const HEAD = "a".repeat(40);
const author = (login: string) => ({ login, __typename: "User" });
const files = (...paths: string[]) => ({ nodes: paths.map((path) => ({ path })), pageInfo: { hasNextPage: false, endCursor: null } });

/** A pull request as the snapshot's query answers it, numbered `number`, with `over` laid on it. */
const node = (number: number, over: PullNode = {}): PullNode => ({
  number, url: `https://github.com/o/r/pull/${number}`, state: "OPEN", title: `pull ${number}`, body: "", isDraft: false, headRefName: `branch-${number}`, headRefOid: HEAD, baseRefName: "main", author: author("worker-bot"),
  reviewDecision: null, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", mergeQueueEntry: null, autoMergeRequest: null, files: files(), reviews: { nodes: [] }, comments: { nodes: [] }, reviewThreads: { nodes: [] },
  commits: { nodes: [{ commit: { oid: HEAD, statusCheckRollup: { contexts: { pageInfo: { hasNextPage: false }, nodes: [] } } } }] }, ...over,
});

const rollup = (...contexts: Record<string, unknown>[]) => ({ nodes: [{ commit: { oid: HEAD, statusCheckRollup: { contexts: { pageInfo: { hasNextPage: false }, nodes: contexts } } } }] });

test("A11-477: every field of the record is mapped from the snapshot's node: the head, the merge state, the reviews and inline comments oldest first, a resolved thread, the newest run of each check", async () => {
  const pull = node(40, {
    title: "feat: x", body: "What it does\n\nWhy", isDraft: true, author: author("a-person"), reviewDecision: "CHANGES_REQUESTED", mergeable: "CONFLICTING", mergeStateStatus: "DIRTY",
    autoMergeRequest: { enabledAt: "2026-12-04T10:00:00Z" }, mergeQueueEntry: { state: "QUEUED" }, files: files("src/a.ts", "src/b.ts"), labels: { nodes: [{ name: "hold:chairman" }, { name: "enhancement" }] },
    reviews: { nodes: [
      { state: "CHANGES_REQUESTED", submittedAt: "2026-12-04T11:00:00Z", body: "Fix it", url: `${URL}#r2`, author: author("reviewer"), commit: { oid: HEAD } },
      { state: "COMMENTED", submittedAt: "2026-12-04T10:00:00Z", body: "Hmm", url: `${URL}#r1`, author: author("a-person"), commit: null },
    ] },
    reviewThreads: { nodes: [
      { isResolved: true, comments: { nodes: [{ createdAt: "2026-12-04T10:30:00Z", body: "nit", url: `${URL}#c1`, path: "src/a.ts", line: 3, author: author("reviewer") }] } },
      { isResolved: false, comments: { nodes: [{ createdAt: "2026-12-04T10:10:00Z", body: "why?", url: `${URL}#c0`, path: "src/b.ts", line: null, author: author("reviewer") }] } },
    ] },
    commits: rollup(
      { __typename: "CheckRun", name: "gate", status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-12-04T09:00:00Z", completedAt: "2026-12-04T09:05:00Z", detailsUrl: "https://github.com/o/r/actions/runs/1/job/1", isRequired: true },
      { __typename: "CheckRun", name: "gate", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-12-04T09:10:00Z", completedAt: "2026-12-04T09:15:00Z", detailsUrl: "https://github.com/o/r/actions/runs/2/job/2", isRequired: true },
      { __typename: "StatusContext", context: "ci/legacy", state: "PENDING", createdAt: "2026-12-04T09:00:00Z", targetUrl: null, isRequired: false },
    ),
  });
  const record = await readPullRecord(URL, snapshotsOf({ [REPOSITORY]: [pull] }), corePolicy());
  assert.deepEqual(record, {
    url: URL, repository: REPOSITORY, number: 40, title: "feat: x", body: "What it does\n\nWhy", author: "a-person", state: "open", draft: true, base: "main", branch: "branch-40", head: HEAD,
    merge: { mergeable: "conflicting", mergeState: "DIRTY", reviewDecision: "changes-requested", armed: true, queued: true },
    reviews: [
      { author: "a-person", state: "COMMENTED", at: "2026-12-04T10:00:00Z", commit: null, body: "Hmm", url: `${URL}#r1` },
      { author: "reviewer", state: "CHANGES_REQUESTED", at: "2026-12-04T11:00:00Z", commit: HEAD, body: "Fix it", url: `${URL}#r2` },
    ],
    inlineComments: [
      { author: "reviewer", path: "src/b.ts", line: null, at: "2026-12-04T10:10:00Z", body: "why?", url: `${URL}#c0`, resolved: false },
      { author: "reviewer", path: "src/a.ts", line: 3, at: "2026-12-04T10:30:00Z", body: "nit", url: `${URL}#c1`, resolved: true },
    ],
    checks: [
      { name: "gate", status: "COMPLETED", conclusion: "SUCCESS", required: true, detailsUrl: "https://github.com/o/r/actions/runs/2/job/2" },
      { name: "ci/legacy", status: "PENDING", conclusion: null, required: false, detailsUrl: null },
    ],
    files: ["src/a.ts", "src/b.ts"], filesComplete: true, overlapping: [], overlapComplete: true, labels: ["hold:chairman", "enhancement"],
  });
});

test("A11-506: a node that lists no labels, or none at all, answers an empty list, never an absent one: a plugin of 4.6 reports a whole list", async () => {
  for (const labels of [undefined, null, { nodes: [] }, { nodes: [null, { name: "" }] }]) {
    const record = await readPullRecord(URL, snapshotsOf({ [REPOSITORY]: [node(40, { labels })] }), corePolicy());
    assert.deepEqual(record?.labels, [], JSON.stringify(labels));
  }
});

test("A11-506: a label list GitHub cut short is no list, so a hold past its first page is never read as no hold", async () => {
  const labels = { pageInfo: { hasNextPage: true }, nodes: [{ name: "enhancement" }] };
  const record = await readPullRecord(URL, snapshotsOf({ [REPOSITORY]: [node(40, { labels })] }), corePolicy());
  assert.ok(record !== null && !("labels" in record), "the record has no labels, and arm refuses: a hold cannot be ruled out");
});

test("A11-477: a mergeability GitHub is still working out is unknown, and a node without auto-merge or a queue entry is neither armed nor queued", async () => {
  const record = await readPullRecord(URL, snapshotsOf({ [REPOSITORY]: [node(40, { mergeable: "UNKNOWN", mergeStateStatus: null, reviewDecision: null })] }), corePolicy());
  assert.deepEqual(record?.merge, { mergeable: "unknown", mergeState: null, reviewDecision: null, armed: false, queued: false });
});

test("A11-477: a cut file list is read past its first page through the snapshots, and says it is in part past the cap", async () => {
  const cut = node(40, { files: { nodes: [{ path: "a.ts" }], pageInfo: { hasNextPage: true, endCursor: "c1" } } });
  const record = await readPullRecord(URL, snapshotsOf({ [REPOSITORY]: [cut] }, { files: { c1: { nodes: [{ path: "b.ts" }], pageInfo: { hasNextPage: false, endCursor: null } } } }), corePolicy());
  assert.deepEqual([record?.files, record?.filesComplete], [["a.ts", "b.ts"], true]);
  const unread = await readPullRecord(URL, snapshotsOf({ [REPOSITORY]: [node(40, { files: { nodes: [{ path: "a.ts" }], pageInfo: { hasNextPage: true, endCursor: null } } })] }), corePolicy());
  assert.deepEqual([unread?.files, unread?.filesComplete], [["a.ts"], false]);
});

test("A11-477: the overlap is the other OPEN pull requests that change one of the same files, newest first and at most 10, each with the files both change", async () => {
  const others = Array.from({ length: 12 }, (_, at) => node(50 + at, { files: files("src/shared.ts", `src/own-${at}.ts`) }));
  const pulls = [node(40, { files: files("src/shared.ts", "src/mine.ts") }), ...others, node(90, { files: files("src/elsewhere.ts") }), node(91, { state: "CLOSED", files: files("src/shared.ts") })];
  const record = await readPullRecord(URL, snapshotsOf({ [REPOSITORY]: pulls }), corePolicy());
  assert.deepEqual(record?.overlapping.map(({ number }) => number), [61, 60, 59, 58, 57, 56, 55, 54, 53, 52]);
  assert.deepEqual(record?.overlapping[0], { url: "https://github.com/o/r/pull/61", number: 61, title: "pull 61", branch: "branch-61", sharedFiles: ["src/shared.ts"] });
  assert.equal(record?.overlapComplete, true);
  const partial = await readPullRecord(URL, snapshotsOf({ [REPOSITORY]: pulls }, { complete: false }), corePolicy());
  assert.equal(partial?.overlapComplete, false, "an open list read in part may be missing an overlap, and says so");
});

test("A11-477: a merged pull request is read too, and an address that is no pull request, one the snapshots do not hold and a node without its branches are null", async () => {
  const snapshots = snapshotsOf({ [REPOSITORY]: [node(40, { state: "MERGED" }), node(41, { headRefName: null })] });
  assert.equal((await readPullRecord(URL, snapshots, corePolicy()))?.state, "merged");
  assert.equal(await readPullRecord("https://github.com/o/r/issues/40", snapshots, corePolicy()), null);
  assert.equal(await readPullRecord("https://github.com/o/r/pull/99", snapshots, corePolicy()), null);
  assert.equal(await readPullRecord("https://github.com/o/r/pull/41", snapshots, corePolicy()), null);
});
