// module: the stale base of a stacked pull request (A11-106). A run stacked on a blocker's pull request keeps that pull request's branch as its base; when the blocker
// squash-merges and its branch is not deleted, GitHub does not retarget the stacked one, so it stays aimed at a dead branch. The sweep here moves such a pull request
// to the repository's default branch with `gh pr edit --base`, reads the base back, and never touches its head: no push, rebase or merge. A base no pull request ever
// came from (a long-lived branch) is nothing to say. Every call goes through the `gh` it is handed, which is the instance's, with the workers' account.
//
// A BASE WHOSE BRANCH IS GONE WITH NOTHING MERGED FROM IT IS MOVED TOO (A11-501). A pull request cannot merge into a deleted branch, so a new base is the only way on, and nothing is lost: its diff
// against the default branch carries the gone branch's commits. A move that worked is a log line and no note, as a merged base's is. The widened diff is left to the pull request's own review, with no
// extra flag (the plan's decision): the approval it had was given to its diff against the gone base, and a person who wants that diff read again asks for it.
import type { AsyncGh, Gh } from "./gh.ts";
import { pullOf } from "./pull-feedback.ts";

export type { AsyncGh, Gh };

/**
 * What a pull request's base is, as GitHub and the repository say: `current` for the default branch or one an open pull request builds on, `merged` for one
 * whose pull request merged and whose branch has nothing since (or is deleted), `ahead` for one whose pull request merged but whose branch has moved on to work
 * that is not on the default branch (A11-466), `gone` for a branch that is deleted with nothing merged on it, and `kept` for a branch that exists and no pull request came from.
 */
export type BaseKind = "current" | "merged" | "ahead" | "gone" | "kept";

/** A pull request whose head is the base branch: its state, and the commit its head was at. */
export type HeadPull = Readonly<{ state: string; oid: string }>;

/** Whether the base branch has to be looked for to tell the kind of a base: not for the default branch, nor for a base an open pull request builds on. PURE. */
export const branchDecides = ({ base, defaultBranch, heads }: { base: string; defaultBranch: string; heads: readonly HeadPull[] }): boolean =>
  base !== defaultBranch && !heads.some(({ state }) => state === "OPEN");

/** Whether a pull request from the base merged at the commit the branch is at now, so nothing was pushed since. PURE. */
const mergedAtHead = ({ heads, branchHead }: { heads: readonly HeadPull[]; branchHead: string | undefined }): boolean =>
  heads.some(({ state, oid }) => state === "MERGED" && oid === branchHead);

/**
 * Whether the base branch's current head must be compared with the default branch: when a pull request from it merged, and its head is not the commit that
 * pull request merged (a squash merge leaves the branch head off the default branch, so the commit the pull request merged settles it without the comparison). PURE.
 */
export const ancestryDecides = ({ heads, branchHead }: { heads: readonly HeadPull[]; branchHead: string | undefined }): boolean =>
  branchHead !== undefined && heads.some(({ state }) => state === "MERGED") && !mergedAtHead({ heads, branchHead });

const firstLine = (err: unknown): string => String((err as Error)?.message ?? err).split("\n")[0];

// THE SWEEP IS WRITTEN ONCE, AS STEPS THAT ASK `gh` AND ARE TOLD ITS ANSWER (A11-282). A step is a generator: it yields the arguments of a `gh` call, receives what `gh` printed (or has the failure thrown into it, where
// it can catch it), and returns its result. `sweepRetargets` drives the steps with the synchronous runner, as it always has; `sweepRetargetsAsync` drives the same steps with the asynchronous one, so the instance's loop
// is not held while GitHub answers. One body of rules, two ways to ask.
type Step<T> = Generator<string[], T, string>;

export type RetargetSweep = Readonly<{
  urls: readonly string[];
  previous: Readonly<Record<string, string>>;
  /** The branches the run's blockers' pull requests are on: the only bases this run was stacked on, so the only ones a retarget may move. */
  stacked: ReadonlySet<string>;
  /** The default branch of each repository, read once for the sweep (by `owner/repo`). */
  defaults: Map<string, string>;
  log: (line: string) => void;
}>;

/** A sweep to run against a synchronous `gh`. */
export type SyncRetargetSweep = RetargetSweep & Readonly<{ gh: Gh }>;

/** The sweep against a synchronous `gh`: the note each open pull request in `urls` needs (see {@link retargetSteps}). */
export function sweepRetargets({ gh, ...sweep }: SyncRetargetSweep): Record<string, string> {
  return driven(retargetSteps(sweep), gh);
}

/**
 * The steps of one sweep (see the note above): the note each open pull request in `urls` needs, by URL, after the retargets that are due are made. A merged base is moved
 * to the default branch, and so is a base whose branch is gone with nothing merged from it (A11-501); a retarget that fails is a note, tried again on the next sweep. A pull request
 * whose base is not one of `stacked` is none of the board's to move, and is left alone. A pull request
 * that cannot be read keeps the note it had (`previous`), and is asked again on the next sweep. A pull request with no note needs nothing said. Its head is never touched.
 */
function* retargetSteps({ urls, previous, stacked, defaults, log }: RetargetSweep): Step<Record<string, string>> {
  const notes: Record<string, string> = {};
  for (const url of urls) {
    const pull = pullOf(url);
    if (pull === null) continue;
    const repo = `${pull.owner}/${pull.repo}`;
    try {
      const current = yield* readPull(url);
      if (current.state !== "OPEN") continue;
      if (!stacked.has(current.base)) continue;
      const defaultBranch = defaults.get(repo) ?? (yield* defaultBranchOf(repo));
      defaults.set(repo, defaultBranch);
      const heads = current.base === defaultBranch ? [] : yield* headPulls(repo, current.base);
      const branchHead = branchDecides({ base: current.base, defaultBranch, heads }) ? yield* branchHeadOf(repo, current.base) : undefined;
      const onDefault = ancestryDecides({ heads, branchHead }) && branchHead !== undefined ? yield* onDefaultBranch(repo, defaultBranch, branchHead) : false;
      const kind = baseKindOf({ base: current.base, defaultBranch, heads, branchHead, headOnDefault: () => onDefault });
      if (kind === "current" || kind === "kept" || kind === "ahead") continue;
      const note = yield* moveOff({ url, base: current.base, defaultBranch, ...(kind === "gone" ? GONE : MERGED) }, log);
      if (note !== undefined) notes[url] = note;
    } catch (err) {
      const kept = previous[url];
      if (kept !== undefined) notes[url] = kept;
      log(`${url}: its base could not be checked, so the next sweep asks again (${firstLine(err)})`);
    }
  }
  return notes;
}

/**
 * The kind of a base, from its name, the pull requests whose head it is, the commit its branch is at now (undefined once deleted), and whether that commit is on the default branch.
 * A base merged only when its pull request merged AND the branch has nothing since: an earlier pull request from the same branch name says nothing about the work pushed after it (A11-466). PURE.
 */
export function baseKindOf({ base, defaultBranch, heads, branchHead, headOnDefault }: { base: string; defaultBranch: string; heads: readonly HeadPull[]; branchHead: string | undefined; headOnDefault: () => boolean }): BaseKind {
  if (base === defaultBranch || heads.some(({ state }) => state === "OPEN")) return "current";
  const merged = heads.some(({ state }) => state === "MERGED");
  if (branchHead === undefined) return merged ? "merged" : "gone";
  if (!merged) return "kept";
  return mergedAtHead({ heads, branchHead }) || headOnDefault() ? "merged" : "ahead";
}

/** The repository's default branch, which a stacked pull request is retargeted to. Throws when GitHub does not name one. */
function* defaultBranchOf(repo: string): Step<string> {
  const branch = (yield ["repo", "view", repo, "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"]).trim();
  if (branch === "") throw new Error(`${repo} names no default branch`);
  return branch;
}

/** The pull requests in `repo` whose head is `branch`, all of them, with the commit each head was at. */
function* headPulls(repo: string, branch: string): Step<HeadPull[]> {
  const pulls: { state: string; headRefOid: string }[] = JSON.parse(yield ["pr", "list", "--repo", repo, "--head", branch, "--state", "all", "--json", "state,headRefOid"]);
  return pulls.map(({ state, headRefOid }) => ({ state, oid: headRefOid }));
}

/** The commit `branch` is at in `repo`: undefined on GitHub's 404 (the branch is deleted), and an error for any other answer, so the pull request is asked again. */
function* branchHeadOf(repo: string, branch: string): Step<string | undefined> {
  try {
    return (yield ["api", `repos/${repo}/branches/${encodeURIComponent(branch)}`, "--jq", ".commit.sha"]).trim();
  } catch (err) {
    if (/HTTP 404/.test(String((err as Error)?.message ?? err))) return undefined;
    throw err;
  }
}

/** Whether `commit` is on `defaultBranch` in `repo`: GitHub's comparison says `behind` or `identical`. Any other status is not "on it"; a failed call throws, so the pull request is asked again on the next sweep. */
function* onDefaultBranch(repo: string, defaultBranch: string, commit: string): Step<boolean> {
  const status = (yield ["api", `repos/${repo}/compare/${defaultBranch.split("/").map(encodeURIComponent).join("/")}...${commit}`, "--jq", ".status"]).trim();
  return status === "behind" || status === "identical";
}

/** The pull request's base and state as GitHub gives them. Throws when GitHub does not name a base. */
function* readPull(url: string): Step<{ base: string; state: string }> {
  const answer = JSON.parse(yield ["pr", "view", url, "--json", "baseRefName,state"]);
  if (typeof answer?.baseRefName !== "string") throw new Error("its base could not be read");
  return { base: answer.baseRefName, state: String(answer.state) };
}

/** Moves the pull request's base to `branch`, and reads it back. @returns the reason it did not move, or undefined when it did. */
function* retarget(url: string, branch: string): Step<string | undefined> {
  try {
    yield ["pr", "edit", url, "--base", branch];
    const after = (yield* readPull(url)).base;
    return after === branch ? undefined : `GitHub still says the base is ${after}`;
  } catch (err) {
    return firstLine(err);
  }
}

/** What a move's log line says became of the base, and what its note says of it. */
type MoveWords = Readonly<{ became: string; why: string }>;
const MERGED: MoveWords = { became: "merged", why: "whose pull request merged" };
const GONE: MoveWords = { became: "is gone with nothing merged from it", why: "whose branch is gone" };

/**
 * Moves a pull request off a base it can no longer merge into, a merged one or a gone one (A11-501), to the default branch. A move that worked is a log line and no note.
 * @returns the note a retarget that failed needs, tried again on the next sweep; undefined when it moved.
 */
function* moveOff(off: Readonly<{ url: string; base: string; defaultBranch: string } & MoveWords>, log: (line: string) => void): Step<string | undefined> {
  const { url, base, defaultBranch, became, why } = off;
  const failure = yield* retarget(url, defaultBranch);
  if (failure === undefined) {
    log(`${url}: its base ${base} ${became}, so it now targets ${defaultBranch}`);
    return undefined;
  }
  log(`${url}: could not be retargeted from ${base} to ${defaultBranch}: ${failure}`);
  return `Needs retarget: ${url} still targets ${base}, ${why}; retarget failed, and agent-org tries again: ${failure}`;
}

/** Runs `steps` against a synchronous `gh`. */
function driven<T>(steps: Step<T>, gh: Gh): T {
  let next = steps.next();
  while (!next.done) {
    let printed: string;
    try {
      printed = gh(next.value);
    } catch (err) {
      next = steps.throw(err);
      continue;
    }
    next = steps.next(printed);
  }
  return next.value;
}

/** {@link sweepRetargets} without holding the process still (A11-282): the same rules, asked of GitHub through an asynchronous `gh`. */
export function sweepRetargetsAsync(sweep: RetargetSweep, gh: AsyncGh): Promise<Record<string, string>> {
  return drivenAsync(retargetSteps(sweep), gh);
}

/** Runs `steps` against an asynchronous `gh`, so the process is not held still while it runs. */
async function drivenAsync<T>(steps: Step<T>, gh: AsyncGh): Promise<T> {
  let next = steps.next();
  while (!next.done) {
    let printed: string;
    try {
      printed = await gh(next.value);
    } catch (err) {
      next = steps.throw(err);
      continue;
    }
    next = steps.next(printed);
  }
  return next.value;
}
