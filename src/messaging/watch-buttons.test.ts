// @ts-check
// BUTTONS (a11ign/a11ign#3423): the whole loop from a drawn button to the press that answers it, over the in-memory provider (the Telegram wire shape of the
// keyboard is `plugins/telegram`'s own test), the real inbound and the real answers. The watch's request source, which drew the buttons and held a snoozed
// request back, is gone (A11-502); the first message here is sent by the test's own brief source (`brief-source.test.support.ts`).

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { createInbound } from "./inbound.ts";
import { createAnswers } from "./answers.ts";
import { createFakeProvider } from "./fake-provider.ts";
import { createLedger, readLedgerLines } from "./ledger.ts";
import { NEEDS_CHAIRMAN, type RequestRow } from "./sources/requests.ts";
import { runWatch } from "./watch.ts";
import { briefSource } from "./brief-source.test.support.ts";

const REPO = "a11ign/a11ign";
const ROW = 3423;
const KEY = `request:${REPO}#${ROW}`;
const START = Date.parse("2026-10-04T09:00:00Z");
const CHAIRMAN = Object.freeze({ userId: 4242, chatId: 4242 });

const REQUIRED = [
  "What is happening: the buttons are not drawn", "Ask: pick one", "Only you because: it is a publish decision", "Checked: 09:00Z, gh api printed false",
  "How long: two minutes", "Unblocks: the next row",
];
const WITH_OPTIONS = [...REQUIRED, "Recommend: A, publish now", "Trade-off: A costs a day"].join("\n");
const WITHOUT_OPTIONS = [...REQUIRED, "Not the chairman's Claude session because: it is a decision only he can make"].join("\n");


/** The in-memory provider, with message ids a Telegram chat would give (a press names its message by an integer). */
function numericProvider() {
  const inner = createFakeProvider({ capabilities: { edit: false, pin: false } });
  let next = 500;
  return { ...inner, async send(message: any) { await inner.send(message); next += 1; return { messageRef: String(next), silent: false }; } };
}

const scratch = mkdtempSync(join(tmpdir(), "messaging-watch-buttons-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
let nextLedger = 0;

/** The chairman's press under bot message `messageId`. @param {number} id @param {string} data @param {string} messageId */
const press = (id: number, data: string, messageId: string) => ({
  update_id: id, callback_query: { id: `cbq-${id}`, from: { id: CHAIRMAN.userId }, data, message: { message_id: Number(messageId), chat: { id: CHAIRMAN.chatId, type: "private" } } },
});

/** @param {ReturnType<typeof watcher>} rig @param {Record<string, any>} github @returns {{ press: (data: string, id: number) => Promise<any> }} the listener's half, over the same ledger */
function listener(rig: ReturnType<typeof watcher>, github: Record<string, any>): { press: (data: string, id: number) => Promise<any>; } {
  const inbound = createInbound({ ledger: rig.ledger(), chairman: CHAIRMAN });
  const answers = createAnswers({ ledger: rig.ledger(), github: /** @type {import("./answers.ts").GithubWriter} */ (github), chairman: CHAIRMAN, answerLabel: "answer:ceo", now: rig.now });
  return {
    async press(data, id) {
      const messageId = rig.lines().find((line) => line.key === KEY && line.status === "sent")?.providerMessageId;
      const handled = /** @type {any} */ (inbound.handle(press(id, data, messageId)));
      assert.equal(handled.action, "forward", JSON.stringify(handled));
      return answers.answer(handled.accepted);
    },
  };
}

/** A watcher over one ledger file on a clock the test owns. @param {{ rows: Record<string, unknown>[], provider: any }} input */
function watcher({ rows, provider }: { rows: Record<string, unknown>[]; provider: any; }) {
  let at = START;
  const path = join(scratch, `ledger-${nextLedger += 1}.jsonl`);
  const ledger = () => createLedger({ path, now: () => at });
  return {
    path, ledger, provider,
    advance: (/** @type {number} */ ms: number) => { at += ms; },
    now: () => at,
    pass: () => runWatch({ github: {}, provider, ledger: ledger(), now: () => at, repo: REPO, summary: null, sources: [briefSource(REPO, () => rows as RequestRow[])] }),
    lines: () => readLedgerLines(path),
  };
}

/** @returns {Record<string, any>} a writer over one row that is asking, recording nothing it must not */
function rowWriter(): Record<string, any> {
  const labels = new Set(["ready", NEEDS_CHAIRMAN]);
  return {
    readRow: async () => ({ state: "OPEN", labels: [...labels], comments: /** @type {any[]} */ (row({ withOptions: true }).comments) }),
    comment: async () => {}, removeLabel: async (/** @type {any} */ _row: any, /** @type {string} */ label: string) => { labels.delete(label); }, addLabel: async (/** @type {any} */ _row: any, /** @type {string} */ label: string) => { labels.add(label); },
  };
}

/** @returns {Record<string, unknown>} a labelled row whose newest brief is complete, with the chairman's options in it when `withOptions` */
function row({ withOptions = false }: { withOptions?: boolean } = {}): Record<string, unknown> {
  const head = withOptions ? "**ceo — BRIEF for the chairman: decide.**\n<!-- chairman-options: A=publish now; B=hold -->" : "**ceo — BRIEF for the chairman: decide.**";
  return {
    number: ROW, title: "Publish decision", url: `https://github.com/${REPO}/issues/${ROW}`,
    comments: [{ body: `${head}\n${withOptions ? WITH_OPTIONS : WITHOUT_OPTIONS}`, createdAt: "2026-10-04T08:00:00Z", authorAssociation: "MEMBER" }],
  };
}

describe("the whole loop, over the in-memory provider: drawn, pressed, answered", () => {
  test("the buttons the provider was given are what the inbound accepts, and a press on them resolves the request", async () => {
    const provider = numericProvider();
    const rig = watcher({ rows: [row({ withOptions: true })], provider });
    await rig.pass();
    assert.equal(provider.sent.length, 1);
    const buttons = provider.sent[0].actions as { label: string; data: string }[];
    assert.deepEqual(buttons.map((button) => button.data), ["ans:A", "ans:B", "act:explain", "act:later"]);

    const github = rowWriter();
    const result = await listener(rig, github).press(buttons[0].data, 1);
    assert.equal(result.reason, "answered");
    assert.equal(result.clearKeyboard, "501");
    const steps = rig.lines().filter((line) => line.direction === "answer" && ["comment", "remove-label", "set-answer"].includes(line.step)).map((line) => line.step);
    assert.deepEqual(steps, ["comment", "remove-label", "set-answer"], "the ledger's answer lines");
  });
});
