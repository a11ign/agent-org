// @ts-check
// module: the address of the board's page for a person (A11-480) -- `GET /api/page-address`
//
// WHICH BOARD A PAIRING CODE IS FOR. On 2026-12-04 a person typed a pairing code into a different board's page. `agent-org mcp`'s `pair_code` reads here first, so every code it hands out names the page it pairs.
// The board works the address out as it does the terminal's (`terminalAddress()` in `server.ts`): from the exposure host.json configures and the name that exposure reads for this machine. An exposure that serves under
// a name gives its address for the page's tailnet port; one that serves nothing gives the page's loopback address; one that serves but cannot name the machine gives no address, with why, and the tool then mints no code.
// The ticket hook refuses this path to every run (`BOARD_PAIR_ROUTE_REFUSAL`), as it does every route in `mcp-routes.ts`.
import type { Exposure } from "../plugins/contracts/exposure.ts";

/** What `GET /api/page-address` answers: the page's address (null when the board cannot name it, with why), and whether it is reached over the tailnet or only on this machine's loopback. */
export type PageAddress = Readonly<{ page: string | null; reach: "tailnet" | "loopback"; why?: string }>;

/** What the route reads through: the board's own reckoning of its page's address, absent on a board that makes none. */
export type PageAddressRouteDeps = Readonly<{ pageAddress?: () => Promise<PageAddress> }>;

/** Why a served page has no address: the exposure cannot name this machine. */
export const UNNAMED_PAGE = "the exposure serves the board's page but cannot name this machine (is it running?): run agent-org doctor";

/**
 * The address of the page served on loopback port `uiPort`, under `exposure`: the last of its origins for the page's port, so a page on 443 is named by the bare name, followed by `/`; the loopback address when the
 * exposure serves nothing; no address, with why, when it serves but cannot name this machine.
 */
export async function pageAddressOf(exposure: Exposure | undefined, uiPort: number): Promise<PageAddress> {
  const ports = exposure?.ports() ?? null;
  if (exposure === undefined || ports === null) return { page: `http://127.0.0.1:${uiPort}/`, reach: "loopback" };
  const name = await exposure.machineName();
  const origin = name === null ? undefined : exposure.origins({ name, port: ports.ui }).at(-1);
  return origin === undefined ? { page: null, reach: "tailnet", why: UNNAMED_PAGE } : { page: `${origin}/`, reach: "tailnet" };
}

/** `GET /api/page-address`: the address of the board's page. Undefined for any other request, and on a board that makes no address, so the board's own 404 answers it. */
export async function pageAddressRoute(deps: PageAddressRouteDeps, method: string, path: string): Promise<[number, unknown] | undefined> {
  if (method !== "GET" || path !== "/api/page-address" || deps.pageAddress === undefined) return undefined;
  return [200, await deps.pageAddress()];
}
