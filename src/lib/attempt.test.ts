import { test } from "node:test";
import assert from "node:assert/strict";
import { attempt, attemptAsync, messageOf } from "./attempt.ts";

const FAILURE = new Error("refused");

test("work that returns gives its value", () => {
  assert.deepEqual(attempt(() => 7), { ok: true, value: 7 });
});

test("work that throws gives what it threw, and the throw does not escape", () => {
  assert.deepEqual(attempt(() => { throw FAILURE; }), { ok: false, error: FAILURE });
});

test("async work that resolves gives its value", async () => {
  assert.deepEqual(await attemptAsync(async () => "done"), { ok: true, value: "done" });
});

test("async work that rejects gives what it rejected with", async () => {
  assert.deepEqual(await attemptAsync(async () => { throw FAILURE; }), { ok: false, error: FAILURE });
});

test("work handed to attemptAsync that throws before it returns a promise gives what it threw", async () => {
  assert.deepEqual(await attemptAsync(() => { throw FAILURE; }), { ok: false, error: FAILURE });
});

test("the message of an Error is its message, and of anything else its string", () => {
  assert.equal(messageOf(FAILURE), "refused");
  assert.equal(messageOf("plain"), "plain");
  assert.equal(messageOf(404), "404");
});
