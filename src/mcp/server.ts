#!/usr/bin/env node
// @ts-check
// command: mcp -- a stdio MCP server over this machine's board: its status, what needs attention, and its actions, as tools for any AI agent (A11-467)
//
// A PERSON'S TOOL, REACHED OVER SSH. A person adds it from a laptop with `claude mcp add agent-org -- ssh <host> agent-org mcp`: it opens no port, keeps no state, and every tool is a call to the running instance's own API
// with the instance's key (`board-client.ts`). It acts as the person, so a run must never reach it. Three locks keep it from runs, each tested: it refuses to start under `AGENT_ORG_TICKET`, which the pool sets for
// every run; the ticket hook refuses a Bash command that starts it; and the hook refuses every tool of a server registered as `agent-org`, and this server's own tool names under any server name,
// whatever `tickets.connectors` allows (`tool-names.ts`).
//
// stdout is the protocol's; every log line goes to stderr.
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { refuseUnknownFlags } from "../lib/cli-flags.ts";
import { runningToolVersion } from "../install/tool-versions.ts";
import { actionTools } from "./action-tools.ts";
import { armTools } from "./arm-tool.ts";
import { type BoardClient, type BoardClients, readBoardClients } from "./board-client.ts";
import { configTools } from "./config-tools.ts";
import { doctorTools } from "./doctor-tool.ts";
import { serveStdio, type Tool } from "./protocol.ts";
import { logTools } from "./log-tools.ts";
import { pairTools } from "./pair-tool.ts";
import { paneTools } from "./pane-tool.ts";
import { readTools } from "./read-tools.ts";
import { pullRerunTools } from "./pull-rerun-tools.ts";
import { pullTools } from "./pull-tools.ts";
import { repoFileTools } from "./repo-file-tool.ts";
import { hostServices, restartTools, type ServiceControl } from "./restart-tool.ts";
import { MCP_SERVER_NAME } from "./tool-names.ts";
import { trackerTools } from "./tracker-tools.ts";

/** A page client for a caller that names none: every call is refused, saying so, and nothing is sent. */
const refuseNoPage = async (): Promise<never> => { throw new Error("this server was given no client of the board's page"); };
const NO_PAGE: BoardClient = { read: refuseNoPage, send: refuseNoPage };

/** A wait of `ms`, for the restart's wait on the board and arm's wait for the merge queue. */
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * Every tool, read tools first (the board's log, a run's pane, a host setting and the doctor among them), then the board's actions with its restart, the tracker's writes, the pull request tools, the ask to the arm bot (A11-506), a repository's file (A11-505) and the pairing code,
 * over `board`, with `now` as the clock. `page` is the client of the board's page, which only `pair_code` calls (A11-480), and last a pull request's checks rerun and a dependency bot asked to rebase (A11-555). `services` are the host's services, which only `restart_board` restarts (A11-504).
 */
export const boardTools = (board: BoardClient, now: () => number = Date.now, page: BoardClient = NO_PAGE, services: ServiceControl = hostServices()): Tool[] =>
  [...readTools({ board, now }), ...logTools({ board, now }), ...paneTools({ board, now }), ...configTools({ board }), ...doctorTools({ board }), ...actionTools({ board }),
    ...restartTools({ board, services, sleep, now }), ...trackerTools({ board }), ...pullTools({ board }), ...armTools({ board, sleep }), ...repoFileTools({ board }), ...pairTools({ board, page, now }), ...pullRerunTools({ board })];

/** `agent-org mcp` itself: the board's tools served on stdin and stdout, unless the arguments, the environment or the board's key refuse the start. */
async function serveFromCommandLine(): Promise<void> {
  refuseUnknownFlags([], { entry: import.meta.url, command: "agent-org mcp" });
  const refusal = startRefusal(process.env);
  if (refusal !== null) exitSaying(refusal);
  const clients = boardClientsOrExit();
  await serveStdio({ input: process.stdin, output: process.stdout, tools: boardTools(clients.board, Date.now, clients.page), info: { name: MCP_SERVER_NAME, version: versionWords() } });
}

/** Why the server will not start in this environment, or null: a ticket run (`AGENT_ORG_TICKET`) acts for a ticket, never as the person whose key this server uses. PURE. */
export function startRefusal(env: Record<string, string | undefined>): string | null {
  const ticket = env.AGENT_ORG_TICKET;
  return ticket === undefined || ticket === "" ? null
    : `refused: agent-org mcp acts with the person's board key, and this is the run of ticket ${ticket} (AGENT_ORG_TICKET is set): a run never drives the board`;
}

/** This machine's board clients, or the exit with the reader's own sentence when they cannot be read. */
function boardClientsOrExit(): BoardClients {
  try {
    return readBoardClients();
  } catch (error) {
    return exitSaying(String((error as Error)?.message ?? error));
  }
}

/** Say `why` on stderr and exit 1: stdout stays the protocol's. */
function exitSaying(why: string): never {
  process.stderr.write(`agent-org mcp: ${why}\n`);
  process.exit(1);
}

/** The version `initialize` answers: the release this runs from, or `checkout` for a checkout, which has no tool folder. */
function versionWords(): string {
  try {
    return runningToolVersion() ?? "checkout";
  } catch {
    return "checkout";
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ? realpathSync(process.argv[1]) : "").href) await serveFromCommandLine();
