// @ts-check
/** The board's signal of a tracker near or at its plan's limit (A11-535): what the upkeep's record says, as the `tracker-full` signal `needs_attention` lists. PURE. */
import type { BoardSignal } from "../board-signals/store.ts";
import type { TrackerUpkeep } from "./state.ts";

/** The share of the limit at which the board reports a tracker as near full: 225 of Linear's free plan's 250. The ticket sets it. */
export const WARN_SHARE = 0.9;

/** What acts on the signal: a person, in the tracker, since the board only archives what has been closed long enough. */
export const TRACKER_FULL_ACT = "no board action: archive closed tickets in the tracker, or raise its plan's limit; the board archives a closed ticket 7 days after it closes";

/**
 * The tracker-upkeep signals of `upkeep`: one `tracker-full` signal when the tracker refused a new ticket, which names the refusal and the last count, else when the last count is at or past {@link WARN_SHARE} of the limit;
 * none otherwise, and none for a tracker with no limit that has refused nothing. PURE.
 */
export function limitSignals(upkeep: TrackerUpkeep): BoardSignal[] {
  const { refused, active, limit, countedAt } = upkeep;
  if (refused !== undefined) return [{ kind: "tracker-full", key: null, reason: `the tracker refused a new ticket: ${refused.message} (${lastCount(upkeep)})`, since: refused.at, act: TRACKER_FULL_ACT }];
  if (active === null || limit === null || active < warnAt(limit)) return [];
  return [{ kind: "tracker-full", key: null, reason: `the tracker holds ${active} of its ${limit} active tickets; at ${limit} it refuses every new ticket`, since: countedAt, act: TRACKER_FULL_ACT }];
}

/** How the last count of `upkeep` reads in a sentence: `<active> of <limit> active at the last count`, or that there was none. PURE. */
const lastCount = (upkeep: TrackerUpkeep): string => (upkeep.active === null ? "not counted yet" : `${upkeep.active} of ${upkeep.limit ?? "no limit"} active at the last count`);

/** The count at which `limit` is near full. PURE. */
export const warnAt = (limit: number): number => Math.ceil(WARN_SHARE * limit);
