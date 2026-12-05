// @ts-check
/** The tracker-upkeep source of the board's signals. A11-535 fills it: a tracker near or at its issue limit, as a `tracker-full` signal (`../board-signals/store.ts`). */
import type { PoolContext } from "../pool-context.ts";

/** Write the tracker-upkeep signals of `_ctx`'s board. A stub until A11-535. */
export async function syncTrackerUpkeep(_ctx: PoolContext): Promise<void> {}
