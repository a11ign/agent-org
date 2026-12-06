// @ts-check
/**
 * The ticketless-pulls source of the board's signals (A11-542). Each tracker refresh it reads the open pull requests of the repositories the reviewer watches (`reviewedRepositoriesOf`, the reviewer's own set) and writes a
 * `ticketless-pull` signal (`../board-signals/store.ts`) for each one no ticket holds that a review or a red check has blocked at its head for longer than `needs_attention`'s limit (`detect.ts`). A ticket's own pull request
 * is left out: `needs-you`, `pull-red` and `not-merging` cover it. So is an outside author's, which waits on its author, and a draft, which its author is still working on.
 *
 * A READ THAT FAILED IS A STATED UNKNOWN, NOT A CLEAR: a repository whose list, or a pull request whose state or feedback, could not be read keeps the signal the last sweep wrote for it.
 */
import type { CodeHost, PullFeedback } from "../../plugins/contracts/code-host.ts";
import { loadSignals, setSignals, type BoardSignal } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import { heldBy } from "../pool-standoff.ts";
import { reviewedRepositoriesOf, warmOrigins } from "../reviewer-port.ts";
import { repositoryLead, ticketlessLead, ticketlessSignal } from "./detect.ts";

/** The repositories whose open pull requests are read: the reviewer's, which is what blocks a pull request no ticket holds. */
export type WatchedRepositories = (ctx: PoolContext) => Promise<readonly string[]>;

/** One sweep's reads: the board, the signals the last sweep wrote, and the board's own account (null when it could not be read). */
type Sweep = Readonly<{ ctx: PoolContext; last: readonly BoardSignal[]; self: string | null }>;

/** What one pull request came to: its signal (null when it is not blocked), or unknown when a read of it failed. */
type PullReading = Readonly<{ signal: BoardSignal | null }> | "unknown";

/**
 * Write the ticketless-pulls signals of `ctx`'s board from the open pull requests of `repositoriesOf`'s repositories. Only a board with a reviewer reads them, as the reviewer's own sweep does (`reviewNewHeads`): no other
 * loads the reviewer's gate, which names the repositories. With no reviewer, signals kept from when there was one would say what nothing reads any more, so they are cleared; a board that has none writes nothing.
 */
export async function syncTicketlessPulls(ctx: PoolContext, repositoriesOf: WatchedRepositories = reviewedRepositories): Promise<void> {
  const { stateDir } = ctx.settings;
  const last = loadSignals(stateDir).filter(({ kind }) => kind === "ticketless-pull");
  if (ctx.reviewer === undefined) return last.length === 0 ? undefined : setSignals(stateDir, "ticketless-pulls", []);
  const sweep: Sweep = { ctx, last, self: await ctx.codeHost.readOwnLogin() };
  const signals: BoardSignal[] = [];
  for (const repository of await repositoriesOf(ctx)) signals.push(...(await repositorySignals(sweep, repository)));
  setSignals(stateDir, "ticketless-pulls", signals);
}

/** The reviewer's repositories of the board `ctx`, from its `settings.clones` (`reviewer-port.ts`). THROWS where the reviewer's gate does not load. */
export async function reviewedRepositories(ctx: PoolContext): Promise<readonly string[]> {
  const { clones } = ctx.settings;
  return reviewedRepositoriesOf(clones, await warmOrigins(clones));
}

/** The signals of `repository`'s open pull requests in `sweep`; the last ones written for it when its list could not be read. */
async function repositorySignals(sweep: Sweep, repository: string): Promise<BoardSignal[]> {
  const urls = await sweep.ctx.codeHost.openPullUrlsOf(repository);
  if (urls === null) return sweep.last.filter(({ reason }) => reason.startsWith(repositoryLead(repository)));
  const signals: BoardSignal[] = [];
  for (const url of urls) signals.push(...signalOf(sweep, url, await readPull(sweep, url)));
  return signals;
}

/** The signal `reading` of the pull request at `url` comes to in `sweep`, as a list of one or none: the last one written for it when the reading is unknown. PURE. */
function signalOf(sweep: Sweep, url: string, reading: PullReading): BoardSignal[] {
  const signal = reading === "unknown" ? sweep.last.find(({ reason }) => reason.startsWith(ticketlessLead(url))) : reading.signal;
  return signal === undefined || signal === null ? [] : [signal];
}

/**
 * What the pull request at `url` comes to on the sweep's board `ctx`: no signal when a ticket holds it, its author is outside the org or it is a draft; else its signal from its review state and its feedback, read leaving
 * out `self`, the board's own account. Unknown when a read answered "could not ask", or `self` could not be read for the feedback.
 */
async function readPull({ ctx, self }: Sweep, url: string): Promise<PullReading> {
  if (heldBy(ctx, url) !== undefined) return { signal: null };
  const state = await ctx.codeHost.readReviewState(url);
  if (state === null) return "unknown";
  if (state.trust !== "inside" || state.view.isDraft === true) return { signal: null };
  const feedback = await feedbackOf(ctx.codeHost, url, self);
  return feedback === "unknown" ? "unknown" : { signal: ticketlessSignal({ url, state, feedback }, ctx.now()) };
}

/** The feedback on the pull request at `url` through `codeHost`, leaving out what `self` wrote, or unknown when `self` or the feedback could not be read. */
async function feedbackOf(codeHost: CodeHost, url: string, self: string | null): Promise<PullFeedback | "unknown"> {
  if (self === null) return "unknown";
  return (await codeHost.readPullFeedback(url, self)) ?? "unknown";
}
