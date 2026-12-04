// @ts-check
// module: the board routes the MCP server's tools need beyond the page's own (A11-475) -- one ordered list, so each child ticket adds its route here and not to `server.ts`
//
// `server.ts` calls {@link mcpRoutes} once in its route chain. A11-476 adds the tracker writes; A11-477, A11-478 and A11-481 add theirs to {@link MCP_ROUTES}. Every route here is the person's: the ticket hook refuses
// each path to every run, as it refuses the queue actions.
import type { TicketSource } from "./source.ts";
import { trackerWriteRoute } from "./tracker-write-route.ts";

/** What the MCP's routes are given: the enabled tracker's source and the board's clock. */
export type McpRouteDeps = Readonly<{ source: TicketSource; now: () => number }>;

type Body = Readonly<Record<string, unknown>>;
type McpRoute = (deps: McpRouteDeps, method: string, path: string, body: Body) => Promise<[number, unknown] | undefined>;

/** The routes, tried in order: the first that answers is the answer. */
const MCP_ROUTES: readonly McpRoute[] = [trackerWriteRoute];

/** The answer of the first MCP route that names `method` and `path`, or undefined when none does. */
export async function mcpRoutes(deps: McpRouteDeps, method: string, path: string, body: Body): Promise<[number, unknown] | undefined> {
  for (const route of MCP_ROUTES) {
    const answer = await route(deps, method, path, body);
    if (answer !== undefined) return answer;
  }
  return undefined;
}
