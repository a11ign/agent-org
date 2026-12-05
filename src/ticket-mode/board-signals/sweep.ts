// @ts-check
/**
 * The board-signals sweep (A11-533): each tracker refresh asks every source of the board's signals to write its list. Each source is its own file and fills its own stub: the tracker's issue limit (A11-535) and workflows
 * that never start (A11-534). A source that fails is logged, and never stops the other.
 */
import type { PoolContext } from "../pool-context.ts";
import { log, messageOf } from "../pool-state.ts";
import { syncTrackerUpkeep } from "../tracker-upkeep/sweep.ts";
import { syncWorkflowStartups } from "../workflow-startups/sweep.ts";

/** The sources, each with the name a failure is logged under. */
const SOURCES: readonly Readonly<{ name: string; sync: (ctx: PoolContext) => Promise<void> }>[] = [
  { name: "tracker upkeep", sync: syncTrackerUpkeep },
  { name: "workflow startups", sync: syncWorkflowStartups },
];

/** Run every source of `ctx`'s board signals, and log each that failed by name; a failed source is tried again at the next refresh. */
export async function syncBoardSignals(ctx: PoolContext): Promise<void> {
  const results = await Promise.allSettled(SOURCES.map(({ sync }) => sync(ctx)));
  results.forEach((result, index) => {
    if (result.status === "rejected") log(`board signals: ${SOURCES[index].name} failed: ${messageOf(result.reason)}`);
  });
}
