// @ts-check
// THE GITHUB ADAPTER OF THE TICKET PORT (ADR 0046; agent-org#484; moved into the GitHub plugin by A11-160). The one place a label string is written or compared on the port's behalf: ADR 0046
// decision 5's table is `stateTables`, `STATUS_OF` and `labelOfFlag` below.
//
// IT NEVER SPAWNS ANYTHING ITSELF. `run` is handed in -- the gate's `defaultRun`, with its timeout, its identity and its call census -- so a read made here is counted and bounded exactly as the read
// it replaced was, and a test hands a stub. WHAT CORE OWNS reaches it as `helpers` (the project's vocabulary and board, how a row's waits are read, how GitHub's pool is read), since a plugin imports
// core's types only (ADR 0001): they are asked when an adapter is built, never when the module loads.
import type { ApiBudget, ChangeRef, Decision, EventFilter, ItemEvent, ItemRef, ItemRelations, OpenItemSummary, PortEvent,
  StateChange, TicketFlag, TicketItem, TicketState } from "../../../src/ticket-port/port.ts";
import type { GithubAdapterOptions, GithubTicketAdapter, RowsHelpers } from "../../../src/plugins/contracts/code-host-rows.ts";

export type { GithubAdapterOptions, GithubTicketAdapter };

export const TRACKER = "github";

// --- ADR 0046 decision 5: the labels-as-state conventions, as ONE table

const PARKED = "parked";

/** The labels that carry state, from the project's vocabulary: label to state and state to label. */
type StateTables = Readonly<{ stateLabel: Readonly<Partial<Record<TicketState, string>>>; stateOfLabel: ReadonlyMap<string, TicketState> }>;

/** The board Status each state is written as. `null` is a state the board has no option the code writes today (`board-status-health.ts`'s `WRITTEN_STATUSES`). */
const STATUS_OF: Readonly<Record<TicketState, string | null>> = Object.freeze({
  backlog: "Backlog", ready: "Ready", "in-progress": "In progress", "in-review": null, done: "Done", parked: null,
});
const STATE_OF_STATUS = new Map<string, TicketState>([["Backlog", "backlog"], ["Ready", "ready"], ["In progress", "in-progress"],
  ["In review", "in-review"], ["Done", "done"], ["Parked", "parked"]]);

const CHAIRMAN_PRIORITY_LABEL = "priority:chairman";
/** The port's own spelling of `lane:<owner>` (ADR 0046 decision 1). The label's prefix is the project's (`LANE_PREFIX`), so the two may differ. */
const LANE_FLAG_PREFIX = "lane:";

// --- the reads

/**
 * Every open row's board membership, in an answer this tick already pays for (#2075, #3448): one connection query carries each row's OWN
 * `projectItems`, never the board listing, which lags minutes behind an add.
 */
export const OPEN_ITEMS_QUERY = `
  query($owner: String!, $name: String!, $after: String) {
    # #3448: THE ACCOUNT AND ITS GRAPHQL BUDGET, IN AN ANSWER THIS TICK ALREADY PAYS FOR. \`rateLimit\` is never charged, so the pool-low signal costs no point.
    viewer { login }
    rateLimit { limit remaining resetAt }
    repository(owner: $owner, name: $name) {
      issues(states: OPEN, first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          number title createdAt
          projectItems(first: 10) { totalCount nodes { project { number } } }
        }
      }
    }
  }
`;

/** The pages `readOpenItems` will walk. Beyond this it returns `null`: a partial list is not a reading. */
const OPEN_ITEMS_MAX_PAGES = 10;

/** One item, with what `TicketItem` carries: the labels, the board Status, its relations and the tail of its timeline. */
export const ITEM_QUERY = `
  query($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) {
      issue(number: $number) {
        number title body state createdAt author { login }
        labels(first: 100) { nodes { name } }
        projectItems(first: 10) { nodes { project { number } fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }
        parent { number repository { nameWithOwner } }
        subIssues(first: 50) { nodes { number repository { nameWithOwner } } }
        blockedBy(first: 50) { nodes { number state repository { nameWithOwner } } }
        closedByPullRequestsReferences(first: 10) { nodes { number repository { nameWithOwner } } }
        timelineItems(last: 30, itemTypes: [LABELED_EVENT, UNLABELED_EVENT, ISSUE_COMMENT]) {
          nodes {
            __typename
            ... on LabeledEvent { createdAt actor { login } label { name } }
            ... on UnlabeledEvent { createdAt actor { login } label { name } }
            ... on IssueComment { createdAt author { login } body }
          }
        }
      }
    }
  }
`;

/** The `<!-- decided-by: ... -->` line `plugins/github/wrapper/gh` appends to a comment (agent-org#486), in the same grammar, so a posted decision is never stamped twice. */
const DECIDED_BY = /<!--\s*decided-by:/;
const HEADER_WORD = /^[A-Za-z0-9._-]{1,64}$/;

/** What core owns of row mode that the adapter reads: the project's labels and the tables built from them, its board, how waits are read and how GitHub's pool is read. */
type Vocab = Readonly<{ labels: RowsHelpers["labels"]; tables: StateTables; board: RowsHelpers["board"]; waits: RowsHelpers["waits"]; pool: RowsHelpers["pool"] }>;

/** What the adapter's functions read a repository through: the `gh` seam, the repository's owner and name, the Status write and the vocabulary. */
type Repo = Readonly<{
  run: (args: string[]) => string;
  scope: string;
  owner: string;
  name: string;
  chairmanLogins: readonly string[];
  moveStatus: (id: number, statusName: string) => void;
  vocab: Vocab;
}>;

type Subscriber = { filter: EventFilter; handler: (event: PortEvent) => void };

const refOf = (repo: Repo, node: any): ItemRef => ({ tracker: TRACKER, scope: String(node?.repository?.nameWithOwner ?? repo.scope), id: Number(node?.number) });
const labelsOf = (node: any): string[] => (node?.labels?.nodes ?? []).map((label: any) => String(label?.name));
const statusOf = (node: any, boardNumber: number): string | null => {
  const item = (node?.projectItems?.nodes ?? []).find((n: any) => n?.project?.number === boardNumber);
  return typeof item?.fieldValueByName?.name === "string" ? item.fieldValueByName.name : null;
};

/** The newest event adding `label`, whose actor decides `chairman-priority`; `null` when no timeline event shows who added it. */
const newestAdder = (events: any[], label: string): string | null =>
  events.filter((e) => e.__typename === "LabeledEvent" && e.label?.name === label).at(-1)?.actor?.login ?? null;

/**
 * The adapter. `TicketPort` is the four operations ADR 0046 rules; `OpenItemsReader` is the bulk read `port.ts` explains and keeps apart.
 */
export function githubTicketAdapter(options: GithubAdapterOptions, helpers: RowsHelpers): GithubTicketAdapter {
  const { run, scope, chairmanLogins = [] } = options;
  const [owner, name] = scope.split("/");
  const vocab: Vocab = { labels: helpers.labels, tables: stateTables(helpers.labels), board: helpers.board, waits: helpers.waits, pool: helpers.pool };
  const moveStatus = options.moveStatus ?? ((id: number, statusName: string) => {
    run(["project", "item-edit", String(helpers.board.number), "--owner", helpers.board.owner,
      "--url", `https://github.com/${scope}/issues/${id}`, "--field", "Status", "--value", statusName]);
  });
  const subscribers = new Set<Subscriber>();
  const repo: Repo = { run, scope, owner, name, chairmanLogins, moveStatus, vocab };

  return {
    readItem(target) {
      if (target.tracker !== TRACKER || target.scope !== scope) return null;
      const node = readNode(repo, target.id);
      if (node === null) return null;
      const timeline: any[] = node.timelineItems?.nodes ?? [];
      return {
        ref: target, title: String(node.title ?? ""), body: String(node.body ?? ""), state: stateOf(node, vocab), flags: flagsOf(repo, node, timeline),
        relations: relationsOf(repo, node), events: eventsOf(node, timeline, vocab),
      } satisfies TicketItem;
    },

    postDecision(target, decision: Decision) {
      for (const [field, value] of [["role", decision.role], ["runId", decision.runId], ["kind", decision.kind]] as const) {
        // NEVER A GUESS: a header is a statement of who decided, and one that cannot be written truthfully is not written (`plugins/github/wrapper/gh`'s own rule).
        if (!HEADER_WORD.test(value)) throw new Error(`postDecision: \`${field}\` must be 1-64 characters of [A-Za-z0-9._-], got ${JSON.stringify(value)}`);
      }
      const body = `${decision.text.trimEnd()}\n\n<!-- decision-kind: ${decision.kind} -->\n<!-- decided-by: ${decision.role} run: ${decision.runId} -->`;
      const out = run(["issue", "comment", String(target.id), "--repo", target.scope, "--body", body]).trim();
      return /#issuecomment-(\d+)/.exec(out)?.[1] ?? out;
    },

    changeState(target, change: StateChange) {
      return changeStateOf(repo, target, change);
    },

    addBlocker(target, blocker) {
      // THE EDGE NAMES THE BLOCKER BY ITS DATABASE ID, not its number, so the blocker is read first. Each side is addressed by its own scope,
      // because a native edge may cross repositories (agent-org#921).
      if (target.tracker !== TRACKER || blocker.tracker !== TRACKER) throw new Error(`addBlocker: only ${TRACKER} items can be linked, got ${target.tracker} and ${blocker.tracker}`);
      const databaseId = run(["api", `repos/${blocker.scope}/issues/${blocker.id}`, "--jq", ".id"]).trim();
      if (!/^\d+$/.test(databaseId)) throw new Error(`addBlocker: could not read the database id of ${blocker.scope}#${blocker.id}, so no edge was written`);
      run(["api", "--method", "POST", `repos/${target.scope}/issues/${target.id}/dependencies/blocked_by`, "-F", `issue_id=${databaseId}`]);
    },

    subscribe(filter, handler) {
      // THE TICK IS THE ONE THAT READS GITHUB (#4148), so events are not pulled here: whoever read the tracker publishes what it saw through
      // `publish`, and a subscriber is told as a hint to read again. Nothing polls on a subscriber's behalf.
      const subscription = { filter, handler };
      subscribers.add(subscription);
      return () => { subscribers.delete(subscription); };
    },

    readOpenItems({ onBudget } = {}) {
      return readOpenItemsOf(repo, onBudget);
    },
    // `publish` is the adapter's, not the port's: it is how what a tick read becomes a hint to subscribers.
    publish: (event) => emit(subscribers, event),
  };
}

function readOpenItemsOf(repo: Repo, onBudget: ((budget: ApiBudget) => void) | undefined): OpenItemSummary[] | null {
  try {
    return readOpenItemsFrom(repo, { after: null, page: 0 }, onBudget);
  } catch {
    return null;
  }
}

/** The open items of `repo` on the page `cursor` names and on every page after it, the first page's budget going to `onBudget`; `null` when a page cannot be read or the list is longer than {@link OPEN_ITEMS_MAX_PAGES} pages. THROWS for an answer of another shape. */
function readOpenItemsFrom(repo: Repo, cursor: { after: string | null; page: number }, onBudget: ((budget: ApiBudget) => void) | undefined): OpenItemSummary[] | null {
  if (cursor.page >= OPEN_ITEMS_MAX_PAGES) return null;
  const issues = readOpenPage(repo, cursor, onBudget);
  if (issues === null) return null;
  const items: OpenItemSummary[] = issues.nodes.map((node: any) => openItemOf(repo, node));
  if (issues.pageInfo?.hasNextPage !== true) return items;
  const rest = readOpenItemsFrom(repo, { after: issues.pageInfo.endCursor, page: cursor.page + 1 }, onBudget);
  return rest === null ? null : [...items, ...rest];
}

/** The `issues` connection of `repo` at the page `cursor` names, or `null` for an answer with errors or without nodes. The first page's budget goes to `onBudget`. THROWS for an answer that does not parse. */
function readOpenPage(repo: Repo, cursor: { after: string | null; page: number }, onBudget: ((budget: ApiBudget) => void) | undefined): any | null {
  const args = ["api", "graphql", "-f", `query=${OPEN_ITEMS_QUERY}`, "-F", `owner=${repo.owner}`, "-F", `name=${repo.name}`];
  if (cursor.after !== null) args.push("-f", `after=${cursor.after}`);
  const parsed = JSON.parse(repo.run(args));
  const issues = parsed?.errors ? null : parsed?.data?.repository?.issues;
  if (!Array.isArray(issues?.nodes)) return null;
  const budget: ApiBudget | null = cursor.page === 0 ? repo.vocab.pool.fromRateLimitField(parsed.data) : null;
  if (budget !== null) onBudget?.(budget);
  return issues;
}

/** One open issue's board facts, from its `repository.issues` node. `onBoard` is `null` for a row with more items than the page returned and none of them on the board. */
function openItemOf(repo: Repo, node: any): OpenItemSummary {
  const items = node?.projectItems;
  const found = Array.isArray(items?.nodes) && items.nodes.some((n: any) => n?.project?.number === repo.vocab.board.number);
  const complete = Array.isArray(items?.nodes) && items.nodes.length >= items.totalCount;
  return { ref: { tracker: TRACKER, scope: repo.scope, id: node.number }, title: String(node.title ?? ""), openedAtMs: Date.parse(node.createdAt), onBoard: found ? true : complete ? false : null };
}

/** The raw issue node, or `null` when the read was refused, carried errors or named no such issue. */
function readNode(repo: Repo, id: number): any | null {
  try {
    return issueNodeIn(JSON.parse(repo.run(["api", "graphql", "-f", `query=${ITEM_QUERY}`, "-F", `owner=${repo.owner}`, "-F", `name=${repo.name}`, "-F", `number=${id}`])), id);
  } catch {
    return null;
  }
}

/** The issue `id` in the parsed answer `parsed`, or `null` when the answer carried errors or named another issue. */
function issueNodeIn(parsed: any, id: number): any | null {
  const issue = parsed?.errors ? null : parsed?.data?.repository?.issue;
  return issue !== null && typeof issue === "object" && issue.number === id ? issue : null;
}

function changeStateOf(repo: Repo, target: ItemRef, change: StateChange): boolean {
  const node = readNode(repo, target.id);
  if (node === null) throw new Error(`changeState: could not read ${target.scope}#${target.id}, so nothing was written`);
  const edit = editOf(repo.vocab, node, change);
  if (edit.add.size === 0 && edit.remove.size === 0 && edit.status === null) return false;
  writeEdit(repo, target, edit);
  return true;
}

/** What a change writes: the labels to add and to remove, and the board Status to move to (`null` for none). */
type StateEdit = { add: Set<string>; remove: Set<string>; status: string | null };

/** What `change` writes to the issue `node`, leaving out what the issue already has, in the project's `vocab`. */
function editOf(vocab: Vocab, node: any, change: StateChange): StateEdit {
  const have = new Set(labelsOf(node));
  const byState = stateLabelEdits(vocab.tables, have, change.state);
  const edit: StateEdit = { add: new Set(byState.add), remove: new Set(byState.remove), status: change.state === undefined ? null : statusToWrite(node, vocab.board.number, change.state) };
  for (const flag of change.addFlags ?? []) if (!have.has(labelOfFlag(flag, vocab.labels))) edit.add.add(labelOfFlag(flag, vocab.labels));
  for (const flag of change.removeFlags ?? []) if (have.has(labelOfFlag(flag, vocab.labels)) && !edit.add.has(labelOfFlag(flag, vocab.labels))) edit.remove.add(labelOfFlag(flag, vocab.labels));
  return edit;
}

/** The state labels a change to `state` adds and removes, in the `tables`' words and given the labels `have`: none for no state. */
function stateLabelEdits(tables: StateTables, have: ReadonlySet<string>, state: TicketState | undefined): { add: string[]; remove: string[] } {
  if (state === undefined) return { add: [], remove: [] };
  const want = tables.stateLabel[state];
  return { add: want !== undefined && !have.has(want) ? [want] : [], remove: [...tables.stateOfLabel.keys()].filter((label) => label !== want && have.has(label)) };
}

/** The board Status a change to `state` moves the issue `node` to on board `boardNumber`, or `null` when the state has no Status or the issue is on it already. */
function statusToWrite(node: any, boardNumber: number, state: TicketState): string | null {
  const named = STATUS_OF[state];
  return named !== null && statusOf(node, boardNumber) !== named ? named : null;
}

/** Writes `edit` for `target` in `repo`: the labels in one edit, then the board Status. */
function writeEdit(repo: Repo, target: ItemRef, edit: StateEdit): void {
  // ONE EDIT FOR THE LABELS, THEN THE BOARD STATUS (decision 1): the labels are what the gate claims on, so they land first.
  if (edit.add.size > 0 || edit.remove.size > 0) editLabels(repo, target, edit);
  if (edit.status !== null) repo.moveStatus(target.id, edit.status);
}

/** Edits the labels of `target` in `repo` by the labels `edit` adds and removes. */
function editLabels(repo: Repo, target: ItemRef, edit: StateEdit): void {
  const args = ["issue", "edit", String(target.id), "--repo", target.scope];
  if (edit.add.size > 0) args.push("--add-label", [...edit.add].join(","));
  if (edit.remove.size > 0) args.push("--remove-label", [...edit.remove].join(","));
  repo.run(args);
}

/** A flag as the label that carries it. */
export function labelOfFlag(flag: TicketFlag, { answerPrefix, lanePrefix }: RowsHelpers["labels"]): string {
  if (flag === "chairman-priority") return CHAIRMAN_PRIORITY_LABEL;
  if (flag.startsWith("answer-owed:")) return `${answerPrefix}${flag.slice("answer-owed:".length)}`;
  if (flag.startsWith(LANE_FLAG_PREFIX)) return `${lanePrefix}${flag.slice(LANE_FLAG_PREFIX.length)}`;
  return flag; // `priority`, `hold` and `out-of-release` are spelled the same in both vocabularies
}

function emit(subscribers: Set<Subscriber>, event: PortEvent): void {
  for (const { filter, handler } of subscribers) if (wantsEvent(filter, event)) handler(event);
}

/** Whether a subscriber with `filter` is told of `event`: its kind is one the filter names, if it names any, and it is about the filter's item, if the filter names one. */
function wantsEvent(filter: EventFilter, event: PortEvent): boolean {
  if (filter.kinds !== undefined && !filter.kinds.includes(event.kind)) return false;
  return filter.ref === undefined || (filter.ref.tracker === event.ref.tracker && filter.ref.scope === event.ref.scope && filter.ref.id === event.ref.id);
}

function relationsOf(repo: Repo, node: any): ItemRelations {
  const body = String(node.body ?? "");
  const linked: ChangeRef[] = (node.closedByPullRequestsReferences?.nodes ?? [])
    .map((pr: any) => ({ host: TRACKER, id: `${String(pr?.repository?.nameWithOwner ?? repo.scope)}#${pr?.number}` }));
  return {
    blockedBy: (node.blockedBy?.nodes ?? []).filter((b: any) => b?.state !== "CLOSED").map((b: any) => refOf(repo, b)),
    parent: node.parent ? refOf(repo, node.parent) : null,
    children: (node.subIssues?.nodes ?? []).map((child: any) => refOf(repo, child)),
    linkedChanges: linked,
    notBefore: repo.vocab.waits.notBeforeDate(body),
    waitingFor: repo.vocab.waits.parse(body).map((wait) => wait.text),
  };
}

function eventsOf(node: any, items: any[], vocab: Vocab): ItemEvent[] {
  const out: ItemEvent[] = [{ at: String(node.createdAt), actor: node.author?.login ?? null, kind: "item-opened" }];
  for (const item of items) out.push(...eventsOfItem(item, vocab));
  return out;
}

/** The events one timeline `item` is, in the vocabulary's `labels` and `tables`: a posted decision, a change of state or a flag added or removed; none for any other item. */
function eventsOfItem(item: any, { labels, tables }: Vocab): ItemEvent[] {
  const at = String(item.createdAt);
  if (item.__typename === "IssueComment") return DECIDED_BY.test(String(item.body ?? "")) ? [{ at, actor: item.author?.login ?? null, kind: "decision-posted" }] : [];
  const label = String(item.label?.name ?? "");
  const added = item.__typename === "LabeledEvent";
  if (tables.stateOfLabel.has(label)) return [{ at, actor: item.actor?.login ?? null, kind: "state-changed", detail: `${tables.stateOfLabel.get(label)}${added ? "" : " removed"}` }];
  if (label !== CHAIRMAN_PRIORITY_LABEL && flagOfLabel(label, labels) === null) return [];
  const flag = label === CHAIRMAN_PRIORITY_LABEL ? "chairman-priority" : flagOfLabel(label, labels);
  return [{ at, actor: item.actor?.login ?? null, kind: added ? "flag-added" : "flag-removed", detail: String(flag) }];
}

/** A label as the flag it carries, or `null` for a label that is not one. `chairman-priority` is decided by the caller from WHO added it. */
function flagOfLabel(label: string, { answerPrefix, lanePrefix, outOfRelease }: RowsHelpers["labels"]): TicketFlag | null {
  if (label.startsWith(answerPrefix) && label.length > answerPrefix.length) return `answer-owed:${label.slice(answerPrefix.length)}`;
  if (label.startsWith(lanePrefix) && label.length > lanePrefix.length) return `${LANE_FLAG_PREFIX}${label.slice(lanePrefix.length)}`;
  return ["priority", "hold", outOfRelease].includes(label) ? (label as TicketFlag) : null;
}

function flagsOf(repo: Repo, node: any, events: any[]): TicketFlag[] {
  const flags = new Set<TicketFlag>();
  for (const label of labelsOf(node)) {
    const flag = carriedFlagOf(repo, label, events);
    if (flag !== null) flags.add(flag);
  }
  return [...flags];
}

/** The flag the label `label` carries in `repo` on an issue with the timeline `events`, or `null`. `chairman-priority` is carried only when a chairman added the label. */
function carriedFlagOf(repo: Repo, label: string, events: any[]): TicketFlag | null {
  if (label !== CHAIRMAN_PRIORITY_LABEL) return flagOfLabel(label, repo.vocab.labels);
  const adder = newestAdder(events, label);
  return adder !== null && repo.chairmanLogins.includes(adder) ? "chairman-priority" : null;
}

/** LABELS DECIDE, the board Status fills in: the labels are what the gate has always claimed on, so a disagreement reads as they say. */
function stateOf(node: any, { tables, board }: Vocab): TicketState | null {
  if (node.state === "CLOSED") return "done";
  for (const label of labelsOf(node)) {
    const state = tables.stateOfLabel.get(label);
    if (state !== undefined) return state;
  }
  return STATE_OF_STATUS.get(statusOf(node, board.number) ?? "") ?? null;
}
/** The state labels. `in-review` and `done` have none: a pull request and a merge are what they are, and the board Status says it. */
function stateTables({ backlog, ready, claim }: RowsHelpers["labels"]): StateTables {
  const stateLabel: Readonly<Partial<Record<TicketState, string>>> = Object.freeze({ backlog, ready, "in-progress": claim, parked: PARKED });
  return { stateLabel, stateOfLabel: new Map<string, TicketState>(Object.entries(stateLabel).map(([state, label]) => [label as string, state as TicketState])) };
}
