// no-token: none -- the code host is the fake one; nothing here reaches GitHub
//
// a11ign/agent-org#719 (class `closed-on-merge-not-outcome`; a11ign#4627): THE VERIFY ROW HAS TO BE FILED BY THE PATH A NORMAL MERGE TAKES. `trunk.yml` runs the SWEEP on every
// push to main and the dispatch path only on a manual dispatch, and `fileVerifyRowsFor` had one caller, on the dispatch path: about 60 merged rows and no verify row.
//
// NO NETWORK: the code host is the fake one and every effect is a fixture, and the verify effects COUNT their calls, so "files nothing" is zero creates and a stray read would throw. POSITIVE
// CONTROLS, NAMED (an emptiness assertion points at where its population is): `LIVE` is the non-empty population every "files nothing" case is the negative of, and case 8
// walks the tree for the closing paths and requires BOTH known ones to be found before it asserts anything about them. Mutations are in the PR's `.acceptance/` file.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { closeOnePr, sweepExit, EXIT } from "./close-rows-sweep.ts";
import { forgetActivation, substituteCodeHost } from "./plugins/active.ts";
import { createFakeCodeHost } from "./plugins/fakes/code-host.ts";
import { fakeRow } from "./plugins/fakes/code-host-rows.ts";
import { verifyMarker, type VerifyEffects, type VerifyPlan } from "./verify-row.ts";

const MERGED = "2026-10-10T18:00:00Z";
const bodyWith = (doneWhen: string) => `## Region\n\nsrc/foo.ts\n\n## Done-when\n\n${doneWhen}\n`;
/** The instance that started this: Done-when 2 names a quoted record on another row, which `unfinishableItems` does not call a wait and the reading is lost on close. */
const LIVE_BODY = bodyWith("1. The tests pass.\n2. One record per use is quoted on #4627.");
const SEAT_BODY = bodyWith("1. The tests pass.\n2. ceo approves the wording.");
const PLAIN_BODY = bodyWith("1. The tests pass.\n2. The README names the flag.");

type Node = { number: number; state: "OPEN" | "CLOSED"; title: string; body: string };
const node = (over: Partial<Node> & { number: number }): Node => ({ state: "OPEN", title: `Row ${over.number}`, body: LIVE_BODY, ...over });

afterEach(() => forgetActivation());

function recorder(over: Partial<VerifyEffects> = {}) {
  const calls: string[] = [];
  const plans: VerifyPlan[] = [];
  const effects: VerifyEffects = {
    findExisting: () => null,
    create: (plan) => { plans.push(plan); calls.push(`create ${plan.title}`); return 9000 + plans.length; },
    blockBy: (child, on) => { calls.push(`blockBy ${child} ${on}`); },
    addSubIssue: (child, parent) => { calls.push(`sub ${child} ${parent}`); },
    board: (child) => { calls.push(`board ${child}`); return null; },
    ...over,
  };
  return { calls, plans, effects };
}

/** Runs `closeOnePr` for PR 900 with nothing live: the strip and the settle are fixtures, the verify effects are the recorder's, and what it printed comes back with the rows the world was asked to close. */
function sweep(nodes: Node[], effects: VerifyEffects, opts: Parameters<typeof fakeWorld>[1] = {}) {
  const said: string[] = [];
  const log = console.log;
  console.log = (...parts: unknown[]) => { said.push(parts.join(" ")); };
  try {
    const world = fakeWorld(nodes, opts);
    const result = closeOnePr(900, "o/r", { strip: () => {}, settle: () => ({ settled: true, refused: [] }), verify: effects });
    const closed = world.calls.filter((c) => c.startsWith("closeCompletedRow #")).map((c) => Number(c.slice("closeCompletedRow #".length)));
    return { result, said, closed };
  } finally {
    console.log = log;
  }
}

/** The fake code host for one merged PR declaring `nodes`: the rows are the world's, and a `closeFails` row's close is refused. Every close the world is asked for is recorded in its calls. Options: `mergedAt`, `closeFails`, the PR's `body` and `headRefName`, and the `pullNumbers` the world holds as pull requests. */
function fakeWorld(nodes: Node[], { mergedAt = MERGED as string | null, closeFails = [] as number[], body = "", headRefName = "agent/x", pullNumbers = [] as number[] } = {}) {
  const host = createFakeCodeHost();
  const world = host.rowsWorld;
  world.repo = "o/r";
  for (const node of nodes) {
    world.rows.set(node.number, fakeRow(world, node.number, { title: node.title, body: node.body, state: node.state, labels: ["lane:any", "priority"], milestone: { number: 1, title: "Out of release", description: null, dueOn: null } }));
    world.tail.closing.parents.set(node.number, 3900);
  }
  world.pulls.set(900, { number: 900, body, headRefName, labels: [], isDraft: false, armed: false, merged: true, mergedAt, createdAt: MERGED, comments: [],
    closes: nodes.map((n) => ({ number: n.number, labels: [] })) });
  for (const n of pullNumbers) world.pulls.set(n, { number: n, body: "", headRefName: `dependabot/bump-${n}`, labels: [], isDraft: false, armed: false, merged: true, mergedAt, createdAt: MERGED, comments: [], closes: [] });
  world.tail.closing.mergeShas.set(900, "abc1234");
  for (const n of closeFails) world.tail.closing.closeRefusals.set(n, new Error("HTTP 502"));
  substituteCodeHost(host);
  return world;
}

test("1. THE FAILING CASE: the sweep closes a row whose Done-when 2 reads \"one record per use is quoted on #4627\" and FILES the verify row, with the marker", () => {
  const { calls, plans, effects } = recorder();
  const { result, closed, said } = sweep([node({ number: 4630 })], effects);
  assert.deepEqual(closed, [4630], "the sweep closed it (the population is not empty)");
  assert.equal(plans.length, 1, "exactly one verify row");
  assert.ok(plans[0].body.includes(verifyMarker(4630)), "carries the idempotence marker");
  assert.match(plans[0].body, /## Done-when\n\n1\. One record per use is quoted on #4627\.\n/);
  assert.doesNotMatch(plans[0].body, /The tests pass/, "only the reading travels");
  assert.deepEqual(calls, ["create Verify Row 4630", "blockBy 9001 4630", "sub 9001 3900", "board 9001"], "behind a blocked-by edge on the build, under its epic");
  assert.equal(plans[0].blockedBy, 4630);
  assert.equal(plans[0].item.kind, "live-check");
  assert.deepEqual(result, { failed: [], unsettled: [], skipped: [] });
  const line = said.find((message) => message.includes("VERIFY-ROW:")) ?? "";
  assert.match(line, /^SWEEP: VERIFY-ROW: #4630 verify row #9001 FILED \(Not-before 2026-10-11T18:00:00Z\)\./, "the close NAMES the verify row it filed, as a SWEEP line");
});

test("2. a `seat-act` item still files NONE, and the close says plainly that it filed none and why", () => {
  const { calls, effects } = recorder();
  const { result, said, closed } = sweep([node({ number: 4631, body: SEAT_BODY })], effects);
  assert.deepEqual(closed, [4631]);
  assert.deepEqual(calls, [], "no create, no search");
  assert.deepEqual(result, { failed: [], unsettled: [], skipped: [] });
  const line = said.find((message) => message.includes("VERIFY-ROW:")) ?? "";
  assert.match(line, /^SWEEP: VERIFY-ROW: #4631 NONE FILED -- Not taken: "ceo approves the wording\." \(a seat's act: `ceo approves`\)/);
});

test("3. a build with no reading files nothing and prints no VERIFY-ROW line (the control for cases 1 and 2)", () => {
  const { calls, effects } = recorder();
  const { said, closed } = sweep([node({ number: 4632, body: PLAIN_BODY })], effects);
  assert.deepEqual(closed, [4632]);
  assert.deepEqual(calls, []);
  assert.equal(said.filter((message) => message.includes("VERIFY-ROW:")).length, 0);
});

test("4. a row GitHub closed natively (already closed) is filed too; a row that could not be closed is NOT", () => {
  const { calls, effects } = recorder();
  const { result, closed } = sweep([node({ number: 4633, state: "CLOSED" }), node({ number: 4634 })], effects, { closeFails: [4634] });
  assert.deepEqual(closed, []);
  assert.deepEqual(result.failed, [4634]);
  assert.deepEqual(calls.filter((c) => c.startsWith("create")), ["create Verify Row 4633"], "the already-closed build is filed, the one still open is not");
});

test("5. a second sweep over the same merge files no second verify row (the marker), and says which one it found", () => {
  const { calls, effects } = recorder({ findExisting: () => 9001 });
  const { said } = sweep([node({ number: 4630, state: "CLOSED" })], effects);
  assert.deepEqual(calls, []);
  assert.match(said.find((message) => message.includes("VERIFY-ROW:")) ?? "", /^SWEEP: VERIFY-ROW: #4630 already has verify row #9001 -- none filed\./);
});

test("6. a verify row that could not be filed is LOST: closeOnePr names it and the sweep exit cannot be DONE", () => {
  const { effects } = recorder({ create: () => { throw new Error("422"); } });
  const { result, said } = sweep([node({ number: 4630 })], effects);
  assert.deepEqual(result, { failed: [], unsettled: [], skipped: [], lost: [4630] });
  assert.match(said.find((message) => message.includes("VERIFY-ROW:")) ?? "", /#4630 NOT FILED -- creating the verify row failed \(422\)/);
  const exit = sweepExit(result);
  assert.equal(exit.code, EXIT.COULD_NOT_CLOSE);
  assert.match(exit.lines.join("\n"), /SWEEP: no verify row for 1 closed build row\(s\): #4630/);
  assert.deepEqual(sweepExit({ failed: [], unsettled: [] }), { code: EXIT.DONE, lines: [] }, "the control: nothing lost is DONE");
  assert.equal(sweepExit({ failed: [5], unsettled: [], lost: [4630] }).code, EXIT.COULD_NOT_CLOSE);
});

test("7. a PR whose merge time was not read files nothing and says NOT CHECKED, never `has none`", () => {
  const { calls, effects } = recorder();
  const { said } = sweep([node({ number: 4630 })], effects, { mergedAt: null });
  assert.deepEqual(calls, []);
  assert.match(said.join("\n"), /SWEEP: PR #900 merge time was not read, so #4630 NOT CHECKED for a verify row\./);
});

/** A11-539, the 12-05 case (a11ign/a11ign#5751 named the Dependabot pull request #5749): PR 900 resolved no closing reference, its branch ends in `number`, and its `Closes: none` reason names `#number`. */
const NONE_NAMING = (number: number) => ({ body: `Closes: none -- the bump in #${number} is not a row\n`, headRefName: `agent/bump-${number}` });

test("9. A11-539: a `Closes: none` reason whose number is a PULL REQUEST is skipped and said so, and the sweep exits DONE", () => {
  const { calls, effects } = recorder();
  const { result, said, closed } = sweep([], effects, { ...NONE_NAMING(5749), pullNumbers: [5749] });
  assert.deepEqual(closed, []);
  assert.deepEqual(calls, [], "nothing is filed for a number that is no row");
  assert.deepEqual(result, { failed: [], unsettled: [], skipped: [] }, "not a row that could not be closed");
  assert.ok(said.includes("SWEEP: #5749 is a pull request, not a row -- skipped"), said.join("\n"));
  assert.deepEqual(sweepExit(result), { code: EXIT.DONE, lines: [] });
});

test("10. CONTROL of 9: a number that is neither an issue nor a pull request is still a row that could not be read, and the sweep exits 1", () => {
  const { effects } = recorder();
  const { result, said } = sweep([], effects, NONE_NAMING(5749));
  assert.deepEqual(result.failed, [5749]);
  assert.ok(!said.some((line) => line.includes("is a pull request")), "nothing says it is a pull request");
  assert.equal(sweepExit(result).code, EXIT.COULD_NOT_CLOSE);
});

// --- the structural half: a path that closes a row from a merge and never files its verify row fails HERE ---

/** This file, excluded from its own walk in CODE (its fixtures name the call), with the reason beside it. */
const SELF = fileURLToPath(import.meta.url);
/** A file that closes a row and is NOT driven by a merge, with the reason: nothing here has a build to verify. */
const NOT_FROM_A_MERGE: Record<string, string> = {
  "plugins/github/rows/wake-rows.ts": "the GitHub plugin's write (A11-160 moved it out of `wake/merge-queue-wait.ts`) that closes a row whose question was ANSWERED (`answeredComment`), not one a pull request merged",
  "plugins/github/rows/closing-rows.ts": "the GitHub plugin's `closeCompletedRow` (A11-160 moved it out of `close-rows-for-merged-pr.ts` and `close-rows-sweep.ts`): the write itself, which the two close paths ask and which files nothing; they call `fileVerifyRowsFor` themselves",
  "plugins/github/rows/close-row.ts": "the GitHub plugin's write (A11-160 moved it out of `src/ticket-port/`) behind `worker-state.ts`'s close of a `Claimed-nothing:` row on the worker's own reading (`done <row> --met`), which names each Done-when item and the comment holding it; no pull request merged",
};
/** A file that writes the close itself (the plugin's `["issue", "close"` argument list) or asks the code host for it (`rows().closeCompletedRow(`): the close paths are the second kind since A11-160. */
const CLOSES_A_ROW = /\[\s*"issue",\s*"close"|rows\(\)\.closeCompletedRow\(/;
const CALLS_THE_VERIFY_ROW = /(?<!function )fileVerifyRowsFor\(/;

function sourceFiles(dir: URL): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return sourceFiles(new URL(`${entry.name}/`, dir));
    const path = fileURLToPath(new URL(entry.name, dir));
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") && path !== SELF ? [path] : [];
  });
}

test("8. every path that closes a row from a merge calls fileVerifyRowsFor (the positive control: both known paths are found first)", () => {
  // The tool's source and the bundled plugins: the GitHub plugin holds the write that closes a row (A11-160), and a path there is a path like any other. Names are from the tool's root.
  const roots = [new URL("./", import.meta.url), new URL("../plugins/", import.meta.url)];
  const nameOf = (path: string): string => (path.startsWith(fileURLToPath(roots[1]!)) ? `plugins/${path.slice(fileURLToPath(roots[1]!).length)}` : path.slice(fileURLToPath(roots[0]!).length));
  const closers = roots.flatMap((root) => sourceFiles(root)).filter((path) => CLOSES_A_ROW.test(readFileSync(path, "utf8")));
  const names = closers.map(nameOf);
  for (const known of ["close-rows-for-merged-pr.ts", "close-rows-sweep.ts"]) {
    assert.ok(names.includes(known), `the walk found ${known}, so an emptiness result below is a result`);
  }
  const unfiled = closers.filter((path) => !(nameOf(path) in NOT_FROM_A_MERGE) && !CALLS_THE_VERIFY_ROW.test(readFileSync(path, "utf8")));
  assert.deepEqual(unfiled.map(nameOf), [],
    "a file that closes a row from a merge must call fileVerifyRowsFor, or be named in NOT_FROM_A_MERGE with its reason");
  for (const name of Object.keys(NOT_FROM_A_MERGE)) assert.ok(names.includes(name), `${name} still closes a row, or its exemption is stale`);
});
