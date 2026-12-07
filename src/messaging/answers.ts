// ANSWERS (a11ign/a11ign#2908, decision 2(c)): A BUTTON PRESS OR A REPLY RESOLVES A REQUEST ON ITS OWN ROW. The function that writes a
// chairman-attributed row comment, so it is the one `isAccepted` (./inbound.ts) exists for.
//
// WHAT ONE ANSWER WRITES, IN THIS ORDER, and the order is the design: (1) a row comment carrying the provenance line, (2) `needs:chairman`
// removed (taking the label off IS the act of answering), (3) `answer:ceo` set so `ceo` is woken with the answer as data. **The label
// steps are last so a failed comment leaves the row still asking**, never answered-and-silent.
//
// **THE LEDGER IS THE MEMORY, AS IN THE CORE AND THE INBOUND.** Each completed step is a ledger line (`direction: "answer"`), so:
//   * the same press twice writes once, and a button pressed after the row was answered gets "already answered", not a second comment;
//   * a failure BETWEEN steps is resumed by the next press, which does only the steps the ledger lacks. Without that, a failure after (2)
//     leaves a row with neither label, and the next press would see "label gone" and write nothing: answered, silent, and nobody woken.
// The lines carry NO `key` field, so the fold in ledger.ts (which skips lines without a string `key`) never mistakes one for a
// notification, and no text of the chairman's: ids, a step, the option id.
//
// **WHICH ROW: THE LEDGER, NEVER THE MESSAGE.** The bot message the press sits under (or the reply points at) is looked up among the
// ledger's SENT lines, and only a `request:` key is an answerable thing. A chat message cannot name a row of its own choosing, and a
// button's data is only an option id, checked against the options the row's brief offers NOW.
//
// **A PRESS ANSWERS THE MESSAGE IT SITS UNDER.** If a row is re-asked, a press on the OLD message is "already answered" (its steps are
// done), not an answer to the new ask. A reply to the CLEARED or a reminder message of a request that is asking again does answer the
// new ask: those messages name the row, and the row is what is asking.
//
// **THE BUTTONS, AND WHAT EACH ONE MEANS (a11ign/a11ign#3423).** The vocabulary is closed and `inbound.ts`'s (an unknown `callback_data` never reaches
// here); the meaning is this module's, and it is routed by the ledger-known message the press sits under, never by the data:
//   * an option id, `approve` or `done` RESOLVES the request: the three writes above, unchanged. (`done` outside a walk-through is the answers path;
//     the walk-through's step advance is C2's and is not here.)
//   * `later` SNOOZES the request's reminders for 24 hours: one ledger line, the label stays, so it is NOT an answer (`snoozedUntil` is what the watcher reads).
//   * `explain` and `stuck` each send the LIAISON one order, through a port (`orders`): this module queues nothing itself, and the one file that may queue is `converse.ts`.
//     When the liaison's queue refuses, `converse.ts` queues it for `ceo` (the chairman's order, a11ign/a11ign#3538) and the press is told so in plain words (`told`); when neither
//     takes it the press is told nothing was sent. **The chairman never reads a queue's refusal or an error's text here:** they go to the ledger (`error`), which is where they are kept.
//   * `forme` ("Do it for me") writes ONE ledger line, `{direction: "answer", step: FORME_STEP, via: "button", messageRef}`, which is the chairman's OK as `chairman:queue add` verifies it
//     (`verifyApproval`, ./session-queue.ts). It is NOT an answer: the label stays and `ceo` is not woken, because a press asks for a thing to be done and the request is still asking. The ASK itself is
//     still the liaison's `chairman:queue add`. The press is told, in plain words, that it is queued for his session, and never what the queue holds. A second press on the same message writes nothing.
// A press on a message whose request is answered (or no longer asking) is told so, and its keyboard is taken off (`clearKeyboard`): a second press cannot happen.
//
// **A REQUEST WHOSE BRIEF HAS A `Steps:` LIST IS WALKED (a11ign/a11ign#3425), AND ITS PRESSES GO TO `walk.ts`.** `done` there is not the answer: it reads the step's `Verify:` and moves the walk on, and only
// the last verified step makes the three writes above. `stuck` orders the liaison ONCE PER STEP (not once per message, since a step that was not seen is sent again under a new one), `later` and `explain`
// are as they are, and a TYPED REPLY under a walk is conversation and never the answer (it goes to the liaison, B3): a sentence must not finish a procedure. Without a `readers` to verify with, a
// procedure is refused and nothing is written, because a Done that resolved the request unread would be the echo the walk exists to prevent.
//
// WHAT THIS DOES NOT DO: send anything. It returns what the caller (the listener) must send, as `inbound.handle` does, and it is handed
// a GitHub writer rather than reaching for `gh`. THE REPLY TARGET IS IN THE BRANDED VALUE (`replyToMessageId`, minted by `inbound.ts`), so
// there is no unbranded input: it can only choose WHICH ledger-known request the chairman's verified text lands on, never widen what a
// verified answer may do.
//
// **THE CHAIRMAN'S TEXT IS QUOTED, NEVER PASTED.** Row comments are read by line-anchored parsers (`Not-before:`, `Acceptance:`) and by a
// regex for the `chairman-options` HTML comment, so a reply is written as a blockquote with its HTML comment markers escaped.

import type { Readers } from "./placeholders.ts";
import type { Walk } from "./sources/requests.ts";
import type { WalkReply } from "./walk.ts";
import { FALLBACK_RECIPIENT, RECIPIENT } from "./converse.ts";
import { actionData, isAccepted, optionData, parseButtonData } from "./inbound.ts";
import { describeError, STATUS } from "./ledger.ts";
import { FORME_STEP } from "./session-queue.ts";
import { latestBrief, NEEDS_CHAIRMAN, parseChairmanOptions, parseRequestKey, readWalk } from "./sources/requests.ts";
import { createWalk, RETRY_BUTTONS, STEP_BUTTONS, stepMessageOf, stepOf, walkProgress } from "./walk.ts";

/** The three writes, in the order they are made. Pinned by the test: the label steps are last. */
export const STEPS = Object.freeze(["comment", "remove-label", "set-answer"]);

const ANSWER_DIRECTION = "answer";
/** What a "Do it for me" press is told: plain words, and nothing of what the queue holds. */
const FORME_QUEUED = "I've asked your session to do this. Nothing happens until it reads the queue.";
const FORME_ALREADY = "Your session was already asked about this. Nothing was written again.";
/** What a press is told when neither the liaison nor the fallback took its order: plain words, nothing of the queue's refusal in them. */
const ORDER_LOST = `I couldn't pass that to the ${RECIPIENT} or to ${FALLBACK_RECIPIENT}, so nothing was sent. Press again to retry.`;
/** How long `later` holds a request's reminders back. */
export const SNOOZE_MS = 24 * 60 * 60 * 1000;
const MAX_ASK_QUOTED = 500;
export const PROVENANCE = "Chairman answered via Telegram, verified id";

/**
 * What a request message's button carries as `callback_data`. Only the option id: the row comes from the ledger, so the 64 bytes
 * Telegram allows are never the limit.
 */
export function buttonData(optionId: string): string {
  return optionData(optionId);
}

/** The words a button may say, by the action it carries: the closed set of chairman point 5. */
export const ACTION_LABELS = Object.freeze({
  approve: "Approve", done: "Done", stuck: "Stuck", later: "Later", explain: "Explain more", forme: "Do it for me",
} as Record<string, string>);
/** Presses that resolve the request, as an option does, and so carry an option of their own. */
const RESOLVING = new Set(["approve", "done"]);
/** Presses that leave the request asking. */
const SIDE_ACTIONS = new Set(["later", "explain", "stuck", "forme"]);
/** The most buttons one message carries (Telegram's own limit is far higher; a phone's screen is the limit): the two fixed buttons leave this many for options. */
const MAX_BUTTONS = 8;
const FIXED_BUTTONS = 2;
/** The extra fixed button a brief that names an act adds. */
const FORME_BUTTONS = 1;
const MAX_BUTTON_LABEL = 64;

/**
 * The keyboard a request message carries: its options, or Approve when it offers none, then Explain more and Later, then "Do it for me" when the brief names the
 * act it would do (a11ign/a11ign#3982: with no act named a press would OK an unnamed act, and the OK must be for a stated one). A request with more options than
 * the keyboard has room for carries NO keyboard (all or nothing, as `parseChairmanOptions` is): typing an answer still works, and a row of buttons
 * missing the option the chairman meant is a quieter wrong than none. The room is counted WITH the act's button, so the button is never what is dropped.
 *
 * `act` is the act the brief names, from `parseChairmanAct`; null or absent draws no "Do it for me".
 */
export function requestActions(options: { id: string; label: string; }[], act: string | null = null): { label: string; data: string; }[] {
  const names = act === null ? ["explain", "later"] : ["explain", "later", "forme"];
  if (options.length > MAX_BUTTONS - FIXED_BUTTONS - (act === null ? 0 : FORME_BUTTONS)) return [];
  const answers = options.length > 0
    ? options.map(({ id, label }) => ({ label: `${id}: ${label}`.slice(0, MAX_BUTTON_LABEL), data: optionData(id) }))
    : [{ label: ACTION_LABELS.approve, data: actionData("approve") }];
  return [...answers, ...buttonsOf(names)];
}

/** The buttons for these words, in this order. */
function buttonsOf(names: readonly string[]): { label: string; data: string; }[] {
  return names.map((name) => ({ label: ACTION_LABELS[name], data: actionData(name) }));
}

/**
 * A walk step's keyboard: Done, Stuck and Explain more (a11ign/a11ign#3425, chairman point 3), or after a read that did not show the step, Done again, Stuck and Later.
 */
export function walkActions({ retry = false }: { retry?: boolean; } = {}): { label: string; data: string; }[] {
  return buttonsOf(retry ? RETRY_BUTTONS : STEP_BUTTONS);
}

export type RowRef = { repo: string; number: number };
/**
 * What answers need of GitHub. `readRow` is read fresh for every answer (never remembered); `removeLabel` must resolve
 * when the label is already absent, because a resumed answer may repeat it.
 */
export type GithubWriter = {
  readRow: (row: RowRef) => Promise<{ state: string; labels: string[]; comments: { body: string; createdAt: string; authorAssociation?: string }[] }>;
  comment: (row: RowRef, body: string) => Promise<void>;
  removeLabel: (row: RowRef, label: string) => Promise<void>;
  addLabel: (row: RowRef, label: string) => Promise<void>;
};

/**
 * The one thing a press may ask the organisation for: an order to the liaison. `converse.ts` is the only module that queues, so it builds this.
 * `say` is the queue's own words, for the LEDGER only; `taker` is who holds the order (the fallback when the liaison's queue refused) and `told` is what the chairman is told when it
 * went to the fallback.
 */
export type Orders = {
  liaison: (order: { text: string; messageRef: string }) => Promise<{ queued: boolean; say: string; handoff: string | null; taker?: string | null; told?: string | null }>;
};

/**
 * `clearKeyboard` is the bot message whose keyboard the caller takes off, or null: set when the message can no longer be answered, so a second press cannot happen. `actions` are the buttons the
 * reply's own message carries (a walk's next step), and `recordSent` is called with that message's ref once it is sent, so the ledger knows what a press under it is about.
 */
export type Answered = { action: "not-an-answer" }
  | { action: "reply"; reason: string; request: string | null; text: string; chatId: number; callbackQueryId: string | null; clearKeyboard: string | null;
      actions?: { label: string; data: string }[]; recordSent?: (messageRef: string) => void };

/** The ledger the presses read and write, as `createAnswers` is handed it. */
type AnswerLedger = { append: (entry: Record<string, unknown>) => Record<string, any>; read: () => Record<string, any>[]; };
/** What the presses share with `createAnswers`: the ledger, GitHub, the clock, the liaison's port, and the walk reader when there is one. */
type PressDeps = {
  ledger: AnswerLedger; github: GithubWriter; answerLabel: string; now: () => number; orders: Orders | undefined;
  walks: ReturnType<typeof createWalk> | undefined;
};
type Press = { accepted: Readonly<Record<string, any>>; request: string; ref: string; name: string; lines: Record<string, any>[]; sent: Record<string, any> };

const refOf = (id: number | null): string | null => (Number.isSafeInteger(id) ? String(id) : null);

/**
 * `readers` are the checked-facts reads a walk's `Verify:` runs through; without them a procedure request is refused. `orders` is what `explain` and `stuck` ask the liaison through; without it those presses are told there is nobody to ask, and nothing is queued.
 *   `answerLabel` is the label that wakes `ceo` with the answer (the vocabulary's answer prefix + `ceo`). It is an INPUT, not a literal here,
 *   because the messaging modules are leaves that do not read the tool's vocabulary and `project-vocabulary.test.ts` refuses a copy in code.
 */
export function createAnswers({ ledger, github, chairman, answerLabel, now, orders, readers }: {
        ledger: AnswerLedger; github: GithubWriter; chairman: { userId: number; chatId: number; }; answerLabel: string; now: () => number; orders?: Orders;
        readers?: Readers;
    }) {
  // Refuses ids that are not integers now, rather than at the first answer: `isAccepted` throws for them.
  isAccepted(null, chairman);
  if (typeof answerLabel !== "string" || answerLabel === "") throw new TypeError("createAnswers needs the answerLabel to set (a non-empty string)");
  const walks = readers === undefined ? undefined : createWalk({ ledger, readers, now });
  const deps: PressDeps = { ledger, github, answerLabel, now, orders, walks };

  let queue = Promise.resolve();
  return {
    /**
     * `accepted` is what `createInbound(...).handle` minted for THIS chairman; anything else is refused.
     * @throws {TypeError} for a value `inbound.ts` did not mint for this chairman
     */
    answer(accepted: unknown): Promise<Answered> {
      if (!isAccepted(accepted, chairman)) throw new TypeError("only a value minted by createInbound for this chairman may write to a row");
      const value = accepted as Readonly<Record<string, any>>;
      // One at a time: two presses of one button must not both read "nothing done yet".
      const run = queue.then(() => resolve(deps, value));
      queue = run.then(() => undefined, () => undefined);
      return run;
    },
  };
}

async function resolve(deps: PressDeps, accepted: Readonly<Record<string, any>>): Promise<Answered> {
  const { ledger, github } = deps;
  const isButton = accepted.kind === "button";
  const ref = refOf(isButton ? accepted.messageId : accepted.replyToMessageId);
  const lines = ledger.read();
  const sent = ref === null ? null : sentRequest(lines, ref) ?? stepMessageOf(lines, ref);
  // A reply to something that is not a request is conversation (row 10); a button under something that is not one is the chairman's to be told.
  if (sent === null || ref === null) {
    return isButton ? reply(accepted, "unknown-message", null, "That message is not a request I can resolve. Nothing was written.") : { action: "not-an-answer" };
  }
  const request = sent.key;
  const progress = progressOn(lines, request, ref);
  const parsed = parseRequestKey(request) as RowRef;
  const name = `${parsed.repo}#${parsed.number}`;
  if (progress.done.size === STEPS.length) {
    return reply(accepted, "already-answered", request, `${name} was already answered${progress.option ? ` (${progress.option})` : ""}. Nothing was written.`, ref);
  }
  const current = await github.readRow(parsed);
  // A started answer is finished whether or not the label is still there: the label is what its second step removed.
  const started = progress.done.size > 0;
  if (!started && !current.labels.includes(NEEDS_CHAIRMAN)) return reply(accepted, "no-longer-asking", request, stateText(name, current), ref);
  const { walk } = readWalk(latestBrief(current.comments)?.body ?? "");
  if (walk !== null) return walkPress(deps, { accepted, request, ref, name, lines, sent, walk, row: parsed, done: progress.done });
  const press = isButton ? parseButtonData(accepted.data) : null;
  if (!started && press?.kind === "action" && SIDE_ACTIONS.has(press.name)) return sideAction(deps, { accepted, request, ref, name, lines, sent }, press.name);
  const option = started ? recordedOption(progress) : isButton ? optionFor(press, current.comments) : null;
  if (!started && isButton && option === null) return reply(accepted, "option-not-offered", request, `${name} does not offer that option any more. Nothing was written.`);
  const failed = await carryOut(deps, { row: parsed, request, ref, done: progress.done, option, text: isButton ? null : accepted.text });
  return failed === null
    ? reply(accepted, "answered", request, `Recorded on ${name}: ceo has it.`, ref)
    : reply(accepted, "write-failed", request, `Could not finish writing to ${name} (at ${failed}). Do it again to retry; nothing is written twice.`);
}

/** The SENT line of message `ref`, when it is a request's. */
function sentRequest(lines: Record<string, any>[], ref: string): Record<string, any> | null {
  return lines.find((line) => line.direction !== "in" && line.direction !== ANSWER_DIRECTION && line.status === STATUS.sent
    && line.providerMessageId === ref && typeof line.key === "string" && parseRequestKey(line.key) !== null) ?? null;
}

function progressOn(lines: Record<string, any>[], request: string, ref: string): { done: Set<string>; option: string | null; } {
  const mine = lines.filter((line) => line.direction === ANSWER_DIRECTION && line.request === request && line.messageRef === ref && STEPS.includes(line.step));
  return { done: new Set(mine.map((line) => line.step)), option: mine.find((line) => line.step === STEPS[0])?.option ?? null };
}

/** The row as it is NOW: the answer to "what is asking" is read, never remembered. */
function stateText(name: string, read: { state: string; labels: string[]; }) {
  const labels = read.labels.length === 0 ? "no labels" : read.labels.join(", ");
  return `${name} is not asking you anything now (${read.state.toLowerCase()}; ${labels}). Nothing was written.`;
}

// `clearKeyboard` is the message to take the keyboard off.
function reply(accepted: Readonly<Record<string, any>>, reason: string, request: string | null, text: string, clearKeyboard: string | null = null): Answered {
  return { action: "reply", reason, request, text, chatId: accepted.chatId, callbackQueryId: accepted.kind === "button" ? accepted.callbackQueryId : null, clearKeyboard };
}

/**
 * Does the steps `done` lacks, each recorded the moment it succeeds. A GitHub failure is recorded and returned, never thrown: the update
 * is already in the ledger (at-most-once), so the chairman is told and the next press resumes from the last recorded step.
 * Resolves to the step that failed, or null.
 */
async function carryOut({ ledger, github, answerLabel, now }: PressDeps, { row, request, ref, done, option, text }: { row: RowRef; request: string; ref: string; done: Set<string>; option: { id: string; label: string; } | null; text: string | null; }): Promise<string | null> {
  const via = option ? "button" : "reply";
  const writes = {
    comment: () => github.comment(row, answerComment({ ref, at: new Date(now()).toISOString(), option, text })),
    "remove-label": () => github.removeLabel(row, NEEDS_CHAIRMAN),
    "set-answer": () => github.addLabel(row, answerLabel),
  };
  for (const step of STEPS.filter((candidate) => !done.has(candidate))) {
    try {
      await writes[step as keyof typeof writes]();
    } catch (error) {
      ledger.append({ direction: ANSWER_DIRECTION, request, messageRef: ref, step: "failed", failedStep: step, via, error: describeError(error) });
      return step;
    }
    stepLine(ledger, { request, ref, step, via, option: option?.id ?? null });
  }
  return null;
}

function stepLine(ledger: AnswerLedger, { request, ref, step, via, option }: { request: string; ref: string; step: string; via: string; option: string | null; }) {
  ledger.append({ direction: ANSWER_DIRECTION, request, messageRef: ref, step, via, option });
}

/**
 * The comment body. The first line is the provenance line the design specifies; a reply's text follows it quoted.
 */
export function answerComment({ ref, at, option, text }: { ref: string; at: string; option: { id: string; label: string; } | null; text: string | null; }): string {
  const head = `${PROVENANCE}, message ${ref}, ${at}:`;
  return option ? `${head} ${option.id} (${option.label})` : `${head} reply\n\n${quoted(text ?? "")}`;
}

/** The text as a blockquote that no parser reads as a line of its own or as an HTML comment. */
function quoted(text: string): string {
  const inert = text.replaceAll("<!--", "&lt;!--").replaceAll("-->", "--&gt;");
  return inert.split(/\r?\n/).map((line) => `> ${line}`).join("\n");
}

/** A press that leaves the request asking. `action` is one of SIDE_ACTIONS. */
async function sideAction(deps: PressDeps, press: Press, action: string): Promise<Answered> {
  if (action === "later") return snooze(deps, press);
  if (action === "forme") return doItForMe(deps, press);
  return orderLiaison(deps, { ...press, step: action as "explain" | "stuck" });
}

/**
 * `forme`: one ledger line that `chairman:queue add` accepts as his OK for the message the press sat under; the row is untouched, because a press is a request and not an answer.
 */
function doItForMe({ ledger }: PressDeps, { accepted, request, ref, lines }: Press): Answered {
  const again = lines.some((line) => line.direction === ANSWER_DIRECTION && line.step === FORME_STEP && line.messageRef === ref);
  if (again) return reply(accepted, "already-queued", request, FORME_ALREADY);
  ledger.append({ direction: ANSWER_DIRECTION, request, messageRef: ref, step: FORME_STEP, via: "button" });
  return reply(accepted, "queued-for-session", request, FORME_QUEUED);
}

/** `later`: one ledger line, and the row is untouched. */
function snooze({ now, ledger }: PressDeps, { accepted, request, ref, name, lines }: Press): Answered {
  const held = snoozedUntil(lines, request, now());
  if (held !== null) return reply(accepted, "already-snoozed", request, `Already snoozed until ${new Date(held).toISOString()}. ${name} still needs you.`);
  const until = new Date(now() + SNOOZE_MS).toISOString();
  ledger.append({ direction: ANSWER_DIRECTION, request, messageRef: ref, step: "snooze", via: "button", until });
  return reply(accepted, "snoozed", request, `Snoozed: no reminders about ${name} until ${until}. It still needs you.`);
}

/**
 * When `request`'s reminders are held back until, or null when they are not. A snooze ends when the request is ANSWERED or CLEARED after it: that
 * request is then a new ask, and 24 hours of silence earned by the old one must not swallow it. Epoch milliseconds.
 */
export function snoozedUntil(lines: Record<string, any>[], request: string, nowMs: number): number | null {
  let until: number | null = null;
  for (const line of lines) {
    if (line.direction === ANSWER_DIRECTION && line.request === request) {
      if (line.step === "snooze") until = Date.parse(line.until);
      else if (line.step === STEPS[STEPS.length - 1]) until = null;
    } else if (line.key === request && line.kind === "cleared" && line.status === STATUS.sent) {
      until = null;
    }
  }
  return until !== null && until > nowMs ? until : null;
}

/**
 * The order to the liaison, recorded when it is queued and a failure recorded as one: a press that failed is retried by the next, and one that
 * succeeded is not repeated. A walk's step is `walkStep`: it is asked ONCE PER STEP, because a step that was not seen is sent again under a message of its own, and its order names the step.
 */
async function orderLiaison({ orders, ledger }: PressDeps, { accepted, request, ref, name, lines, sent, step, walkStep, stepCount }: Press & { step: "explain" | "stuck"; walkStep?: number; stepCount?: number; }): Promise<Answered> {
  const again = lines.some((line) => line.direction === ANSWER_DIRECTION && line.request === request && line.step === step
    && (walkStep === undefined ? line.messageRef === ref : line.walkStep === walkStep));
  if (again) return reply(accepted, "already-asked", request, `The liaison already has that for ${name}. Nothing was sent again.`);
  if (orders === undefined) return reply(accepted, "no-liaison", request, "I cannot reach the liaison from here. Nothing was sent.");
  const where = walkStep === undefined ? name : `step ${walkStep} of ${stepCount} of ${name}`;
  const lead = step === "explain" ? `the chairman asked for more on ${where}` : `the chairman is stuck at ${where}`;
  const result = await sendOrder(orders, { lead, sent, ref });
  if (!result.queued) {
    ledger.append({ direction: ANSWER_DIRECTION, request, messageRef: ref, step: "failed", failedStep: step, via: "button", error: result.say });
    return reply(accepted, "order-refused", request, ORDER_LOST);
  }
  ledger.append({ direction: ANSWER_DIRECTION, request, messageRef: ref, step, via: "button", handoff: result.handoff, taker: result.taker ?? RECIPIENT, ...(walkStep === undefined ? {} : { walkStep }) });
  if (result.told) return reply(accepted, "asked-fallback", request, result.told);
  return reply(accepted, "asked", request, step === "explain" ? `Asked the liaison for more on ${name}.` : `Told the liaison you are stuck at ${name}.`);
}

async function sendOrder(orders: Orders, { lead, sent, ref }: { lead: string; sent: Record<string, any>; ref: string; }): ReturnType<Orders["liaison"]> {
  try {
    return await orders.liaison({ text: `${lead}:\n\n${quoted(askOf(sent))}`, messageRef: ref });
  } catch (error) {
    return { queued: false, say: describeError(error), handoff: null };
  }
}

/**
 * A press on a request whose brief is a procedure. Done is the walk's; Stuck is the liaison's, once per step; Later and Explain more are as they are everywhere; anything else is not a button of a walk.
 */
async function walkPress(deps: PressDeps, { accepted, request, ref, name, lines, sent, walk, row, done }: Press & { walk: Walk; row: RowRef; done: Set<string>; }): Promise<Answered> {
  if (accepted.kind !== "button") return { action: "not-an-answer" };
  const press = parseButtonData(accepted.data);
  const { walks } = deps;
  if (walks === undefined) return reply(accepted, "no-walk", request, "I cannot read a step back from here, so I cannot walk you through this. Nothing was written.");
  const progress = walkProgress(lines, request);
  const step = stepOf(lines, request, ref) ?? progress.position;
  if (press?.kind === "action" && press.name === "done") {
    const finish = () => carryOut(deps, { row, request, ref, done, option: { id: "done", label: ACTION_LABELS.done }, text: null });
    return walkReply(accepted, request, await walks.done({ request, ref, walk, finish }));
  }
  if (press?.kind === "action" && press.name === "stuck") return orderLiaison(deps, { accepted, request, ref, name, lines, sent, step: "stuck", walkStep: step, stepCount: walk.steps.length });
  if (press?.kind === "action" && SIDE_ACTIONS.has(press.name)) return sideAction(deps, { accepted, request, ref, name, lines, sent }, press.name);
  return reply(accepted, "not-a-step-button", request, `That is not one of the buttons of this walk-through. Nothing was written.`);
}

/** What the walk said, with the keyboard it asks for and the hook that records its message. */
function walkReply(accepted: Readonly<Record<string, any>>, request: string, { reason, text, buttons, recordSent, clearKeyboard = null }: WalkReply): Answered {
  return { ...reply(accepted, reason, request, text, clearKeyboard), ...(buttons === undefined ? {} : { actions: buttonsOf(buttons) }), ...(recordSent === undefined ? {} : { recordSent }) };
}

/**
 * The option a press resolves the request with: an option the brief offers NOW, or `approve` / `done`, which are answers in their own words. Null for a press
 * that resolves nothing (data outside the vocabulary, or a word that is not an answer).
 */
function optionFor(press: ReturnType<typeof parseButtonData>, comments: { body: string; createdAt: string; authorAssociation?: string; }[]): { id: string; label: string; } | null {
  if (press === null) return null;
  if (press.kind === "option") return offeredOption(comments, press.id);
  return RESOLVING.has(press.name) ? { id: press.name, label: ACTION_LABELS[press.name] } : null;
}

/** The option the brief offers NOW. */
function offeredOption(comments: { body: string; createdAt: string; authorAssociation?: string; }[], id: string): { id: string; label: string; } | null {
  const brief = latestBrief(comments);
  return brief === null ? null : parseChairmanOptions(brief.body).options.find((option) => option.id === id) ?? null;
}

/** The ask as the chairman was shown it, on one line: what the order is about. */
function askOf(sent: Record<string, any>): string {
  const text = typeof sent.text === "string" ? sent.text : "";
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_ASK_QUOTED);
}

/** The option the started answer was made with; its comment is already written, so the label is not needed. */
function recordedOption({ option }: { option: string | null; }): { id: string; label: string; } | null {
  return option === null ? null : { id: option, label: "" };
}
