import { test } from "node:test";
import assert from "node:assert/strict";
import { withEntriesAt, withFieldAt, withoutFieldAt } from "./document-edits.ts";

const DOCUMENT = { schema: 1, code: [{ key: "", repo: "acme/widgets" }], tracker: [{ board: { owner: "acme", number: 1 } }] };

test("withFieldAt sets the field a dotted path with list indexes names, in a copy", () => {
  assert.deepEqual(withFieldAt(DOCUMENT, "tracker[0].board.number", 7).tracker, [{ board: { owner: "acme", number: 7 } }]);
  assert.equal(withFieldAt(DOCUMENT, "schema", 2).schema, 2);
  assert.equal(DOCUMENT.tracker[0].board.number, 1, "the document itself is unchanged");
});

test("withoutFieldAt removes only the field the path names, in a copy", () => {
  const edited = withoutFieldAt(DOCUMENT, "code[0].repo");
  assert.deepEqual(edited.code, [{ key: "" }]);
  assert.deepEqual(withoutFieldAt(DOCUMENT, "schema"), { code: DOCUMENT.code, tracker: DOCUMENT.tracker });
  assert.equal(DOCUMENT.code[0].repo, "acme/widgets", "the document itself is unchanged");
});

test("withEntriesAt appends to the list the path names, in a copy", () => {
  const edited = withEntriesAt(DOCUMENT, "code", { key: "x", repo: "acme/x" }, { key: "y", repo: "acme/y" });
  assert.deepEqual(edited.code.map((entry: { key: string }) => entry.key), ["", "x", "y"]);
  assert.equal(DOCUMENT.code.length, 1, "the document itself is unchanged");
});
