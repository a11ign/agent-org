// @ts-check
// module: Linear as a ticket source -- GraphQL over an injected `fetch`, with a personal API key (the Linear plugin's, moved out of core by A11-159)
//
// A PERSONAL KEY, NOT AN APP. A Linear agent app is installed by a workspace admin, which a person on a work account cannot do, so ticket mode reads
// as the person: their key, and by default the open tickets they can see, which the Pick view filters to their own (`tickets.pick` can narrow the list
// to a team or a project). It writes only what the board hands the tracker, each on a planning run's or a verified outcome's behalf or a person's: the
// plan's files, attached to the ticket, the ticket's move to the planner's state, a batch's order as "blocks" relations, once a run's pull request
// merged without closing its ticket or a worker verified its `done` (A11-91), the ticket's move to its completed state with a comment (A11-92), and,
// once a person applies a worker's proposed edit, the ticket's title and description (A11-91), and, as a run starts, a comment that names the instance holding the ticket
// (A11-168, ADR A11-168-0001). Workers write nothing, and a new-ticket run files its own
// ticket through its own tracker tools (A11-135), not through this module. Linear's
// own GitHub integration links each pull request, because the worker's branch is the ticket's `branchName`.
//
// THE KEY NEVER LEAVES THIS MODULE. It is read once, from the macOS Keychain or a file the host file names, and sent only to api.linear.app and uploads.linear.app.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import type { ServiceCall } from "../../src/plugins/manifest.ts";
import type { PickScope } from "../../src/ticket-mode/settings.ts";
import { upkeepOf } from "./archive.ts";
import { callLog, describeCounts, type CallLog } from "./call-log.ts";
import { type LinearCalls, trackerWritesOf } from "./tracker-writes.ts";
import type { Assignee, AutomaticCompletionUndo, Blocker, People, ScopePage, Keywords, PullState, StateMove, Ticket, TicketLabel, TicketSource, TicketText, TrackerProject, TicketComment, TicketComments, SearchOptions } from "../../src/plugins/contracts/tracker.ts";

export const LINEAR_API = "https://api.linear.app/graphql";
/**
 * The words Linear's GitHub integration reads in a pull request's body: `Closes` completes its ticket on merge, `Refs` only links it. Linear reads any of `closingWords` followed by a key ANYWHERE in the
 * body, a code span or a quoted example included, and completes the ticket on merge whatever else the body says (A11-178): its documented magic words are close, fix, resolve, complete and implement,
 * each with its -s, -d or -ed, and -ing forms.
 */
const KEYWORDS: Keywords = Object.freeze({
  closing: "Closes", nonClosing: "Refs",
  closingWords: Object.freeze([
    "close", "closes", "closed", "closing", "fix", "fixes", "fixed", "fixing", "resolve", "resolves", "resolved", "resolving",
    "complete", "completes", "completed", "completing", "implement", "implements", "implemented", "implementing",
  ]),
});
/** Linear stores uploads here, and only a request carrying the key may read one. */
const UPLOADS = /https:\/\/uploads\.linear\.app\/[^\s)"'<>]+/g;
const UPLOAD_ORIGIN = "https://uploads.linear.app/";
/** A tracker key, split into its team and number. */
const TICKET_KEY = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/;
const PAGE = 100;

/** Keys read in one batched request: each is an aliased query, and a long query text is one Linear may refuse. */
const STATE_BATCH = 25;
/** A ticket's attachments: Linear's first page of 50, read the same way for the board's list and for a worker's download. */
const ATTACHMENTS = "attachments(first: 50) { nodes { url title } }";
/**
 * A ticket's open sub-issues, by key: Linear's first page of 50, filtered by state type as the Pick list is, so a sub-issue finished, canceled or
 * a duplicate does not count and an epic whose parts are all done reads as an ordinary ticket. Read with the list, in the same request.
 */
const OPEN_CHILDREN = 'children(first: 50, filter: { state: { type: { nin: ["completed", "canceled", "duplicate"] } } }) { nodes { identifier } }';
/**
 * A ticket's labels, each with the label group above it (Linear's parent label), so the Pick view can make a filter row of each group: Linear's
 * first page of 50, which no ticket comes near. Read with the list, in the same request. Only a group's name is read, as only its name is shown.
 */
const LABELS = "labels(first: 50) { nodes { name parent { name } } }";
const ISSUE_FIELDS = `identifier title description updatedAt url branchName priority state { name position type } team { key } project { name summary: description } assignee { id name } parent { identifier } ${OPEN_CHILDREN} ${ATTACHMENTS} ${LABELS}`;
/** The words a claim comment starts with: `agent-org: claimed by <claimant>` (A11-168). The tracker is asked only for comments that start with them. */
const CLAIM_PREFIX = "agent-org: claimed by ";
/** A ticket's claim comments with their times: Linear's first page of 50, which a ticket comes nowhere near, since a claim is written only when the claimant changes. */
const CLAIMS = `comments(first: 50, filter: { body: { startsWith: ${JSON.stringify(CLAIM_PREFIX)} } }) { nodes { body createdAt } }`;
/** A file name that is safe as it stands: no folder, and an extension. A plan's attachment title is one. */
const FILE_NAME = /^[\w.-]+\.\w{1,8}$/;

type Fetch = typeof fetch;

type IssueNode = {
  identifier: string; title: string; description: string | null; updatedAt: string; createdAt?: string; url: string; branchName: string; priority: number;
  state: { name: string; position: number; type: string }; team: { key: string }; project: { name: string; summary: string | null } | null; assignee: Assignee | null; parent: { identifier: string } | null;
  /** Absent from an answer to a query that did not ask for it: such a ticket is read as having none. */
  children?: { nodes: { identifier: string }[] };
  /** Absent from an answer to a query that did not ask for them: such a ticket is read as having none. */
  labels?: { nodes: { name: string; parent: { name: string } | null }[] };
} & Attachments;

type Attachments = { attachments?: { nodes: { url: string; title: string }[] } };

/**
 * The attachments that are uploads, as Linear lists them beside a ticket's description; a link to elsewhere, such as a pull request, is left out.
 * Anchored at the upload origin, because every download carries the key: a link that only mentions an upload goes somewhere else. PURE.
 */
const uploadsIn = (node: Attachments): { url: string; title: string }[] => (node.attachments?.nodes ?? []).filter(({ url }) => url.startsWith(UPLOAD_ORIGIN));

/** A ticket's links, as read for the state of its pull requests. Linear's GitHub integration keeps each one's state in its metadata. */
type Attached = { attachments: { nodes: { url: string; sourceType: string; title?: string | null; metadata: { status?: string } | null }[] } };
const ATTACHED_PULLS = "attachments { nodes { url sourceType title metadata } }";

/** What attaching a plan reads of its ticket: its id, its state's type, its team's states, and the files already attached. */
type Planning = Stateful & Attachments;
/** What moving a ticket's state reads of it: its id, its state's type and name, and the states its team has, with each one's type and position. */
type Stateful = { id: string; state: { type: string; name: string }; team: { states: { nodes: { id: string; name: string; type: string; position: number }[] } } };
const STATEFUL = "id state { type name } team { states { nodes { id name type position } } }";
/** The state types a ticket is finished in: a ticket of one is left alone when a run's pull request merges. */
const FINISHED_TYPES = new Set(["completed", "canceled", "duplicate"]);
/** Linear's answer to a request to upload a file: where to PUT it, with which headers, and the address it is then read from. */
type Upload = { fileUpload: { success: boolean; uploadFile: { uploadUrl: string; assetUrl: string; headers: { key: string; value: string }[] } | null } };

/** The state types a plan moves a ticket on from: new work only, never work already planned or started back. */
const BEFORE_PLANNING = new Set(["backlog", "triage"]);
/** The state types a worker starting moves a ticket on from: any work not yet started, a planned ticket included. */
const BEFORE_WORK = new Set([...BEFORE_PLANNING, "unstarted"]);

/** One page of a list of tickets, as Linear answers it. */
type Connection = { nodes: IssueNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };

/** How the Pick view's list is read: the query, its variables beside the page cursor `after`, and where the page sits in the answer. */
export type PickQuery = Readonly<{ text: string; variables: Readonly<Record<string, string>>; page: (data: unknown) => Connection }>;

/** The state filter every list shares: no ticket finished, canceled, or a duplicate, which Linear types on its own. */
const OPEN = 'state: { type: { nin: ["completed", "canceled", "duplicate"] } }';

/** Pages of the people read, which carry only the assignee, so a page can be large. */
const PEOPLE_PAGE = 250;

/**
 * The seams every call to Linear goes through: the key, which goes only to Linear, the `fetch` that sends it (the board gives one that opens a connection for each call, so none can be stale: A11-359), the
 * board's outside client (`outside`), which times, retries, holds off and counts each call (A11-436), the log of attempts kept for doctor, and where a failed attempt is said.
 */
type Client = Readonly<{ key: string; request: Fetch; outside: ServiceCall; calls: CallLog; log: (line: string) => void }>;

/** An error that carries the HTTP `status` the server answered with, as data, so the board tries a 5xx again without reading the message (tracker contract 1.7). */
const answered = (message: string, status: number): Error => Object.assign(new Error(message), { status });

/**
 * A call made once, with nothing to time, retry or class it: what a source made without the board's client does (onboard's key check, which has its own time, and a process that is not the board). The attempt
 * is still told, so the log doctor reads counts it: a throw as a failed attempt, an answer as a good one.
 */
const once: ServiceCall = async (attempt, options = {}) => {
  try {
    const value = await attempt(new AbortController().signal);
    return reportAnswered(value, options.onAttempt);
  } catch (err) {
    options.onAttempt?.({ failed: true, failure: err, kind: null, threw: true, retryInMs: null });
    throw err;
  }
};

/** Reports to `onAttempt` that an attempt answered, and passes its `value` on. */
function reportAnswered<T>(value: T, onAttempt: NonNullable<Parameters<ServiceCall>[1]>["onAttempt"]): T {
  onAttempt?.({ failed: false, failure: null, kind: null, threw: false, retryInMs: null });
  return value;
}

/** The reason an attempt that did not answer failed, such as `ECONNRESET`: the code `fetch failed` carries in its cause, the status Linear answered with, or the error's own message. */
const reasonOf = (err: unknown): string => {
  const code = ((err as { cause?: { code?: unknown } } | null)?.cause)?.code;
  return typeof code === "string" ? code : String((err as Error)?.message ?? err);
};

/**
 * Send one call to Linear through the board's outside client (A11-436), which owns when it is tried again: a call that fails to reach Linear, runs past its time, or is answered with a 429 or a 5xx is tried again
 * on a new connection, and a refusal (a 4xx, an error in a 200) is not. A mutation is tried again too: the board's mutations are each made safe to repeat by the caller that makes them (a state set twice is the
 * same state; a comment that was applied before its answer was lost may be posted twice, which is the lesser harm against a result or an After-merge comment that is never posted). Every attempt is counted
 * in the call log doctor reads (but an error thrown before Linear was asked), and a failed one that is tried again is logged with the rate (A11-359); the board's own figure counts the call once, in the client (A11-345).
 */
const send = (client: Client, url: string, init: RequestInit): Promise<Response> => client.outside((signal) => client.request(url, { ...init, signal }), {
  statusOf: (response) => response.status,
  release: (response) => response.arrayBuffer(),
  onAttempt: ({ failed, failure, kind, threw, retryInMs }) => {
    // An error of this process's own (a bad body, a programming error) is not a call that Linear failed: it is thrown on, and doctor's rate does not count it (A11-359).
    if (threw && kind === "refused") return;
    const counts = client.calls.record(failed);
    if (retryInMs !== null) client.log(`Linear: a call failed (${reasonOf(failure)}), trying again on a new connection in ${retryInMs} ms; ${describeCounts(counts)}`);
  },
});

/** A GraphQL call: `text` and its `variables` posted to Linear with the key. */
const post = (client: Client, text: string, variables: Record<string, unknown>): Promise<Response> => send(client, LINEAR_API, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: client.key },
  body: JSON.stringify({ query: text, variables }),
});

/** A move Linear's history records: when, the states it left and entered, and who made it. A person is its `actor`; an integration is its `botActor`, with no person. */
export type HistoryMove = {
  createdAt: string; toState: { id: string } | null; fromState: { id: string; name: string } | null; actor: { id: string } | null; botActor: { name: string | null } | null;
};
/** What undoing a completion reads of its ticket: its id, the state it is in, its team's states, and the newest of its history. */
type Completed = { id: string; state: { id: string; type: string; name: string }; team: { states: { nodes: { id: string; name: string; type: string }[] } }; history: { nodes: HistoryMove[] } };
const COMPLETED = "id state { id type name } team { states { nodes { id name type } } } history(first: 100) { nodes { createdAt toState { id } fromState { id name } actor { id } botActor { name } } }";

type Claims = { comments: { nodes: { body: string; createdAt: string }[] } };

/** A page of a ticket's comments, each with whoever wrote it: a person of the workspace, a person outside it whose comment an integration synced, or the integration itself. */
const COMMENT_FIELDS = "nodes { body createdAt user { name } externalUser { name } botActor { name } } pageInfo { hasNextPage endCursor }";
/** The most pages of comments read for one ticket: a thread past them is answered as incomplete, and the brief says so. */
const COMMENT_PAGES = 10;

type CommentPage = { nodes: { body: string; createdAt: string; user: { name: string } | null; externalUser: { name: string } | null; botActor: { name: string | null } | null }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };

/** Who wrote a comment, as the brief names them. PURE. */
const authorOf = ({ user, externalUser, botActor }: CommentPage["nodes"][number]): string =>
  user?.name ?? (externalUser === null ? null : `${externalUser.name} (outside the workspace)`) ?? (botActor?.name ? `${botActor.name} (integration)` : "an unnamed integration");

/** A page's comments the person or an integration wrote: the board's claim records are left out (contract 1.8). PURE. */
const commentsOfPage = (page: CommentPage): TicketComment[] =>
  page.nodes.filter(({ body }) => !body.startsWith(CLAIM_PREFIX)).map((node) => ({ author: authorOf(node), createdAt: node.createdAt, body: node.body }));

/** A page of tickets as the board reads it: the tickets, and the cursor of the next page or null. */
const pageOf = (issues: Connection): ScopePage => ({ tickets: issues.nodes.map(toTicket), next: issues.pageInfo.hasNextPage ? issues.pageInfo.endCursor : null });

function toTicket(node: IssueNode): Ticket {
  return Object.freeze({
    key: node.identifier, title: node.title, description: node.description ?? "", updatedAt: node.updatedAt, ...(node.createdAt === undefined ? {} : { createdAt: node.createdAt }), url: node.url, branch: node.branchName,
    status: node.state.name, statusType: node.state.type, statusOrder: node.state.position, team: node.team.key, project: node.project?.name ?? null, projectSummary: node.project?.summary ?? null, priority: node.priority,
    assignee: node.assignee ?? null, parent: node.parent?.identifier ?? null,
    children: (node.children?.nodes ?? []).map(({ identifier }) => identifier),
    uploads: uploadsIn(node).map(({ title }) => title),
    labels: (node.labels?.nodes ?? []).map(({ name, parent }): TicketLabel => Object.freeze({ name, group: parent?.name ?? null })),
  });
}

/** Pages of the projects read, which carry only the id and the name, so a page can be large. */
const PROJECT_PAGE = 100;

/** A project as Linear answers it: a completed or canceled one has the time it ended. */
type ProjectNode = { id: string; name: string; completedAt: string | null; canceledAt: string | null };

/** How many tickets a search answers: the first page of Linear's ranking, which is what a person reads. */
export const SEARCH_RESULTS = 25;

/**
 * The search of the whole workspace's open tickets by words (A11-378): Linear's `searchIssues`, the words passed as a variable. With `closed` (contract 1.10, A11-476) it drops the open filter and asks for
 * archived tickets too, since Linear archives a closed ticket after a while. PURE.
 */
export const searchQuery = (options: SearchOptions = {}): string =>
  `query($term: String!) { searchIssues(term: $term, first: ${SEARCH_RESULTS}${options.closed === true ? ", includeArchived: true" : `, filter: { ${OPEN} }`}) { nodes { ${ISSUE_FIELDS} } } }`;

/** The state types of a ticket that is not open, as {@link OPEN} leaves them out. */
const NOT_OPEN = ["completed", "canceled", "duplicate"];

/** The calls to Linear bound to `client`, as contract 1.10's writes (`tracker-writes.ts`) and 1.11's upkeep (`archive.ts`) make them. */
const callsOf = (client: Client): LinearCalls => ({
  query: (text, variables) => query(client, text, variables),
  issue: (identifier, fields) => issue(client, identifier, fields),
  setState: (identifier, id, stateId, state) => setState(client, identifier, id, stateId, state),
  noMatchFor,
});

async function query<T>(client: Client, text: string, variables: Record<string, unknown>): Promise<T> {
  const response = await post(client, text, variables);
  const body = await response.json().catch(() => null) as { data?: T; errors?: { message: string }[] } | null;
  if (!response.ok || body === null || body.errors?.length) {
    throw answered(`Linear answered ${response.status}: ${body?.errors?.map((e) => e.message).join("; ") ?? "no JSON"}`, response.status);
  }
  return body.data as T;
}

/**
 * One ticket's `fields`, or `null` for a string that is no key or a key that matches no ticket, archived ones included. It reads by team and number, so a missing
 * ticket is an empty list: nothing hangs on the wording of an error.
 */
async function issue<T>(client: Client, identifier: string, fields: string): Promise<T | null> {
  const parts = TICKET_KEY.exec(identifier);
  if (parts === null) return null;
  const data: { issues: { nodes: T[] } } = await query(client,
    `query($team: String!, $number: Float!) { issues(first: 1, includeArchived: true, filter: { team: { key: { eq: $team } }, number: { eq: $number } }) { nodes { ${fields} } } }`,
    { team: parts[1].toUpperCase(), number: Number(parts[2]) });
  return data.issues.nodes[0] ?? null;
}

/**
 * What a by-key lookup that found nothing says (A11-360): the filter it asked with, so a lookup that is wrong shows as the lookup and is not told as a ticket that does not exist.
 * Archived tickets are part of the filter: Linear leaves them out of `issues` unless asked, and a closed ticket is archived after a while.
 */
function noMatchFor(identifier: string): string {
  const parts = TICKET_KEY.exec(identifier);
  const filter = parts === null ? `${identifier} is not a ticket key` : `team key ${parts[1].toUpperCase()}, number ${Number(parts[2])}, archived tickets included`;
  return `Linear matched no ticket for ${identifier} (filter: ${filter})`;
}

/** Set the ticket `id` to the state `stateId`, which is named `state` for the error that says so. */
async function setState(client: Client, identifier: string, id: string, stateId: string, state: string): Promise<void> {
  const { issueUpdate }: { issueUpdate: { success: boolean } } = await query(client,
    "mutation($id: String!, $stateId: String!) { issueUpdate(id: $id, input: { stateId: $stateId }) { success } }", { id, stateId });
  // Linear can answer a mutation it did not carry out with success false and no error, so the answer is read, not assumed.
  if (!issueUpdate.success) throw new Error(`Linear did not move ${identifier} to ${state}`);
}

/** How long a doctor row's call to Linear may take: the `ticket label` row makes two, and the board's page gives a plugin's checks ten seconds in all (`CHECK_MS`, `health-read.ts`). */
const ROW_CALL_MS = 4_000;

/**
 * The calls to Linear a doctor row makes with `key` over `request` (A11-500): each made once, cut at {@link ROW_CALL_MS}, and written to no call log, since doctor's own reads are not the board's calls whose rate the
 * `linear calls` row reports.
 */
export const rowCalls = ({ key, request }: Readonly<{ key: string; request: Fetch }>): LinearCalls =>
  callsOf({ key, request, outside: (attempt) => attempt(AbortSignal.timeout(ROW_CALL_MS)), log: () => undefined, calls: callLog({ stateDir: "" }) });

/**
 * The Linear source. `fetch` is the transport every call goes through: the board gives one that opens a connection for each call (`src/fresh-fetch.ts`). `outside` is the board's outside client, which times,
 * retries and counts each call (A11-436); a source made without it makes each call once. `stateDir` is where the rate of failed attempts is written for doctor, and `log` is where a failed attempt is said
 * (A11-359). `ticketLabel` is the label `createTicket` gives every ticket it files, null when the block does not set it (A11-476). `now` is a seam for a test.
 */
export function linearSource({ key, fetch: request = fetch, outside = once, pick = "assigned", stateDir = "", log = () => undefined, now = Date.now, ticketLabel = null }:
  { key: string; fetch?: Fetch; outside?: ServiceCall; pick?: PickScope; stateDir?: string; log?: (line: string) => void; now?: () => number; ticketLabel?: string | null }): TicketSource {
  const client: Client = { key, request, outside, log, calls: callLog({ stateDir, now }) };
  return {
    // A person's writes through the board's MCP server (contract 1.10, A11-476) and the upkeep of contract 1.11 (A11-535), beside the words a pull request body is read by.
    keywords: KEYWORDS, ...trackerWritesOf(callsOf(client), { ticketLabel, pick }), ...upkeepOf(callsOf(client)),

    async assigned() {
      return assignedTickets(client, pick);
    },

    people: () => peopleOf(client),

    scoped: (scope, after) => scopedPage(client, scope, after),

    labelled: (label) => labelledOf(client, label),

    // The project picker and the search (contract 1.9, A11-378).
    projects: () => projectsOf(client), projectPage: (project, after) => projectPageOf(client, project, after), search: (text, options = {}) => searchOf(client, text, options),

    async viewer() {
      return (await me(client)).name;
    },

    me: () => me(client),

    async read(identifier) {
      const found = await issue<IssueNode>(client, identifier, ISSUE_FIELDS);
      return found === null ? null : toTicket(found);
    },

    async stateTypes(keys) {
      const found = await eachIssue<{ state: { type: string } }>(client, keys, "state { type }");
      return new Map([...found].map(([key, node]) => [key, node.state.type]));
    },

    texts: (keys) => textsOf(client, keys),

    readComments: (identifier) => commentsOn(client, identifier),

    async detachPlan(identifier, titles) {
      return detachPlanOf(client, identifier, titles);
    },

    async pullStates(keys) {
      const found = await eachIssue<Attached>(client, keys, ATTACHED_PULLS);
      return new Map([...found].map(([key, node]) => [key, linkedPulls(node)]));
    },

    async addBlockers(identifier, blockerKeys) {
      return addBlockersTo(client, identifier, blockerKeys);
    },

    async blockers(keys) {
      return blockersOf(client, keys);
    },

    async projectSummaries(keys) {
      const found = await eachIssue<{ project: { summary: string | null } | null }>(client, keys, "project { summary: description }");
      return new Map([...found].flatMap(([key, node]) => (node.project === null ? [] : [[key, node.project.summary] as const])));
    },

    async attachPlan(identifier, files, state) {
      return attachPlanTo(client, identifier, files, state);
    },

    async moveToWorkingState(identifier, state) {
      return moveWorking(client, identifier, state);
    },

    restoreState: (identifier, move) => restoreStateOf(client, identifier, move),

    undoAutomaticCompletion: (identifier, comment) => undoAutomaticCompletionOf(client, identifier, comment),

    async updateTicketText(identifier, text) {
      return updateTicketTextOf(client, identifier, text);
    },

    async complete(identifier, comment) {
      return completeTicket(client, identifier, comment);
    },

    async comment(identifier, body) {
      return commentOn(client, identifier, body);
    },

    async claim(identifier, claimant) {
      return claimTicket(client, identifier, claimant);
    },

    async claims(keys) {
      return claimsOf(client, keys);
    },

    async download(ticket, dir) {
      return downloadTicket(client, ticket, dir);
    },
  };
}

/**
 * The open tickets of the whole workspace that match `text`, whoever holds them and whatever their project (A11-378). A key (`A11-12`) is also read by key, so the ticket it names comes first
 * even where Linear's ranking puts it lower; a closed ticket by that key is left out, as the search leaves closed ones out, unless `closed` asks for closed tickets too (contract 1.10). Empty words find nothing.
 */
async function searchOf(client: Client, text: string, options: SearchOptions): Promise<Ticket[]> {
  const term = text.trim();
  if (term === "") return [];
  const closed = options.closed === true;
  const found = (await query<{ searchIssues: { nodes: IssueNode[] } }>(client, searchQuery(options), { term })).searchIssues.nodes.map(toTicket);
  if (!TICKET_KEY.test(term)) return found;
  const named = await issue<IssueNode>(client, term, ISSUE_FIELDS);
  if (named === null || (!closed && NOT_OPEN.includes(named.state.type))) return found;
  return [toTicket(named), ...found.filter(({ key }) => key !== named.identifier)];
}

/** The open projects, by name (A11-378): Linear leaves archived ones out of `projects`, and a completed or canceled one is left out here. Read a page at a time. */
async function projectsOf(client: Client): Promise<TrackerProject[]> {
  const projects: TrackerProject[] = [];
  let after: string | null = null;
  do {
    after = await collectProjects(client, after, projects);
  } while (after !== null);
  return projects.sort((a, b) => a.name.localeCompare(b.name));
}

/** Reads with `client` the page of projects `after` the cursor, adds the open ones to `projects`, and answers the next cursor, or null after the last page. */
async function collectProjects(client: Client, after: string | null, projects: TrackerProject[]): Promise<string | null> {
  const text = `query($after: String) { projects(first: ${PROJECT_PAGE}, after: $after) { nodes { id name completedAt canceledAt } pageInfo { hasNextPage endCursor } } }`;
  const answer: { projects: { nodes: ProjectNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await query(client, text, { after });
  for (const { id, name, completedAt, canceledAt } of answer.projects.nodes) if (completedAt === null && canceledAt === null) projects.push({ id, name });
  return answer.projects.pageInfo.hasNextPage ? answer.projects.pageInfo.endCursor : null;
}

/** One page of the open tickets of the project named `project` (A11-378): the query `tickets.pick` reads a project with, the name passed as a variable. */
async function projectPageOf(client: Client, project: string, after: string | null): Promise<ScopePage> {
  const list = pickQuery({ project });
  return pageOf(list.page(await query<unknown>(client, list.text, { ...list.variables, after })));
}

/**
 * The query the Pick view's list is read with, for the host file's `tickets.pick`. PURE.
 *
 * With no `tickets.pick`, or `"assigned"`: the key's own open tickets, as the board always asked. Reading every open ticket the key can see
 * (A11-108's first version) is 19 MB and 53 s on a workspace of this size, past the page's 30 s and 8 MB limits, so the Pick view showed nothing. The
 * other people's tickets are read one scope at a time instead (`people()` and `scoped()`).
 * For a team or a project: every open ticket of it, which is bounded, in one `issues` list paged a page at a time, each ticket carrying its assignee
 * so the Pick view can choose the assignee in the page. The team or the project is passed as a variable, never written into the query's text.
 */
export function pickQuery(scope: PickScope): PickQuery {
  if (scope === "assigned") {
    return {
      text: `query($after: String) { viewer { assignedIssues(first: ${PAGE}, after: $after, filter: { ${OPEN} }) {
            nodes { ${ISSUE_FIELDS} } pageInfo { hasNextPage endCursor } } } }`,
      variables: {},
      page: (data) => (data as { viewer: { assignedIssues: Connection } }).viewer.assignedIssues,
    };
  }
  const narrowed = "team" in scope ? { name: "team", filter: "team: { key: { eq: $team } }", value: scope.team }
    : { name: "project", filter: "project: { name: { eq: $project } }", value: scope.project };
  return {
    text: `query($after: String, $${narrowed.name}: String!) { issues(first: ${PAGE}, after: $after, filter: { ${narrowed.filter}, ${OPEN} }) {
            nodes { ${ISSUE_FIELDS} } pageInfo { hasNextPage endCursor } } }`,
    variables: { [narrowed.name]: narrowed.value },
    page: (data) => (data as { issues: Connection }).issues,
  };
}

/** The state types of a ticket that has not started: Backlog and Todo. */
const NOT_STARTED = '"backlog", "unstarted"';

/**
 * The query the open tickets that carry a label and have not started are read with (contract 1.13, A11-559): the label passed as a variable, never written into the query's text, each ticket with the time it was created. PURE.
 */
export const labelledQuery = (): string =>
  `query($after: String, $label: String!) { issues(first: ${PAGE}, after: $after, filter: { labels: { name: { eqIgnoreCase: $label } }, state: { type: { in: [${NOT_STARTED}] } } }) {
            nodes { ${ISSUE_FIELDS} createdAt } pageInfo { hasNextPage endCursor } } }`;

/**
 * Every open ticket of the workspace that carries `label` and has not started, a page at a time (contract 1.13, A11-559): the source's `labelled`.
 * @param client the Linear client
 * @param label the label's name
 * @param after the cursor of the page to read, none for the first
 */
async function labelledOf(client: Client, label: string, after: string | null = null): Promise<Ticket[]> {
  const { issues } = await query<{ issues: Connection }>(client, labelledQuery(), { after, label });
  const tickets = issues.nodes.map(toTicket);
  return issues.pageInfo.hasNextPage ? [...tickets, ...(await labelledOf(client, label, issues.pageInfo.endCursor))] : tickets;
}

/** One page of a scope's tickets, with the cursor of the next. */
async function scopedPage(client: Client, scope: string, after: string | null): Promise<ScopePage> {
  const list = scopedQuery(scope);
  return pageOf((await query<{ issues: Connection }>(client, list.text, { ...list.variables, after })).issues);
}

/**
 * The query one scope's page is read with: a person's open tickets, the unassigned ones, or every open one. The person is passed as a variable, never
 * written into the query's text. PURE.
 */
export function scopedQuery(scope: string): { text: string; variables: Record<string, string> } {
  const person = scope !== "unassigned" && scope !== "anyone";
  const filter = scope === "unassigned" ? `assignee: { null: true }, ${OPEN}` : person ? `assignee: { id: { eq: $who } }, ${OPEN}` : OPEN;
  return {
    text: `query($after: String${person ? ", $who: ID!" : ""}) { issues(first: ${PAGE}, after: $after, filter: { ${filter} }) {
            nodes { ${ISSUE_FIELDS} } pageInfo { hasNextPage endCursor } } }`,
    variables: person ? { who: scope } : {},
  };
}

/**
 * Who holds the open tickets: each assignee with the count of their open tickets, and how many have none. Read a page at a time.
 */
async function peopleOf(client: Client): Promise<People> {
  const held: HeldTickets = new Map();
  let after: string | null = null;
  do {
    after = await countPage(client, after, held);
  } while (after !== null);
  return peopleIn(held);
}

/** How many tickets each assignee holds, by their id; the tickets nobody holds are under null. */
type HeldTickets = Map<string | null, { assignee: Assignee | null; count: number }>;

/** Reads with `client` the page of open tickets `after` the cursor, counts each into `held`, and answers the next cursor, or null after the last page. */
async function countPage(client: Client, after: string | null, held: HeldTickets): Promise<string | null> {
  const text = `query($after: String) { issues(first: ${PEOPLE_PAGE}, after: $after, filter: { ${OPEN} }) { nodes { assignee { id name } } pageInfo { hasNextPage endCursor } } }`;
  const { issues }: { issues: { nodes: { assignee: Assignee | null }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await query(client, text, { after });
  for (const { assignee } of issues.nodes) countTicket(held, assignee);
  return issues.pageInfo.hasNextPage ? issues.pageInfo.endCursor : null;
}

/** Counts into `held` one ticket of `assignee`, or of nobody when it is null. */
function countTicket(held: HeldTickets, assignee: Assignee | null): void {
  const id = assignee === null ? null : assignee.id;
  held.set(id, { assignee, count: (held.get(id)?.count ?? 0) + 1 });
}

/** Each person of `held` with how many of the tickets are theirs, how many tickets have none, and how many there are. PURE. */
function peopleIn(held: HeldTickets): People {
  const people = [...held.values()].flatMap(({ assignee, count }) => (assignee === null ? [] : [{ id: assignee.id, name: assignee.name, count }]));
  const unassigned = held.get(null)?.count ?? 0;
  return { people, unassigned, total: people.reduce((sum, { count }) => sum + count, unassigned) };
}

async function downloadTicket(client: Client, ticket: Ticket, dir: string): Promise<string[]> {
  const linked = uploadLinks(ticket.description);
  const attached = (await attachedUploads(client, ticket.key)).filter(({ url }) => !linked.includes(url));
  const files = [...linked.map((url) => ({ url, title: null })), ...attached];
  const paths: string[] = [];
  for (const [index, file] of files.entries()) {
    const path = await downloadUpload(client, { ...file, position: index + 1 }, dir);
    if (path !== null) paths.push(path);
  }
  return paths;
}

/** Saves the `upload`, fetched by `client`, in `dir` under its download name, and answers the path, or null when Linear's storage refuses it. */
async function downloadUpload(client: Client, upload: Readonly<{ url: string; title: string | null; position: number }>, dir: string): Promise<string | null> {
  const response = await send(client, upload.url, { headers: { Authorization: client.key } });
  if (!response.ok) return null;
  const path = join(dir, downloadName(upload.position, upload.url, upload.title, response.headers.get("content-type") ?? ""));
  writeFileSync(path, Buffer.from(await response.arrayBuffer()));
  return path;
}

/** Every Linear upload a description links to, once each, in the order they appear. PURE. */
export function uploadLinks(description: string): string[] {
  return [...new Set(description.match(UPLOADS) ?? [])];
}

/** The name the `position`th download is saved as: its attachment title when that names a file, or else `attachment-<position>` and an extension. PURE. */
export function downloadName(position: number, link: string, title: string | null, contentType: string): string {
  if (title !== null && FILE_NAME.test(title)) return `attachment-${position}-${title}`;
  const extension = extname(new URL(link).pathname) || (contentType.startsWith("image/") ? `.${contentType.slice(6).split(";")[0]}` : "");
  return `attachment-${position}${extension}`;
}

/** The uploads attached to a ticket. */
async function attachedUploads(client: Client, identifier: string): Promise<{ url: string; title: string }[]> {
  const found = await issue<Attachments>(client, identifier, ATTACHMENTS);
  return found === null ? [] : uploadsIn(found);
}

/** Every comment on the ticket, a page at a time, at most {@link COMMENT_PAGES} pages (contract 1.8). Throws for a ticket Linear has none of. */
async function commentsOn(client: Client, identifier: string): Promise<TicketComments> {
  const found = await issue<{ id: string; comments: CommentPage }>(client, identifier, `id comments(first: ${PAGE}) { ${COMMENT_FIELDS} }`);
  if (found === null) throw new Error(noMatchFor(identifier));
  const comments = commentsOfPage(found.comments);
  let { pageInfo } = found.comments;
  for (let pages = 1; pageInfo.hasNextPage && pages < COMMENT_PAGES; pages += 1) {
    pageInfo = await collectComments(client, { id: found.id, identifier, after: pageInfo.endCursor }, comments);
  }
  return { comments, complete: !pageInfo.hasNextPage };
}

/** Reads with `client` the page of the `ticket`'s comments after its cursor, adds them to `comments`, and answers where that page ends. Throws when the ticket is gone. */
async function collectComments(client: Client, ticket: Readonly<{ id: string; identifier: string; after: string | null }>, comments: TicketComment[]): Promise<CommentPage["pageInfo"]> {
  const { issue: next }: { issue: { comments: CommentPage } | null } = await query(client,
    `query($id: String!, $after: String) { issue(id: $id) { comments(first: ${PAGE}, after: $after) { ${COMMENT_FIELDS} } } }`, { id: ticket.id, after: ticket.after });
  if (next === null) throw new Error(`${ticket.identifier} was gone from Linear while its comments were read`);
  comments.push(...commentsOfPage(next.comments));
  return next.comments.pageInfo;
}

/** `fields` of each ticket `keys` names, by key, in one request per batch, each key an aliased read by team and number as `issue` does it. */
async function eachIssue<T>(client: Client, keys: readonly string[], fields: string): Promise<Map<string, T>> {
  const found = new Map<string, T>();
  const parsed = keys.map((key) => [key, TICKET_KEY.exec(key)] as const).filter((pair): pair is readonly [string, RegExpExecArray] => pair[1] !== null);
  for (let start = 0; start < parsed.length; start += STATE_BATCH) await collectIssues(client, { batch: parsed.slice(start, start + STATE_BATCH), fields }, found);
  return found;
}

/** Reads with `client` the `fields` of every ticket of the `batch` in one request, and puts each one Linear has into `found` under its key. */
async function collectIssues<T>(client: Client, { batch, fields }: Readonly<{ batch: readonly (readonly [string, RegExpExecArray])[]; fields: string }>, found: Map<string, T>): Promise<void> {
  const params = batch.map((_, slot) => `$t${slot}: String!, $n${slot}: Float!`).join(", ");
  const reads = batch.map((_, slot) => `k${slot}: issues(first: 1, includeArchived: true, filter: { team: { key: { eq: $t${slot} } }, number: { eq: $n${slot} } }) { nodes { ${fields} } }`).join(" ");
  const variables = Object.fromEntries(batch.flatMap(([, parts], slot) => [[`t${slot}`, parts[1].toUpperCase()], [`n${slot}`, Number(parts[2])]]));
  const data: Record<string, { nodes: T[] }> = await query(client, `query(${params}) { ${reads} }`, variables);
  batch.forEach(([key], slot) => {
    const [node] = data[`k${slot}`]?.nodes ?? [];
    if (node !== undefined) found.set(key, node);
  });
}

async function claimsOf(client: Client, keys: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const found = await eachIssue<Claims>(client, keys, CLAIMS);
  return new Map([...found].flatMap(([key, node]) => {
    const claimant = latestClaimant(node);
    return claimant === undefined ? [] : [[key, claimant] as const];
  }));
}

/**
 * The claimant the latest claim comment names, or undefined when the ticket has none. The latest is found by its time, not by the order Linear lists them in, and a
 * comment that starts with the words but names no claimant is no claim. PURE.
 */
export function latestClaimant({ comments }: Claims): string | undefined {
  const named = comments.nodes.flatMap(({ body, createdAt }) => {
    const claimant = body.startsWith(CLAIM_PREFIX) ? body.slice(CLAIM_PREFIX.length).trim() : "";
    return claimant === "" || /\s/.test(claimant) ? [] : [{ claimant, at: Date.parse(createdAt) }];
  });
  return named.sort((a, b) => b.at - a.at)[0]?.claimant;
}

/** Record that `claimant` holds the ticket, unless its latest claim already names them, so nine steps of one ticket make one comment. */
async function claimTicket(client: Client, identifier: string, claimant: string): Promise<void> {
  const found = await issue<{ id: string } & Claims>(client, identifier, `id ${CLAIMS}`);
  if (found === null) throw new Error(noMatchFor(identifier));
  if (latestClaimant(found) === claimant) return;
  await postComment(client, identifier, found.id, `${CLAIM_PREFIX}${claimant}`);
}

/** Post `body` as a comment on the ticket `id`, which is named `identifier` for the error that says so. */
async function postComment(client: Client, identifier: string, id: string, body: string): Promise<void> {
  const { commentCreate }: { commentCreate: { success: boolean } } = await query(client,
    "mutation($issueId: String!, $body: String!) { commentCreate(input: { issueId: $issueId, body: $body }) { success } }", { issueId: id, body });
  if (!commentCreate.success) throw new Error(`Linear did not post a comment on ${identifier}`);
}

/** Post `body` on the ticket `identifier`, in whatever state it is in (A11-173). */
async function commentOn(client: Client, identifier: string, body: string): Promise<void> {
  const found = await issue<{ id: string }>(client, identifier, "id");
  if (found === null) throw new Error(noMatchFor(identifier));
  await postComment(client, identifier, found.id, body);
}

async function completeTicket(client: Client, identifier: string, comment: string): Promise<string | null> {
  const found = await issue<Stateful>(client, identifier, STATEFUL);
  if (found === null) throw new Error(noMatchFor(identifier));
  // A ticket already finished is left as it is, and gets no comment: whoever finished it has said what they meant.
  if (FINISHED_TYPES.has(found.state.type)) return null;
  // The completed state Linear lists first by position, when a team has more than one.
  const [target] = found.team.states.nodes.filter(({ type }) => type === "completed").sort((a, b) => a.position - b.position);
  if (target === undefined) return `${identifier}'s team has no completed state, so it stays in ${found.state.name}`;
  // The move comes first: if the comment then fails, the next refresh finds the ticket completed and does nothing, rather than posting the comment twice.
  await setState(client, identifier, found.id, target.id, target.name);
  await postComment(client, identifier, found.id, comment);
  return null;
}

async function updateTicketTextOf(client: Client, identifier: string, text: Readonly<{ title?: string; description?: string }>): Promise<void> {
  const found = await issue<{ id: string }>(client, identifier, "id");
  if (found === null) throw new Error(noMatchFor(identifier));
  const { issueUpdate }: { issueUpdate: { success: boolean } } = await query(client,
    "mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }", { id: found.id, input: text });
  if (!issueUpdate.success) throw new Error(`Linear did not update the text of ${identifier}`);
}

async function undoAutomaticCompletionOf(client: Client, identifier: string, comment: string): Promise<AutomaticCompletionUndo> {
  const found = await issue<Completed>(client, identifier, COMPLETED);
  if (found === null) throw new Error(noMatchFor(identifier));
  if (found.state.type !== "completed") return { reopened: null, by: "none", note: null };
  const { by, from } = completionOf(found.history.nodes, found.state.id);
  if (by === "person") return { reopened: null, by, note: null };
  if (by === "unknown") return { reopened: null, by, note: `Linear's history does not say who moved ${identifier} to ${found.state.name}` };
  if (from === null) return { reopened: null, by, note: `Linear's history does not say which state ${identifier} was in before ${found.state.name}` };
  const target = found.team.states.nodes.find(({ id }) => id === from.id);
  if (target === undefined) return { reopened: null, by, note: `${identifier}'s team has no state ${from.name} any more, so it stays in ${found.state.name}` };
  // The move comes first, as `completeTicket`'s does: a comment that then fails leaves the ticket put back, and the next refresh finds nothing completed to undo.
  await setState(client, identifier, found.id, target.id, target.name);
  await postComment(client, identifier, found.id, comment);
  return { reopened: { from: target.name, to: found.state.name }, by, note: null };
}

/**
 * Who moved a ticket into the state `stateId` it is in now, and the state it left (A11-178): the newest history entry that entered `stateId`. A person's move has an `actor`; the integration's has a
 * `botActor` and no person, which is how Linear records the GitHub integration completing a ticket on merge. A person's move wins even where a bot is named beside it. An entry with neither, or no
 * entry at all, is `unknown`. PURE.
 */
export function completionOf(history: readonly HistoryMove[], stateId: string): Readonly<{ by: "integration" | "person" | "unknown"; from: { id: string; name: string } | null }> {
  const [newest] = history.filter(({ toState }) => toState?.id === stateId).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (newest === undefined) return { by: "unknown", from: null };
  const by = newest.actor !== null ? "person" : newest.botActor !== null ? "integration" : "unknown";
  return { by, from: newest.fromState };
}

async function restoreStateOf(client: Client, identifier: string, move: StateMove): Promise<string | null> {
  const found = await issue<Stateful>(client, identifier, STATEFUL);
  // A ticket Linear no longer has has nothing to put back, and must not hold its run on the board for ever.
  if (found === null) return `${noMatchFor(identifier)}, so nothing was put back to ${move.from}`;
  // Only while the ticket is still where the board put it: a person who has moved it since has moved it on, and that is theirs to keep.
  if (found.state.name !== move.to) return null;
  const target = found.team.states.nodes.find(({ name }) => name === move.from);
  if (target === undefined) return `${identifier}'s team has no state named ${move.from}, so it stays in ${found.state.name}`;
  await setState(client, identifier, found.id, target.id, move.from);
  return null;
}

async function moveWorking(client: Client, identifier: string, state: string): Promise<Readonly<{ moved: StateMove | null; note: string | null }>> {
  const found = await issue<Stateful>(client, identifier, STATEFUL);
  if (found === null) throw new Error(noMatchFor(identifier));
  return moveTo(client, identifier, found, state, BEFORE_WORK);
}

/**
 * Move the ticket to its team's state named `state`, when its state's type is one of `from`. Teams name their states differently, so a team
 * without one of that name keeps the ticket's current state, and the returned note says so. `moved` is the state it moved from, and null when
 * it did not move.
 */
async function moveTo(client: Client, identifier: string, found: Stateful, state: string, from: ReadonlySet<string>): Promise<Readonly<{ moved: StateMove | null; note: string | null }>> {
  if (!from.has(found.state.type)) return { moved: null, note: null };
  const target = found.team.states.nodes.find(({ name }) => name === state);
  if (target === undefined) return { moved: null, note: `${identifier}'s team has no state named ${state}, so it stays in ${found.state.name}` };
  await setState(client, identifier, found.id, target.id, state);
  return { moved: { from: found.state.name, to: state }, note: null };
}

/**
 * Delete the ticket's uploads titled `titles` (A11-167). Only an upload is touched, as a plan's file is one, and a pull request link or a person's own upload under another title is left alone.
 * A title the ticket does not have is skipped, so an attempt that was cut off can be repeated.
 */
async function detachPlanOf(client: Client, identifier: string, titles: readonly string[]): Promise<void> {
  const found = await issue<{ attachments: { nodes: { id: string; url: string; title: string }[] } }>(client, identifier, "attachments(first: 50) { nodes { id url title } }");
  if (found === null) throw new Error(noMatchFor(identifier));
  const named = new Set(titles);
  for (const { id, url, title } of found.attachments.nodes) {
    if (url.startsWith(UPLOAD_ORIGIN) && named.has(title)) await deleteAttachment(client, id, `${title} from ${identifier}`);
  }
}

/** Deletes with `client` the attachment `id`, which `what` names for the error when Linear does not remove it. */
async function deleteAttachment(client: Client, id: string, what: string): Promise<void> {
  const { attachmentDelete }: { attachmentDelete: { success: boolean } } = await query(client, "mutation($id: String!) { attachmentDelete(id: $id) { success } }", { id });
  if (!attachmentDelete.success) throw new Error(`Linear did not remove ${what}`);
}

/** Each key's description and `updatedAt`, in the batched requests `stateTypes` uses (A11-167). */
async function textsOf(client: Client, keys: readonly string[]): Promise<ReadonlyMap<string, TicketText>> {
  const found = await eachIssue<{ description: string | null; updatedAt: string }>(client, keys, "description updatedAt");
  return new Map([...found].map(([key, node]): [string, TicketText] => [key, { description: node.description ?? "", updatedAt: node.updatedAt }]));
}

async function attachPlanTo(client: Client, identifier: string, files: readonly string[], state: string | null): Promise<string | null> {
  const found = await issue<Planning>(client, identifier, `${STATEFUL} ${ATTACHMENTS}`);
  if (found === null) throw new Error(noMatchFor(identifier));
  const attached = new Set(uploadsIn(found).map(({ title }) => title));
  for (const path of files) {
    const title = basename(path);
    if (!attached.has(title)) await attachFile(client, found.id, path, title);
  }
  return state === null ? null : (await moveTo(client, identifier, found, state, BEFORE_PLANNING)).note;
}

/** Upload the markdown file at `path` and attach it to the ticket `issueId` under `title`. */
async function attachFile(client: Client, issueId: string, path: string, title: string): Promise<void> {
  const body = readFileSync(path);
  const { fileUpload }: Upload = await query(client,
    "mutation($contentType: String!, $filename: String!, $size: Int!) { fileUpload(contentType: $contentType, filename: $filename, size: $size) { success uploadFile { uploadUrl assetUrl headers { key value } } } }",
    { contentType: "text/markdown", filename: title, size: body.length });
  if (!fileUpload.success || fileUpload.uploadFile === null) throw new Error(`Linear would not take the upload of ${title}`);
  const { uploadUrl, assetUrl, headers } = fileUpload.uploadFile;
  // The file goes to the storage address Linear signed, without the key: the signature is the permission.
  const put = await send(client, uploadUrl, { method: "PUT", body, headers: { "Content-Type": "text/markdown", "Cache-Control": "public, max-age=31536000",
    ...Object.fromEntries(headers.map(({ key: name, value }) => [name, value])) } });
  if (!put.ok) throw answered(`the upload of ${title} was refused (${put.status})`, put.status);
  const { attachmentCreate }: { attachmentCreate: { success: boolean } } = await query(client,
    "mutation($issueId: String!, $url: String!, $title: String!) { attachmentCreate(input: { issueId: $issueId, url: $url, title: $title }) { success } }",
    { issueId, url: assetUrl, title });
  if (!attachmentCreate.success) throw new Error(`Linear did not attach ${title}`);
}

/** The state of each pull request a ticket links, by URL. Its other links, such as an upload, are left out. PURE. */
function linkedPulls(node: Attached): Record<string, PullState> {
  return Object.fromEntries(node.attachments.nodes.filter(({ sourceType }) => sourceType === "github").map(({ url, metadata }) => [url, pullState(metadata?.status)]));
}

/** A pull request's state from Linear's word for it: `merged` and `closed` are final, and anything else, a draft included, is still open. PURE. */
export function pullState(status: string | undefined): PullState {
  return status === "merged" || status === "closed" ? status : "open";
}

async function blockersOf(client: Client, keys: readonly string[]): Promise<ReadonlyMap<string, readonly Blocker[]>> {
  // Linear stores "A blocks B" once, on A: B reads its blockers as the inverse relations of type `blocks`.
  type Related = { inverseRelations: { nodes: { type: string; issue: { identifier: string; branchName: string; state: { type: string; name: string } } & Attached }[] } };
  const found = await eachIssue<Related>(client, keys, `inverseRelations(includeArchived: true) { nodes { type issue { identifier branchName state { type name } ${ATTACHED_PULLS} } } }`);
  return new Map([...found].map(([key, node]) => [key, node.inverseRelations.nodes.filter(({ type }) => type === "blocks")
    .map(({ issue }): Blocker => {
      const titles = linkedTitles(issue);
      return { key: issue.identifier, state: issue.state.type, status: issue.state.name, branch: issue.branchName, pulls: linkedPulls(issue), ...(Object.keys(titles).length === 0 ? {} : { titles }) };
    })]));
}

/** The title of each pull request a ticket links, by URL, from the GitHub attachment's title (A11-207). A pull request whose attachment has no title is left out. PURE. */
function linkedTitles(node: Attached): Record<string, string> {
  const titled = node.attachments.nodes.flatMap(({ url, sourceType, title }) => (sourceType === "github" && title?.trim() ? [[url, title.trim()] as const] : []));
  return Object.fromEntries(titled);
}

async function addBlockersTo(client: Client, identifier: string, blockerKeys: readonly string[]): Promise<void> {
  type Blocked = { id: string; inverseRelations: { nodes: { type: string; issue: { identifier: string } }[] } };
  const found = await issue<Blocked>(client, identifier, "id inverseRelations(includeArchived: true) { nodes { type issue { identifier } } }");
  if (found === null) throw new Error(noMatchFor(identifier));
  const already = new Set(found.inverseRelations.nodes.filter(({ type }) => type === "blocks").map(({ issue: blocker }) => blocker.identifier));
  const missing = [...new Set(blockerKeys)].filter((key) => !already.has(key));
  if (missing.length === 0) return;
  const ids = await eachIssue<{ id: string }>(client, missing, "id");
  for (const key of missing) await recordBlocker(client, { key, found: ids.get(key) }, { id: found.id, identifier });
}

/** Records through `client` that the ticket `blocker` names blocks the `blocked` one. Throws when Linear has no such ticket or does not record it. */
async function recordBlocker(client: Client, blocker: Readonly<{ key: string; found: { id: string } | undefined }>, blocked: Readonly<{ id: string; identifier: string }>): Promise<void> {
  if (blocker.found === undefined) throw new Error(noMatchFor(blocker.key));
  // "A blocks B" is stored on A, with B as the related issue: the same relation `blockers` reads back from B.
  const { issueRelationCreate }: { issueRelationCreate: { success: boolean } } = await query(client,
    "mutation($issueId: String!, $relatedIssueId: String!) { issueRelationCreate(input: { issueId: $issueId, relatedIssueId: $relatedIssueId, type: blocks }) { success } }",
    { issueId: blocker.found.id, relatedIssueId: blocked.id });
  if (!issueRelationCreate.success) throw new Error(`Linear did not record that ${blocker.key} blocks ${blocked.identifier}`);
}

async function assignedTickets(client: Client, pick: PickScope): Promise<Ticket[]> {
  const list = pickQuery(pick);
  const tickets: Ticket[] = [];
  let after: string | null = null;
  do {
    after = await collectTickets(client, { list, after }, tickets);
  } while (after !== null);
  return tickets;
}

/** Reads with `client` the page of the `asked` list after its cursor, adds its tickets to `tickets`, and answers the next cursor, or null after the last page. */
async function collectTickets(client: Client, asked: Readonly<{ list: PickQuery; after: string | null }>, tickets: Ticket[]): Promise<string | null> {
  const { list, after } = asked;
  const page = pageOf(list.page(await query<unknown>(client, list.text, { ...list.variables, after })));
  tickets.push(...page.tickets);
  return page.next;
}

/** The key's person: their id, and the name Linear has for them, or their email when it has none. */
async function me(client: Client): Promise<Assignee> {
  const { viewer }: { viewer: { id: string; name: string | null; email: string | null } } = await query(client, "query { viewer { id name email } }", {});
  return { id: viewer.id, name: viewer.name || viewer.email || "the key's user" };
}
