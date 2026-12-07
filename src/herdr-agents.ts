// @ts-check
// HERDR'S OWN WORKSPACE LISTING, SHARED -- moved out of `wake.ts` for #2747.
//
// `readAgents` and `listingIsComplete` (the reviewer teardown's own "is this listing the whole org" check, #2465)
// used to live only in `wake.ts`. #2747 needs the SAME read from `claim-stall.ts`, which is a LEAF (`node:*`, the
// git-env scrubber and `claim-labels.ts` only, so `work-gate.ts` -- which runs before any `pnpm install` -- and
// `wake.ts` can both import it without one importing the other). `wake.ts` is not importable from a leaf: it
// already imports `claim-stall.ts` (line 76 there), and a leaf that imported its own importer would be a cycle.
// So this file is the shared home instead: `node:*`, the pure `derived-name.ts` (itself `node:*` only) and, for the async forms (A11-379), `plugins/real-seams.ts` (which reaches `node:*` and two leaf modules, `private-tmp.ts` and
// `ticket-mode/outside-client.ts`), and `ticket-mode/outside-client.ts` itself, which counts a synchronous herdr call and names the exit it is classed by (A11-436), only, importable from both.
//
// THE CALLS THAT OPEN A WORKSPACE, START AN AGENT IN IT AND CLOSE IT LIVE HERE TOO (`openPane`, `agentStartArgs`, `closedNote`, with the
// `herdrReason` they quote a failure through), moved out of `wake.ts` unchanged so that ticket mode (`src/ticket-mode/`) runs the same
// spelling. Every call here takes a `session`, and every one defaults to {@link ORG_SESSION}, so the org's callers pass nothing and are
// unchanged; ticket mode passes its own, and its workers never appear in the org's listing.
//
// NOT in `./lib/`: that directory is #2658's (ADR 0040) fixed set of byte-identical copies of files from OTHER
// packages, pinned exactly by `agent-org-outward-edges.test.ts`'s "#2658: the seven copies ... no other file sits
// in lib/" -- a directory listing it reads literally. This file is native to `agent-org` (code moved within the
// package, not copied in from outside it), so it sits beside `claim-labels.ts` and `project-vocabulary.ts` instead.
import { execFileSync } from "node:child_process";
import { HERDR_AGENT_RULE, derivedName } from "./derived-name.ts";
import type { ExecResult } from "./plugins/manifest.ts";
import { realExecAsync } from "./plugins/real-seams.ts";
import { countProgram, type ProgramExit } from "./ticket-mode/outside-client.ts";
import { privateTmpEnv, TMPDIR_ENV } from "./session-tmp.ts";

/** The herdr session the org runs in, and the default of every call in this file. */
export const ORG_SESSION = "org";

/** Which herdr session a call is made in. Absent means {@link ORG_SESSION}. */
export type SessionOption = { session?: string };

/** The options of {@link openPane}: the session, and the base the pane's private `TMPDIR` is made under (`session-tmp.ts`), when the caller gives its panes one. */
export type PaneOption = SessionOption & { tmpBase?: string };

/** The answers an ENDED seat gives a probe: the seat or its pane is gone, which every caller reads as `unknown` / `false` / gone. */
const GONE_CODES = ["agent_not_found", "pane_not_found"];

/** @param {string[]} args */
const defaultRun = (args: string[]) => herdrRun(args);

/**
 * Runs one `herdr` probe. The child's stderr is captured, not inherited: a probe of an ended seat is refused with {@link GONE_CODES} once per
 * probe per tick, and that expected answer must not reach the tick's journal (agent-org#1487). The captured stderr rides on the thrown error
 * (`err.stderr`) for the callers that read it; any other refusal is still written to this process's stderr, so it stays in the journal.
 *
 * @param {string[]} args
 * @param {number} [timeout]
 */
export function herdrRun(args: string[], timeout: number = 30_000): string {
  try {
    const stdout = execFileSync("herdr", args, { encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"] });
    countProgram("herdr", { status: 0, stderr: "" });
    return stdout;
  } catch (err) {
    const failed = (err ?? {}) as { stderr?: unknown; status?: unknown; code?: unknown };
    const stderr = String(failed.stderr ?? "");
    // The exit the one rule classes the failure by (A11-436): a herdr cut at its bound or that could not start has no status, and its reason is its code (`ETIMEDOUT`, `ENOENT`).
    const exit: ProgramExit = { status: typeof failed.status === "number" ? failed.status : null, stderr: stderr || String(failed.code ?? "") };
    countProgram("herdr", exit);
    if (stderr && !GONE_CODES.some((code) => stderr.includes(code))) process.stderr.write(stderr);
    throw typeof err === "object" && err !== null ? Object.assign(err, { exit }) : err;
  }
}

/** The default of the async reads, the way {@link defaultRun} is the default of the synchronous ones. */
const defaultRunAsync = (args: string[]) => herdrRunAsync(args);

/**
 * {@link herdrRun} without holding the loop (A11-379): the same program, bound and stderr rule, run through `realExecAsync` so the event loop goes on while herdr answers. It resolves stdout. A non-zero exit, a
 * timeout or a herdr that cannot start rejects with {@link herdrAnswer}'s error. It is made once and counted by `realExecAsync`, outside the board's client: the pool's own herdr calls go through that client
 * (`ticket-mode/pool-herdr.ts`).
 */
export async function herdrRunAsync(args: string[], timeout: number = 30_000): Promise<string> {
  return herdrAnswer(args, await realExecAsync("herdr", args, { timeoutMs: timeout }));
}

/**
 * herdr's stdout when `answer` succeeded; else it throws {@link programFailure}'s error carrying the `exit` the one rule classes it by (`failureKindOf`, A11-436: a herdr cut at its bound is transient, a refusal
 * is herdr answering), and, when `echo` is on, writes a refusal's stderr to this process's stderr unless it holds a {@link GONE_CODES} code. `agent start`'s busy-pane retry turns the echo off: each refusal
 * it waits through is expected.
 */
export function herdrAnswer(args: readonly string[], answer: ExecResult, { echo = true }: { echo?: boolean } = {}): string {
  if (answer.status === 0) return answer.stdout;
  const failure = Object.assign(programFailure("herdr", args, answer), { exit: { status: answer.status, stderr: answer.stderr } satisfies ProgramExit });
  const stderr = failure.stderr ?? "";
  if (echo && stderr && !GONE_CODES.some((code) => stderr.includes(code))) process.stderr.write(stderr);
  throw failure;
}

/**
 * The error a program that did not succeed is rejected with, in the shape `execFileSync` throws it. A non-zero exit, or an end by a signal, is `Command failed: <argv>` and then the child's stderr, with `status`, `stdout`
 * and `stderr` on the error. A program that could not start, or was cut at its bound, has the reason ALONE as its message (`spawn herdr ETIMEDOUT`) and no `stderr` property, as the synchronous form's error has none:
 * the callers that quote a reason (`herdrReason`, `firstLine`, the door's `err.stderr ?? err.message`) then quote the reason and not the argv. PURE.
 */
export function programFailure(file: string, args: readonly string[], answer: ExecResult): Error & { status: number | null; stdout: string; stderr?: string; } {
  if (answer.spawnError !== undefined) return Object.assign(new Error(answer.spawnError), { status: answer.status, stdout: answer.stdout });
  return Object.assign(new Error(`Command failed: ${file} ${args.join(" ")}\n${answer.stderr}`), { status: answer.status, stdout: answer.stdout, stderr: answer.stderr });
}

/** Where the paneless line goes by default: the stderr the gate's own `GATE:` lines go to. */
const defaultSay = (line: string) => process.stderr.write(`${line}\n`);

/** agent-org#1413: the labels last said through each sink. `readAgents` runs many times in one tick, so the line is said once per change in the set, not per read. */
const panelessSaid = new WeakMap<(line: string) => void, string>();

/**
 * Every workspace herdr knows, as `{ label, status }`, or `null` when herdr could not be asked.
 *
 * `null` and `[]` are different answers and must stay different: `[]` is "herdr answered, and the org has
 * no workspaces", which is a real and reportable state; `null` is "herdr did not answer", which must never
 * read as an empty org -- that would report every order as undeliverable and, worse, read as quiet.
 *
 * CONFIRMED LIVE (2026-09-28, #2747's Open-check): `herdr --session org workspace list` answers
 * `{"result":{"workspaces":[{"label":"worker-2747","agent_status":"working",...}, ...]}}`, one entry per open
 * workspace -- a CLOSED workspace's label is simply absent from the array, not present with a "closed" status.
 *
 * An entry whose pane herdr no longer has is still LISTED (it stays in this array, in status `unknown`), marked `paneless: true` -- see
 * {@link markPaneless}. Presence decides "a seat exists", so dropping it here would read a live seat as absent and start a second one.
 *
 * @param {(args: string[]) => string} [run]
 * @param {{session?: string, say?: (line: string) => void}} [options] `say` takes the one line {@link sayPaneless} writes; the default is stderr.
 * @returns {{label: string, status: string, workspace?: string, paneless?: boolean}[] | null}
 */
export function readAgents(run: (args: string[]) => string = defaultRun, { session = ORG_SESSION, say = defaultSay }: SessionOption & { say?: (line: string) => void; } = {}): ListedAgent[] | null {
  let raw;
  try {
    raw = run(listArgs(session));
  } catch {
    return null;
  }
  const listing = parseListing(raw);
  if (listing === null) return null;
  const { agents, panes } = listing;
  if (agents.some((a) => a.status === "unknown")) markPaneless(agents, panes, run, session);
  sayPaneless(agents.filter((a) => a.paneless === true), say);
  return agents;
}

/**
 * {@link readAgents} without holding the loop (A11-379): the same answers (`null` and `[]` kept distinct, `paneless` marked, the paneless line said once per change), over an async runner.
 * The parsing and the marking rule are the synchronous form's own; only the awaited calls are written twice. The pane reads go one after another, as they do there.
 */
export async function readAgentsAsync(run: (args: string[]) => Promise<string> = defaultRunAsync, { session = ORG_SESSION, say = defaultSay }: SessionOption & { say?: (line: string) => void; } = {}): Promise<ListedAgent[] | null> {
  let raw;
  try {
    raw = await run(listArgs(session));
  } catch {
    return null;
  }
  const listing = parseListing(raw);
  if (listing === null) return null;
  const { agents, panes } = listing;
  if (agents.some((a) => a.status === "unknown")) await markPanelessAsync(agents, panes, run, session);
  sayPaneless(agents.filter((a) => a.paneless === true), say);
  return agents;
}

/** The arguments of the one listing call. */
const listArgs = (session: string) => ["--session", session, "workspace", "list"];

/** Herdr's `workspace list` answer as the agents it lists and each one's root pane, or `null` when it is not a listing. PURE. */
function parseListing(raw: string): { agents: ListedAgent[]; panes: Map<string, string> } | null {
  try {
    const workspaces = JSON.parse(raw)?.result?.workspaces;
    if (!Array.isArray(workspaces)) return null;
    const agents = workspaces.map((w) => ({ label: String(w.label ?? ""), status: String(w.agent_status ?? "unknown"), ...(typeof w?.workspace_id === "string" ? { workspace: w.workspace_id } : {}) }));
    const panes = new Map(workspaces.flatMap((w): [string, string][] => (typeof w?.workspace_id === "string" ? [[String(w.label ?? ""), rootPaneOf(w.workspace_id)]] : [])));
    return { agents, panes };
  } catch {
    return null;
  }
}

/**
 * One listed agent as {@link readAgents} reports it. `workspace` is the id herdr gives the workspace, when it gives one (A11-240: a run caught starting by a restart has none on record, and is found by its label).
 * `paneless` is set only when herdr has shown its pane gone (agent-org#1413).
 */
export type ListedAgent = { label: string; status: string; workspace?: string; paneless?: boolean; };

/**
 * agent-org#1413, Change 2: THE ONE LINE SAYING WHAT WAS TREATED AS ENDED. `say` gets `treated N listed agents with no pane as ended: <labels>` when the set of paneless
 * labels differs from the set last said through that sink, and nothing when it is the same. An empty set clears the memory, so a set that comes back is said again.
 * A run is a process, so this says the line once per run that finds the set (and once per change within one), and a later run says it again: nothing is kept between runs.
 */
function sayPaneless(paneless: ListedAgent[], say: (line: string) => void): void {
  if (paneless.length === 0) { panelessSaid.delete(say); return; }
  const labels = paneless.map((a) => a.label).sort().join(", "); // sorted: the same set in another listing order is the same set
  if (panelessSaid.get(say) === labels) return;
  panelessSaid.set(say, labels);
  say(`treated ${paneless.length} listed agents with no pane as ended: ${labels}`);
}

/**
 * A workspace's root pane, by herdr's own naming: every agent's pane is `<workspace>:p1` (measured live 2026-10-15 for all 17 listed agents, and
 * `openPane` takes the root pane from `workspace create`). A pane named this way that herdr does not have is then `pane_not_found` and marks nothing
 * else, so a convention that ever failed would leave an agent unmarked, never ended.
 */
export function rootPaneOf(workspace: string): string {
  return `${workspace}:p1`;
}

/**
 * agent-org#1413: A LISTED AGENT WHOSE PANE HERDR NO LONGER HAS IS ENDED, NOT LIVE. Its workspace stays in `workspace list` with status `unknown`, so
 * the status alone cannot tell it from a seat still starting; what can is its pane. `herdr pane read <pane>` answers `pane_not_found` for a pane that is
 * gone (measured live 2026-10-15 on `worker-agent-org-1325`, whose pane `w4KZ:p1` is still in `pane list`, so `pane list` cannot say so; `pane read` can).
 *
 * ONLY `pane_not_found` MARKS. Every other failure -- herdr not answering, a timeout, an answer that is not JSON -- is UNKNOWN, which is never read as ended:
 * a pane that cannot be read now may be one the org still needs. Only an `unknown` status is looked at, so a working or idle seat costs no call.
 */
function markPaneless(agents: ListedAgent[], panes: Map<string, string>, run: (args: string[]) => string, session: string): void {
  for (const agent of agents) {
    const pane = panes.get(agent.label);
    if (agent.status === "unknown" && pane !== undefined && paneNotFound(run, pane, session)) agent.paneless = true;
  }
}

/** {@link markPaneless} over an async runner: the same agents, the same rule, one read at a time. */
async function markPanelessAsync(agents: ListedAgent[], panes: Map<string, string>, run: (args: string[]) => Promise<string>, session: string): Promise<void> {
  for (const agent of agents) {
    const pane = panes.get(agent.label);
    if (agent.status === "unknown" && pane !== undefined && await paneNotFoundAsync(run, pane, session)) agent.paneless = true;
  }
}

/** The arguments of the one pane read that tells a pane is gone. */
const paneReadArgs = (pane: string, session: string) => ["--session", session, "pane", "read", pane, "--source", "visible"];

/** Whether `herdr pane read` says the pane does not exist. Anything else (readable, or herdr failing for another reason) is `false`. */
function paneNotFound(run: (args: string[]) => string, pane: string, session: string): boolean {
  try {
    run(paneReadArgs(pane, session));
    return false;
  } catch (err) {
    return refusesPane(err);
  }
}

/** {@link paneNotFound} over an async runner. */
async function paneNotFoundAsync(run: (args: string[]) => Promise<string>, pane: string, session: string): Promise<boolean> {
  try {
    await run(paneReadArgs(pane, session));
    return false;
  } catch (err) {
    return refusesPane(err);
  }
}

/** Whether a failed `pane read` named `pane_not_found` in its stderr, stdout or message. */
const refusesPane = (err: unknown): boolean => `${(err as any)?.stderr ?? ""}${(err as any)?.stdout ?? ""}${(err as any)?.message ?? ""}`.includes("pane_not_found");

/**
 * Each listed agent's CLAUDE SESSION ID by name (`herdr agent list`: `name`, and `agent_session.value`, which is a new id after a restart), or `null`
 * when herdr could not be asked. A name that carries no id is absent from the map: an unknown id is never read as a changed one (#458).
 * @param {(args: string[]) => string} [run]
 * @returns {Map<string, string> | null}
 */
export function readAgentSessions(run: (args: string[]) => string = defaultRun, { session = ORG_SESSION }: SessionOption = {}): Map<string, string> | null {
  try {
    const agents = JSON.parse(run(["--session", session, "agent", "list"]))?.result?.agents;
    if (!Array.isArray(agents)) return null;
    return new Map(agents.filter((a) => a?.name && a?.agent_session?.value).map((a) => [String(a.name), String(a.agent_session.value)]));
  } catch {
    return null;
  }
}

/** The two panes that are always running. A listing that shows neither of them is not a listing of the org. */
const STANDING_PANES = Object.freeze(["ceo", "orchestrator"]);

/**
 * IS THIS LISTING THE WHOLE ORG, as far as a listing can say so: it shows every standing pane. This is the test
 * that separates "herdr gave a complete list and this instance is not in it" from a partial list, which reads
 * EVERY instance as absent -- the standing panes included. A listing missing `ceo` or `orchestrator` is missing
 * things that exist, so what else it lacks is unproven. WHAT IT DOES NOT PROVE: a listing that dropped only some
 * workspaces and happened to keep both panes -- which is why one complete listing finding a label absent is never
 * enough on its own (each caller times its own confirmation window; see `wake.ts`'s reviewer teardown and
 * `claim-stall.ts`'s `goneReading` for the two that do).
 * @param {{label: string}[]} agents
 */
export function listingIsComplete(agents: { label: string; }[]) {
  return STANDING_PANES.every((pane) => agents.some((a) => a.label === pane));
}

/**
 * THE PERSISTENT SEATS THAT ARE NOT RUNNING: those no workspace in herdr's listing carries the label of. PRESENT MEANS LISTED, IN
 * ANY STATUS (`working`, `blocked`, `unknown`, `idle`), because a second start would be two seats with one name, and a status says
 * what a seat is doing and not whether it exists. A role that is not persistent is never named: a `worker-<n>` that is not up or a
 * `reviewer-<n>` is absent by design and is started for a cause, not for a roster line.
 *
 * `agents` is `readAgents`'s answer and must be a COMPLETE listing: a caller holding `null` or a partial list has no right to call
 * this (a partial list reads every seat as absent), which is why the start step checks {@link listingIsComplete} first.
 *
 * @param {readonly string[]} seats the persistent roster names
 * @param {readonly { label: string, status?: string }[]} agents `readAgents`'s answer: the labels decide, the status is carried and ignored
 * @returns {string[]}
 */
export function absentSeats(seats: readonly string[], agents: readonly { label: string; status?: string; }[]): string[] {
  const listed = new Set(agents.map((a) => a.label));
  return seats.filter((seat) => !listed.has(seat));
}

/** How much of a thrown thing's first line a refusal quotes -- enough to name the failure, not a stack. */
export const REFUSAL_EXCERPT = 120;

/** herdr 0.9.3's rule for an agent's name (measured 2026-10-25, `invalid_agent_name ... (1-32 characters)`): a lowercase letter, then up to 31 lowercase letters, digits, `-` or `_`. */
export const HERDR_AGENT_NAME = /^[a-z][a-z0-9_-]{0,31}$/;

/**
 * THE ONE `agent start` the tick has: an agent of `kind` named `name` in an existing pane, everything after herdr's `--` reaching the agent.
 * A persistent seat's start ({@link startSeat}) and a spawned engineer's ({@link spawnInvocation}) both go through it, so there is one spelling to
 * keep right and `wake-reviewer-instance.test.ts` (2b) still counts one. It lives here, beside the listing, so a caller outside the tick (ticket mode)
 * starts an agent with the same spelling, in its own `session`.
 */
export function agentStartArgs(name: string, kind: string, pane: string, agentTail: string[], { session = ORG_SESSION }: SessionOption = {}): string[] {
  return ["--session", session, "agent", "start", herdrAgentName(name), "--kind", kind, "--pane", pane, "--", ...agentTail];
}

/**
 * THE ONE FUNCTION THAT MAKES A HERDR AGENT NAME (A11-241). A workspace's LABEL is not limited by herdr and stays the full, human name (`reviewer-announcement-emulator-11`); an agent's NAME is limited to
 * {@link HERDR_AGENT_NAME}, and every `herdr agent <verb> <name>` call addresses the agent by it, so every one of them passes the label through here. PURE and deterministic.
 *
 * A name herdr already accepts comes back unchanged, so no running agent changes name. Anything else is lowercased and its other characters made `-` (and prefixed `x-` if it does not start with a letter). If that is
 * still over 32 characters it becomes `<head><tail>-<hash>`: the head of the name (so the `reviewer-` / `worker-` / `t-` prefix a reader sorts by survives), a trailing `-<number>` when it is short enough to keep,
 * and 8 hex characters (32 bits) of SHA-256 of the ORIGINAL name, so two long names that share a prefix and a number still get two agents. The cleaning is `derivedName`'s (A11-259), shared with the reviewer key.
 */
export function herdrAgentName(full: string): string {
  return derivedName(full, HERDR_AGENT_RULE);
}

/**
 * A new workspace for `label`, and the pane to start an agent in -- or a refusal.
 *
 * MEASURED AGAINST THE LIVE ORG, 2026-09-23: `herdr --session org workspace create --label X --no-focus`
 * answers with `result.root_pane.pane_id` and `result.workspace.workspace_id`, and `workspace close <id>`
 * answers `{"type":"ok"}`.
 *
 * THE PANE STARTS IN A NAMED DIRECTORY WHEN THE CALLER HAS ONE (#2405, #2401). Without `--cwd` herdr's default is
 * the PRIMARY checkout, which is the one directory `launchGate` (#1352) refuses
 * every policy script from -- so a spawned engineer began in the place it was forbidden to work, and its order
 * then named a directory that usually did not exist. The spawner has claimed the row by now (`spawnWorker`), so
 * the worktree exists and the agent's cwd is its unit of work; it never touches the primary and never borrows a
 * peer's tree. A REVIEWER passes its verified checkout (#2401: its whole task is one pull request's tree, prepared before the
 * pane opens). A `cwd` of `undefined` is the old default, kept for a caller that has claimed nothing.
 *
 * `--no-focus` because a tick must not steal the display from whoever is watching it.
 *
 * `--env` IS HOW THE SPAWN DECIDES WHO IT ACTS AS (#2323). herdr's server starts the pane's shell, so the
 * ticking process's own environment never reaches it -- measured 2026-09-24: `workspace create --env
 * GH_CONFIG_DIR=...` and `echo $GH_CONFIG_DIR` in that pane answers the value. See {@link spawnEnvironment}.
 *
 *
 *
 *
 * A11-303: EVERY PANE THE BOARD OPENS HAS A PRIVATE `TMPDIR`. Given `tmpBase`, the pane's directory `<tmpBase>/run-t-<label>` is made here and named in the pane's environment, unless `env` already names one (a ticket's run carries the
 * one `runEnvOf` built, made before this). Reviewers had none, and every acceptance and mutation run of theirs wrote into the shared `/tmp`. A directory that cannot be made opens the pane without a `TMPDIR`, said on stderr.
 *
 * @param [cwd] the directory the pane's shell starts in
 */
export function openPane(run: (args: string[]) => string, label: string, env: Record<string, string>, cwd?: string, { session = ORG_SESSION, tmpBase }: PaneOption = {}): { pane: string; workspace: string; } | { refusal: string; } {
  const create = paneCreateArgs(label, env, cwd, { session, tmpBase });
  let created;
  try {
    created = JSON.parse(run(create));
  } catch (err) {
    return paneRefusal(label, err);
  }
  const opened = openedPane(created, label);
  if (!("refusal" in opened)) return opened;
  return { refusal: `${opened.refusal}${opened.workspace === undefined ? "" : closedNote(run, opened.workspace, { session })}` };
}

/** {@link openPane} without holding the loop (A11-379): the same call, the same answers, over an async runner. */
export async function openPaneAsync(run: (args: string[]) => Promise<string>, label: string, env: Record<string, string>, cwd?: string, { session = ORG_SESSION, tmpBase }: PaneOption = {}): Promise<{ pane: string; workspace: string; } | { refusal: string; cause?: unknown; }> {
  const create = paneCreateArgs(label, env, cwd, { session, tmpBase });
  let created;
  try {
    created = JSON.parse(await run(create));
  } catch (err) {
    return paneRefusal(label, err);
  }
  const opened = openedPane(created, label);
  if (!("refusal" in opened)) return opened;
  return { refusal: `${opened.refusal}${opened.workspace === undefined ? "" : await closedNoteAsync(run, opened.workspace, { session })}` };
}

/** The `workspace create` call for `label`: the pane's private `TMPDIR` is made here (said on stderr when it cannot be), and named in the pane's environment. */
function paneCreateArgs(label: string, env: Record<string, string>, cwd: string | undefined, { session, tmpBase }: { session: string; tmpBase?: string }): string[] {
  const tmp = env[TMPDIR_ENV] === undefined ? privateTmpEnv(tmpBase, label) : { env: {} };
  if (tmp.refusal !== undefined) defaultSay(`${label} was started without a private TMPDIR: ${tmp.refusal}`);
  return ["--session", session, "workspace", "create", "--label", label, "--no-focus",
    ...(cwd === undefined ? [] : ["--cwd", cwd]),
    ...Object.entries({ ...env, ...tmp.env }).flatMap(([key, value]) => ["--env", `${key}=${value}`])];
}

/** The refusal for a `workspace create` herdr would not answer. */
const paneRefusal = (label: string, err: unknown) => ({ refusal: `herdr could not open a pane for "${label}" (${herdrReason(err)})`, cause: err });

/**
 * WHY a failed `herdr` command failed (#3032): its own stderr's first non-empty line, bounded, else {@link firstLine}.
 *
 * `execFileSync` puts `Command failed: <argv>` on the first line of `err.message` and the child's stderr on
 * `err.stderr`, so {@link firstLine} alone quoted the command we had just sent -- and a reviewer start herdr refused
 * repeated for an hour (28 `UNDELIVERED` lines, 2026-10-02) without one of them saying whether herdr was down, the
 * flag was bad or the model was rejected. An error with no stderr (a timeout, a spawn failure, a test's plain
 * `Error`) falls back to its first message line, which for those IS the reason.
 */
export function herdrReason(err: unknown, max: number = REFUSAL_EXCERPT) {
  const stderr = (err as any)?.stderr;
  const line = (typeof stderr === "string" || Buffer.isBuffer(stderr) ? String(stderr) : "")
    .split("\n").map((stderrLine) => stderrLine.trim()).find((stderrLine) => stderrLine !== "");
  return line === undefined ? firstLine(err, max) : line.slice(0, max);
}

/**
 * The first line of whatever was thrown, bounded.
 *
 * herdr's failures arrive as a multi-line `execFileSync` error whose first line is the only part that says
 * what went wrong; the rest is a stack and the command's own stderr. Extracted because three refusal paths
 * quoted it with the same expression written out three times, and a fourth would have been written the
 * same way.
 */
export function firstLine(err: unknown, max: number = REFUSAL_EXCERPT) {
  return String((err as any)?.message ?? err).split("\n")[0].slice(0, max);
}

/**
 * What `workspace create` answered: the pane and workspace, or a refusal. A WORKSPACE WITH NO PANE ID IS STILL A WORKSPACE, so the refusal names it (`workspace`) for the caller to close rather than leave behind: an
 * unreadable answer is the one case where the thing to clean up is the thing we cannot describe. PURE.
 */
function openedPane(created: any, label: string): { pane: string; workspace: string; } | { refusal: string; workspace?: string; } {
  const pane = created?.result?.root_pane?.pane_id;
  const workspace = created?.result?.workspace?.workspace_id;
  if (typeof pane !== "string" || typeof workspace !== "string") {
    return { refusal: `herdr's workspace for "${label}" named no pane`, ...(workspace ? { workspace: String(workspace) } : {}) };
  }
  return { pane, workspace };
}

/**
 * Close a workspace this tick opened, and say so in the same breath as whatever failed.
 *
 * THIS TEARDOWN IS FOR A HALF-STARTED SPAWN; A FINISHED INSTANCE IS ENDED BY `endFinishedSpares` (#2323). A
 * workspace whose agent started IS the role's workspace while its row is open -- its label is the role's own
 * name, so `route` finds it and follow-up causes reach it. Only the window between `workspace create` and a
 * successful `agent start` leaves a pane nobody will ever use, and that is what this closes. Once the row
 * that instance claimed has closed (or been released) the tick ends it, on a rule read from `sessions.json`'s
 * `spare` mark and not from this comment -- the old bound ("nothing orphaned to collect") was true of the
 * pane and false of the ROLE: a spawned engineer that was never ended became a standing seat the first time
 * it claimed, and #1950's clean-cycle count could not count it.
 *
 * AND LEAVING ONE IS NOT A TIDINESS PROBLEM. A workspace with no agent reports `agent_status: "unknown"`,
 * which `WAKEABLE` excludes and `spawnableRole` refuses -- so an abandoned pane carrying a role's label
 * makes that role permanently unwakeable and unspawnable. It would silently remove an engineer from the
 * org, which is the 2026-09-08 shape this whole file exists to prevent.
 *
 * NEVER THROWS: it is called from the failure path, and a teardown that can fail the way its caller just
 * did would replace a reported refusal with an unreported one.
 *
 *
 * @returns a clause to append to the refusal being reported
 */
export function closedNote(run: (args: string[]) => string, workspace: string, { session = ORG_SESSION }: SessionOption = {}): string {
  try {
    run(["--session", session, "workspace", "close", workspace]);
    return closedClause(workspace);
  } catch (err) {
    return notClosedClause(workspace, err);
  }
}

/** {@link closedNote} over an async runner. NEVER REJECTS, for the same reason. */
export async function closedNoteAsync(run: (args: string[]) => Promise<string>, workspace: string, { session = ORG_SESSION }: SessionOption = {}): Promise<string> {
  try {
    await run(["--session", session, "workspace", "close", workspace]);
    return closedClause(workspace);
  } catch (err) {
    return notClosedClause(workspace, err);
  }
}

const closedClause = (workspace: string) => ` -- the workspace it opened (${workspace}) was closed`;

const notClosedClause = (workspace: string, err: unknown) => ` -- AND the workspace it opened (${workspace}) could NOT be closed (${herdrReason(err)}): close `
  + "it by hand, or that role reads `unknown` to every tick and is never woken again";

/** What every refusal to start an agent begins with: {@link herdrStartRefusal} writes it and {@link herdrStartRefusalReason} recognises it, so the two cannot drift apart. */
const START_REFUSAL_PREFIX = 'herdr refused to start "';

/** The words a start that herdr refused is reported in: the agent's name and herdr's own reason (A11-241). */
export function herdrStartRefusal(name: string, err: unknown): string {
  return `${START_REFUSAL_PREFIX}${name}" (${herdrRefusal(err)})`;
}

/** Why herdr refused: it answers a refusal as JSON on stdout (`{"error":{"message":...}}`), which {@link herdrReason} (stderr) does not read. */
export function herdrRefusal(err: unknown): string {
  try {
    const message = JSON.parse(String((err as { stdout?: unknown })?.stdout ?? "")).error?.message;
    if (typeof message === "string") return message;
  } catch {
    // not herdr's JSON
  }
  return herdrReason(err);
}

/**
 * The part of a refusal that is herdr's: `herdr refused to start "<name>" (<reason>)` plus any note about codex, without the clause {@link closedNote} appends, which names the workspace it closed and so differs
 * each time. Null for a refusal that is not herdr refusing to start an agent (a claim another instance holds, checks not green, a head that moved): those are not what herdr said. Two starts that herdr
 * refused for the same reason read the same here (A11-241).
 */
export function herdrStartRefusalReason(refusal: string): string | null {
  if (!refusal.startsWith(START_REFUSAL_PREFIX)) return null;
  const closed = refusal.search(/ -- (?:AND )?the workspace it opened \(/);
  return closed === -1 ? refusal : refusal.slice(0, closed);
}
