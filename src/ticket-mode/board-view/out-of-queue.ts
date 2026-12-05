// @ts-check
// module: an approved pull request stuck out of the merge queue, armed and BLOCKED or not armed (PURE) -- which a run has, and the board's words for each (A11-481)
//
// THE CHAIRMAN'S `stuck.sh` LISTED WHAT THE BOARD DID NOT. An approved pull request with auto-merge on that GitHub reads BLOCKED, because a required check never reports or never finishes, was stamped by nothing: "Approved, not merging"
// (`not-merging.ts`) counts only a pull request whose required checks are all green. Nor was an approved pull request nothing has armed, while a check still runs. The watch stamps both on the head (`PullHead.armedBlockedSince` and
// `unarmedSince`, in `markedHeads`); this says which of a run's pull requests have carried a stamp for longer than a limit, and how the board words each. The card does not show them yet; `needs_attention` lists them.
import { pullLabel } from "./pull-label.ts";
import { speaksOfMerge } from "./pull-readiness.ts";
import { shortHead } from "./pull-review-state.ts";
import { isParked } from "./pull-status-and-notes.ts";
import { openPulls, type PullHead, type ViewEntry } from "./view-types-and-filters.ts";

const MINUTE_MS = 60_000;

/** Why a pull request is out of the queue: auto-merge is on and GitHub reads it BLOCKED, or auto-merge is not on. */
export type OutOfQueueWhy = "armed-blocked" | "unarmed";

/** One pull request of a run stuck out of the merge queue: its address, its head as the watch recorded it, when the stamp began, and why. */
export type OutOfQueuePull = Readonly<{ url: string; head: PullHead; since: number; why: OutOfQueueWhy }>;

/**
 * The open pull requests of a finished run that is meant to merge (not a draft) and is not parked, which have been approved and out of the merge queue, armed and BLOCKED or not armed, for more than `minutes`. Exactly `minutes` is not more.
 * PURE.
 */
export function outOfQueuePulls(entry: ViewEntry, now: number, minutes: number): readonly OutOfQueuePull[] {
  if (!speaksOfMerge(entry) || isParked(entry)) return [];
  return openPulls(entry).flatMap(({ url }) => {
    const head = entry.pullHeads?.[url];
    const stamp = head === undefined ? null : stampOf(head);
    return head === undefined || stamp === null || now - stamp.since <= minutes * MINUTE_MS ? [] : [{ url, head, ...stamp }];
  });
}

/** The stamp a head carries and what it means, or null when it carries none. PURE. */
function stampOf(head: PullHead): Readonly<{ since: number; why: OutOfQueueWhy }> | null {
  if (head.armedBlockedSince !== undefined) return { since: head.armedBlockedSince, why: "armed-blocked" };
  return head.unarmedSince === undefined ? null : { since: head.unarmedSince, why: "unarmed" };
}

/** The board's words for one pull request stuck out of the merge queue: the pull request, its head and why, with the checks that have not passed when it is BLOCKED. PURE. */
export function outOfQueueWords({ url, head, why }: Pick<OutOfQueuePull, "url" | "head" | "why">): string {
  const named = `${pullLabel(url)} at ${shortHead(head.head)}`;
  if (why === "unarmed") return `${named} is approved and auto-merge is not on for it`;
  const pending = head.pending ?? [];
  return `${named} is approved and armed, and GitHub reads it BLOCKED: ${pending.length === 0 ? "no required check is running" : `checks not passed: ${pending.join(", ")}`}`;
}
