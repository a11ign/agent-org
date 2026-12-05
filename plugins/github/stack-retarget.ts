// module: the stale base of a stacked pull request (A11-106). A run stacked on a blocker's pull request keeps that pull request's branch as its base; when the blocker
// squash-merges and its branch is not deleted, GitHub does not retarget the stacked one, so it stays aimed at a dead branch. The sweep here moves such a pull request
// to the repository's default branch with `gh pr edit --base`, reads the base back, and never touches its head: no push, rebase or merge. A base no pull request ever
// came from (a long-lived branch) is nothing to say. Every call goes through the `gh` it is handed, which is the instance's, with the workers' account.
//
// A BASE WHOSE BRANCH IS GONE WITH NOTHING MERGED FROM IT IS MOVED TOO, AND HELD UNTIL A REVIEW SUBMITTED AFTER THE MOVE (A11-501). A pull request cannot merge into a deleted branch, so a new base is the only
// way on, and nothing is lost: its diff against the default branch carries the gone branch's commits. But no pull request ever merged those commits, and the approval the pull request has was given to
// the narrower diff against the gone base. A new head would not answer that: the board carries an approval to a head of equal patch, and both are read against the new base. So the pull request is held
// FIRST, by the label `hold:gone-base` that every arm bot honours (a `hold:` label, as the merge queue's `hold:board`), and its note (`Held for a gone base:`) keeps the board's stack merge off it; then it
// is moved. The hold is on GitHub, so a note the board loses (a restart between the move and its record) leaves the pull request held, and the sweep finds it by its label. It is lifted, and the note
// dropped, once a review (an approval or a request for changes) is submitted after the hold: that review read the whole diff against the default branch.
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

const firstLine = (err: unknown): string => String((err as Error)?.message ?? err).split("\n")[0];

// THE SWEEP IS WRITTEN ONCE, AS STEPS THAT ASK `gh` AND ARE TOLD ITS ANSWER (A11-282). A step is a generator: it yields the arguments of a `gh` call, receives what `gh` printed (or has the failure thrown into it, where
// it can catch it), and returns its result. `sweepRetargets` drives the steps with the synchronous runner, as it always has; `sweepRetargetsAsync` drives the same steps with the asynchronous one, so the instance's loop
// is not held while GitHub answers. One body of rules, two ways to ask.
type Step<T> = Generator<string[], T, string>;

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

/** The pull request's base and state as GitHub gives them. Throws when GitHub does not name a base. */
function* readPull(url: string): Step<{ base: string; state: string }> {
  const answer = JSON.parse(yield ["pr", "view", url, "--json", "baseRefName,state"]);
  if (typeof answer?.baseRefName !== "string") throw new Error("its base could not be read");
  return { base: answer.baseRefName, state: String(answer.state) };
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

/**
 * The label that holds a pull request moved off a gone base from every arm bot (A11-501): each skips a pull request with a label that starts `hold:` (core's `HOLD_PREFIX`), as it does the merge queue's
 * `hold:board`. A label of its own, so the merge queue's lifting of its hold never lifts this one.
 */
export const GONE_BASE_HOLD = "hold:gone-base";

/** What the label says on GitHub: GitHub refuses a description over 100 characters. */
export const GONE_BASE_HOLD_DESCRIPTION = "Held by the board: its base branch was deleted unmerged. Lifted by a review submitted after it.";
const GONE_BASE_HOLD_COLOR = "d93f0b";

/** What GitHub says of a label that is not on the pull request, or not in the repository. */
const NOT_THERE = /HTTP 404|Not Found|does not exist|HTTP 422/i;

/** What `since` is in a hold note when no verdict had been submitted before the hold: any verdict then lifts it. */
const NO_VERDICT = "none";

/**
 * A pull request moved off a base whose branch is gone (A11-501): the gone base (`(unknown)` for a hold found by its label alone), the default branch it is moved to, and the newest verdict submitted
 * before it was held (`since`, GitHub's own time, or {@link NO_VERDICT}). Its approval was given to the narrower diff against the gone base, so a verdict submitted after `since` is what lifts it.
 */
type Held = Readonly<{ url: string; base: string; defaultBranch: string; since: string }>;

/** The note of a held pull request, with where its move stands (`why`). Read back by {@link heldOf}. PURE. */
export const heldNote = (held: Held, why: string): string =>
  `Held for a gone base: ${held.url} is moved from ${held.base}, whose branch is gone, to ${held.defaultBranch}, and its diff then carries that branch's commits, which its approval did not cover; ` +
  `${GONE_BASE_HOLD} holds it from the arm bot until a review is submitted after ${held.since}: ${why}`;

const HELD = new RegExp(`^Held for a gone base: (\\S+) is moved from (\\S+), whose branch is gone, to (\\S+), and its diff then carries that branch's commits, which its approval did not cover; ${GONE_BASE_HOLD} holds it from the arm bot until a review is submitted after (\\S+): `);

/** The hold a note of {@link heldNote} records, or null for any other note (or none). PURE. */
export function heldOf(note: string | undefined): Held | null {
  const found = note === undefined ? null : HELD.exec(note);
  if (found === null) return null;
  const [, url, base, defaultBranch, since] = found;
  return { url, base, defaultBranch, since };
}

/** The `owner/repo` and number of a pull request's address, for the labels' calls. Throws for an address that is none. */
function issueOf(url: string): string {
  const pull = pullOf(url);
  if (pull === null) throw new Error(`${url} is not a GitHub pull request address`);
  return `repos/${pull.owner}/${pull.repo}/issues/${pull.number}`;
}

/** Whether the pull request carries the hold label. */
function* isHeld(url: string): Step<boolean> {
  return (yield ["api", `${issueOf(url)}/labels?per_page=100`, "--jq", ".[].name"]).split("\n").map((name) => name.trim()).includes(GONE_BASE_HOLD);
}

/** Puts the hold label on, making it first when the repository has none. Throws, in GitHub's words, when it cannot. */
function* putHold(url: string): Step<void> {
  const put = ["api", "-X", "POST", `${issueOf(url)}/labels`, "-f", `labels[]=${GONE_BASE_HOLD}`];
  try {
    yield put;
  } catch (err) {
    if (!NOT_THERE.test(String((err as Error)?.message ?? err))) throw err;
    const pull = pullOf(url);
    yield ["label", "create", GONE_BASE_HOLD, "--force", "--description", GONE_BASE_HOLD_DESCRIPTION, "--color", GONE_BASE_HOLD_COLOR, "-R", `${pull?.owner}/${pull?.repo}`];
    yield put;
  }
}

/** Takes the hold label off, or finds it already gone. Throws, in GitHub's words, when it cannot. */
function* liftHold(url: string): Step<void> {
  try {
    yield ["api", "-X", "DELETE", `${issueOf(url)}/labels/${encodeURIComponent(GONE_BASE_HOLD)}`];
  } catch (err) {
    if (!NOT_THERE.test(String((err as Error)?.message ?? err))) throw err;
  }
}

/** When the newest verdict (an approval or a request for changes) on the pull request was submitted, in GitHub's own time, or {@link NO_VERDICT}. */
function* newestVerdictOf(url: string): Step<string> {
  const newest = (yield ["pr", "view", url, "--json", "reviews", "--jq", '[.reviews[] | select(.state == "APPROVED" or .state == "CHANGES_REQUESTED") | .submittedAt] | max // ""']).trim();
  return newest === "" ? NO_VERDICT : newest;
}

/** Whether a verdict submitted at `newest` came after the hold's `since`. GitHub's times are ISO 8601 in UTC, which sort as text. PURE. */
const verdictSince = (since: string, newest: string): boolean => newest !== NO_VERDICT && (since === NO_VERDICT || newest > since);

/** The words for where a hold's retarget stands, from the reason it failed (undefined once it moved). PURE. */
const movedWords = (defaultBranch: string, failure: string | undefined): string =>
  failure === undefined ? `it now targets ${defaultBranch}` : `the retarget failed, and agent-org tries again: ${failure}`;

/**
 * Moves a pull request off a base whose branch is gone (A11-501): it is HELD FIRST, by {@link GONE_BASE_HOLD}, so no arm bot merges it on the approval of its narrower diff, then retargeted to the default branch.
 * A hold that cannot be put on moves nothing, and is asked again. @returns its note.
 */
function* moveOffGone(gone: Omit<Held, "since">, log: (line: string) => void): Step<string> {
  const { url, base, defaultBranch } = gone;
  const since = yield* newestVerdictOf(url);
  try {
    yield* putHold(url);
  } catch (err) {
    log(`${url}: could not be held before its retarget off ${base}: ${firstLine(err)}`);
    return `Needs retarget: ${url} still targets ${base}, whose branch is gone; it could not be held from the arm bot first, and agent-org tries again: ${firstLine(err)}`;
  }
  const failure = yield* retarget(url, defaultBranch);
  log(failure === undefined
    ? `${url}: its base ${base} is gone with nothing merged from it, so it now targets ${defaultBranch}, held by ${GONE_BASE_HOLD} until a review is submitted after ${since}`
    : `${url}: could not be retargeted from ${base} to ${defaultBranch}: ${failure}`);
  return heldNote({ ...gone, since }, movedWords(defaultBranch, failure));
}

/**
 * A held pull request, looked at again: one still on its gone base is retargeted again; one that has moved has its hold lifted once a review was submitted after it, which reads the whole diff against
 * the default branch, and keeps it otherwise. @returns its note, or undefined once the hold is lifted.
 */
function* stillHeld(held: Held, base: string, log: (line: string) => void): Step<string | undefined> {
  if (base === held.base) return heldNote(held, movedWords(held.defaultBranch, yield* retarget(held.url, held.defaultBranch)));
  const newest = yield* newestVerdictOf(held.url);
  if (!verdictSince(held.since, newest)) return heldNote(held, `it targets ${base}, and waits for its review`);
  try {
    yield* liftHold(held.url);
  } catch (err) {
    return heldNote(held, `a review was submitted at ${newest}, but the hold could not be lifted, and agent-org tries again: ${firstLine(err)}`);
  }
  log(`${held.url}: a review was submitted at ${newest}, after it was moved off ${held.base}, so ${GONE_BASE_HOLD} is lifted`);
  return undefined;
}

/** A pull request that carries the hold label with no note of it (the note was lost, as when the board restarted after the hold went on): held again, from the newest verdict now. @returns its note, or undefined when it carries none. */
function* foundHeld(url: string, base: string): Step<string | undefined> {
  if (!(yield* isHeld(url))) return undefined;
  return heldNote({ url, base: "(unknown)", defaultBranch: base, since: yield* newestVerdictOf(url) }, "its hold was found with no note, so it is held again");
}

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

/**
 * The steps of one sweep (see the note above): the note each open pull request in `urls` needs, by URL, after the retargets that are due are made. A merged base is moved
 * to the default branch; a base whose branch is gone with nothing merged from it is held and moved too, until a review submitted after the hold (A11-501); a retarget that fails is a note, tried
 * again on the next sweep. A pull request whose base is not one of `stacked` and carries the hold with no note of it is held again.
 * A pull request whose base is not one of `stacked` is none of the board's to move, and is left alone. A pull request that cannot be read keeps the note it had
 * (`previous`), and is asked again on the next sweep. A pull request with no note needs nothing said. Its head is never touched.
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
      const held = heldOf(previous[url]);
      if (held !== null && held.url === url) {
        const note = yield* stillHeld(held, current.base, log);
        if (note !== undefined) notes[url] = note;
        continue;
      }
      if (!stacked.has(current.base)) {
        const note = yield* foundHeld(url, current.base);
        if (note !== undefined) notes[url] = note;
        continue;
      }
      const defaultBranch = defaults.get(repo) ?? (yield* defaultBranchOf(repo));
      defaults.set(repo, defaultBranch);
      const heads = current.base === defaultBranch ? [] : yield* headPulls(repo, current.base);
      const branchHead = branchDecides({ base: current.base, defaultBranch, heads }) ? yield* branchHeadOf(repo, current.base) : undefined;
      const onDefault = ancestryDecides({ heads, branchHead }) && branchHead !== undefined ? yield* onDefaultBranch(repo, defaultBranch, branchHead) : false;
      const kind = baseKindOf({ base: current.base, defaultBranch, heads, branchHead, headOnDefault: () => onDefault });
      if (kind === "current" || kind === "kept" || kind === "ahead") continue;
      if (kind === "gone") {
        notes[url] = yield* moveOffGone({ url, base: current.base, defaultBranch }, log);
        continue;
      }
      const failure = yield* retarget(url, defaultBranch);
      if (failure === undefined) {
        log(`${url}: its base ${current.base} merged, so it now targets ${defaultBranch}`);
        continue;
      }
      notes[url] = `Needs retarget: ${url} still targets ${current.base}, whose pull request merged; retarget failed, and agent-org tries again: ${failure}`;
      log(`${url}: could not be retargeted from ${current.base} to ${defaultBranch}: ${failure}`);
    } catch (err) {
      const kept = previous[url];
      if (kept !== undefined) notes[url] = kept;
      log(`${url}: its base could not be checked, so the next sweep asks again (${firstLine(err)})`);
    }
  }
  return notes;
}

/** The sweep against a synchronous `gh`: the note each open pull request in `urls` needs (see {@link retargetSteps}). */
export function sweepRetargets({ gh, ...sweep }: SyncRetargetSweep): Record<string, string> {
  return driven(retargetSteps(sweep), gh);
}

/** {@link sweepRetargets} without holding the process still (A11-282): the same rules, asked of GitHub through an asynchronous `gh`. */
export function sweepRetargetsAsync(sweep: RetargetSweep, gh: AsyncGh): Promise<Record<string, string>> {
  return drivenAsync(retargetSteps(sweep), gh);
}
