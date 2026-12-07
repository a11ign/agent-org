// @ts-check
// module: Linear's writes of tracker contract 1.10 (A11-476) -- file a ticket, move one to any state of its team, and relate two -- and 1.12's (A11-507): remove a relation
//
// A PERSON'S WRITES, THROUGH THE BOARD. `agent-org mcp`'s `file_ticket`, `set_state`, `link` and `unlink` reach these through the board's `/api/tracker/` routes and the enabled tracker's source; a run never does
// (the hook refuses the routes and the tools). Kept apart from `linear.ts`, which is long already; the calls it makes are `linear.ts`'s own, passed in as {@link LinearCalls}, so there is one way to Linear
// and no import cycle. Every value is a GraphQL variable, never written into a query's text.
import type { FiledTicket, LinkKind, NewTicket, Priority, StateMove, TicketSource } from "../../src/plugins/contracts/tracker.ts";
import type { PickScope } from "../../src/ticket-mode/settings.ts";

/** The calls to Linear these writes make, as `linear.ts` makes them: a GraphQL query, a ticket's fields by key (null when there is none), a state move, and what a key that matched nothing says. */
export type LinearCalls = Readonly<{
  query: <T>(text: string, variables: Record<string, unknown>) => Promise<T>;
  issue: <T>(identifier: string, fields: string) => Promise<T | null>;
  setState: (identifier: string, id: string, stateId: string, state: string) => Promise<void>;
  noMatchFor: (identifier: string) => string;
}>;

/** What filing needs beyond the call: the instance's ticket label (the tracker block's `ticketLabel`, null when unset) and the board's `tickets.pick` scope. */
export type Filing = Readonly<{ ticketLabel: string | null; pick: PickScope }>;

/** Linear's number for each priority the form names: the manifest's `writer.priorities`, which `tracker-writes.test.ts` holds this to. */
export const LINEAR_PRIORITIES: Readonly<Record<Priority, number>> = Object.freeze({ urgent: 1, high: 2, medium: 3, low: 4, none: 0 });

/** The setting the ticket label is read from, as a refusal names it. */
const LABEL_SETTING = "tickets.providers.tracker.ticketLabel";

type Team = Readonly<{ id: string; key: string }>;

/**
 * The labels a ticket filed without a parent can be given (A11-500): those of the team {@link teamOfWorkspace} picks, its own and the workspace's, one name per label, so a name the team and the workspace both hold
 * is there twice, without a group, which no ticket is given. Doctor's `ticket label` row reads them. THROWS as filing does when no team is left, and when Linear refuses.
 */
export async function filingLabels(calls: LinearCalls, pick: PickScope): Promise<Readonly<{ team: string; labels: readonly string[] }>> {
  const team = await teamOfWorkspace(calls, pick);
  const { issueLabels }: { issueLabels: { nodes: { name: string; isGroup: boolean }[] } } = await calls.query(
    "query($id: ID!) { issueLabels(first: 250, filter: { or: [{ team: { id: { eq: $id } } }, { team: { null: true } }] }) { nodes { name isGroup } } }", { id: team.id });
  return { team: team.key, labels: issueLabels.nodes.filter(({ isGroup }) => !isGroup).map(({ name }) => name) };
}

/** The team `pick` names, or the workspace's only team; THROWS a sentence naming `tickets.pick.team` when neither is there. */
async function teamOfWorkspace(calls: LinearCalls, pick: PickScope): Promise<Team> {
  if (typeof pick === "object" && "team" in pick) return teamKeyed(calls, pick.team);
  const { teams }: { teams: { nodes: Team[] } } = await calls.query("query { teams(first: 2) { nodes { id key } } }", {});
  if (teams.nodes.length === 1) return teams.nodes[0];
  throw new Error(`the ticket has no parent, tickets.pick names no team, and the workspace has ${teams.nodes.length === 0 ? "no team" : "more than one team"}: give a parent, or set tickets.pick.team`);
}

/** The team whose key is `key`, asked through `calls`; THROWS when Linear has none by it. */
async function teamKeyed(calls: LinearCalls, key: string): Promise<Team> {
  const { teams }: { teams: { nodes: Team[] } } = await calls.query("query($key: String!) { teams(first: 1, filter: { key: { eq: $key } }) { nodes { id key } } }", { key });
  if (teams.nodes.length === 0) throw new Error(`Linear has no team with the key ${key} (tickets.pick.team): nothing was filed`);
  return teams.nodes[0];
}

type Stateful = { id: string; state: { name: string }; team: { states: { nodes: { id: string; name: string }[] } } };

/** How a relation reads between two keys. */
const RELATION_WORDS: Readonly<Record<LinkKind, string>> = { blocks: "blocks", related: "is related to", duplicate: "is a duplicate of" };

type Related = {
  id: string; relations: { nodes: { id?: string; type: string; relatedIssue: { identifier: string } }[] }; inverseRelations: { nodes: { id?: string; type: string; issue: { identifier: string } }[] };
};

/** The fields a relation is found by, both ways, archived tickets included. */
const RELATED_FIELDS = "id relations(includeArchived: true) { nodes { type relatedIssue { identifier } } } inverseRelations(includeArchived: true) { nodes { type issue { identifier } } }";
/** {@link RELATED_FIELDS} with each relation's id, which a removal deletes it by (A11-507). */
const RELATED_FIELDS_WITH_IDS = "id relations(includeArchived: true) { nodes { id type relatedIssue { identifier } } } inverseRelations(includeArchived: true) { nodes { id type issue { identifier } } }";

/** Contract 1.10's writes of the Linear source, and 1.12's removal of a relation, over `calls`, filing with `filing`. */
export const trackerWritesOf = (calls: LinearCalls, filing: Filing): Required<Pick<TicketSource, "createTicket" | "setState" | "link" | "unlink">> => ({
  createTicket: (input) => createTicketIn(calls, input, filing),
  setState: (identifier, state) => setStateOf(calls, identifier, state),
  link: (identifier, other, kind) => linkIssues(calls, identifier, other, kind),
  unlink: (identifier, other, kind) => unlinkIssues(calls, identifier, { other, kind }),
});

/**
 * Remove, through `calls`, the relation of `kind` between `identifier` and `other` that {@link linkIssues} would have made (contract 1.12), found by the rule {@link alreadyLinked} reads: `blocks` and `duplicate` stored on
 * `identifier`, `related` on either ticket. A relation Linear does not have writes nothing and answers `removed: false`. THROWS for a key with no ticket and when Linear refuses.
 */
export async function unlinkIssues(calls: LinearCalls, identifier: string, { other, kind }: Readonly<{ other: string; kind: LinkKind }>): Promise<Readonly<{ removed: boolean }>> {
  const found = await calls.issue<Related>(identifier, RELATED_FIELDS_WITH_IDS);
  if (found === null) throw new Error(calls.noMatchFor(identifier));
  if ((await calls.issue<{ id: string }>(other, "id")) === null) throw new Error(calls.noMatchFor(other));
  const id = relationId(found, other, kind);
  if (id === null) return { removed: false };
  const { issueRelationDelete }: { issueRelationDelete: { success: boolean } } = await calls.query("mutation($id: String!) { issueRelationDelete(id: $id) { success } }", { id });
  if (!issueRelationDelete.success) throw new Error(`Linear did not remove the relation: ${identifier} ${RELATION_WORDS[kind]} ${other}`);
  return { removed: true };
}

/**
 * Relate `identifier` to `other` (contract 1.10): `blocks` stores "identifier blocks other" and `duplicate` "identifier is a duplicate of other", each on `identifier` with `other` as the related ticket, the way
 * `addBlockers` stores a blocker. A relation Linear already has writes nothing and answers `added: false`. THROWS for a key with no ticket and when Linear refuses.
 */
export async function linkIssues(calls: LinearCalls, identifier: string, other: string, kind: LinkKind): Promise<Readonly<{ added: boolean }>> {
  const found = await calls.issue<Related>(identifier, RELATED_FIELDS);
  if (found === null) throw new Error(calls.noMatchFor(identifier));
  const target = await calls.issue<{ id: string }>(other, "id");
  if (target === null) throw new Error(calls.noMatchFor(other));
  if (alreadyLinked(found, other, kind)) return { added: false };
  const { issueRelationCreate }: { issueRelationCreate: { success: boolean } } = await calls.query(
    "mutation($issueId: String!, $relatedIssueId: String!, $type: IssueRelationType!) { issueRelationCreate(input: { issueId: $issueId, relatedIssueId: $relatedIssueId, type: $type }) { success } }",
    { issueId: found.id, relatedIssueId: target.id, type: kind });
  if (!issueRelationCreate.success) throw new Error(`Linear did not record that ${identifier} ${RELATION_WORDS[kind]} ${other}`);
  return { added: true };
}

/** Whether `found` already has the relation of `kind` to `other`: `blocks` and `duplicate` are stored on the ticket they start from, and `related` may be stored on either. PURE. */
export const alreadyLinked = (found: Pick<Related, "relations" | "inverseRelations">, other: string, kind: LinkKind): boolean => relationOf(found, other, kind) !== undefined;

/** The id of the relation of `kind` to `other` that {@link alreadyLinked} finds on `found`, or null when it has none. PURE. */
const relationId = (found: Pick<Related, "relations" | "inverseRelations">, other: string, kind: LinkKind): string | null => relationOf(found, other, kind)?.id ?? null;

/** The relation of `kind` between `found` and `other`: stored on `found`, or for `related` on either ticket. Undefined when there is none. PURE. */
function relationOf(found: Pick<Related, "relations" | "inverseRelations">, other: string, kind: LinkKind): Readonly<{ id?: string }> | undefined {
  const outward = found.relations.nodes.find(({ type, relatedIssue }) => type === kind && relatedIssue.identifier === other);
  if (outward !== undefined || kind !== "related") return outward;
  return found.inverseRelations.nodes.find(({ type, issue }) => type === kind && issue.identifier === other);
}

/** Move `identifier` to its team's state named `state`, whatever it is in now (contract 1.10). A ticket already there writes nothing. THROWS for a name the team lacks, listing its states, and for no ticket. */
export async function setStateOf(calls: LinearCalls, identifier: string, state: string): Promise<StateMove> {
  const found = await calls.issue<Stateful>(identifier, "id state { name } team { states { nodes { id name } } }");
  if (found === null) throw new Error(calls.noMatchFor(identifier));
  const from = found.state.name;
  if (from === state) return { from, to: state };
  const target = found.team.states.nodes.find(({ name }) => name === state);
  if (target === undefined) throw new Error(`${identifier}'s team has no state named ${state}: its states are ${found.team.states.nodes.map(({ name }) => name).join(", ")}`);
  await calls.setState(identifier, found.id, target.id, state);
  return { from, to: state };
}

/**
 * File `input` as a new ticket with the instance's ticket label, in the team {@link teamFor} picks (contract 1.10). THROWS, having filed nothing, when the label setting is unset, the team has no such label, no team is
 * left, or Linear refuses.
 */
export async function createTicketIn(calls: LinearCalls, input: NewTicket, filing: Filing): Promise<FiledTicket> {
  const label = filing.ticketLabel;
  if (label === null) throw new Error(`${LABEL_SETTING} is not set, so the ticket would have no ticket label: set it to the label tickets are filed with, such as Ticket mode`);
  const { team, parentId } = await teamFor(calls, input.parent, filing.pick);
  const labelId = await labelFor(calls, label, team);
  const { issueCreate }: { issueCreate: { success: boolean; issue: { identifier: string; url: string } | null } } = await calls.query(
    "mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }",
    { input: { teamId: team.id, title: input.title, description: input.description, priority: LINEAR_PRIORITIES[input.priority], labelIds: [labelId], ...(parentId === null ? {} : { parentId }) } });
  if (!issueCreate.success || issueCreate.issue === null) throw new Error(`Linear did not file the ticket "${input.title}"`);
  return { key: issueCreate.issue.identifier, url: issueCreate.issue.url, team: team.key, label };
}

/** The team a new ticket is filed in, in the writer brief's order (A11-267): the parent's, else the team `tickets.pick` names, else the workspace's only team. THROWS when none is left. */
async function teamFor(calls: LinearCalls, parent: string | null, pick: PickScope): Promise<Readonly<{ team: Team; parentId: string | null }>> {
  if (parent === null) return { team: await teamOfWorkspace(calls, pick), parentId: null };
  const found = await calls.issue<{ id: string; team: Team }>(parent, "id team { id key }");
  if (found === null) throw new Error(calls.noMatchFor(parent));
  return { team: found.team, parentId: found.id };
}

/** The id of the label named `name` that `team` can use: the team's own, else the workspace's. THROWS a sentence naming the setting when there is none. */
async function labelFor(calls: LinearCalls, name: string, team: Team): Promise<string> {
  const { issueLabels }: { issueLabels: { nodes: { id: string; team: { id: string } | null }[] } } = await calls.query(
    "query($name: String!) { issueLabels(first: 50, filter: { name: { eq: $name } }) { nodes { id team { id } } } }", { name });
  const usable = issueLabels.nodes.find((label) => label.team?.id === team.id) ?? issueLabels.nodes.find((label) => label.team === null);
  if (usable === undefined) throw new Error(`team ${team.key} has no label named ${name} (${LABEL_SETTING}): nothing was filed`);
  return usable.id;
}
