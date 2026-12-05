// module: the GitHub code host -- the reads ticket mode makes of a pull request, the sweep that retargets a stacked one, the checks' logs and reruns, the review claim and the verdict door (A11-160)
//
// ONE `gh` RUNNER (`gh.ts`) serves every operation, so this file is the one place a call to GitHub is made on ticket mode's behalf. EVERY PULL REQUEST THE SWEEPS READ COMES FROM ONE SNAPSHOT PER REPOSITORY (`pull-snapshot.ts`, A11-365), shared by every reader and dropped by
// every write; the REST reads that repeat are conditional (`conditional-reads.ts`); and every `gh` started is counted (`call-counter.ts`), which `readCallCounts` serves to `/api/health`. The reads answer `null` for "could not ask", never
// for "there is none", as the contract says.
//
// THE CODE HOST PORT'S OPERATIONS ARE NOT ALL MADE YET, and say so rather than guess: nothing in ticket mode calls them. `readChange` answers `null` ("could not ask": a caller that
// acts on it acts on a guess, so none does), `requestReview` throws, which the port defines as "the request could not be made", and `subscribe` hands back its canceller and delivers
// nothing: a subscriber is told to read again, and every reader here polls. `armMerge` is real since step 5: it arms the merge and reads the pull request back.
import { fileURLToPath } from "node:url";
import type { ChangeRef, CodeHost, VerdictDoor } from "../../src/plugins/contracts/code-host.ts";
import type { PluginDeps } from "../../src/plugins/manifest.ts";
import { createCallCounter, countingDeps } from "./call-counter.ts";
import { readCiRunAsync } from "./ci-run.ts";
import { conditionalReads } from "./conditional-reads.ts";
import { createPullSnapshots } from "./pull-snapshot.ts";
// eslint-disable-next-line clean-code/no-duplication -- import list: the rule matches statement shape, and imports are not duplicated logic
import { readBranchCi } from "./ci-spend.ts";
import { readCheckLogAsync, rerunFailedChecksAsync, runsOf } from "./check-runs.ts";
import { readDefaultBranchRedAsync } from "./default-branch-checks.ts";
import { asyncGhRunner, ghRunner } from "./gh.ts";
import { openPullUrlsOf } from "./open-pulls.ts";
import { createRepositories } from "./repositories.ts";
import { pullOf as pullAt, readOwnLoginAsync, readPullFeedback } from "./pull-feedback.ts";
import { readClosedWorkAsync, readOpenWorkAsync } from "./closed-work.ts";
// eslint-disable-next-line clean-code/no-duplication -- import list: the rule matches statement shape, and imports are not duplicated logic
import { readPullRecord } from "./pull-record.ts";
import { readMergeFlowAsync } from "./merge-flow.ts";
import { holdPullRequestAsync, readQueueFailureAsync, releasePullRequestAsync } from "./merge-queue.ts";
import { readMergedFindings } from "./merged-findings.ts";
import { repoCloneArgs, repoViewArgs } from "./repo-args.ts";
import { rerunRunsAsync, runsInProgressAsync } from "./rerun-runs.ts";
import { readReplies } from "./replies.ts";
import { createReviewReads } from "./reviews.ts";
import { pullsNamingAsync } from "./ticket-pulls.ts";
import { openDependencyPulls } from "./dependency-pulls.ts";
import { readReviewClaims, writeReviewClaim } from "./review-claims.ts";
import { requestStackMergeAsync, stackMergeFactsOfAsync } from "./stack-merge.ts";
// eslint-disable-next-line clean-code/no-duplication -- import list: the rule matches statement shape, and imports are not duplicated logic
import { gitPatchId, PATCH_ID_TIMEOUT_MS, readEqualPatchApproval } from "./equal-patch-approval.ts";
import { sweepRetargetsAsync } from "./stack-retarget.ts";
import { updateBranchAsync } from "./update-branch.ts";
import { closePullAsync, commentOnPullAsync } from "./close-pull.ts";
import { armedReasonOf, armMergeOf, type ArmMergeSeams } from "./rows/arming.ts";
// eslint-disable-next-line clean-code/no-duplication -- import list: the rule matches statement shape, and imports are not duplicated logic
import { createRows, type RowsRunners } from "./rows/index.ts";
import { gateRunner, runGhTogether } from "./rows/gate-runner.ts";
import { answeringRunnerWith, asyncRunnerWith, runnerWith } from "./rows/runners.ts";
import { createWrapper } from "./wrapper.ts";

/** The verdict door and the program that installs it, shipped beside this file. */
const VERDICT_DOOR: VerdictDoor = {
  source: fileURLToPath(new URL("./reviewer/pr-review-verdict.sh", import.meta.url)),
  installer: fileURLToPath(new URL("./reviewer/install-reviewer-bin.sh", import.meta.url)),
};

const notYet = (operation: string, ref: ChangeRef): never => {
  throw new Error(`the GitHub plugin does not ${operation} yet (${ref.id})`);
};

/** A change's address as the port spells it, `owner/name#number`. */
function pullOf(ref: ChangeRef): { repo: string; number: string } {
  const at = ref.id.lastIndexOf("#");
  if (at <= 0 || at === ref.id.length - 1) throw new Error(`a change of the GitHub plugin is addressed owner/name#number, not ${ref.id}`);
  return { repo: ref.id.slice(0, at), number: ref.id.slice(at + 1) };
}

/**
 * The runners row mode's operations use when their caller hands none, and the work gate's executor's process. The first two let `gh`'s stderr through to this process's own, as `execFileSync` did for the callers that moved; the queue's takes the git
 * variables a hook sets off the environment of each call (the dispatcher is started from a worktree), the ones that are set when the call is made.
 */
function rowsRunners(deps: PluginDeps): RowsRunners {
  const echo = deps.log;
  return {
    own: ghRunner(deps, {}, { echo }),
    queue: ghRunner(deps, {}, { echo, withoutEnv: () => Object.keys(deps.env).filter((name) => name.startsWith("GIT_")) }),
    within: (timeoutMs, options) => ghRunner(deps, {}, { echo, timeoutMs, ...(options?.withoutGitEnv ? { withoutEnv: () => Object.keys(deps.env).filter((name) => name.startsWith("GIT_")) } : {}) }),
    gate: (options) => gateRunner(deps, options),
    together: (request) => runGhTogether(deps, request),
    with: (request) => runnerWith(deps, request),
    withAsync: (request) => asyncRunnerWith(deps, request),
    withAnswer: (request) => answeringRunnerWith(deps, request),
  };
}

/** The two ways a write is run: it drops what was read of the `repositories` it touched, however it ended, so the next read of them is a fresh one. `writingAsync` is for a write that answers a promise (A11-282). */
function invalidatingWrites(snapshots: Pick<ReturnType<typeof createPullSnapshots>, "invalidate">) {
  const drop = (repositories: readonly string[]): void => { for (const repository of repositories) snapshots.invalidate(repository); };
  return {
    writing: <T>(repositories: readonly string[], write: () => T): T => {
      try {
        return write();
      } finally {
        drop(repositories);
      }
    },
    writingAsync: async <T>(repositories: readonly string[], write: () => Promise<T>): Promise<T> => {
      try {
        return await write();
      } finally {
        drop(repositories);
      }
    },
  };
}

/**
 * The GitHub code host, reading and moving pull requests through the plugin's `gh`. `settle` is how `armMerge` waits for a pull request that may have settled (a test gives none to wait for).
 * EVERY OPERATION THE INSTANCE'S LOOP MAKES RUNS THROUGH `deps.execAsync` (the reads of its sweeps, A11-356, contract 2.0; the operations it makes on an event, A11-395, contract 4.0), so the loop goes on while GitHub answers, but `armMerge`, which nothing on the loop calls; `now` is the clock the shared answers are kept by.
 */
export function createCodeHost(rawDeps: PluginDeps, settle: ArmMergeSeams = {}, now: () => number = Date.now): CodeHost {
  const counter = createCallCounter({ now, log: rawDeps.log });
  const deps = countingDeps(rawDeps, counter);
  const gh = ghRunner(deps);
  const ghAsync = asyncGhRunner(deps);
  const restAsync = conditionalReads(ghAsync, counter);
  const snapshots = createPullSnapshots({ gh: ghAsync, now });
  const reviews = createReviewReads({ snapshots, now });
  /** The account `gh` acts as does not change while the board runs, so a login that was read is kept. */
  let ownLogin: string | null = null;
  /** The repository (`owner/name`) of the pull request at `url`, or none for an address that is no pull request. */
  const repositoriesOf = (url: string): string[] => { const pull = pullAt(url); return pull === null ? [] : [`${pull.owner}/${pull.repo}`]; };
  const { writing, writingAsync } = invalidatingWrites(snapshots);
  /** The repositories of the runs the addresses of failing checks name: a rerun changes the checks of the heads it reruns. */
  const rerunRepositories = (detailsUrls: readonly string[]): string[] => runsOf(detailsUrls).map(({ repo }) => repo);
  return {
    repoViewArgs,
    repoCloneArgs,
    readOwnLogin: async () => (ownLogin ??= await readOwnLoginAsync(ghAsync)),
    readPullFeedback: (url, self, alsoIgnore, reviewComments) => readPullFeedback(url, self, snapshots, deps.policy, alsoIgnore, reviewComments),
    readQueueFailure: (url, groupCommit) => readQueueFailureAsync(url, groupCommit, ghAsync),
    holdFromQueue: (url, on) => writingAsync(repositoriesOf(url), () => (on ? holdPullRequestAsync(url, ghAsync) : releasePullRequestAsync(url, ghAsync))),
    readDefaultBranchRed: (repository) => readDefaultBranchRedAsync(repository, ghAsync, deps.policy),
    readMergeFlow: (repository) => readMergeFlowAsync(repository, ghAsync),
    readReplies: (url, request) => readReplies(url, request, snapshots),
    readReviewState: (url, options) => reviews.state(url, deps.policy, options),
    peekReviewState: (url) => reviews.peek(url),
    readPullState: (url) => reviews.pullState(url),
    readMergedFindings: (url) => readMergedFindings(url, snapshots, restAsync),
    readClosedWork: (url) => readClosedWorkAsync(url, ghAsync),
    readOpenWork: (url) => readOpenWorkAsync(url, ghAsync),
    readPullRecord: (url) => readPullRecord(url, snapshots, deps.policy),
    openPullUrlsOf: (repository) => openPullUrlsOf(repository, snapshots),
    pullsNaming: (key, repositories) => pullsNamingAsync(key, repositories, ghAsync),
    openDependencyPulls: (repository) => openDependencyPulls(repository, snapshots),
    sweepRetargets: (sweep) => writingAsync(sweep.urls.flatMap(repositoriesOf), () => sweepRetargetsAsync(sweep, ghAsync)),
    stackMergeFactsOf: (url) => stackMergeFactsOfAsync(url, ghAsync),
    requestStackMerge: (request) => writingAsync([request.repo], () => requestStackMergeAsync(request, ghAsync)),
    readEqualPatchApproval: (url, head, reviewer) => readEqualPatchApproval(url, head, reviewer, ghAsync, gitPatchId((input) => deps.execAsync("git", ["patch-id", "--stable"], { input, timeoutMs: PATCH_ID_TIMEOUT_MS }))),
    readCiRun: (repository, runId) => readCiRunAsync(repository, runId, ghAsync),
    readBranchCi: (repository, branch, settled) => readBranchCi(repository, branch, settled, restAsync),
    readCheckLog: (detailsUrl) => readCheckLogAsync(detailsUrl, ghAsync, deps.log),
    rerunFailedChecks: (detailsUrls) => writingAsync(rerunRepositories(detailsUrls), () => rerunFailedChecksAsync(detailsUrls, ghAsync)),
    rerunRuns: (detailsUrls) => writingAsync(rerunRepositories(detailsUrls), () => rerunRunsAsync(detailsUrls, ghAsync)),
    runsInProgress: (detailsUrls, head) => runsInProgressAsync(detailsUrls, head, ghAsync),
    updateBranch: (url, expectedHead) => writingAsync(repositoriesOf(url), () => updateBranchAsync(url, expectedHead, ghAsync)),
    closePull: (url, comment) => writingAsync(repositoriesOf(url), () => closePullAsync(url, comment, ghAsync)),
    commentOnPull: (url, comment) => writingAsync(repositoriesOf(url), () => commentOnPullAsync(url, comment, ghAsync)),
    readReviewClaims: (repository, head) => readReviewClaims(repository, head, ghAsync),
    // The claim is written as the reviewer role: the environment it is given (the account folder and token the reviewer acts with) is laid over this process's for the one call.
    // The claim is a commit status the rollup lists, green and not required: it changes no check a reader judges, so the snapshot is kept.
    writeReviewClaim: (write) => writeReviewClaim(write, asyncGhRunner(deps, write.environment)),
    verdictDoor: VERDICT_DOOR,
    readChange: () => null,
    requestReview: (ref) => notYet("request a review", ref),
    // The arm, then the pull request read back: an arm that exited well is not "armed" (#1022), and a pull request that merged or was queued meanwhile has nothing left to arm and reads as armed.
    armMerge: (ref) => {
      const { repo, number } = pullOf(ref);
      return writing([repo], () => {
        armMergeOf({ repo, number, run: gh }, settle);
        return armedReasonOf({ repo, number, run: gh }) !== null;
      });
    },
    subscribe: () => () => undefined,
    readCallCounts: () => counter.read(),
    refreshPull: (url) => writing(repositoriesOf(url), () => undefined),
    wrapper: createWrapper(deps),
    repositories: createRepositories(deps),
    rows: createRows(deps.rows, rowsRunners(deps)),
  };
}
