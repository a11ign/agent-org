import type { Reply } from "../plugins/contracts/code-host.ts";
import { attemptAsync } from "../lib/attempt.ts";
import { contestedBlocks } from "./board-view/stale-block.ts";
import { recordDecision } from "./decision-route.ts";
import { type PoolContext } from "./pool-context.ts";
import { log, update } from "./pool-state.ts";
import { moveBriefing, recordAnswer } from "./queue/queue-answer.ts";
import { type Entry, type Queue } from "./queue/queue-entries-and-outcomes.ts";
import { contestOpened, type Decided, decisionRecorded } from "./queue/queue-standoff.ts";
import type { PlannerDecision } from "./queue/standoff-types.ts";
import { replyAuthorsOf, REVIEWER_LOGIN, type ReviewState } from "./reviewer-port.ts";
import { standoffDecisionText, isRereviewComment } from "./standoff-words.ts";
import { overrideRefusal } from "./standoff-override.ts";
import { descriptionHash, ticketReadOf } from "./ticket-read.ts";

/** The most of the worker's replies a stand-off keeps, in characters. */
export const REPLIES_KEPT = 6000;

/** The name the board writes the deciding agent's decisions under in the ticket's Decisions. */
const DECIDING_AGENT = "the deciding agent";

/**
 * The deciding agent's round on `entry` took `read` (A11-553): an override passes the board's two guards first (`guarded`), and the decision the board lets stand is written into the ticket's Decisions, whichever it is. Answers that decision and whether the ticket holds it now.
 * The guards are checked here and not only asked of the agent, so a security finding and a red check are never overridden. `ctx` is the pool.
 */
export async function settleDecision(ctx: PoolContext, entry: Entry, read: PlannerDecision): Promise<Decided> {
  const decision = read.decision === "overridden" ? guarded(ctx, entry, read) : read;
  return { decision, recorded: await writeStandoffDecision(ctx, entry, decision) };
}

/** The decision `read`, an override of the review on `entry`'s stand-off, as the board lets it stand: refused as `upheld`, with the guard's words, when the review names a security finding or a required check at the head is not green. `ctx` is the pool. */
function guarded(ctx: PoolContext, entry: Entry, read: PlannerDecision): PlannerDecision {
  const { standoff } = entry;
  if (standoff === undefined) return read;
  const pull = ctx.pullReads.get(standoff.url);
  const red = entry.pullHeads?.[standoff.url]?.red ?? [];
  const checks = pull === undefined ? undefined : { head: pull.head, settled: pull.settled, red };
  const refusal = overrideRefusal({ texts: [standoff.review, standoff.reasons], head: standoff.head, checks });
  if (refusal === null) return read;
  log(`${entry.ticket.key}: the deciding agent's override of ${standoff.url} at ${standoff.head.slice(0, 8)} is refused and recorded as upheld: ${refusal}`);
  return { decision: "upheld", reason: `The override was refused by the board: ${refusal}. The deciding agent's own reason was: ${read.reason}` };
}

/**
 * The decision `decision` written into the ticket's Decisions of `entry`'s run under `## Decisions (the deciding agent, <date>)`, through the route a person's decision takes: it holds the ticket's Decisions lock, and the entry is the one shape `decisionsOf` reads. The run's own
 * copy of the ticket moves on with the write, so the reviewer's re-review is briefed with the Decision. Answers whether the ticket holds it: a write the tracker refuses, or defers because another write holds the Decisions, is said and answers false, and `writeUnrecordedDecision`
 * writes it again on the next watch. `ctx` is the pool.
 */
async function writeStandoffDecision(ctx: PoolContext, entry: Entry, decision: PlannerDecision): Promise<boolean> {
  const { standoff } = entry;
  if (standoff === undefined) return false;
  const before = await attemptAsync(() => ctx.source.read(entry.ticket.key));
  const text = standoffDecisionText(standoff, decision);
  const [status, body] = await recordDecision({ source: ctx.source, now: ctx.now }, entry.ticket.key, { text, who: DECIDING_AGENT });
  if (status !== 200) return refusedWrite(entry, status, body);
  await moveRunCopy(ctx, entry, before.ok ? before.value?.description : undefined);
  return true;
}

/** Says that the decision of `entry`'s stand-off was not written (`status`, with the route's answer `body`) and answers false: the board writes it again on its next watch. */
function refusedWrite(entry: Entry, status: number, body: unknown): false {
  const why = String((body as { error?: unknown } | null)?.error ?? "no reason").split("\n")[0];
  log(`${entry.ticket.key}: the deciding agent's decision for ${entry.standoff?.url} could not be written into the ticket's Decisions (${status}: ${why}); the board writes it again on its next watch`);
  return false;
}

/**
 * The run's copy of its ticket moves on with a Decision the board wrote, as an answer's does: the run is briefed against the text that holds it, so the re-review is bound by it, and a run briefed with the text `before` the write is briefed with the one after it, which the board's
 * round for a change of the Decisions would otherwise answer a second time. `before` is undefined when it could not be read. `ctx` is the pool and `entry` the run.
 */
async function moveRunCopy(ctx: PoolContext, entry: Entry, before: string | undefined): Promise<void> {
  const key = entry.ticket.key;
  const fresh = await attemptAsync(() => ctx.source.read(key));
  if (!fresh.ok || fresh.value === null) return;
  const read = ticketReadOf({ description: fresh.value.description, updatedAt: fresh.value.updatedAt }, ctx.now());
  const briefed = before !== undefined && entry.briefedAgainst?.hash === descriptionHash(before);
  const move = (queue: Queue): Queue => (briefed ? moveBriefing(recordAnswer(queue, key, read), key, read) : recordAnswer(queue, key, read));
  update(ctx, move);
}

/**
 * What the watch does about a finished run's stand-off before it routes it (A11-553): a stale block the worker answered with a reply and no push opens a stand-off of its own (`openContestedStandoff`), before the run is flagged for a person, and a decision the ticket does not
 * hold yet is written again (`writeUnrecordedDecision`). `ctx` is the pool and `entry` the run.
 */
export async function prepareStandoff(ctx: PoolContext, entry: Entry): Promise<void> {
  await writeUnrecordedDecision(ctx, entry);
  await openContestedStandoff(ctx, entry);
}

/** The deciding agent's decision of `entry`'s stand-off that the tracker would not take is written again, on each watch, until the ticket holds it. A decision already held, or none made, does nothing. `ctx` is the pool. */
async function writeUnrecordedDecision(ctx: PoolContext, entry: Entry): Promise<void> {
  const { standoff } = entry;
  if (standoff?.recorded !== false || standoff.planner === undefined) return;
  if (await writeStandoffDecision(ctx, entry, standoff.planner)) update(ctx, (queue) => decisionRecorded(queue, entry.ticket.key, ctx.now()));
}

/**
 * A STALE BLOCK THE WORKER ANSWERED WITH A REPLY AND NO PUSH IS A STAND-OFF. The board asked the worker to answer a block that stood past the limit (A11-352), the worker replied and pushed nothing, and the block stands at the same head: the worker kept its code, so it either disputes a
 * decision or says the review is wrong, and only the deciding agent settles either (A11-534 reached the chairman this way). The board reads the worker's replies since the block, opens the stand-off for the head with `contested`, and the next route sends it to the deciding agent at once.
 * With no reply, replies that cannot be read, or a block whose text is not the reviewer's own and cannot be read (a person's block, or a host that gave none), nothing is opened and the run reads Needs you as before: the deciding agent is never asked to settle a review nobody could read. A head that holds a stand-off is not contested again. `ctx` is the pool and `entry` the run.
 */
async function openContestedStandoff(ctx: PoolContext, entry: Entry): Promise<void> {
  const [block] = contestedBlocks(entry, ctx.now());
  const since = block === undefined ? undefined : entry.pullHeads?.[block.url]?.blockedSince;
  if (block === undefined || since === undefined) return;
  const replies = await repliesSince(ctx, block.url, since);
  const review = replies === null || replies.length === 0 ? null : await reviewTextOf(ctx, block.url);
  if (replies === null || review === null) return;
  const reply = replies.map(({ text }) => text.trim()).join("\n\n").slice(-REPLIES_KEPT);
  log(`${entry.ticket.key}: the worker answered the block on ${block.url} at ${block.head.slice(0, 8)} with a reply and no push; the board opens a stand-off for the deciding agent`);
  update(ctx, (queue) => contestOpened(queue, entry.ticket.key, { url: block.url, head: block.head, review, reply, at: ctx.now() }));
}

/** The text of the reviewer's block on the pull request `url` as the host gives it, or null when it could not be read or is not the reviewer's own. `ctx` is the pool. */
async function reviewTextOf(ctx: PoolContext, url: string): Promise<string | null> {
  const state = await attemptAsync(() => ctx.codeHost.readReviewState(url));
  return state.ok && state.value !== null ? blockTextOf(state.value) : null;
}

/** The worker's own replies on the pull request `url` since `since`, or null when they could not be read (null is never "no reply"). The board's own record of a refused re-review is no reply. `ctx` is the pool. */
async function repliesSince(ctx: PoolContext, url: string, since: number): Promise<readonly Reply[] | null> {
  const { codeHost, ownLogin } = ctx;
  if (typeof codeHost.readReplies !== "function") return null;
  ownLogin.value ??= await codeHost.readOwnLogin();
  const login = ownLogin.value;
  if (login === null) return null;
  const read = await attemptAsync(() => codeHost.readReplies(url, { since, authors: replyAuthorsOf(login) }));
  return read.ok && read.value !== null ? read.value.filter(({ text }) => !isRereviewComment(text)) : null;
}

/** The text of the reviewer's newest block in the pull request `state` as the host gave it (its `view.reviews`, the gate's read), or null when the read carries none. */
export function blockTextOf(state: ReviewState): string | null {
  const reviews: unknown = state.view.reviews;
  if (!Array.isArray(reviews)) return null;
  const mine = reviews.filter((review: any) => review?.state === "CHANGES_REQUESTED" && String(review?.author?.login ?? review?.author ?? "").toLowerCase().startsWith(REVIEWER_LOGIN));
  const body: unknown = mine.at(-1)?.body;
  return typeof body === "string" && body.trim() !== "" ? body.trim() : null;
}
