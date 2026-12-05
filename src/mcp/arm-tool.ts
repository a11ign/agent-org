// @ts-check
/**
 * The MCP server's `arm` (A11-506): asks the arm bot to arm an approved, green pull request, and waits a bounded time to see it reach the merge queue.
 *
 * THE BOARD'S ROUTE DECIDES AND ASKS (`pull-arm-route.ts`): it checks the pull request is open, approved at its head or at an equal patch, green on its required checks and unheld, records the person's decision in the ticket's
 * Decisions, and only then asks the arm bot (`auto-arm.yml`), which arms it with auto-merge or merges a stacked one with the stack merge. This tool never merges and never arms by itself. A refusal is the route's own sentence, unchanged.
 *
 * THE WAIT IS HERE, NOT IN THE ROUTE, so the board never holds a request for it: after the ask, the pull request is read through `GET /api/pulls/record` every {@link POLL_EVERY_MS}, at most {@link POLLS} times, until it is in the
 * merge queue or merged. The answer says which it reached, or that it is armed and waits for its checks there, or that it is neither yet and how to look later.
 *
 * A RUN NEVER REACHES IT: the server refuses to start under `AGENT_ORG_TICKET`, the hook refuses every tool of the `agent-org` server, and the route's path.
 */
import type { PullRecord } from "../plugins/contracts/code-host-pull-record.ts";
import type { AlreadyArmed, Armed } from "../ticket-mode/pull-arm-route.ts";
import { actionTool } from "./action-tools.ts";
import { type Args, CONFIRM_SCHEMA, confirmRefusal, KEY_SCHEMA, keyArg, objectSchema, optionalText, textArg } from "./args.ts";
import type { BoardClient } from "./board-client.ts";
import { oneLine } from "./cap.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";
import { PULL_SCHEMA } from "./pull-tools.ts";

/** What `arm` needs: the board, and a wait between its reads of the pull request. */
export type ArmToolDeps = Readonly<{ board: BoardClient; sleep: (ms: number) => Promise<void> }>;

/** How often the pull request is read after the ask, and how many times at most: 90 s in all. */
export const POLL_EVERY_MS = 10_000;
export const POLLS = 9;

/** Where the pull request stood at the last read after the ask. */
type Reached = "queued" | "merged" | "armed" | "neither";

const ASKS_ARM_BOT = { readOnlyHint: false, destructiveHint: false, openWorldHint: true } as const;

const REACHED: Readonly<Record<Reached, string>> = {
  queued: "in the merge queue",
  merged: "merged",
  armed: "armed: auto-merge is on, and it joins the merge queue once its required checks are green there",
  neither: `not yet armed or queued after ${(POLL_EVERY_MS * POLLS) / 1000} s: the arm bot's run may still be going; read it with pr, or the repository's auto-arm runs`,
};

const ALREADY: Readonly<Record<AlreadyArmed["already"], string>> = { queued: "already in the merge queue", merged: "already merged", armed: "already armed with auto-merge" };

/** The arm tool, over `deps`. */
export function armTools(deps: ArmToolDeps): Tool[] {
  return [
    actionTool({ name: "arm", title: "Arm a pull request", annotations: ASKS_ARM_BOT,
      inputSchema: objectSchema({ pull: PULL_SCHEMA, key: { ...KEY_SCHEMA, description: "the ticket whose Decisions receive the decision to arm" },
        who: { type: "string", description: "the name the decision is headed with; the tracker's name for the key's person when left out" }, confirm: CONFIRM_SCHEMA }, ["pull", "key", "confirm"]),
      description: "Ask the arm bot (the repository's auto-arm workflow) to arm an approved, green pull request that sits out of the merge queue: auto-merge for a plain one, the stack merge for a stacked one. "
        + "Refused, naming every unmet condition, unless it is open, into the default branch, approved at its head or at an equal patch, green on its required checks and carries no hold: label. "
        + "Records the decision in the ticket's Decisions first, then waits up to 90 s and says whether it reached the merge queue. Never merges and never bypasses review. Needs confirm: true." },
    (args) => armPull(deps, args)),
  ];
}

/** `arm(pull, key, who?, confirm)` with `args`, over `deps`: the route asked, then, unless there was nothing to do, the pull request watched for the merge queue. */
async function armPull(deps: ArmToolDeps, args: Args): Promise<ToolAnswer> {
  const pull = textArg(args, "pull").trim();
  const key = keyArg(args);
  const who = optionalText(args, "who");
  const unconfirmed = confirmRefusal(args, `arming ${oneLine(pull, 80)}`);
  if (unconfirmed !== null) return unconfirmed;
  const answer = (await deps.board.send("/api/pulls/arm", { pull, key, ...(who === undefined ? {} : { who }), confirm: true })) as Armed | AlreadyArmed;
  if ("already" in answer) return { text: `${answer.url} is ${ALREADY[answer.already]}: nothing was recorded or asked` };
  return { text: armedText(answer, await reachedAfterAsk(deps, answer.url)) };
}

/** The one line `arm` answers for the dispatched `armed`, given where the pull request `reached`. PURE. */
function armedText(armed: Armed, reached: Reached): string {
  const how = armed.stacked ? "merge it with the stack merge (it is stacked)" : "arm it with auto-merge";
  const approved = armed.approval === "head" ? "at its head" : "at an equal patch";
  return `${armed.url} at ${armed.head.slice(0, 7)}, approved ${approved}: ${REACHED[reached]}. The arm bot was asked to ${how}; the decision is recorded in ${armed.key}'s Decisions under "${armed.heading}"`;
}

/**
 * Where the pull request at `url` stood after the ask, read through `deps`' board every {@link POLL_EVERY_MS} (waiting with `deps`' sleep), at most {@link POLLS} times, stopping once it is queued or merged. A read the board refuses
 * counts as neither, and the next is made.
 */
async function reachedAfterAsk(deps: ArmToolDeps, url: string): Promise<Reached> {
  let reached: Reached = "neither";
  for (let read = 0; read < POLLS && reached !== "queued" && reached !== "merged"; read += 1) {
    await deps.sleep(POLL_EVERY_MS);
    reached = await reachedNow(deps.board, url);
  }
  return reached;
}

/** Where the pull request at `url` stands now, by one read of its record from `board`; neither when the read is refused. */
async function reachedNow(board: BoardClient, url: string): Promise<Reached> {
  try {
    return reachedOf((await board.read(`/api/pulls/record?pull=${encodeURIComponent(url)}`)) as PullRecord);
  } catch {
    return "neither";
  }
}

/** Where the pull request `record` reads stands: queued, merged, armed, or neither. PURE. */
function reachedOf(record: PullRecord): Reached {
  if (record.merge.queued) return "queued";
  if (record.state === "merged") return "merged";
  return record.merge.armed ? "armed" : "neither";
}
