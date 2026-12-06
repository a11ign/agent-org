// @ts-check
/**
 * The operator run's one item of its own (A11-555): `filed-unqueued`, a ticket the board or a worker filed in the last 7 days (A11-554's ledger, `board-filing.json`) that is still open, and is not on the board. A11-554's
 * filer queues nothing it files ("the operator run or a person queues it"), so this item is how the operator finds them; its action is `queue` on the saved choice.
 *
 * IT LIVES HERE, NOT IN `needs-attention.ts`, which another ticket holds: the chairman's `needs_attention` does not list it.
 *
 * "OPEN" IS THE TRACKER'S SEARCH, WHICH READS OPEN TICKETS ONLY (`GET /api/search`), by the ticket's key. A key the search does not find, or finds held by another instance, is not offered, and is not searched for again for {@link RECHECK_MS}, so
 * the 70 or so tickets a week the filer may file are not searched for at every sweep turn.
 */
import { loadLedger, WINDOW_MS } from "../board-filing/ledger.ts";
import { readSearch } from "../../mcp/board-reads.ts";
import type { BoardClient } from "../../mcp/board-client.ts";
import type { OperatorItem } from "./items.ts";

/** How long a key the search did not find open is left alone. */
export const RECHECK_MS = 60 * 60 * 1000;

/** Tickets of the tracker's own ending states, which the search leaves out already; named here so a search that includes them is still read right. */
const ENDED: ReadonlySet<string> = new Set(["completed", "canceled", "duplicate"]);

/** What `filedUnqueued` reads: the board, the state directory the filing ledger is in, the keys already on the board, the clock and the memory of the keys it did not find open. */
export type FiledReads = Readonly<{ board: BoardClient; stateDir: string; onBoard: ReadonlySet<string>; now: number; notOpen: Map<string, number> }>;

/** A ticket the filing ledger records as filed. */
type Filing = Readonly<{ key: string; filedAt: number }>;

/**
 * The `filed-unqueued` items: each ticket the filing ledger records as filed in the last 7 days, not on the board, that the tracker's search finds open and not held by another instance, oldest filing first. A ledger that cannot be
 * read, or a search that fails, gives none for that read: the board's own filer says a ledger it cannot read. `reads` holds the board, the ledger's folder, the board's keys, the clock and the memory.
 */
export async function filedUnqueued(reads: FiledReads): Promise<OperatorItem[]> {
  const items = await Promise.all(recentFilings(reads).map((filing) => itemOf(reads, filing)));
  return items.flatMap((item) => (item === null ? [] : [item]));
}

/** The item for `filing` when the tracker finds its ticket open, else null, remembering in `reads` that it was not found so it is left alone for {@link RECHECK_MS}. */
async function itemOf(reads: FiledReads, filing: Filing): Promise<OperatorItem | null> {
  const { board, now, notOpen } = reads;
  if ((notOpen.get(filing.key) ?? 0) > now) return null;
  const found = await openTicket(board, filing.key);
  if (found === null) notOpen.set(filing.key, now + RECHECK_MS);
  return found === null ? null : { kind: "filed-unqueued", key: filing.key, reason: `${filing.key} "${found.title}" was filed by the board or a worker and is not queued`, since: filing.filedAt, act: `queue(keys: ["${filing.key}"]) on the saved choice` };
}

/** The tickets the filing ledger in `stateDir` records within 7 days of `now` that are not in `onBoard`, oldest first, each once. A ledger that cannot be read gives none. */
function recentFilings({ stateDir, now, onBoard }: FiledReads): Filing[] {
  try {
    const entries = Object.values(loadLedger(stateDir).filed).filter(({ key, filedAt }) => now - filedAt < WINDOW_MS && !onBoard.has(key));
    return [...new Map(entries.sort((a, b) => a.filedAt - b.filedAt).map((entry) => [entry.key, entry])).values()];
  } catch {
    return [];
  }
}

/** The ticket `key` names when the tracker's search, asked through `board`, finds it open and free for this board, else null; a search that fails reads as none. */
async function openTicket(board: BoardClient, key: string): Promise<{ title: string } | null> {
  try {
    const found = (await readSearch(board, key)).find((each) => each.key === key);
    return found === undefined || found.taken !== undefined || ENDED.has(found.statusType ?? "") ? null : { title: found.title };
  } catch {
    return null;
  }
}
