// module: the stack merge of a stacked pull request, as the board reads it and asks for it (contract 1.16, A11-238)
//
// GITHUB REFUSES AUTO-MERGE AND A PLAIN MERGE FOR A PULL REQUEST IN A STACK, and the arm bot merges one with the stack merge instead (`auto-arm.yml`, job `arm-approved`), with its own minted token: the one identity the repository grants a merge. THE BOARD NEVER MERGES. It reads
// here whether a pull request is in a stack and what the arm bot left on it, and it asks the arm bot to look at it again, which is a dispatch of the arm bot's own job: that job re-reads the pull request and trusts nothing the dispatch says.
// Every call goes through the `gh` it is handed, which is the instance's, with the workers' account.
import type { StackMergeFacts, StackMergeRequest } from "../../src/plugins/contracts/code-host.ts";
import { GhFailure, type AsyncGh, type Gh } from "./gh.ts";
import { pullOf } from "./pull-feedback.ts";
import { armedNodeOf, armedQueryArgs, type ArmedNode } from "./rows/armed-state.ts";

/** The API version the `stack` field of a pull request is sent under (GitHub's stacked-pull-request docs). */
export const STACK_API_VERSION = "2026-03-10";

/** What the first line of the arm bot's refusal comment begins with: the comment is found, and its head read, by it. `auto-arm.yml` writes it. */
export const REFUSAL_MARKER = "<!-- agent-org:stack-merge ";

/** The workflow whose `arm-approved` job merges, and the branch it runs from (the one its token policy admits). */
const ARM_WORKFLOW = "auto-arm.yml";
const ARM_REF = "main";

/** The words before GitHub's reason in the refusal comment. */
const REFUSAL_LEAD = /^GitHub refused the stack merge of #\d+:\s*/;

/** The `gh` arguments that read the arm bot's refusal comments on pull request `number` of `repo`. */
const refusalsArgs = (repo: string, number: number): string[] =>
  ["api", "--paginate", `repos/${repo}/issues/${number}/comments`, "--jq", `.[] | select(.body | startswith(${JSON.stringify(REFUSAL_MARKER)})) | .body | tojson`];

/** The `gh` arguments that read the stack merge's view of pull request `number` of `repo`. */
const pullArgs = (repo: string, number: number): string[] => ["api", "-H", `X-GitHub-Api-Version: ${STACK_API_VERSION}`, `repos/${repo}/pulls/${number}`];

/** The pull request as GitHub's REST answer gives it, narrowed to what is read here. */
type PullAnswer = { stack?: { number?: unknown } | null; base?: { ref?: unknown; repo?: { default_branch?: unknown } | null }; head?: { sha?: unknown } };

/** What the pull request's own answer settles: `facts` is the answer when nothing more is asked of it (merged, or not in a stack) and null otherwise; `open` is what a stacked, open pull request leaves to read (its queue seat and comments), and null otherwise. Both are null for an answer that names no base, default branch or head. */
type Opening = Readonly<{ facts: StackMergeFacts | null; open: Omit<StackMergeFacts, "settled" | "refusal"> | null }>;

/** What the queue's node says of a stacked, open pull request: merged, queued, or neither. */
const settledBy = (queued: NonNullable<ArmedNode>): StackMergeFacts["settled"] => {
  if (queued.merged === true) return "merged";
  const waiting = [queued.mergeQueueEntry, queued.autoMergeRequest].some((entry) => entry !== null && entry !== undefined);
  return waiting ? "queued" : null;
};

/**
 * What the pull request at `url` is, as the stack merge sees it, or `null` for "could not ask": an address that is not a GitHub pull request, a refused read, and an answer that names no base, default branch or head. Null is never "not in a stack".
 * A pull request that is not in a stack, or that is merged already, is answered with the facts that decide that, and nothing more is read of it: its queue seat and comments are only asked of a stacked pull request that is still open.
 */
export function stackMergeFactsOf(url: string, gh: Gh): StackMergeFacts | null {
  const pull = pullOf(url);
  return pull === null ? null : orCouldNotAsk(() => stackMergeFactsOfPull(pull, gh));
}

/** The pull request's address, as `pullOf` reads it. */
type PullAddress = NonNullable<ReturnType<typeof pullOf>>;

/** What the pull request `pull` is, as {@link stackMergeFactsOf} answers it through `gh`. THROWS when a read is refused or an answer is not JSON. */
function stackMergeFactsOfPull(pull: PullAddress, gh: Gh): StackMergeFacts | null {
  const repo = `${pull.owner}/${pull.repo}`;
  const { facts, open } = openingOf(gh(pullArgs(repo, pull.number)));
  if (open === null) return facts;
  const queued = armedNodeOf({ number: pull.number, repo, run: gh });
  if (queued === null) return null;
  const settled = settledBy(queued);
  return { ...open, settled, refusal: settled === "merged" ? null : newestRefusalIn(gh(refusalsArgs(repo, pull.number))) };
}

/** What `read` answers, or `null` for "could not ask" when it throws: an unreadable pull request, which the board asks about again on its next sweep. */
function orCouldNotAsk<T>(read: () => T | null): T | null {
  try {
    return read();
  } catch (error) {
    void error;
    return null;
  }
}

/** The pull request's own answer `text`, read as an {@link Opening}. */
function openingOf(text: string): Opening {
  const answer: PullAnswer & { merged?: unknown } = JSON.parse(text);
  const base = answer.base?.ref;
  const defaultBranch = answer.base?.repo?.default_branch;
  const head = answer.head?.sha;
  if (typeof base !== "string" || typeof defaultBranch !== "string" || typeof head !== "string") return { facts: null, open: null };
  const stacked = answer.stack?.number !== null && answer.stack?.number !== undefined;
  const facts = { stacked, base, defaultBranch, head };
  if (answer.merged === true) return { facts: { ...facts, settled: "merged", refusal: null }, open: null };
  if (!stacked) return { facts: { ...facts, settled: null, refusal: null }, open: null };
  return { facts: null, open: facts };
}

/** The newest refusal in the comments `printed` lists, or null when the arm bot left none. */
function newestRefusalIn(printed: string): { head: string; reason: string } | null {
  const lines = printed.split("\n").filter((line) => line.trim() !== "");
  // The comments come oldest first, and the arm bot edits its own in place, so the last marker is the one that stands; one that does not parse is no refusal.
  return lines.length === 0 ? null : refusalOf(JSON.parse(lines[lines.length - 1]));
}

/** The head and the reason of one refusal comment, as `auto-arm.yml` writes it: the marker line with the head, then the sentence with GitHub's reason. Null for a comment that carries no head. PURE. */
export function refusalOf(body: string): { head: string; reason: string } | null {
  const [marker, ...rest] = body.split("\n");
  const head = /^<!-- agent-org:stack-merge head=([0-9a-f]+) -->\s*$/.exec(marker)?.[1];
  if (head === undefined) return null;
  const reason = rest.join("\n").trim().replace(REFUSAL_LEAD, "").trim();
  return { head, reason: reason === "" ? "no reason given" : reason };
}

/** {@link stackMergeFactsOf} without holding the process still (A11-395): the same reads in the same order. */
export async function stackMergeFactsOfAsync(url: string, gh: AsyncGh): Promise<StackMergeFacts | null> {
  const pull = pullOf(url);
  return pull === null ? null : orCouldNotAskAsync(() => stackMergeFactsOfPullAsync(pull, gh));
}

/** {@link stackMergeFactsOfPull} for the `pull`, through an async `gh`. */
async function stackMergeFactsOfPullAsync(pull: PullAddress, gh: AsyncGh): Promise<StackMergeFacts | null> {
  const repo = `${pull.owner}/${pull.repo}`;
  const { facts, open } = openingOf(await gh(pullArgs(repo, pull.number)));
  if (open === null) return facts;
  const queued: ArmedNode = JSON.parse(await gh(armedQueryArgs({ number: pull.number, repo })));
  if (queued === null) return null;
  const settled = settledBy(queued);
  return { ...open, settled, refusal: settled === "merged" ? null : newestRefusalIn(await gh(refusalsArgs(repo, pull.number))) };
}

/** {@link orCouldNotAsk} for a `read` that is awaited here, so a rejection is "could not ask" as a throw is. */
async function orCouldNotAskAsync<T>(read: () => Promise<T | null>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    void error;
    return null;
  }
}

/** The `gh` arguments that dispatch the arm bot's job for pull request `number` of `repo`. */
const dispatchArgs = ({ repo, number }: StackMergeRequest): string[] => ["workflow", "run", ARM_WORKFLOW, "--repo", repo, "--ref", ARM_REF, "-f", `pr=${number}`];

/** Asks the arm bot to merge the pull request: a dispatch of `arm-approved`, which merges nothing itself. THROWS, with GitHub's first line, when the dispatch is refused. */
export function requestStackMerge(request: StackMergeRequest, gh: Gh): void {
  try {
    gh(dispatchArgs(request));
  } catch (err) {
    throw new Error(reasonOf(err));
  }
}

/** The first line `gh` printed on stderr, which is GitHub's reason, or the error's own message when it printed none. */
function reasonOf(err: unknown): string {
  const printed = err instanceof GhFailure ? err.stderr : String((err as Error)?.message ?? err);
  return printed.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "GitHub gave no reason";
}

/** {@link requestStackMerge} without holding the process still (A11-395). */
export async function requestStackMergeAsync(request: StackMergeRequest, gh: AsyncGh): Promise<void> {
  try {
    await gh(dispatchArgs(request));
  } catch (err) {
    throw new Error(reasonOf(err));
  }
}
