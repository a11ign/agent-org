import { test } from "node:test";
import assert from "node:assert/strict";
import { IdleReason } from "./idle-reason.ts";

test("a reason is a repeat only of the one kept last, and none is a repeat before any is kept", () => {
  const idle = new IdleReason();
  assert.equal(idle.isRepeat(null), true);
  assert.equal(idle.isRepeat("queue paused"), false);
  idle.keep("queue paused");
  assert.equal(idle.isRepeat("queue paused"), true);
  idle.keep(null);
  assert.equal(idle.isRepeat("queue paused"), false);
});
