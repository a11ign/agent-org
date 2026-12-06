// @ts-check
/**
 * The two pull request writes the operator run (A11-555) and the chairman's session make by hand: `POST /api/pulls/rerun` reruns a pull request's failed required checks, and `POST /api/pulls/rebase` asks a dependency bot to
 * rebase its own pull request.
 *
 * THE BOARD'S CODE HOST, NEVER A `gh` OF ITS OWN. Both go through the enabled code host plugin (`CodeHost`), which runs as the workers' GitHub App: `rerunFailedChecks` (contract 1.5) and `commentOnPull` (contract 1.26). The pull request is
 * resolved as `pull-route.ts` resolves one (`resolved`), so a bare `repo#n` is read against the board's repositories.
 *
 * A RERUN NEVER CANCELS A SIBLING (A11-403). A rerun joins the workflow's concurrency group and cancels a run of it that is still running, so the rerun is refused while the host says a run of the failing checks' workflow has not
 * completed at the head (`runsInProgress`, contract 4.1), and when it cannot say. A host without `runsInProgress` is read as one that cannot tell, as the board's own reruns read it, and is not asked. Only the REQUIRED failing checks
 * that name a run are rerun: a failed check no one needs, or a commit status, is left alone.
 *
 * A REBASE IS A COMMENT, AND ONLY FOR A DEPENDENCY BOT'S PULL REQUEST. `@dependabot rebase` (or `@renovate rebase` for Renovate's) asks the bot to rebase its own branch; the board pushes nothing. Any other author, and any pull request
 * that is not open, is refused, so the route cannot be made to comment on a person's pull request.
 *
 * BOTH LIVE UNDER `/api/pulls/`, AND THE TICKET HOOK REFUSES THEM TO EVERY RUN (`BOARD_PULL_ROUTE_REFUSAL`): runs never call them.
 */
import type { CodeHost } from "../plugins/contracts/code-host.ts";
import { DEPENDENCY_BOT_LOGIN } from "../dependency-bot-login.ts";
import { firstLine } from "./decision-route.ts";
import { type PullRef, resolved, type PullRouteDeps } from "./pull-route.ts";

type Body = Readonly<Record<string, unknown>>;
type Answer = [number, unknown];

/** A request as the route reads it: its method, its path, and its JSON body. */
export type PullRerunRequest = Readonly<{ method: string; path: string; body: Body }>;

/** What a rerun answers: the pull request, the head it was rerun at, and the names of the failed required checks whose runs were rerun. */
export type Rerun = Readonly<{ url: string; head: string; checks: readonly string[] }>;

/** What a rebase answers: the pull request, the bot asked, and the comment posted. */
export type Rebase = Readonly<{ url: string; bot: "dependabot" | "renovate"; comment: string }>;

/** The pull request feedback is read with no account of the board's own left out. */
const NO_ACCOUNT = "";

const refuse = (status: number, error: string): Answer => [status, { error }];

/**
 * The rerun and rebase routes over `deps`, for `request`: `POST /api/pulls/rerun` and `POST /api/pulls/rebase`, each with `{ pull }`; undefined for any other request. A malformed request or a code host without the operation is a 400, a pull
 * request that is not open, has no failed required check that names a run, has a run still going at its head, or is not a dependency bot's (for a rebase) a 409, a host that refused the rerun or the comment a 502, and a read that could not be made a 503.
 * @param deps the code host and the repositories a bare reference is resolved against
 * @param request the request's method, path and JSON body
 */
export async function pullRerunRoute(deps: PullRouteDeps, request: PullRerunRequest): Promise<Answer | undefined> {
  if (request.method !== "POST") return undefined;
  if (request.path === "/api/pulls/rerun") return rerunChecks(deps, request.body);
  if (request.path === "/api/pulls/rebase") return askRebase(deps, request.body);
  return undefined;
}

/** The feedback of a pull request, as the code host reads it. */
type Feedback = NonNullable<Awaited<ReturnType<CodeHost["readPullFeedback"]>>>;

/** What a rerun of one pull request's head does: the head, the names of its failed required checks, and the addresses of the runs behind them. */
type Plan = Readonly<{ head: string; names: readonly string[]; addresses: readonly string[] }>;

/** `POST /api/pulls/rerun` with `{ pull }` in `body`, over `deps`: the failed required checks of an open pull request's head, rerun once each. */
async function rerunChecks(deps: PullRouteDeps, body: Body): Promise<Answer> {
  const named = await resolved(deps, body.pull);
  if ("error" in named) return refuse(400, named.error);
  const plan = await planOf(deps.codeHost, named.pull);
  return isPlan(plan) ? rerunPlan(deps.codeHost, named.pull, plan) : plan;
}

/** Whether `planned` is a plan, and not the refusal that stands where one could not be made. PURE. */
const isPlan = (planned: Plan | Answer): planned is Plan => !Array.isArray(planned);

/** What rerunning `pull` would do as `codeHost` reads it, or the refusal when it is not open, has no failed required check that names a run, or has no head. */
async function planOf(codeHost: CodeHost, pull: PullRef): Promise<Plan | Answer> {
  const feedback = await readFeedback(codeHost, pull);
  if (feedback === null) return refuse(503, `could not read ${pull.short} from the code host: nothing was rerun`);
  if (feedback.state !== "open") return refuse(409, `${pull.short} is ${feedback.state}: nothing was rerun`);
  return planFrom(pull, feedback);
}

/** The plan of `pull`'s `feedback`: its failed required checks and the runs behind them at its head, or why nothing can be rerun. PURE. */
function planFrom(pull: PullRef, feedback: Feedback): Plan | Answer {
  const failed = feedback.failures.filter(({ name }) => feedback.failing.includes(name));
  const addresses = [...new Set(failed.flatMap(({ detailsUrl }) => (detailsUrl === null ? [] : [detailsUrl])))];
  if (feedback.failing.length === 0) return refuse(409, `${pull.short} has no failed required check at its head: nothing was rerun`);
  if (addresses.length === 0) return refuse(409, `none of ${pull.short}'s failed checks (${feedback.failing.join(", ")}) names a run the host can rerun: nothing was rerun`);
  if (feedback.head === null) return refuse(503, `the code host did not say ${pull.short}'s head, so a run still going there cannot be ruled out: nothing was rerun`);
  return { head: feedback.head, names: failed.map(({ name }) => name), addresses };
}

/** The rerun of `plan` on `pull` through `codeHost`, unless a run is going at its head or the host refuses. */
async function rerunPlan(codeHost: CodeHost, pull: PullRef, plan: Plan): Promise<Answer> {
  const going = await goingAt(codeHost, plan);
  if (going !== null) return refuse(409, `${going(pull.short)}: nothing was rerun`);
  const refused = await rerunAddresses(codeHost, plan.addresses);
  if (refused !== null) return refuse(502, `the code host would not rerun ${pull.short}'s failed checks: ${refused}`);
  return [200, { url: pull.url, head: plan.head, checks: plan.names } satisfies Rerun];
}

/** The feedback of `pull` as `codeHost` reads it, or null when it cannot be read: a read that throws is the same as one that answers none. */
async function readFeedback(codeHost: CodeHost, pull: PullRef): ReturnType<CodeHost["readPullFeedback"]> {
  try {
    return await codeHost.readPullFeedback(pull.url, NO_ACCOUNT);
  } catch {
    return null;
  }
}

/** The sentence that says why a rerun of `plan` through `codeHost` would cancel a sibling or cannot be ruled out, given the pull request's name; null when the host says none is going or has no read for it. */
async function goingAt(codeHost: CodeHost, plan: Plan): Promise<((pull: string) => string) | null> {
  const answer = await runsGoingAt(codeHost, plan);
  if (answer === undefined) return null;
  if (answer === null) return (pull) => `the code host could not say whether a run of the failing checks' workflow is still going at ${pull}'s head, and a rerun would cancel it`;
  return answer ? (pull) => `a run of the failing checks' workflow is still going at ${pull}'s head, and a rerun would cancel it` : null;
}

/** Whether `codeHost` says a run behind `plan`'s addresses is still going at its head: undefined when the host has no such read, null when it cannot say or throws. */
async function runsGoingAt(codeHost: CodeHost, plan: Plan): Promise<boolean | null | undefined> {
  try {
    return await codeHost.runsInProgress?.(plan.addresses, plan.head);
  } catch {
    return null;
  }
}

/** Why `codeHost` would not rerun the runs behind `addresses` (its own first line), or null once they are rerun. A throw is a refusal with its first line. */
async function rerunAddresses(codeHost: CodeHost, addresses: readonly string[]): Promise<string | null> {
  try {
    return await codeHost.rerunFailedChecks(addresses);
  } catch (err) {
    return firstLine(err);
  }
}

/** The dependency bots a rebase is asked of. */
type Bot = "dependabot" | "renovate";

/** `POST /api/pulls/rebase` with `{ pull }` in `body`, over `deps`: an open dependency bot pull request, asked to rebase with a comment. */
async function askRebase(deps: PullRouteDeps, body: Body): Promise<Answer> {
  const missing = (["readPullRecord", "commentOnPull"] as const).filter((name) => deps.codeHost[name] === undefined);
  if (missing.length > 0) return refuse(400, `this instance's code host cannot ${missing.join(", ")} (code host contracts 4.4 and 1.26): nothing was asked`);
  const named = await resolved(deps, body.pull);
  if ("error" in named) return refuse(400, named.error);
  const bot = await botOf(deps.codeHost, named.pull);
  return typeof bot === "string" ? comment(deps.codeHost, named.pull, bot) : bot;
}

/** The dependency bot that opened `pull`, as `codeHost` reads it, or the refusal when it cannot be read, is not open, or was opened by anyone else. */
async function botOf(codeHost: CodeHost, pull: PullRef): Promise<Bot | Answer> {
  const record = await readRecord(codeHost, pull);
  if (record === null) return refuse(503, `could not read ${pull.short} from the code host: nothing was asked`);
  if (record.state !== "open") return refuse(409, `${pull.short} is ${record.state}: nothing was asked`);
  if (!DEPENDENCY_BOT_LOGIN.test(record.author)) return refuse(409, `${pull.short} was opened by ${record.author}, not a dependency bot: only a bot's own pull request is asked to rebase, so nothing was asked`);
  return /renovate/i.test(record.author) ? "renovate" : "dependabot";
}

/** The record of `pull` as `codeHost` reads it, or null when it cannot be read: a read that throws is the same as one that answers none. */
async function readRecord(codeHost: CodeHost, pull: PullRef): ReturnType<NonNullable<CodeHost["readPullRecord"]>> {
  try {
    return await codeHost.readPullRecord!(pull.url);
  } catch {
    return null;
  }
}

/** The comment that asks `bot` to rebase `pull`, posted through `codeHost`, and what the route answers. */
async function comment(codeHost: CodeHost, pull: PullRef, bot: Bot): Promise<Answer> {
  const text = `@${bot} rebase`;
  const refused = await postComment(codeHost, pull, text);
  return refused === null ? [200, { url: pull.url, bot, comment: text } satisfies Rebase] : refuse(502, `the code host would not take the comment "${text}" on ${pull.short}: ${refused}`);
}

/** Why `codeHost` would not take `text` as a comment on `pull` (its own first line), or null once it is posted. */
async function postComment(codeHost: CodeHost, pull: PullRef, text: string): Promise<string | null> {
  try {
    await codeHost.commentOnPull!(pull.url, text);
    return null;
  } catch (err) {
    return firstLine(err);
  }
}
