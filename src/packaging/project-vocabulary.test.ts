/**
 * #2619 (child 3d of #69): THE PROJECT'S VOCABULARY -- the row template's field names and the
 * label/milestone/lane-prefix/shared-resource words the machinery reads (ADR 0040, decision 1, surface 2),
 * read from `.agent-org/project.json`'s `vocabulary` key by `project-vocabulary.ts`.
 *
 * Four claims, each with its control in this file:
 *   1. a11ign's declaration, read through the reader, gives EXACTLY today's values for every label,
 *      milestone, lane/session/answer prefix, template field, the `Fleet` question and every shared-resource
 *      pattern -- one assertion per constant, including each of the row's own nine labels.
 *   2. a walk of the tool's `src` finds NO quoted status word, `lane:`/`session:`/`answer:` prefix
 *      or milestone title as a real CODE literal outside the vocabulary module -- the ratchet ADR 0040
 *      measured at 43 files and this row promised to end at 0. Comments are stripped first, this repo's own
 *      convention (`local-import-closure.ts`'s `stripComments`): a comment MENTIONING a word is not the
 *      same defect as CODE reading it. The collisions that are not vocabulary are declared below with
 *      their reasons, and since #3232 the invariant is judged against the base the change merges into:
 *      a hit this change ADDS must be declared, and one it removes passes (`lib/pin-ratchet.ts`).
 *   3. a SECOND project's vocabulary, run through the same reader, changes what `row-file.ts` refuses (a
 *      milestone it does not have, a label outside its set), what `row-claim/runner-rule.ts`'s lane rule
 *      reads, and, with an empty `resources` list, what `acceptance-commands.ts` would let an Acceptance
 *      run -- through the injectable seams those three files now carry for exactly this reason, mirroring
 *      `row-claim/file-overlap-rule.ts`'s own `deps` pattern. This is what "project-agnostic" means and the
 *      only thing that shows the reader is not a11ign's constants in a trench coat.
 *   4. each field is REFUSED naming it when missing or mistyped, never answered with a11ign's value.
 */
// no-token: openMilestones
//
// This file imports `labelsOutOfRelease`/`saysOutOfRelease` from `row-file.ts`, whose closure also
// defines `openMilestones` (a `gh api` read, unrelated to either function) -- the whole-file over-charge
// this declaration exists for (#827). Every call here is pure, with every input given directly; nothing
// in this file calls or spawns `openMilestones`, and nothing else in the closure needs a token either.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { stripComments } from "../lib/local-import-closure.ts";
import { judgePin, type Declaration } from "../lib/pin-ratchet.ts";
import { TOOL_ROOT } from "./copied-tool-fixture.ts";
import {
  ACCEPTANCE_FIELD, ANSWER_PREFIX, BACKLOG_LABEL, BLOCKED_LABEL, CLAIM_LABEL, CLOSES_FIELD, FLEET_FIELD,
  FLEET_QUESTION, LANES_FILE_PATH, LANE_ANY_LABEL, LANE_PREFIX, NEEDS_CHAIRMAN_LABEL, OUT_OF_RELEASE_LABEL,
  OUT_OF_RELEASE_MILESTONE, READY_LABEL, RESOURCES, ROAD_TO_VERSION_ONE_MILESTONE, SESSION_PREFIX,
  STARTED_LABEL, WAS_READY_LABEL, parseVocabulary,
} from "../project-vocabulary.ts";
import { HOME_CHECKOUT, ProjectDeclarationRefusal } from "../project-config.ts";
import { labelsOutOfRelease, saysOutOfRelease } from "../row-file/title-kind-and-label-refusals.ts";
import { laneReason } from "../row-claim/runner-rule.ts";
import { resourcePatternsFrom } from "../acceptance-commands/command-classes-and-declarations.ts";
import { NEEDS_CHAIRMAN } from "../messaging/sources/requests.ts";
import { trackedTopLevelDirs } from "../region-paths.ts";
import {
  IN_PROGRESS_LABEL as SUMMARY_IN_PROGRESS, NEEDS_CHAIRMAN_LABEL as SUMMARY_NEEDS_CHAIRMAN, READY_LABEL as SUMMARY_READY,
} from "../messaging/sources/summary.ts";
import { withFieldAt, withoutFieldAt } from "./fixtures/document-edits.ts";

// --- 1. a11ign's own values, one assertion per constant ---

/** #1650: these subtests assert a11ign's shared-resource vocabulary (docs/project-tree-dependency.md, row 1650). The fixture's project.json declares `vocabulary.resources: []`, so the list is empty there, and a11ign's 15 patterns are read from its own declaration. */
const SKIP_FIXTURE = trackedTopLevelDirs().includes("packages") ? false
  : "the fixture's vocabulary.resources is [], so the 15 a11ign patterns are absent there: these subtests read a11ign's declared vocabulary, which only the a11ign checkout carries";

test("a11ign's vocabulary holds each of the nine labels the row names", () => {
  const pairs: [unknown, string][] = [
    [READY_LABEL, "ready"],
    [BACKLOG_LABEL, "backlog"],
    [CLAIM_LABEL, "in-progress"],
    [STARTED_LABEL, "started"],
    [NEEDS_CHAIRMAN_LABEL, "needs:chairman"],
    [LANE_PREFIX, "lane:"],
    [SESSION_PREFIX, "session:"],
    [ANSWER_PREFIX, "answer:"],
    [OUT_OF_RELEASE_LABEL, "out-of-release"],
  ];
  for (const [actual, expected] of pairs) assert.equal(actual, expected);
});

test("a11ign's vocabulary holds today's remaining label, milestone, lane-file and template-field values", () => {
  const pairs: [unknown, string][] = [
    [WAS_READY_LABEL, "was-ready"],
    [BLOCKED_LABEL, "blocked"],
    [LANE_ANY_LABEL, "lane:any"],
    [ROAD_TO_VERSION_ONE_MILESTONE, "Road to version one"],
    [OUT_OF_RELEASE_MILESTONE, "Out of release"],
    [LANES_FILE_PATH, "docs/lane-ownership.json"],
    [ACCEPTANCE_FIELD, "Acceptance"],
    [CLOSES_FIELD, "Closes"],
    [FLEET_FIELD, "Fleet"],
    [FLEET_QUESTION, "Does the acceptance need the fleet or the lab"],
  ];
  for (const [actual, expected] of pairs) assert.equal(actual, expected);
});

test("a11ign's vocabulary holds all 15 shared-resource patterns, each with its reason and its `named` flag", { skip: SKIP_FIXTURE }, () => {
  assert.equal(RESOURCES.length, 15);
  assert.equal(RESOURCES.filter((r) => r.named).length, 5,
    "systemctl, systemd, the Proxmox key, the corpus remote and \"on the lab\" are NAMED, not invoked");
  assert.ok(RESOURCES.some((r) => r.pattern.test("fleet:status")), "the invocation ban still matches fleet:");
  assert.ok(RESOURCES.some((r) => r.pattern.test("systemctl restart x")), "the named ban still matches systemctl");
});

test("POSITIVE CONTROL: a11ign's declaration file on disk carries the vocabulary key, not a constant read into the test", () => {
  const text = readFileSync(join(HOME_CHECKOUT, ".agent-org/project.json"), "utf8");
  assert.ok(text.includes("\"vocabulary\""));
  assert.ok(text.includes("\"needs:chairman\""));
});

// --- 2. the ratchet: no vocabulary literal in CODE outside the vocabulary module ---

const VOCAB_HIT_PATTERN =
  /["'`](ready|backlog|in-progress|started|was-ready|needs:chairman|out-of-release|blocked)["'`]|["'`](lane|session|answer):|Road to version one|Out of release/g;

test("POSITIVE CONTROL: the walk finds a planted literal in a fixture file", () => {
  const dir = mkdtempSync(join(tmpdir(), "project-vocabulary-walk-"));
  try {
    writeFileSync(join(dir, "planted.mjs"), "export const LABEL = \"needs:chairman\";\n");
    assert.deepEqual(walkForVocabularyHits(dir, new Set()), { [join(dir, "planted.mjs")]: ["\"needs:chairman\""] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("POSITIVE CONTROL: a comment MENTIONING a vocabulary word is not a CODE hit", () => {
  const dir = mkdtempSync(join(tmpdir(), "project-vocabulary-walk-comment-"));
  try {
    writeFileSync(join(dir, "commented.mjs"), "// the \"ready\" label, mentioned, never read\nexport const X = 1;\n");
    assert.deepEqual(walkForVocabularyHits(dir, new Set()), {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** One entry per DISTINCT literal per file, named `<file relative to src> <literal>`: a repeat of a declared literal in the same file is the same finding. */
const hitName = (file: string, literal: string): string => `${file} ${literal}`;

const nonVocabulary = (file: string, literals: string[], reason: string): Declaration[] =>
  literals.map((literal) => ({ name: hitName(file, literal), reason }));

/**
 * Real collisions with the scan pattern that are NOT this project's vocabulary -- named here with their reasons, never silently absorbed. They
 * are a RATCHET since #3232 (the same shape `project-config.test.ts`'s `DECLARED_CARRIERS` takes): a hit a change ADDS must be declared on
 * its own entry, so two changes that each add one are each judged against their own base, and a hit that goes away needs nothing edited.
 */
const DECLARED_NON_VOCABULARY_HITS: Declaration[] = [
  // `messaging/sources/requests.ts` and `summary.ts`: these ARE vocabulary labels, listed for the claim-labels reason below. Both sources are
  // declared LEAF modules (they import nothing from the tool, so the messenger runs where the tool's declaration is not read), so they keep their
  // own copy, and the test "the messaging sources' label literals equal the vocabulary's" pins each value equal to the vocabulary's, which is what
  // stops the copy drifting.
  ...nonVocabulary("messaging/sources/requests.ts", ['"needs:chairman"'], "a leaf module's own copy of a vocabulary label, pinned equal to it below"),
  ...nonVocabulary("messaging/sources/summary.ts", ['"ready"', '"in-progress"', '"needs:chairman"'], "a leaf module's own copy of vocabulary labels, pinned equal to them below"),
  // The four claim-lifecycle labels: `claim-labels.ts` is a pinned, import-free LEAF (#804, `ready-label-audit.test.ts`) -- the one file this row
  // does NOT move them out of. See this file's own header and `project-vocabulary.ts`'s header for why: moving them would either break that
  // leaf's no-import contract or state the same four facts twice, and `project-vocabulary.ts` imports them from here instead (assertion 1, above,
  // pins the values equal).
  ...nonVocabulary("claim-labels.ts", ['"ready"', '"was-ready"', '"in-progress"', '"started"'], "the import-free leaf the claim-lifecycle labels are defined in (#804)"),
  // A11-464: the name of a command (`agent-org session:claim`), not a label prefix.
  ...nonVocabulary("session-claim.ts", ['`session:'], "the command's own name at the start of what it prints"),
  ...nonVocabulary("commands.ts", ['"session:'], "the command table's name for `session:claim`, a command and not a session label"),
  // A11-144: Linear's state TYPE for work begun, which Pick reads off a ticket to mark it taken. It is the tracker's own word, not a board label, and the
  // board's `started` label of claim-labels.ts is a different fact that happens to spell the same.
  ...nonVocabulary("ticket-mode/pick-taken.ts", ['"started"'], "Linear's state type for work begun, read from the tracker, not a board label"),
  ...nonVocabulary("ticket-mode/idle-fill/detect.ts", ['"backlog"'], "Linear's state type for a ticket not yet begun, read from the tracker (A11-559), not the backlog label"),
  ...nonVocabulary("plugins/conformance/tracker.ts", ['"backlog"'], "Linear's state type for a ticket not yet begun, which the contract suite expects of labelled() (A11-559), not the backlog label"),
  ...nonVocabulary("ticket-mode/idle-fill/sweep.ts", ['"started"'], "the kind of a run's `started` event in its log, read to see how its last run ended (A11-559), not a board label"),
  // A11-347: the same tracker state type, read off a blocker the queue recorded; `board-view/` imports nothing from outside itself, so it keeps its own copy of `pick-taken.ts`'s.
  ...nonVocabulary("ticket-mode/board-view/idle-blocker.ts", ['"started"'], "Linear's state type for work begun, read from the tracker, not a board label"),
  ...nonVocabulary("ticket-mode/board-view/overlap-stack.ts", ['"started"'], "Linear's state type for work begun, as a run it stacks on stands in for a blocker the tracker lists (A11-374), not a board label"),
  ...nonVocabulary("ticket-mode/board-view/waits-on.ts", ['"started"'], "Linear's state type for work begun, on the blocker the overlap stack stands in for (A11-374), not a board label"),
  // A11-420: `POST /api/writer`'s `after` value for "Keep in backlog", the New ticket dialog's choice to leave a request's tickets unqueued, not the backlog label.
  ...nonVocabulary("ticket-mode/server.ts", ['"backlog"'], "the after value of a new-ticket request that keeps its tickets unqueued (A11-420), not the backlog label"),
  // A11-219: the `started` KIND of a run's event log (the run was started), the timeline's own word for it, not the board label.
  ...nonVocabulary("ticket-mode/queue/run-log.ts", ['"started"'], "the kind of a run's `started` event in its log, not a board label"),
  ...nonVocabulary("ticket-mode/queue/queue-transitions.ts", ['"started"'], "logs a run's `started` event, not a board label"),
  ...nonVocabulary("ticket-mode/board-view/run-timeline.ts", ['"started"'], "rebuilds a run's `started` event, not a board label"),
  // A11-270: the host-shaped queue of the budget tests holds a ticket's state type `started` (as Linear names it) and a run's `started` log event, neither a board label.
  ...nonVocabulary("ticket-mode/queue-view-fixture.ts", ['"started"'], "a test queue's ticket state type for work begun and its `started` log event, not a board label"),
  // A11-158: the in-memory tracker (`plugins/fakes/tracker.ts`) answers the same state type a tracker names for a ticket a worker has begun.
  ...nonVocabulary("plugins/fakes/tracker.ts", ['"started"'], "the fake tracker's state type for work begun, as Linear names it, not a board label"),
  // A11-476: the fake's states for `setState` carry the tracker's own state TYPES (backlog, unstarted, ...), as Linear types them, not board labels.
  ...nonVocabulary("plugins/fakes/tracker.ts", ['"backlog"'], "the fake tracker's state type for a ticket not yet planned, as Linear names it, not a board label"),
  // #910: `TicketState` values of the ticket port, which the class compares an item's state against and sets; they are states of the port's own union, not labels.
  ...nonVocabulary("decision-run/classes/ready-queue-empty.ts", ['"backlog"', '"ready"'], "TicketState values of the ticket port, not labels"),
  // #3942: the same leaf holds `STATE_LABELS`, whose `backlog` and `blocked` ARE vocabulary labels. It cannot import the vocabulary (no imports, same contract), so it keeps its
  // own copy and `state-label-exactly-one.test.ts` ("STATE_LABELS is the six names ...") pins each equal to the vocabulary's, which is what stops the copy drifting.
  ...nonVocabulary("claim-labels.ts", ['"backlog"', '"blocked"'], "the import-free leaf's own copy of two vocabulary labels in STATE_LABELS, pinned equal to them (#3942)"),
  // `worker-stop-hook.ts`: the `state` of the `blocked` DECLARATION the bound writes (`worker-state.ts`'s `DeclaredState`, the same word as the label because the state
  // IS the label's name there). It is a worker-state declaration's state, not the GitHub label, which the hook reaches through `applyBlocked`, never by spelling it.
  ...nonVocabulary("worker-stop-hook.ts", ['"blocked"'], "the declared state of a worker's blocked declaration (`DeclaredState`), not a label the hook writes"),
  // `claim-stall.ts`'s own `why: "stalled" | "blocked" | "merged"` release-reading enum: a native `blockedBy` GRAPH EDGE outcome (`blockedReading`),
  // never the `blocked` GitHub LABEL -- the same word, an unrelated fact this module invented for its own return type.
  ...nonVocabulary("claim-stall/stall-causes-and-claim-readings.ts", ['"blocked"'], "its own `why` enum: a `blockedBy` graph-edge outcome, never the `blocked` label"),
  // `ticket-mode/board-view.ts`: `RunStatus`'s own `"blocked"` is a ticket-mode RUN's status (a queued run waiting on tickets that block it), never the `blocked` GitHub label.
  ...nonVocabulary("ticket-mode/board-view/pull-status-and-notes.ts", ['"blocked"'], "a ticket-mode run's own status, not the `blocked` label"),
  // `wake.ts`: an agent's own `herdr` STATUS (`blockedSessions`, unrelated to the `blocked` label) and `claim-stall.ts`'s `why: "blocked"`
  // consumed here (`releaseHeadline`) -- both the same non-vocabulary fact as above; plus prose that happens to start a string segment with the
  // English word "answer:" (`REFUSED_CLAIM_IS_AN_ANSWER`: "...that is an answer: report it and stop...").
  ...nonVocabulary("wake/fyi-queue.ts", ['"blocked"'], "an agent's `herdr` status, and `claim-stall.ts`'s `why: \"blocked\"` consumed (`releaseHeadline`)"),
  ...nonVocabulary("wake/exit-and-limits.ts", ['"blocked"'], "an agent's `herdr` status, and `claim-stall.ts`'s `why: \"blocked\"` consumed (`releaseHeadline`)"),
  ...nonVocabulary("wake/fyi-delivery-and-limits.ts", ['"blocked"'], "an agent's `herdr` status, and `claim-stall.ts`'s `why: \"blocked\"` consumed (`releaseHeadline`)"),
  ...nonVocabulary("wake/ci-class-and-spares.ts", ['"blocked"'], "an agent's `herdr` status, and `claim-stall.ts`'s `why: \"blocked\"` consumed (`releaseHeadline`)"),
  ...nonVocabulary("wake/fyi-queue.ts", ['"answer:'], "prose that starts a string segment with the English word (`REFUSED_CLAIM_IS_AN_ANSWER`)"),
  // `pr-hold-state.ts` (#4970): `"blocked"` is the worker's declared STATE (`worker-state.ts`'s `DECLARED_STATES`, read by `declarationExcusesHold`), never the `blocked` label, and the leaf
  // cannot import `worker-state.ts` (it reads the file system); and "`answer:" opens the wake text's prose naming the `answer:<session>` field, which is the vocabulary's own prefix
  // quoted for a reader and not matched against anything.
  ...nonVocabulary("pr-hold-state.ts", ['"blocked"'], "a worker's declared state (`blocked <row> <reason>`), not the `blocked` label"),
  ...nonVocabulary("pr-hold-state.ts", ["`answer:"], "prose in an order's text naming the `answer:<session>` field, quoted and never matched"),
  // `work-gate.ts`: the same `herdr` STATUS mentioned in a report string, and `run(["pr", "ready", ...])` -- GitHub's own `gh pr ready` CLI verb,
  // not the row `ready` label.
  ...nonVocabulary("work-gate/orders.ts", ["`blocked`"], "the `herdr` status mentioned in a report string"),
  ...nonVocabulary("work-gate/orders.ts", ['"ready"'], "GitHub's own `gh pr ready` CLI verb, not the row `ready` label"),
  // `ticket-port/` (agent-org#484, ADR 0046): the PORT'S OWN state and flag names. They are the names ADR 0046 decision 1 rules for any tracker, and
  // `github-adapter.ts` is the one place that maps them to this project's labels (decision 5), so a second project's vocabulary changes the
  // adapter's table and never these. The spelling is the same as a11ign's labels because the ADR chose it so.
  ...nonVocabulary("ticket-port/port.ts", ['"backlog"', '"ready"', '"in-progress"', '"out-of-release"', "`lane:"], "the port's own state and flag names (ADR 0046 decision 1), not this project's labels"),
  // agent-org#907: a decision class names the port's states in the change it asks for (`state: "ready"`) and reads the shelved ones (`backlog`); the role excerpt says `ready` to the run.
  ...nonVocabulary("decision-run/classes/unclaimed-blocker-cleared.ts", ['"backlog"', '"ready"', "`ready`"], "the port's own state names (ADR 0046 decision 1) in a class's StateChange, and the word the run's excerpt uses for it"),
  // `plugins/fakes/code-host-rows.ts` (A11-160): the fake's rows speak the PORT'S own state and flag names (ADR 0046 decision 1), which are the labels a fake world carries; a project that spells its labels otherwise is the GitHub plugin's adapter to map.
  ...nonVocabulary("plugins/fakes/code-host-rows.ts", ['"backlog"', '"ready"', '"in-progress"', '"out-of-release"', '"answer:', "`answer:", '"lane:', "`lane:"], "the port's own state and flag names (ADR 0046 decision 1), as the labels of the fake's rows"),
  // `decision-run/classes/row-off-board.ts` (agent-org#911): the class answers in, and its actions are written through, the PORT'S state and flag names (`backlog`, `ready`, `lane:`),
  // and it names them in the question and role excerpt a run reads. The labels they map to are the adapter's to read from the vocabulary; a class never spells a label.
  ...nonVocabulary("decision-run/classes/row-off-board.ts", ['"backlog"', '"ready"', '"lane:', "`backlog`", "`ready`"], "the port's own state and flag names as the class's answers and actions, and the prose that names them to a run"),
  // `worker-state.ts` (#460): `"blocked"` is the worker-state NAME `worker:state blocked <row> <reason>` accepts and the `herdr` pane STATUS the
  // tick tells; `` `blocked` `` is that same state named in its refusal text. Neither is the `blocked` GitHub label (the command's own label
  // is the answer label, read from the vocabulary at run time, not spelled here).
  ...nonVocabulary("worker-state.ts", ['"blocked"', "`blocked`"], "the declared-state name and the `herdr` pane status, never the `blocked` label"),
  // `work-gate/pr-orders.ts`: `{ kind: "ready", ... }` is the action kind for `gh pr ready` (GitHub's own draft -> ready-for-review CLI verb),
  // not the row `ready` label.
  ...nonVocabulary("work-gate/pr-orders/pr-gate-readings.ts", ['"ready"'], "the action kind for `gh pr ready`, GitHub's own verb"),
  // `auto-arm-sweep.ts` (agent-org#1573): `run(["pr", "ready", ...])` -- the same CLI verb, for an approved draft the outside home readies before it arms.
  // `ticket-mode/board-view.ts` (agent-org#1383): the ticket board's own `RunStatus` member `"blocked"`, which the board's run state names; it is never the `blocked` GitHub label.
  ...nonVocabulary("ticket-mode/board-view/view-types-and-filters.ts", ['"blocked"'], "the ticket board's own RunStatus member, never the `blocked` label"),
  // A11-174: the pool tells a declined safety prompt's agent once it no longer reads `blocked`, herdr refusing a message to a blocked agent.
  ...nonVocabulary("ticket-mode/pool-decline.ts", ['"blocked"'], "an agent's `herdr` status, never the `blocked` label"),
  // A11-440: the worker eval writes `started` to a ticket's token log before each pre-PR review asks, so a review killed before it answered is counted.
  ...nonVocabulary("run-eval/local-review.ts", ['"started"'], "the worker eval's token-log marker for a pre-PR review that began, never the `started` label"),
];

/**
 * A11-160: the GitHub plugin's rows hold what `src/ticket-port/` held, so the walk reads them too. The adapter maps the PORT'S state and flag names to the labels it is handed
 * (`RowsHelpers`), and the arming call's verb is GitHub's own: neither is this project's vocabulary.
 */
const DECLARED_PLUGIN_HITS: Declaration[] = [
  ...nonVocabulary("adapter.ts", ['"backlog"', '"ready"', '"in-progress"', '"lane:'], "the port's state and flag names, as the keys of the adapter's mapping table (ADR 0046 decision 5); the labels they map to are read from the vocabulary"),
  ...nonVocabulary("outside-arm-calls.ts", ['"ready"'], "GitHub's own `gh pr ready` CLI verb, not the row `ready` label"),
  ...nonVocabulary("gate-row-writes.ts", ['"ready"'], "GitHub's own `gh pr ready` CLI verb, which the gate runs to flip a reviewed draft, not the row `ready` label"),
];

test("A11-160: the plugin's rows carry no vocabulary literal in code that no declaration covers, and the declared ones are really there", () => {
  const current = vocabularyEntries(join(TOOL_ROOT, "plugins", "github", "rows"));
  assert.deepEqual(current, DECLARED_PLUGIN_HITS.map(({ name }) => name).sort(), "the plugin's rows hold a vocabulary literal no declaration names, or a declared one is gone");
});

test("the messaging sources' label literals equal the vocabulary's", () => {
  assert.equal(NEEDS_CHAIRMAN, NEEDS_CHAIRMAN_LABEL);
  assert.equal(SUMMARY_NEEDS_CHAIRMAN, NEEDS_CHAIRMAN_LABEL);
  assert.equal(SUMMARY_READY, READY_LABEL);
  assert.equal(SUMMARY_IN_PROGRESS, CLAIM_LABEL);
});

/**
 * Files the walk skips whole, each with its reason. `project-vocabulary.ts` is where the literals are declared. `prefix-pins.ts` (`.mjs` until a11ign#4393 renamed it, which the lab carries from v0.1.28) is the project's
 * lab helper, which the gate copies in beside the tests (`rsync` from `packages/lab/src/packaging/`, ci.yml) so that `packaging/` tests that import it
 * can run; it pins the `lane:` prefix for the project's own lab tests, is no part of the tool, and is not in this repository.
 */
const WALK_SKIPS = new Set(["project-vocabulary.ts", "prefix-pins.ts"]);

/** Every distinct (file, literal) the walk of `srcDir` finds, named relative to it. */
function vocabularyEntries(srcDir: string): string[] {
  const found = walkForVocabularyHits(srcDir, WALK_SKIPS);
  return Object.entries(found).flatMap(([path, hits]) => [...new Set(hits)].map((hit) => hitName(relative(srcDir, path), hit))).sort();
}

/** Walk `dir` for `.mjs` files (never `.test.`), absolute path -> its hits; `exclude`d filenames are skipped whole. */
function walkForVocabularyHits(dir: string, exclude: Set<string>): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  const walk = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") walk(path);
      } else if (/\.(mjs|ts)$/.test(entry.name) && !/\.test\./.test(entry.name) && !exclude.has(entry.name)) {
        const hits = vocabularyHitsIn(readFileSync(path, "utf8"));
        if (hits.length > 0) found[path] = hits;
      }
    }
  };
  walk(dir);
  return found;
}

/** Every CODE (never comment) hit of the scan pattern in one file's text. */
function vocabularyHitsIn(text: string): string[] {
  return [...stripComments(text).matchAll(VOCAB_HIT_PATTERN)].map((m) => m[0]);
}

test("#2619 ACCEPTANCE, MUTATION TARGET: a walk of the tool's src finds no vocabulary literal in "
  + "CODE outside project-vocabulary.ts that this change ADDED without a declaration above", () => {
  const current = vocabularyEntries(join(TOOL_ROOT, "src"));
  // Positive control: the walk finds the declared leaf copies, so an empty answer cannot pass for "none was added".
  assert.ok(current.includes(hitName("claim-labels.ts", '"ready"')), "the walk did not find the claim-labels leaf: it is reading the wrong tree");
  const { undeclared, judged } = judgePin({
    repo: TOOL_ROOT, paths: ["src"], scan: (root) => vocabularyEntries(join(root, "src")), current, declared: DECLARED_NON_VOCABULARY_HITS,
  });
  assert.deepEqual(undeclared, [],
    `a file carries a vocabulary literal in code that no declaration covers (judged ${judged}) -- read it from the vocabulary `
    + "module, or add it to DECLARED_NON_VOCABULARY_HITS with the reason it is not vocabulary");
});

// --- 3. a SECOND project's vocabulary changes what row-file refuses, what the lane rule reads, and what an Acceptance may run ---

const SECOND_VOCABULARY = {
  vocabulary: {
    labels: { backlog: "queued", needsChairman: "needs:owner", outOfRelease: "shelved", blocked: "stuck" },
    prefixes: { lane: "team:", session: "handle:", answer: "reply:" },
    milestones: { roadToVersionOne: "Launch", outOfRelease: "Shelved" },
    lanesFile: "config/teams.json",
    templateFields: { acceptance: "DoD", closes: "Fixes", fleet: "Hardware" },
    fleetQuestion: "Does this need real hardware",
    resources: [] as unknown[],
  },
};

test("a SECOND project's vocabulary resolves through the same reader to ITS values, and none of a11ign's", () => {
  const second = parseVocabulary(SECOND_VOCABULARY);
  assert.equal(second.labels.outOfRelease, "shelved");
  assert.equal(second.milestones.outOfRelease, "Shelved");
  assert.equal(second.prefixes.lane, "team:");
  assert.deepEqual(second.resources, []);
  assert.ok(!JSON.stringify(second).includes(OUT_OF_RELEASE_MILESTONE), "the second project's answer must carry nothing of a11ign's");
});

test("a fixture project's DIFFERENT milestone and label change what row-file's release check accepts: a11ign's "
  + "milestone/label mean nothing to the fixture's rule, the fixture's mean nothing to a11ign's (unchanged "
  + "default), and each accepts its own", () => {
  const second = parseVocabulary(SECOND_VOCABULARY);
  assert.equal(saysOutOfRelease(OUT_OF_RELEASE_MILESTONE, second.milestones.outOfRelease), false,
    "a11ign's milestone title is not the milestone a fixture project without it declares");
  assert.equal(saysOutOfRelease(second.milestones.outOfRelease), false,
    "the fixture's milestone title means nothing to a11ign's own (unchanged, default) rule");
  assert.equal(saysOutOfRelease(OUT_OF_RELEASE_MILESTONE), true, "a11ign's rule still accepts its own milestone");
  assert.equal(saysOutOfRelease(second.milestones.outOfRelease, second.milestones.outOfRelease), true,
    "the SAME comparison, given the fixture's own milestone on both sides, accepts it");

  assert.equal(labelsOutOfRelease(["--label", OUT_OF_RELEASE_LABEL], second.labels.outOfRelease), false,
    "a11ign's label is outside the fixture project's set");
  assert.equal(labelsOutOfRelease(["--label", second.labels.outOfRelease], second.labels.outOfRelease), true,
    "the fixture project's own label is accepted by the same check");
});

test("a fixture project's DIFFERENT lane prefix changes what the lane rule reads: a11ign's `lane:` label is "
  + "invisible to it, and its OWN prefix reserves exactly as `lane:` does for a11ign", () => {
  const second = parseVocabulary(SECOND_VOCABULARY);
  assert.equal(laneReason(["lane:ceo"], "worker-1", { liveSessions: ["ceo"], lanePrefix: second.prefixes.lane }), null,
    "a11ign's lane label means nothing to a rule reading the fixture's own prefix");
  const reason = laneReason(["team:ceo"], "worker-1", { liveSessions: ["ceo"], lanePrefix: second.prefixes.lane });
  assert.match(String(reason), /team:/);
  assert.match(String(reason), /ceo/);
  // and a11ign's OWN prefix, unchanged (the default), still reads a11ign's OWN labels:
  const own = String(laneReason(["lane:ceo"], "worker-1", { liveSessions: ["ceo"] }));
  assert.match(own, /lane:/);
  assert.match(own, /ceo/);
});

test("with an EMPTY resources list, an Acceptance may run a `fleet:` command a11ign's declaration refuses", { skip: SKIP_FIXTURE }, () => {
  const home = resourcePatternsFrom(RESOURCES);
  const second = resourcePatternsFrom(parseVocabulary(SECOND_VOCABULARY).resources);
  assert.ok(home.patterns.some(([pattern]) => pattern.test("fleet:status")), "a11ign's declaration refuses fleet:status");
  assert.equal(second.patterns.length, 0, "the fixture project's empty resources list bans nothing");
  assert.equal(second.namedNotInvoked.size, 0);
});

// --- 4. a missing or mistyped field is REFUSED naming it ---

/** A VALID `vocabulary` document, edited one field at a time below. */
const VALID_VOCABULARY = {
  vocabulary: {
    labels: { backlog: "backlog", needsChairman: "needs:chairman", outOfRelease: "out-of-release", blocked: "blocked" },
    prefixes: { lane: "lane:", session: "session:", answer: "answer:" },
    milestones: { roadToVersionOne: "Road to version one", outOfRelease: "Out of release" },
    lanesFile: "docs/lane-ownership.json",
    templateFields: { acceptance: "Acceptance", closes: "Closes", fleet: "Fleet" },
    fleetQuestion: "Does the acceptance need the fleet or the lab",
    resources: [{ pattern: "\\bfleet:", reason: "reaches the fleet", named: false }],
  },
};

/** The valid document without the field at `path`: the ONE change that makes it invalid. */
const withoutField = (path: string) => withoutFieldAt(VALID_VOCABULARY, path);

/** The valid document with `value` at `path`: the ONE change that makes it invalid. */
const withField = (path: string, value: unknown) => withFieldAt(VALID_VOCABULARY, path, value);

/** @param field the field the refusal must name, and the message must repeat it */
function assertRefusedFor(parsed: unknown, field: string): void {
  const refusal = refusalOf(parsed);
  assert.equal((refusal as any).field, field, refusal.message);
  assert.ok(refusal.message.includes(`\`${field}\``), `the message must name the field: ${refusal.message}`);
}

/** Run `parsed` through `parseVocabulary` and return the refusal it must produce. */
function refusalOf(parsed: unknown): ProjectDeclarationRefusal {
  try {
    parseVocabulary(parsed);
  } catch (error) {
    assert.ok(error instanceof ProjectDeclarationRefusal, `expected a ProjectDeclarationRefusal, got ${String(error)}`);
    return error as ProjectDeclarationRefusal;
  }
  return assert.fail("the declaration was ACCEPTED where a refusal was required");
}

test("POSITIVE CONTROL: the unmutated base of every refusal below is ACCEPTED", () => {
  const vocabulary = parseVocabulary(VALID_VOCABULARY);
  assert.equal(vocabulary.labels.backlog, "backlog");
});

test("a MISSING field is refused naming that field", () => {
  for (const path of [
    "vocabulary",
    "vocabulary.labels",
    "vocabulary.labels.backlog",
    "vocabulary.labels.needsChairman",
    "vocabulary.labels.outOfRelease",
    "vocabulary.labels.blocked",
    "vocabulary.prefixes",
    "vocabulary.prefixes.lane",
    "vocabulary.prefixes.session",
    "vocabulary.prefixes.answer",
    "vocabulary.milestones",
    "vocabulary.milestones.roadToVersionOne",
    "vocabulary.milestones.outOfRelease",
    "vocabulary.lanesFile",
    "vocabulary.templateFields",
    "vocabulary.templateFields.acceptance",
    "vocabulary.templateFields.closes",
    "vocabulary.templateFields.fleet",
    "vocabulary.fleetQuestion",
  ]) {
    assertRefusedFor(withoutField(path), path);
  }
});

test("`resources` is OPTIONAL and an ABSENT list reads as empty -- a project with no fleet or lab has none of its own", () => {
  const vocabulary = parseVocabulary(withoutField("vocabulary.resources"));
  assert.deepEqual(vocabulary.resources, []);
});

test("a MISTYPED field is refused naming that field", () => {
  assertRefusedFor(withField("vocabulary.labels.backlog", 7), "vocabulary.labels.backlog");
  assertRefusedFor(withField("vocabulary.labels.backlog", ""), "vocabulary.labels.backlog");
  assertRefusedFor(withField("vocabulary.resources", "no"), "vocabulary.resources");
  assertRefusedFor(withField("vocabulary.resources", [{ reason: "x" }]), "vocabulary.resources[0].pattern");
  assertRefusedFor(withField("vocabulary.resources", [{ pattern: "(", reason: "x" }]), "vocabulary.resources[0].pattern");
  assertRefusedFor(withField("vocabulary.resources", [{ pattern: "x", reason: "y", named: "no" }]), "vocabulary.resources[0].named");
});

test("a refusal for one field is not a refusal for another (each mutation fires exactly its own rule)", () => {
  const fields = [
    withoutField("vocabulary.labels.blocked"),
    withoutField("vocabulary.prefixes.answer"),
    withoutField("vocabulary.fleetQuestion"),
  ].map((doc) => (refusalOf(doc) as any).field);
  assert.deepEqual(fields, ["vocabulary.labels.blocked", "vocabulary.prefixes.answer", "vocabulary.fleetQuestion"]);
  assert.equal(new Set(fields).size, fields.length);
});
