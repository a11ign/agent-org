// no-token: clearBeforeOrder -- every consumer here is injected (a recording `converse`, a recording queue port, a recording `answers`); the real queue is never reached, so nothing here clears or prompts a session
// @ts-check
// THE LISTENER'S `onForward` (a11ign/a11ign#3064 done-whens 1 to 4): an accepted MESSAGE that is not an answer reaches `converse`, a BUTTON PRESS and a
// REPLY TO A REQUEST reach `answers` and never `converse`; a queue that cannot load is TOLD to the chairman and ledgered; the unit sets `AGENT_ORG_HOST`;
// and the "no consumer yet" line is gone. (`github-writer.test.ts` drives the real `answers` through the same forwarder against a fixture `gh`.)
//
// EVERY ACCEPTED VALUE IS MINTED by the real `createInbound` over a real ledger file (never built by hand), and the consumers are recorders: the real
// `converse` is its own file's test and queues to the host's real queue, which a test must not do. What is NOT stubbed is this file's own choice:
// which consumer, what is sent, what is ledgered. `main()` is driven end to end once, over a fake `fetch`, so "the listener passes its default
// `onForward` to the loop" is a reading of the running program and not of `createForwarder` alone.
//
// POSITIVE CONTROL: "never reaches the other" is also what a recorder that records nothing reports, so each routing test first asserts the OWN
// consumer was called with the very value minted.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

// The listener's own imports reach the project's declaration, so it must be findable BEFORE the first import of it, once, for this process.
const HOST_FILE = join(homedir(), "repos", "a11y-witness", ".agent-org", "host.json");
if (!process.env.AGENT_ORG_HOST && existsSync(HOST_FILE)) process.env.AGENT_ORG_HOST = HOST_FILE;

const { clearKeyboardOf, createForwarder, tellingWhenUndelivered, retryUndeliveredNotices, startNoticeRetries, NOTICE_MAX_TRIES, main, verifyingReaders, EXIT, USAGE } = await import("./listen.ts");
const { createConverse, notReached } = await import("./converse.ts");
const { createInbound } = await import("./inbound.ts");
const { createLedger, readLedgerLines } = await import("./ledger.ts");
const { createFakeProvider } = await import("./fake-provider.ts");

const CHAIRMAN = Object.freeze({ userId: 4242, chatId: 4242 });
/** The message id of a request the organisation sent: a reply to it is an answer, and a reply to anything else is conversation. */
const REQUEST_MESSAGE = 501;
const SOURCE = readFileSync(fileURLToPath(new URL("./listen.ts", import.meta.url)), "utf8");
const UNIT = readFileSync(fileURLToPath(new URL("../../host/chairman-listen.service.in", import.meta.url)), "utf8");

const scratch = mkdtempSync(join(tmpdir(), "messaging-listen-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
let nextDir = 0;

/** @param {number} id @param {string} text @param {number} [replyTo] */
const messageUpdate = (id: number, text: string, replyTo?: number) => ({
  update_id: id,
  message: { message_id: 900 + id, from: { id: CHAIRMAN.userId }, chat: { id: CHAIRMAN.chatId, type: "private" }, text, ...(replyTo === undefined ? {} : { reply_to_message: { message_id: replyTo } }) },
});
/** @param {number} id */
const pressUpdate = (id: number) => ({
  update_id: id, callback_query: { id: `cbq-${id}`, from: { id: CHAIRMAN.userId }, data: "ans:A", message: { message_id: REQUEST_MESSAGE, chat: { id: CHAIRMAN.chatId, type: "private" } } },
});

/** @param {ReturnType<typeof recorders>} consumers @param {ReturnType<typeof createFakeProvider>} provider */
const forwarderOver = (consumers: ReturnType<typeof recorders>, provider: ReturnType<typeof createFakeProvider>) => createForwarder({
  answers: consumers.answers, converse: consumers.converse, send: (message) => provider.send(message), log: () => {},
});

/** Recorders for the two consumers. `answers` takes a press and a reply to REQUEST_MESSAGE, as the real one does, and calls the rest not an answer. */
function recorders() {
  /** @type {Record<string, any>[]} */ const toConverse: Record<string, any>[] = [];
  /** @type {Record<string, any>[]} */ const toAnswers: Record<string, any>[] = [];
  const answers = {
    /** @param {Record<string, any>} accepted @returns {Promise<any>} a deliberately partial `Answered`: only the fields the forwarder reads */
    answer: async (accepted: Record<string, any>): Promise<any> => {
      toAnswers.push(accepted);
      const takes = accepted.kind === "button" || accepted.replyToMessageId === REQUEST_MESSAGE;
      return takes ? { action: "reply", text: "Recorded on a11ign/a11ign#2885: ceo has it." } : { action: "not-an-answer" };
    },
  };
  const converse = async (/** @type {Record<string, any>} */ accepted: Record<string, any>) => { toConverse.push(accepted); };
  return { toConverse, toAnswers, answers, converse };
}

describe("routing (done-when 1)", () => {
  test("a message that is not an answer reaches converse with the minted value", async () => {
    const { inbound } = core();
    const consumers = recorders();
    const provider = createFakeProvider();
    const accepted = mint(inbound, messageUpdate(1, "how is the queue today?"));
    await forwarderOver(consumers, provider)(accepted);
    assert.deepEqual(consumers.toConverse, [accepted], "converse did not get the very value the core minted");
    assert.deepEqual(provider.sent, [], "converse speaks for itself; the listener says nothing");
  });

  test("a button press reaches answers with the minted value, converse is not called, and what answers says is sent to the chairman", async () => {
    const { inbound } = core();
    const consumers = recorders();
    const provider = createFakeProvider();
    const accepted = mint(inbound, pressUpdate(2));
    await forwarderOver(consumers, provider)(accepted);
    assert.deepEqual(consumers.toAnswers, [accepted]);
    assert.deepEqual(consumers.toConverse, []);
    assert.deepEqual(provider.sent.map((message) => message.text), ["Recorded on a11ign/a11ign#2885: ceo has it."]);
  });

  test("a reply to a request reaches answers and NEVER converse (routing by kind alone would send it to conversation)", async () => {
    const { inbound } = core();
    const consumers = recorders();
    const provider = createFakeProvider();
    const accepted = mint(inbound, messageUpdate(3, "hold it until Monday", REQUEST_MESSAGE));
    await forwarderOver(consumers, provider)(accepted);
    assert.deepEqual(consumers.toAnswers, [accepted]);
    assert.deepEqual(consumers.toConverse, [], "an answer the chairman gave was also queued for ceo as conversation");
    assert.equal(provider.sent.length, 1);
  });
});

describe("a queue that cannot load is told, not dropped (done-when 2)", () => {
  const refusal = new Error("the declaration cannot be read: set AGENT_ORG_HOST");
  const unqueueable = async () => { throw refusal; };

  test("a message: the chairman is told in plain words (never the error's text), and the ledger line says refused and keeps the error", async () => {
    const { ledger, inbound } = core();
    const provider = createFakeProvider();
    const accepted = mint(inbound, messageUpdate(4, "are you there?"));
    const forward = tellingWhenUndelivered({ ledger, send: (message) => provider.send(message), converse: unqueueable });
    await assert.rejects(forward(accepted), /queue could not be reached/);
    assert.equal(provider.sent.length, 1);
    assert.equal(provider.sent[0].text, notReached());
    assert.ok(!/AGENT_ORG_HOST|Error|declaration/.test(provider.sent[0].text), "no error text reaches the chairman (a11ign/a11ign#3538)");
    assert.equal(provider.sent[0].replyTo, String(accepted.messageId));
    const line = readLedgerLines(ledger.path).find((entry) => entry.origin === "converse");
    assert.ok(line, "no converse line was ledgered");
    assert.equal(line.verdict, "refused");
    assert.equal(line.handoff, null);
    assert.match(line.error, /AGENT_ORG_HOST/);
    assert.ok(!JSON.stringify(line).includes("are you there"), "the chairman's words are never in the ledger");
  });

  test("the REAL converse, whose roster read throws, leaves no line of its own, so the listener tells the chairman", async () => {
    const { ledger, inbound } = core();
    const provider = createFakeProvider();
    const send = (/** @type {{ text: string, replyTo?: string }} */ message: { text: string; replyTo?: string; }) => provider.send(message);
    const queue = /** @type {any} */ ({ promptOrQueue: () => 2, run: () => "", NOT_QUEUED_PREFIX: "NOT PROMPTED, AND NOT QUEUED: ", STANCE: { UNDECLARED: "undeclared" }, EXIT: { OK: 0, REFUSED: 1, QUEUED: 2 }, attributed: (/** @type {string} */ text: string) => text, handoffId: () => "h", readHandoffs: () => [] });
    const converse = createConverse({ chairman: CHAIRMAN, queuePath: join(scratch, "queue"), ledger, send, now: () => 1, agents: () => { throw refusal; }, queue });
    await assert.rejects(tellingWhenUndelivered({ ledger, send, converse: converse.forward })(mint(inbound, messageUpdate(7, "hello"))), /queue could not be reached/);
    assert.equal(provider.sent[0].text, "Got it, looking.", "the acknowledgement went first, before the queue threw");
    assert.equal(provider.sent[1].text, notReached());
    assert.equal(readLedgerLines(ledger.path).filter((entry) => entry.origin === "converse").map((entry) => entry.verdict).join(), "refused");
  });

  test("a failure converse DID ledger keeps its own line: the listener neither re-tells the chairman nor ledgers a second", async () => {
    const { ledger, inbound } = core();
    const provider = createFakeProvider();
    const accepted = mint(inbound, messageUpdate(8, "hello"));
    const accounted = async () => {
      ledger.append({ direction: "in", origin: "converse", updateId: accepted.updateId, verdict: "queued" });
      throw new Error("converse: the message was queued but the acknowledgement could not be sent");
    };
    await assert.rejects(tellingWhenUndelivered({ ledger, send: (message) => provider.send(message), converse: accounted })(accepted), /acknowledgement could not be sent/);
    assert.deepEqual(provider.sent, []);
    assert.equal(readLedgerLines(ledger.path).filter((entry) => entry.origin === "converse").length, 1);
  });

  test("when the chairman cannot be told either, that is the error, and the ledger line still says refused", async () => {
    const { ledger, inbound } = core();
    const accepted = mint(inbound, messageUpdate(6, "hello"));
    const forward = tellingWhenUndelivered({ ledger, send: async () => { throw new Error("telegram is down"); }, converse: unqueueable });
    await assert.rejects(forward(accepted), (error) => /could not be told/.test(/** @type {Error} */ (error).message) && /telegram is down/.test(String(/** @type {Error} */ (error).cause)));
    assert.equal(readLedgerLines(ledger.path).find((entry) => entry.origin === "converse")?.verdict, "refused");
  });
});

const NOTICE_HOUR = 60 * 60_000;
const NOTICE_START = Date.parse("2026-12-05T10:00:00Z");
const queueWillNotLoad = async () => { throw new Error("the queue would not load"); };

/** A ledger on a clock the test moves, holding the `refused` line `tellingWhenUndelivered` writes when the notice cannot be sent either (A11-502). */
async function refusedUnsent() {
  nextDir += 1;
  let at = NOTICE_START;
  const ledger = createLedger({ path: join(scratch, `notice-${nextDir}.jsonl`), now: () => at });
  const inbound = createInbound({ ledger, chairman: CHAIRMAN });
  const accepted = mint(inbound, messageUpdate(40, "hello"));
  await assert.rejects(tellingWhenUndelivered({ ledger, send: async () => { throw new Error("telegram is down"); }, converse: queueWillNotLoad })(accepted), /could not be told/);
  return { ledger, accepted, advance: (ms: number) => { at += ms; }, now: () => at, notices: () => readLedgerLines(ledger.path).filter((line) => line.origin === "converse-notice") };
}

/** @param {ReturnType<typeof createInbound>} inbound @param {unknown} update @returns {Readonly<Record<string, any>>} the value the core minted for it */
function mint(inbound: ReturnType<typeof createInbound>, update: unknown): Readonly<Record<string, any>> {
  const handled = inbound.handle(update);
  assert.equal(handled.action, "forward", `the core did not forward ${JSON.stringify(update)}`);
  return /** @type {any} */ (handled).accepted;
}

/** A send that fails `failures` times, then answers; `sent` holds what it was asked to send. */
function flakySend(failures: number) {
  const sent: { text: string; replyTo?: string; }[] = [];
  let left = failures;
  const send = async (message: { text: string; replyTo?: string; }) => {
    sent.push(message);
    if (left > 0) { left -= 1; throw new Error("telegram is down"); }
    return { messageRef: String(800 + sent.length) };
  };
  return { send, sent };
}

describe("A11-502: a notice that could not be sent is sent again", () => {
  test("A11-502: a notice that could not be sent is sent again on the next tick, and recorded once it is", async () => {
    const world = await refusedUnsent();
    const { send, sent } = flakySend(0);
    world.advance(60_000);
    await retryUndeliveredNotices({ ledger: world.ledger, send, now: world.now, log: () => {} });
    assert.deepEqual(sent, [{ text: notReached(), replyTo: String(world.accepted.messageId) }], "the notice, as a reply to the chairman's message");
    assert.deepEqual(world.notices().map(({ updateId, ackRef, attempt }) => ({ updateId, ackRef, attempt })), [{ updateId: world.accepted.updateId, ackRef: "801", attempt: 1 }]);
    world.advance(60_000);
    await retryUndeliveredNotices({ ledger: world.ledger, send, now: world.now, log: () => {} });
    assert.equal(sent.length, 1, "a notice that was sent is not sent again");
  });

  test("A11-502: a notice is tried at most three times, and a ledger line over a day old is not retried", async () => {
    const world = await refusedUnsent();
    const { send, sent } = flakySend(Number.POSITIVE_INFINITY);
    const logged: string[] = [];
    for (let tick = 0; tick < NOTICE_MAX_TRIES + 2; tick += 1) {
      world.advance(60_000);
      await retryUndeliveredNotices({ ledger: world.ledger, send, now: world.now, log: (line) => logged.push(line) });
    }
    assert.equal(sent.length, NOTICE_MAX_TRIES, "three tries, then none");
    assert.deepEqual(world.notices().map((line) => line.attempt), [1, 2, 3]);
    assert.ok(world.notices().every((line) => line.ackRef === null && /telegram is down/.test(String(line.error))));
    assert.deepEqual(logged, [`messaging:listen: the chairman's message ${world.accepted.updateId} was not delivered and could not be acknowledged after 3 tries`], "said once, after the third");

    const stale = await refusedUnsent();
    const late = flakySend(0);
    stale.advance(24 * NOTICE_HOUR + 60_000);
    await retryUndeliveredNotices({ ledger: stale.ledger, send: late.send, now: stale.now, log: () => {} });
    assert.deepEqual(late.sent, [], "a refusal over a day old is not replayed");
    stale.advance(-2 * 60_000);
    await retryUndeliveredNotices({ ledger: stale.ledger, send: late.send, now: stale.now, log: () => {} });
    assert.equal(late.sent.length, 1, "POSITIVE CONTROL: the same line inside the day is retried");
  });

  test("A11-502: a refused message whose notice was sent at the time is not sent again", async () => {
    const { ledger, inbound } = core();
    const told = createFakeProvider();
    await assert.rejects(tellingWhenUndelivered({ ledger, send: (message) => told.send(message), converse: queueWillNotLoad })(mint(inbound, messageUpdate(41, "hello"))), /queue could not be reached/);
    const { send, sent } = flakySend(0);
    await retryUndeliveredNotices({ ledger, send, now: () => 1_700_000_060_000, log: () => {} });
    assert.deepEqual(sent, []);
    assert.equal(told.sent.length, 1, "POSITIVE CONTROL: the notice was sent at the time");
  });

  test("A11-502: converse's own refused line, whose ackRef is its \"Got it\" and not the notice, is not sent a notice again", async () => {
    const world = await refusedUnsent();
    world.ledger.append({ direction: "in", origin: "converse", updateId: 77, messageRef: "977", verdict: "refused", delivery: null, refusals: ["full", "full"], ackRef: null, error: "telegram is down" });
    const { send, sent } = flakySend(0);
    await retryUndeliveredNotices({ ledger: world.ledger, send, now: world.now, log: () => {} });
    assert.deepEqual(sent.map((message) => message.replyTo), [String(world.accepted.messageId)], "only tellingWhenUndelivered's line is retried; converse.ts sends its own notice apart from its ackRef");
  });
});

describe("A11-502: the listener retries on a timer", () => {
  test("A11-502: the listener runs the retry at start and on its timer, and stops it when told to", async () => {
    const world = await refusedUnsent();
    const { send, sent } = flakySend(Number.POSITIVE_INFINITY);
    const controller = new AbortController();
    const stop = startNoticeRetries({ ledger: world.ledger, send, now: world.now, log: () => {}, signal: controller.signal, every: 5 });
    // Bounded wait on the condition, not a fixed sleep: a loaded runner fires the timer later, never less often in the end.
    for (let waited = 0; sent.length < NOTICE_MAX_TRIES && waited < 400; waited += 1) await new Promise((resolve) => { setTimeout(resolve, 5); });
    controller.abort();
    const atStop = sent.length;
    assert.equal(atStop, NOTICE_MAX_TRIES, "the first pass at start and the timer's after it, up to the bound");
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    assert.equal(sent.length, atStop);
    await stop();
    assert.match(SOURCE, /startNoticeRetries\(\{ ledger, send, now, log: err, signal: stopping \}\)/, "the listener starts the retry beside its poll");
    assert.match(SOURCE, /await stopRetries\(\);\n\s*lock\.release\(\);/, "the listener waits for a pass under way before it releases its lock");
  });

  test("A11-502: stopping waits for a pass already under way, so its line is written before the stop returns", async () => {
    const world = await refusedUnsent();
    let release = () => {};
    const slow = async () => { await new Promise<void>((resolve) => { release = resolve; }); return { messageRef: "900" }; };
    const controller = new AbortController();
    const stop = startNoticeRetries({ ledger: world.ledger, send: slow, now: world.now, log: () => {}, signal: controller.signal, every: 60_000 });
    controller.abort();
    let stopped = false;
    const stopping = stop().then(() => { stopped = true; });
    await new Promise((resolve) => { setTimeout(resolve, 10); });
    assert.equal(stopped, false, "the stop waits while the send is under way");
    release();
    await stopping;
    assert.deepEqual(world.notices().map((line) => line.ackRef), ["900"], "the line is on the ledger when the stop returns");
  });
});

/** A project root and home with messaging on, and the two secret files `listen` reads. */
function installation() {
  nextDir += 1;
  const home = join(scratch, `home-${nextDir}`);
  const root = join(scratch, `root-${nextDir}`);
  const secrets = join(home, ".config", "agent-org");
  mkdirSync(secrets, { recursive: true, mode: 0o700 });
  mkdirSync(join(root, ".agent-org"), { recursive: true });
  writeFileSync(join(secrets, "telegram-token"), "123456:fixture-token\n", { mode: 0o600 });
  writeFileSync(join(secrets, "chairman.json"), JSON.stringify(CHAIRMAN), { mode: 0o600 });
  const messaging = { provider: "telegram", tokenFile: "~/.config/agent-org/telegram-token", chairmanFile: "~/.config/agent-org/chairman.json" };
  writeFileSync(join(root, ".agent-org", "project.json"), JSON.stringify({ schema: 1, messaging }));
  return { home, root };
}

/** A fetch that serves `updates` to the first getUpdates, stops the listener on the second, and records each sendMessage's text. */
function telegram(/** @type {unknown[]} */ updates: unknown[]) {
  const controller = new AbortController();
  /** @type {string[]} */ const said: string[] = [];
  let polls = 0;
  const reply = (/** @type {unknown} */ result: unknown) => ({ ok: true, json: async () => ({ ok: true, result }) });
  const nextPoll = () => {
    polls += 1;
    if (polls > 1) controller.abort();
    return polls === 1 ? updates : [];
  };
  const fetch = async (/** @type {string} */ url: string, /** @type {{ body: string }} */ init: { body: string; }) => {
    if (url.endsWith("/getUpdates")) return reply(nextPoll());
    if (url.endsWith("/sendMessage")) said.push(JSON.parse(init.body).text);
    return reply(url.endsWith("/sendMessage") ? { message_id: 700 + said.length } : true);
  };
  return { fetch: /** @type {typeof globalThis.fetch} */ (/** @type {unknown} */ (fetch)), signal: controller.signal, said };
}

/** A GitHub that has no request the chairman's updates could answer, so `answers` calls a plain message not-an-answer and a press unresolvable. */
const github = /** @type {any} */ ({ readRow: async () => { throw new Error("no row is read for an update that answers nothing"); } });
const env = { GH_CONFIG_DIR: "/nowhere" };

describe("the default onForward, through main() (done-when 1 and 2, running)", () => {
  test("an accepted message reaches converse, and a press reaches answers (which says so to the chairman) and not converse", async () => {
    const { home, root } = installation();
    /** @type {string[]} */ const toConverse: string[] = [];
    const wire = telegram([messageUpdate(10, "to ceo"), pressUpdate(11)]);
    /** @type {string[]} */ const lines: string[] = [];
    const converse = async (/** @type {Record<string, any>} */ accepted: Record<string, any>) => { toConverse.push(accepted.text); };
    const code = await main({ root, home, env, github, converse, fetch: wire.fetch, signal: wire.signal, sleep: async () => {}, err: (line) => lines.push(line) });
    assert.equal(code, EXIT.ok, lines.join("\n"));
    assert.deepEqual(toConverse, ["to ceo"]);
    assert.equal(wire.said.length, 1, "the press was answered: the message was conversation, and converse is a recorder here that says nothing");
    assert.match(wire.said[0], /not a request I can resolve/);
    assert.deepEqual(lines.filter((line) => /consumer/.test(line)), []);
  });

  test("a11ign/agent-org#513: --help and an unknown flag print and exit before the config is read, a lock is taken or Telegram is asked; a plain run reaches the fake", async () => {
    const { home, root } = installation();
    /** @type {string[]} */ const requested: string[] = [];
    const run = async (/** @type {string[]} */ argv: string[]) => {
      requested.length = 0;
      /** @type {string[]} */ const out: string[] = [];
      /** @type {string[]} */ const err: string[] = [];
      // The first request stops the listener, as the helper above does on its second: a run that reaches the fake ends, and one that should not is never asked.
      const controller = new AbortController();
      const fetch = /** @type {typeof globalThis.fetch} */ (/** @type {unknown} */ (async (/** @type {string} */ url: string) => {
        requested.push(url);
        controller.abort();
        return { ok: true, json: async () => ({ ok: true, result: [] }) };
      }));
      const code = await main({ argv, root, home, env, github, fetch, signal: controller.signal, sleep: async () => {}, out: (line) => out.push(line), err: (line) => err.push(line) });
      return { code, out, err, reached: requested.length };
    };

    // The control: the same main, the same root and fetch, with no flag. It must reach the fake, or the cases below could pass over an unwired one.
    const control = await run([]);
    assert.ok(control.reached > 0, `a plain run never reached the fake: ${control.err.join("\n")}`);

    for (const argv of [["--help"], ["-h"]]) assertHelpOnly(argv, await run(argv));
    for (const argv of [["--no-such-flag"], ["--root=/elsewhere"], ["stray"], ["--no-such-flag", "--help"]]) assertFlagRefused(argv, await run(argv));
  });

});

type FlagRun = { code: number; out: string[]; err: string[]; reached: number; };

function assertHelpOnly(argv: string[], help: FlagRun) {
  assert.equal(help.reached, 0, `${argv.join(" ")} reached Telegram`);
  assert.deepEqual(help.out, [USAGE]);
  assert.deepEqual(help.err, []);
  assert.equal(help.code, EXIT.ok);
}

function assertFlagRefused(argv: string[], refused: FlagRun) {
  assert.equal(refused.reached, 0, `${argv.join(" ")} reached Telegram`);
  assert.deepEqual(refused.out, []);
  assert.match(refused.err.join("\n"), new RegExp(argv[0].replace(/^-+/, "").replace(/=.*/, "")));
  assert.match(refused.err.join("\n"), /usage: messaging:listen/);
  assert.equal(refused.code, EXIT.refused, `${argv.join(" ")} did not exit with the refused code`);
}

describe("the default onForward, through main() (done-when 1 and 2, running)", () => {
  test("a queue that will not load is told to the chairman through the running listener, and the next update is still handled", async () => {
    const { home, root } = installation();
    const wire = telegram([messageUpdate(20, "first"), pressUpdate(21)]);
    /** @type {string[]} */ const lines: string[] = [];
    const converse = async () => { throw new Error("the declaration cannot be read: set AGENT_ORG_HOST"); };
    await main({ root, home, env, github, converse, fetch: wire.fetch, signal: wire.signal, sleep: async () => {}, err: (line) => lines.push(line) });
    assert.equal(wire.said[0], notReached());
    assert.match(wire.said[1], /not a request I can resolve/, "the press after the refused message was still handled");
    assert.ok(lines.some((line) => /forward failed: the queue could not be reached/.test(line)), lines.join("\n"));
  });
});

const FAKE_VALUE = "zq-fake-value-0";
const MIXED = "Aq9Zx7Lm2Kp4Vb8Nc3Jd5Hs6";
const GITHUB = ["gh", "p_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("");
/** Each of these holds a credential of the row's classes 1 to 3, and each needs the real classifier to refuse it. */
const CREDENTIAL_MESSAGES = [
  `My password is: ${FAKE_VALUE}`, `password is ${FAKE_VALUE}`, `password: ${FAKE_VALUE}`, `password = ${FAKE_VALUE}`, `pw: ${FAKE_VALUE}`, `pwd=${FAKE_VALUE}`, `here's my password ${FAKE_VALUE}`, `my password ${FAKE_VALUE}`,
  `${FAKE_VALUE} is my password`, GITHUB, ["xox", "b-1234567890-abcdefghijkl"].join(""), ["AK", "IA", "ABCDEFGHIJKLMNOP"].join(""), MIXED, `look: ${MIXED} thanks`,
];
/** What of the value must appear nowhere afterwards: the whole, and a piece too long to be a coincidence. */
const FRAGMENTS = [FAKE_VALUE, "zq-fake", "fake-value", GITHUB.slice(0, 20), MIXED, MIXED.slice(4, 14), "abcdefghijkl", "ABCDEFGHIJKLMNOP"];

/** The running loop over real `createInbound`, the real forwarder and the real `converse`, with a recorder at every port that leaves the process. */
async function run(/** @type {string[]} */ texts: string[]) {
  const { ledger, inbound, path } = core();
  const queue = recordingQueue();
  const toAnswers: Record<string,any>[] = /** @type {Record<string, any>[]} */ ([]);
  const provider = createFakeProvider();
  texts.forEach((text, index) => provider.receive(messageUpdate(300 + index, text)));
  const send = (/** @type {{ text: string, replyTo?: string }} */ message: { text: string; replyTo?: string; }) => provider.send(message);
  const conversation = createConverse({ chairman: CHAIRMAN, ledger, send, queue: queue.port, queuePath: "/nowhere/queue.jsonl", agents: () => [{ label: "liaison", status: "idle" }] });
  const answers = { answer: /** @param {Record<string, any>} accepted @returns {Promise<any>} a deliberately partial `Answered` */ async (accepted: Record<string, any>): Promise<any> => { toAnswers.push(accepted); return { action: "not-an-answer" }; } };
  const offsets = { path: "/nowhere/offset", read: () => undefined, write: () => {} };
  await provider.listen({ inbound, offsets, chairman: CHAIRMAN, sleep: async () => {}, onForward: createForwarder({ answers, send, converse: async (accepted) => { await conversation.forward(accepted); }, log: () => {} }) });
  return { queue: queue.calls, toAnswers, wire: { sent: provider.sent, deleted: provider.deleted }, ledgerText: readFileSync(path, "utf8") };
}

/** The queue port as a recorder: every call is kept, and it says QUEUED as the real one does. */
function recordingQueue() {
  /** @type {Record<string, any>[]} */ const calls: Record<string, any>[] = [];
  return {
    calls,
    port: {
      EXIT: { OK: 0, REFUSED: 1, QUEUED: 2 }, STANCE: /** @type {const} */ ({ DECISION: "decision", FYI: "fyi", UNDECLARED: "undeclared", ORDER: "order" }), attributed: (/** @type {string} */ text: string) => text,
      handoffId: () => "handoff/liaison/recorded", readHandoffs: () => [{ id: "handoff/liaison/recorded", session: "liaison", prompt: "" }],
      run: () => "", NOT_QUEUED_PREFIX: "NOT PROMPTED, AND NOT QUEUED: ",
      promptOrQueue(/** @type {Record<string, any>} */ order: Record<string, any>) { calls.push(order); return 2; },
    },
  };
}

/** @returns {{ ledger: ReturnType<typeof createLedger>, inbound: ReturnType<typeof createInbound>, path: string }} a fresh ledger file and the real core over it */
function core(): { ledger: ReturnType<typeof createLedger>; inbound: ReturnType<typeof createInbound>; path: string; } {
  nextDir += 1;
  const path = join(scratch, `ledger-${nextDir}.jsonl`);
  const ledger = createLedger({ path, now: () => 1_700_000_000_000 });
  return { ledger, inbound: createInbound({ ledger, chairman: CHAIRMAN }), path };
}

describe("#3442: a credential reaches neither the queue, the answers path, the ledger nor a quote, read end to end over recording ports", () => {
  test("POSITIVE CONTROL: a benign message IS queued once and answered once, so the empty readings below are not an inert harness", async () => {
    const result = await run(["why did the merge queue stall?"]);
    assert.equal(result.queue.length, 1, "the queue port was called once for the clean message");
    assert.equal(result.toAnswers.length, 1);
    assert.equal(result.wire.deleted.length, 0);
    assert.equal(result.wire.sent.length, 1, "converse's acknowledgement");
  });

  test("every credential message: the queue port is never called, `answers` never sees it, the one reply carries no replyTo, and nothing is written with any part of it", async () => {
    assert.equal(CREDENTIAL_MESSAGES.length, 14, "the population is not empty");
    for (const text of CREDENTIAL_MESSAGES) assertCredentialDropped(text, await run([text]));
  });

  test("a withheld message is told once and the same message resent with 'not a secret' is queued", async () => {
    const withheld = await run([MIXED]);
    assert.match(withheld.wire.sent[0].text, /looks like a credential/);
    const released = await run([`${MIXED} not a secret`]);
    assert.equal(released.queue.length, 1);
    assert.equal(released.wire.deleted.length, 0);
  });

  test("a credential and a benign message in one batch: only the benign one is queued", async () => {
    const result = await run([`password: ${FAKE_VALUE}`, "how is the queue today?"]);
    assert.equal(result.queue.length, 1);
    assert.equal(result.toAnswers.length, 1);
    assert.ok(!JSON.stringify(result.queue).includes(FAKE_VALUE));
  });
});

type CredentialRun = Awaited<ReturnType<typeof run>>;

function assertCredentialDropped(text: string, result: CredentialRun) {
  const label = text.replace(FAKE_VALUE, "<X>").slice(0, 30);
  assert.deepEqual(result.queue, [], `the queue was called for ${label}`);
  assert.deepEqual(result.toAnswers, [], `answers read ${label}`);
  assert.equal(result.wire.deleted.length, 1, `${label} was not deleted from the chat`);
  assert.equal(result.wire.sent.length, 1, `${label}: exactly one reply`);
  assert.equal(Object.hasOwn(result.wire.sent[0], "replyTo") && result.wire.sent[0].replyTo !== undefined, false, `the reply to ${label} quotes the message`);
  assertNoFragmentIn(result, label);
  const lines = result.ledgerText.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(lines.length, 1, "one line: the verdict, and nothing from converse");
  assert.ok(["drop", "withhold"].includes(lines[0].verdict) && lines[0].sha256 === null, `${label}: ${lines[0].verdict}, hash ${lines[0].sha256}`);
}

function assertNoFragmentIn(result: CredentialRun, label: string) {
  for (const fragment of FRAGMENTS) {
    assert.ok(!result.ledgerText.includes(fragment), `the ledger holds ${fragment} after ${label}`);
    assert.ok(!JSON.stringify(result.wire).includes(fragment), `the chat was sent ${fragment} after ${label}`);
  }
}

describe("the unit and the source", () => {
  test("the chairman-listen unit sets AGENT_ORG_HOST to the project's host.json (done-when 3)", () => {
    const lines = UNIT.split("\n").filter((line) => /^Environment=AGENT_ORG_HOST=/.test(line));
    assert.deepEqual(lines, ["Environment=AGENT_ORG_HOST=@@checkout@@/.agent-org/host.json"]);
  });

  test("the default onForward no longer says nothing consumes the update (done-when 4)", () => {
    assert.ok(!/has no consumer yet/.test(SOURCE), "listen.ts went back to dropping accepted updates with a log line");
    assert.match(SOURCE, /onForward \?\? createForwarder\(/, "the default onForward is no longer the forwarder, so this test would pass on a listener that forwards nothing");
    assert.match(SOURCE, /converse: tellingWhenUndelivered\(/, "the converse path is no longer wrapped, so a queue that will not load is dropped again");
  });

  test("the entry point hands main the command line (a11ign/agent-org#513), so the flag test above is of the program that runs", () => {
    assert.match(SOURCE, /await main\(\{ argv: process\.argv\.slice\(2\) \}\)/, "the entry calls main without its argv: --help would run the poller again");
  });
});

describe("a message that can no longer be answered has its keyboard taken off (a11ign/a11ign#3423 done-when 6)", () => {
  /** @param {string | null} clear @returns {{ answer: (accepted: unknown) => Promise<any> }} an answers that replies, naming the message to clear */
  const replying = (clear: string | null): { answer: (accepted: unknown) => Promise<any>; } => ({ answer: async () => ({ action: "reply", text: "That was already answered.", clearKeyboard: clear }) });

  test("the keyboard comes off BEFORE the reply goes, and the control: with nothing to clear no call is made", async () => {
    const { inbound } = core();
    const order: unknown = /** @type {string[]} */ ([]);
    const forward = createForwarder({
      answers: replying(String(REQUEST_MESSAGE)), converse: async () => {}, log: () => {},
      send: async ({ text }) => { order.push(`send ${text}`); }, clearKeyboard: async (ref) => { order.push(`clear ${ref}`); },
    });
    await forward(mint(inbound, pressUpdate(60)));
    assert.deepEqual(order, [`clear ${REQUEST_MESSAGE}`, "send That was already answered."]);

    const quiet: unknown = /** @type {string[]} */ ([]);
    const none = createForwarder({ answers: replying(null), converse: async () => {}, log: () => {}, send: async () => {}, clearKeyboard: async (ref) => { quiet.push(ref); } });
    await none(mint(inbound, pressUpdate(61)));
    assert.deepEqual(quiet, []);
  });

  test("a keyboard that cannot be taken off is logged, and the reply still goes", async () => {
    const { inbound } = core();
    const logged: string[] = /** @type {string[]} */ ([]);
    const sent: unknown = /** @type {string[]} */ ([]);
    const forward = createForwarder({
      answers: replying("501"), converse: async () => {}, log: (line) => logged.push(line),
      send: async ({ text }) => { sent.push(text); }, clearKeyboard: async () => { throw new Error("message to edit not found"); },
    });
    await forward(mint(inbound, pressUpdate(62)));
    assert.deepEqual(sent, ["That was already answered."]);
    assert.match(logged.join("\n"), /could not take the keyboard off message 501: message to edit not found/);
  });

  test("the program takes a keyboard off through the provider's own clearKeyboard (messaging contract 1.1), and a provider without one has no keyboard to clear", async () => {
    const cleared: string[] = [];
    await clearKeyboardOf({ clearKeyboard: async (ref: string) => { cleared.push(ref); } })("501");
    assert.deepEqual(cleared, ["501"], "the positive control: the provider that offers it was asked");
    await assert.doesNotReject(() => clearKeyboardOf({})("501"));
    await assert.rejects(() => clearKeyboardOf({ clearKeyboard: async () => { throw new Error("message to edit not found"); } })("501"), /message to edit not found/, "its failure reaches the forwarder, which logs it and still replies");
  });

  test("the program wires the liaison's order to the answers", () => {
    assert.match(SOURCE, /orders: \{ liaison: \(order\) => conversation\.orderLiaison\(order\) \}/);
  });
});

describe("(#3646) the walk-through's readers are handed the fleet-watch files and the gate record", () => {
  /** A project root whose tracker is declared and whose `runs/` holds the two files `fleet-watch` writes, a poll that has just answered for one worker. */
  function projectWithFleet() {
    const root = join(scratch, `walk-root-${nextDir += 1}`);
    mkdirSync(join(root, ".agent-org"), { recursive: true });
    mkdirSync(join(root, "runs"), { recursive: true });
    writeFileSync(join(root, ".agent-org", "project.json"), JSON.stringify({ schema: 1, tracker: [{ repo: "a11ign/a11ign" }] }));
    const at = Date.now() - 1_000;
    writeFileSync(join(root, "runs", "fleet-watch-state.json"), "{}");
    writeFileSync(join(root, "runs", "fleet-captures-state.json"), JSON.stringify({ since: 1, workers: { "worker-a": { captures: 0, seenAt: at, lastRoseAt: null, rises: [] } } }));
    return root;
  }

  test("{{fleet.workers-up}} is read from the project's runs/, and the gate is not 'named no record': its path is the host's", async () => {
    const lines: unknown = /** @type {string[]} */ ([]);
    const readers = /** @type {NonNullable<Awaited<ReturnType<typeof verifyingReaders>>>} */ (await verifyingReaders({ root: projectWithFleet(), now: Date.now, err: (line) => lines.push(line) }));
    assert.deepEqual((await readers.fleet()).up, ["worker-a"]);
    // Whether the host's record exists is the machine's, so either answer passes; only "this host named none" is the defect.
    const gate = await readers.gate().catch((/** @type {unknown} */ error: unknown) => error);
    assert.doesNotMatch(String(gate), /named no work-tick completion record/);
    assert.deepEqual(lines, []);
  });

  test("CONTROL: the program passes what `hostFiles` named, and not nothing (the readers above would refuse if it did not)", () => {
    assert.match(SOURCE, /createWatchReaders\(trackerRepo\(root\), now, await hostFiles\(/);
  });
});
