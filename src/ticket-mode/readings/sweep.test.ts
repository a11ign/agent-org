import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../../lib/tmp-fixture.ts";
import { boardSignalItems } from "../../mcp/attention/board-signal-items.ts";
import { createFakeProvider } from "../../messaging/fake-provider.ts";
import { AUDIENCE } from "../../messaging/provider-contract.ts";
import type { CodeHost } from "../../plugins/contracts/code-host.ts";
import { loadSignals, setSignals } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import { announceReadings } from "./announce.ts";
import { putReading } from "./put-command.ts";
import { GOOD, PASS_RATE, QUEUE_FAILURES, readingOf } from "./reading.test.support.ts";
import { READING_ARTIFACT, READING_FILE, type Reading } from "./reading.ts";
import { ACT, readingsStatePath } from "./state.ts";
import { MAX_AHEAD_MS, projectCheckout, queuedFiles, READ_EVERY_MS, type ReadingReads, syncReadings } from "./sweep.ts";

/** The Tuesday after the week of 2026-11-16 ended: the board reads the reading its project published on the Monday. */
const NOW = Date.parse("2026-11-24T09:00:00Z");
const A11IGN = "a11ign/a11ign";
const WEEK_MS = 7 * 86_400_000;
const SECRETS = "~/.config/agent-org";
const DECLARED = { messaging: { provider: "telegram", tokenFile: `${SECRETS}/telegram-token`, chairmanFile: `${SECRETS}/chairman.json`, announcementsFile: `${SECRETS}/announcements.json` } };

/**
 * A board serving `repositories`, over a code host whose `board-reading` artifacts are `artifacts` (the text each repository's newest holds, or null for none) and which cannot read them when `hostHasRead` is false, a project
 * checkout that declares messaging as `declaration`, and the fake provider with a channel. `publish` is a project putting this week's reading up; `read` is a refresh at the clock's time, and `weeks` moves the clock on.
 */
function boardOver({ declaration = DECLARED as Record<string, unknown>, repositories = [A11IGN] as readonly string[], hostHasRead = true } = {}) {
  const stateDir = tmpDir("readings-state-");
  const home = tmpDir("readings-home-");
  const checkout = tmpDir("readings-checkout-");
  mkdirSync(join(checkout, ".agent-org"), { recursive: true });
  writeFileSync(join(checkout, ".agent-org", "project.json"), JSON.stringify(declaration));
  const provider = createFakeProvider({ capabilities: { destinations: 2 } });
  const artifacts = new Map<string, string | null | Error>();
  const asked: string[][] = [];
  const said: string[] = [];
  const built: unknown[] = [];
  const clock = { ms: NOW };
  const codeHost = {
    ...(hostHasRead ? { readArtifactFile: async (repository: string, name: string, file: string) => {
      asked.push([repository, name, file]);
      const held = artifacts.get(repository) ?? null;
      if (held instanceof Error) throw held;
      return held === null ? null : { text: held, createdAt: new Date(clock.ms).toISOString() };
    } } : {}),
  } as unknown as CodeHost;
  const ctx = { codeHost, settings: { stateDir }, now: () => clock.ms } as unknown as PoolContext;
  const reads: ReadingReads = {
    repositories: async () => repositories, queued: queuedFiles, say: (line) => { said.push(line); },
    announce: (readings) => announceReadings(readings, { checkout, home, now: () => clock.ms, say: (line) => { said.push(line); }, said: new Set(), providerFor: async (config) => { built.push(config); return provider as never; } }),
  };
  return {
    stateDir, provider, artifacts, asked, said, built, clock, ctx, reads,
    publish: (reading: Reading | string) => artifacts.set(A11IGN, typeof reading === "string" ? reading : JSON.stringify(reading)),
    read: () => syncReadings(ctx, reads),
    week: async (reading: Reading) => {
      artifacts.set(A11IGN, JSON.stringify(reading));
      await syncReadings(ctx, reads);
      clock.ms += WEEK_MS;
    },
    weeks: (count: number) => { clock.ms += count * WEEK_MS; },
    signals: () => loadSignals(stateDir).filter((signal) => signal.kind === "target-missed"),
    told: () => provider.sent.filter((each) => each.destination === AUDIENCE.announcement).map((each) => each.text.split("\n")[0]),
  };
}

test("A11-548: a week's reading is told to the announcement channel once, and the same miss the next week is one target-missed item in needs_attention", async () => {
  const board = boardOver();
  board.publish(readingOf("2026-11-23"));
  await board.read();
  assert.deepEqual(board.told(), ["CI health, week of 2026-11-23"]);
  assert.deepEqual(board.signals(), [], "one period is not two running");
  assert.deepEqual(board.asked, [[A11IGN, READING_ARTIFACT, READING_FILE]]);

  board.weeks(1);
  board.publish(readingOf("2026-11-30"));
  await board.read();
  assert.deepEqual(board.told(), ["CI health, week of 2026-11-23", "CI health, week of 2026-11-30"]);
  const [signal, ...rest] = board.signals();
  assert.equal(rest.length, 0, "exactly one item");
  assert.equal(signal.reason, "acme/app: First-run pass rate missed two readings running: 72% (2026-11-23), 72% (2026-11-30); target at least 80%");
  assert.deepEqual([signal.key, signal.since, signal.act], [null, Date.parse("2026-11-30"), ACT]);
  assert.deepEqual(boardSignalItems(loadSignals(board.stateDir)).map(({ kind, key, reason, act }) => ({ kind, key, reason, act })), [{ kind: "target-missed", key: null, reason: signal.reason, act: ACT }]);
});

test("A11-548: the board reads hourly, so a second read of the same week tells nothing again and keeps the one item; the three Monday slots are one period", async () => {
  const board = boardOver();
  board.publish(readingOf("2026-11-23"));
  await board.read();
  board.weeks(1);
  board.publish(readingOf("2026-11-30"));
  await board.read();
  for (let hour = 0; hour < 3; hour++) {
    board.clock.ms += READ_EVERY_MS;
    await board.read();
  }
  assert.equal(board.told().length, 2, "each period is told once");
  assert.equal(board.signals().length, 1);
  assert.equal(board.asked.length, 5, "an artifact is asked for at each read of the hour, never more often");
});

test("A11-548: a target met the next week clears its item, and a miss after that starts counting from one", async () => {
  const board = boardOver();
  const weeks = [["2026-11-23", [PASS_RATE]], ["2026-11-30", [PASS_RATE]], ["2026-12-07", []], ["2026-12-14", [PASS_RATE]]] as const;
  for (const [at, [period, misses]] of weeks.entries()) {
    await board.week(readingOf(period, misses));
    assert.equal(board.signals().length, at === 1 ? 1 : 0, `after week ${at + 1}`);
  }
});

test("A11-548: a week with no reading at all drops the item: the sweep that reads nothing new judges the kept periods at its clock", async () => {
  const board = boardOver();
  board.publish(readingOf("2026-11-23"));
  await board.read();
  board.weeks(1);
  board.publish(readingOf("2026-11-30"));
  await board.read();
  assert.equal(board.signals().length, 1);
  board.weeks(1);
  await board.read();
  assert.equal(board.signals().length, 1, "the next period has begun, and its reading may still come");
  board.weeks(1);
  board.clock.ms += 2 * 86_400_000;
  await board.read();
  assert.deepEqual(board.signals(), [], "the next period ended with no reading: the run is broken, not kept until it goes stale");
});

test("A11-548: a week the board did not see breaks the run, and a project's other target is a miss of its own", async () => {
  const board = boardOver();
  board.publish(readingOf("2026-11-16"));
  await board.read();
  board.weeks(2);
  board.publish(readingOf("2026-11-30"));
  await board.read();
  assert.deepEqual(board.signals(), [], "P and P minus two weeks");
  board.weeks(1);
  board.publish(readingOf("2026-12-07", [PASS_RATE, QUEUE_FAILURES]));
  await board.read();
  assert.deepEqual(board.signals().map((signal) => signal.reason.split(" missed")[0]), ["acme/app: First-run pass rate"]);
});

test("A11-548: a reading that is not valid is one log line naming where it came from and why, tells nothing, and is not kept", async () => {
  const board = boardOver();
  board.publish(JSON.stringify({ ...GOOD, period: "2026-13-40" }));
  await board.read();
  assert.deepEqual(board.said, ["readings: a11ign/a11ign's board-reading artifact is not a valid reading, so it is left out: period must be a UTC date written YYYY-MM-DD"]);
  assert.deepEqual(board.told(), []);
  board.clock.ms += READ_EVERY_MS;
  board.publish("{ not json");
  await board.read();
  assert.match(board.said[1], /is not a valid reading.*not valid JSON/);
  assert.equal(board.provider.sent.length, 0);
});

test("A11-548: a week with no artifact, a refused code host and one that cannot read artifacts tell nothing and log nothing", async () => {
  const none = boardOver();
  await none.read();
  none.clock.ms += READ_EVERY_MS;
  none.artifacts.set(A11IGN, new Error("HTTP 502"));
  await none.read();
  assert.deepEqual([none.said, none.provider.sent.length, none.asked.length], [[], 0, 2]);
  const cannot = boardOver({ hostHasRead: false });
  cannot.publish(readingOf("2026-11-23"));
  await cannot.read();
  assert.deepEqual([cannot.said, cannot.provider.sent.length, cannot.asked.length], [[], 0, 0]);
});

test("A11-548: a reading handed over by reading:put is told and judged as an artifact's is, and the same name and period from both is one", async () => {
  const board = boardOver();
  const file = join(tmpDir("readings-put-"), "reading.json");
  writeFileSync(file, JSON.stringify({ ...GOOD, name: "token-cost", title: "Calls and dollars", period: "2026-11-23", misses: [{ id: "calls", label: "Calls per merged pull request", value: "81", target: "at most 70" }] }));
  assert.equal(putReading(file, board.stateDir).code, 0);
  board.publish(readingOf("2026-11-23"));
  await board.read();
  assert.deepEqual(board.told().sort(), ["CI health, week of 2026-11-23", "Calls and dollars, week of 2026-11-23"]);
  board.weeks(1);
  writeFileSync(file, JSON.stringify({ ...GOOD, name: "token-cost", period: "2026-11-30", misses: [{ id: "calls", label: "Calls per merged pull request", value: "77", target: "at most 70" }] }));
  assert.equal(putReading(file, board.stateDir).code, 0);
  board.publish(readingOf("2026-11-30", []));
  await board.read();
  assert.deepEqual(board.signals().map((signal) => signal.reason), ["Calls per merged pull request missed two readings running: 81 (2026-11-23), 77 (2026-11-30); target at most 70"]);
  const twin = boardOver();
  writeFileSync(file, JSON.stringify(readingOf("2026-11-23")));
  putReading(file, twin.stateDir);
  twin.publish(readingOf("2026-11-23"));
  await twin.read();
  assert.equal(twin.told().length, 1, "one announcement for the one name and period");
});

test("A11-548: a queued file that is not a reading is a log line naming the file, and the others are still read", async () => {
  const board = boardOver();
  const directory = join(board.stateDir, "readings");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "bad.json"), "[]");
  writeFileSync(join(directory, "notes.txt"), "not a reading file");
  writeFileSync(join(directory, "good.json"), JSON.stringify(readingOf("2026-11-23")));
  await board.read();
  assert.equal(board.said.length, 1);
  assert.match(board.said[0], new RegExp(`${join(directory, "bad.json")} is not a valid reading`));
  assert.deepEqual(board.told(), ["CI health, week of 2026-11-23"]);
});

test("A11-548: with messaging not configured nothing is sent, and the repeated miss is still an item: needs-attention does not depend on Telegram", async () => {
  const board = boardOver({ declaration: {} });
  board.publish(readingOf("2026-11-23"));
  await board.read();
  board.weeks(1);
  board.publish(readingOf("2026-11-30"));
  await board.read();
  assert.equal(board.provider.sent.length, 0);
  assert.equal(board.signals().length, 1);
  assert.equal(board.said.length, 2, "one line for each period that was not sent");
});

test("A11-548: the readings are read once an hour and not at every refresh, and a refresh while a read is under way leaves it to finish", async () => {
  const board = boardOver();
  await board.read();
  board.clock.ms += READ_EVERY_MS - 1;
  await board.read();
  assert.equal(board.asked.length, 1);
  board.clock.ms += 1;
  await board.read();
  assert.equal(board.asked.length, 2);
  board.clock.ms += READ_EVERY_MS;
  let release: () => void = () => undefined;
  const slow = { ...board.reads, repositories: () => new Promise<readonly string[]>((resolve) => { release = () => resolve([A11IGN]); }) };
  const first = syncReadings(board.ctx, slow);
  await syncReadings(board.ctx, slow);
  release();
  await first;
  assert.equal(board.asked.length, 3, "the second refresh read nothing");
});

test("A11-548: each repository the board serves is asked for its artifact, and one that has none gives nothing while another's is told", async () => {
  const board = boardOver({ repositories: [A11IGN, "a11ign/agent-org"] });
  board.publish(readingOf("2026-11-23"));
  await board.read();
  assert.deepEqual(board.asked.map(([repository]) => repository), [A11IGN, "a11ign/agent-org"]);
  assert.equal(board.told().length, 1);
});

test("A11-548: a record that cannot be read is said and started again, and the readings are still told and the signals written", async () => {
  const board = boardOver();
  writeFileSync(readingsStatePath(board.stateDir), "not json");
  board.publish(readingOf("2026-11-23"));
  await board.read();
  assert.match(board.said[0], /the record of the readings seen could not be read, so it starts again/);
  assert.equal(board.told().length, 1);
  assert.deepEqual(JSON.parse(readFileSync(readingsStatePath(board.stateDir), "utf8"))["ci-health"].map((each: { period: string }) => each.period), ["2026-11-23"]);
});

test("A11-548: the source replaces its own list and leaves the other sources' signals as they are", async () => {
  const board = boardOver();
  setSignals(board.stateDir, "stalls", [{ kind: "stalled", key: "A11-1", reason: "a stall", since: 1, act: "nothing" }]);
  board.publish(readingOf("2026-11-23"));
  await board.read();
  board.weeks(1);
  board.publish(readingOf("2026-11-30"));
  await board.read();
  assert.deepEqual(loadSignals(board.stateDir).map((signal) => signal.kind), ["stalled", "target-missed"], "the stall is still there, and the readings' item beside it");
});

test("A11-548: a reading already told is not asked of the messenger again at the next hour's read, so the provider is built only for a new one", async () => {
  const board = boardOver();
  board.publish(readingOf("2026-11-23"));
  await board.read();
  for (let hour = 0; hour < 3; hour++) {
    board.clock.ms += READ_EVERY_MS;
    await board.read();
  }
  assert.equal(board.built.length, 1, "built once, for the one new reading");
  board.weeks(1);
  board.publish(readingOf("2026-11-30"));
  await board.read();
  assert.equal(board.built.length, 2);
});

test("A11-548: a reading whose send failed is asked of the messenger again at the next read", async () => {
  const board = boardOver();
  board.provider.failNext(new Error("telegram is down"));
  board.publish(readingOf("2026-11-23"));
  await board.read();
  assert.deepEqual(board.told(), []);
  board.clock.ms += READ_EVERY_MS;
  await board.read();
  assert.deepEqual(board.told(), ["CI health, week of 2026-11-23"]);
});

test("A11-548: a period more than a day ahead of the clock is a typo that would shadow every real reading: it is said and left out, and the real one is still kept", async () => {
  const board = boardOver();
  board.publish(readingOf("2062-11-30"));
  await board.read();
  assert.match(board.said[0], /a11ign\/a11ign's board-reading artifact is not a valid reading.*period 2062-11-30 is in the future/);
  assert.deepEqual(board.told(), []);
  assert.equal(readdirSync(board.stateDir).includes("readings-state.json"), false, "the future period is not kept");
  board.clock.ms += READ_EVERY_MS;
  board.publish(readingOf(new Date(board.clock.ms + MAX_AHEAD_MS).toISOString().slice(0, 10)));
  await board.read();
  assert.equal(board.told().length, 1, "a period within the day ahead is read");
});

test("A11-548: a host that declares no project has no checkout, and its readings are still judged: needs-attention does not depend on a project", async () => {
  assert.equal(await projectCheckout(async () => { throw new Error("no project is declared"); }), "");
  assert.equal(await projectCheckout(async () => ({ HOME_CHECKOUT: "/srv/project" })), "/srv/project");
  const board = boardOver();
  const noProject: ReadingReads = { ...board.reads, announce: (readings) => announceReadings(readings, { checkout: "", now: () => board.clock.ms, say: (line) => { board.said.push(line); } }) };
  board.publish(readingOf("2026-11-23"));
  await syncReadings(board.ctx, noProject);
  board.weeks(1);
  board.publish(readingOf("2026-11-30"));
  await syncReadings(board.ctx, noProject);
  assert.equal(board.signals().length, 1);
  assert.equal(board.provider.sent.length, 0);
});
