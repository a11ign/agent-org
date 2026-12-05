// @ts-check
// module: `agent-org mcp`'s pair_code (A11-480) -- a one-time code that pairs a browser with this board's page, with the address of the page it is for
//
// THE CODE NAMES ITS BOARD. On 2026-12-04 pairing a browser meant `POST /api/pair-code` with the board key over ssh, and the person typed the first code into a different board. `pair_code` makes two calls, both to the
// instance's own routes, and reads nothing of the host itself: first the board's `GET /api/page-address` (`page-address-route.ts`), the address the exposure serves the page on; then the page's own
// `POST /api/pair-code`, the route `ticket:pair` calls, since the page's service (`ticket:ui`) mints the code and holds it in its memory. NO ADDRESS, NO CODE: when the board cannot name its page, the tool answers why and
// mints nothing, so no code goes out without the board it pairs. No `confirm: true`: a code is the page's own one-time, ten-minute state, which `ticket:pair` mints for the key's holder unasked.
import type { PageAddress } from "../ticket-mode/page-address-route.ts";
import { type Args, DETAIL_SCHEMA, objectSchema, wantsDetail } from "./args.ts";
import { actionTool, CHANGES } from "./action-tools.ts";
import type { BoardClient } from "./board-client.ts";
import { detailText } from "./cap.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";

/** What `pair_code` needs: the board, which names the page's address; the page, which mints the code; and the clock its `expiresAt` is read against. */
export type PairDeps = Readonly<{ board: BoardClient; page: BoardClient; now: () => number }>;

/** What the page's `POST /api/pair-code` answers: the code, and how many minutes it lasts. */
type PairCode = Readonly<{ code: string; minutes: number }>;

const MINUTE_MS = 60_000;

/** The second line of the concise answer: where to type the code and within how long, or that the page is reached only on this machine's loopback. PURE. */
function whereLine(page: string, reach: PageAddress["reach"], minutes: number): string {
  const where = reach === "loopback" ? `the board's page, which is served only on this machine's loopback, ${page},` : page;
  return `Type it into ${where} within ${minutes} minutes. It works once, on this board only.`;
}

/** The concise answer: the code, where and within how long to type it, and that another board refuses it. PURE. */
function concisePairCode(minted: PairCode, page: string, reach: PageAddress["reach"]): string {
  return [minted.code, whereLine(page, reach, minted.minutes), "A code typed into another board's page is refused there."].join("\n");
}

/** `pair_code(detail?)`: the page's address from the board, then a code from the page; refused, minting nothing, when the board cannot name its page. */
async function pairCode(deps: PairDeps, args: Args): Promise<ToolAnswer> {
  const address = (await deps.board.read("/api/page-address")) as PageAddress;
  if (address.page === null) return { text: `no code was made: ${address.why ?? "the board cannot name its page"}`, isError: true };
  const minted = (await deps.page.send("/api/pair-code", {})) as PairCode;
  if (!wantsDetail(args)) return { text: concisePairCode(minted, address.page, address.reach) };
  const expiresAt = new Date(deps.now() + minted.minutes * MINUTE_MS).toISOString();
  return { text: detailText({ code: minted.code, minutes: minted.minutes, page: address.page, reach: address.reach, expiresAt }) };
}

/** The pair_code tool, over `deps`. */
export function pairTools(deps: PairDeps): Tool[] {
  return [
    actionTool({ name: "pair_code", title: "Pairing code", annotations: CHANGES, inputSchema: objectSchema({ detail: DETAIL_SCHEMA }),
      description: "A one-time code that pairs a browser with this board's page: the code, how many minutes it lasts, and the address of the page it is for. Type it only into that address: another board refuses it. "
        + "A new code replaces the last one. Mints nothing when the board cannot name its page, and says why. Concise by default; detail: true answers { code, minutes, page, reach, expiresAt } as JSON." },
    (args) => pairCode(deps, args)),
  ];
}
