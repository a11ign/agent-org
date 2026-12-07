// no-token: none -- `gh` is a fake that answers from a table of pull requests, branches and default branches: no network, and no pull request is touched
import { test } from "node:test";
import assert from "node:assert/strict";
import { ancestryDecides, baseKindOf, branchDecides, sweepRetargets, sweepRetargetsAsync, type Gh } from "./stack-retarget.ts";

const STACKED = "https://github.com/a11ign/agent-org/pull/1749";
const OTHER = "https://github.com/a11ign/agent-org/pull/1750";

type World = {
  /** The stacked pull request's base, and its state. */
  base: string;
  state?: string;
  /** The default branch of the repository. */
  defaultBranch?: string;
  /** The states of the pull requests whose head is a branch, by name: `heads[branch]`. */
  heads?: Record<string, string[]>;
  /** The branches that exist. */
  branches?: string[];
  /** The commit a branch is at now, by name (A11-466). A branch not named here is at the commit its merged pull request merged, so it has nothing since. */
  branchHeads?: Record<string, string>;
  /** The commits that are on the default branch, whatever pull request they came by (A11-466). */
  onDefault?: string[];
  /** The message `gh pr edit` fails with, when it refuses the edit. */
  editRefused?: string;
  /** Pull requests whose view fails, by URL. */
  unreadable?: string[];
};

/** The value that follows `flag` in `args`, as `gh` reads its options. */
const valueAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

/** The commit a merged pull request from `branch` merged, and the one the branch is at unless `world` says it moved on. */
const mergedOid = (branch: string) => `merged-${branch}`;
const headOf = (world: World, branch: string) => world.branchHeads?.[branch] ?? mergedOid(branch);

/** A `gh` that answers from `world` and records each call. A `pr edit` moves the base in `world`, as GitHub does. */
function fakeGh(world: World) {
  const calls: string[][] = [];
  const pulls: Record<string, { base: string; state: string }> = {
    [STACKED]: { base: world.base, state: world.state ?? "OPEN" },
    [OTHER]: { base: world.base, state: "OPEN" },
  };
  const viewOf = (target: string): string => {
    if (world.unreadable?.includes(target)) throw new Error("gh: could not resolve (HTTP 502)");
    const pull = pulls[target];
    return JSON.stringify({ baseRefName: pull.base, state: pull.state });
  };
  const branchHeadOf = (subcommand: string): string => {
    const branch = decodeURIComponent(subcommand.split("/branches/")[1]);
    if (world.branches?.includes(branch)) return headOf(world, branch);
    throw new Error("gh: Not Found (HTTP 404)");
  };
  const editBase = (args: string[], target: string): string => {
    if (world.editRefused !== undefined) throw new Error(world.editRefused);
    pulls[target].base = valueAfter(args, "--base");
    return "";
  };
  const gh: Gh = (args) => {
    calls.push(args);
    // `gh pr <verb> <url>` and `gh api <path>`: the URL or path is the third word of a pull request call and the second of `api`.
    const [command, subcommand, target] = args;
    if (command === "pr" && subcommand === "view") return viewOf(target);
    if (command === "repo" && subcommand === "view") return `${world.defaultBranch ?? "main"}\n`;
    if (command === "pr" && subcommand === "list") return JSON.stringify((world.heads?.[valueAfter(args, "--head")] ?? []).map((state) => ({ state, headRefOid: mergedOid(valueAfter(args, "--head")) })));
    if (command === "api" && subcommand.includes("/compare/")) {
      const commit = subcommand.split("...")[1];
      return world.onDefault?.includes(commit) ? "behind" : "diverged";
    }
    if (command === "api") return branchHeadOf(subcommand);
    if (command === "pr" && subcommand === "edit") return editBase(args, target);
    throw new Error(`unexpected gh ${args.join(" ")}`);
  };
  return { gh, calls, pulls };
}

/** The bases the run's blockers are on, which the sweep may move: the stacked pull request's base is one of them in every test but the one that says otherwise. */
const STACKED_ON = new Set(["nbf-1-fit"]);

const sweep = (urls: string[], gh: Gh, previous: Record<string, string> = {}, stacked: ReadonlySet<string> = STACKED_ON) => {
  const said: string[] = [];
  const notes = sweepRetargets({ urls, previous, stacked, defaults: new Map(), gh, log: (line) => said.push(line) });
  return { notes, said };
};

test("A11-106: a base no blocker of the run is on is not moved, even when a pull request from that branch merged", () => {
  const fake = fakeGh({ base: "release/2", heads: { "release/2": ["MERGED"] }, branches: ["release/2"] });
  const { notes, said } = sweep([STACKED], fake.gh);
  assert.deepEqual([notes, said], [{}, []]);
  assert.equal(fake.calls.some((args) => args[1] === "edit"), false, "the worker's own base is not the board's to move");
});

test("A11-106: a stacked pull request whose base merged is moved to the default branch, and its head is never touched", () => {
  const fake = fakeGh({ base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"] });
  const { notes, said } = sweep([STACKED], fake.gh);
  assert.deepEqual(notes, {}, "retargeted, so nothing is said");
  assert.deepEqual(fake.calls.filter((args) => args[1] === "edit"), [["pr", "edit", STACKED, "--base", "main"]], "one edit, to the default branch");
  assert.equal(fake.pulls[STACKED].base, "main", "read back");
  assert.equal(fake.calls.some((args) => ["push", "rebase", "merge", "ready", "close"].includes(args[1] ?? args[0])), false, "no push, rebase, merge, or close");
  assert.deepEqual(said, [`${STACKED}: its base nbf-1-fit merged, so it now targets main`]);
});

const GONE: World = { base: "nbf-1-fit", heads: { "nbf-1-fit": ["CLOSED"] } };
/** The `gh` calls among `calls` that change a pull request on GitHub: its base, its labels, its branch, its state. */
const writes = (calls: string[][]) => calls.filter((args) => args[1] === "edit" || args.includes("-X") || ["push", "rebase", "merge", "ready", "close"].includes(args[1] ?? args[0]));
const MOVED = `${STACKED}: its base nbf-1-fit is gone with nothing merged from it, so it now targets main`;

test("A11-501: a stacked base whose branch was deleted with nothing merged is retargeted to the default branch, with no note, and its head is never touched", () => {
  const fake = fakeGh(GONE);
  const { notes, said } = sweep([STACKED], fake.gh);
  assert.deepEqual(writes(fake.calls), [["pr", "edit", STACKED, "--base", "main"]], "one edit, and nothing else is written: no label, push, rebase, merge, ready or close");
  assert.equal(fake.pulls[STACKED].base, "main", "read back");
  assert.deepEqual(notes, {}, "a retarget that worked needs nobody, so nothing is said");
  assert.deepEqual(said, [MOVED]);
});

test("A11-501: a gone base whose retarget GitHub refuses keeps a retry note, and the next sweep retargets it again", () => {
  const fake = fakeGh({ ...GONE, editRefused: "gh: Resource not accessible by integration (HTTP 403)" });
  const first = sweep([STACKED], fake.gh);
  assert.equal(first.notes[STACKED], `Needs retarget: ${STACKED} still targets nbf-1-fit, whose branch is gone; retarget failed, and agent-org tries again: gh: Resource not accessible by integration (HTTP 403)`);
  assert.deepEqual(first.said, [`${STACKED}: could not be retargeted from nbf-1-fit to main: gh: Resource not accessible by integration (HTTP 403)`]);
  const second = sweep([STACKED], fake.gh, first.notes);
  assert.equal(fake.calls.filter((args) => args[1] === "edit").length, 2, "the edit is made again");
  assert.equal(second.notes[STACKED], first.notes[STACKED]);
});

test("A11-501: a retarget that GitHub made but whose read-back failed is a note, which the next sweep, finding it moved, drops", () => {
  const fake = fakeGh(GONE);
  let readBack = 0;
  const isReadBack = (args: string[]) => valueAfter(args, "--json") === "baseRefName,state" && fake.calls.some((call) => call[1] === "edit");
  const gh: Gh = (args) => {
    if (isReadBack(args) && readBack++ === 0) throw new Error("gh: HTTP 502");
    return fake.gh(args);
  };
  const first = sweep([STACKED], gh);
  assert.match(first.notes[STACKED] ?? "", /retarget failed, and agent-org tries again: gh: HTTP 502$/);
  const second = sweep([STACKED], gh, first.notes);
  assert.deepEqual(second.notes, {}, "on its new base, its retarget note is gone");
  assert.equal(fake.calls.filter((args) => args[1] === "edit").length, 1);
});

test("A11-501: a gone base is retargeted to the repository's own default branch, whatever it is called", () => {
  const fake = fakeGh({ base: "nbf-1-fit", defaultBranch: "release/2", heads: {} });
  assert.deepEqual(sweep([STACKED], fake.gh).notes, {});
  assert.equal(fake.pulls[STACKED].base, "release/2");
});

test("A11-501: a gone base that is not one the run was stacked on is still left alone", () => {
  const fake = fakeGh({ base: "someone-else", heads: { "someone-else": ["CLOSED"] } });
  assert.deepEqual(Object.values(sweep([STACKED], fake.gh)), [{}, []]);
  assert.deepEqual(writes(fake.calls), []);
});

test("A11-106: a base an open pull request builds on, a long-lived branch no pull request came from, and the default branch are left alone", () => {
  const worlds: World[] = [
    { base: "nbf-1-fit", heads: { "nbf-1-fit": ["OPEN", "MERGED"] }, branches: ["nbf-1-fit"] },
    { base: "release/2", heads: {}, branches: ["release/2"] },
    { base: "main", heads: {} },
  ];
  const assertLeavesBaseAlone = (world: World): void => {
    const fake = fakeGh(world);
    const { notes, said } = sweep([STACKED], fake.gh);
    assert.deepEqual([notes, said], [{}, []], JSON.stringify(world));
    assert.equal(fake.calls.some((args) => args[1] === "edit"), false, JSON.stringify(world));
  };
  for (const world of worlds) assertLeavesBaseAlone(world);
});

test("A11-106: a refused edit keeps its reason on the pull request, and the next sweep asks again", () => {
  const fake = fakeGh({ base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"], editRefused: "gh: Resource not accessible by integration (HTTP 403)" });
  const first = sweep([STACKED], fake.gh);
  assert.equal(first.notes[STACKED], `Needs retarget: ${STACKED} still targets nbf-1-fit, whose pull request merged; retarget failed, and agent-org tries again: gh: Resource not accessible by integration (HTTP 403)`);
  assert.equal(first.said.length, 1);
  const second = sweep([STACKED], fake.gh, first.notes);
  assert.equal(fake.calls.filter((args) => args[1] === "edit").length, 2, "the edit is made again");
  assert.match(second.notes[STACKED] ?? "", /retarget failed/);
});

test("A11-106: a pull request that cannot be read keeps the note it had, and is asked again, never retargeted on a guess", () => {
  const fake = fakeGh({ base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"], unreadable: [STACKED] });
  const previous = { [STACKED]: "Needs retarget: earlier" };
  const { notes, said } = sweep([STACKED], fake.gh, previous);
  assert.deepEqual(notes, previous);
  assert.equal(fake.calls.some((args) => args[1] === "edit"), false);
  assert.match(said[0], /its base could not be checked, so the next sweep asks again/);
});

test("A11-106: a branch that cannot be looked up, rather than found missing, is not said to be gone", () => {
  const gh: Gh = (args) => {
    if (args[0] === "pr" && args[1] === "view") return JSON.stringify({ baseRefName: "nbf-1-fit", state: "OPEN" });
    if (args[0] === "repo") return "main\n";
    if (args[0] === "pr" && args[1] === "list") return "[]";
    throw new Error("gh: Bad credentials (HTTP 401)");
  };
  const { notes } = sweep([STACKED], gh);
  assert.deepEqual(notes, {}, "an answer that is not a 404 is no evidence the branch is gone");
});

test("A11-106: the default branch of a repository is read once per sweep, however many of its pull requests are asked", () => {
  const fake = fakeGh({ base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"] });
  const defaults = new Map<string, string>();
  sweepRetargets({ urls: [STACKED, OTHER], previous: {}, stacked: STACKED_ON, defaults, gh: fake.gh, log: () => {} });
  assert.equal(fake.calls.filter((args) => args[0] === "repo").length, 1);
  assert.deepEqual([...defaults], [["a11ign/agent-org", "main"]]);
});

test("A11-106: a pull request that already merged or closed is not retargeted", () => {
  const fake = fakeGh({ base: "nbf-1-fit", state: "MERGED", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"] });
  assert.deepEqual(sweep([STACKED], fake.gh).notes, {});
  assert.equal(fake.calls.some((args) => args[1] === "edit"), false);
});

test("A11-106: the base's kind is merged when its pull request merged with none open, gone when its branch is missing, and kept when it exists", () => {
  const at = (state: string) => [{ state, oid: "c1" }];
  const kind = (base: string, heads: { state: string; oid: string }[], branchHead: string | undefined) => baseKindOf({ base, defaultBranch: "main", heads, branchHead, headOnDefault: () => false });
  assert.equal(kind("main", at("MERGED"), "c1"), "current");
  assert.equal(kind("b", [...at("MERGED"), ...at("OPEN")], "c1"), "current");
  assert.equal(kind("b", at("MERGED"), undefined), "merged");
  assert.equal(kind("b", at("MERGED"), "c1"), "merged");
  assert.equal(kind("b", at("CLOSED"), undefined), "gone");
  assert.equal(kind("b", [], "c1"), "kept");
});

test("A11-466: a base whose pull request merged but whose branch has moved on is ahead, unless its head is on the default branch", () => {
  const heads = [{ state: "MERGED", oid: "c1" }];
  const kind = (headOnDefault: () => boolean) => baseKindOf({ base: "b", defaultBranch: "main", heads, branchHead: "c2", headOnDefault });
  assert.equal(kind(() => false), "ahead");
  assert.equal(kind(() => true), "merged");
});

test("A11-466: a stacked pull request keeps its base when an earlier pull request from the branch merged and the branch has commits since that are not on the default branch", () => {
  const fake = fakeGh({ base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"], branchHeads: { "nbf-1-fit": "step-3" } });
  const { notes, said } = sweep([STACKED], fake.gh);
  assert.deepEqual([notes, said], [{}, []]);
  assert.equal(fake.calls.some((args) => args[1] === "edit"), false, "the base's step 3 is not reviewed or merged, so the pull request stays on it");
  assert.equal(fake.pulls[STACKED].base, "nbf-1-fit");
});

test("A11-466: the comparison names a default branch with a slash as GitHub reads it, its slash kept", () => {
  const fake = fakeGh({ base: "nbf-1-fit", defaultBranch: "release/2", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"], branchHeads: { "nbf-1-fit": "step-3" } });
  sweep([STACKED], fake.gh);
  assert.deepEqual(fake.calls.filter((args) => args[1]?.includes("/compare/")).map((args) => args[1]), ["repos/a11ign/agent-org/compare/release/2...step-3"]);
});

test("A11-466: a base whose head is on the default branch is retargeted, as a squash merge leaves it (the head is not the commit the pull request merged)", () => {
  const fake = fakeGh({ base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"], branchHeads: { "nbf-1-fit": "later" }, onDefault: ["later"] });
  const { said } = sweep([STACKED], fake.gh);
  assert.deepEqual(said, [`${STACKED}: its base nbf-1-fit merged, so it now targets main`]);
  assert.equal(fake.pulls[STACKED].base, "main");
});

test("A11-149: two instances sweep one stacked pull request, and one edit moves its base: the second reads the default branch and edits nothing", () => {
  const fake = fakeGh({ base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"] });
  // Each sweep is one instance's pool, with its own memory of the default branch, and the two share the one pull request on GitHub.
  const first = sweep([STACKED], fake.gh);
  const second = sweep([STACKED], fake.gh);
  assert.deepEqual([first.notes, second.notes], [{}, {}], "neither says anything: the first retargeted it and the second found it done");
  assert.deepEqual(fake.calls.filter((args) => args[1] === "edit"), [["pr", "edit", STACKED, "--base", "main"]], "exactly one edit reaches GitHub");
  assert.equal(fake.pulls[STACKED].base, "main", "the base is the default branch after both sweeps");
});

// A11-282: THE SWEEP IS THE SAME WHETHER ITS `gh` HOLDS THE PROCESS OR NOT. The instance's loop runs it through an asynchronous `gh`; these hold the two to one answer.
const WORLDS: Record<string, World> = {
  "a merged base is moved": { base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"] },
  "a deleted base with nothing merged is moved": { base: "nbf-1-fit", heads: { "nbf-1-fit": ["CLOSED"] } },
  "a deleted base whose edit is refused is a note": { base: "nbf-1-fit", heads: { "nbf-1-fit": ["CLOSED"] }, editRefused: "gh: Resource not accessible by integration (HTTP 403)" },
  "a base an open pull request builds on is left": { base: "nbf-1-fit", heads: { "nbf-1-fit": ["OPEN", "MERGED"] }, branches: ["nbf-1-fit"] },
  "a long-lived branch is left": { base: "release/2", heads: {}, branches: ["release/2"] },
  "a base that moved on after its merged pull request is left": { base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"], branchHeads: { "nbf-1-fit": "step-3" } },
  "a refused edit is a note": { base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"], editRefused: "gh: Resource not accessible by integration (HTTP 403)" },
  "an unreadable pull request keeps its note": { base: "nbf-1-fit", heads: { "nbf-1-fit": ["MERGED"] }, branches: ["nbf-1-fit"], unreadable: [STACKED] },
};

for (const [name, world] of Object.entries(WORLDS)) {
  test(`A11-282: the asynchronous sweep asks what the synchronous one asks and answers what it answers: ${name}`, async () => {
    const previous = { [STACKED]: "Needs retarget: earlier" };
    const synchronous = fakeGh(world);
    const expected = sweep([STACKED, OTHER], synchronous.gh, previous);
    const asynchronous = fakeGh(world);
    const said: string[] = [];
    const notes = await sweepRetargetsAsync({ urls: [STACKED, OTHER], previous, stacked: STACKED_ON, defaults: new Map(), log: (line) => said.push(line) },
      (args) => new Promise((done, fail) => setImmediate(() => { try { done(asynchronous.gh(args)); } catch (err) { fail(err); } })));
    assert.deepEqual(notes, expected.notes);
    assert.deepEqual(said, expected.said);
    assert.deepEqual(asynchronous.calls, synchronous.calls, "the same calls in the same order");
  });
}

test("A11-282: the branch is looked for, and compared with the default branch, exactly when the kind of the base depends on it", () => {
  for (const base of ["main", "nbf-1-fit"]) {
    for (const states of [[], ["OPEN"], ["MERGED"], ["CLOSED"], ["OPEN", "MERGED"]]) {
      for (const moved of [false, true]) assertComparedExactlyWhenDecisive({ base, states, moved });
    }
  }
});

/** Asserts that a base `base` whose pull requests are in `states`, and whose branch has `moved` on or not, is compared with the default branch exactly when `ancestryDecides` says it matters. */
function assertComparedExactlyWhenDecisive({ base, states, moved }: { base: string; states: string[]; moved: boolean }): void {
  const heads = states.map((state) => ({ state, oid: "c1" }));
  const calls: string[] = [];
  const branchHead = branchDecides({ base, defaultBranch: "main", heads }) ? (moved ? "c2" : "c1") : undefined;
  baseKindOf({ base, defaultBranch: "main", heads, branchHead, headOnDefault: () => { calls.push("compared"); return false; } });
  const label = `${base} ${states.join("+")} moved=${moved}`;
  assert.equal(ancestryDecides({ heads, branchHead }), calls.length > 0, label);
}
