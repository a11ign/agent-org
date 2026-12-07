// no-token: none -- pure functions over records built in memory
import { test } from "node:test";
import assert from "node:assert/strict";
import { capText, DETAIL_BYTES, detailText, type TrimmableList } from "./cap.ts";

type Item = Readonly<{ key: string; at: number; text: string }>;

/** `count` items of about `size` bytes each, keyed A11-0 onwards, oldest first. */
const itemsOf = (count: number, size = 1000): Item[] => Array.from({ length: count }, (_, n) => ({ key: `A11-${n}`, at: n, text: "x".repeat(size) }));
const bytesOf = (text: string): number => Buffer.byteLength(text, "utf8");
const FRONT: TrimmableList = { path: ["list"], drop: "front", get: (dropped) => `read the ${dropped.length} oldest again`, keyOf: (item) => (item as Item).key };

/** The answer parsed, after checking it fits the cap. */
function assertParsedWithin(text: string): Record<string, unknown> {
  assert.ok(bytesOf(text) <= DETAIL_BYTES, `${bytesOf(text)} bytes is over ${DETAIL_BYTES}`);
  return JSON.parse(text) as Record<string, unknown>;
}

test("a record that fits is answered whole, as pretty JSON, with no omitted note", () => {
  const record = { list: itemsOf(10), other: "kept" };
  assert.equal(detailText(record, [FRONT]), JSON.stringify(record, null, 2));
});

test("a record over the cap drops the fewest items that fit, says how many and how to read them, and parses", () => {
  const record = { list: itemsOf(400), other: "kept" };
  const answer = assertParsedWithin(detailText(record, [FRONT]));
  const { list, other, omitted } = answer as { list: Item[]; other: string; omitted: Record<string, { dropped: number; get: string; keys: string[] }> };
  const dropped = omitted.list.dropped;
  assert.equal(other, "kept");
  assert.equal(list.length + dropped, 400);
  assert.equal(list[0].key, `A11-${dropped}`, "the oldest are dropped first");
  assert.equal(omitted.list.get, `read the ${dropped} oldest again`);
  assert.deepEqual(omitted.list.keys, itemsOf(dropped).map(({ key }) => key));
  const oneFewer = { list: record.list.slice(dropped - 1), other: "kept", omitted: { list: { dropped: dropped - 1, get: `read the ${dropped - 1} oldest again`, keys: itemsOf(dropped - 1).map(({ key }) => key) } } };
  assert.ok(bytesOf(JSON.stringify(oneFewer, null, 2)) > DETAIL_BYTES, "dropping one fewer would be over the cap");
});

test("a list ranked best first drops from the back, and a comparator drops the first it sorts first, keeping the rest in order", () => {
  const back = assertParsedWithin(detailText({ list: itemsOf(400) }, [{ ...FRONT, drop: "back" }])) as { list: Item[] };
  assert.equal(back.list[0].key, "A11-0");
  const evensFirst: TrimmableList = { ...FRONT, drop: (one, two) => ((one as Item).at % 2) - ((two as Item).at % 2) };
  const sorted = assertParsedWithin(detailText({ list: itemsOf(300) }, [evensFirst])) as { list: Item[]; omitted: { list: { keys: string[] } } };
  assert.ok(sorted.omitted.list.keys.length > 0 && sorted.omitted.list.keys.every((key) => Number(key.slice(4)) % 2 === 0), "the evens go first");
  assert.deepEqual(sorted.list.map(({ at }) => at), [...sorted.list.map(({ at }) => at)].sort((one, two) => one - two), "what is kept keeps its order");
});

test("the named lists are trimmed in order: the second only once the first is empty", () => {
  const record = { first: itemsOf(50), second: itemsOf(400) };
  const answer = assertParsedWithin(detailText(record, [{ ...FRONT, path: ["first"] }, { ...FRONT, path: ["second"] }])) as { first: Item[]; omitted: Record<string, { dropped: number }> };
  assert.deepEqual(answer.first, []);
  assert.equal(answer.omitted.first.dropped, 50);
  assert.ok(answer.omitted.second.dropped > 0);
});

test("a list nested in the record is trimmed at its path, and the record passed in is left as it was", () => {
  const record = { queue: { entries: itemsOf(400), max: 2 } };
  const answer = assertParsedWithin(detailText(record, [{ ...FRONT, path: ["queue", "entries"] }])) as { queue: { entries: Item[]; max: number }; omitted: Record<string, { dropped: number }> };
  assert.equal(answer.queue.max, 2);
  assert.equal(answer.queue.entries.length + answer.omitted["queue.entries"].dropped, 400);
  assert.equal(record.queue.entries.length, 400);
});

test("a record that is itself a list is answered as it is when it fits, and as { items, omitted } when it is trimmed", () => {
  const root: TrimmableList = { path: [], drop: "front", get: () => "a later since" };
  assert.deepEqual(JSON.parse(detailText(itemsOf(3), [root])), itemsOf(3));
  const { items, omitted } = assertParsedWithin(detailText(itemsOf(400), [root])) as { items: Item[]; omitted: { items: { dropped: number; get: string } } };
  assert.equal(items.length + omitted.items.dropped, 400);
  assert.equal(omitted.items.get, "a later since");
});

test("one item larger than the cap is dropped like any other, and the rest of the record answered", () => {
  const answer = assertParsedWithin(detailText({ list: [{ key: "A11-1", at: 1, text: "y".repeat(DETAIL_BYTES) }], other: "kept" }, [FRONT]));
  assert.deepEqual(answer, { list: [], other: "kept", omitted: { list: { dropped: 1, get: "read the 1 oldest again", keys: ["A11-1"] } } });
});

test("a record still over the cap with every list empty is answered as JSON that says its size, the limit and how to read it", () => {
  const record = { entry: { reason: "y".repeat(DETAIL_BYTES) }, list: itemsOf(3) };
  const size = bytesOf(JSON.stringify(record, null, 2));
  assert.deepEqual(assertParsedWithin(detailText(record, [FRONT], "ticket without detail")), { omitted: { record: { bytes: size, limit: DETAIL_BYTES, get: "ticket without detail" } } });
  assert.deepEqual(assertParsedWithin(detailText("z".repeat(DETAIL_BYTES))), { omitted: { record: { bytes: DETAIL_BYTES + 2, limit: DETAIL_BYTES, get: "the same tool without detail: true" } } });
});

test("multi-byte text is measured in UTF-8 bytes, not characters", () => {
  const record = { list: Array.from({ length: 400 }, (_, n) => ({ key: `A11-${n}`, at: n, text: "é".repeat(400) })) };
  assertParsedWithin(detailText(record, [FRONT]));
});

test("capText never cuts inside a character: one of two code units that does not fit whole is left out", () => {
  const wide = String.fromCodePoint(0x1f600);
  assert.equal(capText(wide.repeat(100), 56), `${wide.repeat(5)}\n[cut: 400 bytes, shown up to 56]`);
  assert.equal(capText(wide.repeat(100), 60), `${wide.repeat(6)}\n[cut: 400 bytes, shown up to 60]`);
});

test("capText answers its closing line alone for a limit too small to hold it, rather than looping", () => {
  assert.equal(capText("x".repeat(100), 5), "\n[cut: 100 bytes, shown up to 5]");
});
