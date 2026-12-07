// THE HELPERS THE WATCH'S SOURCES SHARE, AGAINST FIXTURES. The stall kinds these tests once drove are gone (A11-503); what stays in `stall.ts` is what
// `incidents.ts`, `releases.ts`, `milestones.ts`, `watched.ts` and `emergency-priority.ts` import. `withMeaning` is held by `incidents.test.ts`, which sends
// every line it adds; these are the cases only this file held: a failed read through `observe`, and the two value helpers.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { instant, observe, span } from "./stall.ts";

const NOW = Date.parse("2026-10-02T12:00:00Z");
const MINUTE = 60_000;

describe("observe: a reader that cannot read yields cannot-ask and NO event", () => {
  test("POSITIVE CONTROL: a reader that answers hands its events back and logs nothing", async () => {
    const lines: string[] = [];
    const seen = await observe("incident:trunk-red", () => [{ key: "incident:trunk-red" }], (line) => lines.push(line));
    assert.deepEqual(seen, { events: [{ key: "incident:trunk-red" }], cannotAsk: [] });
    assert.deepEqual(lines, []);
  });

  test("a throwing and a rejecting reader are each cannot-ask: no event, one log line naming the source", async () => {
    for (const read of [() => { throw new Error("gh: HTTP 502"); }, async () => { throw new Error("gh: HTTP 502"); }]) await assertCannotAsk(read);
  });

  test("the logged reason has a token redacted, because a failed `gh` quotes its URL", async () => {
    const lines: string[] = [];
    const secret = "bot123456:ABCdefGhIjKlMnOpQrStUvWxYz0123456789";
    const seen = await observe("incident:trunk-red", () => { throw new Error(`fetch https://api.telegram.org/${secret}/x failed`); }, (line) => lines.push(line));
    assert.equal(lines.length, 1, "the control: the failure was logged");
    assert.ok(!lines.join("\n").includes(secret));
    assert.ok(!seen.cannotAsk[0].reason.includes(secret));
  });
});

async function assertCannotAsk(read: () => never | Promise<never>) {
  const lines: string[] = [];
  const seen = await observe("incident:trunk-red", read, (line) => lines.push(line));
  assert.deepEqual(seen.events, []);
  assert.deepEqual(seen.cannotAsk.map(({ source }) => source), ["incident:trunk-red"]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^cannot-ask incident:trunk-red: .*HTTP 502/);
}

describe("instant and span", () => {
  test("instant reads epoch milliseconds and an ISO string as the same time, and refuses anything else naming the field", () => {
    assert.equal(instant(NOW, "at"), NOW);
    assert.equal(instant(new Date(NOW).toISOString(), "at"), NOW);
    for (const bad of [null, undefined, "yesterday", Number.NaN]) assert.throws(() => instant(bad, "comment.at"), /^TypeError: comment\.at: /);
  });

  test("span is minutes under an hour, and hours with two-digit minutes from an hour on", () => {
    assert.equal(span(42 * MINUTE + 59_999), "42m");
    assert.equal(span(60 * MINUTE), "1h 00m");
    assert.equal(span(6 * 60 * MINUTE + MINUTE), "6h 01m");
  });
});
