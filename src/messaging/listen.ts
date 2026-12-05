// `messaging:listen` (a11ign/a11ign#2907): THE LONG-RUNNING PROGRAM THE `chairman-listen` UNIT RUNS. It reads the chairman's ids and the bot
// token from their files, takes the single-instance lock, and hands Telegram's updates to the inbound core until it is told to stop.
// `poll.ts` is the loop; this file is everything that has to be true BEFORE the loop starts, and the exit code after it.
//
// **ONE LISTENER, AND TWO THINGS ENFORCE IT.** The lock file here refuses a second instance on this host, naming the pid that holds it; a
// `409 Conflict` from Telegram refuses one anywhere else (another host with the same token, a `messaging:pair` still running). Neither is
// retried: a listener that waits for the other to stop is a second poller the moment it does.
//
// **A LOCK THAT OUTLIVES ITS HOLDER MUST NOT LOCK THE HOST OUT.** The file names the pid AND the process's start time, so after a crash
// (`Restart=on-failure` restarts the unit with the old file still there) or a reboot that gave the pid to somebody else, the lock is
// recognised as stale and taken over.
//
// **NOTHING IS SENT TO A WORKER FROM HERE.** `handle` says `forward` for an accepted message and `createForwarder` hands it to `answers.ts`
// (#2908), which checks it with `isAccepted` and writes the chairman-attributed comment and the labels; the chairman is told what happened.
// What is NOT an answer (a message that replies to nothing the organisation asked) goes to row 10's `converse`, which queues it for the `liaison` and nobody else.
//
// **THE QUEUE LOADS ON THE FIRST MESSAGE, AND ONLY `converse.ts` NAMES IT.** `prompt-session.ts` and `wake.ts` read the project's declaration when they are
// imported and REFUSE without it (the `chairman-listen` unit sets `$AGENT_ORG_HOST`, #3064). A message `converse` could not queue for that reason is TOLD to the
// chairman (a send) and ledgered `refused` by `tellingWhenUndelivered`, never dropped. When that send fails too, the notice is sent again every minute, up to
// three times (`retryUndeliveredNotices`, A11-502), and a last failure is said on the journal.
//
// **THE GITHUB WRITES ARE THE UNIT'S ACCOUNT, NEVER THE PERSON'S (#1967).** This is the one program here that writes to GitHub, so it refuses to
// start where no account is declared, as `watch.ts` does for its reads.
//
// EXIT CODES: 0 stopped when told to (or messaging is off, or `--help`), 1 failed while running, 2 REFUSED to start or told to stop by Telegram (a flag it
// does not have, config, secrets, no chairman paired yet, the lock, a 409). The unit does not restart a 2: a refusal does not mend itself, and restarting one
// that is a 409 makes this listener the second poller in a fight.

import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { toolVersionLine } from "../lib/tool-version.ts";
import { HOME_CHECKOUT } from "../project-config.ts";
import { ANSWER_PREFIX } from "../project-vocabulary.ts";
import { createAnswers } from "./answers.ts";
import type { Answered, GithubWriter } from "./answers.ts";
import { MessagingConfigRefusal, type MessagingOn, readMessagingConfig } from "./config.ts";
import { createConverse, notReached } from "./converse.ts";
import { createGithubWriter } from "./github-writer.ts";
import { createInbound } from "./inbound.ts";
import { createLedger, describeError } from "./ledger.ts";
import { createOffsetStore } from "./offsets.ts";
import { messagingListener } from "./plugin.ts";
import type { MessagingProvider } from "./provider-contract.ts";
import { SecretFileRefusal } from "./secret.ts";
import { accountIsDeclared, defaultLedgerPath, readChairman, trackerRepo } from "./state.ts";
import type { Readers } from "./placeholders.ts";
import { createWatchReaders, hostFiles } from "./watch-list.ts";
import { attemptAsync } from "../lib/attempt.ts";

export const EXIT = Object.freeze({ ok: 0, failed: 1, refused: 2 });

export const USAGE = [
  "usage: messaging:listen [-h | --help]",
  "  Long-running: polls Telegram for the chairman's messages and hands them to the inbound core. One listener per bot; the `chairman-listen` unit runs it.",
  "  It takes no flags but --help: the project comes from $AGENT_ORG_HOST, and a second instance is refused.",
  "  -h, --help    print this and exit: nothing is read, no lock is taken and no request is made",
].join("\n");
const LOCK_FILE = "listener.lock";
const OFFSET_FILE = "offset.json";
const LOCK_FILE_MODE = 0o600;
const STATE_DIRECTORY_MODE = 0o700;
/** Field 22 of `/proc/<pid>/stat` is the start time. Everything up to the command's closing parenthesis is skipped, since a command may hold spaces, so the
 * array begins at field 3 (the state) and field 22 is index 22 - 3 = 19. It was 20, which is field 23, the virtual size: a different number that passed every test that injects it. */
const START_TIME_FIELD = 19;

/** The label that wakes `ceo` with the answer: the vocabulary's answer prefix and the session, never a literal (`project-vocabulary.test.ts` refuses one). */
const ANSWER_LABEL = `${ANSWER_PREFIX}ceo`;
const WRITE_FAILED_TEXT = "Could not reach GitHub to record that. Nothing was written; do it again to retry.";

/** The lock is held by a live listener. `holder` is its pid. */
export class ListenerLockHeld extends Error {
  holder: number;

  constructor(path: string, holder: number) {
    super(`another messaging:listen is running here (pid ${holder}, lock ${path}): one listener per bot; stop it first`);
    this.name = "ListenerLockHeld";
    this.holder = holder;
  }
}

/**
 * What a caller may leave out. A spread and not parameter defaults, as `watch.ts` does. `root` is `HOME_CHECKOUT` and NOT `process.cwd()` (#3485): the unit in
 * tool form runs from the TOOL's checkout, which holds no `.agent-org/`, so a cwd root exited 2 on the project declaration; `$AGENT_ORG_HOST` names the project there,
 * and where it is unset the installed layout still answers the directory the command ran in.
 */
const DEFAULT_DEPS = () => ({
  root: HOME_CHECKOUT, home: homedir(), now: Date.now, fetch: globalThis.fetch, signal: undefined as AbortSignal | undefined,
  sleep: (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }),
  out: (line: string) => console.log(line), err: (line: string) => console.error(line),
  onForward: undefined as ((accepted: Readonly<Record<string, any>>) => Promise<void> | void) | undefined,
  converse: undefined as ((accepted: Readonly<Record<string, any>>) => Promise<void> | void) | undefined,
  github: undefined as GithubWriter | undefined,
  readers: undefined as Readers | undefined,
  env: process.env as Record<string, string | undefined>,
});

type NoticeSend = (message: { text: string; replyTo?: string; }) => Promise<{ messageRef: string; }>;

/** How often the listener looks for a notice it could not send (A11-502): about one poll, the "next tick" the chairman's message missed. */
export const NOTICE_RETRY_EVERY_MS = 60_000;
/** The tries one notice gets after the first, counted from its `converse-notice` lines, before the listener gives up on it and says so. */
export const NOTICE_MAX_TRIES = 3;
/** A refused message older than this is not told again: a ledger from long ago is not replayed when the listener starts. */
export const NOTICE_MAX_AGE_MS = 24 * 60 * 60_000;
const NOTICE_ORIGIN = "converse-notice";

type NoticeLedger = { read: () => Record<string, any>[]; append: (entry: Record<string, unknown>) => unknown; };

/** A refused message the chairman was not told about, and the tries made since: what `retryUndeliveredNotices` sends again. */
type Unsent = { updateId: unknown; messageRef: string; tries: number; };

async function listen(deps: Parameters<typeof main>[0], config: MessagingOn): Promise<void> {
  const { root, home, now, fetch: fetchImpl, sleep, err, signal, onForward, converse, github, readers } = { ...DEFAULT_DEPS(), ...deps };
  const chairman = readChairman(config.chairmanFile);
  const state = stateDirectory(home);
  const lock = acquireLock(join(state, LOCK_FILE));
  let stopRetries = async () => {};
  try {
    const ledger = createLedger({ path: defaultLedgerPath(home), now });
    const inbound = createInbound({ ledger, chairman });
    // The listening provider of the plugin the project names (A11-162): it reads the token and the chairman's chat id as the listener always did, and not the announcements channel.
    const provider = await messagingListener(config, { fetch: fetchImpl, sleep, log: err });
    const send = (message: { text: string; replyTo?: string; }) => provider.send(message);
    // The queue is `prompt:session`'s own, at the path it and the gate resolve from no `--ledger`: a message for the liaison lands where the liaison's next wake reads it.
    const conversation = createConverse({ chairman, ledger, send, now });
    // `explain` and `stuck` order the liaison through the one module that queues (`converse.ts`); nothing else here can.
    const verifying = readers ?? (github === undefined ? await verifyingReaders({ root, now, err }) : undefined);
    const answers = createAnswers({ ledger, github: github ?? createGithubWriter(), chairman, answerLabel: ANSWER_LABEL, now, readers: verifying, orders: { liaison: (order) => conversation.orderLiaison(order) } });
    if (provider.listen === undefined) throw new Error(`messaging.provider ${config.provider} cannot listen: its plugin offers no inbound loop`);
    const stopping = stoppableBy(signal);
    stopRetries = startNoticeRetries({ ledger, send, now, log: err, signal: stopping });
    await provider.listen({
      inbound, offsets: createOffsetStore(join(state, OFFSET_FILE), { log: err }), chairman, sleep, log: err, signal: stopping,
      onForward: onForward ?? createForwarder({ answers, send, converse: tellingWhenUndelivered({ ledger, send, converse: converse ?? conversation.forward }), log: err, clearKeyboard: clearKeyboardOf(provider) }),
    });
  } finally {
    await stopRetries();
    lock.release();
  }
}

/**
 * The walk-through's `Verify:` reads: the watcher's own, over read-only `gh` and `systemctl`, for the project's tracker. A caller that injected its own `github` is a test's and has none unless it brings them.
 * **A WALK IS AN OPTIONAL CAPABILITY OF A LISTENER THAT ANSWERS REQUESTS, SO IT DOES NOT TAKE THE LISTENER DOWN:** a project with no readable tracker is told on the journal, and a procedure is then refused
 * on its first press (`answers.ts`: no readers, nothing written) while every other request is answered as it was.
 *
 * `{{fleet.*}}` and `{{gate.*}}` read the files `hostFiles` names, so a `Verify:` over a worker power-on can be read (#3646).
 */
export async function verifyingReaders({ root, now, err }: { root: string; now: () => number; err: (line: string) => void; }): Promise<Readers | undefined> {
  try {
    return createWatchReaders(trackerRepo(root), now, await hostFiles({ root, err: (line) => err(`messaging:listen: ${line}`) }));
  } catch (error) {
    err(`messaging:listen: walk-throughs are off, so a procedure brief is refused: ${describeError(error)}`);
    return undefined;
  }
}

/**
 * What the listener does with an accepted value: it answers a request on its row and tells the chairman what happened, and hands anything else to
 * `converse`. `send` speaks to the chairman's chat, so a reply needs no chat id, and a button press is NOT answered again here: `runListener` stops
 * the spinner of every press before the core sees it, and Telegram takes one answer per query.
 *
 * A message the answers path says can no longer be answered has its keyboard taken off FIRST (a11ign/a11ign#3423), so a second press cannot happen while the
 * reply is on its way; a failure to do it is logged and does not stop the reply, which is what the chairman is owed.
 *
 * A reply that carries `actions` is sent with them, and `recordSent` is told the sent message's ref (a11ign/a11ign#3425: the walk's next step is a message the ledger must know to understand a press under it).
 *
 * `clearKeyboard` is the provider's; a caller with none draws no keyboards.
 */
export function createForwarder({ answers, send, converse, log, clearKeyboard }: {
        answers: { answer: (accepted: Readonly<Record<string, any>>) => Promise<Answered>; }; send: (message: { text: string; actions?: { label: string; data: string; }[]; }) => Promise<any>;
        converse: (accepted: Readonly<Record<string, any>>) => Promise<void> | void; log: (line: string) => void;
        clearKeyboard?: (messageRef: string) => Promise<void>;
    }): (accepted: Readonly<Record<string, any>>) => Promise<void> {
  return async (accepted) => {
    let result: Answered | null = null;
    try {
      result = await answers.answer(accepted);
    } catch (error) {
      // The update is in the ledger already, so it will not come again; the chairman is told, and the next press resumes from the last step recorded.
      log(`messaging:listen: update ${accepted.updateId} could not be answered: ${error instanceof Error ? error.message : String(error)}`);
      await send({ text: WRITE_FAILED_TEXT });
      return;
    }
    if (result.action !== "reply") return converse(accepted);
    if (result.clearKeyboard !== null && clearKeyboard !== undefined) {
      await clearKeyboard(result.clearKeyboard).catch((error) => log(`messaging:listen: could not take the keyboard off message ${result.clearKeyboard}: ${error instanceof Error ? error.message : String(error)}`));
    }
    const sent = await send({ text: result.text, ...(result.actions === undefined ? {} : { actions: result.actions }) });
    result.recordSent?.(String(sent?.messageRef));
  };
}

/** The forwarder's `clearKeyboard` for a provider: the provider's own (messaging contract 1.1), and nothing to do for one without it, which draws no keyboards. */
export function clearKeyboardOf(provider: Pick<MessagingProvider, "clearKeyboard">): (messageRef: string) => Promise<void> {
  return async (messageRef) => { await provider.clearKeyboard?.(messageRef); };
}

/**
 * Runs `retryUndeliveredNotices` now and every `NOTICE_RETRY_EVERY_MS` until `signal` aborts, one pass at a time. A pass that throws (the ledger could not be
 * read) is said on the journal and the next one runs. Returns the stop, which the listener awaits before it releases its lock: it clears the timer and
 * waits for a pass already under way, so no line is written after the lock is gone.
 */
export function startNoticeRetries({ signal, every = NOTICE_RETRY_EVERY_MS, ...port }: Parameters<typeof retryUndeliveredNotices>[0] & { signal: AbortSignal; every?: number; }): () => Promise<void> {
  let inFlight: Promise<void> | null = null;
  const pass = async () => {
    try {
      const retried = await attemptAsync(() => retryUndeliveredNotices(port));
      if (!retried.ok) port.log(`messaging:listen: the undelivered notices could not be read: ${describeError(retried.error)}`);
    } finally {
      inFlight = null;
    }
  };
  const tick = () => { if (inFlight === null && !signal.aborted) inFlight = pass(); };
  const timer = setInterval(tick, every);
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
  tick();
  return async () => {
    clearInterval(timer);
    await inFlight;
  };
}

/**
 * THE NOTICE A REFUSED MESSAGE OWED THE CHAIRMAN IS SENT AGAIN (A11-502). `tellingWhenUndelivered` tells him once, at the time; when that send fails too,
 * the ledger holds the `refused` line with no `ackRef` and nobody was told. Only the notice is sent again, as a reply to his message: the ledger never holds
 * his words, so the message itself cannot be. Each try is one `converse-notice` line; the last failure is said once on the journal, and nothing tries after it.
 */
export async function retryUndeliveredNotices({ ledger, send, now, log }: {
        ledger: NoticeLedger; send: NoticeSend; now: () => number; log: (line: string) => void;
    }): Promise<void> {
  for (const unsent of undeliveredNotices(ledger.read(), now())) {
    const attempt = unsent.tries + 1;
    const ack = await sendNotice(send, unsent.messageRef);
    ledger.append({
      direction: "out", origin: NOTICE_ORIGIN, updateId: unsent.updateId, messageRef: unsent.messageRef, ackRef: ack.ref, attempt,
      error: ack.error === null ? null : describeError(ack.error),
    });
    if (ack.ref === null && attempt >= NOTICE_MAX_TRIES) {
      log(`messaging:listen: the chairman's message ${String(unsent.updateId)} was not delivered and could not be acknowledged after ${NOTICE_MAX_TRIES} tries`);
    }
  }
}

/**
 * PURE. The refused messages whose notice was never sent (`isUntoldRefusal`), at most `NOTICE_MAX_AGE_MS` old, with no `converse-notice` line for its
 * `updateId` that has an `ackRef`, and fewer than `NOTICE_MAX_TRIES` tries of its own.
 */
export function undeliveredNotices(lines: Record<string, any>[], nowMs: number): Unsent[] {
  const notices = lines.filter((line) => line.origin === NOTICE_ORIGIN);
  return lines
    .filter((line) => isUntoldRefusal(line, nowMs))
    .map((line) => ({ line, tries: notices.filter((notice) => notice.updateId === line.updateId) }))
    .filter(({ tries }) => tries.length < NOTICE_MAX_TRIES && !tries.some((notice) => notice.ackRef !== null))
    .map(({ line, tries }) => ({ updateId: line.updateId, messageRef: String(line.messageRef), tries: tries.length }));
}

/**
 * Whether `line` is the one `tellingWhenUndelivered` writes when its notice could not be sent. ONLY THAT ONE: `converse.ts` writes its own `refused` line,
 * always with a `delivery` field, and there `ackRef` is its "Got it" acknowledgement, sent apart from the "not delivered" notice; reading a null there as
 * "not told" would send the notice twice.
 */
function isUntoldRefusal(line: Record<string, any>, nowMs: number): boolean {
  return line.origin === "converse" && line.verdict === "refused" && !("delivery" in line) && line.ackRef === null && nowMs - Date.parse(String(line.ts)) <= NOTICE_MAX_AGE_MS;
}

/** Tells the chairman his message `replyTo` was not delivered. Never throws: a failed send is `ref: null` with its `error`. */
async function sendNotice(send: NoticeSend, replyTo: string): Promise<{ ref: string | null; error: unknown; }> {
  try {
    return { ref: (await send({ text: notReached(), replyTo })).messageRef, error: null };
  } catch (error) {
    return { ref: null, error };
  }
}

/**
 * A message `converse` could not take, because it threw before it wrote a ledger line of its own (the queue would not load, which is what a missing
 * `$AGENT_ORG_HOST` looks like, or would not run), is TOLD to the chairman as not delivered and ledgered `refused`, then thrown. One `converse` did account
 * for keeps its own line, and its throw stands: a second line would say the same message was refused after it was queued.
 */
export function tellingWhenUndelivered({ ledger, send, converse }: {
        ledger: { read: () => Record<string, any>[]; append: (entry: Record<string, unknown>) => unknown; }; send: NoticeSend;
        converse: (accepted: Readonly<Record<string, any>>) => Promise<unknown> | unknown;
    }): (accepted: Readonly<Record<string, any>>) => Promise<void> {
  async function refuse(accepted: Readonly<Record<string, any>>, cause: unknown): Promise<never> {
    const ack = await sendNotice(send, String(accepted.messageId));
    ledger.append({
      direction: "in", origin: "converse", updateId: accepted.updateId, messageRef: String(accepted.messageId), verdict: "refused", handoff: null,
      ackRef: ack.ref, error: describeError(cause),
    });
    if (ack.error !== null) throw new Error("the queue could not be reached and the chairman could not be told", { cause: ack.error });
    throw new Error(`the queue could not be reached (message update ${accepted.updateId})`, { cause });
  }

  return async (accepted) => {
    try {
      await converse(accepted);
    } catch (cause) {
      if (ledger.read().some((line) => line.origin === "converse" && line.updateId === accepted.updateId)) throw cause;
      await refuse(accepted, cause);
    }
  };
}

/** One signal that also aborts on SIGTERM and SIGINT, so `systemctl stop` ends a long poll at once. */
function stoppableBy(given: AbortSignal | undefined): AbortSignal {
  const controller = new AbortController();
  const stop = () => controller.abort();
  if (given?.aborted === true) stop();
  given?.addEventListener("abort", stop, { once: true });
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  return controller.signal;
}

/** Where the listener keeps its lock and offset: beside the ledger it shares with the watcher. */
export function stateDirectory(home: string): string {
  return dirname(defaultLedgerPath(home));
}

/**
 * Takes the lock or throws `ListenerLockHeld`. Created exclusively (`wx`), so two instances starting together cannot both succeed on a
 * fresh file; a stale file is removed and the exclusive create tried once more. Two instances racing for the SAME stale file are the
 * one gap, and Telegram's 409 is what closes it.
 */
export function acquireLock(path: string, { pid = process.pid, exists = pidExists, startOf = processStart }: { pid?: number; exists?: (pid: number) => boolean; startOf?: (pid: number) => string | null; } = {}): { path: string; release: () => void; } {
  mkdirSync(dirname(path), { recursive: true, mode: STATE_DIRECTORY_MODE });
  for (const attempt of [1, 2]) {
    try {
      const descriptor = openSync(path, "wx", LOCK_FILE_MODE);
      try {
        writeSync(descriptor, `${pid} ${startOf(pid) ?? ""}\n`);
      } finally {
        closeSync(descriptor);
      }
      return { path, release: () => releaseLock(path, pid) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const holder = readLock(path);
      if (holder !== null && holderIsLive(holder, { exists, startOf })) throw new ListenerLockHeld(path, holder.pid);
      if (attempt === 2) throw new Error(`${path}: could not take the lock after clearing a stale one`, { cause: error });
      unlinkSync(path);
    }
  }
  throw new Error(`${path}: unreachable`);
}

/** Who the lock file names, or null when it names nobody readable. */
function readLock(path: string): { pid: number; start: string | null; } | null {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const [pidText, start] = text.trim().split(" ");
  const pid = Number(pidText);
  return Number.isSafeInteger(pid) && pid > 0 ? { pid, start: start ?? null } : null;
}

/** Removes the lock only while it is still this process's: a successor's is not ours to delete. */
function releaseLock(path: string, pid: number) {
  if (readLock(path)?.pid === pid) unlinkSync(path);
}

/** When the process started, as the kernel counts it; null where the kernel does not say (not Linux, or no such process). */
export function processStart(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[START_TIME_FIELD] ?? null;
  } catch {
    // No /proc, or no such pid: either way there is no start time to compare, and the pid alone decides.
    return null;
  }
}

/** Whether a process with this pid exists; one we may not signal still exists. */
function pidExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function holderIsLive({ pid, start }: { pid: number; start: string | null; }, { exists, startOf }: { exists: (pid: number) => boolean; startOf: (pid: number) => string | null; }): boolean {
  if (!exists(pid)) return false;
  const current = startOf(pid);
  // A start time that differs means the pid was handed to a different process since: the holder is gone.
  return start === null || current === null || start === current;
}

/** Returns the exit code. */
export async function main(deps: {
    root?: string; home?: string; now?: () => number; fetch?: typeof fetch; signal?: AbortSignal; sleep?: (ms: number) => Promise<void>;
    out?: (line: string) => void; err?: (line: string) => void; onForward?: (accepted: Readonly<Record<string, any>>) => Promise<void> | void;
    converse?: (accepted: Readonly<Record<string, any>>) => Promise<void> | void; github?: GithubWriter; readers?: Readers;
    env?: Record<string, string | undefined>; argv?: string[];
} = {}): Promise<number> {
  const { root, home, out, err, env, github } = { ...DEFAULT_DEPS(), ...deps };
  // THE FLAGS ARE READ BEFORE ANYTHING ELSE (a11ign/agent-org#513): `--help` once ran the poller, which Telegram answers with a 409 to the listener that is already running.
  try {
    const { values } = parseArgs({ args: deps.argv ?? [], options: { help: { type: "boolean", short: "h" } } });
    if (values.help === true) {
      out(USAGE);
      return EXIT.ok;
    }
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    err(`messaging:listen: ${error.message}\n${USAGE}`);
    return EXIT.refused;
  }
  try {
    const config = readMessagingConfig(root, { home });
    // OFF IS SILENT AND CONSTRUCTS NOTHING: no secret is read, no lock taken, no directory made.
    if (!config.enabled) {
      out("messaging: OFF (no `messaging` key in .agent-org/project.json); nothing to listen for");
      return EXIT.ok;
    }
    if (github === undefined && !accountIsDeclared(env)) {
      err("messaging:listen: no GitHub account is declared (GH_CONFIG_DIR, or an agent workspace); refusing to write as whoever `gh` last logged in as (#1967)");
      return EXIT.refused;
    }
    await listen(deps, config);
    return EXIT.ok;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    err(`messaging:listen: ${error instanceof MessagingConfigRefusal ? "MALFORMED -- " : ""}${error.message}`);
    return exitCodeFor(error);
  }
}

/** The exit code: a refusal that restarting cannot mend is `refused`, anything else `failed`. */
function exitCodeFor(error: unknown): number {
  // A provider says a failure restarting cannot mend with `refusal: true` (messaging contract 1.1): two pollers on one bot is one.
  const isRefusal = error instanceof MessagingConfigRefusal || error instanceof SecretFileRefusal || error instanceof ListenerLockHeld
    || (error as { refusal?: unknown } | null)?.refusal === true;
  return isRefusal ? EXIT.refused : EXIT.failed;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // #3443: THE LISTENER IS LONG-RUNNING AND HOLDS ITS MODULES, so its journal's first line says which agent-org version it loaded: the proof that a move of the tool
  // checkout was followed by a restart, and the line `orchestrator`'s read-back after a move looks for.
  console.log(toolVersionLine());
  process.exitCode = await main({ argv: process.argv.slice(2) });
}
