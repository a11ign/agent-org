// @ts-check
/**
 * The board-filing source of the board's signals (A11-554): the board files a ticket for what it would otherwise leave until a person notices. Each tracker refresh, after the other sources have written their signals, it runs
 * one pass over two kinds of candidate and files each through `fileWith`, the write `file_ticket` makes (`../tracker-write-route.ts`): the ticket label, the Decisions line naming the filer and the tracker-full report come with it.
 *
 * 1. THE BOARD'S DETECTORS. A `workflow-not-starting`, `ticketless-pull` or `stalled` signal (`detectors.ts`) that a pass has seen for longer than `tickets.filing.afterHours` (6 by default), with no ticket naming its target, is filed
 *    once. "No ticket" is the ledger (`ledger.ts`: not filed here in the last 7 days), then the tracker's open tickets that name the target, then its tickets closed in the last 7 days that name it. A search that fails is an
 *    unknown, not a clear: nothing is filed for it this pass, and the next pass asks again. A `stalled` item that names a ticket (a run, or a pull request a run holds) is about a ticket the tracker already has, so it is never filed (`detectors.ts`): a stalled pull request that no ticket holds is.
 * 2. THE WORKERS' FINDINGS. A worker that finds a defect outside its ticket's Region writes `found-on-path.json` in its ticket's folder (`found.ts`), and the board files it, relates it to the worker's ticket, and never lets the
 *    worker call the tracker. A finding that names an existing ticket is related to it instead, and one that names an escalation item is held.
 *
 * GUARD RAILS. At most `tickets.filing.dailyCap` tickets a UTC day, the board's and the workers' together (10 by default). A finding in the escalation list's areas, a candidate past the cap and every candidate while the tracker is
 * near or at its issue limit (A11-535's `tracker-full` signal) are not filed: each is a `filing-held` signal, which `needs_attention` lists. NOTHING FILED IS EVER QUEUED OR MOVED: the operator run (A11-555) or a person queues it.
 */
import { loadSignals, setSignals, type BoardSignal } from "../board-signals/store.ts";
import type { PoolContext } from "../pool-context.ts";
import { log, messageOf } from "../pool-state.ts";
import type { Ticket } from "../source.ts";
import { ticketDir } from "../ticket-paths.ts";
import { noteFiled, noteRefused } from "../tracker-upkeep/sweep.ts";
import { fileWith, LIMIT_REFUSAL, type TrackerWriteDeps } from "../tracker-write-route.ts";
import { type Candidate, candidatesOf, decisionOf, descriptionOf, namesTarget, titleOf } from "./detectors.ts";
import { type Finding, findingHash, readFindings } from "./found.ts";
import { FOUND_PREFIX, type FilingLedger, filedToday, firstSeen, isFiled, isQuiet, loadLedger, observed, quietedUntil, saveLedger, WINDOW_MS, withFiled } from "./ledger.ts";

const HOUR_MS = 60 * 60 * 1000;
/** How long a pass leaves an item alone after a search found it covered, or the tracker refused it: a lasting duplicate is not searched for at every refresh. */
export const QUIET_MS = 30 * 60 * 1000;

/** What acts on a ticket held by a guard rail: nothing the board does until the rail lifts. */
const HELD_ACT = "no board action: it is filed on a later day, or once the tracker has room, if it still holds; or file it by hand";

/** Where a line of the pass is said: the board's log unless a test replaces it. */
type Say = (line: string) => void;

/** What a ticket is filed with, beyond what every filing shares: its title and description, who it is filed as and the Decisions entry's text. */
type Filing = Readonly<{ title: string; description: string; who: string; decision: string }>;

/** What {@link FilingPass.fileUnlessCovered} is asked: the id, the text a search looks for, the filing, and what is done with a ticket that covers it. */
type Ask = Readonly<{ id: string; text: string; filing: Filing; onCovered: (key: string) => Promise<void> }>;

/** What a search says of a target: a ticket covers it, none does, or the tracker could not be asked, which is an unknown and files nothing. */
type Covering = Readonly<{ state: "covered"; key: string } | { state: "clear" } | { state: "unknown" }>;

/** The boards whose pass is running now: a refresh that starts while the last one's pass is still filing leaves it to finish, rather than file a second time beside it. */
const running = new WeakSet<PoolContext>();
/** The lines each board has said, so a failure that lasts is said once, not at every refresh. */
const said = new WeakMap<PoolContext, Set<string>>();

/**
 * One filing pass of `ctx`'s board, unless one is running already or its tracker cannot file and search. A pass that fails (the ledger or the signals cannot be read) is said through `say`, files nothing it could not check, and is
 * tried again at the next refresh.
 * @param ctx the board
 * @param say where a line is said, the board's log unless a test replaces it
 */
export async function syncBoardFiling(ctx: PoolContext, say: Say = log): Promise<void> {
  if (ctx.source.createTicket === undefined || ctx.source.search === undefined || running.has(ctx)) return;
  running.add(ctx);
  await runPass(ctx, once(ctx, say)).catch((err: unknown) => say(`board filing: the pass failed: ${messageOf(err)}`)).finally(() => running.delete(ctx));
}

/**
 * One pass: the detector items, then the workers' findings, then the ledger and the held signals written, whatever failed.
 * @param ctx the board
 * @param say where a line is said
 */
async function runPass(ctx: PoolContext, say: Say): Promise<void> {
  const pass = new FilingPass(ctx, say);
  try {
    await pass.run();
  } finally {
    pass.saveLedger();
  }
}

/**
 * `say`, but a line `ctx`'s board has said before is not said again.
 * @param ctx the board
 * @param say where a line is said
 */
function once(ctx: PoolContext, say: Say): Say {
  const lines = said.get(ctx) ?? new Set<string>();
  said.set(ctx, lines);
  return (line) => {
    if (lines.size >= 500) lines.clear();
    if (!lines.has(line)) say(line);
    lines.add(line);
  };
}

/**
 * The finding `found` of the run `runKey`, as the filing it is.
 * @param runKey the run's ticket key
 * @param found the finding
 */
const filingOfFinding = (runKey: string, found: Finding): Filing => ({
  title: found.title, description: `${found.description}\n\nFound by ${runKey}'s worker outside its ticket's Region.\n`, who: `${runKey}'s worker`, decision: `filed by ${runKey}'s worker: found outside its Region`,
});

/**
 * The detector item `candidate`, as the filing it is.
 * @param candidate the item
 */
const filingOfCandidate = (candidate: Candidate): Filing => ({ title: titleOf(candidate), description: descriptionOf(candidate), who: "the board", decision: decisionOf(candidate.kind) });

/**
 * Whether the text of `ticket` names `text` as a whole.
 * @param ticket the ticket as a search read it, with its title and description
 * @param text the target or title
 */
const namedIn = (ticket: Pick<Ticket, "title" | "description">, text: string): boolean => namesTarget(`${ticket.title}\n${ticket.description}`, text);

/**
 * The `filing-held` signals of this pass, written as the source's list when they differ from the last pass's.
 * @param stateDir the board's state directory
 * @param before the board's signals as the pass read them
 * @param holds the signals this pass holds
 */
function writeHeld(stateDir: string, before: readonly BoardSignal[], holds: readonly BoardSignal[]): void {
  const last = before.filter(({ kind }) => kind === "filing-held");
  if (JSON.stringify(last) !== JSON.stringify(holds)) setSignals(stateDir, "board-filing", holds);
}

/** One pass of a board: the ledger as it stands, whether the tracker is full, and the signals held so far. It files, relates and holds, and records each at once. */
class FilingPass {
  private ledger: FilingLedger;
  private full: boolean;
  private readonly holds: BoardSignal[] = [];
  private readonly candidates: readonly Candidate[];
  private readonly loaded: FilingLedger;
  private readonly signals: readonly BoardSignal[];
  private readonly ctx: PoolContext;
  private readonly say: Say;
  private readonly at: number;

  /**
   * A pass of `ctx`'s board at its clock's time, from its signals and its ledger. THROWS when either cannot be read.
   * @param ctx the board
   * @param say where a line is said
   */
  constructor(ctx: PoolContext, say: Say) {
    this.ctx = ctx;
    this.say = say;
    this.at = ctx.now();
    this.signals = loadSignals(ctx.settings.stateDir);
    this.candidates = candidatesOf(this.signals);
    this.loaded = loadLedger(ctx.settings.stateDir);
    this.ledger = observed(this.loaded, this.candidates.map(({ id }) => id), this.at);
    this.full = this.signals.some(({ kind }) => kind === "tracker-full");
  }

  /** The detector items, then the findings, then the held signals written: a pass that fails part way leaves the last pass's held signals as they were. */
  async run(): Promise<void> {
    await this.fileCandidates();
    await this.fileFindings();
    writeHeld(this.ctx.settings.stateDir, this.signals, this.holds);
  }

  /** The ledger written, when it changed. */
  saveLedger(): void {
    if (JSON.stringify(this.loaded) !== JSON.stringify(this.ledger)) saveLedger(this.ctx.settings.stateDir, this.ledger);
  }

  /** Each detector item, the oldest first, filed or held when it is due. */
  private async fileCandidates(): Promise<void> {
    const oldestFirst = [...this.candidates].sort((a, b) => (firstSeen(this.ledger, a.id) ?? this.at) - (firstSeen(this.ledger, b.id) ?? this.at));
    for (const candidate of oldestFirst) await this.fileCandidate(candidate);
  }

  /** Each finding in the files of the runs on the queue, filed, related or held. */
  private async fileFindings(): Promise<void> {
    for (const { ticket } of this.ctx.store.get().entries) await this.fileRunFindings(ticket.key);
  }

  /**
   * The detector item `candidate`, filed when a pass has held it for the setting's hours, nothing covers it and no guard rail holds it.
   * @param candidate the item
   */
  private async fileCandidate(candidate: Candidate): Promise<void> {
    if (this.isDue(candidate.id)) await this.fileDue(candidate);
  }

  /**
   * Hold the due item `candidate` when a guard rail does, else file it unless a ticket covers it.
   * @param candidate the item
   */
  private async fileDue(candidate: Candidate): Promise<void> {
    const why = this.holdReason();
    if (why !== null) return this.hold(candidate.id, { key: null, since: firstSeen(this.ledger, candidate.id) ?? null, reason: `${why}: would file ${titleOf(candidate)}`, act: HELD_ACT });
    await this.fileUnlessCovered({ id: candidate.id, text: candidate.target, filing: filingOfCandidate(candidate), onCovered: async () => this.hush(candidate.id) });
  }

  /**
   * Whether the item `id` has been held for longer than the setting's hours and nothing leaves it alone: it is not filed already, and not quiet.
   * @param id the item's id
   */
  private isDue(id: string): boolean {
    const first = firstSeen(this.ledger, id);
    return first !== undefined && this.at - first > this.ctx.settings.filing.afterHours * HOUR_MS && !this.isSettled(id);
  }

  /**
   * Whether the ledger has `id` filed, or leaves it alone for now.
   * @param id the item's or finding's id
   */
  private isSettled(id: string): boolean {
    return isFiled(this.ledger, id, this.at) || isQuiet(this.ledger, id, this.at);
  }

  /** Why a ticket may not be filed now, as the start of a held signal's reason, or null when it may: the tracker is full, or the day's cap is reached. */
  private holdReason(): string | null {
    const { dailyCap } = this.ctx.settings.filing;
    if (this.full) return "held because the tracker is near or at its issue limit";
    return filedToday(this.ledger, this.at) >= dailyCap ? `held by the daily cap of ${dailyCap} agent-filed tickets` : null;
  }

  /**
   * Add a `filing-held` signal about `id`.
   * @param id the item's or finding's id
   * @param held what it says: the run it is for (null for the board), since when, why and what acts on it
   */
  private hold(id: string, held: Pick<BoardSignal, "key" | "since" | "reason" | "act">): void {
    this.holds.push({ kind: "filing-held", ...held, target: id });
  }

  /**
   * Leave `id` alone for {@link QUIET_MS}.
   * @param id the item's or finding's id
   */
  private hush(id: string): void {
    this.ledger = quietedUntil(this.ledger, id, this.at + QUIET_MS);
  }

  /**
   * File what `ask` names unless a ticket covers its text, which its `onCovered` is told. Answers the key filed, or null when nothing was: a ticket covers it, the tracker could not be searched, or it refused.
   * @param ask what to file, and what to do when a ticket covers it
   */
  private async fileUnlessCovered(ask: Ask): Promise<string | null> {
    const covering = await this.coveredBy(ask.text);
    if (covering.state === "covered") return ask.onCovered(covering.key).then(() => null);
    return covering.state === "clear" ? this.fileFor(ask.id, ask.filing) : null;
  }

  /**
   * What the tracker says of `text`: a ticket that covers it, none, or (said) that it could not be asked.
   * @param text the target or title
   */
  private async coveredBy(text: string): Promise<Covering> {
    try {
      const key = await this.coveringTicket(text);
      return key === null ? { state: "clear" } : { state: "covered", key };
    } catch (err) {
      return this.searchFailed(text, err);
    }
  }

  /**
   * Say that `text` could not be searched for, and answer that it is unknown: nothing is filed for it this pass.
   * @param text the target or title
   * @param err what the tracker answered
   */
  private searchFailed(text: string, err: unknown): Covering {
    this.say(`board filing: the tracker could not be searched for ${JSON.stringify(text)}, so nothing is filed for it this pass: ${messageOf(err)}`);
    return { state: "unknown" };
  }

  /**
   * The key of an open ticket that names `text`, else of one closed in the last 7 days that does, else null. THROWS when the tracker cannot be asked.
   * @param text the target or title
   */
  private async coveringTicket(text: string): Promise<string | null> {
    const open = (await this.ctx.source.search!(text)).find((ticket) => namedIn(ticket, text));
    return open === undefined ? this.closedCovering(text) : open.key;
  }

  /**
   * The key of a ticket closed in the last 7 days that names `text`, else null. A tracker that cannot list its closed tickets (`closedTickets`) cannot date a close, so none of its closed tickets covers `text`.
   * @param text the target or title
   */
  private async closedCovering(text: string): Promise<string | null> {
    const { source } = this.ctx;
    const closed = (await source.search!(text, { closed: true })).filter((ticket) => namedIn(ticket, text));
    if (closed.length === 0 || source.closedTickets === undefined) return null;
    const recent = new Set((await source.closedTickets(this.at)).filter(({ closedAt }) => this.at - closedAt < WINDOW_MS).map(({ key }) => key));
    return closed.find(({ key }) => recent.has(key))?.key ?? null;
  }

  /**
   * File `filing` for `id` through the write `file_ticket` makes: the key filed, recorded at once, or null when the tracker refused.
   * @param id the item's or finding's id
   * @param filing what to file
   */
  private async fileFor(id: string, filing: Filing): Promise<string | null> {
    const [status, answer] = await fileWith(this.depsOf(), { ...filing, priority: "none", parent: null });
    return status === 200 ? this.recorded(id, (answer as { key: string }).key) : this.refused(id, (answer as { error: string }).error);
  }

  /** The write's seams: the tracker, the clock and the tracker-full report, as the write route has them. */
  private depsOf(): TrackerWriteDeps {
    const { source, now, settings: { stateDir } } = this.ctx;
    return { source, now, noteRefused: (message) => noteRefused(stateDir, message, now()), noteFiled: () => noteFiled(stateDir) };
  }

  /**
   * Record the ticket `key` filed for `id`, in the ledger on disk too, and say so.
   * @param id the item's or finding's id
   * @param key the ticket filed
   */
  private recorded(id: string, key: string): string {
    this.ledger = withFiled(this.ledger, id, { key, now: this.at, counted: true });
    saveLedger(this.ctx.settings.stateDir, this.ledger);
    this.say(`board filing: filed ${key} for ${id}`);
    return key;
  }

  /**
   * Say that the tracker refused to file `id` with `error`, and leave it alone for a while. A refusal for the plan's limit holds the rest of the pass.
   * @param id the item's or finding's id
   * @param error the tracker's words
   */
  private refused(id: string, error: string): null {
    this.say(`board filing: ${id} was not filed: ${error}`);
    this.full = this.full || LIMIT_REFUSAL.test(error);
    this.hush(id);
    return null;
  }

  /**
   * Each finding of the run `key`'s file, and a line for each thing in it that was dropped.
   * @param key the run's ticket key
   */
  private async fileRunFindings(key: string): Promise<void> {
    const { findings, skipped } = readFindings(ticketDir(this.ctx.settings, key), key);
    skipped.forEach((line) => this.say(`board filing: ${line}`));
    for (const finding of findings) await this.fileFinding(key, finding);
  }

  /**
   * The finding `found` of the run `runKey`'s worker: held when it names an escalation item; related to the ticket it names; else filed or held, and related to the run's ticket. Recorded in the ledger by (run, title), so the
   * next pass does nothing for it.
   * @param runKey the run's ticket key
   * @param found the finding
   */
  private async fileFinding(runKey: string, found: Finding): Promise<void> {
    const id = `${FOUND_PREFIX}${runKey}:${findingHash(found.title)}`;
    if (this.isSettled(id)) return;
    if (found.escalation !== null) return this.holdEscalated(id, runKey, found);
    if (found.existing !== null) return this.relate(id, runKey, found.existing);
    await this.fileOrHold(id, runKey, found);
  }

  /**
   * Hold the finding `found` of `runKey`'s worker, which is in an escalation item's area.
   * @param id the finding's id
   * @param runKey the run's ticket key
   * @param found the finding
   */
  private holdEscalated(id: string, runKey: string, found: Finding): void {
    const reason = `${runKey}'s worker found "${found.title}" in the escalation list's ${found.escalation} area: a person decides`;
    this.hold(id, { key: null, since: null, reason, act: "no board action: a person decides whether it is filed; remove the finding from found-on-path.json in the run's folder to clear this" });
  }

  /**
   * Hold the finding `found` when a guard rail does, else file it unless a ticket covers it, and relate what was filed to the run's ticket.
   * @param id the finding's id
   * @param runKey the run's ticket key
   * @param found the finding
   */
  private async fileOrHold(id: string, runKey: string, found: Finding): Promise<void> {
    const why = this.holdReason();
    if (why !== null) return this.hold(id, { key: null, since: null, reason: `${why}: would file ${found.title} (found by ${runKey}'s worker)`, act: HELD_ACT });
    const key = await this.fileUnlessCovered({ id, text: found.title, filing: filingOfFinding(runKey, found), onCovered: (covering) => this.relate(id, runKey, covering) });
    if (key !== null) await this.linkRelated(key, runKey);
  }

  /**
   * Relate `from` to `to` for the finding `id`, and record `to` as its ticket, so nothing is filed for it; a relation the tracker refuses is said and tried again later.
   * @param id the finding's id
   * @param from the run's ticket key
   * @param to the ticket that covers the finding
   */
  private async relate(id: string, from: string, to: string): Promise<void> {
    if (!(await this.linkRelated(from, to))) return this.hush(id);
    this.ledger = withFiled(this.ledger, id, { key: to, now: this.at, counted: false });
  }

  /**
   * Whether `from` is now related to `to`: a tracker that cannot relate tickets is said, and counts as related, so a finding is not looked at again for it.
   * @param from the ticket the relation is made on
   * @param to the other ticket
   */
  private async linkRelated(from: string, to: string): Promise<boolean> {
    if (this.ctx.source.link === undefined) return this.cannotRelate(from, to);
    return this.tryLink(from, to);
  }

  /**
   * Relate `from` to `to` through the tracker, answering whether it did.
   * @param from the ticket the relation is made on
   * @param to the other ticket
   */
  private async tryLink(from: string, to: string): Promise<boolean> {
    try {
      await this.ctx.source.link!(from, to, "related");
      return true;
    } catch (err) {
      return this.linkFailed(from, to, err);
    }
  }

  /**
   * Say that the tracker refused to relate `from` to `to`, and answer false.
   * @param from the ticket the relation was to be made on
   * @param to the other ticket
   * @param err what the tracker answered
   */
  private linkFailed(from: string, to: string, err: unknown): boolean {
    this.say(`board filing: ${from} could not be related to ${to}: ${messageOf(err)}`);
    return false;
  }

  /**
   * Say that the tracker cannot relate tickets, and answer true: the finding is not looked at again for it.
   * @param from the ticket the relation was to be made on
   * @param to the other ticket
   */
  private cannotRelate(from: string, to: string): boolean {
    this.say(`board filing: this tracker cannot relate tickets, so ${from} is not related to ${to}`);
    return true;
  }
}
