// @ts-check
// module: a person's pull request reads and closes through the board (A11-477) -- `GET /api/pulls/record?pull=<ref>` and `POST /api/pulls/close`
//
// THE BOARD'S CODE HOST, NEVER A `gh` OF ITS OWN. `agent-org mcp`'s `pr` and `close_pr` send here, and each route reads and closes through the enabled code host plugin (`CodeHost`, contract 4.4), whose `gh` runs through the host's
// wrapper as the workers' GitHub App: every call is the workers' identity, never a person's login. The ticket is read and written through the enabled tracker's source.
//
// A CLOSE IS SALVAGED FIRST, AND ONLY A DECIDED ONE IS MADE. In this order, each step stopping everything after it when it fails: `confirm: true`; the ticket read; a line of its Decisions that names the pull request and says to close it
// (`pull-close-decision.ts`); the pull request read, and open; what only its branch holds read (`readOpenWork`); that carry-over written into the ticket's Decisions (`recordDecision`, under its lock); and only then the close, with a comment
// that names where the work went. The branch is never deleted: `closePull` changes the pull request's state and posts the comment, nothing else.
//
// BOTH LIVE UNDER `/api/pulls/`, AND THE TICKET HOOK REFUSES THESE TWO PATHS, AND `arm`'s (`pull-arm-route.ts`), `rerun`'s and `rebase`'s (`pull-rerun-route.ts`), TO EVERY RUN (`BOARD_PULL_ROUTE_REFUSAL`): runs never close, arm, rerun or rebase a pull request this way.
import type { ClosedWork, CodeHost } from "../plugins/contracts/code-host.ts";
import { firstLine, recordDecision } from "./decision-route.ts";
import { ANSWER_CHARS } from "./pool-answer.ts";
import { closeDecisionOf, type ClosingPull } from "./pull-close-decision.ts";
import type { TicketSource } from "./source.ts";
import { commonRefusal, whoOf } from "./tracker-write-route.ts";

/** What the routes read and write through: the tracker's source, the board's clock, its code host, and the repositories (`owner/name`) a bare `repo#n` is resolved against. */
export type PullRouteDeps = Readonly<{ source: TicketSource; now: () => number; codeHost: CodeHost; repositories: () => Promise<readonly string[]> }>;

type Body = Readonly<Record<string, unknown>>;
type Answer = [number, unknown];

/** A pull request a reference names: its address, repository and number, and `owner/repo#n`, the way an answer names it. */
export type PullRef = ClosingPull & Readonly<{ short: string }>;

const TICKET_KEY = /^[A-Za-z0-9_-]+$/;
const ADDRESS = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/?$/;
const OWNER_REPO = /^([\w.-]+)\/([\w.-]+)#(\d+)$/;
const REPO_ONLY = /^([\w.-]+)#(\d+)$/;
const FORMS = "a pull request's address (https://github.com/owner/repo/pull/5740), owner/repo#5740, or repo#5740";

/** The most characters of the decision line a close's comment quotes, and of a commit's subject in a carry-over. */
const QUOTED_CHARS = 300;
const SUBJECT_CHARS = 120;

const refuse = (status: number, error: string): Answer => [status, { error }];

/** The pull request `owner/repository#number`. PURE. */
const refOf = (repository: string, number: string): PullRef =>
  ({ url: `https://github.com/${repository}/pull/${Number(number)}`, repository, number: Number(number), short: `${repository}#${Number(number)}` });

/** The first `shown` of `items` joined by `separator`, with `and k more` for the rest. PURE. */
const listed = (items: readonly string[], shown: number, separator: string): string =>
  [...items.slice(0, shown), ...(shown < items.length ? [`and ${items.length - shown} more`] : [])].join(separator);

const short = (sha: string): string => sha.slice(0, 7);
const subjectOf = (subject: string): string => (subject.length > SUBJECT_CHARS ? `${subject.slice(0, SUBJECT_CHARS - 1)}…` : subject);

/**
 * The pull request routes: `GET /api/pulls/record?pull=<ref>` reads one in full, and `POST /api/pulls/close` closes one after salvaging it. Undefined for any other request. A malformed request, a missing `confirm: true` or a code host or tracker
 * without the operation is a 400, a ticket the tracker does not have a 404, no decision to close or a pull request that is not open a 409 (and a ticket whose Decisions another write holds), a close the code host refuses a 502 with its own
 * sentence, and a read that could not be made a 503.
 */
export async function pullRoute(deps: PullRouteDeps, method: string, path: string, body: Body, query: URLSearchParams): Promise<Answer | undefined> {
  if (method === "GET" && path === "/api/pulls/record") return readRecord(deps, query);
  if (method === "POST" && path === "/api/pulls/close") return closeSalvaged(deps, body);
  return undefined;
}

/** `POST /api/pulls/close` with `{ pull, key, successor?, who?, confirm }`: the decision found, the carry-over recorded, then the pull request closed with its comment. */
async function closeSalvaged(deps: PullRouteDeps, body: Body): Promise<Answer> {
  const refusal = closeRequestRefusal(deps, body);
  if (refusal !== null) return refuse(400, refusal);
  const key = body.key as string;
  const named = await resolved(deps, body.pull);
  if ("error" in named) return refuse(400, named.error);
  const next = body.successor === undefined ? null : await resolved(deps, body.successor);
  if (next !== null && "error" in next) return refuse(400, `successor: ${next.error}`);
  const { pull } = named;
  const ticket = await descriptionOf(deps.source, key);
  if (Array.isArray(ticket)) return ticket;
  const decision = closeDecisionOf(ticket.description, pull);
  if (decision === null) {
    return refuse(409, `${key}'s Decisions record no decision to close ${pull.short}: record one first, for example with add_decision "Close ${pull.short}: superseded by …", then call close_pr again`);
  }
  const held = await openWorkOf(deps.codeHost, pull);
  if (Array.isArray(held)) return held;
  const { work } = held;
  const [status, written] = await recordDecision(deps, key, { text: carryOverText(work, pull), ...whoOf(body) });
  if (status !== 200) return [status, written];
  const { heading } = written as { heading: string };
  const successor = next === null ? null : next.pull;
  try {
    await deps.codeHost.closePull!(pull.url, closeComment({ key, decision, heading, work, successor }));
  } catch (err) {
    return refuse(502, `the carry-over was recorded in ${key}'s Decisions under "${heading}", but the code host did not close ${pull.short}: ${firstLine(err)}`);
  }
  return [200, { url: pull.url, key, heading, branch: work.branch, commits: work.commits.length, files: work.files.length, filesComplete: work.filesComplete, ...(successor === null ? {} : { successor: successor.url }) }];
}

/** The pull request `ref` names, against the board's repositories, read only when the reference is a bare `repo#n`. */
export async function resolved(deps: PullRouteDeps, ref: unknown): Promise<ReturnType<typeof pullRefOf>> {
  const bare = typeof ref === "string" && REPO_ONLY.test(ref.trim());
  return pullRefOf(ref, bare ? await deps.repositories() : []);
}

/**
 * The pull request `ref` names, given `repositories` to resolve a bare `repo#n` against by the name after the slash (in any case), or why it names none: a form that is none of the three, or a bare name that matches no repository or more
 * than one, which lists the candidates rather than guess. PURE.
 */
export function pullRefOf(ref: unknown, repositories: readonly string[]): Readonly<{ pull: PullRef }> | Readonly<{ error: string }> {
  const text = typeof ref === "string" ? ref.trim() : "";
  const address = ADDRESS.exec(text) ?? OWNER_REPO.exec(text);
  if (address !== null) return { pull: refOf(`${address[1]}/${address[2]}`, address[3]) };
  const bare = REPO_ONLY.exec(text);
  if (bare === null) return { error: `pull must be ${FORMS}, not ${JSON.stringify(text.slice(0, 80))}` };
  const matches = repositories.filter((repository) => repository.slice(repository.indexOf("/") + 1).toLowerCase() === bare[1].toLowerCase());
  if (matches.length === 1) return { pull: refOf(matches[0], bare[2]) };
  const known = repositories.length === 0 ? "the board names no repositories" : `the board's repositories are ${repositories.join(", ")}`;
  return { error: matches.length === 0 ? `no repository of the board is named ${bare[1]} (${known}): name it as owner/repo#${bare[2]}`
    : `${bare[1]} names ${matches.length} of the board's repositories (${matches.join(", ")}): name it as owner/repo#${bare[2]}` };
}

/**
 * The carry-over recorded in the ticket's Decisions before the close: the commits and files only the branch has, with the compare link by SHA, which outlives the branch and holds every item. Within {@link ANSWER_CHARS}: lists that do not
 * fit are cut by whole items, files first, then commits, each cut saying `and k more`. PURE.
 */
export function carryOverText(work: ClosedWork, pull: PullRef): string {
  const shown = { commits: work.commits.length, files: work.files.length };
  let text = carryOverWith(work, pull, shown);
  while (text.length > ANSWER_CHARS && (shown.files > 0 || shown.commits > 0)) {
    if (shown.files > 0) shown.files -= 1;
    else shown.commits -= 1;
    text = carryOverWith(work, pull, shown);
  }
  return text;
}

/** The carry-over with the first `commits` commits and `files` files listed. PURE. */
function carryOverWith(work: ClosedWork, pull: PullRef, shown: Readonly<{ commits: number; files: number }>): string {
  const opening = `Closing ${pull.url} unmerged.`;
  const compare = `Compare: https://github.com/${pull.repository}/compare/${work.base}...${work.head}.`;
  if (work.commits.length === 0) return `${opening} Carry-over: none, every commit is on \`${work.base}\`. The branch \`${work.branch}\` is left in place.`;
  const commits = listed(work.commits.map(({ sha, subject }) => `${short(sha)} ${subjectOf(subject)}`), shown.commits, "; ");
  const part = work.filesComplete ? "" : " (the host listed part of the files)";
  return `${opening} Carry-over, the work only its branch \`${work.branch}\` has over \`${work.base}\` at ${short(work.head)}: ${work.commits.length} commits (${commits}) changing ${work.files.length} files (${listed(work.files, shown.files, ", ")})${part}. ${compare} The branch is left in place.`;
}

/** The comment the pull request is closed with: the decision it was closed by, where its work went, and that its branch is left. PURE. */
export function closeComment(said: Readonly<{ key: string; decision: string; heading: string; work: ClosedWork; successor: PullRef | null }>): string {
  const { key, decision, heading, work, successor } = said;
  const continues = successor === null ? "" : `, and continues in ${successor.url}`;
  return `Closed unmerged by agent-org, as decided in ${key}: "${quotedDecision(decision)}". The work only this branch held (${work.commits.length} commits, ${work.files.length} files) is carried over in ${key}'s Decisions under "${heading}"${continues}. `
    + `The branch \`${work.branch}\` is left in place.`;
}

/** The decision line as a comment quotes it: its bullet and label dropped, one line, at most {@link QUOTED_CHARS} characters. PURE. */
function quotedDecision(line: string): string {
  const said = line.replace(/^[*-]\s+(?:\*\*Decision:\*\*\s*)?/, "").trim();
  return said.length > QUOTED_CHARS ? `${said.slice(0, QUOTED_CHARS - 1)}…` : said;
}

/** Why a close request is refused before anything is read: `confirm`, `who`, the key, and the operations the code host and tracker must have. Null when none. */
function closeRequestRefusal(deps: PullRouteDeps, body: Body): string | null {
  const refusal = commonRefusal(body, "closing a pull request");
  if (refusal !== null) return refusal;
  if (typeof body.key !== "string" || !TICKET_KEY.test(body.key)) return "key must be the ticket's key, such as A11-477, whose Decisions hold the decision to close";
  const missing = [deps.codeHost.readPullRecord === undefined ? "readPullRecord" : null, deps.codeHost.readOpenWork === undefined ? "readOpenWork" : null, deps.codeHost.closePull === undefined ? "closePull" : null]
    .filter((name): name is string => name !== null);
  if (missing.length > 0) return `this instance's code host cannot ${missing.join(", ")} (code host contract 4.4): nothing was recorded or closed`;
  if (deps.source.updateTicketText === undefined) return "this instance's tracker cannot edit a ticket's text, so the carry-over cannot be recorded: nothing was closed";
  return null;
}

/** The ticket's description, or the refusal, which ends with `then`: 404 for a ticket the tracker lacks, 503 for a tracker that cannot be read. */
export async function descriptionOf(source: TicketSource, key: string, then = "nothing was closed"): Promise<Readonly<{ description: string }> | Answer> {
  try {
    const ticket = await source.read(key);
    return ticket === null ? refuse(404, `the tracker has no ticket ${key}: ${then}`) : { description: ticket.description ?? "" };
  } catch (err) {
    return refuse(503, `could not read ${key} from the tracker (${firstLine(err)}): ${then}`);
  }
}

/** What only the open pull request's branch holds, or the refusal: 409 for one that is not open, 503 for either read the host could not make. Nothing is written. */
async function openWorkOf(codeHost: CodeHost, pull: PullRef): Promise<Readonly<{ work: ClosedWork }> | Answer> {
  const record = await codeHost.readPullRecord!(pull.url);
  if (record === null) return refuse(503, `could not read ${pull.short} from the code host: nothing was recorded or closed`);
  if (record.state !== "open") return refuse(409, `${pull.short} is already ${record.state}: nothing was recorded or closed`);
  const work = await codeHost.readOpenWork!(pull.url);
  return work === null ? refuse(503, `could not list what ${pull.short} holds: nothing was recorded or closed`) : { work };
}

/** `GET /api/pulls/record?pull=<ref>`: the pull request read in full. */
async function readRecord(deps: PullRouteDeps, query: URLSearchParams): Promise<Answer> {
  const named = await resolved(deps, query.get("pull"));
  if ("error" in named) return refuse(400, named.error);
  const { codeHost } = deps;
  if (codeHost.readPullRecord === undefined) return refuse(400, "this instance's code host cannot read a pull request in full (its plugin does not implement readPullRecord, code host contract 4.4)");
  const record = await codeHost.readPullRecord(named.pull.url);
  return record === null ? refuse(503, `could not read ${named.pull.short} from the code host: it may not exist, or the host did not answer`) : [200, record];
}
