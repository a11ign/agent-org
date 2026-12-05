// The bodies of a row's comments, which the row-mode tick's `Then-ask-chairman:` ask read to post its brief once (`chairman-ask-orders.ts`, #4020).
// The operation lives in the GitHub plugin (`plugins/github/rows/gate-row-writes.ts`, A11-160) behind the code host's `rows`; this file is core's delegate (`src/plugins/rows.ts`).
// A11-499: that ask was removed, so no caller is left. The delegate stays while the rows contract keeps the operation, because `ticket-port.test.ts` holds every
// operation of the rows to a delegate; ADR 0019 step 7 removes both together.
import { delegate } from "../plugins/rows.ts";

export const commentBodiesOfRow = delegate("commentBodiesOfRow");
