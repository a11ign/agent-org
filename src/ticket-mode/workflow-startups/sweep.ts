// @ts-check
/** The workflow-startups source of the board's signals. A11-534 fills it: a workflow whose runs end in `startup_failure`, as a `workflow-not-starting` signal (`../board-signals/store.ts`). */
import type { PoolContext } from "../pool-context.ts";

/** Write the workflow-startups signals of `_ctx`'s board. A stub until A11-534. */
export async function syncWorkflowStartups(_ctx: PoolContext): Promise<void> {}
