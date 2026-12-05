// @ts-check
// module: a plan the board refuses for a reason its planner can fix goes back to its planner, not to the chairman (A11-288, A11-484)
//
// ANY REFUSAL THE PLANNER CAN FIX GOES BACK TO IT (A11-484). Every other plan refusal its planner can act on (a move to After merge the board cannot write, a missing findings, closed-work, Decisions or behaviour
// section, a folder claim) used to end the run as Needs you naming no item of the escalation list, so it waited for a person who had nothing to decide. It goes back the same way, counted with the same file and
// cap. Past the cap such a refusal ends the run as before, since a plan refused that often shows a defect in the planner or the check; only the After-merge checks refusal is handed to the session.
//
// THE REFUSAL IS A MECHANICAL FIX. On 2026-10-25 five planner runs reached **Needs you** only because an `Evidence:` line ran over 200 characters, a line held an inner quote, or a line was not copied word for word. The planner
// can fix each itself. So the board prompts the planner's own pane with the refusal and the exact format, up to {@link MAX_SEND_BACKS} times, and leaves the run running. The refusal after that is handed to the
// chairman's SESSION, never to the chairman: the board records a `working` note on the run with one `session` wait (A11-275), which the session's queue lists and answers, and the board then wakes the planner with the answer.
// The count is a file in the run's folder (`claims-retried.json` does the same for A11-212), which `pool-prepare` removes at the start of a run.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterMergeLines } from "./done-when.ts";
import type { Move } from "./after-merge-move.ts";
import { AFTER_MERGE_CHECKS_FORMAT, AFTER_MERGE_CHECKS_HEADING } from "./after-merge/plan-section.ts";
import { MAX_ASK_CHARS } from "./wait-on/wait-parse.ts";
import { OUTCOME_FILE } from "./worker-files.ts";
import { markOutcomeStale } from "./pool-outcome.ts";
import { type PoolContext } from "./pool-context.ts";
// eslint-disable-next-line clean-code/no-duplication -- import list: the rule matches statement shape, and imports are not duplicated logic
import { log, runMembers, runPlace, sameRun, updateEach } from "./pool-state.ts";
import { sendToAgentAsync } from "./pool-resume.ts";
import { noteWorking } from "./queue/queue-transitions.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";
import type { RunPlace } from "./pool-paths.ts";

/** How many times a refused plan goes back to the planner before the session is asked, or, for a refusal that is not the After-merge checks one, before the run ends. */
export const MAX_SEND_BACKS = 2;

/** The file in a run's folder that holds how many refusals the board has handled for the run, and what they were. */
export const SENT_BACK_FILE = "after-merge-sent-back.json";

/** How long the session has to answer a hand-off before the board wakes the planner without an answer. */
export const HAND_OFF_MS = 24 * 60 * 60 * 1000;

/** The most of a refusal the one-line prompt carries. */
const PROMPT_REFUSAL_CHARS = 500;

/** For a refusal of the `## After-merge checks` section: the After-merge lines the planner was briefed with, and the lines its plan moves there. */
type AfterMergeRefusal = Readonly<{ lines: readonly string[]; moved: readonly string[] }>;

/** One ticket's refusal: its key, the board's words and, for a refusal of the `## After-merge checks` section, what the planner needs to fix it. */
export type FormatRefusal = Readonly<{ key: string; refusal: string; afterMerge?: AfterMergeRefusal }>;

/** What {@link SENT_BACK_FILE} holds: how many rounds the board handled, how many of them refused an `## After-merge checks` section, and what each refusal was. */
type SentBack = Readonly<{ count: number; afterMerge: number; refusals: readonly string[] }>;

/**
 * A refusal of ticket `entry`'s plan. For a refusal of its `## After-merge checks` section (`moves`, the lines the plan moves), with the After-merge lines its planner was briefed with (`briefedAgainst`, else the
 * ticket's own text) and the lines the plan moves. PURE.
 */
export function formatRefusalOf(entry: Entry, refusal: string, moves?: readonly Move[]): FormatRefusal {
  const key = entry.ticket.key;
  if (moves === undefined) return { key, refusal };
  const description = entry.briefedAgainst?.description ?? entry.ticket.description;
  return { key, refusal, afterMerge: { lines: afterMergeLines(description).map(({ line }) => line), moved: moves.map(({ line }) => line) } };
}

/** Whether a refusal of the run is one of its `## After-merge checks` section. PURE. */
export const ofAfterMerge = (refusals: readonly FormatRefusal[]): boolean => refusals.some(({ afterMerge }) => afterMerge !== undefined);

/**
 * How many refusals the board has handled for the run whose folder is `dir`: 0 when none, or when the file cannot be read. A file written before A11-484 counted only After-merge checks rounds, so its `count` is
 * read as theirs too.
 */
function sentBefore(dir: string): SentBack {
  const path = join(dir, SENT_BACK_FILE);
  try {
    const held = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Partial<SentBack>) : {};
    const count = typeof held.count === "number" ? held.count : 0;
    return { count, afterMerge: typeof held.afterMerge === "number" ? held.afterMerge : count, refusals: Array.isArray(held.refusals) ? held.refusals.map(String) : [] };
  } catch {
    return { count: 0, afterMerge: 0, refusals: [] };
  }
}

/** The text cut to `chars` characters, with an ellipsis when it was longer, and on one line. PURE. */
function oneLine(text: string, chars: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= chars ? flat : `${flat.slice(0, Math.max(0, chars - 1)).trimEnd()}…`;
}

/** One ticket's part of the file the planner reads: the board's words and, for an After-merge refusal, the lines it was briefed with and the lines its plan moves. PURE. */
function sectionFor({ key, refusal, afterMerge }: FormatRefusal): string[] {
  const list = (items: readonly string[]): string[] => (items.length === 0 ? ["- none"] : items.map((item) => `- ${item}`));
  const words = [`## ${key}`, "", `The board's words: ${refusal}`, ""];
  if (afterMerge === undefined) return words;
  return [...words, "The ticket's After-merge lines, as you were briefed with them:", "", ...list(afterMerge.lines), "", `The lines your plan moves to After merge (its \`## Moved to After merge\`):`, "", ...list(afterMerge.moved), ""];
}

/** The file's body: each refusal word for word, then the After-merge checks format when one of them is about that section, then what to do next. PURE. */
const fileBody = (refusals: readonly FormatRefusal[], next: string): string =>
  [...refusals.flatMap(sectionFor), ...(ofAfterMerge(refusals) ? [AFTER_MERGE_CHECKS_FORMAT, ""] : []), next, ""].join("\n");

/** The file written beside the run's brief for the planner it is sent back to: each refusal word for word, then the format. PURE. */
const sendBackText = (refusals: readonly FormatRefusal[], n: number): string =>
  [`# The board refused your plan (send-back ${n} of ${MAX_SEND_BACKS})`, "", fileBody(refusals, "Fix what the board names in your plan files, then write `{\"kind\":\"planned\"}` again as the last thing you do.")].join("\n");

/** The file written for the person's session after {@link MAX_SEND_BACKS}, which the planner reads too when the session's answer wakes it. PURE. */
const handOffText = (refusals: readonly FormatRefusal[], n: number): string =>
  [`# The board refused the plan's ${AFTER_MERGE_CHECKS_HEADING} section ${n} times`, "",
    fileBody(refusals, "The person's session answers with the corrected section. Apply it to your plan files exactly, then write `{\"kind\":\"planned\"}` again as the last thing you do. If you are woken at the wait's deadline with no answer, write `planned` again unchanged.")].join("\n");

/** Each refusal under its ticket's key, so a batch's planner knows which plan it is about. PURE. */
const namedRefusals = (refusals: readonly FormatRefusal[]): string => refusals.map(({ key, refusal }) => `${key}: ${refusal}`).join("; ");

/** What the planner does if the session's answer wakes it: only an After-merge checks refusal is ever handed to the session. */
const SESSION_ANSWER = `If the board later wakes you with the person's session's answer to this refusal, apply the section it gives to your plan files exactly and write {"kind":"planned"} again; if it wakes you at the deadline with no answer, write {"kind":"planned"} again unchanged.`;

/** The one-line prompt for the planner: the board prompts are one line, because a new line typed into a pane would submit it early. PURE. */
const promptFor = (refusals: readonly FormatRefusal[], n: number, file: string): string => {
  const afterMerge = ofAfterMerge(refusals);
  return `The board refused your plan (send-back ${n} of ${MAX_SEND_BACKS}): ${oneLine(namedRefusals(refusals), PROMPT_REFUSAL_CHARS)}. `
    + `Read ${file}${afterMerge ? " for the exact format" : ""}, fix what it names in your plan files, and write {"kind":"planned"} again as the last thing you do.${afterMerge ? ` ${SESSION_ANSWER}` : ""}`;
};

/** The ask the session is handed after {@link MAX_SEND_BACKS} refusals, at most {@link MAX_ASK_CHARS} characters: what was refused, where to read it, and what a pass is. PURE. */
function askFor(refusals: readonly FormatRefusal[], n: number, file: string): string {
  const around = (latest: string): string => `${refusals.map(({ key }) => key).join(", ")}'s plan: the board refused its ${AFTER_MERGE_CHECKS_HEADING} section ${n} times (${latest}). `
    + `Read ${file}, then answer with the corrected section; the board sends your answer to the planner, which writes it into the plan. A pass is the board attaching the plan.`;
  return around(oneLine(namedRefusals(refusals), Math.max(0, MAX_ASK_CHARS - around("").length)));
}

/**
 * What one refusal round is about: the run, where its files are, the round's number among all of the run's (`n`) and the number it is shown with (`shown`: among the After-merge checks rounds, for one that
 * refuses that section), the file written for it, and the count file as it was.
 */
type Round = Readonly<{ entry: Entry; place: RunPlace; n: number; shown: number; file: string; refusals: readonly FormatRefusal[]; before: SentBack }>;

/** The run's name for the board's log. */
const whoOf = ({ entry }: Round): string => entry.batch ?? entry.ticket.key;

/**
 * Count the round and mark the run's `planned` outcome stale, so the board and the stop hook settle that file no more: the planner's next write is its answer. Done only once the planner or the session has been told, so a
 * prompt herdr refused is offered again by the next pass, which settles the same `planned`.
 */
function closeRound(ctx: PoolContext, { place, n, refusals, before }: Round): void {
  const held: SentBack = { count: n, afterMerge: before.afterMerge + (ofAfterMerge(refusals) ? 1 : 0), refusals: [...before.refusals, ...refusals.map(({ key, refusal }) => `${key}: ${refusal}`)] };
  writeFileSync(join(place.dir, SENT_BACK_FILE), `${JSON.stringify(held)}\n`);
  const written = join(place.dir, OUTCOME_FILE);
  markOutcomeStale(place.dir, existsSync(written) ? statSync(written).mtimeMs : ctx.now());
}

/**
 * Prompt the planner's own pane with the round's refusals and the file that holds the format. The run stays running. The prompt is asked over `herdrCall`, so the board's loop goes on while herdr answers (A11-433);
 * no pass settles the same `planned` meanwhile, because the caller holds the run in `ctx.attaching` until this returns. A run stopped or started again while herdr answered is left as it is: its count and outcome are the
 * new run's.
 */
async function sendToPlanner(ctx: PoolContext, round: Round): Promise<string | null> {
  writeFileSync(round.file, sendBackText(round.refusals, round.shown));
  const refused = await sendToAgentAsync(ctx, round.place, promptFor(round.refusals, round.shown, round.file));
  if (refused !== null) {
    log(`${whoOf(round)}'s plan could not be sent back to its planner: ${refused}`);
    return refused;
  }
  if (!sameRun(ctx, round.entry)) {
    log(`${whoOf(round)}'s plan was sent back to its planner, but the run was stopped meanwhile, so the send is not counted`);
    return null;
  }
  closeRound(ctx, round);
  log(`${whoOf(round)}'s plan: the board refused it (${namedRefusals(round.refusals)}), sent back to its planner (${round.shown} of ${MAX_SEND_BACKS})`);
  return null;
}

/** Hand the run to the person's session: a `working` note with one `session` wait on every ticket of the run, which the session's queue lists. The planner is woken with the session's answer. */
function handToSession(ctx: PoolContext, round: Round): void {
  const { entry, shown: n, refusals, file } = round;
  writeFileSync(file, handOffText(refusals, n));
  closeRound(ctx, round);
  const at = ctx.now();
  const ask = askFor(refusals, n, file);
  updateEach(ctx, runMembers(ctx, entry), (queue, member) =>
    noteWorking(queue, member, `the board refused the plan's ${AFTER_MERGE_CHECKS_HEADING} section ${n} times`, at, at, { waits: [{ kind: "session", ask }], until: at + HAND_OFF_MS }));
  log(`${whoOf(round)}'s plan: the board refused its ${AFTER_MERGE_CHECKS_HEADING} section ${n} times, so the person's session is asked`);
}

/**
 * The refusals of `refusals` the board handles for the run `entry` instead of ending it on them: every one while the run has had fewer than {@link MAX_SEND_BACKS} send-backs, and after that only those of the
 * `## After-merge checks` section (A11-288), which go to the person's session. Any other refusal past the cap ends the run as it did (A11-484). Empty when the caller ends the run.
 */
export function toSendBack(ctx: PoolContext, entry: Entry, refusals: readonly FormatRefusal[]): FormatRefusal[] {
  return sendBacksLeft(ctx, entry) ? [...refusals] : refusals.filter(({ afterMerge }) => afterMerge !== undefined);
}

/** Whether the run `entry` has had fewer than {@link MAX_SEND_BACKS} send-backs. Every round counts here, an After-merge checks one too: the cap bounds how often one plan is sent back, whatever for. */
export const sendBacksLeft = (ctx: PoolContext, entry: Entry): boolean => sentBefore(runPlace(ctx, entry).dir).count < MAX_SEND_BACKS;

/** The reason a run ends on with a refusal past {@link MAX_SEND_BACKS}: the board's words, and that it was sent back that often. PURE. */
export const pastSendBacks = (refusal: string): string => `${refusal} (the plan was sent back to its planner ${MAX_SEND_BACKS} times already)`;

/**
 * Handle the refusals {@link toSendBack} gave for the plans a planning run (one ticket, or a batch's members all together) wrote, instead of ending the run on them: the planner's own pane is prompted
 * ({@link sendToPlanner}), except for a refusal of the `## After-merge checks` section that has gone back {@link MAX_SEND_BACKS} times already, which is handed to the person's session ({@link handToSession}) and never
 * ends the run for the chairman. That section's rounds are counted apart, so other refusals before it never cost it its own send-backs. Returns herdr's refusal when the planner could not be prompted, else null.
 */
export async function sendBack(ctx: PoolContext, entry: Entry, refusals: readonly FormatRefusal[]): Promise<string | null> {
  const place = runPlace(ctx, entry);
  const before = sentBefore(place.dir);
  const n = before.count + 1;
  const afterMerge = ofAfterMerge(refusals);
  const round = { entry, place, n, shown: afterMerge ? before.afterMerge + 1 : n, file: join(place.dir, `plan-refused-${n}.md`), refusals, before };
  if (!afterMerge || before.afterMerge < MAX_SEND_BACKS) return sendToPlanner(ctx, round);
  handToSession(ctx, round);
  return null;
}
