// no-token: none -- the queue's pure transitions and the record of the board's fallbacks; no pool, no herdr, nothing is spawned
/** A11-490: each fallback the board takes before it parks a run is taken once per ticket, carried by every requeue the board makes, and cleared by a person's Retry. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { enqueue, find, replace, retry, reviewRound, type Queue } from "./queue/queue-entries-and-outcomes.ts";
import { finish, markRunning, markStarting, planDone, resumeQueue } from "./queue/queue-transitions.ts";
import { requeueStarting } from "./queue/queue-readopt.ts";
import { emptyQueue } from "./queue.ts";
import { logOf } from "./queue/run-log.ts";
import { fallbackLeft, feedbackAfterReplaced, replacedLine, replacedThisStart, requeueFresh, withFallback } from "./fallback-once.ts";
import type { Ticket } from "./source.ts";

const ticket = (key: string) => ({ key, title: key, description: "", url: `https://linear.app/x/${key}`, branch: key.toLowerCase(), status: "Backlog", statusOrder: 0, team: "NBF", project: null, priority: 0 }) as Ticket;
const PR = { repo: "a11ign/agent-org", url: "https://github.com/a11ign/agent-org/pull/1" };

/** NBF-1 running in `w1`, with NBF-2 queued behind it. */
function running(): Queue {
  const queue = resumeQueue(enqueue(emptyQueue(2), [ticket("NBF-1"), ticket("NBF-2")], { model: "sonnet", effort: "high" }, 0));
  return markRunning(markStarting(queue, "NBF-1", 10), "NBF-1", "w1", "w1:p1");
}

test("A11-490: a site's fallback is left until it is taken, and taking it twice records it once", () => {
  const entry = { fallbacks: undefined };
  assert.equal(fallbackLeft(entry, "no-outcome"), true);
  const once = withFallback(entry, "no-outcome");
  assert.deepEqual(once.fallbacks, ["no-outcome"]);
  assert.equal(fallbackLeft(once, "no-outcome"), false);
  assert.equal(fallbackLeft(once, "idle-after-resume"), true, "each site has its own");
  assert.equal(withFallback(once, "no-outcome"), once, "taken already: the same entry back");
});

test("A11-490: a fresh agent is the same run queued again at the back, with no session, the site recorded, and the requeue logged as a fallback", () => {
  const live = replace(running(), "NBF-1", (entry) => ({ ...entry, session: "s-old", review: [PR], feedback: "fix the test", rounds: 2 }));
  const fresh = requeueFresh(live, "NBF-1", { site: "standing-block", why: "#1 has stood an hour", at: 900 });
  const entry = find(fresh, "NBF-1")!;
  assert.deepEqual([entry.phase, entry.queuedAt, entry.session, entry.workspace], ["queued", 900, undefined, undefined], "no session to resume, and no workspace");
  assert.deepEqual([entry.review, entry.feedback, entry.rounds], [[PR], "fix the test", 2], "the same review round");
  assert.deepEqual(entry.fallbacks, ["standing-block"]);
  assert.deepEqual(entry.freshAgent, { why: "#1 has stood an hour", at: 900 });
  assert.deepEqual(logOf(fresh, "NBF-1").at(-1), { kind: "requeued", why: "fallback", at: 900 });
  const spent = replace(live, "NBF-1", (each) => ({ ...each, fallbacks: ["standing-block"] }));
  assert.equal(requeueFresh(spent, "NBF-1", { site: "standing-block", why: "again", at: 900 }), spent, "a spent site changes nothing");
});

test("A11-490: only the start the board queued with a fresh agent is told of it, in its brief or its planner's feedback", () => {
  const fresh = find(requeueFresh(running(), "NBF-1", { site: "no-outcome", why: "it stopped without writing an outcome", at: 900 }), "NBF-1")!;
  assert.equal(replacedThisStart(fresh), "it stopped without writing an outcome");
  assert.equal(feedbackAfterReplaced(fresh, "the round's feedback"), `${replacedLine("it stopped without writing an outcome")}\n\nthe round's feedback`);
  const later = { ...fresh, queuedAt: 1_000 };
  assert.equal(replacedThisStart(later), undefined, "a later queueing of the same ticket is not told");
  assert.equal(feedbackAfterReplaced(later, "the round's feedback"), "the round's feedback");
  assert.match(replacedLine("why"), /^The agent before you on this run was replaced by the board: why\. Your worktree holds its work; read git status and the run's notes before you go on\.$/);
});

test("A11-490: the board's requeues carry the fallbacks taken, and a person's Retry starts the ticket with none", () => {
  const ended = finish(replace(running(), "NBF-1", (entry) => ({ ...entry, fallbacks: ["no-outcome"], review: [PR] })), "NBF-1", { kind: "no-outcome" }, 900);
  assert.equal(find(retry(ended, "NBF-1", 1_000), "NBF-1")!.fallbacks, undefined, "a person's Retry");
  for (const why of ["crash-retry", "network-recovered", "rerouted", "replan"] as const) assert.deepEqual(find(retry(ended, "NBF-1", 1_000, why), "NBF-1")!.fallbacks, ["no-outcome"], why);
  assert.deepEqual(reviewRound(find(ended, "NBF-1")!, [PR], 1_000).fallbacks, ["no-outcome"], "a review round");
  const planning = replace(running(), "NBF-1", (entry) => ({ ...entry, fallbacks: ["idle-after-resume"] }));
  assert.deepEqual(find(planDone(planning, "NBF-1"), "NBF-1")!.fallbacks, ["idle-after-resume"], "the work run queued once the plan is attached");
});

test("A11-490: a fresh agent caught starting by a restart is still the fresh agent at its next start", () => {
  const fresh = requeueFresh(running(), "NBF-1", { site: "no-outcome", why: "it stopped without writing an outcome", at: 900 });
  const again = find(requeueStarting(markStarting(fresh, "NBF-1", 950), "NBF-1", 1_000), "NBF-1")!;
  assert.deepEqual([again.phase, again.queuedAt, replacedThisStart(again)], ["queued", 1_000, "it stopped without writing an outcome"]);
});

test("A11-492: the fresh planner is a site of its own, recorded once", () => {
  const once = withFallback({ fallbacks: ["no-outcome" as const] }, "fresh-planner");
  assert.deepEqual(once.fallbacks, ["no-outcome", "fresh-planner"]);
  assert.equal(fallbackLeft(once, "fresh-planner"), false);
  assert.equal(withFallback(once, "fresh-planner"), once, "taken already: the same entry back");
});
