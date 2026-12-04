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

/** The commit a verdict's first line names (`at \`<sha>\`` or `of \`<sha>\``), the door's own pattern, or null when it names none. */
function namedCommit(body: string): string | null {
  const match = /(^|[^A-Za-z0-9_])(at|of)\s+`([0-9a-fA-F]{7,40})`/.exec(body.split("\n")[0]);
  return match === null ? null : match[3];
}

/** Whether two spellings of a commit are one commit: a full sha and its abbreviation, either way round. Empty is never a match. */
const sameCommit = (a: string, b: string): boolean => a !== "" && b !== "" && (a.toLowerCase().startsWith(b.toLowerCase()) || b.toLowerCase().startsWith(a.toLowerCase()));

/** Whether a review's REST login is the `reviewer` account's: REST spells an app's account `name[bot]`, where GraphQL and the board spell it `name`. */
const isAccount = (login: string, reviewer: string): boolean => login === reviewer || login === `${reviewer}[bot]`;

/** The reviews of pull request `number` of `owner/repo`, every page, one compact JSON object per line. */
async function reviewsOf(gh: AsyncGh, repository: string, number: number): Promise<ReadReview[]> {
  const out = await gh(["api", `repos/${repository}/pulls/${number}/reviews?per_page=100`, "--paginate",
    "--jq", ".[] | {state, login: (.user.login // \"-\"), body: (.body // \"\"), commit: (.commit_id // \"\"), url: (.html_url // \"\"), at: (.submitted_at // \"\")} | tojson"]);
  return out.split("\n").filter((line) => line.trim() !== "").map((line) => {
    const read = JSON.parse(line) as { state: string; login: string; body: string; commit: string; url: string; at: string };
    return { ...read, commit: namedCommit(read.body) ?? read.commit, at: Date.parse(read.at) };
  }).filter(({ state, at }) => COUNTED.has(state) && Number.isFinite(at));
}

/**
 * The APPROVED verdict of `reviewer` at a commit other than `head` with the head's patch, when it is that account's newest verdict at an equal patch; "none" when the account's newest counted review was DISMISSED, its newest verdict at an equal
 * patch is a block, or none is at an equal patch; null when the pull request, its reviews or a diff would not read, or a diff is empty.
 */
export async function readEqualPatchApproval(url: string, head: string, reviewer: string, gh: AsyncGh, patchIdOf: PatchIdOf): Promise<EqualPatchApproval | "none" | null> {
  const pull = pullOf(url);
  if (pull === null) return null;
  const repository = `${pull.owner}/${pull.repo}`;
  try {
    const own = (await reviewsOf(gh, repository, pull.number)).filter(({ login }) => isAccount(login, reviewer)).sort((a, b) => b.at - a.at);
    if (own.length === 0 || own[0].state === "DISMISSED") return "none";
    const verdicts = own.filter(({ state, body, commit }) => state !== "DISMISSED" && body.startsWith(`**Review of #${pull.number} at `) && !sameCommit(commit, head));
    if (verdicts.length === 0) return "none";
    const base = (await gh(["api", `repos/${repository}/pulls/${pull.number}`, "--jq", ".base.ref"])).trim();
    const idAt = async (commit: string): Promise<string | null> => patchIdOf(await gh(["api", "-H", "Accept: application/vnd.github.diff", `repos/${repository}/compare/${base}...${commit}`]));
    const headId = await idAt(head);
    if (headId === null) return null;
    // One read per commit, as the door's `differing` list does: a commit whose patch differs is not read again for an older verdict at it.
    const differing = new Set<string>();
    for (const verdict of verdicts) {
      if (differing.has(verdict.commit)) continue;
      const id = await idAt(verdict.commit);
      if (id === null) return null;
      if (id !== headId) {
        differing.add(verdict.commit);
        continue;
      }
      return verdict.state === "APPROVED" ? { commit: verdict.commit, review: verdict.url, at: verdict.at } : "none";
    }
    return "none";
  } catch (err) {
    void err; // a read that failed is "could not ask", and the board asks again on its next look
    return null;
  }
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
