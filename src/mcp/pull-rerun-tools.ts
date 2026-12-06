// @ts-check
/**
 * module: the MCP server's two pull request writes the operator run (A11-555) also makes: rerun_checks reruns a pull request's failed required checks, and ask_rebase asks a dependency bot to rebase its own pull request
 *
 * EVERY CALL IS THE BOARD'S CODE HOST'S, NEVER A `gh` OF THE SERVER'S. A tool sends to the board's `/api/pulls/rerun` or `/api/pulls/rebase` route (`pull-rerun-route.ts`), which acts through the enabled code host plugin as the workers'
 * GitHub App: this server runs no program and holds no token. A refusal is the route's own sentence, unchanged: a closed pull request, no failed required check, a run still going at the head (a rerun would cancel it), or an author
 * that is no dependency bot.
 *
 * A RUN NEVER REACHES THEM: the server refuses to start under `AGENT_ORG_TICKET`, and the hook refuses this server's tools (`tool-names.ts`) and the `/api/pulls/` routes.
 */
import { actionTool } from "./action-tools.ts";
import { type Args, objectSchema, textArg } from "./args.ts";
import type { BoardClient } from "./board-client.ts";
import { oneLine } from "./cap.ts";
import { PULL_SCHEMA } from "./pull-tools.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";
import type { Rebase, Rerun } from "../ticket-mode/pull-rerun-route.ts";

/** What these tools need: the board. */
export type PullRerunToolDeps = Readonly<{ board: BoardClient }>;

/** The writes reach the code host, which is outside the board, and change nothing that cannot be done again. */
const WRITES_HOST = { readOnlyHint: false, destructiveHint: false, openWorldHint: true } as const;

/** The pull request rerun and rebase tools, over `deps`. */
export function pullRerunTools(deps: PullRerunToolDeps): Tool[] {
  return [
    actionTool({ name: "rerun_checks", title: "Rerun a pull request's failed checks", annotations: WRITES_HOST, inputSchema: objectSchema({ pull: PULL_SCHEMA }, ["pull"]),
      description: "Rerun the failed required checks of an open pull request's head through the board's code host, as the workers' GitHub identity: each failed run once. Refused, rerunning nothing, for a pull request that is not open, "
        + "one with no failed required check that names a run, and one whose failing checks' workflow still has a run going at the head (a rerun would cancel it)." }, (args) => rerunChecks(deps, args)),
    actionTool({ name: "ask_rebase", title: "Ask a dependency bot to rebase", annotations: WRITES_HOST, inputSchema: objectSchema({ pull: PULL_SCHEMA }, ["pull"]),
      description: "Ask Dependabot (or Renovate) to rebase its own open pull request, by commenting `@dependabot rebase` as the workers' GitHub identity: use it after the fix its pull request waited for has merged. "
        + "Refused, commenting nothing, unless the pull request is open and a dependency bot opened it." }, (args) => askRebase(deps, args)),
  ];
}

/** `rerun_checks(pull)`: the failed required checks of the pull request in `args` rerun through the board in `deps`. */
async function rerunChecks(deps: PullRerunToolDeps, args: Args): Promise<ToolAnswer> {
  const pull = textArg(args, "pull").trim();
  const rerun = (await deps.board.send("/api/pulls/rerun", { pull })) as Rerun;
  return { text: `reran ${rerun.checks.length === 1 ? "the failed check" : "the failed checks"} ${oneLine(rerun.checks.join(", "), 200)} of ${rerun.url} at ${rerun.head.slice(0, 7)}` };
}

/** `ask_rebase(pull)`: the comment that asks the bot to rebase the pull request in `args`, posted through the board in `deps`. */
async function askRebase(deps: PullRerunToolDeps, args: Args): Promise<ToolAnswer> {
  const pull = textArg(args, "pull").trim();
  const asked = (await deps.board.send("/api/pulls/rebase", { pull })) as Rebase;
  return { text: `asked ${asked.bot} to rebase ${asked.url}: commented "${asked.comment}"` };
}
