// @ts-check
// module: the tracker contract, version 1.13 -- ticket mode's `TicketSource`, and what a new-ticket run needs of the tracker (A11-158, A11-159)
//
// A TYPE FILE, WITH TWO CONSTANTS: it imports nothing, so a plugin that implements it reaches no file of core. `TicketSource` is what the Linear plugin's `linearSource`
// implements (`plugins/linear/linear.ts`), and NOT `TicketPort` of `src/ticket-port/port.ts`, which is the row-mode gate's tracker of GitHub issues.
// `src/ticket-mode/source.ts` re-exports every name here, so no caller changed when the contract moved.
//
// 1.1 (A11-159) ADDS `TrackerWriting`, which a tracker plugin declares in its manifest (`agentOrg.tooling.writer`): the tools a new-ticket run files with, what the hook refuses of
// them, how a created ticket's key is read from a tool's answer, the priority numbers and the tools the writer reads duplicates with. It is manifest data and not code, because the
// PreToolUse hook is a process started for every tool call and must not import a plugin to answer one (the hook reads it from the registry).
//
// 1.8 ADDS the optional `readComments`: every comment on a ticket, with its author and time, so a planner and a worker plan from the ticket's discussion and not its description alone. A comment can
// correct or supersede the description, and a worker briefed without them re-raised a theory a later comment had ruled out. It is optional, so a 1.7 tracker still passes: the brief then says the board
// could not give the comments, and points at the ticket.
// 1.10 (A11-476) ADDS the optional `createTicket`, `setState` and `link`, and an optional `closed` to `search`: a person's session files a ticket, moves one to any state of its team, relates two (blocks,
// related, duplicate) and finds a closed ticket, all through `agent-org mcp` and the board's routes, never a tracker client of its own. Each is optional, so a 1.9 tracker still passes: the board's route
// refuses that write with a sentence naming the tracker, and its search reads open tickets only, as it did.
// 1.9 (A11-378) ADDS the optional `projects`, `projectPage` and `search`: the Pick view is narrowed to one project a person picks, and reads only that project's open tickets, a page at a time,
// instead of the whole workspace's for Anyone; and a person finds any open ticket of the workspace by key or by words, whoever holds it and whatever its project. All three are optional, so a
// 1.8 tracker still passes: its Pick view lists as it did, with no project picker and no search beyond the list.
//
// 1.7 (A11-216) ADDS a documented property of the error `attachPlan` throws: its `status`, the HTTP status the tracker answered with. The board tries a plan attach again, with a wait, when it failed on the network (`fetch`'s own
// `TypeError("fetch failed")`, a timeout, a reset) or the tracker answered 5xx, and hands a person any other failure at once. Nothing in a type changes and the property is optional, so a 1.6 tracker still passes: its 5xx reads
// as a refusal, as it did.
//
// 1.6 (A11-207) ADDS the optional `titles` of a `Blocker`: the title of each pull request it links, by address, so the brief of a ticket that waits on it can list every pull request with its state, title and address. It is optional, so a
// 1.5 tracker still passes: the brief then takes the title the board read from the merged pull request, and otherwise says the tracker gave none.
//
// 1.5 (A11-178) ADDS the optional `undoAutomaticCompletion` and the optional `closingWords` of `Keywords`. A tracker's own integration can complete a ticket the moment a pull request merges, partial or not, because it reads a closing
// word anywhere in the body: `undoAutomaticCompletion` puts such a ticket back, and leaves a person's completion alone, so the board can queue the next plan step of a partial pull request. `closingWords` is every word the tracker
// completes a ticket by in a body, so the `closes` report refuses a partial body that carries one next to its ticket's key. Both are optional, so a 1.4 tracker still passes: a source without the first leaves a completed partial run for a
// person, whom the board flags, and one without the second is read by `[closing]` alone.
//
// 1.4 (A11-173) ADDS the optional `comment`: the board posts a comment on a ticket without moving it, for the After-merge checks of a ticket the tracker completed itself, where `complete` leaves the ticket and its comment alone. It is optional, so
// a 1.3 tracker still passes: a source without it gets the checks recorded on the board, and the board's log says the comment was not posted.
//
// 1.3 (A11-167) ADDS the optional `updatedAt` of a `Ticket`, and the optional `texts` and `detachPlan`: the board checks the description of every queued and running ticket in one request, and detaches a plan whose
// description has changed before the ticket is planned again (ADR 0005). All three are optional, so a 1.2 tracker still passes: a source without `texts` never marks a plan stale, and one without
// `detachPlan` cannot re-plan.
//
// 1.2 (A11-168) ADDS the optional `claim` and `claims`: an instance records in the tracker that it started a ticket, and reads whose claim a ticket carries, so "another instance holds this ticket"
// is told apart from "this instance ran it" (ADR A11-168-0001). Both are optional, so a 1.1 tracker still passes: a source without them has no claim to read, and no ticket is taken on its word.

/**
 * The tracker contract's version, `<major>.<minor>`: a minor only adds, and a major breaks (`src/plugins/version.ts`). 1.11 (A11-535) adds the optional `activeTicketCount`, `closedTickets` and `archive`: the board counts
 * the tickets the tracker holds against its plan's limit, reports one near or at it, and archives a ticket some days after it closed, so a tracker on a plan with a limit (Linear's free plan, 250) keeps taking new tickets.
 * Each is optional, so a 1.10 tracker still passes: the board then counts nothing and archives nothing. 1.12 (A11-507) adds the optional `unlink`: a person's session removes a relation `link` would have made, such as
 * a stale blocker, through `agent-org mcp` and the board's route, never a tracker client of its own. It is optional, so a 1.11 tracker still passes: the board's route refuses the removal with a sentence naming the tracker.
 * 1.13 (A11-559) adds the optional `labelled` and `Ticket.createdAt`: the open tickets that carry a label and have not started, which the board fills idle slots from. Both are optional, so a 1.12 tracker still passes: the board then fills nothing.
 */
export const TRACKER_CONTRACT_VERSION = "1.13";

/**
 * A label on a ticket, and the GROUP it belongs to: the label above it, where the tracker nests labels, or `null` for a label that stands alone.
 * Linear calls a group a parent label, and keeps its child labels exclusive, so a ticket has at most one label of each group; the board relies
 * on nothing of that, and filters a ticket with two as having both.
 */
export type TicketLabel = Readonly<{ name: string; group: string | null }>;

/** One ticket as the board shows it and a worker is briefed with it. */
export type Ticket = Readonly<{
  /** The tracker's identifier, e.g. `NBF-1270`. */
  key: string;
  title: string;
  /** Markdown, as the tracker stores it. */
  description: string;
  url: string;
  /** The branch the tracker links a pull request by. */
  branch: string;
  /**
   * When the tracker last changed the ticket, as an ISO time (A11-167). A brief says which version of the ticket it carries by it. The tracker moves it on every state move and attachment, so it
   * is shown and never compared: a changed description is told by its hash (`ticket-read.ts`). Absent from a ticket stored on the queue before it was read, and from a source that does not read it.
   */
  updatedAt?: string;
  /**
   * When the tracker created the ticket, as an ISO time (contract 1.13, A11-559): the board fills idle slots oldest first within a priority. Absent from a ticket stored on the queue before it was read, and from a source that does not read it.
   */
  createdAt?: string;
  /** The status's name and its position in the team's workflow, for grouping the board the way the tracker does. */
  status: string;
  /** The state's type as the tracker names it, such as `started` for In Progress: absent from a source that does not read it (A11-144). */
  statusType?: string;
  statusOrder: number;
  team: string;
  project: string | null;
  /** 0 is none, 1 is the most urgent. */
  priority: number;
  /** The key of the ticket this one is part of, whose plan may bind it, or `null`. */
  parent: string | null;
  /**
   * The summary of its project as the tracker holds it, where a repository's address is written (`github.com/<owner>/<repo>`, see `project-repo.ts`).
   * Absent from a ticket stored on the queue before it was read, and from a source that does not read projects, which leaves every run to name its own.
   */
  projectSummary?: string | null;
  /**
   * The keys of its sub-issues that are still open: not completed, canceled or a duplicate. A ticket with one is a PARENT, an epic with nothing
   * of its own to build, so it is never queued itself: the board offers to queue these instead (A11-76). Read in the same request as the
   * ticket, never one request per ticket. Once every sub-issue is done or canceled it is empty, and the ticket is an ordinary one again. Absent
   * from a ticket stored on the queue before they were read, and from a source that does not read them, which leaves every ticket ordinary.
   */
  children?: readonly string[];
  /**
   * The names of the files uploaded to it, as the tracker titles them. A link to elsewhere, such as a pull request, is not one. Absent from a
   * ticket stored on the queue before they were read, and from a source that does not read them.
   */
  uploads?: readonly string[];
  /**
   * Its labels, each with its group, for the Pick view's label filters. Read in the same request as the ticket, never one request per ticket.
   * Absent from a ticket stored on the queue before they were read, and from a source that does not read them, which leaves the Pick view with
   * no label rows: a tracker without labels needs nothing here.
   */
  labels?: readonly TicketLabel[];
  /**
   * The person the ticket is assigned to, or `null` for a ticket nobody has been given. The Pick view's Assignee filter reads it. Absent from a
   * ticket stored on the queue before it was read, and from a source that does not read assignees, which leaves the Pick view with no Assignee row.
   */
  assignee?: Assignee | null;
}>;

/** A person in the tracker, as a ticket names them: the id that tells two people with one name apart, and the name shown. */
export type Assignee = Readonly<{ id: string; name: string }>;

/** A ticket's description and when the tracker last changed the ticket, as `texts` gives them (A11-167). */
export type TicketText = Readonly<{ description: string; updatedAt: string }>;

/** One comment on a ticket (contract 1.8): the name of whoever wrote it, when, as an ISO time, and its markdown as the tracker stores it. */
export type TicketComment = Readonly<{ author: string; createdAt: string; body: string }>;

/** A ticket's comments as `readComments` gives them (contract 1.8): `complete` is false when the tracker holds more than the source read, so a reader says some are missing. */
export type TicketComments = Readonly<{ comments: readonly TicketComment[]; complete: boolean }>;

/** A pull request's state as the tracker last saw it. A draft, or one in review, is `open`. */
export type PullState = "open" | "merged" | "closed";

/**
 * The words a tracker reads in a pull request's body to link it to a ticket: `closing`, which completes the ticket when the pull request merges,
 * and `nonClosing`, which only links it. Linear reads `Closes` as the first and `Refs` as the second.
 * `closingWords` (contract 1.5, A11-178) is every word the tracker completes a ticket by when it finds one, followed by a key, ANYWHERE in the body: a code span, a fence or a quoted example
 * included. A tracker that declares keywords without `closingWords` is read as `[closing]`; one that declares no keywords is read by {@link DEFAULT_KEYWORDS}.
 */
export type Keywords = Readonly<{ closing: string; nonClosing: string; closingWords?: readonly string[] }>;

/** What the tracker's integration completes a ticket by (A11-178): close, fix, resolve, complete and implement, each with its -s, -d or -ed, and -ing forms. */
const CLOSING_WORDS: readonly string[] = Object.freeze([
  "close", "closes", "closed", "closing", "fix", "fixes", "fixed", "fixing", "resolve", "resolves", "resolved", "resolving",
  "complete", "completes", "completed", "completing", "implement", "implements", "implemented", "implementing",
]);

/** The words a tracker reads in a pull request's body when it declares none: `Closes` completes the ticket on merge and `Refs` only links it, and the closing words are Linear's documented set. */
export const DEFAULT_KEYWORDS: Keywords = Object.freeze({ closing: "Closes", nonClosing: "Refs", closingWords: CLOSING_WORDS });

/** The priorities a ticket writer's form may name, most urgent first. */
export const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;
export type Priority = (typeof PRIORITIES)[number];

/**
 * What a new-ticket run needs of the tracker (contract 1.1), declared by the plugin as manifest data (`agentOrg.tooling.writer`):
 * - `label`: how the tracker is named in the brief and in doctor's words, such as `Linear`;
 * - `createTool` and `attachTools`: the tool names a new-ticket run is granted, to file one ticket and attach its plan. No other tool of the tracker is granted;
 * - `filingTools`: a regular expression, anchored at both ends, over every tool name that files or attaches on any server of the tracker. A build worker is refused each by name;
 * - `refusedInputs`: an input the creation tool may not be called with, and the rest of the refusal's sentence (`<tool> <refusal>`);
 * - `attachTicketInput`: the input of an attach tool that names the ticket, which must be one the run created;
 * - `createdKey`: how a creation's answer names the ticket's key: the JSON field that wraps the ticket, if any, and the fields tried in order;
 * - `priorities`: the tracker's number for each priority the form names;
 * - `readTools`: the tool names a connector pattern must let through for the writer to check duplicates;
 * - `briefNote`: one sentence the brief adds about which server's tools to use.
 */
export type TrackerWriting = Readonly<{
  label: string;
  createTool: string;
  attachTools: readonly string[];
  filingTools: string;
  refusedInputs: readonly Readonly<{ input: string; refusal: string }>[];
  attachTicketInput: string;
  createdKey: Readonly<{ wrapper: string | null; fields: readonly string[] }>;
  priorities: Readonly<Record<Priority, number>>;
  readTools: readonly string[];
  briefNote: string;
}>;

/**
 * A ticket that blocks another, as the tracker last saw it: its state's type and name, the branch it links pull requests by, and the state of each
 * pull request it links, by URL. `branch` is absent from a blocker read before it was recorded. `head` is the commit that branch is at on the remote
 * of the repository the blocked run works in, which the pool reads (`git ls-remote`): absent when the branch is not pushed there, and it is what
 * makes a blocker stackable, since a pull request is not needed for that. `titles` (contract 1.6, A11-207) are the titles of the pull requests it links, by URL; a pull request the tracker has no title for is left out.
 */
export type Blocker = Readonly<{ key: string; state: string; status: string; branch?: string; head?: string; pulls: Readonly<Record<string, PullState>>; titles?: Readonly<Record<string, string>> }>;

/**
 * A state move the board made on a ticket, by the state NAMES the tracker shows: the state the ticket was in before, and the one it moved it to.
 * The board keeps it on the run, so it can put the ticket back.
 */
export type StateMove = Readonly<{ from: string; to: string }>;

/**
 * What {@link TicketSource.undoAutomaticCompletion} found and did (A11-178): `by` is who moved the ticket into its completed state, `"integration"` (the tracker's own automation), `"person"`, `"unknown"`
 * (the tracker holds no record of who) or `"none"` (the ticket is not in a completed state). `reopened` is the move back, only ever for the integration, and `note` says why a completion by the
 * integration was not undone, or is null.
 */
export type AutomaticCompletionUndo = Readonly<{ reopened: StateMove | null; by: "integration" | "person" | "unknown" | "none"; note: string | null }>;

/** Who holds the open tickets: each person with how many, how many nobody holds, and the total. Read with the assignee alone, so it is small. */
export type People = Readonly<{ people: readonly Readonly<{ id: string; name: string; count: number }>[]; unassigned: number; total: number }>;

/** One page of a scope's tickets, and the cursor of the page after it, or `null` at the end. */
export type ScopePage = Readonly<{ tickets: readonly Ticket[]; next: string | null }>;

/** What `createTicket` files (contract 1.10): its title, its markdown description, its priority by the form's name, and the key of its parent or null. */
export type NewTicket = Readonly<{ title: string; description: string; priority: Priority; parent: string | null }>;

/** A ticket `createTicket` filed (contract 1.10): its key, its address, the team it was filed in and the label it was given. */
export type FiledTicket = Readonly<{ key: string; url: string; team: string; label: string }>;

/** How `link` relates two tickets (contract 1.10): `blocks` (the first blocks the second), `related`, or `duplicate` (the first is a duplicate of the second). */
export const LINK_KINDS = ["blocks", "related", "duplicate"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** What `search` reads beyond its words (contract 1.10): `closed` includes completed, canceled and duplicate tickets. */
export type SearchOptions = Readonly<{ closed?: boolean }>;

/** A project the Pick view can be narrowed to (1.8): the tracker's id for it, and the name a ticket carries as its `project`. */
export type TrackerProject = Readonly<{ id: string; name: string }>;

/** The tickets the tracker counts against its plan's limit, and that limit, or null when its plan has none (contract 1.11). */
export type ActiveCount = Readonly<{ active: number; limit: number | null }>;

/** A closed ticket the tracker has not archived (contract 1.11): its key, when it closed (ms), and how many of its sub-issues are still open. */
export type ClosedTicket = Readonly<{ key: string; closedAt: number; openChildren: number }>;

export interface TicketSource {
  /**
   * Every unfinished ticket the Pick view lists, each with its assignee: the key's own, or, where the host file's `tickets.pick` names a team or a
   * project, every one of that team or project. Whom to show is the Pick view's choice: a source that also reads `people()` and `scoped()` is asked for
   * the other people's tickets one scope at a time, and one that does not lists everything it has here. Throws when the tracker cannot be asked.
   */
  assigned(): Promise<readonly Ticket[]>;
  /**
   * The name of the person whose key this is, for the Pick view to say whose tickets it found none of. A source without it is named as "you".
   * Throws when the tracker cannot be asked.
   */
  viewer?(): Promise<string>;
  /**
   * The person whose key this is, by id and name, for the Pick view's Assignee filter. The board asks once and keeps the answer, so a source need not
   * cache it. Throws when the tracker cannot be asked, and the Pick view then lists every ticket, as a source without it does.
   */
  me?(): Promise<Assignee>;
  /**
   * Who holds the open tickets, for the Assignee row's counts when `assigned()` lists only the key's own. Throws when the tracker cannot be asked.
   * A source without it lists everything it has in `assigned()`.
   */
  people?(): Promise<People>;
  /**
   * One page of the open tickets of a scope the Assignee row can choose: a person's id, `"unassigned"`, or `"anyone"`, each page starting after the cursor
   * the page before it gave (`null` for the first). Paged because Anyone and Unassigned can hold thousands. Throws when the tracker cannot be asked.
   */
  scoped?(scope: string, after: string | null): Promise<ScopePage>;
  /**
   * The open projects, by name, for the Pick view's project picker (1.8, A11-378): none archived, completed or canceled. A source that has both this and `projectPage` is read one project at a
   * time, and the Pick view never asks for every open ticket of the workspace. Throws when the tracker cannot be asked.
   */
  projects?(): Promise<readonly TrackerProject[]>;
  /**
   * One page of the open tickets of the project named `project`, as a ticket's `project` names it, starting after the cursor the page before it gave (`null` for the first) (1.8). Throws when the
   * tracker cannot be asked.
   */
  projectPage?(project: string, after: string | null): Promise<ScopePage>;
  /**
   * The open tickets of the whole workspace that match `text`, by key or by words, whoever holds them and whatever their project, best first (1.8, A11-378). A bounded first page: a search is read,
   * not paged through. Empty words find nothing. With `closed: true` (contract 1.10) completed, canceled and duplicate tickets are found too. Throws when the tracker cannot be asked.
   */
  search?(text: string, options?: SearchOptions): Promise<readonly Ticket[]>;
  /**
   * File a new ticket (contract 1.10, A11-476), for a person's session through `agent-org mcp`; a run never reaches it. The team is the parent's, else the team `tickets.pick` names, else the workspace's only team;
   * with none of those it throws a sentence that names `tickets.pick.team`. The ticket is given the instance's ticket label (the tracker block's `ticketLabel` setting): when that is unset, or the team has no label of
   * that name, it throws a sentence that names the setting, and files nothing. Throws when the tracker refuses.
   */
  createTicket?(input: NewTicket): Promise<FiledTicket>;
  /**
   * Move the ticket to the state named `state` of its own team, whatever state it is in (contract 1.10, A11-476). A name the team has no state of throws a sentence that lists the team's state names. A ticket already in
   * that state answers `{ from: state, to: state }` and nothing is written. Throws for a ticket the tracker has none of, and when the tracker refuses.
   */
  setState?(key: string, state: string): Promise<StateMove>;
  /**
   * Relate `key` to `other` (contract 1.10, A11-476): `blocks` records that `key` blocks `other` (the direction {@link addBlockers} writes), `related` that they are related, and `duplicate` that `key` is a duplicate
   * of `other`. A relation the tracker already has answers `added: false` and writes nothing. Throws for a key the tracker has none of, and when the tracker refuses.
   */
  link?(key: string, other: string, kind: LinkKind): Promise<Readonly<{ added: boolean }>>;
  /**
   * Remove the relation of `kind` that {@link link} would have made with the same arguments (contract 1.12, A11-507): `blocks` that `key` blocks `other`, `duplicate` that `key` is a duplicate of `other`, and `related` from whichever
   * of the two tickets stores it. A relation the tracker does not have answers `removed: false` and writes nothing. Throws for a key the tracker has none of, and when the tracker refuses.
   */
  unlink?(key: string, other: string, kind: LinkKind): Promise<Readonly<{ removed: boolean }>>;
  /**
   * The open tickets of the whole workspace that carry the label named `label` and have not started: their state's type is `backlog` or `unstarted` (Backlog or Todo), whoever holds them and whatever their project (contract 1.13, A11-559).
   * Each comes with its labels, priority, description, open sub-issues and `createdAt`, read in one paged query, never one request per ticket. A label no ticket carries gives none. A source without it gets no idle fill. Throws when the
   * tracker cannot be asked.
   */
  labelled?(label: string): Promise<readonly Ticket[]>;
  /** One ticket by key, or `null` when the tracker has none by that key. Throws when the tracker cannot be asked. */
  read(key: string): Promise<Ticket | null>;
  /**
   * Fetch the files the ticket's description links to, and the files attached to it, into `dir`, returning their paths. Short-lived links make this
   * a step of preparing a worker.
   */
  download(ticket: Ticket, dir: string): Promise<readonly string[]>;
  /**
   * Each key's state TYPE in the tracker (`completed`, `canceled`, `started`, ...), for the keys the tracker knows. A ticket completed or canceled
   * settles its run, whatever the run ended in. A source without it never settles a run from its ticket. Throws when the tracker cannot be asked.
   */
  stateTypes?(keys: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /**
   * The state of every pull request each key's ticket links, by key and then by the pull request's URL. A merged pull request can sit on a
   * ticket that is still in progress, because Linear completes a ticket on a merge only where its team's workflow says so. A source without it
   * leaves a run to its ticket's state. Throws when the tracker cannot be asked.
   */
  pullStates?(keys: readonly string[]): Promise<ReadonlyMap<string, Readonly<Record<string, PullState>>>>;
  /**
   * The tickets that block each key's ticket, by key, as the tracker records "blocked by". A key the tracker has no ticket for is left out. A
   * source without it never holds a queued run back. Throws when the tracker cannot be asked.
   */
  blockers?(keys: readonly string[]): Promise<ReadonlyMap<string, readonly Blocker[]>>;
  /**
   * The summary of each key's project, as the tracker holds it now, for the keys whose ticket has a project. A repository is named there, so a
   * queued run's repository is read from it (`project-repo.ts`). A key with no project is left out. A source without it leaves each run to the
   * summary its ticket was queued with. Throws when the tracker cannot be asked.
   */
  projectSummaries?(keys: readonly string[]): Promise<ReadonlyMap<string, string | null>>;
  /**
   * Attach a planning run's files to the ticket, each titled with its file name, and move the ticket to the state named `state` when it has not
   * started and its team has a state of that name. Teams name their states differently, so one without it keeps the ticket's state, and the
   * returned note says so; it is null when nothing was left undone. A file already attached under its name is not attached again, so an attempt
   * that was cut off can be repeated. A source without it takes no plans, so the board offers no planning. Throws when the tracker refuses.
   *
   * A thrown error may carry the HTTP `status` the tracker answered with (contract 1.7). The board tries the attach again, after a wait and from the same files, when it failed on the network (`fetch`'s own
   * `TypeError("fetch failed")`, a timeout, a reset) or carries a 5xx `status`, so a tracker throws those unchanged; any other error is a refusal and goes to a person at once. The board never reads the
   * message to tell them apart.
   */
  attachPlan?(key: string, files: readonly string[], state: string | null): Promise<string | null>;
  /**
   * The description and `updatedAt` of each key's ticket as the tracker holds them now, for the keys it has a ticket for, in one request however many keys: the board checks every queued and
   * running ticket on each refresh. A key the tracker has no ticket for is left out. A source without it never marks a plan stale and never tells a running worker of a change (A11-167).
   * Throws when the tracker cannot be asked.
   */
  texts?(keys: readonly string[]): Promise<ReadonlyMap<string, TicketText>>;
  /**
   * Every comment the tracker lists on the ticket `key`, in any order (contract 1.8): a planner and a worker are briefed with them, oldest first, because a later comment can correct or supersede the
   * description. The claim records {@link claim} writes are left out, since only the tracker's source knows their form. A comment written by an integration, or by someone outside the tracker's workspace, is kept,
   * and its `author` says so. A source that stops reading before the last comment answers `complete: false`. A source without it gives no comments, and the brief says so. Throws when the tracker cannot be asked or
   * has no ticket by that key.
   */
  readComments?(key: string): Promise<TicketComments>;
  /**
   * Remove the ticket's attachments titled `titles`, which a re-plan does before the planner is asked to plan the ticket again: the planning skill refuses a ticket that already has a plan
   * (A11-167). A title the ticket does not have is not an error, so an attempt that was cut off can be repeated, and an attachment under any other title is left alone. A source without it
   * cannot re-plan, and the board then keeps the plan it has. Throws when the tracker refuses.
   */
  detachPlan?(key: string, titles: readonly string[]): Promise<void>;
  /**
   * Move the ticket to the state named `state` as a worker starts implementing it, when it has not started yet. A ticket already started, or
   * finished, is left where it is, and `moved` is null. When it moves, `moved` is the state it was in and the one it is in now, so the board can
   * put it back. A team with no state of that name keeps the ticket's state, and the returned note says so; the note is null otherwise. A source
   * without it moves nothing. Throws when the tracker refuses.
   */
  moveToWorkingState?(key: string, state: string): Promise<Readonly<{ moved: StateMove | null; note: string | null }>>;
  /**
   * Put a ticket the board moved back in the state it was in, `move.from`, but only while it is still in `move.to`: a person who has moved it
   * since has moved it on, and it is left alone. A team that no longer has the state `move.from` keeps the ticket's state, and the returned note
   * says so; the note is null otherwise. A source without it cannot undo a move. Throws when the tracker refuses.
   */
  restoreState?(key: string, move: StateMove): Promise<string | null>;
  /**
   * Undo a completion the tracker's own integration made, and leave a person's alone (contract 1.5, A11-178). A pull request that merges can complete its ticket although its body declared it
   * partial, because the integration reads a closing word anywhere in the body. When the ticket is in a completed state, the tracker finds out who moved it there: the integration, a person, or
   * neither it can tell. For the integration it moves the ticket back to the state it was in before that move and posts `comment`, and answers `reopened` with the move. For a person it changes
   * nothing and posts nothing. A ticket that is not completed answers `by: "none"`. The move back happens only if the ticket is in the state the integration put it in when the tracker reads it, as
   * {@link restoreState}'s does. A source without it cannot undo one. Throws when the tracker refuses or cannot be asked.
   */
  undoAutomaticCompletion?(key: string, comment: string): Promise<AutomaticCompletionUndo>;
  /**
   * Record in the tracker that each of `blockerKeys` blocks the ticket `key`, as "blocked by" reads it back. A relation the tracker already has
   * is not made again, so an attempt that was cut off can be repeated. A source without it records no order. Throws when the tracker refuses.
   */
  addBlockers?(key: string, blockerKeys: readonly string[]): Promise<void>;
  /**
   * The words the tracker reads a pull request's body by. A source without them is read by {@link DEFAULT_KEYWORDS}, so the brief and `pr:open` name
   * the same words the tracker does.
   */
  keywords?: Keywords;
  /**
   * Complete a ticket the tracker has not finished: move the ticket to its team's completed state and post `comment` on it. Used once a pull request of
   * the run that worked it merged and its body did not complete it, and once a worker's `done` verified every Done-when item (A11-91). A ticket already
   * completed, canceled or a duplicate is left alone, with no comment, so a call that races the tracker's own completion does nothing. A team with no
   * completed state keeps the ticket where it is, and the returned note says so; it is null otherwise. A source without it leaves completion to the
   * tracker. Throws when the tracker refuses.
   */
  complete?(key: string, comment: string): Promise<string | null>;
  /**
   * Post `body` as a comment on the ticket, whatever state it is in, and change nothing else (A11-173). One call posts one comment. Used for the After-merge checks of a ticket
   * the tracker completed itself, which {@link complete} leaves alone with no comment. A source without it posts none. Throws when the tracker refuses.
   */
  comment?(key: string, body: string): Promise<void>;
  /**
   * Write a ticket's title and description, the fields given and no others, once a person has applied a worker's proposed edit to it (A11-91). A
   * source without it cannot apply one. Throws when the tracker refuses.
   */
  updateTicketText?(key: string, text: Readonly<{ title?: string; description?: string }>): Promise<void>;
  /**
   * Record in the tracker that `claimant` holds the ticket, as a run starts on it (A11-168). The claimant is the instance's name (`claimantOf(settings)`). Nothing is
   * written when the ticket's latest claim already names this claimant, so a ticket worked in nine steps carries one claim. Throws when the tracker refuses. A source
   * without it records no claim, and the board's log says so once a run's claim fails.
   */
  claim?(key: string, claimant: string): Promise<void>;
  /**
   * The claimant each key's LATEST claim names, for the keys that carry one: a key with no claim is left out. A ticket is taken by another instance only when its latest claim
   * names someone else, so a ticket moved to In Progress by hand has none and is not taken (A11-168). Throws when the tracker cannot be asked, which a caller never reads as
   * "no claim".
   */
  claims?(keys: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /**
   * How many tickets the tracker counts against its plan's limit, and that limit (contract 1.11, A11-535): for Linear, every issue not archived, whatever its state, against its plan's issue limit. `limit` is null for a
   * tracker whose plan has none. A source without it is never counted, and the board reports no limit for it. Throws when the tracker cannot be asked.
   */
  activeTicketCount?(): Promise<ActiveCount>;
  /**
   * Every ticket that is completed or canceled, not archived, and closed before `closedBefore` (ms), with its open sub-issues counted (contract 1.11, A11-535). A source without it has nothing archived by the board.
   * Throws when the tracker cannot be asked.
   */
  closedTickets?(closedBefore: number): Promise<readonly ClosedTicket[]>;
  /**
   * Archive the ticket `key` (contract 1.11, A11-535): it leaves the tracker's count, and stays readable by key. Archiving one already archived is no error. Throws for a key the tracker has none of, and when the
   * tracker refuses.
   */
  archive?(key: string): Promise<void>;
}
