/**
 * TAKING A HOLD MUST NOT SUCCEED SILENTLY OVER SOMEBODY ELSE'S (#266).
 *
 * `gh pr edit --add-label` is idempotent, so taking a PR another session holds succeeds and prints the
 * same nothing as taking a free one. That is this repo's most-recorded shape — an operation whose
 * success says nothing about what it did — so the decision is a pure function with three distinct
 * outcomes, and the two that matter cannot be produced on demand against a live API.
 */
// no-token: gh
//
// #827. Every function this file exercises is PURE -- `holdDecision`, `armVerdict`,
// `disarmVerdict` and the `REARM_LABEL` constant all take fixtures and return verdicts. `pr-hold.ts`'s
// `gh` helper is reached by the closure walk because it lives in the same module, never because these
// tests call it: `takeHold` and `releaseHold`, the two functions that do, appear in this file only
// inside an assertion message. The declaration is verified against the entry's own code, so a wrong one
// is refused as its own state rather than trusted.
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { holdDecision } from "../pr-hold.ts";
import { armVerdict, disarmVerdict, REARM_LABEL } from "../pr-hold-state.ts";
import { holdOverFake, type HoldPull, type HoldRepoSpec } from "../plugins/fakes/pr-hold-cli.test.support.ts";

test("an unheld PR is taken, and says it was unheld", () => {
  const decision = holdDecision({ holders: [], session: "worker-capture", steal: false });
  assert.equal(decision.act, true);
  assert.equal(decision.code, 0);
  assert.match(decision.message, /unheld/);
});

test("a PR you already hold is a NO-OP, not a second take", () => {
  // Re-running `pr:hold` on your own PR is what a loop does on every pass. It must be free and silent
  // rather than an error, or the command gets dropped from the loop that most needs it.
  const decision = holdDecision({ holders: ["worker-capture"], session: "worker-capture", steal: false });
  assert.equal(decision.act, false);
  assert.equal(decision.code, 0, "already holding it is success, not refusal");
  assert.match(decision.message, /already hold it/);
});

test("a PR somebody else holds is REFUSED, and the holder is named", () => {
  const decision = holdDecision({ holders: ["dispatcher"], session: "worker-capture", steal: false });
  assert.equal(decision.act, false);
  assert.equal(decision.code, 1);
  assert.match(decision.message, /dispatcher holds it/,
    "'refused' and 'refused, dispatcher holds it' are different instructions");
  assert.match(decision.message, /--steal/, "and it must name the way through, or it reads as a dead end");
});

test("--steal acts, and SAYS WHOSE hold it took — the whole point of not being silent", () => {
  const decision = holdDecision({ holders: ["dispatcher"], session: "worker-capture", steal: true });
  assert.equal(decision.act, true);
  assert.match(decision.message, /STEALING from dispatcher/,
    "a bypass that does not name who it displaced is a bypass nobody can audit");
});

test("a PR held by me AND somebody else is still a collision", () => {
  // The state after a botched hand-over. Reading it as 'I hold it' would be the reassuring answer and
  // the wrong one -- two holders is exactly the condition this row exists to make visible.
  const decision = holdDecision({ holders: ["worker-capture", "dispatcher"], session: "worker-capture", steal: false });
  assert.equal(decision.act, false);
  assert.equal(decision.code, 1);
  assert.match(decision.message, /dispatcher/);
});

/**
 * A STEAL THAT DOES NOT DISPLACE IS THE DEFECT THIS COMMAND EXISTS TO PREVENT, ONE LEVEL UP.
 *
 * Found by `dispatcher` running `--steal` against the real PR within a minute of it being pushed:
 *
 *     #268: STEALING from worker-capture — say why to them
 *     #268 is now held by dispatcher.
 *     $ gh pr view 268 --json labels  ->  session:worker-capture, session:dispatcher    BOTH
 *
 * So the thief was simultaneously a holder and REFUSED by `merge-guard`, and the refusal named somebody
 * who no longer thought they held it. `--steal` exists because `--add-label` is idempotent and therefore
 * says nothing about what happened; the fix said nothing about what happened either.
 *
 * The tests above could not have caught it — they exercise the DECISION and the defect was in the WRITE.
 * `displaces` is what makes the write checkable here; the command also reads the labels back afterwards,
 * because two writes can half-succeed and `gh pr edit` exiting 0 means the request was accepted.
 */
test("a steal NAMES who it displaces, so the caller can actually remove them", () => {
  const decision = holdDecision({ holders: ["dispatcher"], session: "worker-capture", steal: true });
  assert.equal(decision.act, true);
  assert.deepEqual(decision.displaces, ["dispatcher"],
    "printing 'STEALING from X' while displacing nobody is how #268 left two holders on one PR");
});

test("a steal from SEVERAL holders displaces all of them", () => {
  const decision = holdDecision({ holders: ["dispatcher", "worker-judge"], session: "worker-capture", steal: true });
  assert.deepEqual(decision.displaces, ["dispatcher", "worker-judge"]);
});

test("taking an UNHELD PR displaces nobody — no spurious removals", () => {
  assert.deepEqual(holdDecision({ holders: [], session: "worker-capture", steal: false }).displaces, []);
});

test("a REFUSED take displaces nobody, however many hold it", () => {
  // The refusal path must not report work it is about to decline to do.
  const decision = holdDecision({ holders: ["dispatcher"], session: "worker-capture", steal: false });
  assert.equal(decision.act, false);
  assert.deepEqual(decision.displaces, []);
});

test("your own label is never in `displaces` — re-stealing must not remove yourself", () => {
  const decision = holdDecision({ holders: ["worker-capture", "dispatcher"], session: "worker-capture", steal: true });
  assert.deepEqual(decision.displaces, ["dispatcher"],
    "removing your own label as part of taking the hold would end with the PR unheld");
});

// --- A RELEASE THAT LEAVES A PR UNARMED IS A HOLD THAT OUTLIVES ITS REASON ---
//
// Measured on #816 at 15:45Z 2026-09-09: `pr:hold` took the hold and disarmed correctly, read back null;
// `--release` removed the label and left `auto_merge` null. The PR was then free, green and unarmed,
// with nothing on it saying it was waiting — the state the README calls the most dangerous, because
// there is no longer anything to notice.

test("armVerdict reads the STATE, not the exit code — non-null autoMergeRequest is the only proof", () => {
  assert.equal(armVerdict({ autoMergeRequest: { mergeMethod: "MERGE" } }).armed, true);
});

test("MUTATION: a null autoMergeRequest after arming is NOT armed, however `gh pr merge` exited", () => {
  const verdict = armVerdict({ autoMergeRequest: null });
  assert.equal(verdict.armed, false);
  assert.match(verdict.reason, /STILL UNARMED/);
  assert.match(verdict.reason, /gh pr merge --auto --merge/, "the message must be followable");
});

test("MUTATION: an UNREADABLE PR is not armed either — unverified is not armed, the mirror of the disarm rule", () => {
  assert.equal(armVerdict(null).armed, false);
});

/**
 * The take disarms unconditionally, so by release time "was armed and I turned it off" and "was never
 * armed" have the same end state. Re-arming on the strength of the wrong one arms a PR nobody armed,
 * which is the failure pointed in the dangerous direction — so the take RECORDS what it found.
 */
test("the re-arm label is a real, distinct label — the take records what the release cannot recover", () => {
  assert.equal(REARM_LABEL, "rearm-on-release");
  assert.ok(!REARM_LABEL.startsWith("session:"),
    "it must not collide with the hold vocabulary `claimStatus` parses, or a hold marker becomes a holder");
});

test("armVerdict and disarmVerdict are OPPOSITE readings of the same field, not two spellings of one", () => {
  const armed = { autoMergeRequest: { mergeMethod: "MERGE" } };
  assert.equal(armVerdict(armed).armed, true);
  assert.equal(disarmVerdict(armed).disarmed, false);
  assert.equal(armVerdict({ autoMergeRequest: null }).armed, false);
  assert.equal(disarmVerdict({ autoMergeRequest: null }).disarmed, true);
});

// --- MERGED IS NOT DISARMED, AND MERGED IS NOT UNARMED ---
//
// `autoMergeRequest` reads null on a MERGED PR exactly as it does on a disarmed one, and the field
// cannot tell you which. Measured live on #845, 2026-09-09 17:25:53Z: `arm-pr` reported "armed #845",
// the PR merged four seconds later, and three separate reads across two APIs then reported NOT-ARMED.
// I spent several minutes treating a successful arm as a broken tool.

test("MUTATION: a MERGED PR is not `disarmed` -- reporting it so makes takeHold announce a hold over a "
  + "PR that has already landed", () => {
  const verdict = disarmVerdict({ autoMergeRequest: null, state: "MERGED" });
  assert.equal(verdict.disarmed, false, "this is the reassuring direction, which is the one that matters");
  assert.match(verdict.reason, /ALREADY MERGED/);
});

test("REST's spelling too -- `merged: true` with state `closed`, since `closed` alone does not "
  + "distinguish a merged PR from one somebody shut", () => {
  assert.equal(disarmVerdict({ autoMergeRequest: null, state: "closed", merged: true }).disarmed, false);
  assert.equal(disarmVerdict({ autoMergeRequest: null, state: "closed", merged: false }).disarmed, true,
    "a PR somebody CLOSED really is disarmed -- only a merge is the special case");
});

test("MUTATION: a MERGED PR is not `unarmed` either -- the mirror, and it would send an operator to "
  + "re-arm something that has already landed", () => {
  const verdict = armVerdict({ autoMergeRequest: null, state: "MERGED" });
  assert.equal(verdict.armed, true);
  assert.match(verdict.reason, /MERGED/);
});

test("CONTROL: the ordinary readings are untouched -- null is disarmed, non-null is armed", () => {
  assert.equal(disarmVerdict({ autoMergeRequest: null, state: "OPEN" }).disarmed, true);
  assert.equal(armVerdict({ autoMergeRequest: { mergeMethod: "MERGE" }, state: "OPEN" }).armed, true);
  assert.equal(armVerdict({ autoMergeRequest: null, state: "OPEN" }).armed, false);
  assert.equal(disarmVerdict(null).disarmed, true,
    "and an unreadable PR keeps whatever it meant before -- this row does not change that question");
});

/**
 * THE MARKER IS THE ONLY THING THAT SURVIVES FROM THE HOLD TO THE RELEASE, and on 2026-09-09 it did not
 * land at all.
 *
 * `gh pr edit --add-label` REFUSES a label the repository does not have — `'rearm-on-release' not found`
 * — and #822 shipped the label's name without creating it. The write threw, its result was never
 * inspected, and `pr:release` then printed *"it carried no `rearm-on-release`, so it was already unarmed
 * when the hold was taken"*: a true sentence about a label that was never written, and a PR left unarmed
 * with nothing on it saying why.
 *
 * Measured on #862, live: held, disarmed, released, not re-armed — the exact failure #822 was written to
 * prevent, reintroduced by a missing label.
 *
 * The hold label three lines above it was read back deliberately in that same change. The second write
 * in the same function was not: a fix at one of two call sites, inside the change that was about reading
 * writes back.
 */
test("#822's two writes are verified the SAME WAY -- the source proves the marker is read back, not "
  + "trusted to `gh pr edit`'s exit code", () => {
  const src = readFileSync(
    fileURLToPath(new URL("../pr-hold.ts", import.meta.url)), "utf8");
  const marker = src.slice(src.indexOf("function markForRearm"));
  const body = marker.slice(0, marker.indexOf("\n}"));
  assert.match(body, /prLabels\(pr\.number, pr\.repo\)/,
    "it must ASK the PR what it now carries -- an exit code says the request was accepted");
  assert.match(body, /includes\(REARM_LABEL\)/);
  assert.doesNotMatch(body, /return true;\s*$/,
    "no path may report success without the read");

  assert.match(src, /!markForRearm\(pr\)/,
    "and takeHold must ACT on the answer: an unverified marker is a re-arm that silently will not happen");
  const takeHold = src.slice(src.indexOf("function takeHold"));
  assert.match(takeHold.slice(0, takeHold.indexOf("\n}")), /could not mark it/,
    "the refusal must say what will happen next -- `pr:release` leaving the PR unarmed is the "
    + "consequence, and a message naming only the failed write does not tell the operator that");
});

// --- #1481: THROUGH THE REAL CLI, over the fake code host. A --steal that removed another session's hold and then failed to add its own exited 1 -- REFUSED, "nothing done" -- measured at 8244cf0f.
// The fake keeps the PR's labels, so each test reads what actually LANDED, not what was said. A11-160 (step 9): the command runs as a process (`pr-hold.ts` ends in `main()`), and the code host it asks is the
// fake's (`holdOverFake`), seeded with the pull request and told which write to refuse; nothing here answers GitHub's text for a `gh` command. How GitHub words an answer and which argument list a write is are
// `plugins/github/rows/pullwork-rows.test.ts`, and two cases stay over a `gh` on PATH at the end of this file: the command end to end through the real plugin.

const PR_HOLD_CLI = fileURLToPath(new URL("../pr-hold.ts", import.meta.url));
// The exit code pr-hold.ts header documents for DISPLACED_NOT_HELD.
const DISPLACED_NOT_HELD_EXIT = 3;
const PR = "9001";
const FIRST = "a11ign/a11ign";
const PROJECT = { first: FIRST, keyed: {} };
const LABEL_WRITE = `editHeldPullLabel #${PR}`;

/** The label writes the command asked of the code host, in order, as `add hold:x` / `remove hold:x`. */
const labelWrites = (asked: string[]) => asked.flatMap((call) => /^editHeldPullLabel (add|remove) (\S+)/.exec(call)?.slice(1).join(" ") ?? []);

/** Runs `pr-hold.ts` for PR 9001 over the fake code host holding `pull` (and what else `repository` says), with `argv` after the number. */
function holdOver(pull: HoldPull, repository: HoldRepoSpec, ...argv: string[]) {
  const run = holdOverFake(PROJECT, { home: FIRST, repos: { [FIRST]: { ...repository, pulls: { [PR]: pull } } } }, PR, ...argv);
  const held = run.repos[FIRST];
  return { ...run, labels: held.pulls[PR].labels, comments: held.pulls[PR].comments, repoLabels: held.repoLabels };
}

test("#1481 ACCEPTANCE: a --steal removes the other hold, then the ADD fails -- exit 3 naming the removed label, never 1", () => {
  const result = holdOver({ labels: ["hold:dispatcher", "lane:any"] }, { refuse: { [`${LABEL_WRITE} add hold:worker-judge`]: "simulated: API rate limit already exceeded" } },
    "--session=worker-judge", "--steal");
  assert.equal(result.status, DISPLACED_NOT_HELD_EXIT, `a failure after a landed removal must be DISPLACED_NOT_HELD; got ${result.status}: ${result.stderr}`);
  assert.match(result.stdout, /#9001: STEALING from dispatcher/);
  assert.match(result.stderr, /^#9001: DISPLACED BUT NOT HELD \(exit 3\) -- removed hold:dispatcher; /m);
  assert.match(result.stderr, /hold:worker-judge was NOT added: [\s\S]*simulated: API rate limit already exceeded/);
  assert.deepEqual(result.labels, ["lane:any"], "the removal LANDED and the add did not -- read from the world's state");
  assert.deepEqual(labelWrites(result.asked), ["remove hold:dispatcher", "add hold:worker-judge"], "the removal precedes the failing add, and nothing else is written");
});

test("#1481: a steal from TWO holders whose second removal fails -- exit 3 naming only the removal that landed", () => {
  const result = holdOver({ labels: ["hold:dispatcher", "hold:worker-capture"] }, { refuse: { [`${LABEL_WRITE} remove hold:worker-capture`]: "simulated: removing hold:worker-capture failed" } },
    "--session=worker-judge", "--steal");
  assert.equal(result.status, DISPLACED_NOT_HELD_EXIT, result.stderr);
  assert.match(result.stderr, /-- removed hold:dispatcher; the next label write failed, so hold:worker-judge was NOT added/);
  assert.doesNotMatch(result.stderr, /removed hold:dispatcher, hold:worker-capture/);
  assert.deepEqual(result.labels, ["hold:worker-capture"]);
});

test("#1481 CONTROL: the FIRST removal fails -- nothing landed, so it exits 1 as before, with no DISPLACED report", () => {
  const result = holdOver({ labels: ["hold:dispatcher"] }, { refuse: { [`${LABEL_WRITE} remove hold:dispatcher`]: "simulated: removing hold:dispatcher failed" } },
    "--session=worker-judge", "--steal");
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr, /DISPLACED BUT NOT HELD/);
  assert.deepEqual(result.labels, ["hold:dispatcher"], "nothing was written");
  assert.deepEqual(labelWrites(result.asked), ["remove hold:dispatcher"], "the add is never reached");
});

test("#1481 CONTROL: every write succeeds -- exit 0, and the PR is held by this session alone", () => {
  const result = holdOver({ labels: ["hold:dispatcher"] }, {}, "--session=worker-judge", "--steal");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.labels, ["hold:worker-judge"]);
  assert.match(result.stdout, /#9001 is now held by worker-judge, and dispatcher no longer holds it/);
});

test("#2996: a take records WHY as a marker comment, `--until` as a readable `Waiting-for:` line and no `--until` as an honest 'no condition' note", () => {
  const until = holdOver({}, {}, "--session=ceo", "--until=closed #2867");
  assert.equal(until.status, 0, until.stderr);
  assert.equal(until.comments.length, 1);
  assert.match(until.comments[0], /^<!-- pr-hold-until -->\nHeld by `ceo`\.\nWaiting-for: closed #2867$/);
  const none = holdOver({}, {}, "--session=ceo");
  assert.equal(none.status, 0, none.stderr);
  assert.match(none.comments[0], /No condition was named/);
  assert.doesNotMatch(none.comments[0], /Waiting-for:/, "a hold with no reason must not inherit one");
});

test("#1481: the header documents exit 3, DISPLACED_NOT_HELD", () => {
  const header = readFileSync(PR_HOLD_CLI, "utf8").split("import ")[0];
  assert.match(header, /^ \*\s+3\s+DISPLACED_NOT_HELD -- a --steal REMOVED another session's hold/m);
});

// --- #3862: the FIRST hold by a session adds a label the repository does not have yet. `gh pr edit --add-label`
// answers `'hold:<session>' not found` and the take died with a Node stack, so every new session created its
// label by hand. The world's `repoLabels` is what makes "not found" happen: an add of a label it lacks is refused unless the caller asked for the label to be made. ---

test("#3862 ACCEPTANCE: the first hold by a session ASKS for its label to be made, with the description the hand-made ones carry, and holds the PR", () => {
  const result = holdOver({}, { repoLabels: ["lane:any"] }, "--session=worker-new");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.labels, ["hold:worker-new"], "read from the world's state: the label LANDED on the PR");
  assert.deepEqual(result.repoLabels, ["lane:any", "hold:worker-new"], "and the repository holds it now: the add was made with a description to make it with");
  assert.ok(result.asked.includes(`editHeldPullLabel add hold:worker-new (made with "This PR is HELD by worker-new and must not merge.") ${FIRST}#${PR}`), JSON.stringify(result.asked));
});

test("#3862 CONTROL: a label that already exists is held with, and the repository's labels are as they were", () => {
  const result = holdOver({}, { repoLabels: ["hold:worker-old"] }, "--session=worker-old");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.repoLabels, ["hold:worker-old"]);
  assert.deepEqual(result.labels, ["hold:worker-old"]);
});

test("#3862: a refusal of the add is raised, exit 1 `REFUSED-nothing-done`, and nothing is made or held", () => {
  const result = holdOver({}, { repoLabels: [], refuse: { [`${LABEL_WRITE} add hold:worker-new`]: "simulated: API rate limit already exceeded" } }, "--session=worker-new");
  assert.equal(result.status, 1, "REFUSED-nothing-done, as before");
  assert.match(result.stderr, /simulated: API rate limit already exceeded/);
  assert.deepEqual(result.repoLabels, [], "a rate limit is not a missing label");
  assert.deepEqual(result.labels, []);
});

// --- the command END TO END through the real plugin, over a `gh` first on PATH that keeps the PR's labels in a state file (a process stub is the only way to test a CLI against the program it starts) ---

const EXECUTABLE = 0o755;


/** The stub: `pr view --json labels` reads the state; `pr edit` writes it, or exits 1 where the state says to. */
const STUB_GH = `#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const statePath = path.join(__dirname, "state.json");
const args = process.argv.slice(2);
fs.appendFileSync(path.join(__dirname, "argv.log"), args.join(" ") + "\\n");
const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
const flag = (name) => { const at = args.indexOf(name); return at < 0 ? null : args[at + 1]; };
if (args[0] === "pr" && args[1] === "view") {
  const fields = flag("--json");
  if (fields === "labels") process.stdout.write(JSON.stringify({ labels: state.labels.map((name) => ({ name })) }));
  else if (fields === "comments") process.stdout.write(JSON.stringify({ comments: (state.comments || []).map((body) => ({ body })) }));
  else process.stdout.write(JSON.stringify({ autoMergeRequest: null, state: "OPEN" }));
  process.exit(0);
}
if (args[0] === "pr" && args[1] === "comment") {
  state.comments = (state.comments || []).concat([flag("--body")]);
  fs.writeFileSync(statePath, JSON.stringify(state));
  process.exit(0);
}
if (args[0] === "label" && args[1] === "create") {
  if (state.failCreate) { process.stderr.write("simulated: label create is forbidden\\n"); process.exit(1); }
  state.repoLabels = (state.repoLabels || []).concat([args[2]]);
  state.descriptions = Object.assign({}, state.descriptions, { [args[2]]: flag("--description") });
  fs.writeFileSync(statePath, JSON.stringify(state));
  process.exit(0);
}
if (args[0] === "pr" && args[1] === "edit") {
  const remove = flag("--remove-label");
  const add = flag("--add-label");
  if (remove !== null && state.failRemoveOf === remove) { process.stderr.write("simulated: removing " + remove + " failed\\n"); process.exit(1); }
  if (remove !== null) state.labels = state.labels.filter((label) => label !== remove);
  if (add !== null && state.failAdd) { process.stderr.write("simulated: API rate limit already exceeded\\n"); process.exit(1); }
  if (add !== null && state.repoLabels && !state.repoLabels.includes(add)) { process.stderr.write("'" + add + "' not found\\n"); process.exit(1); }
  if (add !== null) state.labels.push(add);
  fs.writeFileSync(statePath, JSON.stringify(state));
  process.exit(0);
}
process.exit(1);
`;

/** `repoLabels`, when given, is the set of labels the repository HAS: `pr edit --add-label` of any other answers "not found", as `gh` does. */
type HoldStubState = { labels: string[], failAdd?: boolean, failRemoveOf?: string, repoLabels?: string[], failCreate?: boolean };

/** Runs `pr-hold.ts` for PR 9001 with the stub first on PATH and no token in the environment. */
function withStubbedHold(state: HoldStubState, ...argv: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "pr-hold-1481-"));
  try {
    writeFileSync(join(dir, "state.json"), JSON.stringify(state));
    writeFileSync(join(dir, "gh"), STUB_GH);
    chmodSync(join(dir, "gh"), EXECUTABLE);
    const spawned = spawnSync(process.execPath, [PR_HOLD_CLI, PR, ...argv],
      { encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH ?? ""}`, HOME: process.env.HOME ?? "",
        // Without the host's declaration the CLI refuses before it ever calls `gh`, so the stub's argv.log is never written: a tool checkout has no project beside it.
        ...(process.env.AGENT_ORG_HOST && { AGENT_ORG_HOST: process.env.AGENT_ORG_HOST }) } });
    const after = JSON.parse(readFileSync(join(dir, "state.json"), "utf8")) as
      { labels: string[]; comments?: string[]; repoLabels?: string[]; descriptions?: Record<string, string> };
    const calls = readFileSync(join(dir, "argv.log"), "utf8").split("\n").filter(Boolean);
    return { status: spawned.status, stdout: spawned.stdout, stderr: spawned.stderr, labels: after.labels, comments: after.comments ?? [], calls,
      repoLabels: after.repoLabels ?? [], descriptions: after.descriptions ?? {} };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("END TO END (#1481): over `gh`, a --steal removes the other hold, then the ADD fails -- exit 3, the removal landed, and the argument lists were the plugin's", () => {
  const result = withStubbedHold({ labels: ["hold:dispatcher", "lane:any"], failAdd: true }, "--session=worker-judge", "--steal");
  assert.equal(result.status, DISPLACED_NOT_HELD_EXIT, `a failure after a landed removal must be DISPLACED_NOT_HELD; got ${result.status}: ${result.stderr}`);
  assert.match(result.stderr, /^#9001: DISPLACED BUT NOT HELD \(exit 3\) -- removed hold:dispatcher; /m);
  assert.match(result.stderr, /hold:worker-judge was NOT added: [\s\S]*simulated: API rate limit already exceeded/);
  assert.deepEqual(result.labels, ["lane:any"], "the removal LANDED and the add did not -- read from the stub's state");
  const removeAt = result.calls.findIndex((c) => c.includes("--remove-label hold:dispatcher"));
  const addAt = result.calls.findIndex((c) => c.includes("--add-label hold:worker-judge"));
  assert.ok(removeAt >= 0 && addAt > removeAt, `the removal must precede the failing add: ${JSON.stringify(result.calls)}`);
});

test("END TO END (#3862): over `gh`, the first hold by a session CREATES its label, with the description the hand-made ones carry, and holds the PR", () => {
  const result = withStubbedHold({ labels: [], repoLabels: ["lane:any"] }, "--session=worker-new");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.labels, ["hold:worker-new"], "read from the stub's state: the label LANDED on the PR");
  const created = result.calls.filter((c) => c.startsWith("label create"));
  assert.equal(created.length, 1, JSON.stringify(result.calls));
  assert.match(created[0], /^label create hold:worker-new .*--repo \S+/, "the repository is named, not inferred from a cwd");
  assert.equal(result.descriptions["hold:worker-new"], "This PR is HELD by worker-new and must not merge.");
  assert.deepEqual(result.repoLabels, ["lane:any", "hold:worker-new"]);
});
