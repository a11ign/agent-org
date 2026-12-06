// @ts-check
/**
 * The board-signals sweep (A11-533): each tracker refresh asks every source of the board's signals to write its list. Each source is its own file and fills its own stub: the tracker's issue limit (A11-535) workflows
 * that never start (A11-534), and open pull requests no ticket holds that a review or a red check has blocked (A11-542). The sources run one after the other, so no two write `board-signals.json` at once. A source that fails is logged, and never stops the next.
 */
import type { PoolContext } from "../pool-context.ts";
import { log, messageOf } from "../pool-state.ts";
import { syncTrackerUpkeep } from "../tracker-upkeep/sweep.ts";
import { syncApprovalCoverage } from "../pool-approval-coverage.ts";
import { syncTicketlessPulls } from "../ticketless-pulls/sweep.ts";
import { syncWorkflowStartups } from "../workflow-startups/sweep.ts";

/** A source of the board's signals: the name a failure is logged under, and what writes its list. */
export type BoardSignalSourceRun = Readonly<{ name: string; sync: (ctx: PoolContext) => Promise<void> }>;

/** The sources, in the order they run. */
const SOURCES: readonly BoardSignalSourceRun[] = [
  { name: "tracker upkeep", sync: syncTrackerUpkeep },
  { name: "workflow startups", sync: syncWorkflowStartups },
  { name: "ticketless pulls", sync: syncTicketlessPulls },
  { name: "approval coverage", sync: syncApprovalCoverage },
];

/**
 * Run each of `sources` for `ctx`'s board in turn, the next only once the one before has ended, so their writes of the one file never overlap; log each that failed by name. A failed source is tried again at the next refresh.
 */
export async function syncBoardSignals(ctx: PoolContext, sources: readonly BoardSignalSourceRun[] = SOURCES): Promise<void> {
  for (const { name, sync } of sources) {
    const [result] = await Promise.allSettled([sync(ctx)]);
    if (result.status === "rejected") log(`board signals: ${name} failed: ${messageOf(result.reason)}`);
  }
}
