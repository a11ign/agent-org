// @ts-check
// module: the reviewer's approval that stands at an equal patch of a pull request's head, read as the verdict door reads it (A11-482, code host contract 4.3)
//
// A STACKED PULL REQUEST REBASED ONTO MAIN AFTER THE ONE BELOW IT MERGED HAS A NEW HEAD AND THE SAME PATCH. The verdict door (`reviewer/pr-review-verdict.sh`, `refuse_second_review`) refuses a second review at an equal patch, so a
// reviewer started for that head can only end refused, and the board read that as a reviewer with no verdict and started another. This reads the same fact the door reads, from the same places, so the board and the door cannot
// disagree: the reviews of the pull request, the commit each verdict names (its opener, else the commit GitHub attached it to, #3640), an account whose newest review was DISMISSED lapses (#4029), and the patch id of the diff
// from the base (`git patch-id --stable` over the compare API's diff, the door's `patch_id_of`). An empty diff or a read that fails is "could not ask", never equal.
import type { EqualPatchApproval } from "../../src/plugins/contracts/equal-patch.ts";
import type { AsyncGh } from "./gh.ts";
import { pullOf } from "./pull-feedback.ts";

/** The patch id of a diff, or null when it has none (an empty diff) or could not be worked out. */
export type PatchIdOf = (diff: string) => Promise<string | null>;

/** One review as the door reads it. */
type ReadReview = Readonly<{ state: string; login: string; body: string; commit: string; url: string; at: number }>;

/** The states the door counts: the two it posts, and the dismissal that lapses an account's verdict. A COMMENTED review is none of them. */
const COUNTED = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]);

/** Whether two spellings of a commit are one commit: a full sha and its abbreviation, either way round. Empty is never a match. */
const sameCommit = (a: string, b: string): boolean => a !== "" && b !== "" && (a.toLowerCase().startsWith(b.toLowerCase()) || b.toLowerCase().startsWith(a.toLowerCase()));

/** Whether a review's REST login is the `reviewer` account's: REST spells an app's account `name[bot]`, where GraphQL and the board spell it `name`. */
const isAccount = (login: string, reviewer: string): boolean => login === reviewer || login === `${reviewer}[bot]`;

/**
 * The APPROVED verdict of `reviewer` at a commit other than `head` with the head's patch, when it is that account's newest verdict at an equal patch; "none" when the account's newest counted review was DISMISSED, its newest verdict at an equal
 * patch is a block, or none is at an equal patch; null when the pull request, its reviews or a diff would not read, or a diff is empty.
 */
export async function readEqualPatchApproval(url: string, head: string, reviewer: string, gh: AsyncGh, patchIdOf: PatchIdOf): Promise<EqualPatchApproval | "none" | null> {
  const pull = pullOf(url);
  if (pull === null) return null;
  const ask = { repository: `${pull.owner}/${pull.repo}`, number: pull.number, head, reviewer };
  return readApprovalOrNull(ask, gh, patchIdOf);
}

/** What `readEqualPatchApproval` asks: the pull request `number` of `repository`, its `head` commit and the `reviewer` account. */
type Ask = { repository: string; number: number; head: string; reviewer: string };

/** What the verdicts say: the approval, "none", or null for "could not ask". */
type Outcome = EqualPatchApproval | "none" | null;

/** The head's patch id and the way to read the patch id of any commit of the pull request. */
type PatchRead = { headId: string; idAt: (commit: string) => Promise<string | null> };

/** The approval `ask` finds through `gh` and `patchIdOf`; a read that failed is "could not ask" (null), and the board asks again on its next look. */
async function readApprovalOrNull(ask: Ask, gh: AsyncGh, patchIdOf: PatchIdOf): Promise<Outcome> {
  try {
    return await approvalAmong(ask, gh, patchIdOf);
  } catch (err) {
    void err;
    return null;
  }
}

/** The approval `ask` finds through `gh` and `patchIdOf`. THROWS for a read that fails. */
async function approvalAmong(ask: Ask, gh: AsyncGh, patchIdOf: PatchIdOf): Promise<Outcome> {
  const verdicts = await verdictsOf(ask, gh);
  if (verdicts === "none") return "none";
  const base = (await gh(["api", `repos/${ask.repository}/pulls/${ask.number}`, "--jq", ".base.ref"])).trim();
  const idAt = async (commit: string): Promise<string | null> => patchIdOf(await gh(["api", "-H", "Accept: application/vnd.github.diff", `repos/${ask.repository}/compare/${base}...${commit}`]));
  const headId = await idAt(ask.head);
  if (headId === null) return null;
  return firstEqualVerdict(verdicts, { headId, idAt });
}

/** The verdicts, read through `gh`, of the reviewer `ask` names at a commit other than the head, newest first, or "none" when its newest counted review was DISMISSED or it has none. THROWS for a read that fails. */
async function verdictsOf(ask: Ask, gh: AsyncGh): Promise<ReadReview[] | "none"> {
  const own = (await reviewsOf(gh, ask.repository, ask.number)).filter(({ login }) => isAccount(login, ask.reviewer)).sort((a, b) => b.at - a.at);
  if (own.length === 0 || own[0].state === "DISMISSED") return "none";
  const verdicts = own.filter(({ state, body, commit }) => state !== "DISMISSED" && body.startsWith(`**Review of #${ask.number} at `) && !sameCommit(commit, ask.head));
  return verdicts.length === 0 ? "none" : verdicts;
}

/** The first of `verdicts` whose commit has the head's patch (`read`): its approval, or "none" for a block. One read per commit, as the door's `differing` list does: a commit whose patch differs is not read again for an older verdict at it. */
async function firstEqualVerdict(verdicts: readonly ReadReview[], read: PatchRead): Promise<Outcome> {
  const differing = new Set<string>();
  for (const verdict of verdicts) {
    const outcome = await outcomeAt(verdict, read, differing);
    if (outcome !== undefined) return outcome;
  }
  return "none";
}

/** What `verdict` settles, or undefined when the search goes on: its commit was read already, or its patch differs from the head's (`read`), which is noted in `differing`. */
async function outcomeAt(verdict: ReadReview, read: PatchRead, differing: Set<string>): Promise<Outcome | undefined> {
  if (differing.has(verdict.commit)) return undefined;
  const id = await read.idAt(verdict.commit);
  if (id === null) return null;
  if (id !== read.headId) {
    differing.add(verdict.commit);
    return undefined;
  }
  return verdict.state === "APPROVED" ? { commit: verdict.commit, review: verdict.url, at: verdict.at } : "none";
}

/** The reviews of pull request `number` of `owner/repo`, every page, one compact JSON object per line. */
async function reviewsOf(gh: AsyncGh, repository: string, number: number): Promise<ReadReview[]> {
  const out = await gh(["api", `repos/${repository}/pulls/${number}/reviews?per_page=100`, "--paginate",
    "--jq", ".[] | {state, login: (.user.login // \"-\"), body: (.body // \"\"), commit: (.commit_id // \"\"), url: (.html_url // \"\"), at: (.submitted_at // \"\")} | tojson"]);
  return out.split("\n").filter((line) => line.trim() !== "").map((line) => {
    const read = JSON.parse(line) as { state: string; login: string; body: string; commit: string; url: string; at: string };
    return { ...read, commit: namedCommit(read.body) ?? read.commit, at: Date.parse(read.at) };
  }).filter(({ state, at }) => COUNTED.has(state) && Number.isFinite(at));
}

/** The commit a verdict's first line names (`at \`<sha>\`` or `of \`<sha>\``), the door's own pattern, or null when it names none. */
function namedCommit(body: string): string | null {
  const match = /(^|[^A-Za-z0-9_])(at|of)\s+`([0-9a-fA-F]{7,40})`/.exec(body.split("\n")[0]);
  return match === null ? null : match[3];
}

/** How long `git patch-id` may run on one diff: the same cut a `gh` call has. */
export const PATCH_ID_TIMEOUT_MS = 30_000;

/** The patch id of a diff by `git patch-id --stable`, run through `run` with the diff on its standard input: the door's `patch_id_of`. Null for an empty diff, or a `git` that failed. */
export function gitPatchId(run: (input: string) => Promise<{ status: number | null; stdout: string }>): PatchIdOf {
  return async (diff) => {
    if (diff.trim() === "") return null;
    const answer = await run(diff);
    const id = answer.status === 0 ? answer.stdout.trim().split(/\s+/)[0] ?? "" : "";
    return id === "" ? null : id;
  };
}
