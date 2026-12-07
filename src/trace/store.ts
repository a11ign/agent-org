// a11ign/a11ign#3494, first slice: THE TRACE STORE -- one append-only record per event, keyed by row (and pull request, and repository).
//
// FOUR SOURCES TODAY, and each record says which: `source: "gh-ledger"` for one `gh` call (`gh-calls.ts`, #3516), `source: "transcript"` for a model turn (`message.usage` of a Claude transcript, or a request of a Codex reviewer session,
// `codex-turns.ts`, #3519, marked `harness: "codex"`), `source: "wake-ledger"` for the
// order the gate delivered, `source: "github"` for what GitHub saw of a row and its pull requests (`github-events.ts`, #3508). The platform-first reading (posted on #3494) found Claude Code's OpenTelemetry carries tokens, `cost_usd` and per-request duration, but
// it has no file exporter, needs a receiver the host does not run, and cannot reach a standing seat that is already running. So the transcript is the source and
// OTel records can be added later under another `source` without changing a reader.
//
// WHAT IS MEASURED AND WHAT IS INFERRED, because the two wear the same clothes in a report:
//   tokens        MEASURED: the API's own `usage` for the message.
//   costUsd       COMPUTED from `PRICES` when the turn is INGESTED, and again when a report READS it (`repriceEvents`): the stored value is a first reading, never the one printed. Checked against Claude Code's own `cost_usd` on one Haiku and one Sonnet 5.5 request (exact to 7 places); the Fable 5.1,
//                 Opus 5.5, Opus 5 and Sonnet 5 rows are the published rates, not checked. A model with no row costs `null`, never 0. The one Codex model with a row (`gpt-5.6-luna`, #4076) is matched by its exact name and carries the URL and date its rate was quoted from;
//                 any other Codex model stays `null`.
//   wallClockMs   INFERRED: the gap from the record before the message's first block to its last block. That record is the harness's (the tool's result, or an attachment stamped a
//                 few seconds after it), stamped AFTER the tool finished, so it is the model's own time and NOT the tool's: MEASURED on worker-3641 (a11ign/a11ign#3669), five
//                 tool calls of 365-524 s were followed by messages whose `wallClockMs` was 3-7 s. A turn that follows a slow tool does NOT read long. Named in `DEFINITIONS`.
//   toolMs        MEASURED when the message follows a tool call: from the last block of the message before it to the tool's result record. `null` when it does not follow one
//                 (an order, a prompt, the first record of a read with nothing carried), never 0. It is the stretch no turn's span holds, which is why it is a field of its own.
//   deliveryLagMs MEASURED when the ledger line pairs with the delivery: delivered - typed. `null` when it does not pair (never 0). It is the harness's lag, NOT the
//                 gate's deferral: how long a busy seat held an order before `wake` typed it was in no durable record (`wake-deferred` is rewritten every tick and holds
//                 only what is deferred NOW) until `wake-deferral-log` (#3510), which keeps each ENDED deferral and is read as `kind: deferral`.
//
// ONE API MESSAGE IS WRITTEN ONCE PER CONTENT BLOCK (measured: 23 assistant records were 8 message ids in one live transcript). A reader that sums every record
// double counts, so a turn is built per `message.id` from its LAST record, whose `output_tokens` is the final figure.
//
// IT READS `wakes-per-row.ts`'s PARSERS by import and edits nothing in it. `parseTranscript` returns wakes without their times of typing or their usage, so the
// transcript is walked here once more for the records this store needs; the wake record it yields is `isWake`'s, the same test.
import { appendFileSync, closeSync, constants, copyFileSync, existsSync, fstatSync, fsyncSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { sessionOf } from "../token-audit.ts";
import { isWake, matchLedger, reviewerTarget } from "../wakes-per-row.ts";
import type { LedgerEntry } from "../wakes-per-row.ts";
import type { EndedDeferral } from "../deferral-log.ts";
import type { GithubKind } from "./github-events.ts";
import { restampStoreBytes } from "./ingest-state.ts";
import { type Tokens, tokensOf } from "./tokens.ts";
import { COST_PRECISION, costAt, PRICES } from "./prices.ts";

// A turn's usage, split as it is priced, lives in `tokens.ts`, a leaf module that imports nothing, so ticket mode reads it without this module's row-mode imports (A11-430).
export { type Tokens, tokensOf };
// The price table and the formula live in `prices.ts`, a leaf, so ticket mode prices its outcome records at prices from its config with the same formula (A11-430).
export { PRICES };
import type { Carry, Previous } from "./ingest-state.ts";
import { attempt } from "../lib/attempt.ts";

export const DEFINITIONS = [
  "EVENT: one record in the store, `kind` turn | wake | compaction | gh_call | deferral, or one of GitHub's (`GITHUB_KINDS`). A record is never edited; running the ingest twice adds nothing, because every record has a stable `id`.",
  "TURN: one API message of a Claude session (de-duplicated by message id), with its tokens, cost and wall-clock. It belongs to the wake that precedes it in its transcript.",
  "COMPACTION (`kind: compaction`, agent-org#478): one `isCompactSummary` record of a transcript. THE CALL THAT WROTE THE SUMMARY IS IN NO TURN and the transcript holds no usage for it (measured on 1,351 compactions: the summary is a `user` record with no `usage`, `compact_boundary` carries only `preTokens`, `postTokens` and `durationMs`, and no record between them has one). Its usage exists only in Claude Code's own OpenTelemetry, as an `api_request` with `query_source: \"compact\"`, which `otel-receiver.ts` stores (as `querySource`) for a process launched with the exporter's variables. When the ingest finds that request (the same session id, nearest the summary record, each used once) the event carries `tokens`, `model` and `costUsd` (priced like a turn, `null` for a model with no price, never 0); when it does not, the event carries `costUsd: null` and `unmeasured: \"no-usage-record\"`, which is NOT a free compaction. An event stored before the reader has neither and is read as unmeasured. The call is separate from the turn that follows (which re-reads the window and is priced as a turn), so adding it counts nothing twice.",
  "WAKE: a delivery that started a model turn (wakes-per-row's definition). `deliveryLagMs` is delivery minus the time `wake` typed the order, when the ledger line pairs (not the gate's deferral, which no record keeps).",
  "WAKE OUTCOME (`outcome`, `runId` of a wake, agent-org#487, INFERRED from what the session issued between the order and its last turn, `wakeOutcomes`): `wrote` when the session issued a write verb (`gh issue|pr edit|comment|close|reopen|create|ready|merge|review`, from the ledger, or read off a turn's command text), or edited a file or ran `git commit|push` (a turn's `repoWrite`); else `escalated` when it ran `prompt:session` to another session (the two send logs name the sender); else `no-op`. A wake that did both is `wrote`. `null` when it cannot be told, never `no-op`: the ledger's hour is short in the store or uncounted (`countedHours`), the turns issued `gh` commands (`ghCommands`) and the ledger holds none of the session's calls in the window, the window holds a call whose verb the ledger does not keep (`gh api ...`), a turn was stored before `repoWrite` and `ghCommands` or names no transcript, or a send of an unnamed sender falls in it. ABSENT: not yet derived (a window still open). `runId` is the session id that ran the wake (the transcript's file name, the key `plugins/github/wrapper/gh` writes on each ledger line); `null` when the first turn names none.",
  "WALL-CLOCK OF A TURN (inferred): from the record before its first block to its last block. That record is stamped after a tool call ends, so the call is NOT in it: it is the model's own time.",
  "TOOL TIME OF A TURN (`toolMs`, measured): when the message follows a tool call, from the last block of the message before it to the tool's result record; `null` when it follows no tool call, never 0. A turn that follows an order or a prompt has none, and so does the first turn of a read when nothing was carried to say when the call began.",
  "TOOL READ (`toolRead`, measured): on the turn that CARRIES a result, the growth of the window the result caused: this turn's `input + cacheRead + cacheWrite5m + cacheWrite1h`, less the previous message's, less the previous message's own `output` (which re-enters the window the same way). Present only when the previous message called `Read`, `Grep` or `Glob`; `tool` is that tool, or `mixed` when the message called more than one tool (any mix with a tool that is not one of the three is in it too), and `tokens` is `null` (never 0) when the window cannot be read that way: a prompt, an order or a compaction came between, the window shrank, or the previous message is not in the store. `null` on a turn stored by this reader means no such call preceded it; an ABSENT field is a turn stored before the reader, which says nothing.",
  "COST: tokens x the rate in PRICES, cache writes at the 1-hour rate when the split is absent (every transcript seen writes 1-hour). `null` for a model with no price. A STORED `costUsd` IS A FIRST READING, priced at the rates of the day it was ingested (the stored value switched cache-read pricing from $0.20 to $0.10 on 2026-10-08), so a sum of stored `costUsd` over the raw file is wrong for that reason as well as for the duplicate ids under SUPERSEDED: `repriceEvents` reprices every turn at read and `trace cost` is the command that sums.",
  "GITHUB EVENT: what GitHub's REST API holds of a row or pull request (`source: github`, session `github`): filed/opened, claimed/released (the claim-record comments), labeled/unlabeled for an order to a session or a hold, ready_for_review, reviewed (state, and the head it was posted on), head_moved, ci_run, added_to_merge_queue, removed_from_merge_queue, merged, closed.",
  "HEAD_MOVED (inferred): `at` is the commit's own date, not the push's; the timeline carries no push event. CI RUN: each head the timeline names is asked for its check-runs; the merge queue's own runs, on its temporary branch, and legacy commit statuses are not read.",
  "OUTCOME of a queue exit (inferred): `merged` when it falls within 5 s of the pull request's merge, else `unmerged` (an ejection or a person). GitHub writes the same event for both.",
  "KEY: row, pr and repo come from the order's cause key, else the session's name (worker-<n> is row n, reviewer-<n> is pull request n). An event with none is kept, with row null.",
  "SEVERAL ROWS (`rows`, `prs`): a cause key that lists rows (`row-call-count-signal/3125,3404`) puts the wake and its turns on EACH of them and leaves `row` null; a turn is then on every row it is listed under, so the cost of such a turn is in each of those rows' totals and the totals of two rows are not to be added.",
  "TOUCHED (`touchedRows`, `touchedPrs`, inferred): the rows and pull requests of the primary repository a turn WROTE to with `gh issue|pr edit|comment|close|reopen|ready|merge|review <n>`, read off the command text. A `gh issue view` is not a write; a command that names another clone or another `--repo`, and a `gh api` write, are not read. It puts a ruling's turn on the row ruled on when the order that woke the seat named another subject, or none (an order typed by `prompt:session` has no ledger line).",
  "CODEX TURN (`harness: codex`, `source: transcript`): one model request of a Codex reviewer session (`~/.codex/sessions`), keyed to the pull request in its name (`reviewer-<n>`), with tokens (`input` the uncached part, `cacheRead` the cached part, `output` including reasoning) and the model. `costUsd` is null when PRICES has no row for the model (only `gpt-5.6-luna` has one, quoted from OpenAI's model page) or the request's prompt is above that row's `maxPrompt`. Its wall-clock runs from the last record sent to the model.",
  "DEFERRAL (`kind: deferral`, `source: deferral-log`, #3510): one wait of an order for a busy seat, written by the gate's own tick when it ENDED (`wake-deferral-log`, beside `wake-deferred`): `startedAt` is the tick that first found the order deferred, `completedAt` (and `at`) the tick that found it no longer deferred, so each end is at most one tick late, and `how` is `delivered` (the ledger holds that cause key at or after the start) or `gone` (it left with no delivery: the order stopped being true). `session` is the addressee in the key. KEYED BY THE CAUSE KEY'S ROW OR PULL REQUEST (`subjectOf`), else the session's name. A wait still OPEN is not here (the log holds ended ones), and a wait that ended before the first tick to write the log is in no record: it can only be inferred from the review event, the ledger's delivery and the seat's own turns.",
  "GH CALL (`kind: gh_call`, `source: gh-ledger`, #3516): one line of a `gh-calls.tsv` ledger (`plugins/github/wrapper/gh`, #3466), with `account`, `resource` (`graphql`, `graphql?` for a call only inferred to spend that pool, `core`, `other`), `cost` (the points the RESPONSE carried, else null: most list calls carry none, so a null cost on a GraphQL call is a FLOOR of one point), `exit` (the call's exit status; `status` is a CI run's), `command` (its first two arguments), `workspace` and `script` (what the calling process was). KEYED BY THE LINE'S SESSION ID (#3589): `plugins/github/wrapper/gh` writes `CLAUDE_CODE_SESSION_ID` (a Codex session's `CODEX_THREAD_ID`) on each call, which is the file name of its transcript, and a turn carries its transcript's id; a call is on that session and, through the session's next turn, on a row (`keyedBy: session`). A line with no id (a unit or script outside any session, or a line written before the wrapper named its session) is `unkeyed: script`; one whose session has no later turn in the store yet is `unkeyed: no-turn`; either way the call's session is `gh-ledger` and it has no row. A ledger keeps 2 MiB, so a call older than its trim is not in the store unless it was ingested first.",
  "SUPERSEDED: the store keeps ONE line per event id. A corrected copy of an event (a turn re-read after a fix to its attribution) replaces the stored one on disk; an identical copy adds nothing. A file from before that can carry an id twice, and the LAST copy is the event: `trace compact-store` removes the rest, so a sum over the file's lines is a sum over its events.",
];


export type TraceEvent = {
  id: string; kind: "turn" | "wake" | "compaction" | "gh_call" | "deferral" | GithubKind; source: "transcript" | "wake-ledger" | "github" | "gh-ledger" | "deferral-log"; at: number; session: string; row: number | null;
  pr: number | null; repo: string | null; cause: string | null; causeKey: string | null; wakeId: string | null; model?: string; tokens?: Tokens;
  costUsd?: number | null; toolRead?: ToolRead | null; transcript?: string; wallClockMs?: number | null; toolMs?: number | null; deliveryLagMs?: number | null; bytes?: number; sidechain?: boolean; harness?: "codex";
  rows?: number[]; prs?: number[]; touchedRows?: number[]; touchedPrs?: number[]; actor?: string | null; seq?: number; claimant?: string; name?: string; state?: string | null; status?: string; headSha?: string; mergeSha?: string; startedAt?: number;
  completedAt?: number | null; how?: "delivered" | "gone"; outcome?: "merged" | "unmerged" | WakeOutcome | null; runId?: string | null; repoWrite?: boolean; ghCommands?: number; account?: string; resource?: string; cost?: number | null; exit?: number; command?: string; workspace?: string;
  script?: string; sessionId?: string; keyedBy?: "session" | "time" | null; unkeyed?: "script" | "no-turn";
  /** a turn's reasoning effort as Claude Code wrote it on the transcript record; ABSENT when the record carried none, which is not `low` (agent-org#469) */
  effort?: string;
  /** a compaction whose summary call has no readable usage (`costUsd` is then null, never 0); ABSENT on a measured one, and on one stored before the reader, which says nothing */
  unmeasured?: typeof NO_USAGE_RECORD;
};

export const NO_USAGE_RECORD = "no-usage-record";

/** What a wake did (agent-org#487). On a `wake` event `outcome` is one of these or `null`; on a queue exit it is `merged` | `unmerged`: the kinds do not overlap. */
type WakeOutcome = "wrote" | "no-op" | "escalated";

export type ToolRead = { tool: "Read" | "Grep" | "Glob" | "mixed"; tokens: number | null };

/**
 * The events with every turn's `costUsd` REPRICED from `PRICES` as it stands now, never read off the line it was stored on: the store is append-only and a transcript that has not
 * changed is not read again, so a price added after ingest (a11ign/a11ign#3582) would otherwise never reach the turns stored before it (#3638: 147,675 turns kept `null`).
 * A model with no price stays `null`. A turn with no `tokens` has nothing to price from and is left as stored, and any event that is not a turn or a measured compaction is returned as it came.
 */
export function repriceEvents(events: TraceEvent[]): TraceEvent[] {
  return events.map((event) => {
    if ((event.kind !== "turn" && event.kind !== "compaction") || !event.tokens) return event;
    const costUsd = costOf(event.model, event.tokens);
    return costUsd === event.costUsd ? event : { ...event, costUsd };
  });
}

/**
 * Cost of a turn at the prices in {@link PRICES}, or `null` when the model has no price: an unpriced turn is unknown, and 0 would say it was free.
 * @param cacheReadRate dollars per million for the cache-read tokens in place of the model's own: how `trace cost` reads a turn the way Claude Code's own display does
 */
export function costOf(model: string | undefined, tokens: Tokens, cacheReadRate?: number): number | null {
  return costAt(PRICES, model, tokens, cacheReadRate);
}


// The order's subject: which row or pull request a ledger cause key is about

/** Causes whose key ends in a bare number, and what that number is. A cause not listed is NOT guessed at: its subject is unknown, not absent. */
const BARE_NUMBER_IS = new Map([
  ["ready-row-unclaimed", "row"], ["row-call-count-signal", "row"], ["row-off-board", "row"], ["pr-green-unarmed", "pr"], ["pr-codeowner-review-missing", "pr"],
]);

/**
 * One event per ended deferral of the gate's log (`deferral-log.ts`). The id is made of the cause key and the start, so a line read twice (a tick killed between the log and `wake-deferred` appends it
 * again) is the one event. `at` is the END, which is when the store learned of it; the start is `startedAt`.
 */
export function eventsOfDeferrals(spans: EndedDeferral[], rowRepo: string): TraceEvent[] {
  return spans.map(({ key, startMs, endMs, how }) => {
    const [session = key, cause = null] = key.split("/");
    const subject = subjectOf(key);
    const several = subjectsOf(key);
    const isSessionOnly = subject.row === null && subject.pr === null && !several.rows && !several.prs;
    const named = isSessionOnly ? subjectOfSession(session, rowRepo) : { ...subject, ...several };
    return { id: `deferral:${key}:${startMs}`, kind: "deferral", source: "deferral-log", at: endMs, session, ...named, cause, causeKey: key, wakeId: null, startedAt: startMs, completedAt: endMs, how };
  });
}

/**
 * What a session's NAME says when the order's key says nothing: a spawned `worker-<n>` is row n and `reviewer-<n>` is pull request n.
 */
export function subjectOfSession(session: string, rowRepo: string) {
  const worker = /^worker-(\d+)$/.exec(session);
  if (worker) return { row: Number(worker[1]), pr: null, repo: null };
  const reviewer = reviewerTarget(session, rowRepo);
  if (reviewer) return { row: null, pr: reviewer.number, repo: reviewer.repo === rowRepo ? null : reviewer.repo.split("/")[1] };
  return { row: null, pr: null, repo: null };
}

/**
 * The rows or pull requests a cause key names when it names SEVERAL, as a comma list (`row-call-count-signal/3125,3404`): `subjectOf` keeps `row: null` for it,
 * because the first of the list is a guess, and an event the key names twice was about both. `{}` for a key that names one subject or none.
 * @param key the ledger key, `<group>/<cause>/<subject...>`
 */
export function subjectsOf(key: string): { rows?: number[]; prs?: number[]; } {
  const [, cause = "", ...rest] = key.split("/");
  const subject = rest.join("/").split("@deferred:")[0];
  const meaning = BARE_NUMBER_IS.get(cause);
  if (!meaning || !/^\d+(,\d+)+$/.test(subject)) return {};
  const numbers = subject.split(",").map(Number);
  return meaning === "row" ? { rows: numbers } : { prs: numbers };
}

/**
 * The row and pull request a cause key names. `worker-3490/pr-review-blocked/pr-agent-org#165/...` is agent-org pull request 165; `pr-3406` is pull request 3406 of
 * the primary repository; `row-3390` is a row. `repo` is the keyed repository's name, or `null` for the primary.
 * @param key the ledger key, `<group>/<cause>/<subject...>`
 */
export function subjectOf(key: string): { row: number | null; pr: number | null; repo: string | null; } {
  const [, cause = "", ...rest] = key.split("/");
  const subject = rest.join("/").split("@deferred:")[0];
  const row = /(?:^|\/)row-(\d+)/.exec(subject);
  if (row) return { row: Number(row[1]), pr: null, repo: null };
  const pr = /(?:^|\/)pr-(?:([\w.-]+)#)?(\d+)/.exec(subject);
  if (pr) return { row: null, pr: Number(pr[2]), repo: pr[1] ?? null };
  const awaiting = /^(\d+):[A-Z_]+/.exec(subject);
  if (awaiting) return { row: null, pr: Number(awaiting[1]), repo: null };
  const bare = /^(\d+)$/.exec(subject); // `7,9` names two rows: attributing it to the first would be a guess
  const meaning = BARE_NUMBER_IS.get(cause);
  if (bare && meaning === "row") return { row: Number(bare[1]), pr: null, repo: null };
  if (bare && meaning === "pr") return { row: null, pr: Number(bare[1]), repo: null };
  return { row: null, pr: null, repo: null };
}

// Reading a transcript into events

/**
 * A message whose last block is younger than this may still be gaining blocks, and its turn is built from the LAST one, so it is held back to the next run.
 * Measured 2026-10-04 on 80 transcripts (1,985 messages): the longest gap between two blocks of one message was 47 s, and blocks of one message are sometimes
 * separated by other records, so "a record follows it" does not settle a message and only its age does.
 */
export const QUIET_MS = 5 * 60 * 1000;

/** How long a consumed ledger line is remembered: it must exceed wakes-per-row's `LEDGER_LEAD_MS` (10 min), the window in which a later wake could claim it again. */
const LEDGER_MEMORY_MS = 60 * 60 * 1000;

export type Rec = { start: number; index: number; at: number; record: any };

type MessageGroup = { id: string; first: number; last: number; record: any };

/** A Claude transcript's id is its file name (`<id>.jsonl`), and is what `CLAUDE_CODE_SESSION_ID` holds in the session that wrote it: the key `plugins/github/wrapper/gh` writes on a `gh` call (#3589). */
const transcriptId = (file: string) => (file.split("/").pop() ?? file).replace(/\.jsonl$/, "");

/**
 * Every event one transcript holds, or the part of it from a resume point. A turn belongs to the latest wake before it; a turn before any wake belongs to the session
 * itself. `carry` is what the read before this one left (`null` for a read from byte 0), and the returned `carry` and `consumed` are what the next one starts from:
 * `consumed` is how many bytes of `text` are turned into events (the rest is a half-written line or a message that may still be gaining blocks), so a caller that
 * resumes at `consumed` sees every event exactly as one read of the whole file would have given it. `now` defaults to "nothing is young": a caller that reads
 * a finished file in one piece holds nothing back.
 */
export function eventsOfTranscript({ text, file, ledger, rowRepo, carry = null, now = Number.POSITIVE_INFINITY }: { text: string; file: string; ledger: LedgerEntry[]; rowRepo: string; carry?: Carry | null; now?: number; }): { session: string; events: TraceEvent[]; unreadable: number; carry: Carry; consumed: number; held: number; settleAt: number | null; namedLate: boolean; } {
  const { records, unreadable, end, tail } = readRecords(text);
  const groups = messageGroups(records);
  const { boundary, held, settleAt } = settledBoundary({ records, groups, end, now });
  const settled = records.filter(({ start }) => start < boundary);
  const wakeRecords = settled.filter(({ record }) => isWake(record) && !Number.isNaN(Date.parse(record.timestamp)));
  // The session's name is the first ORDER's, never a mention of one further down (a tool result can quote another session's brief).
  const named = wakeRecords.map(({ record }) => sessionOf(record.message.content)).find(Boolean) ?? null;
  const session = carry?.session ?? named ?? `unnamed:${file.split("/").pop()}`;
  const wakes = wakeRecords.map(({ record }) => ({ at: Date.parse(record.timestamp), bytes: Buffer.byteLength(record.message.content), session }));
  const used = carry?.used ?? [];
  const free = ledger.filter((entry) => entry.session === session && !used.some((spent) => spent.at === entry.at && spent.key === entry.key));
  const paired = matchLedger(wakes, free);
  const placings = paired.wakes.map((wake) => placedWake(wake, { ledger, session, rowRepo }));
  const events: TraceEvent[] = placings.map(({ event }) => event);
  const placed = placings.map(({ owner }) => owner);
  const spent = placings.flatMap(({ spentLines }) => spentLines);
  // The wake in force at the offset: the carried one answers for a turn before the first wake of this read, which is how the row survives a resume.
  const latest = placed.at(-1) ?? carry?.owner ?? null;
  const owner = (at: number) => placed.findLast((wake) => wake.at <= at) ?? carry?.owner
    ?? { id: null, ...subjectOfSession(session, rowRepo), cause: null, causeKey: null };
  const priorAt = carry?.lastAt ?? null;
  const reads = toolReadsOf({ records, groups: groups.filter((group) => !held.includes(group)), end: settled.length, carried: carry?.previous ?? null });
  events.push(...turnsOf({ records, groups: groups.filter((group) => !held.includes(group)), session, transcript: transcriptId(file), owner, priorAt, rowRepo, reads: reads.byMessage }), ...compactionsOf(settled, session, owner, transcriptId(file)));
  const lastAt = settled.findLast((candidate) => !Number.isNaN(candidate.at))?.at ?? priorAt;
  const remembered = [...used, ...spent].filter((entry) => latest === null || entry.at >= latest.at - LEDGER_MEMORY_MS);
  return {
    session, events, unreadable: unreadable.filter((start) => start < boundary || start === tail).length, consumed: boundary, held: held.length, settleAt,
    carry: { session: carry?.session ?? named, owner: latest, lastAt, used: remembered, previous: reads.previous }, namedLate: carry !== null && carry.session === null && named !== null,
  };
}

function placedWake(wake: ReturnType<typeof matchLedger>["wakes"][number], { ledger, session, rowRepo }: { ledger: LedgerEntry[]; session: string; rowRepo: string; }) {
  const key = ledger.find((entry) => entry.session === session && entry.at === wake.typedAt && entry.cause === wake.cause)?.key ?? null;
  const named = subjectNamedBy(key, session, rowRepo);
  const id = `wake:${session}:${wake.at}`;
  const cause = wake.cause === "unknown" ? null : wake.cause;
  const owner = { at: wake.at, id, ...named, cause, causeKey: key };
  const event: TraceEvent = { id, kind: "wake", source: "wake-ledger", at: wake.at, session, ...named, cause, causeKey: key, wakeId: id, bytes: wake.bytes,
    deliveryLagMs: cause === null ? null : Math.max(0, wake.at - wake.typedAt) };
  return { owner, event, spentLines: key ? [{ at: wake.typedAt, key }] : [] };
}

function subjectNamedBy(key: string | null, session: string, rowRepo: string) {
  const subject = key ? subjectOf(key) : { row: null, pr: null, repo: null };
  const several: ReturnType<typeof subjectsOf> = key ? subjectsOf(key) : {};
  const isSessionOnlyCopy = subject.row === null && subject.pr === null && !several.rows && !several.prs;
  return isSessionOnlyCopy ? { ...subjectOfSession(session, rowRepo) } : { ...subject, ...several };
}

/**
 * The byte before which everything is settled: the start of the earliest message still young enough to be gaining blocks, or `end`. A message is wholly before the
 * boundary or wholly after it: a settled message with blocks on both sides pulls the boundary back to its first block.
 */
function settledBoundary({ records, groups, end, now }: { records: Rec[]; groups: MessageGroup[]; end: number; now: number; }): { boundary: number; held: MessageGroup[]; settleAt: number | null; } {
  const young = groups.filter((group) => now - records[group.last].at < QUIET_MS);
  let boundary = Math.min(end, ...young.map((group) => records[group.first].start));
  for (let moved = true; moved;) {
    moved = false;
    for (const group of groups) {
      if (records[group.first].start < boundary && records[group.last].start >= boundary) {
        boundary = records[group.first].start;
        moved = true;
      }
    }
  }
  const held = groups.filter((group) => records[group.last].start >= boundary);
  const settleAt = young.length > 0 ? Math.max(...young.map((group) => records[group.last].at)) + QUIET_MS : null;
  return { boundary, held, settleAt };
}

/**
 * One group per `message.id`: the position of its first and last block (in `records`) and its last record, whose usage is final.
 */
function messageGroups(records: Rec[]): MessageGroup[] {
  const byMessage: Map<string, MessageGroup> = new Map();
  for (const [position, { record }] of records.entries()) {
    const id = record?.type === "assistant" ? record.message?.id : null;
    if (id && record.message.usage) byMessage.set(id, { id, first: byMessage.get(id)?.first ?? position, last: position, record });
  }
  return [...byMessage.values()];
}

/**
 * @param text one transcript, or the part of one that starts at a line boundary
 * @returns `start` is a byte offset into `text`; `unreadable` the start of each line that is not JSON;
 *   `tail` where a final line WITHOUT its newline begins when it is not JSON (a half-written line, to be read again), else `null`; `end` where the readable text ends
 */
export function readRecords(text: string): { records: Rec[]; unreadable: number[]; end: number; tail: number | null; } {
  const records: Rec[] = [];
  const unreadable: number[] = [];
  let start = 0;
  const lines = text.split("\n");
  for (const [index, line] of lines.entries()) {
    if (line.trim()) takeLine(line, { start, index }, { records, unreadable });
    start += Buffer.byteLength(line) + 1;
  }
  const lastLineStart = Buffer.byteLength(text) - Buffer.byteLength(lines[lines.length - 1]);
  const tail = unreadable.at(-1) === lastLineStart ? lastLineStart : null;
  return { records, unreadable, end: tail ?? Buffer.byteLength(text), tail };
}

/** Puts `line`, found at `position`, into `into`: as a record, or as unreadable (a live transcript's last line is often half written: counted and reported, never silently dropped). */
function takeLine(line: string, position: { start: number; index: number; }, into: { records: Rec[]; unreadable: number[]; }) {
  try {
    const record = JSON.parse(line);
    into.records.push({ ...position, at: Date.parse(record?.timestamp), record });
  } catch {
    into.unreadable.push(position.start);
  }
}

/**
 * The verbs of `gh issue` / `gh pr` that WRITE to the thing they name. A `view` is not here: a turn that only read a row was not what ruled on it, and a ruling's turn is
 * the one that edits or comments.
 */
/** `gh`'s own verbs (a regex source, so none of them is a string literal for the vocabulary ratchet to take for the project's words). */
const GH_WRITE_VERBS = /edit|comment|close|reopen|ready|merge|review/.source.split("|");
const GH_WRITES = new RegExp(`\\bgh\\s+(issue|pr)\\s+(?:${GH_WRITE_VERBS.join("|")})\\s+(\\d+)\\b([^\\n;&|]*)`, "g");

/** Another repository's clone, named in a command: its `gh issue edit 187` is that repository's 187, not the primary's. */
const OTHER_CLONE = /agent-org|screenreader-worker|documents/;

/** The tools that write a file; a path under `/tmp/` is a scratch note (a comment body staged for `--body-file`), not the repository. */
const FILE_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
const SCRATCH_PATH = /^\/tmp\//;
const GIT_WRITES = /\bgit\s+(?:-C\s+\S+\s+)?(?:commit|push)\b/;

/** A `gh` at the start of a simple command: after a line start, `;`, `&`, `|`, `(`, `$(` or a backtick, as `gh issue view` or `gh api`. */
const GH_COMMAND = /(?:^|[;&|(]\s*|\n\s*|\$\(\s*|`)gh\s+[a-z]/g;

type Owner = (at: number) => { id: string | null; row: number | null; pr: number | null; repo: string | null; rows?: number[]; prs?: number[]; cause: string | null; causeKey: string | null };

/** The several subjects a wake's key named, as event fields: present only when it named several, so an event with one subject is the shape it always was. */
const listedBy = ({ rows, prs }: { rows?: number[]; prs?: number[]; }) => ({ ...(rows ? { rows } : {}), ...(prs ? { prs } : {}) });

/**
 * One turn per `message.id`, from its last record. `priorAt` is the time of the record before this read began, for the wall-clock of a turn that is the first thing in it.
 */
function turnsOf({ records, groups, session, transcript, owner, priorAt, rowRepo, reads }: { records: Rec[]; groups: MessageGroup[]; session: string; transcript: string; owner: Owner; priorAt: number | null; rowRepo: string; reads: Map<string, ToolRead | null>; }): TraceEvent[] {
  const before = recordBefore(records, priorAt);
  const assistantAt = assistantBefore(records, priorAt);
  return groups.map(({ id: messageId, first, last, record }) => {
    const endedAt = records[last].at;
    const previous = before[first];
    const tokens = tokensOf(record.message.usage);
    const own = owner(endedAt);
    const blocks = records.slice(first, last + 1).filter(({ record: block }) => block?.message?.id === messageId);
    return {
      id: `turn:${messageId}`, kind: "turn", source: "transcript", at: endedAt, session, transcript, row: own.row, pr: own.pr, repo: own.repo, ...listedBy(own), cause: own.cause,
      causeKey: own.causeKey, wakeId: own.id, model: record.message.model, tokens, costUsd: costOf(record.message.model, tokens), toolRead: reads.get(messageId) ?? null,
      wallClockMs: previous !== null && !Number.isNaN(endedAt) ? Math.max(0, endedAt - previous) : null, toolMs: toolMsBefore(records, first, assistantAt[first]),
      sidechain: record.isSidechain === true, ...effortOf(record),
      ...touchesOf(blocks, rowRepo), repoWrite: repoWriteOf(blocks), ghCommands: ghCommandsOf(blocks),
    };
  });
}

/**
 * How many `gh` commands a turn's Bash calls name (agent-org#487), counted off the command text. It is what `wakeOutcomes` sets against the ledger: a turn that issued `gh` commands and a
 * window the ledger holds no call of that session in is a window the ledger did not record, which is no proof the session did nothing. Counts a `gh` named inside a quoted body too, which
 * can only make a window `null`. ABSENT on a turn stored before the reader, never 0.
 * @param blocks the records of one API message
 */
export function ghCommandsOf(blocks: Rec[]): number {
  let count = 0;
  for (const { record } of blocks) {
    for (const block of Array.isArray(record?.message?.content) ? record.message.content : []) {
      if (block?.type === "tool_use" && typeof block.input?.command === "string") count += block.input.command.match(GH_COMMAND)?.length ?? 0;
    }
  }
  return count;
}

/**
 * Whether a turn WROTE TO THE REPOSITORY (agent-org#487): a file tool outside `/tmp/`, or a Bash `git commit` / `git push`, read off its tool calls. A `gh` write is `touchesOf`'s and the
 * ledger's, not this. A lower bound: a script or a `sed -i` that writes a file is not seen. It is stored as `true` OR `false` on every turn the reader builds, so a turn stored before it
 * (the field ABSENT) is told from one that wrote nothing, which `wakeOutcomes` needs to refuse `no-op`.
 * @param blocks the records of one API message
 */
export function repoWriteOf(blocks: Rec[]): boolean {
  return blocks.some(({ record }) => (Array.isArray(record?.message?.content) ? record.message.content : []).some((block: any) => {
    if (block?.type !== "tool_use") return false;
    if (FILE_TOOLS.has(block.name)) return !SCRATCH_PATH.test(String(block.input?.file_path ?? block.input?.notebook_path ?? ""));
    return typeof block.input?.command === "string" && GIT_WRITES.test(block.input.command);
  }));
}

/**
 * The rows and pull requests of the primary repository a turn WROTE to with `gh issue|pr <verb> <n>` (INFERRED from the command text: the harness records no cwd for a
 * command, so a command that names another clone or another `--repo` is left out, and a `gh api` write is not read). Present only when the turn wrote to one.
 * @param blocks the records of one API message
 */
export function touchesOf(blocks: Rec[], rowRepo: string): { touchedRows?: number[]; touchedPrs?: number[]; } {
  const writes = blocks.flatMap(({ record }) => (Array.isArray(record?.message?.content) ? record.message.content : [])).flatMap((block: any) => ghWritesOf(block, rowRepo));
  const rows = new Set(writes.filter(({ noun }) => noun === "issue").map(({ number }) => number));
  const prs = new Set(writes.filter(({ noun }) => noun === "pr").map(({ number }) => number));
  return { ...(rows.size > 0 ? { touchedRows: [...rows].sort((a, b) => a - b) } : {}), ...(prs.size > 0 ? { touchedPrs: [...prs].sort((a, b) => a - b) } : {}) };
}

function ghWritesOf(block: any, rowRepo: string): { noun: string; number: number; }[] {
  const command = block?.type === "tool_use" && typeof block.input?.command === "string" ? block.input.command : "";
  if (OTHER_CLONE.test(command)) return [];
  const here = [...command.matchAll(GH_WRITES)].filter(([, , , rest]) => namesNoOtherRepo(rest, rowRepo));
  return here.map(([, noun, number]) => ({ noun, number: Number(number) }));
}

function namesNoOtherRepo(rest: string, rowRepo: string) {
  const repoFlag = /(?:--repo|-R)[ =](\S+)/.exec(rest)?.[1];
  return !repoFlag || repoFlag === rowRepo;
}

/**
 * The effort a turn ran at, as the transcript record names it: `perTurnEffort` (the turn's own) before `effort` (the session's). MEASURED on Claude Code 2.1.296, where the two agree on
 * every one of 43,000+ assistant records and neither is on a record an older client wrote. Present only when the record carried one: an absent effort is unknown, never `low`.
 */
function effortOf(record: any): { effort?: string } {
  const named = [record?.perTurnEffort, record?.effort].find((value) => typeof value === "string" && value !== "");
  return named === undefined ? {} : { effort: named };
}

/** The tools whose results the report calls READ tokens. */
const READ_TOOLS = ["Read", "Grep", "Glob"];

/** @param tokens the window a turn was sent: everything on the input side */
const windowOf = (tokens: Tokens) => tokens.input + tokens.cacheRead + tokens.cacheWrite5m + tokens.cacheWrite1h;

/**
 * What each message's results cost the window (`toolRead`, defined in `DEFINITIONS`): a turn is sent the whole window again, so the growth since the message before it, less that
 * message's own output, is what the results (and the few tokens of framing around them) added. A thread is its own sequence: a subagent's messages are not between the main thread's.
 * `carried` is what the read before this one left, so a resumed read derives its first turn the way one read of the whole file would have.
 * @param input `end` is where the settled records end
 */
function toolReadsOf({ records, groups, end, carried }: { records: Rec[]; groups: MessageGroup[]; end: number; carried: { main: Previous | null; side: Previous | null; } | null; }): { byMessage: Map<string, ToolRead | null>; previous: { main: Previous | null; side: Previous | null; }; } {
  const previous = { main: carried?.main ?? null, side: carried?.side ?? null };
  const lastAt = { main: -1, side: -1 };
  const byMessage: Map<string, ToolRead | null> = new Map();
  const readAndAdvance = (group: MessageGroup): ToolRead | null => {
    const thread = group.record.isSidechain === true ? "side" : "main";
    const prior = previous[thread];
    const clean = prior !== null && prior.clean && onlyToolResults(records, { from: lastAt[thread] + 1, to: group.first, side: thread === "side" });
    const tokens = tokensOf(group.record.message.usage);
    previous[thread] = { window: windowOf(tokens), output: tokens.output, tools: toolsCalled(records, group), clean: true };
    lastAt[thread] = group.last;
    return prior === null ? null : toolReadOf(prior, { window: windowOf(tokens), clean });
  };
  for (const group of groups) byMessage.set(group.id, readAndAdvance(group));
  for (const thread of ["main", "side"] as const) {
    const last = previous[thread];
    if (last !== null) previous[thread] = { ...last, clean: (lastAt[thread] >= 0 || last.clean) && onlyToolResults(records, { from: lastAt[thread] + 1, to: end, side: thread === "side" }) };
  }
  return { byMessage, previous };
}

/** @returns the tool the message called, one name per call */
function toolsCalled(records: Rec[], { id, first, last }: MessageGroup): string[] {
  return records.slice(first, last + 1).filter(({ record }) => record?.message?.id === id)
    .flatMap(({ record }) => (Array.isArray(record.message.content) ? record.message.content : []).filter((block: { type?: string; }) => block?.type === "tool_use").map((block: { name?: string; }) => String(block.name)));
}

/** Whether the records in `[from, to)` of one side (main thread or a subagent's) hold only tool results: a prompt, an order or a compaction summary there means the window grew by more than the results. */
function onlyToolResults(records: Rec[], { from, to, side }: { from: number; to: number; side: boolean; }) {
  return records.slice(from, to).every(({ record }) => record?.type !== "user" || (record.isSidechain === true) !== side || holdsToolResult(record));
}

const holdsToolResult = (record: any): boolean => Array.isArray(record.message?.content) && record.message.content.some((block: { type?: string; }) => block?.type === "tool_result");

/** @param prior the message before @returns `null` when that message called no read tool */
function toolReadOf(prior: Previous, { window, clean }: { window: number; clean: boolean; }): ToolRead | null {
  if (!prior.tools.some((tool) => READ_TOOLS.includes(tool))) return null;
  const distinct = [...new Set(prior.tools)];
  const grown = window - prior.window - prior.output;
  return { tool: distinct.length === 1 ? (distinct[0] as "Read" | "Grep" | "Glob") : "mixed", tokens: clean && grown >= 0 ? grown : null };
}

/** For each position, the time of the last record before it that has one, in one pass (a search per message was quadratic in the file). */
function recordBefore(records: Rec[], priorAt: number | null) {
  let latest = priorAt;
  return records.map(({ at }) => {
    const before = latest;
    if (!Number.isNaN(at)) latest = at;
    return before;
  });
}

/** For each position, the time of the last ASSISTANT record before it (`priorAt` before the first one of this read), in one pass: where a tool call's run begins. */
function assistantBefore(records: Rec[], priorAt: number | null) {
  let latest = priorAt;
  return records.map(({ at, record }) => {
    const before = latest;
    if (record?.type === "assistant" && !Number.isNaN(at)) latest = at;
    return before;
  });
}

/**
 * How long the tool call that precedes the message at `first` ran: from `startedAt`, the last block of the message that made the call, to the latest tool result before this
 * message (parallel calls answer one by one). `null` when the records before the message are not tool results: a user record that is anything else (an order, a prompt) means
 * no tool ran, and nothing known about `startedAt` means nobody can say when it began. Records of other kinds (attachments, titles) are the harness's and are stepped over.
 * @param first position of the message's first block
 */
function toolMsBefore(records: Rec[], first: number, startedAt: number | null): number | null {
  const answers = userRecordsBefore(records, first);
  if (!answers.every(({ record }) => holdsToolResult(record))) return null;
  const times = answers.map(({ at }) => at).filter((at) => !Number.isNaN(at));
  return startedAt === null || times.length === 0 ? null : Math.max(0, times.reduce((latest, at) => Math.max(latest, at)) - startedAt);
}

/** The user records of `records` between position `first` and the assistant record before it. */
function userRecordsBefore(records: Rec[], first: number): Rec[] {
  const users: Rec[] = [];
  for (let position = first - 1; position >= 0 && records[position].record?.type !== "assistant"; position--) {
    if (records[position].record?.type === "user") users.push(records[position]);
  }
  return users;
}

/**
 * One event per compaction summary record. THE TRANSCRIPT HOLDS NO USAGE FOR THE CALL THAT WROTE IT (a11ign/agent-org#478, measured: 0 of 1,351 compactions have a record with
 * `usage` between `compact_boundary`'s start and the summary, and the summary is a `user` record), so the event is born `unmeasured`; `measureCompactions` fills it from Claude
 * Code's own `api_request` when the exporter saw the call. `transcript` is the id that request names as its `session.id`.
 */
function compactionsOf(records: { index: number; at: number; record: any; }[], session: string, owner: Owner, transcript: string): TraceEvent[] {
  return records.filter(({ record }) => record?.isCompactSummary === true && !Number.isNaN(Date.parse(record.timestamp))).map(({ at }) => {
    const own = owner(at);
    return { id: `compaction:${session}:${at}`, kind: "compaction", source: "transcript", at, session, row: own.row, pr: own.pr, repo: own.repo, ...listedBy(own),
      cause: own.cause, causeKey: own.causeKey, wakeId: own.id, transcript, costUsd: null, unmeasured: NO_USAGE_RECORD };
  });
}

/** What of an `otel-receiver.ts` `api_request` the join reads (the store holds it under `kind: "api_request"`). */
export type SummaryRequest = { kind?: string; id: string; at: number; sessionId: string | null; querySource?: string | null; model: string | null;
  usage: { input: number | null; output: number | null; cacheRead: number | null; cacheCreation: number | null }; };

/** A request and the summary record it wrote are stamped milliseconds apart (measured: 5 ms); a minute is far more than that and far less than the gap between two compactions. */
export const SUMMARY_MATCH_MS = 60_000;
const COMPACT_QUERY_SOURCE = "compact";

/**
 * The batch an ingest appends, with the usage of each compaction's summary call where the store holds the exporter's request for it: the compactions of the batch, and the ones
 * already stored `unmeasured` whose request has arrived since (the receiver is another writer, so it is often later than the transcript). A late one is a corrected copy of the
 * stored event and replaces it (SUPERSEDED); one still `unmeasured` is not appended again.
 * @param stored the store's events, among them the `api_request` lines of `otel-receiver.ts`
 */
export function withCompactionUsage(batch: TraceEvent[], stored: TraceEvent[]): TraceEvent[] {
  const requests = stored.filter((event) => (event.kind as string) === "api_request") as unknown as SummaryRequest[];
  if (requests.length === 0) return batch;
  const inBatch = new Set(batch.map((event) => event.id));
  const late = stored.filter((event) => event.kind === "compaction" && event.unmeasured === NO_USAGE_RECORD && !inBatch.has(event.id));
  const measured = new Map(measureCompactions([...batch.filter((event) => event.kind === "compaction"), ...late], requests).map((event) => [event.id, event]));
  return [...batch.map((event) => measured.get(event.id) ?? event), ...late.map((event) => measured.get(event.id) as TraceEvent).filter((event) => event.unmeasured === undefined)];
}

/**
 * The compactions with the usage of the call that wrote their summary, where Claude Code's exporter saw it: `api_request` with `query_source: "compact"`, of the same session id,
 * nearest the summary record, each request used once. Its tokens go in the store's shape (an unsplit cache write at the 1-hour rate, as the COST definition says), priced by `costOf`:
 * `null` for a model with no price, never 0. A compaction with no such request, or whose request lacks a count, is returned as it came: `unmeasured`, not free.
 * It is a SEPARATE API call from every turn, so no turn changes and none is added.
 */
export function measureCompactions(compactions: TraceEvent[], requests: SummaryRequest[]): TraceEvent[] {
  const wanted = requests.filter((request) => request.kind === "api_request" && request.querySource === COMPACT_QUERY_SOURCE && request.sessionId !== null);
  const used = new Set<string>();
  return [...compactions].sort((a, b) => a.at - b.at).map((compaction) => {
    if (compaction.kind !== "compaction" || compaction.transcript === undefined) return compaction;
    const near = wanted.filter((request) => request.sessionId === compaction.transcript && !used.has(request.id) && Math.abs(request.at - compaction.at) <= SUMMARY_MATCH_MS)
      .sort((a, b) => Math.abs(a.at - compaction.at) - Math.abs(b.at - compaction.at) || a.at - b.at);
    const found = near.find(({ usage }) => [usage.input, usage.output, usage.cacheRead, usage.cacheCreation].every((count) => count !== null));
    if (!found) return compaction;
    used.add(found.id);
    const tokens: Tokens = { input: found.usage.input as number, output: found.usage.output as number, cacheRead: found.usage.cacheRead as number, cacheWrite5m: 0, cacheWrite1h: found.usage.cacheCreation as number };
    const measured: TraceEvent = { ...compaction, tokens, costUsd: found.model === null ? null : costOf(found.model, tokens) };
    if (found.model !== null) measured.model = found.model;
    delete measured.unmeasured;
    return measured;
  });
}

// The store: one line per event id, idempotent

/** Bytes read from the store at a time. The file is never held as ONE string: V8 refuses a string past 2^29-24 characters, and the store crossed that at 537,274,044 bytes. */
const STORE_READ_CHUNK = 8 * 1024 * 1024;
const NEWLINE_BYTE = 0x0a;

const GH_CALL_AFTER_ID = Buffer.from(',"kind":"gh_call"');

/** `openStore` for the light run: `unparsed` holds the ids it did not parse, which `appendToStore` treats as held and never supersedes. */
export function openStoreLight(path: string): { path: string; events: TraceEvent[]; at: Map<string, number>; unparsed: Set<string>; } {
  const { events, unparsed } = readStoreLight(path);
  return { path, events, at: new Map(events.map((event, position) => [event.id, position])), unparsed };
}

/**
 * The store as the clock's LIGHT ingest run needs it (A11-514): every event except the `gh_call` lines, which are parsed for their ids only. `gh_call` lines are 88% of the store (3.7 M of 4.2 M
 * lines on 2026-12-05), and a run that does not re-key them needs to know only that their ids are held: parsing them was most of the run's CPU and nearly all of its garbage. A line is a
 * `gh_call` only when its bytes say so right after the id (`{"id":"…","kind":"gh_call"`, the order `JSON.stringify` writes); any other line is parsed, so a writer with another key order costs
 * time, never an event. Reading runs and the hourly re-keying run use `readStore`.
 */
export function readStoreLight(path: string, chunkBytes: number = STORE_READ_CHUNK): { events: TraceEvent[]; unparsed: Set<string>; } {
  const unparsed = new Set<string>();
  if (!existsSync(path)) return { events: [], unparsed };
  const last = new Map<string, TraceEvent>();
  eachLineOfFile(path, (line) => {
    if (line.length === 0) return;
    if (line.subarray(0, ID_PREFIX.length).equals(ID_PREFIX)) {
      const close = line.indexOf(QUOTE_BYTE, ID_PREFIX.length);
      if (close !== -1 && !line.subarray(ID_PREFIX.length, close).includes(BACKSLASH_BYTE)
        && line.subarray(close + 1, close + 1 + GH_CALL_AFTER_ID.length).equals(GH_CALL_AFTER_ID)) {
        unparsed.add(line.toString("utf8", ID_PREFIX.length, close));
        return;
      }
    }
    const event = JSON.parse(line.toString("utf8"));
    last.delete(event.id);
    last.set(event.id, event);
  }, chunkBytes);
  return { events: [...last.values()], unparsed };
}

function eachLineOfFile(path: string, take: (line: Buffer, terminated: boolean) => void, chunkBytes: number): void {
  const fd = openSync(path, "r");
  try {
    eachLine(fd, take, chunkBytes);
  } finally {
    closeSync(fd);
  }
}

/**
 * Every line of the file open at `fd`, in order, with whether a newline ended it (only the last can lack one). READ IN CHUNKS AND SPLIT ON THE NEWLINE BYTE
 * (0x0a never occurs inside a multi-byte UTF-8 sequence), so a line is decoded whole and the file's size is no limit. `line` is a view of the chunk: copy it to keep it.
 * @param chunkBytes a parameter so a test can make a line span chunks
 */
function eachLine(fd: number, take: (line: Buffer, terminated: boolean) => void, chunkBytes: number = STORE_READ_CHUNK): void {
  const chunk = Buffer.allocUnsafe(chunkBytes);
  let carry: Buffer = Buffer.alloc(0);
  for (let read = readSync(fd, chunk, 0, chunkBytes, null); read > 0; read = readSync(fd, chunk, 0, chunkBytes, null)) carry = takeEndedLines(chunk.subarray(0, read), carry, take);
  take(carry, false);
}

/** Gives `take` each line of `bytes` that a newline ends, the first with `carried` before it, and returns a copy of what no newline ended yet. */
function takeEndedLines(bytes: Buffer, carried: Buffer, take: (line: Buffer, terminated: boolean) => void): Buffer {
  let start = 0;
  for (let end = bytes.indexOf(NEWLINE_BYTE); end !== -1; end = bytes.indexOf(NEWLINE_BYTE, start)) {
    take(start === 0 && carried.length > 0 ? Buffer.concat([carried, bytes.subarray(0, end)]) : bytes.subarray(start, end), true);
    start = end + 1;
  }
  return Buffer.concat(start === 0 ? [carried, bytes] : [bytes.subarray(start)]);
}

const ID_PREFIX = Buffer.from('{"id":"');
const QUOTE_BYTE = 0x22;
const BACKSLASH_BYTE = 0x5c;

/** `ids` maps each id found on more than one line to the number of lines it is on; `extra` is the lines past the first of each, which is what `compact-store` removes. */
export type Duplicates = { lines: number; distinct: number; extra: number; ids: Map<string, number>; };

/**
 * The ids that appear on more than one line of a store file, and how many extra lines they hold: the count `readStore` hides, because it keeps the last copy of each id. It reads the file
 * in chunks and takes each line's id off its first bytes, never parsing a line into an event (the file is hundreds of megabytes and this runs on a clock). The unterminated end is a line a
 * writer is still writing, and is not counted. A missing file holds none.
 * @param chunkBytes a parameter so a test can make a line span chunks
 */
export function duplicateIds(path: string, chunkBytes: number = STORE_READ_CHUNK): Duplicates {
  const copies = new Map<string, number>();
  let lines = 0;
  if (existsSync(path)) {
    eachLineOfFile(path, (line, terminated) => {
      if (!terminated || line.length === 0) return;
      const id = idOfLine(line);
      lines += 1;
      copies.set(id, (copies.get(id) ?? 0) + 1);
    }, chunkBytes);
  }
  const ids = new Map([...copies].filter(([, count]) => count > 1));
  return { lines, distinct: copies.size, extra: lines - copies.size, ids };
}

/**
 * The id of one stored line WITHOUT parsing the line into an event: an event is written `{"id":"...",...}`, so the id is the bytes up to the next quote. A line that does not start that
 * way, or whose id holds an escape, is parsed as JSON, so the answer never depends on the key order of the writer that wrote it.
 */
function idOfLine(line: Buffer): string {
  if (line.subarray(0, ID_PREFIX.length).equals(ID_PREFIX)) {
    const close = line.indexOf(QUOTE_BYTE, ID_PREFIX.length);
    if (close !== -1 && !line.subarray(ID_PREFIX.length, close).includes(BACKSLASH_BYTE)) return line.toString("utf8", ID_PREFIX.length, close);
  }
  const { id } = JSON.parse(line.toString("utf8"));
  if (typeof id !== "string") throw new Error(`a stored line carries no id: ${line.toString("utf8", 0, 120)}`);
  return id;
}

/** What Claude Code's own cost display reads a cache-read token at, per million (the stored value was priced at it until 2026-10-08, and `PRICES` holds the page's rate). */
export const CLIENT_CACHE_READ_RATE = 0.2;

export type CostBy = "day" | "row" | "cause" | "session";
export const COST_BY: CostBy[] = ["day", "row", "cause", "session"];
export type CostRow = { key: string; turns: number; unpriced: number; usd: number; usdAtClientRate: number; };

const NO_KEY = { row: "(no row)", cause: "(no cause)" };

/**
 * The turns of a store summed by `day` (UTC), `row`, `cause` or `session`: each turn ONCE (the caller read through `readStore`) and priced from `PRICES` at the call, never from the stored
 * `costUsd` (a stored value that disagrees is not the one summed). `usdAtClientRate` is the same turns with every cache-read token priced at `CLIENT_CACHE_READ_RATE`, so the two differ by
 * the cache-read tokens times the gap between that rate and the model's own. A turn with no price (or no tokens) is counted in `unpriced` and adds no dollars, which is not the same as free.
 * @returns the rows by key, and the total, in which a turn counts once however many rows it is on
 */
export function costBy(events: TraceEvent[], by: CostBy, since: number | null = null): { rows: CostRow[]; total: CostRow; } {
  const sum = (key: string): CostRow => ({ key, turns: 0, unpriced: 0, usd: 0, usdAtClientRate: 0 });
  const rows = new Map<string, CostRow>();
  const added = (row: CostRow, { usd, atClient }: { usd: number | null; atClient: number | null; }): CostRow => {
    if (usd === null || atClient === null) return { ...row, turns: row.turns + 1, unpriced: row.unpriced + 1 };
    return { ...row, turns: row.turns + 1, usd: row.usd + usd, usdAtClientRate: row.usdAtClientRate + atClient };
  };
  const early = (event: TraceEvent) => since !== null && event.at < since;
  const priced = events.filter((event) => event.kind === "turn" && !early(event)).map(pricedTurn);
  const total = priced.reduce(added, sum("total"));
  for (const one of priced) for (const key of costKeys(one.turn, by)) rows.set(key, added(rows.get(key) ?? sum(key), one));
  const settled = (row: CostRow): CostRow => ({ ...row, usd: Math.round(row.usd * COST_PRECISION) / COST_PRECISION, usdAtClientRate: Math.round(row.usdAtClientRate * COST_PRECISION) / COST_PRECISION });
  return { rows: [...rows.values()].map(settled).sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true })), total: settled(total) };
}

function pricedTurn(turn: TraceEvent) {
  const usd = turn.tokens ? costOf(turn.model, turn.tokens) : null;
  const atClient = turn.tokens ? costOf(turn.model, turn.tokens, CLIENT_CACHE_READ_RATE) : null;
  return { turn, usd, atClient };
}

/** The keys a turn is reported under. A turn on SEVERAL rows (`rows`, `row` null) is under each of them, as `DEFINITIONS` says, so the rows of a `--by row` are not to be added. */
function costKeys(event: TraceEvent, by: CostBy): string[] {
  if (by === "day") return [new Date(event.at).toISOString().slice(0, "YYYY-MM-DD".length)];
  if (by === "session") return [event.session];
  if (by === "cause") return [event.cause ?? NO_KEY.cause];
  if (event.row !== null) return [`#${event.row}`];
  return event.rows && event.rows.length > 0 ? event.rows.map((row) => `#${row}`) : [NO_KEY.row];
}

/** What a store file holds: its lines, the ids among them, the lines a rewrite removes (all but the last copy of an id) and how many of those are of each `kind`. */
type StoreCount = { lines: number; distinct: number; removed: number; byKind: Record<string, number>; };

const TAIL_POLLS = 100;
const TAIL_POLL_MS = 10;
/** A rewrite that finds the file replaced under it by another rewrite starts again, this many times, then says so. */
const REWRITE_ATTEMPTS = 3;

/** Where a rewrite is, for a test that must append as the other writer would: after the file is read, after the temp file is written, after the rename. */
export type RewriteStage = "scanned" | "written" | "renamed";

/** The lines of a buffer of complete lines, each as bytes of its own. */
const linesOf = (bytes: Buffer): Buffer[] => bytes.toString("utf8").split("\n").map((line) => Buffer.from(line));

const countLine = (label: string, count: StoreCount) => {
  const kinds = Object.entries(count.byKind).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([kind, lines]) => `${kind} ${lines}`).join(", ");
  return `${label}: ${count.lines} lines, ${count.distinct} distinct ids, ${count.removed} lines ${label === "before" ? "to remove" : "removable"}${kinds ? ` (by kind: ${kinds})` : ""}`;
};

/**
 * `compact-store`: the one-off that leaves ONE line per event id in a store written before `appendToStore` replaced a superseded copy (agent-org#475). It prints the lines, the distinct
 * ids, the lines it would remove and their count by kind; `dryRun` stops there and writes nothing. Otherwise it copies the store to `<store>.bak-<UTC date>` FIRST (refused when that
 * name exists: an earlier backup holds older bytes), rewrites, and prints the same counts read back from the new file. The rewrite restamps the ingest state's `storeBytes`.
 * @returns the lines to print
 */
export function compactStore({ store, dryRun, now = Date.now() }: { store: string; dryRun: boolean; now?: number; }): string[] {
  if (!existsSync(store)) throw new Error(`no store at ${store}`);
  const before = rewriteStore(store, { dryRun: true });
  const out = [countLine("before", before)];
  if (dryRun) return [...out, `dry run: ${before.removed} lines would be removed; nothing was written`];
  if (before.removed === 0) return [...out, "nothing to remove: the store was not rewritten and no backup was made"];
  const backup = `${store}.bak-${new Date(now).toISOString().slice(0, 10)}`;
  copyFileSync(store, backup, constants.COPYFILE_EXCL);
  out.push(`backup: ${backup}`);
  const done = rewriteStore(store);
  out.push(`rewritten: ${done.removed} lines removed`);
  return [...out, countLine("after", rewriteStore(store, { dryRun: true }))];
}

/**
 * Rewrite the store file so each id is on it ONCE, at the position of its last copy, and return what it held (`dryRun` counts and writes nothing). `appended` is text in the file's own
 * form (lines, each ending in a newline) to be added as if appended: how `appendToStore` lets a superseding copy replace the stored one. The ingest state's `storeBytes` is
 * restamped, because the file is smaller and a smaller store reads as deleted.
 * @param during a parameter so a test can append at each stage, as the receiver would
 */
export function rewriteStore(path: string, { appended = "", dryRun = false, during = () => {} }: { appended?: string; dryRun?: boolean; during?: (stage: RewriteStage) => void; } = {}): StoreCount {
  const count = rewriteUntilNotReplaced(path, { appended, dryRun, during });
  if (!dryRun) restampStoreBytes(path);
  return count;
}

type RewriteOptions = { appended: string; dryRun: boolean; during: (stage: RewriteStage) => void; };

function rewriteUntilNotReplaced(path: string, options: RewriteOptions): StoreCount {
  for (let attempt = 0; attempt < REWRITE_ATTEMPTS; attempt += 1) {
    const count = rewriteOnce(path, options);
    if (count !== null) return count;
  }
  throw new Error(`${path} was replaced by another writer in each of ${REWRITE_ATTEMPTS} attempts to rewrite it: nothing was lost, run it again`);
}

/**
 * ONE PASS OF A REWRITE, or `null` when the file was replaced under it. The file is streamed once (a line is kept as its own bytes, not parsed and written again), each id keeps its
 * LAST copy at the position of that copy (what `readStore` gives it), `appended` is added as if it had been appended, and the result goes to a temp file in the same directory and is renamed
 * over the store.
 *
 * THE OTHER WRITER (`otel-receiver.ts` appends to this file with `appendFileSync` while the host runs) IS NOT LOST BY RE-READING, NOT BY A LOCK: the file is held open, so its old inode
 * stays readable after the rename, and what was appended past the bytes this pass consumed is read from it (a) when the temp file is written, and added to it, and (b) again after the
 * rename, where it is appended to the new file. The receiver is not changed and takes no lock, so a rewrite never stalls a request. What remains is a window of microseconds in (b):
 * an `appendFileSync` that opened the old file before the rename and writes after the sweep found nothing. A line appended by another process that is itself a copy of an id the pass
 * kept is added raw, so the id is on the file twice until the next rewrite, and `readStore` takes the later.
 */
function rewriteOnce(path: string, { appended, dryRun, during }: RewriteOptions): StoreCount | null {
  const fd = openSync(path, "r");
  const temp = `${path}.${process.pid}.tmp`;
  let renamed = false;
  const putInPlace = () => {
    renameSync(temp, path);
    renamed = true;
  };
  try {
    return rewritePass(path, { fd, temp, putInPlace }, { appended, dryRun, during });
  } finally {
    closeSync(fd);
    if (!renamed) rmSync(temp, { force: true });
  }
}

/** The file a pass reads, the temp file it writes, and the rename that puts that in the store's place. */
type Pass = { fd: number; temp: string; putInPlace: () => void; };

/** The last copy of each id a pass has met (`line` is not held on a dry run), and the earlier copies it dropped, counted by kind. */
type Copies = { kept: Map<string, { kind: string; line: Buffer | null; }>; dropped: Map<string, number>; dryRun: boolean; };

function rewritePass(path: string, pass: Pass, { appended, dryRun, during }: RewriteOptions): StoreCount | null {
  const copies: Copies = { kept: new Map(), dropped: new Map(), dryRun };
  const scanned = keepCopies(pass.fd, copies, { appended, during });
  const count = countOf(copies);
  if (dryRun) return count;
  const consumed = writeTemp(pass, copies.kept, { scanned, during });
  if (statSync(path).ino !== fstatSync(pass.fd).ino) return null; // another rewrite replaced the file: what it wrote is not in this pass
  swapIn(path, pass, { consumed, during });
  return count;
}

function countOf({ kept, dropped }: Copies): StoreCount {
  const removed = [...dropped.values()].reduce((sum, lines) => sum + lines, 0);
  return { lines: kept.size + removed, distinct: kept.size, removed, byKind: Object.fromEntries(dropped) };
}

/** Takes the file at `fd` and then `appended` into `copies`, calling `during` between the two; returns the bytes up to and including the last newline read, past which a writer is still writing its line. */
function keepCopies(fd: number, copies: Copies, { appended, during }: { appended: string; during: (stage: RewriteStage) => void; }): number {
  let consumed = 0;
  eachLine(fd, (line, terminated) => {
    if (!terminated) return;
    consumed += line.length + 1;
    keepLine(copies, line);
  });
  during("scanned");
  for (const line of linesOf(Buffer.from(appended))) keepLine(copies, line);
  return consumed;
}

function keepLine(copies: Copies, line: Buffer) {
  if (line.length === 0) return;
  const event = JSON.parse(line.toString("utf8"));
  const earlier = copies.kept.get(event.id);
  if (earlier) dropEarlier(copies, event.id, earlier.kind);
  copies.kept.set(event.id, { kind: String(event.kind ?? "unknown"), line: copies.dryRun ? null : Buffer.from(line) });
}

/** Drops the copy of `id` that `copies` held, of kind `kind`: deleted before it is set again, as `readStore` does, so the id sits at its last copy. */
function dropEarlier(copies: Copies, id: string, kind: string) {
  copies.kept.delete(id);
  copies.dropped.set(kind, (copies.dropped.get(kind) ?? 0) + 1);
}

/** Writes `kept`, then what was appended past `scanned`, to the temp file of `pass`, calling `during` between the two; returns the bytes of the old file now accounted for. */
function writeTemp(pass: Pass, kept: Copies["kept"], { scanned, during }: { scanned: number; during: (stage: RewriteStage) => void; }): number {
  const out = openSync(pass.temp, "w", fstatSync(pass.fd).mode & 0o777);
  try {
    writeKept(out, kept);
    return scanned + writeLate(out, pass.fd, { from: scanned, during });
  } finally {
    closeSync(out);
  }
}

function writeKept(out: number, kept: Copies["kept"]) {
  const pending: Buffer[] = [];
  let pendingBytes = 0;
  for (const { line } of kept.values()) {
    pending.push(line as Buffer, Buffer.from("\n"));
    pendingBytes = flushFull(out, pending, pendingBytes + (line as Buffer).length + 1);
  }
  writeFileSync(out, Buffer.concat(pending));
}

/** Writes to `out` and empties `pending` once its `bytes` reach a chunk; returns the bytes still pending. */
function flushFull(out: number, pending: Buffer[], bytes: number): number {
  if (bytes < STORE_READ_CHUNK) return bytes;
  writeFileSync(out, Buffer.concat(pending.splice(0)));
  return 0;
}

/** Adds to `out` what was appended to `fd` past `from` while it was being read and the temp file written (`during` is told first): after the kept lines, before the rename. Returns how many bytes that was. */
function writeLate(out: number, fd: number, { from, during }: { from: number; during: (stage: RewriteStage) => void; }): number {
  during("written");
  const late = settledTail(fd, from);
  writeFileSync(out, late);
  fsyncSync(out);
  return late.length;
}

/** Renames the temp file of `pass` over `path` (`during` is told), then appends to it what reached the old file past `consumed` before the rename. */
function swapIn(path: string, pass: Pass, { consumed, during }: { consumed: number; during: (stage: RewriteStage) => void; }) {
  pass.putInPlace();
  during("renamed");
  const after = settledTail(pass.fd, consumed);
  if (after.length > 0) appendFileSync(path, after);
}

/** The bytes of `fd` from `from` to its end NOW, once the last of them is a newline: a writer's line is read whole, never as the half a read caught mid-write. */
function settledTail(fd: number, from: number): Buffer {
  let tail = Buffer.alloc(0);
  for (let poll = 0; poll < TAIL_POLLS; poll += 1) {
    tail = bytesFrom(fd, from);
    if (endsMidLine(tail)) Atomics.wait(new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT)), 0, 0, TAIL_POLL_MS);
    else return tail;
  }
  throw new Error(`the store ends in a line with no newline (${tail.length} bytes after byte ${from}) that was not completed in ${TAIL_POLLS * TAIL_POLL_MS} ms`);
}

const endsMidLine = (bytes: Buffer) => bytes.length > 0 && bytes[bytes.length - 1] !== NEWLINE_BYTE;

function bytesFrom(fd: number, from: number) {
  const bytes = Buffer.alloc(fstatSync(fd).size - from);
  return bytes.subarray(0, bytes.length > 0 ? readSync(fd, bytes, 0, bytes.length, from) : 0);
}

/** Open, append, done: for a caller with one batch. */
export const appendEvents = (path: string, events: TraceEvent[]) => appendToStore(openStore(path), events);

/**
 * Add what an open store does not have, as ONE write. An event it already holds is left alone when the new copy is identical (a second call with the same events adds
 * nothing). A copy that DIFFERS supersedes it, and the superseded line does not stay on disk: the file is rewritten (`rewriteStore`) with each id once. A batch of only new ids is
 * a plain append that touches nothing already on disk. A correction is how a fix to the attribution of a turn reaches the turns stored before the fix: ids are stable, so without
 * it they would stay as first read.
 */
export function appendToStore(store: { path: string; events: TraceEvent[]; at: Map<string, number>; unparsed?: Set<string>; }, events: TraceEvent[]): { added: number; superseded: number; skipped: number; } {
  const changes = events.map((event) => ({ event, change: holdEvent(store, event) }));
  const fresh = changes.filter(({ change }) => change !== "skipped").map(({ event }) => event);
  const superseded = changes.filter(({ change }) => change === "superseded").length;
  if (fresh.length > 0) {
    const lines = fresh.map((event) => `${JSON.stringify(event)}\n`).join("");
    if (superseded > 0 && existsSync(store.path)) rewriteStore(store.path, { appended: lines });
    else {
      mkdirSync(dirname(store.path), { recursive: true });
      appendFileSync(store.path, lines);
    }
  }
  return { added: fresh.length - superseded, superseded, skipped: events.length - fresh.length };
}

/**
 * Puts `event` into the open `store` in memory and says what that did. An id `openStoreLight` read for its id only cannot be compared, so it is never superseded here: the hourly full run does that.
 * A new event is pushed on its own, never `push(...fresh)`: a cold run is tens of thousands of events, past the argument limit.
 */
function holdEvent(store: Parameters<typeof appendToStore>[0], event: TraceEvent): "added" | "superseded" | "skipped" {
  if (store.unparsed?.has(event.id)) return "skipped";
  const held = store.at.get(event.id);
  if (held === undefined) return addEvent(store, event);
  if (JSON.stringify(store.events[held]) === JSON.stringify(event)) return "skipped";
  store.events.splice(held, 1, event);
  return "superseded";
}

function addEvent({ at, events }: { at: Map<string, number>; events: TraceEvent[]; }, event: TraceEvent): "added" {
  at.set(event.id, events.length);
  events.push(event);
  return "added";
}

/**
 * The store, read ONCE: its events and where each id sits. A run that appends in several batches (the transcripts, then GitHub) shares one of these, so the
 * file is parsed once per run, not once per transcript (the shipped `appendEvents` re-parsed all of it on every call, about 20 GB of JSON for 1,247 transcripts).
 * @param read a parameter so a test can count the reads
 * @returns `at` is each id's index in `events`
 */
export function openStore(path: string, read: (path: string) => TraceEvent[] = readStore): { path: string; events: TraceEvent[]; at: Map<string, number>; } {
  const events = read(path);
  return { path, events, at: new Map(events.map((event, position) => [event.id, position])) };
}

/**
 * The events in a store file: the LAST copy of an id is the event, at the position of its last copy. The file holds one line per id (`appendToStore` replaces a superseded
 * copy), but a file written before that, or by a writer that only appends (`otel-receiver.ts`), can carry an id twice, and this is what reads it right.
 * A line that does not parse THROWS, as it did when the file was one string: a store with a damaged line is reported, never read around.
 * @param chunkBytes a parameter so a test can make a line span chunks
 */
export function readStore(path: string, chunkBytes: number = STORE_READ_CHUNK): TraceEvent[] {
  if (!existsSync(path)) return [];
  const last = new Map<string, TraceEvent>();
  eachLineOfFile(path, (line) => {
    if (line.length === 0) return;
    const event = JSON.parse(line.toString("utf8"));
    last.delete(event.id); // delete then set: a map keeps the position of the FIRST set, and the event sits at its last copy
    last.set(event.id, event);
  }, chunkBytes);
  return [...last.values()];
}

/**
 * The events about a subject: those of its rows, and of its pull requests (the ones that close the rows, and the one asked about when it IS a pull request).
 */
export function eventsForRow(events: TraceEvent[], { rows, prs }: { rows: number[]; prs: number[]; }): TraceEvent[] {
  const wantedRows = new Set(rows);
  const wantedPulls = new Set(prs);
  const about = (event: TraceEvent) => (event.row !== null && wantedRows.has(event.row)) || (event.pr !== null && event.repo === null && wantedPulls.has(event.pr))
    || [...(event.rows ?? []), ...(event.touchedRows ?? [])].some((row) => wantedRows.has(row)) || [...(event.prs ?? []), ...(event.touchedPrs ?? [])].some((pr) => wantedPulls.has(pr));
  return events.filter(about)
    .sort((a, b) => a.at - b.at || (a.seq ?? 0) - (b.seq ?? 0) || a.id.localeCompare(b.id));
}

// WHAT A WAKE DID (agent-org#487, Move 0 of a11ign/a11ign#4505): `outcome` and `runId` on a wake event. INFERRED, and `null` wherever the store cannot tell, never `no-op`.
//
// THE WINDOW is the wake's own span: from the second of the order to its last turn (the turns the store gives it by `wakeId`), a little over for a stamp rounded to the second. Not the gap to the
// next order: a seat is idle most of that gap, and an unattributed send from a person's shell would fall in it.
//
// THREE SOURCES, each named by what it can and cannot see. (1) The `gh` ledger's lines (`gh_call` events, keyed by the session id the wrapper writes, `plugins/github/wrapper/gh`): it keeps `argv[1] argv[2]` and
// the exit status, so `issue comment` is a write and `api graphql` is unknowable. (2) The turn's own command text (`touchedRows`, `touchedPrs`) and tool calls (`repoWrite`): a file edit or a
// `git push` is in no ledger. (3) The two `prompt:session` logs (a delivery to an idle seat, a delivery queued for a busy one): `prompt:session` is no `gh` call. ~20% of their senders are
// unknown (no herdr workspace), which can neither be `escalated` nor ruled out, so a window such an unnamed send falls in is `null`.
//
// A GAP IN THE LEDGER READS AS A QUIET SESSION, and it is the way this goes wrong. The ledger keeps 2 MiB and `.hourly` counts what a trim dropped; a trim that outran the ingest leaves the
// store short (measured: 10-09T19 to 10-10T06 held 0 to 22% of the calls the rollup counted, by hour). Two screens, neither proof of a whole ledger: `countedHours` (an hour the count shows the store short of, or has no
// count for) and the turn's own `gh` commands set against the ledger (a window whose text issued `gh` and whose ledger holds no call of the session). Measured against the transcripts'
// command text on 2026-10-10: the first alone let 4 of 130 told `no-op`s through, every one of them a window of the second kind. A window outside the screens can show a write and can never
// show its absence beyond them.
const MS_PER_SECOND = 1000;
const HOUR_CHARS = "2026-10-08T13".length;
/** A message is stamped when it ENDS and a ledger line to the second, so a call of the last turn can sit a moment past it. */
const WINDOW_SLACK_MS = 2 * MS_PER_SECOND;
/** A window no later order has closed is final this long after its last turn. */
export const OUTCOME_QUIET_MS = 15 * 60_000;

const LEDGER_WRITES = new Set(["issue", "pr"].flatMap((noun) => [...GH_WRITE_VERBS, "create"].map((verb) => `${noun} ${verb}`)));
/** Calls known to change nothing. `api ...` is NOT here: `gh api <path> -f x=y` is a write and the ledger keeps two words. `auth git-credential` is what `git fetch` and `git push` ask; the push is `repoWrite`'s. */
const LEDGER_READS = new Set(["issue view", "issue list", "issue status", "pr view", "pr list", "pr status", "pr checks", "pr diff", "run view", "run list", "run watch", "repo view",
  "search issues", "search prs", "label list", "release list", "release view", "auth status", "auth git-credential"]);

type Send = { from: string | null; at: number };

const SENT_BY = /^Sent to you by `([^`]+)`/;
const SENT_BY_UNKNOWN = /^Sent to you by a caller/;

/**
 * The `prompt:session` sends of the two logs (`prompt-session-direct`, `prompt-session-handoffs`): `from` the sender's session name, or `null` for a caller `prompt:session` could not name. A line of
 * the gate's own (an interruption notice) is no send, and a send to the sender's own session is not an escalation.
 * @param texts the contents of the log files
 */
export function sendsOfLogs(texts: string[]): Send[] {
  return texts.flatMap((text) => text.split("\n")).flatMap(sendsOfLine);
}

function sendsOfLine(line: string): Send[] {
  const parsed = attempt(() => JSON.parse(line));
  if (!parsed.ok || typeof parsed.value?.session !== "string") return [];
  const record = parsed.value;
  const { from, at } = senderOf(record);
  return from !== undefined && typeof at === "number" && from !== record.session ? [{ from, at }] : [];
}

/** Who sent a logged `record` and when, from either log's shape; `from` is `undefined` for a line that is no send. */
function senderOf(record: any): { from: string | null | undefined; at: unknown; } {
  if ("sender" in record) return { from: typeof record.sender === "string" && record.sender !== "" ? record.sender : null, at: record.sentAt };
  if (typeof record.prompt !== "string") return { from: undefined, at: undefined };
  return { from: SENT_BY.exec(record.prompt)?.[1] ?? (SENT_BY_UNKNOWN.test(record.prompt) ? null : undefined), at: record.queuedAt };
}

/** The UTC hour of a time, as the ledger's rollup writes it (`2026-10-08T13`). */
export const hourOf = (ms: number) => new Date(ms).toISOString().slice(0, HOUR_CHARS);
const MS_PER_HOUR_OF = 60 * 60 * 1000;

/**
 * The hours the ledger's own count does NOT show the store short of, per ACCOUNT: for each account with a call in the hour, in the store or in the ledger, the ledger has a count for it (the
 * lines still in the file plus `.hourly`, what a trim dropped) and the store holds at least that many. That can prove a shortfall and cannot prove completeness: an hour the store has an
 * account's calls in and the ledger has no count for is short of proof (the file was trimmed before the rollup existed: a small ledger's three lines had vouched for an hour of 696 calls
 * of two other accounts), and a gap INSIDE an hour whose count is met by a surplus elsewhere in it is not seen (measured, 2026-10-09T04: 3,997 stored against 2,315 counted, one ten-minute
 * bucket holding 119 calls against some 900 in the others). `wakeOutcomes` sets the turn's own `gh` commands against the ledger for that.
 * @param ledgerCalls calls per `<hour>\t<account>`, from the ledger files and their rollups
 */
export function countedHours({ ledgerCalls, events }: { ledgerCalls: Map<string, number>; events: TraceEvent[]; }): Set<string> {
  const stored = callsPerHourAndAccount(events);
  const hours = new Set([...ledgerCalls.keys(), ...stored.keys()].map((key) => key.split("\t")[0]));
  const short = new Set([...stored].filter(([key, calls]) => calls > 0 && !ledgerCalls.has(key)).map(([key]) => key.split("\t")[0]));
  for (const [key, calls] of ledgerCalls) if ((stored.get(key) ?? 0) < calls) short.add(key.split("\t")[0]);
  return new Set([...hours].filter((hour) => !short.has(hour)));
}

function callsPerHourAndAccount(events: TraceEvent[]): Map<string, number> {
  const calls: Map<string, number> = new Map();
  const nameOfHour = rememberedHourNames();
  for (const event of events) {
    if (event.kind === "gh_call") addCall(calls, `${nameOfHour(event.at)}\t${event.account}`);
  }
  return calls;
}

const addCall = (calls: Map<string, number>, key: string) => calls.set(key, (calls.get(key) ?? 0) + 1);

/** `hourOf`, computed once per distinct hour and not once per call: four million calls made it 22 s of every ingest run (A11-514). */
function rememberedHourNames(): (ms: number) => string {
  const hourNames: Map<number, string> = new Map();
  return (ms) => {
    const bucket = Math.floor(ms / MS_PER_HOUR_OF);
    let hour = hourNames.get(bucket);
    if (hour === undefined) hourNames.set(bucket, (hour = hourOf(ms)));
    return hour;
  };
}

const pushTo = (map: Map<string, TraceEvent[]>, key: string, event: TraceEvent) => {
  const held = map.get(key);
  if (held) held.push(event);
  else map.set(key, [event]);
};

/**
 * The wake events whose `outcome` or `runId` is to change, as corrected copies for `appendToStore`. A wake with a told outcome is left; one that is `null` is asked again (the ledger may be whole
 * by now); one whose window is still open and has not written is left ABSENT, so each wake is rewritten once, when it settles. `wrote` is final at once: a later turn cannot undo it.
 * @param sends see {@link sendsOfLogs}
 * @param readable whether the ledger is whole for the whole of `[from, to]` (see {@link countedHours})
 */
export function wakeOutcomes({ events, sends, readable, now }: { events: TraceEvent[]; sends: Send[]; readable: (from: number, to: number) => boolean; now: number; }): TraceEvent[] {
  const turnsOfWake: Map<string, TraceEvent[]> = new Map();
  const callsOf: Map<string, TraceEvent[]> = new Map();
  const wakesOf: Map<string, TraceEvent[]> = new Map();
  for (const event of events) {
    if (event.kind === "turn" && event.wakeId) pushTo(turnsOfWake, event.wakeId, event);
    else if (event.kind === "gh_call" && event.sessionId) pushTo(callsOf, event.sessionId, event);
    else if (event.kind === "wake") pushTo(wakesOf, event.session, event);
  }
  const corrected: TraceEvent[] = [];
  for (const wakes of wakesOf.values()) {
    wakes.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    for (const [index, wake] of wakes.entries()) {
      const copy = correctedWake(wake, wakes[index + 1], { turnsOfWake, callsOf, sends, readable, now });
      if (copy !== null) corrected.push(copy);
    }
  }
  return corrected;
}

/** What `wakeOutcomes` reads to rule on one wake. */
type Evidence = { turnsOfWake: Map<string, TraceEvent[]>; callsOf: Map<string, TraceEvent[]>; sends: Send[]; readable: (from: number, to: number) => boolean; now: number; };

/** The corrected copy of `wake`, whose session's next wake is `next`, or `null` when `evidence` changes nothing yet. */
function correctedWake(wake: TraceEvent, next: TraceEvent | undefined, evidence: Evidence): TraceEvent | null {
  const turns = untoldTurns(wake, evidence.turnsOfWake);
  if (turns === null) return null;
  const outcome = outcomeOfWake({ wake, next, turns }, evidence);
  if (outcome === undefined) return null;
  const runId = turns[0].transcript ?? null;
  return wake.outcome !== outcome || wake.runId !== runId ? { ...wake, outcome, runId } : null;
}

/** The turns of `wake` in time order, or `null` when its outcome is told or `turnsOfWake` holds none for it. */
function untoldTurns(wake: TraceEvent, turnsOfWake: Map<string, TraceEvent[]>): TraceEvent[] | null {
  const turns = turnsOfWake.get(wake.id);
  if (typeof wake.outcome === "string" || !turns?.length) return null;
  return turns.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

function outcomeOfWake({ wake, next, turns }: { wake: TraceEvent; next: TraceEvent | undefined; turns: TraceEvent[]; }, { callsOf, sends, readable, now }: Evidence): WakeOutcome | null | undefined {
  const lastTurnAt = turns[turns.length - 1].at;
  const from = Math.floor(wake.at / MS_PER_SECOND) * MS_PER_SECOND;
  const to = Math.min(lastTurnAt + WINDOW_SLACK_MS, next?.at ?? Number.POSITIVE_INFINITY);
  const calls = callsWithin(turns, callsOf, { from, to });
  if (calls.some(isLedgerWrite) || turns.some(changedSomething)) return "wrote";
  if (next === undefined && now - lastTurnAt < OUTCOME_QUIET_MS) return undefined;
  if (!readable(from, to) || isUnaccounted(turns, calls)) return null;
  return unwrittenOutcome(wake.session, sends.filter((send) => send.at >= from && send.at <= to));
}

function callsWithin(turns: TraceEvent[], callsOf: Map<string, TraceEvent[]>, { from, to }: { from: number; to: number; }): TraceEvent[] {
  const transcripts = [...new Set(turns.map((turn) => turn.transcript))];
  return transcripts.flatMap((id) => (id ? callsOf.get(id) ?? [] : [])).filter((call) => call.at >= from && call.at <= to);
}

const isLedgerWrite = (call: TraceEvent) => LEDGER_WRITES.has(call.command ?? "") && call.exit === 0;

const changedSomething = (turn: TraceEvent) => (turn.touchedRows?.length ?? 0) + (turn.touchedPrs?.length ?? 0) > 0 || turn.repoWrite === true;

/** Whether `turns` or their ledger `calls` leave room for a write nobody saw. */
function isUnaccounted(turns: TraceEvent[], calls: TraceEvent[]): boolean {
  const issued = turns.reduce((sum, turn) => sum + (turn.ghCommands ?? 0), 0);
  return turns.some((turn) => turn.repoWrite === undefined || turn.ghCommands === undefined || !turn.transcript)
    || (issued > 0 && calls.length === 0) || calls.some((call) => !LEDGER_READS.has(call.command ?? "") && !isLedgerWrite(call));
}

/** The outcome of a wake of `session` that wrote nothing, from what was `sent` in its window. */
function unwrittenOutcome(session: string, sent: Send[]): WakeOutcome | null {
  if (sent.some((send) => send.from === session)) return "escalated";
  return sent.some((send) => send.from === null) ? null : "no-op";
}

export type OutcomeRow = { cause: string; wakes: number; wrote: number; noOp: number; escalated: number; null: number; unsettled: number };

/** The split of the wakes in `[from, to)` by cause. An outcome that is `null` or ABSENT counts as `null`: both are "not told", which is the line a reader must not mistake for `no-op`; `unsettled` is the absent ones, a part of `null`. */
export function outcomeSplit({ events, window }: { events: TraceEvent[]; window: { from: number; to: number; }; }): { window: { from: number; to: number; }; total: OutcomeRow; byCause: OutcomeRow[]; } {
  const total = emptyOutcomeRow("all causes");
  const byCause: Map<string, OutcomeRow> = new Map();
  for (const event of events) {
    if (event.kind !== "wake" || event.at < window.from || event.at >= window.to) continue;
    countOutcome(event, [causeRowOf(byCause, event.cause ?? "(no cause)"), total]);
  }
  return { window, total, byCause: [...byCause.values()].sort((a, b) => b.wakes - a.wakes || a.cause.localeCompare(b.cause)) };
}

const emptyOutcomeRow = (cause: string): OutcomeRow => ({ cause, wakes: 0, wrote: 0, noOp: 0, escalated: 0, null: 0, unsettled: 0 });

function causeRowOf(byCause: Map<string, OutcomeRow>, cause: string): OutcomeRow {
  const row = byCause.get(cause) ?? emptyOutcomeRow(cause);
  byCause.set(cause, row);
  return row;
}

function countOutcome(wake: TraceEvent, rows: OutcomeRow[]) {
  const field = wake.outcome === "wrote" ? "wrote" : wake.outcome === "no-op" ? "noOp" : wake.outcome === "escalated" ? "escalated" : "null";
  for (const into of rows) {
    into.wakes += 1;
    into[field] += 1;
  }
  if (wake.outcome === undefined) for (const into of rows) into.unsettled += 1;
}
