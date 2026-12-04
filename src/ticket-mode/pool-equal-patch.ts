// @ts-check
// module: the reviewer's approval carried to a head with an equal patch, and the arm bot asked to arm it (A11-482)
//
// A STACKED PULL REQUEST REBASED ONTO MAIN AFTER THE ONE BELOW IT MERGED HAS A NEW HEAD AND THE SAME PATCH. The verdict door refuses a second review at an equal patch, so a reviewer started for that head ends with nothing posted, and the
// board started another, and another (agent-org#2097): no review was posted, no review event fired `auto-arm`, and the pull request sat approved and green until a person dispatched it. THE BOARD DECIDES, NOT THE REVIEWER: before it starts a
// reviewer for a head, and while a reviewer it started has nothing posted, it asks the code host whether the reviewer's own approval stands at another commit with the head's patch. When it does, the approval is recorded for the head
// (`reviewerMemory.carried`, on disk), the head is treated as reviewed (no reviewer starts, no verdict is called unposted), and the arm bot is asked once to arm the pull request (`requestStackMerge`, `auto-arm.yml`'s `arm-approved`, which
// re-reads the pull request and trusts nothing the ask says). The board never merges. Only an approval is carried, never a block: a block at an equal patch keeps the re-review and stand-off paths (A11-156, A11-290).
import { log, messageOf } from "./pool-state.ts";
import { type PoolContext } from "./pool-context.ts";
import { type Carried, REVIEWER_LOGIN, type ReviewState, reviewPostedAt } from "./reviewer-port.ts";
import { STACK_MERGE_ASK_AGAIN_MS, stackMergeRequestOf } from "./stack-merge.ts";

/**
 * What a pool remembers while it runs, by `url@head`: the heads the code host said have no approval at an equal patch (a head's patch never changes, so that answer holds), when a read last could not answer (asked again only after
 * {@link UNREAD_ASK_AGAIN_MS}), and when the arm bot last refused an ask.
 */
type Asked = { none: Set<string>; unreadAt: Map<string, number>; refusedAt: Map<string, number> };

/** How long a head whose patch read could not answer (an empty diff, a compare that failed) waits before it is read again: the reads are a few calls, and the early pass looks every minute. */
const UNREAD_ASK_AGAIN_MS = 5 * 60_000;

const ASKED = new WeakMap<PoolContext, Asked>();

const askedOf = (ctx: PoolContext): Asked => {
  const held = ASKED.get(ctx) ?? { none: new Set<string>(), unreadAt: new Map<string, number>(), refusedAt: new Map<string, number>() };
  ASKED.set(ctx, held);
  return held;
};

/**
 * Whether the head is worth asking about: no review of the reviewer's is posted at it, and its approval sits at another commit. The read costs nothing on the common path: a head with no earlier approval, or one already reviewed,
 * asks the code host nothing.
 */
const mayCarry = (state: ReviewState): boolean =>
  !reviewPostedAt(state.reviews, state.head) && state.reviews.some((review) => review.author === REVIEWER_LOGIN && review.state === "APPROVED" && review.commit !== state.head);

/**
 * The approval at an equal patch the code host reads for the head, or null when it has none, cannot say, has said before that there is none, or could not answer less than {@link UNREAD_ASK_AGAIN_MS} ago. Never throws.
 */
async function standingApproval(ctx: PoolContext, url: string, head: string, key: string): Promise<Carried | null> {
  const read = ctx.codeHost.readEqualPatchApproval;
  const { none, unreadAt } = askedOf(ctx);
  const unread = unreadAt.get(key);
  const askedLately = unread !== undefined && ctx.now() - unread < UNREAD_ASK_AGAIN_MS;
  if (read === undefined || none.has(key) || askedLately) return null;
  let answer: Awaited<ReturnType<typeof read>>;
  try {
    answer = await read(url, head, REVIEWER_LOGIN);
  } catch (err) {
    log(`${url}: whether an approval stands at an equal patch of ${head.slice(0, 8)} could not be read (${messageOf(err)}); a later look asks again`);
    answer = null;
  }
  if (answer === null) unreadAt.set(key, ctx.now());
  else unreadAt.delete(key);
  if (answer === "none") none.add(key);
  return answer === null || answer === "none" ? null : { from: answer.commit, review: answer.review, at: ctx.now() };
}

/**
 * Whether the carried approval still stands in what the host read: the reviewer's newest review is not a dismissal, and an approval of its still sits at a commit other than the head (`mayCarry`'s own test, since the commit GitHub attached a
 * review to need not be the one its opener named). A person who dismissed it, or a ruleset that did, takes the carry back, so the head is reviewed as any head with no verdict is.
 */
function stillStands(state: ReviewState): boolean {
  const own = state.reviews.filter((review) => review.author === REVIEWER_LOGIN && review.state !== "COMMENTED").sort((a, b) => b.at - a.at);
  return own[0]?.state !== "DISMISSED" && mayCarry(state);
}

/**
 * Asks the arm bot to arm the pull request whose head carries an approval, unless it was asked for this head already, or refused less than {@link STACK_MERGE_ASK_AGAIN_MS} ago. A made ask is recorded on the carry (on disk) and in
 * `stackMergeAsked`, so the stack merge's sweep does not ask again at once; a refused one is logged and made again on a later look. Returns whether the memory changed.
 */
async function armCarriedHead(ctx: PoolContext, url: string, head: string, carried: Carried): Promise<boolean> {
  const key = `${url}@${head}`;
  const { refusedAt } = askedOf(ctx);
  const refused = refusedAt.get(key);
  if (carried.asked !== undefined || (refused !== undefined && ctx.now() - refused < STACK_MERGE_ASK_AGAIN_MS)) return false;
  const carry = `${url}: approved at equal patch: the approval at ${carried.from.slice(0, 8)} stands for ${head.slice(0, 8)}, so no reviewer was started`;
  try {
    const request = stackMergeRequestOf(url);
    if (request === null) throw new Error("it is not a GitHub pull request address");
    if (ctx.codeHost.requestStackMerge === undefined) throw new Error("the code host cannot ask the arm bot");
    await ctx.codeHost.requestStackMerge(request);
  } catch (err) {
    refusedAt.set(key, ctx.now());
    log(`${carry}, and the arm bot could not be asked to arm it (${messageOf(err)}); it is asked again on a later look`);
    return false;
  }
  refusedAt.delete(key);
  ctx.reviewerMemory.carried.set(key, { ...carried, asked: ctx.now() });
  ctx.stackMergeAsked.set(url, { head, at: ctx.now() });
  log(`${carry} and the arm bot was asked to arm it`);
  return true;
}

/**
 * Whether the head of `state` carries the reviewer's approval from an earlier commit with an equal patch, recording the carry when the code host says one stands and asking the arm bot once for it (see the module's header). A head
 * whose checks have not settled is not asked about before a reviewer was started for it, as no reviewer would start for it either. `remember` writes the reviewer memory.
 */
export async function carryEqualPatchApproval(ctx: PoolContext, url: string, state: ReviewState, remember: () => void): Promise<boolean> {
  const { head } = state;
  const key = `${url}@${head}`;
  const { carried, reposts } = ctx.reviewerMemory;
  let held = carried.get(key);
  if (held !== undefined && !stillStands(state)) {
    carried.delete(key);
    remember();
    log(`${url}: the approval at ${held.from.slice(0, 8)} carried to ${head.slice(0, 8)} no longer stands, so the head is reviewed`);
    return false;
  }
  if (held === undefined) {
    if (!mayCarry(state) || (!state.settled && !ctx.reviewerStarted.has(key))) return false;
    const standing = await standingApproval(ctx, url, head, key);
    if (standing === null) return false;
    held = standing;
    carried.set(key, held);
    // What an ended reviewer's verdict was owed is over: the head's verdict is the carried approval, so nothing is re-posted, prompted or said as not posted.
    reposts.delete(key);
    remember();
  }
  if (await armCarriedHead(ctx, url, head, held)) remember();
  return true;
}
