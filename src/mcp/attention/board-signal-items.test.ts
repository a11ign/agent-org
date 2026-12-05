// no-token: gh -- the board's reads, in memory; nothing is read or spawned
import { test } from "node:test";
import assert from "node:assert/strict";
import { boardSignalItems } from "./board-signal-items.ts";
import { attentionItems } from "../needs-attention.ts";
import type { BoardSignal } from "../../ticket-mode/board-signals/store.ts";

const FULL: BoardSignal = { kind: "tracker-full", key: null, reason: "the tracker holds 248 of its 250 issues", since: 5, act: "archive closed issues" };

test("A11-533: each board signal is one item in the source's own words, and unread signals make none", () => {
  assert.deepEqual(boardSignalItems([FULL]), [FULL]);
  assert.deepEqual(boardSignalItems(null), []);
});

test("A11-533: with board-signals.json holding one tracker-full signal, needs_attention lists one tracker-full item with its reason and act", () => {
  const items = attentionItems({ asks: [], queue: { entries: [], max: 10 }, health: null, signals: [FULL] }, 10);
  assert.deepEqual(items, [{ kind: "tracker-full", key: null, reason: FULL.reason, since: 5, act: FULL.act }]);
});
