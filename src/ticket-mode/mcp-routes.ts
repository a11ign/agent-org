// @ts-check
// module: the board routes the MCP server's tools need beyond the page's own (A11-475) -- one ordered list, so each child ticket adds its route here and not to `server.ts`
//
// `server.ts` calls {@link mcpRoutes} once in its route chain. A11-476 adds the tracker writes, A11-477 the pull request read and close, and A11-478 the board's log and the host's health, A11-479 the end of a run's terminal, A11-480 the address of the board's page, A11-504 a host setting's read and set and the host's doctor, A11-505 a repository's file, A11-506 the ask to the arm bot, A11-555 the rerun of a pull request's failed checks and the ask to a dependency bot to rebase, A11-507 a ticket's own text (`GET /api/tracker/<KEY>/text`, the one route here the hook lets a run through, since it only reads); A11-481 adds its own to {@link MCP_ROUTES}. Every route here is the person's: the ticket hook refuses
// each path to every run, as it refuses the queue actions.
import type { CodeHost } from "../plugins/contracts/code-host.ts";
import type { BoardLogAsk, BoardLogRead } from "./board-log.ts";
import { boardLogRoute } from "./board-log-route.ts";
import { defaultDoctor, type DoctorRead, doctorRoute } from "./doctor-route.ts";
import { type HostRead, hostRoute } from "./host-route.ts";
import { type PageAddress, pageAddressRoute } from "./page-address-route.ts";
import { paneRoute } from "./pane-route.ts";
import type { PaneTail } from "./pool-pane-read.ts";
import { pullArmRoute } from "./pull-arm-route.ts";
import { pullRerunRoute } from "./pull-rerun-route.ts";
import { pullRoute } from "./pull-route.ts";
import { repoFileRoute } from "./repo-file-route.ts";
import { type SettingsKeyDeps, settingsKeyRoute } from "./settings-key-route.ts";
import type { TicketSource } from "./source.ts";
import { trackerReadRoute } from "./tracker-read-route.ts";
import { type TrackerWriteDeps, trackerWriteRoute } from "./tracker-write-route.ts";

/**
 * What the MCP's routes are given: the enabled tracker's source, the board's clock, the enabled code host (A11-477), and the repositories (`owner/name`) the board works in, which a bare `repo#n` is resolved against.
 * `boardLog` and `host` (A11-478) read the board's own log and the host's health; each is the real reader when absent, so a caller that does not read them names neither. `pane` (A11-479) is the pool's read of a run's
 * terminal, absent on a board whose pool reads none. `pageAddress` (A11-480) is the board's reckoning of its page's address, absent on a board that makes none. `settings` (A11-504) is what a host setting is read and set
 * through, absent on a board that serves neither; `doctor` runs the host's doctor, the real one in a child when absent. `noteRefused` and `noteFiled` (A11-535) record a tracker's refusal of a new ticket for its plan's limit, and a ticket filed after it.
 */
export type McpRouteDeps = Readonly<{
  source: TicketSource; now: () => number; codeHost: CodeHost; repositories: () => Promise<readonly string[]>;
  boardLog?: (ask: BoardLogAsk) => Promise<BoardLogRead>; host?: () => Promise<HostRead>; pane?: (key: string, lines: number) => Promise<PaneTail | null>;
  pageAddress?: () => Promise<PageAddress>;
  settings?: Omit<SettingsKeyDeps, "decision">; doctor?: () => Promise<DoctorRead>;
} & Pick<TrackerWriteDeps, "noteRefused" | "noteFiled">>;

type Body = Readonly<Record<string, unknown>>;
type McpRoute = (deps: McpRouteDeps, method: string, path: string, body: Body, query: URLSearchParams) => Promise<[number, unknown] | undefined>;

/** The routes, tried in order: the first that answers is the answer. */
const MCP_ROUTES: readonly McpRoute[] = [trackerWriteRoute, pullRoute, boardLogRoute, hostRoute, paneRoute, pageAddressRoute,
  (deps, method, path, body, query) => settingsKeyRoute(deps.settings === undefined ? undefined : { ...deps.settings, decision: deps }, method, path, body, query),
  (deps, method, path) => doctorRoute(deps.doctor ?? defaultDoctor, method, path),
  (...[deps, method, path, , query]: Parameters<McpRoute>) => repoFileRoute(deps, { method, path, query }),
  (...[deps, method, path, body]: Parameters<McpRoute>) => pullArmRoute(deps, { method, path, body }),
  (...[deps, method, path, body]: Parameters<McpRoute>) => pullRerunRoute(deps, { method, path, body }),
  (deps, method, path) => trackerReadRoute(deps, { method, path })];

/** The answer of the first MCP route that names `method` and `path`, or undefined when none does. `query` is the request's, empty when it has none. */
export async function mcpRoutes(deps: McpRouteDeps, method: string, path: string, body: Body, query: URLSearchParams = new URLSearchParams()): Promise<[number, unknown] | undefined> {
  for (const route of MCP_ROUTES) {
    const answer = await route(deps, method, path, body, query);
    if (answer !== undefined) return answer;
  }
  return undefined;
}
