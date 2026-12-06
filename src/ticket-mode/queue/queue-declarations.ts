// @ts-check
// module: what a merged pull request's own body declares of its ticket, and what that does to a run's `partial` (A11-181) -- PURE
//
// A run's outcome says `partial` in the worker's own words, and a worker can get them wrong: on A11-155 the outcome listed what was DONE, while the pull request said `Closes` and delivered the whole ticket. So once a run's
// pull requests merged, the board reads their bodies (`pool-pull-declarations.ts`), and the merged pull request's declaration decides: `Closes <KEY>` drops the outcome's `partial`, a `Partial:` line replaces it, and a
// body that declares nothing leaves the outcome as it is. Every reader of `partial` then follows the pull request. Where the declaration overruled the outcome, the run records both, and the card names them.
import { settledByPulls } from "../board-view/pull-settled.ts";
import { stepNamed } from "../board-view/plan-steps.ts";
import { pullsOf } from "../board-view/view-types-and-filters.ts";
import type { BlockerPullDeclared, PartialOverruled, PullDeclared } from "../board-view/pull-declared.ts";
import { replace, type Entry, type Queue } from "./queue-entries-and-outcomes.ts";
import { declarationOf, pullsNamedIn, saysCompletesOnMerge, saysNothingRemains, type Declaration } from "../ticket-references.ts";
import type { Keywords } from "../source.ts";
import { withoutKeys } from "../../lib/without-keys.ts";

/** One merged pull request's body, read: its address, and what the body declares of the ticket (null for nothing). */
export type ReadDeclaration = Readonly<{ url: string; declaration: Declaration | null }>;

/** The merged pull requests of a run, in the order the run lists them. PURE. */
export const mergedPullUrls = (entry: Entry): string[] => pullsOf(entry).map(({ url }) => url).filter((url) => entry.pullStates?.[url] === "merged");

/** The addresses the tracker records merged, as last read: what a `Partial:` line that names pull requests is checked against. PURE. */
export const mergedPullSet = (entry: Entry): ReadonlySet<string> => new Set(Object.entries(entry.pullStates ?? {}).filter(([, state]) => state === "merged").map(([url]) => url.toLowerCase()));

/**
 * The finished runs whose merged pull requests' bodies are still to be read (A11-181): all their pull requests have merged or closed with one merged, nothing has been recorded yet, the tracker has not
 * canceled the ticket, and no person is known to have completed it. A parked run is read too: the put-back of a ticket the tracker completed does not wait for a workspace to close (A11-178). A run with a pull
 * request in {@link runPullUrls} still open is read when that has merged, since the sibling rule counts it and the declaration is recorded once (A11-394). PURE.
 */
export const declarationsDue = (queue: Queue): Entry[] => queue.entries.filter((entry) => entry.phase === "finished" && entry.declared === undefined && entry.completedBy !== "person"
  && entry.trackerState !== "canceled" && entry.trackerState !== "duplicate" && settledByPulls(entry) === "completed" && runPullUrls(entry).every((url) => entry.pullStates?.[url] !== "open"));

/**
 * Every pull request the run has (A11-394), each once: its own ({@link pullsOf}: the outcome's or the round's, and the hook's record of what it opened), then every other the tracker links that is merged or open, less the ones of
 * the plan steps merged before this run. The outcome can leave one out (A11-370's listed one of its two), the tracker's link is the one record that holds it. One that closed unmerged is no work of the run. PURE.
 */
export function runPullUrls(entry: Entry): string[] {
  const earlier = new Set((entry.steps ?? []).flatMap(({ prs }) => prs));
  const own = pullsOf(entry).map(({ url }) => url);
  const linked = Object.entries(entry.pullStates ?? {}).filter(([url, state]) => (state === "merged" || state === "open") && !earlier.has(url)).map(([url]) => url);
  return [...new Set([...own, ...linked])];
}

/** The `Partial:` words of a declaration that makes the run partial: they name a plan step, or the run has exactly one pull request. Sibling pull requests' free words make none (see {@link declare}). PURE. */
const remainsOf = (declaration: Declaration | null, pullCount: number): string | null =>
  declaration?.kind === "partial" && (pullCount === 1 || stepNamed(declaration.remains) !== null) ? declaration.remains : null;

/** Whether the words name a plan step that is not the last: `step 1 of 3`. The last step (`step 2 of 2`) is the run's own. */
const namesLaterStep = (words: string): boolean => {
  const step = stepNamed(words);
  return step !== null && step.step !== step.of;
};

/**
 * What a run's merged pull requests declare, from the bodies read. `partial`, with the first such body's words, when a body's `Partial:` line names a plan step, or when the run has exactly one pull request
 * and its body has a `Partial:` line; else `closes` when any body closes the ticket; else `none`. A run of several pull requests whose bodies say `Refs` with a `Partial:` line in free words is the brief's own
 * convention for pull requests that finish the ticket together (`worker-files.ts`: each `Partial:` names the run's other pull requests), so that is `none`, not a remainder. `merged` is what the tracker records merged;
 * a `Partial:` line that only describes the run's own pull requests, all of which are in it ({@link finishesRun}), is read as `Closes` (A11-394). PURE.
 */
export function declare(read: readonly ReadDeclaration[], pullCount: number, merged: ReadonlySet<string> = new Set()): PullDeclared {
  const urls = read.map(({ url }) => url);
  const declarations = read.map(({ declaration }): Declaration | null => declaration?.kind === "partial" && finishesRun(declaration.remains, merged) ? { kind: "closes" } : declaration);
  const remains = declarations.map((declaration) => remainsOf(declaration, pullCount)).find((words) => words !== null);
  if (remains !== undefined && remains !== null) return { kind: "partial", remains, urls };
  return { kind: declarations.some((declaration) => declaration?.kind === "closes") ? "closes" : "none", urls };
}

/**
 * Whether a `Partial:` line only describes the run's own pull requests, every one of which has merged (A11-394): its words say the ticket completes when pull requests have merged ({@link saysCompletesOnMerge}), they
 * name no step that is not the last (`step 2 of 2` is the run's own), and every pull request they name is in `merged`. A line that names a step before the last, a pull request not recorded merged (another ticket's,
 * say), or work to do (`step 2 of 2: the docs`, which asks a person, A11-168) is a remainder. PURE.
 */
function finishesRun(words: string, merged: ReadonlySet<string>): boolean {
  if (merged.size === 0 || !saysCompletesOnMerge(words) || namesLaterStep(words)) return false;
  return pullsNamedIn(words).every((url) => merged.has(url));
}

/**
 * What one merged pull request of a BLOCKER declares of the blocker's ticket `key` (A11-206), by the grammar and the rule ({@link remainsOf}) {@link declare} reads a run's with: a `Partial:` line leaves the ticket open when it names a plan
 * step or the blocker has exactly one pull request (`pullCount`); sibling pull requests that finish the ticket together, each with free words, declare `none`. PURE.
 */
export function declaredByBlockerPull(body: string, key: string, pullCount: number, keywords: Keywords): BlockerPullDeclared {
  const declaration = declarationOf(body, key, keywords);
  const remains = remainsOf(declaration, pullCount);
  if (remains !== null) return { kind: "partial", remains };
  return { kind: declaration?.kind === "closes" ? "closes" : "none" };
}

/**
 * Record what `key`'s merged pull requests declared (A11-181), and let it decide the run's `partial`: `closes` drops it, `partial` replaces it with the body's words, `none` leaves the outcome's as it is.
 * Where that overrules the outcome, the outcome's words and the declaration are kept beside it (see {@link followed}). A run that is not finished is left as it is. PURE.
 */
export function recordDeclared(queue: Queue, key: string, declared: PullDeclared, closing: string): Queue {
  return replace(queue, key, (entry) => {
    if (entry.phase !== "finished") return entry;
    const rest = withoutKeys(entry, "partialOverruled");
    const pull = declared.kind === "partial" ? `Partial: ${declared.remains}` : `${closing} ${key}`;
    return { ...followed(rest, declared, pull), declared };
  });
}

/** Whether an outcome's `partial` words agree with a body that closes the ticket: nothing remains (A11-239), or the ticket completes when the run's pull requests merge and no earlier step is named (A11-394). */
const agreesWithClose = (outcome: string): boolean => saysNothingRemains(outcome) || (saysCompletesOnMerge(outcome) && !namesLaterStep(outcome));

/**
 * `entry` with its `partial` as the declaration says. A disagreement is a `Closes` against an outcome that has a `partial` naming work to do (not one that says nothing remains), or a `Partial:` against an outcome with none or one that names another step;
 * different words for the same step are none. `pull` is the declaration as the card names it. PURE.
 */
function followed(entry: Entry, declared: PullDeclared, pull: string): Entry {
  const { partial: outcome, ...whole } = entry;
  const overruled = (words: string | null): PartialOverruled => ({ outcome: words, pull, urls: declared.urls });
  switch (declared.kind) {
    case "none": return entry;
    // An outcome whose own words say nothing remains agrees with `Closes` (A11-239), as does one that says the ticket completes when the pull requests merge and names no earlier step (A11-394): no disagreement to show.
    case "closes": return outcome === undefined || agreesWithClose(outcome) ? whole : { ...whole, partialOverruled: overruled(outcome) };
    case "partial": {
      const agrees = outcome !== undefined && !namesOtherStep(outcome, declared.remains);
      return { ...whole, partial: declared.remains, ...(agrees ? {} : { partialOverruled: overruled(outcome ?? null) }) };
    }
  }
}

/** Whether two `partial` declarations name different steps of the plan: no step at all on both is the same, and different words for the same step are too (A11-181). PURE. */
function namesOtherStep(outcome: string, pull: string): boolean {
  const [fromOutcome, fromPull] = [stepNamed(outcome), stepNamed(pull)];
  return fromOutcome === null || fromPull === null ? fromOutcome !== fromPull : fromOutcome.step !== fromPull.step || fromOutcome.of !== fromPull.of;
}
