import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { attentionItems } from "../../mcp/needs-attention.ts";
import type { PullFeedback, ReviewState } from "../../plugins/contracts/code-host.ts";
import { existsSync, readFileSync } from "node:fs";
import { boardSignalsPath, loadSignals, setSignals, type BoardSignal } from "../board-signals/store.ts";
import { syncBoardSignals } from "../board-signals/sweep.ts";
import type { PoolContext } from "../pool-context.ts";
import type { Entry } from "../queue/queue-entries-and-outcomes.ts";
import { syncTicketlessPulls } from "./sweep.ts";

const MIN = 60_000;
const NOW = 1_764_950_000_000;
const REPOSITORY = "a11ign/a11ign";
const SWEEP = "https://github.com/a11ign/a11ign/pull/5755";
const HELD = "https://github.com/a11ign/a11ign/pull/5760";
const OUTSIDER = "https://github.com/a11ign/a11ign/pull/5761";
const DRAFT = "https://github.com/a11ign/a11ign/pull/5762";
const HEAD = "abcdef1234567890";

/** A pull request at {@link HEAD} with changes requested by the reviewer 21 minutes before {@link NOW}, by an author `trust` says is or is not the org's own; `view` is what GitHub says of it besides. */
const blocked = (trust: ReviewState["trust"] = "inside", view: ReviewState["view"] = {}): ReviewState => ({
  head: HEAD, trust, settled: true, view: { reviews: [], ...view },
  reviews: [{ author: "a11ign-reviewer[bot]", state: "CHANGES_REQUESTED", commit: HEAD, at: NOW - 21 * MIN }],
});

const GREEN = { head: HEAD, failing: [], failedAt: null } as unknown as PullFeedback;

/** The finished run of `A11-9` that holds the pull request at `url`. */
const holding = (url: string): Entry => ({ ticket: { key: "A11-9" }, phase: "finished", outcome: { kind: "ready-pr", prs: [{ repo: "a11ign", url }] } }) as unknown as Entry;

type World = { urls: string[] | null; states: Record<string, ReviewState | null>; feedback: Record<string, PullFeedback | null>; entries: Entry[]; reviewerOn: boolean };

/** A board over `world`, with a state directory of its own. */
function boardOf(world: World): { ctx: PoolContext; stateDir: string } {
  const stateDir = tmpDir("ticketless-pulls-");
  const codeHost = {
    readOwnLogin: async () => "a11ign-worker[bot]",
    openPullUrlsOf: async (repository: string) => (repository === REPOSITORY ? world.urls : []),
    readReviewState: async (url: string) => world.states[url] ?? null,
    readPullFeedback: async (url: string) => world.feedback[url] ?? null,
  };
  const ctx = { settings: { stateDir }, get reviewer() { return world.reviewerOn ? {} : undefined; }, codeHost, store: { get: () => ({ entries: world.entries }) }, now: () => NOW } as unknown as PoolContext;
  return { ctx, stateDir };
}

const sync = (ctx: PoolContext): Promise<void> => syncTicketlessPulls(ctx, async () => [REPOSITORY]);

const world = (over: Partial<World> = {}): World => ({ urls: [SWEEP], states: { [SWEEP]: blocked() }, feedback: { [SWEEP]: GREEN }, entries: [], reviewerOn: true, ...over });

test("A11-542: a ticketless pull request at changes requested for 21 minutes is one ticketless-pull signal, and needs_attention lists it", async () => {
  const { ctx, stateDir } = boardOf(world());
  await sync(ctx);
  const signals = loadSignals(stateDir);
  assert.deepEqual(signals.map(({ kind, key, since }) => [kind, key, since]), [["ticketless-pull", null, NOW - 21 * MIN]]);
  const items = attentionItems({ asks: [], queue: { entries: [], paused: false, max: 3 }, health: null, signals }, NOW);
  assert.deepEqual(items.map(({ kind, reason }) => [kind, reason]), [["ticketless-pull", "a11ign/a11ign #5755 (no ticket holds it): changes requested by a11ign-reviewer[bot] at abcdef1"]]);
});

test("A11-542: one a ticket's run holds, one by an author outside the org and a draft are not written", async () => {
  const states = { [SWEEP]: blocked(), [HELD]: blocked(), [OUTSIDER]: blocked("outside"), [DRAFT]: blocked("inside", { isDraft: true }) };
  const feedback = { [SWEEP]: GREEN, [HELD]: GREEN, [OUTSIDER]: GREEN, [DRAFT]: GREEN };
  const { ctx, stateDir } = boardOf(world({ urls: [SWEEP, HELD, OUTSIDER, DRAFT], states, feedback, entries: [holding(HELD)] }));
  await sync(ctx);
  assert.deepEqual(loadSignals(stateDir).map(({ reason }) => reason.split(" (")[0]), ["a11ign/a11ign #5755"]);
});

/** The reads that answer "could not ask", each what a world whose first sweep wrote the signal reads next. */
const UNKNOWN_READS: readonly (readonly [string, Partial<World>])[] = [
  ["an unread review state", { states: { [SWEEP]: null } }],
  ["unread feedback", { feedback: { [SWEEP]: null } }],
  ["a repository that could not be listed", { urls: null }],
];

for (const [what, unread] of UNKNOWN_READS) {
  test(`A11-542: ${what} keeps the last signal rather than clearing it`, async () => {
    const github = world();
    const { ctx, stateDir } = boardOf(github);
    await sync(ctx);
    const written = loadSignals(stateDir);
    Object.assign(github, unread);
    await sync(ctx);
    assert.deepEqual(loadSignals(stateDir), written);
  });
}

test("A11-542: a push clears the signal: the review is no longer at the head", async () => {
  const github = world();
  const { ctx, stateDir } = boardOf(github);
  await sync(ctx);
  github.states = { [SWEEP]: { ...blocked(), head: "0123456fedcba987" } };
  await sync(ctx);
  assert.deepEqual(loadSignals(stateDir), []);
});

test("A11-542: the source writes only its own list, and a board with no reviewer clears it", async () => {
  const github = world();
  const { ctx, stateDir } = boardOf(github);
  const other: BoardSignal = { kind: "tracker-full", key: null, reason: "the tracker holds 248 of its 250 issues", since: 1, act: "archive closed issues" };
  setSignals(stateDir, "tracker-upkeep", [other]);
  await sync(ctx);
  assert.deepEqual(loadSignals(stateDir).map(({ kind }) => kind), ["tracker-full", "ticketless-pull"]);
  github.reviewerOn = false;
  await sync(ctx);
  assert.deepEqual(loadSignals(stateDir), [other]);
});

test("A11-542: the board's signals sweep runs this source on every refresh", async () => {
  const { ctx, stateDir } = boardOf(world({ reviewerOn: false }));
  setSignals(stateDir, "ticketless-pulls", [{ kind: "ticketless-pull", key: null, reason: "a11ign/a11ign #5755 (no ticket holds it): is red at abcdef1: suite", since: 1, act: "a person" }]);
  await syncBoardSignals({ ...ctx, source: {} } as PoolContext);
  assert.deepEqual(JSON.parse(readFileSync(boardSignalsPath(stateDir), "utf8")), { "ticketless-pulls": [] });
});

test("A11-542: a board with no reviewer and no signal of this source writes nothing, so a host that never had a reviewer never gains the source's key", async () => {
  const { ctx, stateDir } = boardOf(world({ reviewerOn: false }));
  await sync(ctx);
  assert.equal(existsSync(boardSignalsPath(stateDir)), false);
});
