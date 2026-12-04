// @ts-check
// module: the unrouted-wait sweep as the board builds it -- its collaborators taken from the board's queue, tracker and state directory (A11-461)
import { dirname, join } from "node:path";
import { DEPENDENCY_TICKETS_FILE } from "../dependency-updates/board.ts";
import type { Queue } from "../queue/queue-entries-and-outcomes.ts";
import { loadAnswers, sessionAnswersPath, unansweredRuns } from "../session-answers.ts";
import type { TicketSource } from "../source.ts";
import { unroutedWaitSweep, type WaitSweep } from "./sweep.ts";
import { waitsPathOf } from "./state.ts";

export { unroutedWaitsRoute } from "./state.ts";
export type { WaitSweep } from "./sweep.ts";

/** What the board gives the sweep: its queue, tracker, where its queue file and state directory are, and its clock. */
export type BoardWaits = Readonly<{ store: Readonly<{ get: () => Queue }>; source: Pick<TicketSource, "read" | "comment">; queuePath: string; stateDir: string; now: () => number }>;

/** The sweep over the board's own collaborators. */
export function boardUnroutedWaits(board: BoardWaits): WaitSweep {
  return unroutedWaitSweep({
    store: board.store, source: board.source, statePath: waitsPathOf(board.queuePath), dependencyPath: join(dirname(board.queuePath), DEPENDENCY_TICKETS_FILE),
    unanswered: () => unansweredRuns(board.store.get(), loadAnswers(sessionAnswersPath(board.stateDir))), now: board.now, log: (line) => process.stderr.write(`ticket:serve: ${line}\n`),
  });
}
