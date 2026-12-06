// @ts-check
// module: what an agent-org plugin declares, and what the registry knows of one (A11-158)
//
// A MANIFEST HAS TWO HALVES. The DATA half is JSON, the `agentOrg` field of the plugin package's `package.json`: its concern, contract version, description, entry
// module, settings (each in `config-schema.ts`'s `SchemaEntry` shape, so the Settings page can draw the section) and agent tooling. It is read synchronously, because
// `resolveProviders` is, and without importing any plugin code: "loads only enabled ones". The CODE half is the entry module's export (`PluginModule`), imported
// only for an enabled plugin. The plugin's name is its package's directory name.
//
// A PLUGIN IMPORTS CORE'S TYPES ONLY (ADR 0001). Every runtime helper reaches it through `create(settings, deps)`.
import type { Secret } from "../messaging/secret.ts";
import type { SchemaEntry } from "../ticket-mode/config-schema.ts";
import type { CallOptions } from "../ticket-mode/outside-client.ts";
import type { PickScope } from "../ticket-mode/settings.ts";
import type { Concern } from "./concerns.ts";
import type { CodeHost, HostPlace, ReviewTrust } from "./contracts/code-host.ts";
import type { RowsHelpers } from "./contracts/code-host-rows.ts";
import type { MessagingPair } from "./contracts/messaging.ts";
import type { PublishResult, PublishedPull } from "./contracts/publisher.ts";
import type { TrackerWriting } from "./contracts/tracker.ts";
import type { EscalationId } from "../ticket-mode/escalation.ts";
import type { Edit } from "../ticket-mode/json-edit.ts";
import type { ReviewDiff } from "../wake/review-diff.ts";

export type { ReviewDiff };

/** What a repair answered: whether it took, and one line that says what it did or why it did not. */
export type RepairResult = Readonly<{ ok: boolean; line: string }>;

/** The items of the escalation list a row's fix can need a person for (A11-500): a person's login or a secret (`access`), or a pinned tool or machine setup (`frozen`). */
export type PersonItem = Extract<EscalationId, "access" | "frozen">;

/** What a repair runs that the runner holds back in some places (A11-500): `agent-org update`, a restart of what live runs use, or a start of a service that is not running. */
export type RepairRuns = "update" | "restart" | "start";

/**
 * What a failing or warning row's fix does when no person runs it (A11-500): `doctor --fix` and the update service run it through `repairAll` (`install/doctor-repair.ts`). `says` is the one line printed before it
 * runs. A repair whose fix only a person may make names the escalation item instead, and has nothing to run. `runs` marks a repair the runner holds back in some places: one that runs `agent-org update` is not
 * run by the update itself, one that restarts what live runs use (the herdr move, a running instance) is not run while a run is live, and one that starts a service that is not running (`start`) is not run
 * by the update, since a stopped or unregistered service may be a person's choice. `preview` is what `--dry-run` prints in place of `says`, for a repair that can say exactly what it would change.
 * It never throws: a repair that cannot finish answers `ok: false` with the reason.
 */
export type Repair = Readonly<{ item: PersonItem; says: string }>
  | Readonly<{ item?: undefined; says: string; runs?: RepairRuns; run: () => Promise<RepairResult>; preview?: () => Promise<RepairResult> }>;

/**
 * What a plugin's doctor rows build their repairs with (A11-500), since a plugin imports core's types only (ADR 0001): core's own repairs, so a plugin's repair runs as a core row's does and two rows with the same fix run
 * it once. `agentOrg` is the repair that runs `agent-org <args>` with this copy of the tool; `guarded` makes a repair of work that may throw, its throw the failed line; `moveAside` renames a file to
 * `<path>.unreadable-<UTC time>` and answers the new path; `editHostFile` makes the edits asked of the host file as it reads now, keeping the old file beside it, and answers that backup's path (null when it asks
 * none). The last two THROW with the reason, inside `guarded`.
 */
export type PluginRepairs = Readonly<{
  agentOrg: (args: readonly string[], runs?: RepairRuns) => Repair;
  guarded: (says: string, work: () => Promise<string> | string) => Repair;
  moveAside: (path: string) => string;
  editHostFile: (edits: (host: Readonly<Record<string, unknown>>) => readonly Edit[]) => string | null;
}>;

/**
 * One doctor row a plugin reports: its name, whether it passed, what it found and, when it failed, the one thing to do, and the repair that does it (A11-500). The same shape as `Check` in `install/doctor.ts`, which a
 * plugin may not import.
 */
export type PluginCheck = Readonly<{ name: string; ok: boolean; detail: string; fix: string | null; repair?: Repair }>;

/**
 * What a plugin's workers need on a host: the MCP servers, the connector allow-list patterns (anchored at `^mcp__`) and the Claude Code skills. `connectorServers` names the MCP
 * servers whose tools the plugin's connector patterns may name, so a pattern in the host file's `tickets.connectors` that starts `^mcp__<server>__` is recognised as the plugin's
 * (absent: `mcpServers`). `writer` is a tracker's (contract 1.1): what a new-ticket run files with.
 */
export type Tooling = Readonly<{ mcpServers: readonly string[]; connectors: readonly string[]; skills: readonly string[]; connectorServers?: readonly string[]; writer?: TrackerWriting }>;

/** The tooling of a plugin that declares none. */
export const NO_TOOLING: Tooling = Object.freeze({ mcpServers: [], connectors: [], skills: [] });

/** Where a plugin's code lives: in `plugins/<name>` (bundled), or in `src/plugins/fakes` (a fake). */
export type Where = "bundled" | "fake";

/** The data half, as `package.json`'s `agentOrg` field holds it. `settings` is by setting name, each entry keyed `tickets.providers.<block>.<name>`. */
export type ManifestData = Readonly<{
  concern: Concern;
  /** `<major>.<minor>` of the concern's contract this plugin implements. */
  contract: string;
  description: string;
  /** What onboard says once the plugin is set up, as a person reads it ("Linear connected as the tracker", A11-222); absent, onboard says the description. */
  setUp?: string;
  /** The entry module's path inside the plugin's directory, or null for a plugin whose code is not a bundled module. */
  entry: string | null;
  settings: Readonly<Record<string, SchemaEntry>>;
  tooling: Tooling;
}>;

/** A plugin as the registry lists it. */
export type CatalogPlugin = ManifestData & Readonly<{ name: string; where: Where; dir: string | null }>;

/** A plugin the registry refused, by name, and why. It is not in the catalog's plugins. */
export type CatalogRefusal = Readonly<{ plugin: string; why: string }>;

/** Every plugin agent-org knows, and what it refused. */
export type Catalog = Readonly<{ plugins: readonly CatalogPlugin[]; refusals: readonly CatalogRefusal[] }>;

/** The value of a setting as the plugin is given it. A setting the host file does not hold is absent, and the plugin applies its default. */
export type PluginSettings = Readonly<Record<string, unknown>>;

/**
 * What running a program answered: its exit status (null when it could not start or was stopped), and what it printed. `spawnError` is the reason it could not start or was cut (`spawnSync gh ETIMEDOUT`), which is also in
 * `stderr` where nothing else was printed; `signal` is the signal that stopped it. Both are absent from a result that exited.
 */
export type ExecResult = Readonly<{ status: number | null; stdout: string; stderr: string; signal?: string | null; spawnError?: string }>;

/**
 * What running a program may be asked: `inherit` gives it this process's terminal, `timeoutMs` bounds it, `env` is laid over this process's environment for that one run, and `withoutEnv` names the
 * variables taken OFF it first (the git variables a hook sets, which would aim a program started from a worktree at the wrong repository).
 * `killSignal` is what a program that runs past `timeoutMs` is stopped with (SIGTERM unless a plugin asks for SIGKILL, for a program that has hung), and `maxBuffer` the most it may print.
 * `cwd` is the directory it runs in, and `input` the text written to its standard input (A11-160: a comment body that must not travel in an argument list). `countedByCaller` says the run is an attempt of a call
 * the board's outside client ({@link PluginDeps.outside}) makes and counts once, so core's `exec` does not count it in the call figure again (A11-436).
 */
export type ExecOptions = Readonly<{ inherit?: boolean; timeoutMs?: number; env?: Readonly<Record<string, string>>; withoutEnv?: readonly string[]; killSignal?: "SIGKILL"; maxBuffer?: number; cwd?: string; input?: string;
  countedByCaller?: boolean }>;

/**
 * How a reviewer judges a pull request, as the gate's modules decide it: the `--json` fields it reads by, whether the author is the org's own, and whether the checks settled green.
 * `required` is the names of the checks the branch requires (A11-175), or null when they were not read or could not be: then every check counts. `settledOf` counts only the required checks,
 * and `unrequiredRedOf` names the checks that failed and are not required, which hold nothing.
 */
export type ReviewJudge = Readonly<{
  fields: string;
  trustOf(pr: Readonly<Record<string, any>>): ReviewTrust;
  settledOf(pr: Readonly<Record<string, any>>, required?: readonly string[] | null): boolean;
  unrequiredRedOf(pr: Readonly<Record<string, any>>, required?: readonly string[] | null): readonly string[];
}>;

/**
 * What core decides about what a code host reports, which a code host plugin reads GitHub's data with and does not own (A11-160): which of a pull request's checks are red
 * (`red-pr.ts`, which row mode shares), which of two runs of a check is the newer, and how a reviewer judges a pull request. `review()` is asked once per read, and THROWS the gate's
 * refusal on a host where the reviewer's gate does not load, as the read always did.
 */
export type CodeHostPolicy = Readonly<{
  /** The checks of a pull request, from the rollup of its runs and contexts, that are red, each with when it failed (epoch ms, or NaN). */
  redChecksOf(pr: Readonly<{ rollup: readonly unknown[]; labels: readonly unknown[] }>): readonly Readonly<{ name: string; failedAt: number }>[];
  /** Whether check run `candidate` is at least as new as `baseline`, which decides the newest run of a check name. */
  isAtLeastAsNew(candidate: Readonly<Record<string, unknown>>, baseline: Readonly<Record<string, unknown>>): boolean;
  review(): ReviewJudge;
  /**
   * The identities core writes and reads the review claim's commit status as (A11-172), each with the code host role it acts as, the access it needs (`write` to post a claim and its release, `read` to
   * list them) and the environment core runs it with. Empty on a machine that starts no reviewer, and then a code host checks nothing of it. A code host's doctor rows ask each identity whether it can.
   */
  claimIdentities: readonly Readonly<{ role: string; access: "read" | "write"; env: Readonly<Record<string, string>> }>[];
}>;

/**
 * What a publisher plugin needs of core at run time, since it imports core's types only (A11-161): THE PUBLISH PROTOCOL IS CORE'S, NOT SLACK'S. The brief the run is given (`publishBriefText`: its
 * `published.json`, its outcome kinds and the line that says a missing skill is a failure) and the reading of its outcome (`publishResult`) say nothing of a chat service, so every publisher builds
 * them the same way, through these.
 */
export type PublishingHelpers = Readonly<{
  briefText(request: Readonly<{ dir: string; prs: readonly PublishedPull[]; run: string }>): string;
  result(outcomeText: string, dir: string): PublishResult;
}>;

/** The verdict door's run: it throws on a non-zero exit, with the door's stderr. */
export type DoorRun = (file: string, args: string[], env: Record<string, string>) => void;

/** The verdict door's run without holding the loop (A11-379): it rejects on a non-zero exit, with the door's `status` and `stderr` on the error. */
export type DoorRunAsync = (file: string, args: string[], env: Record<string, string>) => Promise<void>;

/** An agent herdr lists in a session: its label (the seat's) and its status. */
export type ListedReviewer = { label: string; status: string; paneless?: boolean };

/**
 * The gate's modules as the reviewer plugin calls them, each as the function and its signature (STRUCTURAL, not `typeof import(...)`: this file is reached from nearly every part of core, and a type that
 * names the gate's modules would make all of it depend on them). The real modules are checked against it where core builds the helpers (`reviewing-helpers.ts`), so a drift is a compile error there. They load on
 * a host that has a `primary` (`loadGate`).
 */
export type ReviewerGate = Readonly<{
  wake: Readonly<{
    /** Starts the gate's reviewer in a workspace of the session `order.session` names, with `options.cwd` as its checkout: its label, workspace and profile, or the refusal. `options.tmpBase` is the base its private `TMPDIR` is made under (A11-303). */
    spawnReviewer(order: Readonly<{ session: string; cause?: string; causeKey?: string; trust?: ReviewTrust }>, agents: { label: string; status: string }[],
      options: Readonly<{ run?: (args: string[]) => string; env?: Record<string, string>; cwd: string; tmpBase?: string }>): Readonly<{ label: string; workspace: string; profile: Readonly<{ kind: string; model: string; effort: string }> }> | Readonly<{ refusal: string }>;
    /** Makes (or re-points) the seat's review checkout at the pull request's head: its path and head, or the refusal. `repoRoot` is a clone the project does not declare. */
    prepareReviewCheckout(options: Readonly<{ pr: number; session: string; trust?: ReviewTrust; repoRoot?: string }>): Readonly<{ path: string; head: string }> | Readonly<{ refusal: string }>;
    /** Removes the seat's review checkout: null, or why it could not be removed. */
    removeReviewCheckout(options: Readonly<{ pr: number; session: string; key?: string; repoRoot?: string }>): string | null;
    uncommittedPathsOf(path: string): string[];
    reviewCheckoutPath(session: string): string;
    /** Closes every workspace under the seat's label: whether they all closed. */
    closeReviewer(session: string, deps: Readonly<{ run: (args: string[]) => string; warn: (line: string) => void }>): boolean;
    /** The environment the reviewer role runs with, `override` laid over it, in the checkout `tree`. */
    reviewerEnvironment(session: string, override?: Record<string, string>, tree?: string): Record<string, string>;
    /** The reviewer App's token mint: what it answers for a checkout is the reason it could not, or null when the checkout has a token. */
    reviewerTokenMinter(app: unknown): (tree: string) => string | null;
    reviewerAppOf(): unknown;
    /**
     * The same steps without holding the loop (A11-379, reviewer contract 2.0): each answers what the member above answers, as a promise, over the async runners (`git`, the install, the mint and `herdr` run through `execAsync`). The port makes no
     * synchronous spawn; the members above stay for row mode (`wake.ts`).
     */
    spawnReviewerAsync(order: Readonly<{ session: string; cause?: string; causeKey?: string; trust?: ReviewTrust }>, agents: { label: string; status: string }[],
      options: Readonly<{ run?: (args: string[]) => Promise<string>; env?: Record<string, string>; cwd: string; tmpBase?: string }>): Promise<Readonly<{ label: string; workspace: string; profile: Readonly<{ kind: string; model: string; effort: string }> }> | Readonly<{ refusal: string }>>;
    prepareReviewCheckoutAsync(options: Readonly<{ pr: number; session: string; trust?: ReviewTrust; repoRoot?: string }>): Promise<Readonly<{ path: string; head: string }> | Readonly<{ refusal: string }>>;
    removeReviewCheckoutAsync(options: Readonly<{ pr: number; session: string; key?: string; repoRoot?: string }>): Promise<string | null>;
    /** The pull request's own diff (A11-375), for the `options` its pull request, seat, base and head name: its base fetched by name, and the head's files against the merge base with it, as the code host lists them; or the refusal. `repoRoot` is the checkout's. */
    reviewDiffAsync(options: Readonly<{ pr: number; session: string; base: string; head: string; repoRoot?: string }>): Promise<ReviewDiff | Readonly<{ refusal: string }>>;
    uncommittedPathsOfAsync(path: string): Promise<string[]>;
    closeReviewerAsync(session: string, deps: Readonly<{ run: (args: string[]) => Promise<string>; warn: (line: string) => void }>): Promise<boolean>;
    reviewerTokenMinterAsync(app: unknown): (tree: string) => Promise<string | null>;
  }>;
  trust: Readonly<{ INSIDE: ReviewTrust; runDoor: DoorRun; runDoorAsync: DoorRunAsync }>;
  config: Readonly<{ homeProjectDeclaration(): Readonly<{ code: readonly Readonly<{ key: string; repo: string }>[] }> }>;
  identity: Readonly<{ REPO: string }>;
  orders: Readonly<{
    /** The gate's own verdict prompt for a pull request (as the code host read it, plus its repository's key) and its heads. */
    awaitingVerdictPrompt(pr: Readonly<Record<string, any>>, heads: any): string;
    reviewHeadsOf(pr: Readonly<Record<string, any>>, head: string, wait: "settled" | "running"): any;
    /** The reviewer role file a pull request's reviewer reads, as the gate's prompt names it. */
    reviewerRoleFile(pr: Readonly<Record<string, any>>): string;
  }>;
  doorPath: Readonly<{ reviewerDoorPath(): string }>;
  host: Readonly<{ HOST_CONFIG_ENV: string; hostConfigPath(): string }>;
}>;

/**
 * What the claim on a head answers (`claimHead`): this instance won it, another holds it, a review is finished on it, the claim could not be made (at `step`), or GitHub refused the write of it
 * and this instance is the only one there is (`alone`, A11-172).
 */
export type ReviewerClaimAnswer = Readonly<{ outcome: "won"; tookOver: string | null }> | Readonly<{ outcome: "held"; instance: string; since: number }>
  | Readonly<{ outcome: "finished"; description: string }> | Readonly<{ outcome: "unclaimed"; reason: string; step: "read" | "write" | "readback" }>
  | Readonly<{ outcome: "alone"; reason: string }>;

/**
 * What a reviewer needs of a BOARD: its herdr session and runner, the activated code host, the instance's name and the head each seat's reviewer was started for, and beside them the functions the atomic
 * reviewer calls (seat names, the herdr listing, the claim protocol, the verdict reader), each as the function and its signature (structural, as {@link ReviewerGate} is). Only a board has them.
 */
export type ReviewerBoard = Readonly<{
  /** The herdr session the tickets' reviewers run in. */
  session: string;
  /** Runs `herdr` with the arguments, and answers what it printed (throws when it fails). */
  run: (args: string[]) => string;
  /** {@link ReviewerBoard.run} without holding the loop (A11-379): it resolves what `herdr` printed, and rejects where `run` throws. The reviewer port runs every `herdr` call through it. */
  runAsync: (args: string[]) => Promise<string>;
  /** The code host every read of a pull request goes through, asked when it is used (the code host is activated beside the reviewer). */
  codeHost: () => CodeHost;
  /** The host's checkouts by repository name (`host.json`'s `clones`). */
  clones: Readonly<Record<string, string>>;
  /** This instance's name (`tickets.instance`): the holder a head's claim names. */
  instance: string;
  /** The head each seat's reviewer was started for, by seat label, which the pool keeps across a restart. */
  heads: Map<string, string>;
  /** The base each session's private `TMPDIR` is made under (A11-303): a reviewer is started with `<tmpBase>/run-t-<its label>`. Absent: it is started with none, as a board that gives its sessions none does. */
  tmpBase?: string;
  /** When each OTHER instance was last seen under the claim's context on any head (epoch ms, by instance name), which the pool keeps across a restart (A11-172): a restart within the lease still knows a second instance is there. */
  seen: Map<string, number>;
  attribution: Readonly<{
    /** The seat a reviewer's label names: the key of its repository (`""` for the primary's) and its pull request's number, or null for a label that is no reviewer's. */
    reviewerInstance(label: string): Readonly<{ key: string; number: number }> | null;
    reviewerSeat(seat: Readonly<{ repoKey: string; number: number }>): string;
    /** The reviewer key of each of the host's clones by the clone's name, made from the name and distinct from every other clone's and from `declared`, the project's keys (A11-259). */
    cloneKeys(clones: Readonly<Record<string, string>>, declared: readonly string[]): ReadonlyMap<string, string>;
  }>;
  herdr: Readonly<{
    ORG_SESSION: string;
    firstLine(error: unknown): string;
    /** The name herdr addresses a seat's agent by, made from its label (A11-241): the label itself when herdr accepts it, else a shortened one. */
    agentName(label: string): string;
    /** The agents herdr lists in `session`, or null when it lists none it can read. */
    readAgents(run: (args: string[]) => string, options: Readonly<{ session: string }>): ListedReviewer[] | null;
    /** {@link readAgents} over an async runner (A11-379): the same listing, as a promise. */
    readAgentsAsync(run: (args: string[]) => Promise<string>, options: Readonly<{ session: string }>): Promise<ListedReviewer[] | null>;
    /** The dialog a pane's text shows (contract 1.6, A11-221): its paragraph's lines, which are the question as the pane draws it, and the lines above them, or null when the text shows none. */
    readDialogLines(pane: string | null): Readonly<{ dialog: Readonly<{ question: string; choices: readonly string[] }>; paragraph: readonly string[]; above: readonly string[] }> | null;
  }>;
  claims: Readonly<{
    REVIEW_LEASE_MS: number;
    claimHead(claim: Readonly<{ instance: string; now: number; read: () => Promise<readonly Readonly<{ id: number; description: string; created: number }>[]>; write: (description: string) => Promise<void>; rereview?: boolean; otherSeen?: () => number | null }>): Promise<ReviewerClaimAnswer>;
    /** The other instances among a head's claim entries, each with when it was last seen (A11-172). */
    othersSeenIn(seen: Readonly<{ entries: readonly Readonly<{ id: number; description: string; created: number }>[]; instance: string }>): Map<string, number>;
    releasedDescriptionOf(release: Readonly<{ instance: string; now: number }>): string;
  }>;
  verdict: Readonly<{
    headMatches(stated: string | null | undefined, head: string): boolean;
    /** The verdict a line of text carries: its word (`convinced`, `not-convinced`, or another reading) and the head it names. */
    reviewVerdict(text: string): Readonly<{ verdict: string; head?: string | null }>;
  }>;
}>;

/**
 * What a reviewer plugin needs of core at run time, since it imports core's types only (A11-161): THE GATE STAYS CORE'S, shared with the org's own reviewer, so the plugin is handed its
 * loader. `loadGate` reads the gate's modules and KEEPS a refusal (a host with no `primary` cannot load them) rather than throwing it; `gateRefusal` says it, once `loadGate` has run; `gate` is the modules, and
 * throws the refusal. `board` is the board's collaborators and the functions it calls, and THROWS in a process that is not a board (doctor, onboard, the Settings page's checks), which asks nothing of it.
 */
export type ReviewerHelpers = Readonly<{
  loadGate(): Promise<void>;
  gateRefusal(): string | null;
  gate(): ReviewerGate;
  board(): ReviewerBoard;
}>;

/** `redactingFetch` of `src/messaging/secret.ts`: a fetch whose failures cannot carry the secret. */
export type RedactingFetch = <F extends (...args: any[]) => Promise<any>>(fetchImpl: F, secret: Secret) => F;

/**
 * What a messaging plugin needs of core at run time, since it imports core's types only (A11-162): the secret by reference (a file read only when its mode is 0600 and its owner is the
 * running user), the fetch that cannot leak it, the chairman's ids, the announcements channel, and an injected clock. Each is the module's own function; a test of a plugin gives the same.
 */
export type MessagingHelpers = Readonly<{
  redactingFetch: RedactingFetch;
  readSecretFile: (path: string) => Secret;
  secretFileProblem: (path: string) => string | null;
  readChairman: (path: string) => { userId: number; chatId: number };
  readAnnouncementsChatId: (path: string | null) => number | undefined;
  /** The wait a provider takes between retries and between the parts of a long message; the real clock unless a caller injects one. */
  sleep?: (ms: number) => Promise<void>;
}>;

/** What a plugin asks `probe` to GET: `/` of `host:port`, over TLS when `tls`, naming `servername` in the handshake and `hostHeader` in the request when they are given, within `timeoutMs`. */
export type ProbeRequest = Readonly<{ host: string; port: number; tls: boolean; servername?: string; hostHeader?: string; timeoutMs: number }>;

/**
 * Where the machine keeps what a code host's routing wrapper is rendered from, as the host file declares it (code host contract 1.3): the place, or why there is none. `no-project` is a host file that read and
 * declares no primary project: a machine that runs only the ticket board installs no wrapper. `unreadable` is a host file the reader refused, which is never a pass. `skipped` is a caller that runs no machine probes (the Settings page, which would mint an App token on every load): the code host reports no wrapper rows.
 */
export type HostPlaceReading = Readonly<{ kind: "place"; place: HostPlace }> | Readonly<{ kind: "no-project" }> | Readonly<{ kind: "unreadable"; reason: string }> | Readonly<{ kind: "skipped" }>;

/** One call through the outside client to the plugin's own service: see {@link PluginDeps.outside}. */
export type ServiceCall = <T>(attempt: (signal: AbortSignal) => Promise<T>, options?: CallOptions<T>) => Promise<T>;

/**
 * What a plugin is given by core to do its work: every runtime helper reaches it here, because it imports core's types only. `fetch` and `exec` are the two seams a plugin's I/O goes
 * through (a test injects each); `readFile` and `mode` read a file's text and permission bits (null when it cannot be read); `pick` is the board's `tickets.pick` scope, which a tracker
 * lists by, and which is a board setting and not one of the tracker block's. Sibling tickets add helpers as they move code.
 */
export type PluginDeps = Readonly<{
  env: Readonly<Record<string, string | undefined>>;
  stateDir: string;
  log: (line: string) => void;
  fetch: typeof fetch;
  /** A `fetch` that opens a connection for each call and closes it after, so no call reuses a socket the far end closed while it sat idle (A11-359). The board's deps give one; a plugin that makes calls the board's loop waits on uses it in place of `fetch` where it is there. */
  freshFetch?: typeof fetch;
  /**
   * The board's one client for outside calls (A11-436), bound to the plugin's service: it runs `attempt` with a signal cut at the service's time, tries it again when the one rule (`failureKindOf`) says another
   * try can get past the failure, refuses at once while the service's breaker is open, and counts the call once in the board's call figure. The loader gives it to a tracker, whose calls are the `linear` figure, and to a code host, whose
   * `gh` calls are the `github` figure. A plugin with none makes each call once.
   */
  outside?: ServiceCall;
  /** True in the board's own process only (A11-359): a tracker plugin keeps the rate of its failed calls in the state folder for doctor, which a short-lived process (`pr:open` in a worker's pane) must not overwrite with its own few calls. */
  recordCalls?: boolean;
  /**
   * Runs `file` with `args`. `inherit` gives it this process's terminal, for a program that prompts (`security add-generic-password -w`). `timeoutMs` bounds the run (ten minutes
   * when absent); a program that cannot start answers no status and the reason in its stderr.
   */
  exec: (file: string, args: readonly string[], options?: ExecOptions) => ExecResult;
  /** {@link PluginDeps.exec} for a caller that must not hold this process still while the program runs (a listener that answers a chairman while a GitHub call is out). A program that cannot start answers as `exec` does. */
  execAsync: (file: string, args: readonly string[], options?: ExecOptions) => Promise<ExecResult>;
  readFile: (path: string) => string;
  mode: (path: string) => number | null;
  /** GETs `/` of a host and port (an exposure's doctor check asks whether a served port answers): the status, or null when nothing answered. A fake answers null. */
  probe: (request: ProbeRequest) => Promise<number | null>;
  pick: PickScope;
  /** The host's checkouts by repository name (`host.json`'s `clones`), which a code host asks the remote of. Empty on a host that names none. */
  clones: Readonly<Record<string, string>>;
  /** What core decides about what a code host reports (A11-160). */
  policy: CodeHostPolicy;
  /** What a messaging plugin needs of core (A11-162). */
  messaging: MessagingHelpers;
  /** What a publisher plugin needs of core (A11-161). */
  publishing: PublishingHelpers;
  /** What a reviewer plugin needs of core (A11-161). */
  reviewing: ReviewerHelpers;
  /** What a code host's `rows` need of core (A11-160): the project's vocabulary and board, asked when an operation needs them, so a host with no project builds a code host that has not been asked for a row. */
  rows: () => RowsHelpers;
  /** Where the machine keeps what a code host's wrapper is rendered from (A11-160), asked only by the code host's doctor rows. */
  place: () => Promise<HostPlaceReading>;
  /**
   * What a doctor row's repair runs with (A11-500), given only where repairs run: `agent-org doctor` and the update. Absent (the board's page, a test that names none), a plugin's rows carry no repair to run, only one
   * that names an escalation item.
   */
  repairs?: PluginRepairs;
}>;

/** What an onboard step is given besides the plugin's deps: the prompts and the machine's facts, and the flags onboard was started with that name this plugin's settings. */
export type OnboardStepDeps = PluginDeps & Readonly<{
  interactive: boolean;
  /** A profile answered onboard's questions, so only the secrets are asked (A11-145). */
  answered: boolean;
  ask: (question: string) => Promise<string>;
  /** Ask without echoing what is typed. */
  askSecret: (question: string) => Promise<string>;
  /** Writes a file, mode 600, creating its folder. */
  writeFile: (path: string, text: string) => void;
  platform: NodeJS.Platform;
  home: string;
  /** `<AGENT_ORG_HOME>`: where onboard keeps what it writes for the machine. */
  agentOrgHome: string;
  /** The settings a person named on the command line for this plugin (`--linear-keychain`, `--linear-key-file`), by setting name; absent when none was named. */
  flags: PluginSettings;
}>;

/**
 * What a step answers: whether it passed, what to say, and the settings it wants in the plugin's block. A setting it returns REPLACES the block's value, and the step knows whether to
 * keep the one the block holds (it is given them); one it does not return, or returns `undefined`, is left as it is. An `ok: false` step is said and does not stop onboard.
 * `summary` (A11-222) is the step's own line in a person's words ("GitHub stacked pull requests ready"): onboard prints it as a ✓ or ✗ line, with `detail` beside it under `--verbose` when it passed and as the fix when it failed.
 * A step with no `summary` prints nothing when it passed, unless onboard is verbose; when it failed, its `detail` is the fix of the plugin's line.
 */
export type StepResult = Readonly<{ ok: boolean; detail: string; settings?: PluginSettings; summary?: string }>;

/**
 * One step onboard runs for a plugin: a name, what it does in a sentence, and the run, which is given the block's settings as they stand (the earlier steps' settings applied) and
 * answers as {@link StepResult}. A step may log its own lines through `deps.log`; its `detail` is said last.
 */
export type OnboardStep = Readonly<{ name: string; explain: string; run(settings: PluginSettings, deps: OnboardStepDeps): Promise<StepResult> }>;

/**
 * The code half: what a bundled plugin's entry module exports. `create` returns the concern's contract implementation. `keep` is optional: what `agent-org update` keeps true for the
 * plugin on this machine, each result said as it is (an empty `detail` says nothing, and `ok: false` is said as an error). It runs at every update, so it must be safe to repeat, and
 * must neither prompt nor throw (A11-160: the code host keeps its stacking extension present). `release` is optional too (A11-162): what the plugin must take off the machine before it stops
 * being the enabled plugin of its concern (the Tailscale exposure removes this board's entries from the tailnet). `agent-org plugin` calls it while the plugin is still enabled, before
 * the host file changes, on a switch to another plugin, on `disable` and on `uninstall`; `ok: false` refuses the change with `detail` as the reason, and nothing is written. It is
 * safe to repeat, and never prompts.
 */
export type PluginModule = Readonly<{
  create(settings: PluginSettings, deps: PluginDeps): unknown;
  doctorChecks(settings: PluginSettings, deps: PluginDeps): readonly PluginCheck[] | Promise<readonly PluginCheck[]>;
  onboardSteps: readonly OnboardStep[];
  keep?(settings: PluginSettings, deps: PluginDeps): readonly StepResult[];
  release?(settings: PluginSettings, deps: PluginDeps): StepResult;
  /** The inverse of `release` (A11-162), called with what `release` answered when the change it was for is refused AFTER it ran: the plugin is put back on the machine, so the host file still naming it is true. */
  restore?(settings: PluginSettings, deps: PluginDeps, released: StepResult): StepResult;
  /** A messaging plugin's own step of `messaging:pair` (messaging contract 1.1): the one-time code, and the chairman file written once it comes back right. */
  pair?: MessagingPair;
}>;

/** A plugin that was loaded: the plugin, the implementation `create` returned, and its doctor rows and onboard steps. */
export type LoadedPlugin = Readonly<{ plugin: CatalogPlugin; implementation: unknown; module: PluginModule }>;
