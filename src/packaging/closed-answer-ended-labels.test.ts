// no-token: none -- every read is the fake code host's rows (a world held in memory); the `run` the readers take is one that throws, and herdr and the ledgers are the injected `goneTest`
/**
 * agent-org#1636: THE CLOSED ANSWER READ DOES NOT ASK FOR AN ENDED SESSION'S LABEL.
 *
 * One alias per `answer:` label costs one GraphQL point per label per kind, and the label list only grows (34 in the home repository, 27 of them ended sessions': measured
 * 2026-10-17, 34 points for the issues read and 34 for the pull requests', every tick, which made `repository.issues` 55% of the scheduler's hour). A label of an ended session is
 * taken off every row afterwards (`withoutEndedAnswerSessions`), so the aliases for them bought nothing.
 *
 * Each case below has its control: the same labels with no `goneTest` ask for all of them, and a `goneTest` that cannot say (`null`, herdr or the ledgers unreadable) asks
 * for all of them too, so the cut is the test's and not an empty read's.
 */
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readClosedAnswerRows, withoutEndedAnswerSessions } from "../work-gate/causes/rows-answers.ts";
import { readOpenRowFollowUps } from "../work-gate.ts";
import { KEPT_ANSWERS_MAX_AGE_MS, type ConditionalReads } from "../work-gate/reads/read-memo-and-exit.ts";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { forgetActivation, substituteCodeHost } from "../plugins/active.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { fakeRow } from "../plugins/fakes/code-host-rows.ts";

afterEach(() => forgetActivation());

const LABELS = ["answer:ceo", "answer:worker-8", "answer:worker-9", "answer:engineers", "answer:reviewer-1"];
const ENDED = new Set(["worker-8", "worker-9"]);
const ended = () => (session: string) => session !== "engineers" && ENDED.has(session);

/** A closed row as the world holds it: the labels it carries are the `answer:` ones the read finds it by. */
type ClosedRow = { number: number; title: string; state: string; labels: string[] };

/**
 * The fake code host (A11-160, step 6; a stub `gh` before) holding the repository's answer labels and `rows` closed carrying them. `asked` is every closed read made of it (its kind and the labels it was asked for),
 * `all` is every read of the three, in order (`label list`, `issues`, `pullRequests`), and `world.failures` refuses a read by name. The `run` it returns throws: nothing reaches `gh`.
 */
function fakeRun(rows: ClosedRow[] = []) {
  const host = createFakeCodeHost();
  const { rowsWorld: world, rows: ops } = host;
  world.labelsCreated.push(...LABELS);
  for (const row of rows) world.rows.set(row.number, fakeRow(world, row.number, { title: row.title, state: "CLOSED", labels: row.labels, closedAt: "2026-10-01T00:00:00.000Z" }));
  const asked: { kind: "issues" | "pullRequests"; names: string[] }[] = [];
  const all: string[] = [];
  const labels = ops!.labelNamesWithPrefix;
  ops!.labelNamesWithPrefix = (request) => { all.push("label list"); return labels(request); };
  const carrying = ops!.closedRowsCarryingLabels;
  ops!.closedRowsCarryingLabels = (request) => { all.push(request.kind); asked.push({ kind: request.kind, names: request.names }); return carrying(request); };
  substituteCodeHost(host);
  const run = (): string => {
    throw new Error("the fake code host acts on its own state: no gh is run");
  };
  return { run, asked, all, world };
}

test("#1636: the issues and the pull requests are asked for the labels of sessions that have not ended, and only those", () => {
  const { run, asked } = fakeRun();
  assert.deepEqual(readClosedAnswerRows(run, ended), []);
  assert.deepEqual(asked.map((read) => read.kind), ["issues", "pullRequests"]);
  for (const read of asked) assert.deepEqual(read.names, ["answer:ceo", "answer:engineers", "answer:reviewer-1"], "`engineers` is never ended and a session no ledger names is not");
});

test("#1636 CONTROL: with no goneTest, or one that cannot say, every label is asked for", () => {
  for (const goneTest of [undefined, () => null]) {
    const { run, asked } = fakeRun();
    assert.deepEqual(readClosedAnswerRows(run, goneTest), []);
    assert.equal(asked.length, 2);
    for (const read of asked) assert.deepEqual(read.names, LABELS);
  }
});

test("#1636: when every label is an ended session's nothing is read, and the answer is nobody owes (not the refusal `null`)", () => {
  const { run, asked } = fakeRun();
  assert.deepEqual(readClosedAnswerRows(run, () => () => true), []);
  assert.deepEqual(asked, []);
});

test("#1636: a row carrying a live label and an ended one still comes back, and the later pass takes only the ended label off it", () => {
  const row = { number: 7, title: "t", state: "CLOSED", labels: ["answer:ceo", "answer:worker-8"] };
  const { run } = fakeRun([row]);
  const rows = readClosedAnswerRows(run, ended) as { number: number; labels: { name: string; }[]; }[];
  assert.deepEqual(rows.map((r) => r.number), [7]);
  const kept = withoutEndedAnswerSessions(rows, { agents: () => ["ceo"], ended: () => new Map([["worker-8", 1]]), say: () => {} });
  assert.deepEqual(kept[0].labels.map((label: { name?: string; } | string) => (typeof label === "string" ? label : label.name)), ["answer:ceo"]);
});

/** The conditional a live gate has, over a scratch directory and a clock the test moves. */
function keptOn(dir: string, now: number): ConditionalReads {
  return { ask: () => { throw new Error("the answer read asks through `run`, not `ask`"); }, dir, now, repo: "a11ign/agent-org" } as unknown as ConditionalReads;
}

test("#1636: the closed answer read is kept for the same labels, asked again after the age, and a refusal is never kept", () => {
  const dir = tmpDir("kept-answers-");
  const row = { number: 7, title: "t", state: "CLOSED", labels: ["answer:ceo"] };
  const { run, asked } = fakeRun([row]);
  const t0 = 1_000_000;
  assert.deepEqual((readClosedAnswerRows(run, ended, keptOn(dir, t0)) as { number: number; }[]).map((r) => r.number), [7]);
  const first = asked.length;
  assert.ok(first > 0);
  // Same labels, inside the age: answered from the keep, no graphql asked.
  assert.deepEqual((readClosedAnswerRows(run, ended, keptOn(dir, t0 + KEPT_ANSWERS_MAX_AGE_MS - 1)) as { number: number; }[]).map((r) => r.number), [7]);
  assert.equal(asked.length, first);
  // At the age: asked again.
  readClosedAnswerRows(run, ended, keptOn(dir, t0 + KEPT_ANSWERS_MAX_AGE_MS));
  assert.equal(asked.length, 2 * first);
  // Other labels (nothing ended): asked again, whatever the age.
  readClosedAnswerRows(run, null, keptOn(dir, t0 + KEPT_ANSWERS_MAX_AGE_MS + 1));
  assert.ok(asked.length > 2 * first);
});

test("#1636: a refused closed answer read is not kept, and no conditional (a test's run, the rehearsal) keeps nothing", () => {
  const dir = tmpDir("kept-answers-");
  const { run, all, world } = fakeRun();
  const garbled = new SyntaxError("Unexpected token 'o', \"not json\" is not valid JSON");
  world.failures.set("closedRowsCarryingLabels issues", garbled);
  assert.equal(readClosedAnswerRows(run, ended, keptOn(dir, 5)), null);
  world.failures.delete("closedRowsCarryingLabels issues");
  const before = all.length;
  assert.deepEqual(readClosedAnswerRows(run, ended, keptOn(dir, 6)), []);
  assert.ok(all.length > before + 1, "the refusal was not kept: the graphql reads were asked again");
  const askedSoFar = all.length;
  readClosedAnswerRows(run, ended, null);
  readClosedAnswerRows(run, ended, null);
  assert.ok(all.length >= askedSoFar + 2 * 3, "with no conditional every call asks");
});

test("#1636: the follow-ups ask for the closed answers by the herdr listing they already hold, never a second read of herdr", () => {
  const { run, asked } = fakeRun([]);
  let listings = 0;
  const listing = () => { listings++; return [{ label: "ceo", status: "idle" }, { label: "worker-8", status: "idle" }, { label: "reviewer-1", status: "idle" }]; };
  // worker-9 is absent from the listing AND recorded ended; worker-8 is recorded ended but LISTED, so it is live and still asked for.
  readOpenRowFollowUps([], run, undefined, listing, () => new Map([["worker-8", 1], ["worker-9", 1]]));
  assert.equal(listings, 1);
  const labels = new Set(asked.flatMap((read) => read.names));
  assert.ok(labels.has("answer:worker-8"), "a listed session is live whatever the ledger says");
  assert.ok(!labels.has("answer:worker-9"), "an unlisted ended session is not asked for");
  // A listing that failed classifies nothing as gone: every label is asked for.
  const none = fakeRun([]);
  readOpenRowFollowUps([], none.run, undefined, () => null, () => new Map([["worker-9", 1]]));
  assert.ok(new Set(none.asked.flatMap((read) => read.names)).has("answer:worker-9"));
});
