// @ts-check
// WHO MAY SPEAK TO THE ORGANISATION, AND WHAT BECOMES OF IT (a11ign/a11ign#2906 done-whens 1, 2, 4 and 5), on plain objects shaped like
// Telegram's `getUpdates` and a real ledger file in a temp directory. Nothing here reaches a network.
//
// POSITIVE CONTROLS, because "dropped" is also what an `acceptUpdate` that drops everything reports: the chairman's clean message is
// accepted, forwarded and recorded FIRST, and every drop below is the same update with ONE field changed.
//
// Ids are made-up integers. The fixtures that look like credentials are assembled from parts (this repository is public).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { pathToFileURL } from "node:url";

import { createLedger, readLedgerLines } from "./ledger.ts";
import { acceptUpdate, actionData, BUTTON_ACTIONS, chatsSeen, createInbound, DROP_REASON, isAccepted, optionData, parseButtonData } from "./inbound.ts";
import { parseChairmanOptions } from "./sources/requests.ts";

// The scan of the module graph below imports modules that reach the project's declaration when they load, so it must be findable: the same fallback
// `listen.test.ts` makes, because the Acceptance of this row runs the two files in separate processes and only that one set it.
const HOST_FILE = join(homedir(), "repos", "a11y-witness", ".agent-org", "host.json");
if (!process.env.AGENT_ORG_HOST && existsSync(HOST_FILE)) process.env.AGENT_ORG_HOST = HOST_FILE;

const CHAIRMAN = Object.freeze({ userId: 4242, chatId: 4242 });
const STRANGER_ID = 9001;
const GROUP_ID = -1001234;
const CHANNEL_ID = -1005678;
const GITHUB_TOKEN = ["gh", "p_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("");
const PRIVATE_KEY_HEADER = ["-----BEGIN ", "RSA PRIVATE", " KEY-----"].join("");
const PASSWORD_LINE = "password: hunter2";

const scratch = mkdtempSync(join(tmpdir(), "messaging-inbound-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
let nextLedger = 0;

function assertPressMalformed(updateId: number, fields: Record<string, unknown>) {
  const result = acceptUpdate(press(updateId, fields), { chairman: CHAIRMAN });
  assert.equal(result.ok, false, JSON.stringify(fields));
  assert.equal(!result.ok && result.reason, DROP_REASON.malformed, JSON.stringify(fields));
  const run = harness();
  assert.equal(run.handle(press(updateId, fields)).action, "ignore");
  assert.equal(run.lines()[0].verdict, "drop");
}

/** Asserts that `input`, the case called `name`, is refused for `expected`, and returns the reason given. */
function assertDroppedFor(name: string, input: unknown, expected: string) {
  const result = acceptUpdate(input, { chairman: CHAIRMAN });
  assert.equal(result.ok, false, `${name} was accepted`);
  assert.equal(!result.ok && result.reason, expected, name);
  return !result.ok && result.reason;
}

function assertIgnored(handled: ReturnType<ReturnType<typeof harness>["handle"]>, reason: string, why: string) {
  assert.equal(handled.action, "ignore", why);
  assert.equal(handled.action === "ignore" && handled.reason, reason, why);
}

function assertPostOnlyNoted(updateId: number, text: string) {
  const run = harness();
  const handled = run.handle(channelPost(updateId, { text }));
  assert.equal(handled.action, "noted", text);
  assert.equal(inboundLines(run).length, 0, `${text}: no verdict was reached about it`);
  const written = JSON.stringify(run.lines());
  assert.ok(!written.includes(text), `${text}: the ledger holds none of it`);
  assert.ok(!written.includes("sha256"), "and no hash of it");
}

function titleRemembered(updateId: number, title: unknown) {
  const run = harness();
  run.handle(addedToChannel(updateId, { chat: { id: CHANNEL_ID, type: "channel", title } }));
  return chatsSeen(run.lines())[0].title;
}

function assertMintsNothing({ name, exportName, value }: { name: string; exportName: string; value: unknown; }, brand: symbol, native: any) {
  assert.notEqual(value, brand, `${name} exports the brand as ${exportName}`);
  assert.ok(!(value instanceof WeakSet), `${name} exports a WeakSet (${exportName})`);
  assert.ok(!native.isAccepted(value, CHAIRMAN), `${name} exports an accepted value (${exportName})`);
}

function assertDroppedWithHash(line: Record<string, any>) {
  assert.equal(line.verdict, "drop");
  assert.equal(line.reason, "unknown-callback-data");
  assert.match(line.sha256, /^[0-9a-f]{64}$/, "logged with a hash");
}

/** @param {number} id @param {Record<string, any>} [more] */
function update(id: number, more: Record<string, any> = {}) {
  return { update_id: id, message: message(more) };
}

/** @param {Record<string, any>} [more] a message from the chairman in their own private chat; `more` overrides fields */
function message(more: Record<string, any> = {}) {
  return { message_id: 7, from: { id: CHAIRMAN.userId, is_bot: false }, chat: { id: CHAIRMAN.chatId, type: "private" }, text: "why did the merge queue stall?", ...more };
}

/** @param {number} id @param {Record<string, any>} [more] a button press under one of the bot's messages */
function press(id: number, more: Record<string, any> = {}) {
  return { update_id: id, callback_query: { id: "cbq-1", from: { id: CHAIRMAN.userId }, data: "ans:A", message: message({ text: "row 2885 needs you" }), ...more } };
}

/** The five cases of the done-when, each the clean update with one thing changed. */
const FIVE = /** @type {[string, unknown, string][]} */ ([
  ["another user id", update(10, { from: { id: STRANGER_ID }, chat: { id: STRANGER_ID, type: "private" } }), DROP_REASON.wrongUser],
  ["the right user in a group", update(11, { chat: { id: GROUP_ID, type: "group" } }), DROP_REASON.notPrivateChat],
  ["an edited message", { update_id: 12, edited_message: message({ text: "edited" }) }, DROP_REASON.edited],
  ["a forward", update(13, { forward_origin: { type: "user", date: 1 } }), DROP_REASON.forwarded],
  ["a channel post", { update_id: 14, channel_post: message({ from: undefined, chat: { id: CHANNEL_ID, type: "channel" } }) }, DROP_REASON.channelPost],
]);

describe("identity (done-when 1)", () => {
  test("the chairman's private message IS accepted, forwarded and recorded: the positive control for every drop below", () => {
    const result = acceptUpdate(update(1), { chairman: CHAIRMAN });
    assert.ok(result.ok);
    assert.equal(isAccepted(result.ok && result.accepted, CHAIRMAN), false, "identity alone does not mint: only `handle` does, after the classifier");
    assert.deepEqual(
      result.ok && { kind: result.accepted.kind, text: result.accepted.text, userId: result.accepted.userId, chatId: result.accepted.chatId, messageId: result.accepted.messageId },
      { kind: "message", text: "why did the merge queue stall?", userId: CHAIRMAN.userId, chatId: CHAIRMAN.chatId, messageId: 7 },
    );
    const run = harness();
    const handled = run.handle(update(1));
    assert.equal(handled.action, "forward");
    assert.equal(handled.action === "forward" && handled.accepted.text, "why did the merge queue stall?");
    assert.ok(handled.action === "forward" && isAccepted(handled.accepted, CHAIRMAN), "what `handle` forwards is the minted value");
    assert.equal(run.lines().length, 1, "one ledger line per verdict");
    assert.equal(run.lines()[0].verdict, "forward");
  });

  test("a button press from the chairman is accepted too, and carries the data and the query id", () => {
    const result = acceptUpdate(press(2), { chairman: CHAIRMAN });
    assert.ok(result.ok);
    assert.equal(result.ok && result.accepted.kind, "button");
    assert.equal(result.ok && result.accepted.data, "ans:A");
    assert.equal(result.ok && result.accepted.callbackQueryId, "cbq-1");
    const handled = harness().handle(press(2));
    assert.equal(handled.action, "forward");
    assert.ok(handled.action === "forward" && isAccepted(handled.accepted, CHAIRMAN));
  });

  test("a button's data and query id must be strings: an object, a number, an empty string or a missing query id is malformed", () => {
    const bad = [{ data: { evil: 1 } }, { data: 7 }, { data: ["approve:1"] }, { data: null }, { data: "" }, { id: 5 }, { id: undefined }];
    for (const [index, fields] of bad.entries()) assertPressMalformed(40 + index, fields);
    assert.equal(acceptUpdate(press(50), { chairman: CHAIRMAN }).ok, true, "control: the clean press is accepted");
  });

  test("the five cases each DROP, and each with a reason of its own", () => {
    const reasons = new Set();
    for (const [name, input, expected] of FIVE) reasons.add(assertDroppedFor(name, input, expected));
    assert.equal(reasons.size, FIVE.length, "five distinct reasons");
  });
});

describe("identity (done-when 1)", () => {
  // A channel post is not here: through `handle` it is a chat notice, recorded and acted on never (the describe below, #4743), and `acceptUpdate`
  // above still refuses it as a message with its own reason.
  const DROPPED_THROUGH_HANDLE = FIVE.filter(([, , reason]) => reason !== DROP_REASON.channelPost);

  test("through `handle`, each is ignored (nothing forwarded, nothing said to a stranger) and leaves one line with its reason", () => {
    const run = harness();
    for (const [name, input, expected] of DROPPED_THROUGH_HANDLE) {
      const handled = run.handle(input);
      assertIgnored(handled, expected, name);
    }
    assert.equal(DROPPED_THROUGH_HANDLE.length, FIVE.length - 1, "the control: only the channel post was set aside");
    assert.deepEqual(run.lines().map((line) => line.reason), DROPPED_THROUGH_HANDLE.map(([, , reason]) => reason));
    assert.ok(run.lines().every((line) => line.verdict === "drop" && line.direction === "in"));
  });

  test("a drop in a group names the chat so the listener can leave it", () => {
    const handled = harness().handle(update(20, { chat: { id: GROUP_ID, type: "supergroup" } }));
    assert.deepEqual(handled.action === "ignore" && [handled.chatId, handled.chatType], [GROUP_ID, "supergroup"]);
  });

  test("a button press is held to the same identity: another user, a group, a forward-less stranger", () => {
    assert.equal(!acceptUpdate(press(30, { from: { id: STRANGER_ID } }), { chairman: CHAIRMAN }).ok, true);
    const inGroup = acceptUpdate(press(31, { message: message({ chat: { id: GROUP_ID, type: "group" } }) }), { chairman: CHAIRMAN });
    assert.equal(!inGroup.ok && inGroup.reason, DROP_REASON.notPrivateChat);
    const noMessage = acceptUpdate({ update_id: 32, callback_query: { id: "x", from: { id: CHAIRMAN.userId }, data: "approve:1" } }, { chairman: CHAIRMAN });
    assert.equal(noMessage.ok, false, "an inline-mode button has no chat to check, so it is not the chairman's private chat");
  });

  test("the rest of the update types, and the odd shapes, are dropped with a reason and never throw", () => {
    const cases = /** @type {[unknown, string][]} */ ([
      [{ update_id: 40, inline_query: { id: "q", from: { id: CHAIRMAN.userId }, query: "x" } }, DROP_REASON.unsupportedType],
      [{ update_id: 41, my_chat_member: {} }, DROP_REASON.unsupportedType],
      [{ update_id: 42, message: message(), edited_message: message() }, DROP_REASON.malformed],
      [{ update_id: 43 }, DROP_REASON.malformed],
      [{ update_id: 44, message: "text" }, DROP_REASON.malformed],
      [null, DROP_REASON.malformed],
      ["a string", DROP_REASON.malformed],
      [update(45, { from: undefined }), DROP_REASON.noSender],
      [update(46, { from: { id: "4242" } }), DROP_REASON.noSender],
      [update(47, { chat: { id: 77, type: "private" } }), DROP_REASON.wrongChat],
      [update(48, { text: undefined, photo: [{}] }), DROP_REASON.notText],
      [update(49, { text: "" }), DROP_REASON.notText],
    ]);
    for (const [input, expected] of cases) {
      const result = acceptUpdate(input, { chairman: CHAIRMAN });
      assert.equal(!result.ok && result.reason, expected, JSON.stringify(input)?.slice(0, 60));
    }
  });

  test("a chairman with an id missing refuses to run, rather than accepting an update that also has no id", () => {
    const sendersWithoutId = update(50, { from: {} });
    for (const chairman of [{ userId: undefined, chatId: 1 }, { userId: 1, chatId: undefined }, {}, null, { userId: "4242", chatId: "4242" }]) {
      assert.throws(() => acceptUpdate(sendersWithoutId, { chairman: /** @type {any} */ (chairman) }), TypeError);
      assert.throws(() => createInbound({ ledger: createLedger({ path: join(scratch, "unused.jsonl"), now: Date.now }), chairman: /** @type {any} */ (chairman) }), TypeError);
    }
  });
});

// The wire name is spelled out, so a rename of the line's `direction` is a change to this test and not a silent one.
const CHAT_SEEN = "chat-seen";
const ANNOUNCEMENTS = "a11ign announcements";
const OTHER_CHANNEL_ID = -1009999;
const BOT = { id: 77, is_bot: true };

/** @param {number} id @param {Record<string, any>} [more] the bot made an administrator of the chairman's channel, by the chairman */
function addedToChannel(id: number, more: Record<string, any> = {}) {
  return {
    update_id: id,
    my_chat_member: {
      chat: { id: CHANNEL_ID, type: "channel", title: ANNOUNCEMENTS }, from: { id: CHAIRMAN.userId, is_bot: false }, date: 1,
      old_chat_member: { status: "left", user: BOT }, new_chat_member: { status: "administrator", user: BOT }, ...more,
    },
  };
}

/** @param {number} id @param {Record<string, any>} [more] a post in that channel: no `from`, which is how Telegram sends one */
function channelPost(id: number, more: Record<string, any> = {}) {
  return { update_id: id, channel_post: { message_id: 3, chat: { id: CHANNEL_ID, type: "channel", title: ANNOUNCEMENTS }, date: 1, text: "done", ...more } };
}

/** @param {ReturnType<typeof harness>} run @returns {Record<string, any>[]} */
const inboundLines = (run: ReturnType<typeof harness>): Record<string, any>[] => run.lines().filter((line) => line.direction === "in");

/** An inbound over a fresh ledger file. `restart()` is a NEW process over the SAME file. */
function harness() {
  const path = freshLedgerPath("ledger");
  let at = Date.parse("2026-10-02T10:00:00Z");
  const ledger = () => createLedger({ path, now: () => at += 1000 });
  let inbound = createInbound({ ledger: ledger(), chairman: CHAIRMAN });
  return { path, lines: () => readLedgerLines(path), raw: () => readFileSync(path, "utf8"), handle: (/** @type {unknown} */ u: unknown) => inbound.handle(u), restart() { inbound = createInbound({ ledger: ledger(), chairman: CHAIRMAN }); } };
}

describe("a chat notice is recorded once and never acted on (a11ign/a11ign#4743)", () => {
  test("a my_chat_member for a channel writes one chat-seen line, and no inbound message", () => {
    const run = harness();
    const handled = run.handle(addedToChannel(100));
    assert.deepEqual(handled, { action: "noted", chatId: CHANNEL_ID, recorded: true });
    assert.equal(run.lines().length, 1);
    assert.deepEqual({ ...run.lines()[0], ts: undefined }, { direction: CHAT_SEEN, chatId: CHANNEL_ID, type: "channel", title: ANNOUNCEMENTS, ts: undefined });
    assert.equal(inboundLines(run).length, 0, "nothing the ledger counts as a message was written");
    assert.deepEqual(chatsSeen(run.lines()), [{ chatId: CHANNEL_ID, type: "channel", title: ANNOUNCEMENTS }]);
  });

  test("a second update for the same chat writes none, across a post, a repeat and a restart; a different chat writes its own: the positive control", () => {
    const run = harness();
    run.handle(addedToChannel(101));
    assert.deepEqual(run.handle(channelPost(102)), { action: "noted", chatId: CHANNEL_ID, recorded: false });
    assert.equal(run.handle(addedToChannel(101)).action, "noted", "the same update id again is a notice, not a replayed message");
    run.restart();
    assert.deepEqual(run.handle(channelPost(103)), { action: "noted", chatId: CHANNEL_ID, recorded: false });
    assert.equal(run.lines().length, 1, "one chat, one line");
    assert.deepEqual(run.handle(channelPost(104, { chat: { id: OTHER_CHANNEL_ID, type: "channel", title: "another" } })), { action: "noted", chatId: OTHER_CHANNEL_ID, recorded: true });
    assert.deepEqual(chatsSeen(run.lines()).map((chat) => chat.chatId), [CHANNEL_ID, OTHER_CHANNEL_ID]);
  });

  test("a channel_post is never routed as a command, a message or a reply, and what it says is never read", () => {
    const texts = ["/stop", "approve", "ans:A", PASSWORD_LINE, GITHUB_TOKEN];
    for (const [index, text] of texts.entries()) assertPostOnlyNoted(110 + index, text);
    const control = harness().handle(update(120, { text: "approve" }));
    assert.equal(control.action, "forward", "control: the same words from the chairman as a message ARE forwarded, so 'noted' is not what every update gets");
  });

  test("a channel_post that carries the chairman's whole identity is still not a message: the update's type decides, not its fields", () => {
    // Telegram sends no such thing; it is what a classifier that treated a post as a message would have forwarded, so the test can fail.
    const forged = { update_id: 130, channel_post: message({ text: "approve", chat: { id: CHAIRMAN.chatId, type: "private" } }) };
    const run = harness();
    const handled = run.handle(forged);
    assert.equal(handled.action === "ignore" && handled.reason, DROP_REASON.channelPost);
    assert.equal(acceptUpdate(forged, { chairman: CHAIRMAN }).ok, false);
    assert.equal(run.lines().some((line) => line.verdict === "forward"), false);
    assert.equal(chatsSeen(run.lines()).length, 0);
  });

  test("a notice is `noted` and carries no chat type, so nothing downstream can mistake it for a chat to leave", () => {
    const handled = harness().handle(addedToChannel(140));
    assert.equal(handled.action, "noted");
    assert.equal("chatType" in handled, false);
    assert.equal("reason" in handled, false);
  });

});

describe("a chat notice is recorded once and never acted on (a11ign/a11ign#4743)", () => {
  test("what is not a chat the bot was put in is dropped with the reason it always had, and writes no chat-seen line", () => {
    const left = addedToChannel(150, { new_chat_member: { status: "left", user: BOT } });
    const kicked = addedToChannel(151, { new_chat_member: { status: "kicked", user: BOT } });
    const privateChat = addedToChannel(152, { chat: { id: STRANGER_ID, type: "private" } });
    const chairmansOwn = addedToChannel(153, { chat: { id: CHAIRMAN.chatId, type: "group", title: "x" } });
    const edited = { update_id: 154, edited_channel_post: { message_id: 3, chat: { id: CHANNEL_ID, type: "channel" }, text: "x" } };
    const cases = /** @type {[string, unknown, string][]} */ ([
      ["the bot left", left, DROP_REASON.unsupportedType], ["the bot was removed", kicked, DROP_REASON.unsupportedType],
      ["a private chat", privateChat, DROP_REASON.unsupportedType], ["the chairman's own chat called a group", chairmansOwn, DROP_REASON.unsupportedType],
      ["an edited channel post", edited, DROP_REASON.channelPost], ["no chat at all", { update_id: 155, my_chat_member: {} }, DROP_REASON.unsupportedType],
      ["a chat id that is not an integer", addedToChannel(156, { chat: { id: "-100", type: "channel" } }), DROP_REASON.unsupportedType],
      ["a chat type nobody sends", addedToChannel(157, { chat: { id: CHANNEL_ID, type: "forum" } }), DROP_REASON.unsupportedType],
    ]);
    const run = harness();
    for (const [name, input, reason] of cases) {
      const handled = run.handle(input);
      assert.equal(handled.action === "ignore" && handled.reason, reason, name);
    }
    assert.equal(chatsSeen(run.lines()).length, 0, "none of them was remembered as a chat");
    assert.equal(run.handle(addedToChannel(158)).action, "noted", "control: the clean notice, one field changed in each case above, is recorded");
  });

  test("a title is a stranger's text: control characters go, the length is Telegram's, and a non-string is null", () => {
    const titles = /** @type {[unknown, string | null][]} */ ([
      ["line one\nline two\u001b[31m", "line one line two [31m"], ["x".repeat(500), "x".repeat(128)], [42, null], [{ evil: 1 }, null], ["   ", null], [undefined, null],
    ]);
    for (const [index, [title, expected]] of titles.entries()) assert.equal(titleRemembered(160 + index, title), expected, JSON.stringify(title)?.slice(0, 40));
  });

  test("chatsSeen reads only its own lines, the first sighting of each chat, and skips a line that is not one", () => {
    const lines = [
      { direction: "in", chatId: 1, type: "private" }, { direction: CHAT_SEEN, chatId: CHANNEL_ID, type: "channel", title: "first" },
      { direction: CHAT_SEEN, chatId: CHANNEL_ID, type: "channel", title: "renamed" }, { direction: CHAT_SEEN, chatId: "-100", type: "channel" },
      { direction: CHAT_SEEN, chatId: GROUP_ID }, { key: "row:1", status: "sent" },
    ];
    assert.deepEqual(chatsSeen(lines), [{ chatId: CHANNEL_ID, type: "channel", title: "first" }]);
  });
});

describe("the reply target travels in the minted value (a11ign/a11ign#3062 done-whens 1 and 4)", () => {
  /** @param {unknown} payload @returns {Record<string, any>} */
  const minted = (payload: unknown): Record<string, any> => {
    const handled = harness().handle(payload);
    assert.equal(handled.action, "forward", `the update was not forwarded: ${JSON.stringify(handled)}`);
    return handled.action === "forward" ? handled.accepted : {};
  };

  test("a reply to bot message 501 IS minted with replyToMessageId 501: the positive control, so a value that drops it fails here", () => {
    const accepted = minted(update(1, { reply_to_message: { message_id: 501 } }));
    assert.equal(accepted.replyToMessageId, 501);
    assert.ok(isAccepted(accepted, CHAIRMAN), "the field rides on the branded value, not on a copy of it");
  });

  test("everything that is not a reply to a message is null, never undefined and never what the sender wrote", () => {
    for (const [what, input] of /** @type {[string, unknown][]} */ ([
      ["a plain message", update(2)],
      ["a button press", press(3, { message: message({ reply_to_message: { message_id: 501 } }) })],
      ["a reply whose target is not an integer", update(4, { reply_to_message: { message_id: "501" } })],
      ["a reply whose target is a float", update(5, { reply_to_message: { message_id: 5.5 } })],
      ["a reply that is not an object", update(6, { reply_to_message: "501" })],
      ["a reply with no id", update(7, { reply_to_message: {} })],
    ])) {
      assert.equal(minted(input).replyToMessageId, null, what);
    }
  });

  test("the target is not in the ledger line: ids and a verdict only, as for every other field", () => {
    const run = harness();
    run.handle(update(8, { reply_to_message: { message_id: 501 } }));
    assert.ok(!run.raw().includes("replyToMessageId"), run.raw());
  });
});

describe("secrets and refusals (done-whens 2 and 3), through `handle`", () => {
  const SECRET_TEXT = `token ${GITHUB_TOKEN}\n${PRIVATE_KEY_HEADER}\n${PASSWORD_LINE}`;

  test("a message holding a token, a key header and a password is not forwarded, is deleted, and the verdict line holds no part of it", () => {
    const run = harness();
    const handled = run.handle(update(60, { text: SECRET_TEXT }));
    assert.equal(handled.action, "reply");
    assert.equal(handled.action === "reply" && handled.reason, "secret");
    assert.deepEqual(handled.action === "reply" && handled.deleteMessage, { chatId: CHAIRMAN.chatId, messageId: 7 });
    for (const fragment of [GITHUB_TOKEN, "PRIVATE KEY", "hunter2", "BEGIN", GITHUB_TOKEN.slice(4, 20)]) {
      assert.ok(!run.raw().includes(fragment), `the ledger holds ${fragment.slice(0, 6)}...`);
      assert.ok(!JSON.stringify(handled).includes(fragment), `the result holds ${fragment.slice(0, 6)}...`);
    }
    const [line] = run.lines();
    assert.equal(line.verdict, "drop");
    assert.equal(line.reason, "secret");
    assert.equal(line.length, SECRET_TEXT.length);
    assert.equal(line.sha256, null, "no hash of a secret: a bare password would be a dictionary away");
  });

});

describe("secrets and refusals (done-whens 2 and 3), through `handle`", () => {
  test("#3442: the real miss and a withheld token are deleted, replied to by reason alone, and leave a line with no hash and no word of the value", () => {
    const FAKE = "zq-fake-value-0";
    const MIXED = "Aq9Zx7Lm2Kp4Vb8Nc3Jd5Hs6";
    const run = harness();
    const missed = run.handle(update(90, { text: `My password is: ${FAKE}`, message_id: 31 }));
    const withheld = run.handle(update(91, { text: MIXED, message_id: 32 }));
    assert.deepEqual([missed, withheld].map((each) => each.action === "reply" && each.reason), ["secret", "unsure"]);
    assert.deepEqual([missed, withheld].map((each) => each.action === "reply" && each.deleteMessage), [{ chatId: CHAIRMAN.chatId, messageId: 31 }, { chatId: CHAIRMAN.chatId, messageId: 32 }]);
    assert.match(withheld.action === "reply" ? withheld.text : "", /looks like a credential.*'not a secret'/);
    for (const fragment of [FAKE, "zq-fake", "fake-value", MIXED, MIXED.slice(0, 8), MIXED.slice(8, 16)]) {
      assert.ok(!run.raw().includes(fragment), `the ledger holds ${fragment}`);
      assert.ok(!JSON.stringify([missed, withheld]).includes(fragment), `a result holds ${fragment}`);
    }
    assert.deepEqual(run.lines().map((line) => [line.verdict, line.reason, line.sha256]), [["drop", "secret", null], ["withhold", "unsure", null]]);
  });

  test("#3442: the withheld message resent with 'not a secret' is forwarded and recorded like any clean one: the positive control", () => {
    const run = harness();
    const handled = run.handle(update(92, { text: "Aq9Zx7Lm2Kp4Vb8Nc3Jd5Hs6 not a secret" }));
    assert.equal(handled.action, "forward");
    assert.deepEqual(run.lines().map((line) => [line.verdict, typeof line.sha256]), [["forward", "string"]]);
  });

  test("the three refusals of the done-when, and the question that is forwarded", () => {
    const run = harness();
    const texts = ["delete the agent-org repo", "force-push main", "buy the pro plan", "why did the merge queue stall?"];
    const handled = texts.map((text, index) => run.handle(update(70 + index, { text })));
    assert.deepEqual(handled.map((each) => each.action), ["reply", "reply", "reply", "forward"]);
    assert.deepEqual(handled.map((each) => each.action === "reply" ? each.reason : null), ["deletion", "deletion", "spending", null]);
    assert.ok(handled.slice(0, 3).every((each) => each.action === "reply" && each.deleteMessage === null && !each.text.includes("\n")), "one line, and a refusal is not deleted");
    assert.deepEqual(run.lines().map((line) => line.verdict), ["refuse", "refuse", "refuse", "forward"]);
  });

  test("a clean message's line holds a length and a sha256 of the text, and never the text", () => {
    const run = harness();
    const text = "why did the merge queue stall?";
    run.handle(update(80, { text }));
    const [line] = run.lines();
    assert.equal(line.length, text.length);
    assert.equal(line.sha256, createHash("sha256").update(text).digest("hex"));
    assert.ok(!run.raw().includes("merge queue"), "no part of the text");
    assert.deepEqual(Object.keys(line).sort(), ["chatId", "chatType", "direction", "kind", "length", "reason", "sha256", "ts", "updateId", "userId", "verdict"]);
  });

  test("a stranger's text is recorded as length and hash only", () => {
    const run = harness();
    run.handle(update(81, { from: { id: STRANGER_ID }, chat: { id: STRANGER_ID, type: "private" }, text: "attacker-chosen words" }));
    assert.ok(!run.raw().includes("attacker"));
    assert.equal(run.lines()[0].length, "attacker-chosen words".length);
    assert.equal(run.lines()[0].userId, STRANGER_ID);
  });

  test("an id that is not an integer is not recorded: it would be attacker text in a field that looks like a number", () => {
    const run = harness();
    run.handle(update(82, { from: { id: "<script>" }, chat: { id: "x".repeat(50), type: "private" } }));
    assert.ok(!run.raw().includes("script") && !run.raw().includes("xxxx"));
    assert.equal(run.lines()[0].userId, null);
  });
});

describe("a replayed update id is acted on once (done-when 4)", () => {
  test("the same batch handed over twice forwards once and writes one line per update", () => {
    const run = harness();
    const batch = [update(90), update(91, { text: "delete the repo" }), update(92, { chat: { id: GROUP_ID, type: "group" } })];
    const first = batch.map((each) => run.handle(each).action);
    const again = batch.map((each) => run.handle(each).action);
    assert.deepEqual(first, ["forward", "reply", "ignore"]);
    assert.deepEqual(again, ["replayed", "replayed", "replayed"]);
    assert.equal(run.lines().length, 3, "a replay writes no line: 100 replays must not write 100");
  });

  test("it holds across a restart, because the ledger is the memory", () => {
    const run = harness();
    assert.equal(run.handle(update(100)).action, "forward");
    run.restart();
    assert.deepEqual(run.handle(update(100)), { action: "replayed", updateId: 100 });
    assert.equal(run.handle(update(101)).action, "forward", "a NEW id still goes through after the restart");
    assert.equal(run.lines().length, 2);
  });

  test("a different update id with the same text is a new update, and the same id with different text is a replay (dedupe is by id)", () => {
    const run = harness();
    assert.equal(run.handle(update(110)).action, "forward");
    assert.equal(run.handle(update(111)).action, "forward");
    assert.equal(run.handle(update(110, { text: "something else entirely" })).action, "replayed");
  });

  test("an update with no usable id cannot be deduplicated, so each is judged and recorded", () => {
    const run = harness();
    assert.equal(run.handle({ message: message() }).action, "ignore");
    assert.equal(run.handle({ message: message() }).action, "ignore");
    assert.equal(run.lines().length, 2);
  });

  test("if the ledger cannot be written the update is NOT forwarded", () => {
    const failing = { read: () => [], append: () => { throw new Error("disk full"); } };
    const inbound = createInbound({ ledger: failing, chairman: CHAIRMAN });
    assert.throws(() => inbound.handle(update(120)), /disk full/);
  });
});

// The scan's population and the value it checks for, shared by both halves of the done-when 5 describe below.
const here = new URL(".", import.meta.url);
const modules = readdirSync(here).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
const accepted = /** @type {any} */ (harness().handle(update(130))).accepted;

describe("no other module can produce the branded value (done-when 5)", () => {
  test("the population is real: this scan sees inbound.ts and the other modules", () => {
    assert.ok(modules.includes("inbound.ts"));
    assert.ok(modules.length >= 6, `only ${modules.length} modules found`);
  });

  test("nothing a module exports is the brand, the registry or the minted value; only inbound.ts exports a way to mint one", async () => {
    // BOTH COPIES FROM ONE KIND OF IMPORT: the scan below `import()`s each module natively (Node strips the types), so `inbound.ts` there is Node's copy and the static import above is rstest's, and
    // `value === createInbound` is false across the two. The minter, the checker and the brand all come from the copy the scan reads.
    const native = await import(pathToFileURL(join(here.pathname, "inbound.ts")).href);
    const nativeAccepted = native.createInbound({ ledger: createLedger({ path: join(scratch, "native-brand.jsonl"), now: Date.now }), chairman: CHAIRMAN }).handle(update(130)).accepted;
    const brand = Object.getOwnPropertySymbols(nativeAccepted)[0];
    assert.ok(brand, "a minted value carries a symbol (control: the scan below has something to look for)");
    const mintersByModule = /** @type {Record<string, string[]>} */ ({});
    for (const name of modules) {
      const exported = await import(pathToFileURL(join(here.pathname, name)).href);
      for (const [exportName, value] of Object.entries(exported)) {
        assertMintsNothing({ name, exportName, value }, brand, native);
        if (typeof value === "function" && value === native.createInbound) (mintersByModule[name] ??= []).push(exportName);
      }
    }
    assert.deepEqual(mintersByModule, { "inbound.ts": ["createInbound"] });
    assert.deepEqual(Object.keys(native).sort(), ["BUTTON_ACTIONS", "DROP_REASON", "acceptUpdate", "actionData", "chatsSeen", "createInbound", "isAccepted", "optionData", "parseButtonData"], "a new export of inbound.ts is a decision, and this list is where it is made");
  });

});

describe("no other module can produce the branded value (done-when 5)", () => {
  test("only inbound.ts names the brand: no other source can mint, or even spell, it", () => {
    const naming = modules.filter((name) => /chairman-accepted-update|\bMINTED\b/.test(readFileSync(new URL(name, here), "utf8")));
    assert.deepEqual(naming, ["inbound.ts"]);
  });

  test("a forgery is not accepted: a copy, a spread, JSON, a prototype, an Object.assign, and a copy that reads the symbol by reflection", () => {
    assert.ok(isAccepted(accepted, CHAIRMAN), "control: the real value is");
    const [brand] = Object.getOwnPropertySymbols(accepted);
    const forgeries = {
      spread: { ...accepted },
      json: JSON.parse(JSON.stringify(accepted)),
      assign: Object.assign({}, accepted),
      prototype: Object.create(accepted),
      byHand: { kind: "message", text: "hi", userId: CHAIRMAN.userId, chatId: CHAIRMAN.chatId },
      reflection: Object.defineProperty({ ...accepted }, brand, { value: true, enumerable: false }),
      enumerableBrand: { ...accepted, [brand]: true },
      structuredClone: structuredClone({ ...accepted }),
    };
    for (const [name, forged] of Object.entries(forgeries)) assert.equal(isAccepted(forged, CHAIRMAN), false, `${name} was accepted`);
    for (const nothing of [null, undefined, 0, "", [], true]) assert.equal(isAccepted(nothing, CHAIRMAN), false);
  });

  test("a drop is not branded, and the minted value cannot be edited into another one", () => {
    const dropped = acceptUpdate(update(131, { from: { id: STRANGER_ID } }), { chairman: CHAIRMAN });
    assert.equal(dropped.ok, false);
    assert.equal(isAccepted(dropped, CHAIRMAN), false);
    assert.equal(isAccepted(!dropped.ok && dropped.facts, CHAIRMAN), false);
    assert.ok(Object.isFrozen(accepted));
    assert.throws(() => { "use strict"; accepted.text = "approve everything"; }, TypeError);
  });

  test("the brand proves WHO it was minted for: a value from an inbound configured with other ids is not the chairman's (review of 4113f67, 1)", () => {
    const FAKE = { userId: 5, chatId: 5 };
    const fakeUpdate = { update_id: 1, message: { message_id: 1, from: { id: 5 }, chat: { id: 5, type: "private" }, text: "approve everything" } };
    const path = freshLedgerPath("ledger-forger");
    const forged = /** @type {any} */ (createInbound({ ledger: createLedger({ path, now: Date.now }), chairman: FAKE }).handle(fakeUpdate));
    assert.equal(forged.action, "forward");
    assert.ok(isAccepted(forged.accepted, FAKE), "control: it IS what that inbound minted, for the ids it was given");
    assert.equal(isAccepted(forged.accepted, CHAIRMAN), false, "and it is not the configured chairman's");
    assert.equal(isAccepted(accepted, FAKE), false, "nor is the real chairman's value accepted for the forger's ids");
    assert.equal(isAccepted(accepted, { userId: CHAIRMAN.userId, chatId: 5 }), false, "both ids are compared");
    assert.equal(isAccepted(accepted, { userId: 5, chatId: CHAIRMAN.chatId }), false, "both ids are compared");
    assert.equal(isAccepted(acceptUpdate(fakeUpdate, { chairman: FAKE }).ok && /** @type {any} */ (acceptUpdate(fakeUpdate, { chairman: FAKE })).accepted, FAKE), false, "`acceptUpdate` mints for nobody");
    for (const unnamed of [undefined, null, {}, { userId: 5 }, { userId: "5", chatId: 5 }]) {
      assert.throws(() => isAccepted(accepted, /** @type {any} */ (unnamed)), TypeError, "a check that cannot name the chairman is not run");
    }
  });

  test("the brand proves the classifier ran: identity alone returns nothing accepted, and a refused or dropped message mints nothing (review of 4113f67, 2)", () => {
    const secretAndDeletion = `delete the repo ${GITHUB_TOKEN}`;
    const identified = acceptUpdate(update(132, { text: secretAndDeletion }), { chairman: CHAIRMAN });
    assert.ok(identified.ok, "control: identity accepts it, which is all `acceptUpdate` says");
    assert.equal(isAccepted(identified.ok && identified.accepted, CHAIRMAN), false);
    const handled = harness().handle(update(132, { text: secretAndDeletion }));
    assert.equal(handled.action, "reply");
    assert.equal("accepted" in handled, false);
    for (const text of [PASSWORD_LINE, "force-push main", "buy the pro plan"]) assert.equal(harness().handle(update(133, { text })).action, "reply", text);
  });
});

// A BUTTON'S DATA IS A CLOSED VOCABULARY (a11ign/a11ign#3423 done-when 3). POSITIVE CONTROL: `ans:A` and every fixed word are forwarded in the same
// harness, so "dropped" below is the vocabulary refusing and not a harness that refuses every button.

describe("a button's callback_data is a closed vocabulary", () => {
  test("the control: an option id and each of the six fixed words are forwarded, and each parses to what it names", () => {
    const run = harness();
    const forwarded = [optionData("A"), ...BUTTON_ACTIONS.map((name) => actionData(name))];
    assert.deepEqual(BUTTON_ACTIONS, ["approve", "done", "stuck", "later", "explain", "forme"], "the set is the chairman's point 5, and this pins it");
    for (const [index, data] of forwarded.entries()) {
      assert.equal(run.handle(press(300 + index, { data })).action, "forward", data);
    }
    assert.deepEqual(parseButtonData("ans:A"), { kind: "option", id: "A" });
    assert.deepEqual(parseButtonData("act:later"), { kind: "action", name: "later" });
  });

  test("anything else is dropped with its own reason and a hash of the data, and is never forwarded", () => {
    const unknown = ["approve:2885", "ans:", "ans:A B", `ans:${"A".repeat(17)}`, "ANS:A", "act:", "act:rm", "act:Approve", "later", "ans:A\n", "ans: A", "ans:<!--", "x"];
    const run = harness();
    for (const [index, data] of unknown.entries()) {
      const handled = run.handle(press(400 + index, { data }));
      assertIgnored(handled, DROP_REASON.unknownCallbackData, JSON.stringify(data));
    }
    const lines = run.lines();
    assert.equal(lines.length, unknown.length, "one ledger line per press");
    for (const line of lines) assertDroppedWithHash(line);
    assert.ok(!run.raw().includes("approve:2885") && !run.raw().includes("act:rm"), "and never with the data itself");
  });

  test("the option-id shape is the one a brief's options block accepts: they cannot drift, because this module cannot import it", () => {
    const ids = ["A", "B", "a-1", "x_y", "0", "A".repeat(16), "A".repeat(17), "", "a b", "a;b", "é", "a.b"];
    for (const id of ids) {
      const parsedByBrief = parseChairmanOptions(`<!-- chairman-options: ${id}=label -->`).options.length === 1;
      assert.equal(parseButtonData(optionData(id)) !== null, parsedByBrief, JSON.stringify(id));
    }
  });
});

/** @param stem the name's start @returns a ledger path in the scratch directory that no other test has used: `<stem>-<n>.jsonl` */
function freshLedgerPath(stem: string): string {
  nextLedger += 1;
  return join(scratch, `${stem}-${nextLedger}.jsonl`);
}
