#!/usr/bin/env node
// @ts-check
// command: ticket:stack-live-check -- prove the stacked-pull-request retarget on GitHub before merge: a scratch branch stands in for the default branch, A is
// merged into it, stacked B is retargeted by the same sweep the board runs, and B's base is read back. Removes every branch and pull request it made, even when
// a step fails. Run it from the branch you want proved. Its one reading of GitHub is as the workers' account, the one the board's sweep acts as.
//
// Usage: agent-org ticket:stack-live-check [--repo <owner/repo>]   (default a11ign/agent-org)
//
// THE COMMAND LIVES IN THE PLUGIN (A11-160): it is all GitHub, and the command table (`src/commands.ts`) names it by its path. It runs `gh` through the plugin's own runner, with a
// real async `spawn` for `deps.execAsync` (`command-exec.ts`), since a plugin imports core's types only (ADR 0001).
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { commandExecAsync } from "./command-exec.ts";
import { asyncGhRunner } from "./gh.ts";
import { runLiveCheck } from "./stack-live-check.ts";

const DEFAULT_REPO = "a11ign/agent-org";
const REFUSED = 2;
const USAGE = "agent-org ticket:stack-live-check [--repo <owner/repo>]";

if (import.meta.url === pathToFileURL(process.argv[1] ? realpathSync(process.argv[1]) : "").href) await runCommand(process.argv.slice(2));

/** Reads `args`, and sets the exit code: 0 when the live check passed, 1 when it did not, and `REFUSED` for `args` the command does not read. */
async function runCommand(args: string[]): Promise<void> {
  const unknown = args.filter((arg, index) => arg.startsWith("-") && arg !== "--repo" && !(index > 0 && args[index - 1] === "--repo"));
  if (unknown.length > 0) refuse(`${USAGE}: ${unknown[0]} is not a flag this command reads`);
  else await checkRepoOf(args);
}

/** Runs the live check on the repository `args` name, or the default one, and sets the exit code from what it said. */
async function checkRepoOf(args: string[]): Promise<void> {
  const at = args.indexOf("--repo");
  const repo = at === -1 ? DEFAULT_REPO : args[at + 1] ?? "";
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    refuse(`agent-org ticket:stack-live-check: --repo ${repo} is not owner/repo`);
    return;
  }
  const passed = await runLiveCheck({ repo, runId: Date.now().toString(36), gh: asyncGhRunner({ execAsync: commandExecAsync }), log: (line) => console.log(line) });
  process.exitCode = passed ? 0 : 1;
}

/** Says `message` on standard error and sets the exit code to `REFUSED`. */
function refuse(message: string): void {
  console.error(message);
  process.exitCode = REFUSED;
}
