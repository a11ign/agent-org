#!/usr/bin/env node
// @ts-check
// command: session:claim -- the person's own interactive session claims the checkout it stands in, so `pr:open` can label its pull request (A11-464)
//
// `pr:open` labels every pull request with the session that owns it, and a create that names no owner is refused (#4386). A ticket run is its own owner and a
// row's session is named by its row, but a Claude session the person talks to in a terminal is neither: it had no legitimate way to be an owner, and the person
// opened the pull request from a link. This writes the tree's `.a11y-owner` stamp through `stampWorktree`, the writer `row-claim claim` uses, naming the
// reserved owner `interactive`. Nobody writes the file by hand.
//
// IT REFUSES a ticket run (`AGENT_ORG_TICKET` is set: a run owns its pull request already, and cannot be the person's session), a checkout whose `origin` is no
// repository the project declares, and a tree another session stamped. A session that does none of this stays unstamped, and `pr:open` refuses it as before.
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { refuseUnknownFlags } from "./lib/cli-flags.ts";
import { sandboxGitEnv } from "./lib/git-env.ts";
import { SESSION_PREFIX } from "./project-vocabulary.ts";
import { homeProjectDeclaration } from "./project-config.ts";
import { originRepoOf } from "./pr-open.ts";
import { TICKET_ENV } from "./ticket-mode/worktree-command.ts";
import { INTERACTIVE_SESSION, OWNER_FILE, stampWorktree, worktreeOwner } from "./worktree-owner.ts";

/** What `sessionClaim` reads and writes, each a seam a test replaces. */
export type ClaimDeps = Readonly<{
  env: Readonly<Record<string, string | undefined>>;
  tree: string;
  git: (args: string[]) => string;
  code: readonly { key: string; repo: string }[];
  owner: (tree: string) => string | null;
  stamp: (tree: string, session: string) => void;
}>;

/** The claim's outcome: the line to print, and whether the tree is now the interactive session's. */
export type ClaimResult = Readonly<{ ok: boolean; message: string }>;

/** Claims `deps.tree` for the person's interactive session, or says why it cannot. Writes the stamp only on success. */
export function sessionClaim(deps: ClaimDeps): ClaimResult {
  const refused = (why: string): ClaimResult => ({ ok: false, message: `session:claim: REFUSED -- ${why} Nothing was stamped.` });
  if (deps.env[TICKET_ENV.key]) {
    return refused(`this is a ticket run (${deps.env[TICKET_ENV.key]}), which owns its pull request already; only the person's own interactive session claims a tree.`);
  }
  if (deps.env.A11Y_SESSION) {
    return refused(`\`A11Y_SESSION\` names \`${deps.env.A11Y_SESSION}\`, so this is a named session of the org, not the person's own interactive one.`);
  }
  const repo = originRepoOf(deps.git, deps.code);
  if (repo === undefined) {
    return refused("this checkout's `origin` is no repository the project declares, so there is no pull request to own.");
  }
  const current = deps.owner(deps.tree);
  if (current !== null && current !== INTERACTIVE_SESSION) {
    return refused(`${OWNER_FILE} already names \`${current}\`, so this tree is that session's.`);
  }
  deps.stamp(deps.tree, INTERACTIVE_SESSION);
  return { ok: true, message: `session:claim: ${deps.tree} is the interactive session's (${INTERACTIVE_SESSION}) in ${repo}; \`pr:open\` labels its pull request \`${SESSION_PREFIX}${INTERACTIVE_SESSION}\`.` };
}

function main() {
  refuseUnknownFlags([], { entry: import.meta.url, command: "agent-org session:claim" });
  const tree = process.cwd();
    const result = sessionClaim({ env: process.env, tree, git: gitIn(tree), code: homeProjectDeclaration().code, owner: worktreeOwner, stamp: stampWorktree });
  (result.ok ? process.stdout : process.stderr).write(`${result.message}\n`);
  if (!result.ok) process.exitCode = 2;
}

const gitIn = (cwd: string) => (args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8", env: sandboxGitEnv() }).trim();

if (import.meta.url === pathToFileURL(process.argv[1] ? realpathSync(process.argv[1]) : "").href) main();
