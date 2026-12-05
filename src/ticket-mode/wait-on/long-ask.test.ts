// no-token: gh -- pure text checks; nothing is read or spawned
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkOutcome, rereadOutcome } from "../outcome.ts";
import { parseOutcome } from "../pool-outcome.ts";
import { longObservation } from "./long-ask.ts";

test("A11-533: an ask to watch over hours or days is found, and the phrase that asks it is named", () => {
  assert.equal(longObservation("check needs_attention hourly for the next 24 hours"), "hourly", "a repeated observation is named first");
  assert.equal(longObservation("watch the board for the next 24 hours"), "for the next 24 hours");
  assert.equal(longObservation("watch the board over 2 days and report"), "over 2 days");
  assert.equal(longObservation("Keep an eye on CI for a week"), "for a week");
  assert.equal(longObservation("look at the queue for the following day"), "for the following day");
  assert.equal(longObservation("observe the runs for 90 minutes"), "for 90 minutes");
  assert.equal(longObservation("read the board for two hours"), "for two hours");
  assert.equal(longObservation("check it daily"), "daily");
  assert.equal(longObservation("check it every hour"), "every hour");
  assert.equal(longObservation("leave it running overnight"), "overnight");
  assert.equal(longObservation("watch until tomorrow"), "until tomorrow");
});

test("A11-533: an ask the session does now, or a watch of an hour or less, is not found", () => {
  assert.equal(longObservation("run `agent-org doctor` on the host and paste the output"), null);
  assert.equal(longObservation("watch the board for 30 minutes and say whether A11-1 starts"), null);
  assert.equal(longObservation("watch the board for an hour"), null, "an hour is the bound, not past it");
  assert.equal(longObservation("open the board and read the 24 hours figure"), null, "a duration with no span word is not a watch");
  assert.equal(longObservation("open the Lessons page and confirm the daily retro wrote agent-org's lessons"), null, "an adjective names a thing read now");
  assert.equal(longObservation("run the daily-digest script once and paste its output"), null);
  assert.equal(longObservation("read the overnight build's log"), null);
});

test("A11-533: the Stop hook's outcome check refuses a working outcome whose session ask watches for a day, naming the phrase and After-merge checks, and accepts an ask done now", () => {
  const outcome = (ask: string) => JSON.stringify({ kind: "working", reason: "r", waitingOn: [{ session: ask, escalation: "access" }], until: "2026-12-06T12:00:00Z" });
  const refused = checkOutcome(outcome("watch the board hourly for the next 24 hours"));
  assert.equal(refused.ok, false);
  assert.match(refused.ok ? "" : refused.problem, /session asks the person's session to watch for hourly: a session ask is for something the session does now\. An observation over time is an After-merge check/);
  const accepted = checkOutcome(outcome("run `agent-org doctor` on the host and paste the output"));
  assert.equal(accepted.ok, true);
});

test("A11-533: the board's reread of an outcome already declared keeps a run waiting on such an ask, so an upgrade parks no run", () => {
  const text = JSON.stringify({ kind: "working", reason: "r", waitingOn: [{ session: "watch the board hourly for the next 24 hours", escalation: "access" }] });
  const read = parseOutcome(text);
  assert.equal(read.kind, "working");
  assert.equal(rereadOutcome(text).ok, true);
  assert.equal(checkOutcome(text).ok, false, "while a worker that declares it now is sent back");
});
