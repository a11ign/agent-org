// a11ign#5528, agent-org#1538: the chairman's brief on a pull request whose failing check says `Cleared-by: human`.
// The operation lives in the GitHub plugin (`plugins/github/rows/chairman-brief.ts`, A11-160) behind the code host's `rows`; this file is core's delegate, so a caller's import does not change (`src/plugins/rows.ts`).
// A11-499: no caller is left (the row-mode tick's `fileReviewGatedHuman` was removed). The delegate stays while the rows contract keeps the operation, because
// `ticket-port.test.ts` holds every operation of the rows to a delegate; ADR 0019 step 7 removes both together.
import { delegate } from "../plugins/rows.ts";

export const briefChairmanOnPull = delegate("briefChairmanOnPull");
