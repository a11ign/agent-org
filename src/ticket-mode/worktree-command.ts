#!/usr/bin/env node
// @ts-check
// command: ticket:worktree -- a ticket-mode worker makes its worktree in the repository it chose: `ticket:worktree <repo> [--from <branch> [--step <n>]]`
//
// THE WORKER CHOOSES THE REPOSITORY WHEN NONE IS PLANNED OR DEFAULTED FROM ITS PROJECT (A11-116); THIS MAKES THE CHOICE SAFE. A worker reads its ticket and decides where the work lands, which a model can do
// from what a ticket says (a repository named in its environment section, a URL path, a component) and a rule cannot. Making the worktree stays in
// code, so every worker gets the same branch rules: the ticket's own branch, from the remote's default branch, never somebody else's existing
// branch, and the same worktree again on a retry (`worktree.ts`). The ticket and its branch arrive in the environment the pool starts the
// worker with, so a worker names only the repository.
import { existsSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { HOST_FILE_ENV, readTicketSettings, type TicketSettings } from "./settings.ts";
import { stackBaseFile, writeStackBase } from "./stack-rebase.ts";
import { stepBranchOf } from "./board-view/plan-steps.ts";
import { addWorktree, reuseWorktree, worktreePath, type Git, type Prepared } from "./worktree.ts";

/**
 * The variables the pool starts a worker with: its ticket, the ticket's branch, and the host file. The host file has its own name rather than
 * `AGENT_ORG_HOST`, because the worker's shell reads the person's profile, which may set that one (measured 2026-10-13: a profile's
 * `export AGENT_ORG_HOST=...` replaced the value the pool gave the pane).
 */
export const TICKET_ENV = Object.freeze({ key: "AGENT_ORG_TICKET", branch: "AGENT_ORG_TICKET_BRANCH", host: "AGENT_ORG_TICKET_HOST" });

/** A branch name `--from` takes: no leading `-`, which git would read as an option, and no characters a branch name never has. */
const BRANCH = /^[\w.][\w./-]*$/;

export async function main(argv: string[], env: Record<string, string | undefined>,
  settings: () => TicketSettings = () => readTicketSettings({ [HOST_FILE_ENV]: env[TICKET_ENV.host] ?? env[HOST_FILE_ENV] })): Promise<{ code: number; out: string }> {
  const [repo, ...rest] = argv;
  const key = env[TICKET_ENV.key];
  const own = env[TICKET_ENV.branch];
  const options = optionsOf(rest);
  if (!repo || options === null) {
    return { code: 2, out: "usage: ticket:worktree <repo> [--from <branch> [--step <n>]]" };
  }
  if (!key || !own) return { code: 2, out: `ticket:worktree: ${TICKET_ENV.key} and ${TICKET_ENV.branch} are unset; it runs inside a ticket-mode worker` };
  const { from, step } = options;
  const branch = workBranchOf(own, step);
  try {
    const current = settings();
    const made = await makeWorktree(repo, { settings: current, key, branch, ...(from ? { from } : {}) });
    // A worktree made from a stacked branch records what it was branched from, so agent-org can rebase it onto that branch later (A11-116).
    if (from !== undefined && made.sha !== undefined) writeStackBase(stackBaseFile(current, key), { repo, branch: from, sha: made.sha });
    return { code: 0, out: `worktree for ${repo}: ${made.path} (branch ${branch}, from ${made.base}). Work and commit only there.` };
  } catch (err) {
    return { code: 1, out: `ticket:worktree: ${String((err as Error)?.message ?? err).split("\n")[0]}` };
  }
}

/** The options of the command: the branch to make the worktree from, and the plan step that is stacked on it. */
type TicketOptions = Readonly<{ from?: string; step?: number }>;

/** Whether `name` is a branch name `--from` takes, which is not a flag. */
const isBranch = (name: string | undefined): name is string => name !== undefined && BRANCH.test(name);

/**
 * The options `rest` holds, the arguments after the repository: none, `--from <branch>`, or `--from <branch> --step <n>` with `n` the number of a plan step after the first (A11-557). Null when `rest` holds anything else. PURE.
 */
function optionsOf(rest: readonly string[]): TicketOptions | null {
  const [flag, from, ...step] = rest;
  if (rest.length === 0) return {};
  if (flag !== "--from" || !isBranch(from)) return null;
  return step.length === 0 ? { from } : stepOptionOf(from, step);
}

/** The options of `--from <branch>` (`from`) with the words that follow it, `step`: `--step <n>` and nothing else, or null. PURE. */
function stepOptionOf(from: string, step: readonly string[]): TicketOptions | null {
  const [flag, number, ...more] = step;
  const named = flag === "--step" && more.length === 0 && /^\d+$/.test(number ?? "");
  return named && Number(number) >= 2 ? { from, step: Number(number) } : null;
}

/**
 * The branch a worker works on: the ticket's own, `own`, or, for plan step `step` stacked on the step before it, a branch of its own, so the lower step's branch stays put while its pull request is reviewed (A11-557). PURE.
 */
const workBranchOf = (own: string, step: number | undefined): string => (step === undefined ? own : stepBranchOf(own, step));

/**
 * The worktree for `repo` in this ticket's folder: made on the ticket's branch, from `from` when it is given and the default branch otherwise,
 * or the one an earlier run of the ticket left. REFUSES a repository the host file does not list, naming the ones it does.
 */
export async function makeWorktree(repo: string, { settings, key, branch, from, git }: { settings: TicketSettings; key: string; branch: string; from?: string; git?: Git }): Promise<Prepared> {
  const clone = settings.clones[repo];
  if (clone === undefined) {
    throw new Error(`${repo} is not one of this machine's repositories (${Object.keys(settings.clones).join(", ")}). `
      + "If the fix belongs in another repository, write a wrong-repo outcome naming it as owner/repo: the board clones a repository of the organisation and starts you again in it.");
  }
  const where = { repo, clone, path: worktreePath(settings.worktreeRoot, key, repo), branch };
  return existsSync(where.path) ? reuseWorktree({ ...where, ...(from ? { from } : {}) }, git) : addWorktree({ ...where, ...(from ? { from } : {}) }, git);
}

if (import.meta.url === pathToFileURL(process.argv[1] ? realpathSync(process.argv[1]) : "").href) {
  main(process.argv.slice(2), process.env).then(({ code, out }) => {
    (code === 0 ? process.stdout : process.stderr).write(`${out}\n`);
    process.exit(code);
  });
}
