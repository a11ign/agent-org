// no-token: none -- the tracker is the fake in memory, the board answers in process, and its state is a temporary directory; nothing is spawned and no network is reached
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { attentionItems } from "../../mcp/needs-attention.ts";
import { createFakeCodeHost } from "../../plugins/fakes/code-host.ts";
import { createFakeTracker, fakeTicket } from "../../plugins/fakes/tracker.ts";
import { type BoardSignal, boardSignalsPath } from "../board-signals/store.ts";
import { createBoard } from "../server.ts";
import { parseTicketSettings } from "../settings.ts";
import type { TicketSource } from "../source.ts";

const NOW = Date.parse("2026-12-05T12:00:00.000Z");
const FILE = { title: "fix(board): a ticket", description: "Filed to check A11-535.", priority: "low", confirm: true };
const FILING = "/api/tracker/tickets";

/** A board over a fake tracker whose create is `create`, with its state in a fresh directory, and its signals as `GET /api/board-signals` answers them. */
function boardFiling(create: NonNullable<TicketSource["createTicket"]>) {
  const dir = tmpDir("create-refused-");
  const tracker = createFakeTracker([fakeTicket("A11-1", { team: "A11" })]);
  const settings = parseTicketSettings({ clones: { "agent-org": "/r/agent-org" }, stateDir: dir, tickets: { port: 4747 } });
  const board = createBoard({ settings, source: { ...tracker, createTicket: create }, codeHost: createFakeCodeHost(), key: "a".repeat(48), queuePath: join(dir, "queue.json"), choicePath: join(dir, "choice.json"), now: () => NOW });
  const signals = async (): Promise<readonly BoardSignal[]> => {
    const [status, view] = await board.api("GET", "/api/board-signals", {});
    assert.equal(status, 200);
    return (view as { signals: readonly BoardSignal[] }).signals;
  };
  return { board, signals, dir };
}

test("A11-535: a create the tracker refuses for its limit answers the tracker's refusal, and a tracker-full signal naming it is written at once, which needs_attention lists", async () => {
  const { board, signals } = boardFiling(() => Promise.reject(new Error("Linear answered 400: usage limit exceeded")));
  const [status, answer] = await board.api("POST", FILING, FILE);
  assert.deepEqual([status, answer], [502, { error: "the tracker did not file the ticket: Linear answered 400: usage limit exceeded" }]);
  const written = await signals();
  assert.deepEqual(written.map(({ kind, since }) => [kind, since]), [["tracker-full", NOW]]);
  assert.equal(written[0].reason, "the tracker refused a new ticket: Linear answered 400: usage limit exceeded (not counted yet)");
  const items = attentionItems({ asks: [], queue: { entries: [], paused: false, max: 3 }, health: null, signals: written }, NOW);
  assert.deepEqual(items.map(({ kind, reason }) => [kind, reason]), [["tracker-full", written[0].reason]]);
});

test("A11-535: a create refused for another reason writes no signal, and a ticket filed after a refusal clears it", async () => {
  const filer = createFakeTracker();
  const refusing = { words: "Linear answered 400: Argument Validation Error" };
  const { board, signals } = boardFiling((input) => (refusing.words === "" ? filer.createTicket!(input) : Promise.reject(new Error(refusing.words))));
  assert.equal((await board.api("POST", FILING, FILE))[0], 502);
  assert.deepEqual(await signals(), [], "only the limit's words are the limit");
  refusing.words = "usage limit exceeded";
  await board.api("POST", FILING, FILE);
  assert.equal((await signals()).length, 1);
  refusing.words = "";
  assert.equal((await board.api("POST", FILING, FILE))[0], 200);
  assert.deepEqual(await signals(), [], "the tracker takes tickets again");
});

test("A11-535: a record that cannot be written leaves the tracker's answer as it was, and says so in it", async () => {
  const refused = boardFiling(() => Promise.reject(new Error("usage limit exceeded")));
  writeFileSync(boardSignalsPath(refused.dir), "{ not json");
  const [status, answer] = await refused.board.api("POST", FILING, FILE);
  assert.equal(status, 502);
  assert.match((answer as { error: string }).error, /^the tracker did not file the ticket: usage limit exceeded; the board could not record it in tracker-upkeep\.json: /);
  const filer = createFakeTracker();
  const filed = boardFiling((input) => filer.createTicket!(input));
  writeFileSync(join(filed.dir, "tracker-upkeep.json"), "{ not json");
  const [okStatus, okAnswer] = await filed.board.api("POST", FILING, FILE);
  assert.equal(okStatus, 200, "the ticket was filed, and the answer says so");
  assert.deepEqual([(okAnswer as { key: string }).key, (okAnswer as { title: string }).title], ["FAKE-1", FILE.title]);
  assert.match((okAnswer as { note: string }).note, /^the board could not record it in tracker-upkeep\.json: /);
});
