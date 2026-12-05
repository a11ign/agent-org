// @ts-check
/**
 * A person's ask to the arm bot for an approved, green pull request, through the board (A11-506): `POST /api/pulls/arm`.
 *
 * THE ARM BOT ARMS, NEVER THE BOARD. `agent-org mcp`'s `arm` sends here when an approved, green pull request sits out of the merge queue (agent-org#2097, 2026-12-04, which a person's session dispatched over ssh). The one write to the code
 * host is `requestStackMerge` (contract 1.16), which dispatches `auto-arm.yml`'s `arm-approved` on the default branch: that job re-reads the pull request with its own token, and arms a plain one with auto-merge or merges a stacked one with
 * the stack merge, only when it is open, approved, unheld, of the same repository and into `main`. So this route never merges, and cannot bypass review even if one of its own checks were wrong.
 *
 * THE CHECKS, THEN THE RECORD, THEN THE DISPATCH. In this order, each step stopping everything after it when it fails, and nothing written before the record: `confirm: true` and the operations; the ticket read; the pull request read;
 * a pull request already queued, merged or armed answered as such, with nothing written; every condition checked and each unmet one named in ONE refusal (open, into the default branch, approved at its head or at an equal patch, green on
 * its required checks, no `hold:` label); the person's decision recorded in the ticket's Decisions (`recordDecision`, under its lock); and only then the arm bot asked.
 *
 * IT LIVES UNDER `/api/pulls/`, AND THE TICKET HOOK REFUSES IT TO EVERY RUN (`BOARD_PULL_ROUTE_REFUSAL`): runs never arm a pull request this way.
 */
import type { CodeHost, StackMergeFacts } from "../plugins/contracts/code-host.ts";
import type { PullRecord } from "../plugins/contracts/code-host-pull-record.ts";
import { holdersOf } from "../hold-label.ts";
import { isPending, isRed } from "../mcp/check-state.ts";
import { firstLine, recordDecision } from "./decision-route.ts";
import { descriptionOf, type PullRef, resolved, type PullRouteDeps } from "./pull-route.ts";
import { REVIEWER_LOGIN } from "./reviewer-port.ts";
import { commonRefusal, whoOf } from "./tracker-write-route.ts";

type Body = Readonly<Record<string, unknown>>;
type Answer = [number, unknown];

/** A request as the route reads it: its method, its path, and its JSON body. */
export type PullArmRequest = Readonly<{ method: string; path: string; body: Body }>;

/** How the head is approved: by a review at it, or by the board reviewer's approval at another commit with an equal patch (A11-482), which names that commit. */
export type Approval = Readonly<{ at: "head" }> | Readonly<{ at: "equal-patch"; commit: string }>;

/** What a dispatched arm answers. */
export type Armed = Readonly<{ url: string; key: string; heading: string; head: string; stacked: boolean; approval: Approval["at"] }>;

/** What an arm that had nothing to do answers: the pull request is already in the merge queue, merged, or armed with auto-merge. */
export type AlreadyArmed = Readonly<{ url: string; key: string; already: "queued" | "merged" | "armed" }>;

/** Why a condition is not met. */
type Unmet = Readonly<{ reason: string }>;

/** Everything the arm has read and checked: the ticket, the pull request, its record, its stack facts and how its head is approved. */
type Arming = Readonly<{ key: string; pull: PullRef; record: PullRecord; facts: StackMergeFacts; approval: Approval }>;

const TICKET_KEY = /^[A-Za-z0-9_-]+$/;
const NOTHING_DONE = "nothing was recorded or dispatched";

const refuse = (status: number, error: string): Answer => [status, { error }];
const short = (sha: string): string => sha.slice(0, 7);
const names = (items: readonly Readonly<{ name: string }>[]): string => items.map(({ name }) => name).join(", ");

/**
 * The arm route over `deps`, for `request`: `POST /api/pulls/arm` with `{ pull, key, who?, confirm }` checks the conditions, records the decision in `key`'s Decisions, then asks the arm bot; undefined for any other request. A malformed
 * request, a missing `confirm: true` or a code host or tracker without the operation is a 400, a ticket the tracker does not have a 404, an unmet condition a 409 that names each one (and a ticket whose Decisions another write holds), an
 * arm bot that could not be asked a 502 that says the decision was recorded, and a read that could not be made a 503.
 */
export async function pullArmRoute(deps: PullRouteDeps, request: PullArmRequest): Promise<Answer | undefined> {
  if (request.method !== "POST" || request.path !== "/api/pulls/arm") return undefined;
  return armPull(deps, request.body);
}

/** The arm `body` asks for, over `deps`, up to the read of the pull request: see the module's header. */
async function armPull(deps: PullRouteDeps, body: Body): Promise<Answer> {
  const refusal = armRequestRefusal(deps, body);
  if (refusal !== null) return refuse(400, refusal);
  const named = await resolved(deps, body.pull);
  if ("error" in named) return refuse(400, named.error);
  const key = body.key as string;
  const ticket = await descriptionOf(deps.source, key, NOTHING_DONE);
  return Array.isArray(ticket) ? ticket : armRead(deps, { key, pull: named.pull }, body);
}

/** The arm `named` asks for (its pull request, for its ticket's key), over `deps`, from the read of the pull request on: already done, refused, or recorded and asked, with `body`'s `who` heading the decision. */
async function armRead(deps: PullRouteDeps, named: Readonly<{ key: string; pull: PullRef }>, body: Body): Promise<Answer> {
  const { key, pull } = named;
  const record = await deps.codeHost.readPullRecord!(pull.url);
  if (record === null) return refuse(503, `could not read ${pull.short} from the code host: ${NOTHING_DONE}`);
  const already = alreadyOf(record);
  if (already !== null) return [200, { url: pull.url, key, already } satisfies AlreadyArmed];
  const checked = await conditionsOf(deps.codeHost, pull, record);
  if ("status" in checked) return refuse(checked.status, checked.error);
  return recordThenAsk(deps, { key, pull, record, ...checked }, body);
}

/** The decision on `arming` recorded in its ticket's Decisions over `deps`, headed by `body`'s `who`, then the arm bot asked: what the decision route refused, else what {@link askArmBot} answers. */
async function recordThenAsk(deps: PullRouteDeps, arming: Arming, body: Body): Promise<Answer> {
  const [status, written] = await recordDecision(deps, arming.key, { text: decisionText(arming.record, arming.facts, arming.approval), ...whoOf(body) });
  return status === 200 ? askArmBot(deps.codeHost, arming, (written as { heading: string }).heading) : [status, written];
}

/** The arm bot asked through `codeHost` for `arming`, whose decision stands under `heading`: what was done, or a 502 that says the decision was recorded. */
async function askArmBot(codeHost: CodeHost, arming: Arming, heading: string): Promise<Answer> {
  const { key, pull, record, facts, approval } = arming;
  try {
    await codeHost.requestStackMerge!({ repo: pull.repository, number: pull.number });
    return [200, { url: pull.url, key, heading, head: record.head, stacked: facts.stacked, approval: approval.at } satisfies Armed];
  } catch (err) {
    return refuse(502, `the decision was recorded in ${key}'s Decisions under "${heading}", but the arm bot could not be asked: ${firstLine(err)}`);
  }
}

/** Why the arm `body` asks for is refused before anything is read: `confirm`, `who`, the key, and the operations `deps`' code host and tracker must have. Null when none. */
function armRequestRefusal(deps: PullRouteDeps, body: Body): string | null {
  const refusal = commonRefusal(body, "arming a pull request");
  if (refusal !== null) return refusal;
  if (typeof body.key !== "string" || !TICKET_KEY.test(body.key)) return "key must be the ticket's key, such as A11-506, whose Decisions receive the decision to arm";
  const { codeHost } = deps;
  const missing = (["readPullRecord", "stackMergeFactsOf", "requestStackMerge"] as const).filter((name) => codeHost[name] === undefined);
  if (missing.length > 0) return `this instance's code host cannot ${missing.join(", ")} (code host contracts 1.16 and 4.4): ${NOTHING_DONE}`;
  if (deps.source.updateTicketText === undefined) return `this instance's tracker cannot edit a ticket's text, so the decision cannot be recorded: ${NOTHING_DONE}`;
  return null;
}

/** What the pull request `record` reads as already is, so there is nothing to ask: in the merge queue, merged, or armed with auto-merge; null when none. PURE. */
export function alreadyOf(record: PullRecord): AlreadyArmed["already"] | null {
  if (record.merge.queued) return "queued";
  if (record.state === "merged") return "merged";
  return record.merge.armed ? "armed" : null;
}

/**
 * Every condition the arm of `pull` needs, read through `codeHost` with its `record`: the stack facts and how the head is approved when all are met; else the refusal, which names every one that is not (409), or a stack read the host
 * could not make (503). Nothing is written.
 */
async function conditionsOf(codeHost: CodeHost, pull: PullRef, record: PullRecord): Promise<Readonly<{ facts: StackMergeFacts; approval: Approval }> | Readonly<{ status: number; error: string }>> {
  const facts = await codeHost.stackMergeFactsOf!(pull.url);
  if (facts === null) return { status: 503, error: `could not read whether ${pull.short} is stacked: ${NOTHING_DONE}` };
  const approval = await approvalOf(codeHost, record);
  const reasons = [openReason(record), baseReason(facts), "reason" in approval ? approval.reason : null, ...checksReasons(record), holdReason(record)].filter((reason): reason is string => reason !== null);
  if (reasons.length > 0 || "reason" in approval) return { status: 409, error: `refused: ${pull.short} is not armed, because ${reasons.join("; ")}: ${NOTHING_DONE}` };
  return { facts, approval };
}

/** Why the pull request `record` reads is not open, or null when it is. PURE. */
const openReason = (record: PullRecord): string | null => (record.state === "open" ? null : `it is ${record.state}`);

/** Why the pull request `facts` describe is not into the default branch, which is all the arm bot arms, or null when it is. PURE. */
const baseReason = (facts: StackMergeFacts): string | null =>
  (facts.base === facts.defaultBranch ? null : `its base is ${facts.base}, not ${facts.defaultBranch}: the arm bot arms only a pull request into the default branch`);

/**
 * How the head of `record` is approved, or why it is not, asking `codeHost` only when no review approves the head: the host's review decision must be `approved`, as the arm bot requires, and an approval must sit at the head (a review
 * whose author's newest verdict it is) or be the board reviewer's at a commit with an equal patch (`readEqualPatchApproval`, A11-482).
 */
async function approvalOf(codeHost: CodeHost, record: PullRecord): Promise<Approval | Unmet> {
  const approval: Approval | Unmet = approvedAtHead(record) ? { at: "head" } : await approvalAtEqualPatch(codeHost, record);
  const { reviewDecision } = record.merge;
  if (reviewDecision === "approved") return approval;
  const decided = `its review decision is ${reviewDecision ?? "none"}, not approved`;
  return { reason: "reason" in approval ? `${decided}, and ${approval.reason}` : decided };
}

/** The board reviewer's approval at a commit whose patch equals the head of `record`'s, as `codeHost` reads it, or why there is none. Never throws. */
async function approvalAtEqualPatch(codeHost: CodeHost, record: PullRecord): Promise<Approval | Unmet> {
  const equal = await equalPatchApprovalOf(codeHost, record);
  if (equal !== null && equal !== "none") return { at: "equal-patch", commit: equal.commit };
  return { reason: `no approval at its head ${short(record.head)} or at an equal patch${equal === null ? " (the equal-patch read could not answer)" : ""}` };
}

/** Whether a review of `record` approves its head: an APPROVED review at it that is still its author's newest review other than a comment. PURE. */
export function approvedAtHead(record: PullRecord): boolean {
  const newest = new Map<string, Readonly<{ state: string; commit: string | null }>>();
  for (const review of record.reviews) if (review.state !== "COMMENTED") newest.set(review.author, review);
  return [...newest.values()].some(({ state, commit }) => state === "APPROVED" && commit === record.head);
}

/** What `codeHost` reads of the board reviewer's approval at an equal patch of the head of `record`: the approval, `"none"`, or null when it cannot say (no such read, or one that could not answer or threw). Never throws. */
async function equalPatchApprovalOf(codeHost: CodeHost, record: PullRecord): Promise<Awaited<ReturnType<NonNullable<CodeHost["readEqualPatchApproval"]>>>> {
  try {
    return (await codeHost.readEqualPatchApproval?.(record.url, record.head, REVIEWER_LOGIN)) ?? null;
  } catch {
    return null;
  }
}

/** Why the required checks of `record` are not green: none reported, some red, some pending. Empty when every required check passed. PURE. */
function checksReasons(record: PullRecord): string[] {
  const required = record.checks.filter((check) => check.required);
  if (required.length === 0) return ["the host reports no required check at its head"];
  const red = required.filter(isRed);
  const pending = required.filter(isPending);
  return [...(red.length === 0 ? [] : [`required checks red: ${names(red)}`]), ...(pending.length === 0 ? [] : [`required checks pending: ${names(pending)}`])];
}

/** Why a hold on the pull request `record` reads cannot be ruled out: a `hold:` label, named, or labels the host did not report in full (a plugin of contract 4.5, or a list cut short). Null when it carries none. PURE. */
function holdReason(record: PullRecord): string | null {
  if (record.labels === undefined) return "this instance's code host does not report the pull request's labels in full (code host contract 4.6), so a hold cannot be ruled out";
  const holds = holdersOf([...record.labels]);
  return holds.length === 0 ? null : `it is held by ${holds.join(", ")}`;
}

/** The decision recorded before the arm bot is asked: what was checked of `record` at its head, how it is approved (`approval`), and what the arm bot is asked to do given `facts`. PURE. */
export function decisionText(record: PullRecord, facts: StackMergeFacts, approval: Approval): string {
  const approved = approval.at === "head" ? "at its head" : `at an equal patch, approved at ${short(approval.commit)}`;
  const green = names(record.checks.filter((check) => check.required));
  const asked = facts.stacked ? "merge it with the stack merge" : "arm it with auto-merge";
  return `Arm ${record.url} at ${short(record.head)}: approved (${approved}), required checks green (${green}), no hold: label. The arm bot (auto-arm.yml) is asked to ${asked}; agent-org never merges it.`;
}
