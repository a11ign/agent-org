// no-token: none -- the files and the keys are in-memory; nothing is read from or written to disk
import { test } from "node:test";
import assert from "node:assert/strict";
import { END_AT_PUSH } from "../ticket-mode/ci-wait.ts";
import { escalationList } from "../ticket-mode/escalation.ts";
import { houseNotes, REVIEW_NOTES, WORKER_NOTES } from "./house-notes.ts";

const HOME = "/home/me";
const EXISTS = (...paths: string[]) => (path: string) => paths.includes(path);
const NOTHING = () => {
  throw new Error("must not be read");
};

test("the house notes are written where absent, beside the host file, and named under tickets.brief and tickets.review", () => {
  const notes = houseNotes({ env: {}, home: HOME, keys: {}, exists: EXISTS(), read: NOTHING });
  assert.deepEqual(notes.writes, [
    { path: "/home/me/.agent-org/worker-notes.md", text: WORKER_NOTES },
    { path: "/home/me/.agent-org/review-notes.md", text: REVIEW_NOTES },
  ]);
  assert.deepEqual(notes.keys, { brief: "/home/me/.agent-org/worker-notes.md", review: "/home/me/.agent-org/review-notes.md" });
});

test("a note already named, or a file already there, is kept and not overwritten, and its key is not set", () => {
  const named = houseNotes({ env: {}, home: HOME, keys: { brief: "/elsewhere/brief.md" }, exists: EXISTS(), read: NOTHING });
  assert.deepEqual(named.keys, { review: "/home/me/.agent-org/review-notes.md" }, "the named brief is left alone");
  const present = houseNotes({ env: {}, home: HOME, keys: {}, exists: EXISTS("/home/me/.agent-org/worker-notes.md"), read: NOTHING });
  assert.deepEqual(present.writes.map(({ path }) => path), ["/home/me/.agent-org/review-notes.md"]);
  assert.ok(present.lines.includes("/home/me/.agent-org/worker-notes.md exists, so it is kept and not overwritten, and tickets.brief is not set"));
});

test("an organisation's own notes travel in the profile: the file it names is copied instead of the shipped text", () => {
  const notes = houseNotes({ env: {}, home: HOME, keys: {}, exists: EXISTS(), read: (path) => `copied from ${path}`, profile: { worker: "/profiles/worker.md" } });
  assert.equal(notes.writes[0].text, "copied from /profiles/worker.md");
  assert.equal(notes.writes[1].text, REVIEW_NOTES, "a note the profile does not name ships as it is");
});

test("the shipped text names no organisation, plugin, decision record or account, and states the outcome shapes", () => {
  for (const text of [WORKER_NOTES, REVIEW_NOTES]) {
    assert.ok(!/a11ign|ADR|chairman|fleet|ansible|slack/i.test(text), `names an organisation's own thing: ${text.slice(0, 60)}`);
  }
  assert.ok(WORKER_NOTES.includes("{ \"kind\": \"ready-pr\", \"prs\": [ { \"repo\": \"owner/repo\", \"url\": \"https://github.com/owner/repo/pull/1\" } ]"));
  assert.ok(WORKER_NOTES.includes("## Proof before merge"));
});

test("A11-257: the shipped notes end a run on checked, or on needs-human only for an item of the escalation list, which they quote, and send every other choice to the pull request body", () => {
  const ending = WORKER_NOTES.slice(WORKER_NOTES.indexOf("## Ending a run"));
  assert.ok(ending.includes("Use `needs-human` only for an item on the escalation list, and name its id in `escalation`."));
  assert.ok(ending.includes(escalationList()), "the list is quoted from its module");
  assert.ok(ending.includes("Everything else you decide yourself, in line with the plan and the ticket's Decisions, and list under \"Decisions made without a person\" in the pull request body."));
  assert.ok(WORKER_NOTES.includes("{ \"kind\": \"needs-human\", \"reason\": \"the one thing only they can do\", \"escalation\": \"<id>\" }"));
});

test("A11-173: the opening-a-pull-request line says a partial is a plan step and never an After-merge line, and pull requests that finish a ticket together each say Refs", () => {
  const line = WORKER_NOTES.split("\n").find((text) => text.startsWith("- **Opening a pull request:**")) ?? "";
  assert.ok(line.includes("`Refs <ticket key>` with a `Partial: <what remains>` line when it does not (a plan step, `step <N> of <M>`, never an After-merge line of the Done-when: a pull request that leaves only those names the ticket `Closes`;"));
  assert.ok(line.includes("pull requests that finish the ticket together each say `Refs`, with the others named in their `Partial:` line and no `partial` in the outcome)"));
});

test("A11-245: the shipped working lines say to declare a wait the board reads and end the turn, to write no wait loop, and keep the line for a worker's own background work", () => {
  const lines = WORKER_NOTES.split("\n");
  const declared = lines.find((line) => line.startsWith("- Waiting on events the board reads for you")) ?? "";
  assert.ok(declared.includes("\"waitingOn\": [ { \"<event>\": \"<id>\" } ], \"until\": \"<ISO time>\" }"), "the declared shape, with its deadline");
  assert.ok(declared.includes("then END YOUR TURN") && declared.includes("the board prompts you when all of them have finished or any has failed"), "end the turn: the board wakes the worker");
  assert.ok(declared.includes("Never write a wait loop, a `sleep` or a `pgrep -f`"), "no wait loops");
  const own = lines.find((line) => line.startsWith("- Still running your own background work")) ?? "";
  assert.ok(own.includes("\"waitingOn\": \"<what>\", \"until\": \"<ISO time>\""), "the string form stays, for a worker's own shell or Monitor");
});

test("A11-275: the shipped worker notes send an ask only the person's session can do to a `session` wait, with its shape and both routes, and never to needs-human", () => {
  assert.ok(WORKER_NOTES.includes("- Waiting on something only the person's session can do (running a command on the person's machine, reading the board, a live check): { \"kind\": \"working\", \"reason\": \"what you ask\", \"waitingOn\": [ { \"session\": \"<the exact command, where it runs, and what a pass looks like>\", \"escalation\": \"<id>\" } ], \"until\": \"<ISO time>\" }"));
  assert.ok(WORKER_NOTES.includes("`GET /api/session-asks`") && WORKER_NOTES.includes("`POST /api/session-asks/<KEY>/answer`"));
  assert.ok(WORKER_NOTES.includes("Never write `needs-human` for it."));
  assert.ok(WORKER_NOTES.includes("A check that only the person's session can run now is not a stop: ask it with a `session` wait (below)."));
  assert.ok(WORKER_NOTES.includes("`session` wait") && WORKER_NOTES.indexOf("## Proof before merge") < WORKER_NOTES.indexOf("## Outcome file shape"), "the sentence in Proof before merge points at the shape below it");
});

test("A11-306: the house notes tell a worker to end at the push, and say the board watches CI and the review", () => {
  assert.ok(WORKER_NOTES.includes(END_AT_PUSH), "the worker notes carry the rule");
  assert.match(REVIEW_NOTES, /\*\*What the worker does not wait for\.\*\* CI on the last commit, and that review\. The board watches both, and starts a round when a required check is red or the review has findings\./);
  assert.equal(/What the worker waits for/.test(REVIEW_NOTES), false);
});

test("A11-533: the worker notes say, beside the session wait's shape, that a session ask is never a watch over time", () => {
  assert.ok(WORKER_NOTES.includes("a fact a command on the host can read is not an ask for a person, run the command and quote its output as evidence. A session ask is for something the session does now, never a watch over hours or days: that is an After-merge check, and the Stop hook sends back a session ask that asks for one."));
});
