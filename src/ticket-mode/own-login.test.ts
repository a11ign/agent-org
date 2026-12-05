import { test } from "node:test";
import assert from "node:assert/strict";
import { OwnLogin } from "./own-login.ts";

/** A code host whose `readOwnLogin` answers each of `answers` in turn, and counts how often it was asked. */
function hostAnswering(...answers: (string | null)[]) {
  const asked = { count: 0 };
  return { asked, readOwnLogin: async () => answers[asked.count++] ?? null };
}

test("the workers' login is read from the code host once, and kept", async () => {
  const login = new OwnLogin();
  const host = hostAnswering("a11ign-workers", "someone-else");
  assert.equal(login.value, null, "nothing is read before a step asks");
  assert.equal(await login.readOnce(host), "a11ign-workers");
  assert.equal(await login.readOnce(host), "a11ign-workers");
  assert.deepEqual([host.asked.count, login.value], [1, "a11ign-workers"]);
});

test("a read that answered null is tried again the next time", async () => {
  const login = new OwnLogin();
  const host = hostAnswering(null, "a11ign-workers");
  assert.equal(await login.readOnce(host), null);
  assert.equal(await login.readOnce(host), "a11ign-workers");
  assert.equal(host.asked.count, 2);
});
