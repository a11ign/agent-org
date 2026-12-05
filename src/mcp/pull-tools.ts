// @ts-check
// module: the MCP server's pull request tools (A11-477): pr reads one in full, and close_pr closes one only after salvaging it
//
// EVERY CALL IS THE BOARD'S CODE HOST'S, NEVER A `gh` OF THE SERVER'S. A tool sends to the board's `/api/pulls/` route (`pull-route.ts`), which reads and closes through the enabled code host plugin, as the workers' GitHub App: this server
// runs no program and holds no token. A refusal is the route's own sentence, unchanged.
//
// `pr` IS CONCISE BY DEFAULT: a few lines of at most 2 KB (`cap.ts`), the head, merge state, checks, reviews, comments, files, overlapping pull requests and the body's first lines; `detail: true` answers the whole record as JSON of at most
// 200 KB. `close_pr` NEEDS `confirm: true` (`confirmRefusal`), and the route checks again; the route refuses unless the ticket's Decisions already hold the person's decision to close, and records the carry-over before it closes.
//
// A RUN NEVER REACHES THEM: the server refuses to start under `AGENT_ORG_TICKET`, and the hook refuses this server's tools (`tool-names.ts`) and the two `/api/pulls/` routes.
import type { PullRecord, PullRecordCheck, PullRecordReview } from "../plugins/contracts/code-host-pull-record.ts";
import { actionTool } from "./action-tools.ts";
import { type Args, CONFIRM_SCHEMA, confirmRefusal, DETAIL_SCHEMA, KEY_SCHEMA, keyArg, objectSchema, optionalText, textArg, wantsDetail } from "./args.ts";
import type { BoardClient } from "./board-client.ts";
import { CONCISE_BYTES, detailText, fitLines, oneLine, type TrimmableList } from "./cap.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";

/** What the pull request tools need: the board. */
export type PullToolDeps = Readonly<{ board: BoardClient }>;

/** What the close route answers that the tool reads. */
type Closed = Readonly<{ url: string; key: string; heading: string; branch: string; commits: number; files: number; filesComplete: boolean; successor?: string }>;

const READS_HOST = { readOnlyHint: true, openWorldHint: true } as const;
const CLOSES_PULL = { readOnlyHint: false, destructiveHint: true, openWorldHint: true } as const;

const PULL_SCHEMA = { type: "string", description: "the pull request: its address (https://github.com/owner/repo/pull/5740), owner/repo#5740, or repo#5740 for a repository the board works in" } as const;

/** The conclusions that are a pass. */
const GREEN = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

const short = (sha: string): string => sha.slice(0, 7);
const isPending = (check: PullRecordCheck): boolean => check.status !== "COMPLETED" || check.conclusion === null;
const isRed = (check: PullRecordCheck): boolean => !isPending(check) && !GREEN.has(check.conclusion ?? "");
const names = (checks: readonly PullRecordCheck[]): string => checks.map(({ name }) => name).join(", ");

/** The checks line: how many are green, red (named) and pending, and which required ones are red. PURE. */
function checksLine(checks: readonly PullRecordCheck[]): string {
  const red = checks.filter(isRed);
  const green = checks.filter((check) => !isPending(check) && !isRed(check)).length;
  const requiredRed = red.filter(({ required }) => required);
  return `checks: ${green} green, ${red.length} red${red.length === 0 ? "" : ` (${names(red)})`}, ${checks.filter(isPending).length} pending; required red: ${requiredRed.length === 0 ? "none" : names(requiredRed)}`;
}

/** The reviews line: each reviewer's newest review, oldest reviewer first. PURE. */
function reviewsLine(reviews: readonly PullRecordReview[]): string {
  const newest = new Map<string, string>();
  for (const { author, state } of reviews) {
    newest.delete(author);
    newest.set(author, state);
  }
  return `reviews: ${newest.size === 0 ? "none" : [...newest].map(([author, state]) => `${author} ${state}`).join(", ")}`;
}

/** The concise answer's lines after its head, for `record`. PURE. */
function recordLines(record: PullRecord): string[] {
  const { merge } = record;
  const unresolved = record.inlineComments.filter(({ resolved }) => !resolved).length;
  const body = record.body.split("\n").map((line) => line.trimEnd()).filter((line) => line.trim() !== "").map((line) => oneLine(line));
  return [
    `merge: ${merge.mergeable}, ${merge.mergeState ?? "no merge state"}, review ${merge.reviewDecision ?? "not required"}, ${merge.armed ? "armed" : "not armed"}, ${merge.queued ? "queued" : "not queued"}`,
    checksLine(record.checks),
    reviewsLine(record.reviews),
    `${record.inlineComments.length} inline comments (${unresolved} unresolved)`,
    `${record.files.length} files changed${record.filesComplete ? "" : " (the host listed part of them)"}`,
    ...record.overlapping.map(({ number, title, sharedFiles }) => `overlaps ${record.repository}#${number} "${oneLine(title, 80)}" on ${sharedFiles[0]}${sharedFiles.length > 1 ? `, +${sharedFiles.length - 1}` : ""}`),
    ...(record.overlapComplete ? [] : ["overlaps: the repository's open list was read in part, so one may be missing"]),
    ...(body.length === 0 ? ["body: empty"] : ["body:", ...body]),
  ];
}

/** The concise answer to `pr`: the body's lines last, so a long body is what is cut, with the way to read the rest. PURE. */
export function conciseRecord(record: PullRecord): string {
  const head = `${record.repository}#${record.number} "${oneLine(record.title, 120)}" by ${record.author}, ${record.state}${record.draft ? ", draft" : ""}: ${record.base} ← ${record.branch} at ${short(record.head)}`;
  return fitLines(head, recordLines(record), CONCISE_BYTES);
}

/** The lists `detail: true` may trim to fit, each read oldest first but the overlap, which is newest first. */
const RECORD_LISTS: readonly TrimmableList[] = [
  { path: ["inlineComments"], drop: "front", get: (dropped) => `the ${dropped.length} oldest inline comments are on the pull request's page` },
  { path: ["reviews"], drop: "front", get: (dropped) => `the ${dropped.length} oldest reviews are on the pull request's page` },
  { path: ["checks"], drop: "back", get: (dropped) => `${dropped.length} checks are on the pull request's Checks tab` },
  { path: ["files"], drop: "back", get: (dropped) => `${dropped.length} files are on the pull request's Files tab` },
  { path: ["overlapping"], drop: "back", get: (dropped) => `${dropped.length} older overlapping pull requests are left out` },
];

/** `pr(pull, detail?)`: the pull request read in full through the board's code host. */
async function readPull(deps: PullToolDeps, args: Args): Promise<ToolAnswer> {
  const pull = textArg(args, "pull").trim();
  const record = (await deps.board.read(`/api/pulls/record?pull=${encodeURIComponent(pull)}`)) as PullRecord;
  return { text: wantsDetail(args) ? detailText(record, RECORD_LISTS, "pr without detail: true") : conciseRecord(record) };
}

/** `close_pr(pull, key, successor?, who?, confirm)`: the carry-over recorded in the ticket's Decisions, then the pull request closed with a comment that says where the work went. */
async function closePull(deps: PullToolDeps, args: Args): Promise<ToolAnswer> {
  const pull = textArg(args, "pull").trim();
  const key = keyArg(args);
  const successor = optionalText(args, "successor");
  const who = optionalText(args, "who");
  const unconfirmed = confirmRefusal(args, `closing ${oneLine(pull, 80)}`);
  if (unconfirmed !== null) return unconfirmed;
  const closed = (await deps.board.send("/api/pulls/close", { pull, key, ...(successor === undefined ? {} : { successor }), ...(who === undefined ? {} : { who }), confirm: true })) as Closed;
  const part = closed.filesComplete ? "" : ", the host listed part of the files";
  return { text: `closed ${closed.url}; carry-over (${closed.commits} commits, ${closed.files} files${part}) recorded in ${closed.key}'s Decisions under "${closed.heading}"; branch ${closed.branch} left in place` };
}

/** The pull request tools, over `deps`. */
export function pullTools(deps: PullToolDeps): Tool[] {
  return [
    actionTool({ name: "pr", title: "Pull request", annotations: READS_HOST, inputSchema: objectSchema({ pull: PULL_SCHEMA, detail: DETAIL_SCHEMA }, ["pull"]),
      description: "Read one pull request through the board's code host, as the workers' GitHub identity: its body, reviews, inline comments (and whether each thread is resolved), changed files, checks, merge state, "
        + "and the newest open pull requests of its repository that change the same files. Concise by default; detail: true answers the whole record as JSON." }, (args) => readPull(deps, args)),
    actionTool({ name: "close_pr", title: "Close a pull request", annotations: CLOSES_PULL,
      inputSchema: objectSchema({ pull: PULL_SCHEMA, key: { ...KEY_SCHEMA, description: "the ticket whose Decisions hold the decision to close, and receive the carry-over" },
        successor: { ...PULL_SCHEMA, description: "the pull request the work continues in, named in the closing comment; " + PULL_SCHEMA.description },
        who: { type: "string", description: "the name the carry-over entry is headed with; the tracker's name for the key's person when left out" }, confirm: CONFIRM_SCHEMA }, ["pull", "key", "confirm"]),
      description: "Close a pull request unmerged, salvaging it first, as the workers' GitHub identity. Refused unless the ticket's Decisions already hold a line that names the pull request and says to close it (record one with "
        + "add_decision). Lists the commits and files only its branch has, appends that carry-over to the ticket's Decisions, then closes it with a comment naming where the work went. The branch is left in place. Needs confirm: true." },
    (args) => closePull(deps, args)),
  ];
}
