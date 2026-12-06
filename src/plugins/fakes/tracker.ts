// @ts-check
// module: the in-memory tracker (A11-158) -- the reference that passes `runTrackerConformance`, and what core's tests use in place of Linear
//
// IT HOLDS TICKETS AND NOTHING ELSE. A test seeds them (`seed`), and reads what the board did to them (`ticketOf`, `comments`, `calls`) rather than what core believes it did.
// It implements every optional operation, so a test of the board's planning, ordering or completion has a tracker that takes part; a test of a tracker that has none builds
// its own object, which is a `TicketSource` too.
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { DEFAULT_KEYWORDS, type ActiveCount, type Assignee, type AutomaticCompletionUndo, type Blocker, type FiledTicket, type LinkKind, type NewTicket, type People, type PullState, type ScopePage, type StateMove, type Ticket, type TicketComment, type TicketSource, type TrackerWriting } from "../contracts/tracker.ts";

/**
 * What the fake declares a new-ticket run files with (contract 1.1): tools of an `mcp__fake__` server, the numbers the contract names, and refusals worded like a real tracker's.
 * A core test of the writer, the hook or the brief builds on this, so it names no real tracker.
 */
export const FAKE_TRACKER_WRITING: TrackerWriting = Object.freeze({
  label: "Fake",
  createTool: "mcp__fake__create_ticket",
  attachTools: ["mcp__fake__prepare_upload", "mcp__fake__attach_upload"],
  filingTools: "^mcp__fake__(?:create_ticket|prepare_upload|attach_upload|attach_file)$",
  refusedInputs: [
    { input: "id", refusal: "is called with an id, which updates an existing ticket: a new-ticket run creates tickets and never updates one" },
    { input: "blocks", refusal: "is called with blocks, which writes a relation on another ticket: a new-ticket run sets parentId, blockedBy and relatedTo only" },
  ],
  attachTicketInput: "ticket",
  createdKey: Object.freeze({ wrapper: "ticket", fields: ["key"] }),
  priorities: Object.freeze({ urgent: 1, high: 2, medium: 3, low: 4, none: 0 }),
  readTools: ["mcp__fake__get_ticket"],
  briefNote: "Use the `mcp__fake__` tools.",
});

/**
 * What the fake files a ticket with (contract 1.10): the instance's ticket label (the tracker block's `ticketLabel`, or null when it is unset), the team `tickets.pick` names (or null), the workspace's teams,
 * and the labels each team has. A test changes them with `setFiling`.
 */
export type FakeFiling = { ticketLabel: string | null; pickTeam: string | null; teams: string[]; labels: Record<string, string[]> };

/** The states every team of the fake has, by name, with the type the tracker gives each (contract 1.10's `setState` moves by name). */
export const FAKE_STATES: readonly Readonly<{ name: string; type: string }>[] = Object.freeze([
  { name: "Backlog", type: "backlog" }, { name: "Todo", type: "unstarted" }, { name: "In Progress", type: "started" },
  { name: "Done", type: "completed" }, { name: "Canceled", type: "canceled" }, { name: "Duplicate", type: "duplicate" },
]);

/** A relation `link` recorded (contract 1.10): from the ticket it was asked on, to the other, of a kind. */
export type FakeRelation = Readonly<{ key: string; other: string; kind: LinkKind }>;

/** Who moved a ticket into its completed state, and the state it left (A11-178): what the fake's `undoAutomaticCompletion` reads, as the tracker's history is read. */
type Completion = { by: "integration" | "person"; from: string; fromType: string };

/** A ticket as the fake holds it: the board's ticket, with the state type the tracker would name and the relations the fake records. */
type Held = {
  ticket: Ticket; statusType: string; blockedBy: string[]; pulls: Record<string, PullState>; titles: Record<string, string>; files: { name: string; text: string }[]; discussion: TicketComment[]; claimant?: string; completion?: Completion;
  /** Whether `archive` archived it (contract 1.11): it leaves the count, and is still read by key. */
  archived?: boolean;
  /** When it closed (ms), as `closeAt` set it. A ticket closed otherwise closed at the fake's epoch. */
  closedAt?: number;
};
type Tickets = Map<string, Held>;

const ME: Assignee = { id: "fake-me", name: "Fake Person" };
const FINISHED = ["completed", "canceled"];
/** The time the fake gives a ticket nobody has edited. */
const EPOCH = "2026-01-01T00:00:00.000Z";

const heldOf = (held: Tickets, key: string): Held => {
  const entry = held.get(key);
  if (entry === undefined) throw new RangeError(`fake tracker: no ticket ${JSON.stringify(key)}`);
  return entry;
};

const isOpen = ({ statusType }: Held): boolean => !FINISHED.includes(statusType);

/** The state types of a ticket that has not started (contract 1.13): what `labelled` lists. */
const NOT_STARTED = ["backlog", "unstarted"];

export function createFakeTracker(seed: readonly Ticket[] = []) {
  const held: Tickets = new Map();
  const comments: { key: string; text: string }[] = [];
  const calls: string[] = [];
  const claimed: { key: string; claimant: string }[] = [];
  const relations: FakeRelation[] = [];
  const filing: FakeFiling = { ticketLabel: "Ticket mode", pickTeam: null, teams: ["FAKE"], labels: { FAKE: ["Ticket mode"] } };
  const plan: { limit: number | null } = { limit: null };
  const hold = (ticket: Ticket) => held.set(ticket.key, { ticket, statusType: ticket.statusType ?? "unstarted", blockedBy: [], pulls: {}, titles: {}, files: [], discussion: [] });
  seed.forEach(hold);
  const source: TicketSource = { ...readsOf(held, calls, comments), ...projectReadsOf(held), ...labelledReadOf(held, calls), ...writesOf(held, comments, claimed), ...filingOf(held, filing, relations, hold), ...upkeepOf(held, plan), keywords: DEFAULT_KEYWORDS };
  return Object.assign(source, upkeepControlsOf(held, plan), {
    /** Add a ticket, or replace the one with its key. */
    seed: hold,
    /** The ticket as the fake holds it now, or undefined. */
    ticketOf: (key: string): Ticket | undefined => held.get(key)?.ticket,
    /** Record a pull request on a ticket, as the tracker would link it, with its title when the tracker has one (contract 1.6). */
    linkPull(key: string, url: string, state: PullState, title?: string) {
      heldOf(held, key).pulls[url] = state;
      if (title !== undefined) heldOf(held, key).titles[url] = title;
    },
    /** Name a file as uploaded to a ticket, with its text, for `download` to write and return. */
    attach(key: string, file: string, text = "") {
      heldOf(held, key).files.push({ name: file, text });
    },
    /** A comment a person wrote on a ticket (contract 1.8), which `readComments` gives back. Records no write of the board's. */
    discuss(key: string, comment: TicketComment) {
      heldOf(held, key).discussion.push(comment);
    },
    /** Complete a ticket as the tracker's own integration or as a person would, remembering the state it left, which `undoAutomaticCompletion` reads (A11-178). */
    completeAs(key: string, by: Completion["by"]) {
      const entry = heldOf(held, key);
      Object.assign(entry, completedBy(entry, by));
    },
    /** Set the claimant of a ticket's latest claim, as another instance's `claim` would have left it, or clear it with `undefined`. Records no write. */
    setClaimant(key: string, claimant: string | undefined) {
      heldOf(held, key).claimant = claimant;
    },
    /** Change what tickets are filed with (contract 1.10): the ticket label setting, `tickets.pick`'s team, the workspace's teams and each team's labels. */
    setFiling(change: Partial<FakeFiling>) {
      Object.assign(filing, change);
    },
    /** Every relation `link` recorded and `unlink` has not removed, in order: a relation already recorded is not recorded again. */
    relations,
    comments,
    /** Every claim the fake wrote, in order: a `claim` that found its claimant already the latest writes none. */
    claimed,
    calls,
  });
}

/**
 * Contract 1.13's `labelled`: the tickets that carry the label and have not started, in the order they were seeded. The call is recorded in `calls`, as the reads are.
 * @param held the tickets the fake holds, each with its state's type
 * @param calls the list the call is recorded in
 */
function labelledReadOf(held: Tickets, calls: string[]): Pick<TicketSource, "labelled"> {
  return {
    labelled: async (label) => {
      calls.push(`labelled ${label}`);
      return [...held.values()].filter((entry) => NOT_STARTED.includes(entry.statusType) && (entry.ticket.labels ?? []).some((each) => each.name === label)).map(({ ticket, statusType }) => ({ ...ticket, statusType }));
    },
  };
}

/** Contract 1.10's writes: file a ticket, move one to any state by name, and relate two; and 1.12's removal of a relation. Each refuses as Linear's does and writes nothing when it refuses. */
function filingOf(held: Tickets, filing: FakeFiling, relations: FakeRelation[], hold: (ticket: Ticket) => void): Pick<TicketSource, "createTicket" | "setState" | "link" | "unlink"> {
  let next = 1;
  return {
    async createTicket(input: NewTicket): Promise<FiledTicket> {
      const team = teamFor(held, filing, input.parent);
      const label = labelFor(filing, team);
      // The next number no ticket holds, so a filed ticket never replaces a seeded one.
      while (held.has(`FAKE-${next}`)) next += 1;
      const key = `FAKE-${next}`;
      next += 1;
      hold(fakeTicket(key, { title: input.title, description: input.description, team, parent: input.parent, priority: FAKE_TRACKER_WRITING.priorities[input.priority], labels: [{ name: label, group: null }] }));
      return { key, url: `https://tracker.example.invalid/${key}`, team, label };
    },
    async setState(key, state): Promise<StateMove> {
      const entry = heldOf(held, key);
      const target = FAKE_STATES.find(({ name }) => name === state);
      if (target === undefined) throw new Error(`${key}'s team has no state named ${state}: its states are ${FAKE_STATES.map(({ name }) => name).join(", ")}`);
      const from = entry.ticket.status;
      if (from !== state) Object.assign(entry, withStatus(entry, target.name, target.type));
      return { from, to: state };
    },
    async link(key, other, kind) {
      heldOf(held, key);
      const blocked = heldOf(held, other);
      if (relations.some((relation) => relation.key === key && relation.other === other && relation.kind === kind)) return { added: false };
      relations.push({ key, other, kind });
      // "key blocks other" is read back as other's blocker, as `addBlockers` records it.
      if (kind === "blocks" && !blocked.blockedBy.includes(key)) blocked.blockedBy.push(key);
      return { added: true };
    },
    unlink: async (key, other, kind) => ({ removed: unlinkHeld(held, relations, { key, other, kind }) }),
  };
}

/**
 * Remove from `relations` the relation `asked` names, as `link` would have made it (contract 1.12): `related` from whichever ticket it was asked on, and `blocks` also from the other ticket's blockers in `held`, as
 * `addBlockers` records it. Whether there was one to remove. THROWS for a key the fake holds none of.
 */
function unlinkHeld(held: Tickets, relations: FakeRelation[], asked: FakeRelation): boolean {
  heldOf(held, asked.key);
  const blocked = heldOf(held, asked.other);
  const matches = (relation: FakeRelation): boolean => relation.kind === asked.kind
    && ((relation.key === asked.key && relation.other === asked.other) || (asked.kind === "related" && relation.key === asked.other && relation.other === asked.key));
  const before = relations.length;
  relations.splice(0, relations.length, ...relations.filter((relation) => !matches(relation)));
  const blocker = asked.kind === "blocks" ? blocked.blockedBy.indexOf(asked.key) : -1;
  if (blocker !== -1) blocked.blockedBy.splice(blocker, 1);
  return relations.length < before || blocker !== -1;
}

/** A ticket with every required field, for a test to seed: only what it names differs. */
export function fakeTicket(key: string, over: Partial<Ticket> = {}): Ticket {
  return { key, title: `Ticket ${key}`, description: `The description of ${key}.`, url: `https://tracker.example.invalid/${key}`, branch: `admin/${key.toLowerCase()}`,
    status: "Todo", statusOrder: 1, team: "FAKE", project: null, priority: 0, parent: null, ...over };
}

/** The fields of `entry` once in `status`, of `statusType`. PURE. */
const withStatus = (entry: Held, status: string, statusType: string): Partial<Held> => ({ ticket: { ...entry.ticket, status, statusType }, statusType });

/** What a test sets and reads of the fake's contract 1.11 upkeep (A11-535). */
export type FakeUpkeepControls = Readonly<{
  /** Close the ticket `key` in `statusType` (completed or canceled) at `at` (ms), as the tracker would have recorded it. */
  closeAt: (key: string, statusType: "completed" | "canceled", at: number) => void;
  /** Whether `archive` archived the ticket `key`. */
  isArchived: (key: string) => boolean;
  /** Set the plan's `limit` that `activeTicketCount` answers: null, the default, for a plan with none. */
  setLimit: (limit: number | null) => void;
}>;

/** The upkeep's controls over `held`, with the plan's limit kept in `plan`. */
function upkeepControlsOf(held: Tickets, plan: { limit: number | null }): FakeUpkeepControls {
  return {
    closeAt: (key, statusType, at) => Object.assign(heldOf(held, key), closedAs(heldOf(held, key), statusType, at)),
    isArchived: (key) => heldOf(held, key).archived === true,
    setLimit: (limit) => Object.assign(plan, { limit }),
  };
}

/** The fields of `entry` once closed in `statusType` at `at`. PURE. */
const closedAs = (entry: Held, statusType: "completed" | "canceled", at: number): Partial<Held> => ({
  ticket: { ...entry.ticket, status: statusType === "completed" ? "Done" : "Canceled", statusType }, statusType, closedAt: at,
});

/**
 * Contract 1.11's upkeep over `held`: the count of the tickets not archived against `plan`'s limit, the closed tickets not archived that closed before a time, each with its open sub-issues read from the tickets' `parent`,
 * and the archive of one. A ticket closed other than by `closeAt` closed at the fake's epoch.
 */
function upkeepOf(held: Tickets, plan: Readonly<{ limit: number | null }>): Pick<TicketSource, "activeTicketCount" | "closedTickets" | "archive"> {
  const kept = (): Held[] => [...held.values()].filter(({ archived }) => archived !== true);
  const closedOf = (entry: Held) => ({ key: entry.ticket.key, closedAt: entry.closedAt ?? Date.parse(EPOCH), openChildren: kept().filter((child) => child.ticket.parent === entry.ticket.key && isOpen(child)).length });
  return {
    activeTicketCount: async (): Promise<ActiveCount> => ({ active: kept().length, limit: plan.limit }),
    closedTickets: async (closedBefore) => kept().filter((entry) => !isOpen(entry)).map(closedOf).filter(({ closedAt }) => closedAt < closedBefore),
    archive: async (key) => { Object.assign(heldOf(held, key), { archived: true }); },
  };
}

/** The team a new ticket is filed in: the parent's, else `tickets.pick`'s, else the workspace's only team. THROWS the sentence Linear's does when none is left. */
function teamFor(held: Tickets, filing: FakeFiling, parent: string | null): string {
  if (parent !== null) return heldOf(held, parent).ticket.team;
  if (filing.pickTeam !== null) return filing.pickTeam;
  if (filing.teams.length === 1) return filing.teams[0];
  throw new Error(`the ticket has no parent, tickets.pick names no team, and the workspace has ${filing.teams.length} teams: give a parent, or set tickets.pick.team`);
}

/** The label a new ticket in `team` is given. THROWS the sentence Linear's does when the setting is unset or the team has no such label. */
function labelFor(filing: FakeFiling, team: string): string {
  const label = filing.ticketLabel;
  if (label === null) throw new Error("tickets.providers.tracker.ticketLabel is not set, so the ticket would have no ticket label: set it to the label tickets are filed with, such as Ticket mode");
  if (!(filing.labels[team] ?? []).includes(label)) throw new Error(`team ${team} has no label named ${label} (tickets.providers.tracker.ticketLabel): nothing was filed`);
  return label;
}

/** The fields of `entry` once completed as `by`, remembering the state it left, as the tracker's history does. PURE. */
const completedBy = (entry: Held, by: Completion["by"]): Partial<Held> => ({ completion: { by, from: entry.ticket.status, fromType: entry.statusType }, ...withStatus(entry, "Done", "completed") });

/** The writes: what the board does to a ticket. Each is idempotent where the contract says so. */
function writesOf(held: Tickets, comments: { key: string; text: string }[], claimed: { key: string; claimant: string }[]): Pick<TicketSource, "attachPlan" | "detachPlan" | "moveToWorkingState" | "restoreState" | "undoAutomaticCompletion" | "addBlockers" | "complete" | "comment" | "updateTicketText" | "claim"> {
  return {
    async attachPlan(key, files, state) {
      const entry = heldOf(held, key);
      for (const file of files) if (!entry.files.some(({ name }) => name === file)) entry.files.push({ name: file, text: "" });
      if (state !== null && entry.statusType === "unstarted") Object.assign(entry, withStatus(entry, state, "started"));
      return null;
    },
    async detachPlan(key, titles) {
      const entry = heldOf(held, key);
      entry.files = entry.files.filter(({ name }) => !titles.includes(name) && !titles.includes(basename(name)));
    },
    async moveToWorkingState(key, state) {
      const entry = heldOf(held, key);
      if (entry.statusType !== "unstarted") return { moved: null, note: null };
      const moved: StateMove = { from: entry.ticket.status, to: state };
      Object.assign(entry, withStatus(entry, state, "started"));
      return { moved, note: null };
    },
    async restoreState(key, move) {
      const entry = heldOf(held, key);
      if (entry.ticket.status === move.to) Object.assign(entry, withStatus(entry, move.from, "unstarted"));
      return null;
    },
    async undoAutomaticCompletion(key, comment): Promise<AutomaticCompletionUndo> {
      const entry = heldOf(held, key);
      if (entry.statusType !== "completed") return { reopened: null, by: "none", note: null };
      const { completion } = entry;
      if (completion === undefined) return { reopened: null, by: "unknown", note: `the fake has no record of who completed ${key}` };
      if (completion.by === "person") return { reopened: null, by: "person", note: null };
      const reopened: StateMove = { from: completion.from, to: entry.ticket.status };
      Object.assign(entry, withStatus(entry, completion.from, completion.fromType));
      delete entry.completion;
      comments.push({ key, text: comment });
      return { reopened, by: "integration", note: null };
    },
    async addBlockers(key, blockerKeys) {
      const entry = heldOf(held, key);
      for (const blocker of blockerKeys) if (!entry.blockedBy.includes(blocker)) entry.blockedBy.push(blocker);
    },
    async complete(key, comment) {
      const entry = heldOf(held, key);
      if (!isOpen(entry)) return null;
      comments.push({ key, text: comment });
      Object.assign(entry, completedBy(entry, "person"));
      return null;
    },
    async comment(key, body) {
      heldOf(held, key);
      comments.push({ key, text: body });
    },
    async claim(key, claimant) {
      const entry = heldOf(held, key);
      // Written only when the latest claim names someone else, as the contract says: a repeated claim is no new write.
      if (entry.claimant === claimant) return;
      entry.claimant = claimant;
      claimed.push({ key, claimant });
    },
    async updateTicketText(key, text) {
      const entry = heldOf(held, key);
      entry.ticket = { ...entry.ticket, ...(text.title === undefined ? {} : { title: text.title }), ...(text.description === undefined ? {} : { description: text.description }), updatedAt: new Date(Date.parse(entry.ticket.updatedAt ?? EPOCH) + 1000).toISOString() };
    },
  };
}

/** The reads: what the board lists, looks up and asks of the tracker. */
function readsOf(held: Tickets, calls: string[], comments: readonly { key: string; text: string }[]): Pick<TicketSource, "assigned" | "viewer" | "me" | "people" | "scoped" | "read" | "download" | "stateTypes" | "texts" | "readComments" | "pullStates" | "blockers" | "projectSummaries" | "claims"> {
  return {
    async assigned() {
      calls.push("assigned");
      return [...held.values()].filter(isOpen).map(({ ticket }) => ({ ...ticket, assignee: ME }));
    },
    viewer: async () => ME.name,
    me: async () => ME,
    async people(): Promise<People> {
      const open = [...held.values()].filter(isOpen).length;
      return { people: [{ ...ME, count: open }], unassigned: 0, total: open };
    },
    scoped: async (_scope: string, after: string | null): Promise<ScopePage> => ({ tickets: after === null ? [...held.values()].map(({ ticket }) => ticket) : [], next: null }),
    async read(key) {
      calls.push(`read ${key}`);
      return held.get(key)?.ticket ?? null;
    },
    async download(ticket, dir) {
      calls.push(`download ${ticket.key}`);
      // A ticket the fake was never seeded with has no files, as a core test that downloads for any ticket it queued expects. A file it holds is written into `dir`, as a download is.
      return (held.get(ticket.key)?.files ?? []).map(({ name, text }) => {
        const path = join(dir, name);
        writeFileSync(path, text);
        return path;
      });
    },
    stateTypes: async (keys) => new Map(keys.flatMap((key) => (held.has(key) ? [[key, heldOf(held, key).statusType] as const] : []))),
    texts: async (keys) => new Map(keys.flatMap((key) => (held.has(key) ? [[key, { description: heldOf(held, key).ticket.description, updatedAt: heldOf(held, key).ticket.updatedAt ?? EPOCH }] as const] : []))),
    // The people's comments, then the ones the board posted, written as the key's person at the fake's epoch, as a tracker lists every comment on the ticket.
    async readComments(key) {
      calls.push(`readComments ${key}`);
      const posted = comments.filter((comment) => comment.key === key).map(({ text }): TicketComment => ({ author: ME.name, createdAt: EPOCH, body: text }));
      return { comments: [...heldOf(held, key).discussion, ...posted], complete: true };
    },
    // A copy, as a tracker answers a read: a pull request linked after the read must not change what the board recorded from it.
    pullStates: async (keys) => new Map(keys.flatMap((key) => (held.has(key) ? [[key, { ...heldOf(held, key).pulls }] as const] : []))),
    async blockers(keys) {
      const blockerOf = (blocker: string): Blocker => {
        const { statusType, ticket, pulls, titles } = heldOf(held, blocker);
        return { key: blocker, state: statusType, status: ticket.status, pulls, ...(Object.keys(titles).length === 0 ? {} : { titles }) };
      };
      return new Map(keys.flatMap((key): [string, Blocker[]][] => (held.has(key) ? [[key, heldOf(held, key).blockedBy.map(blockerOf)]] : [])));
    },
    claims: async (keys) => new Map(keys.flatMap((key) => (held.get(key)?.claimant === undefined ? [] : [[key, held.get(key)!.claimant!] as const]))),
    projectSummaries: async (keys) => new Map(keys.flatMap((key) => (held.get(key)?.ticket.projectSummary === undefined ? [] : [[key, held.get(key)!.ticket.projectSummary!] as const]))),
  };
}

/** The project picker's reads (contract 1.9): the projects the open tickets are in, a project's open tickets as one page, and a search of the open tickets by key or by words of the title. */
function projectReadsOf(held: Tickets): Pick<TicketSource, "projects" | "projectPage" | "search"> {
  const open = (): Ticket[] => [...held.values()].filter(isOpen).map(({ ticket }) => ticket);
  const every = (): Ticket[] => [...held.values()].map(({ ticket }) => ticket);
  return {
    projects: async () => [...new Set(open().flatMap(({ project }) => (project === null ? [] : [project])))].sort().map((name) => ({ id: `project-${name}`, name })),
    projectPage: async (project, after) => ({ tickets: after === null ? open().filter((ticket) => ticket.project === project) : [], next: null }),
    // With `closed: true` (contract 1.10) a completed, canceled or duplicate ticket is found too.
    async search(text, options = {}) {
      const term = text.trim().toLowerCase();
      return term === "" ? [] : (options.closed === true ? every() : open()).filter(({ key, title }) => key.toLowerCase() === term || title.toLowerCase().includes(term));
    },
  };
}
