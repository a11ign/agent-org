/**
 * #2885: A `published <pkg>@<dist-tag> >= x.y.z` WAIT HAS A FLOOR. Kept from `src/packaging/chairman-ask-on-clear.test.ts` when A11-499 removed the
 * chairman ask that file tested: the floor belongs to `wait-condition.ts`, which every `Waiting-for:` reader still uses.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWaits, conditionHolds, versionAtLeast } from "./wait-condition.ts";

const WORKER = "@a11ign/screenreader-worker";
const facts = (latest: string) => ({ items: {}, releases: { [`npm:${WORKER}`]: { latest } } });

test("a floor says WHICH release counts (the #2885 case): below it false, at or above it true, and a version it cannot read is unknown", () => {
  const wait = parseWaits(`Waiting-for: published ${WORKER}@latest >= 0.2.0`)[0];
  assert.equal(conditionHolds(wait, facts("0.1.0")), false, "0.1.0 was `latest` from 2026-10-04: the unfloored wait was true the day it was parked");
  assert.equal(conditionHolds(wait, facts("0.2.0")), true);
  assert.equal(conditionHolds(wait, facts("0.3.0")), true);
  assert.equal(conditionHolds(wait, facts("0.2.0-next.1")), false, "a prerelease sorts below its release");
  assert.equal(conditionHolds(wait, facts("banana")), null);
  assert.equal(conditionHolds(parseWaits(`Waiting-for: published ${WORKER}@latest`)[0], facts("0.1.0")), true, "no floor: any version on the tag, as before");
});

test("versionAtLeast compares numerically, and a version it cannot read is unknown", () => {
  assert.equal(versionAtLeast("1.10.0", "1.9.9"), true, "numeric, not lexical");
  assert.equal(versionAtLeast("1.0", "1.0.0"), null);
});
