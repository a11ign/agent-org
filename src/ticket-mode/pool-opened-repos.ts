// @ts-check
/**
 * Which of the pull requests a run's record holds the board watches as the run's own: only those in a repository the run works in (A11-550).
 *
 * A FIXTURE ADDRESS REACHED A RUN'S RECORD (A11-495, 2026-12-05): `https://github.com/x/nbl-ui-netbox/pull/1` was copied onto the run and watched for 13 hours, while the run's real pull request was not read. The hook now records only an address a
 * creating command printed on a line of its own (`opened-record.ts`). This is the second check, made by the board, which alone knows a ticket's repositories: an address in a repository that is no clone of this host, or none of the ticket's own,
 * is not put on the run. The record keeps it, and it is checked again on every read.
 */
import { cloneKeyForRepository, warmOrigins } from "./reviewer-port.ts";
import type { OpenedPull } from "./opened-record.ts";
import type { PoolContext } from "./pool-context.ts";
import { log, messageOf } from "./pool-state.ts";
import type { Entry } from "./queue/queue-entries-and-outcomes.ts";

/** The pull requests of a record split by whether the board watches them, and why not for the others. */
export type OpenedSplit = Readonly<{ kept: readonly OpenedPull[]; refused: readonly Readonly<{ pull: OpenedPull; why: string }>[] }>;

type Clones = PoolContext["settings"]["clones"];

/** The clone key of a repository (`owner/name`) on this host, or undefined when it is none. */
export type CloneMapper = (repository: string) => string | undefined;

/**
 * The pull requests of `pulls` the board watches as `entry`'s own, and the log saying, once for each run and address, which it does not. Every read checks again: an address in a repository whose worktree the pool has not seen yet is refused now and kept
 * once `entry.repos` holds it. When the repository of a clone cannot be mapped (the reviewer's gate does not load), nothing is refused: an unknown is not a refusal, and the log says the address was not checked. `ctx` is the pool's.
 */
export async function watchableOpened(ctx: PoolContext, entry: Entry, pulls: readonly OpenedPull[]): Promise<readonly OpenedPull[]> {
  if (pulls.length === 0) return pulls;
  const split = await splitOrUnchecked(ctx, entry, pulls);
  if (split === null) return pulls;
  for (const { pull, why } of split.refused) {
    sayOnce(ctx, `${entry.ticket.key}: refused ${pull.url}`, `${entry.batch ?? entry.ticket.key}: ${pull.url} is in the record of pull requests the run opened, but ${why}, so the board does not watch it`);
  }
  return split.kept;
}

/** {@link splitOpened} of `pulls` over `entry`'s repositories, or null (said once in `ctx`'s log) when the host's clones cannot be mapped to repositories. */
async function splitOrUnchecked(ctx: PoolContext, entry: Entry, pulls: readonly OpenedPull[]): Promise<OpenedSplit | null> {
  try {
    return splitOpened(pulls, sameCheckouts(ctx.settings.clones, repositoriesOfTicket(entry)), await hostMapper(ctx));
  } catch (err) {
    sayOnce(ctx, `${entry.ticket.key}: unchecked`, `${entry.batch ?? entry.ticket.key}: the repositories of the pull requests it opened could not be mapped to this machine's clones (${messageOf(err).split("\n")[0]}), so they were not checked and are watched`);
    return null;
  }
}

/** The clones a ticket works in: the clones of its worktrees (`repos`), and the ones its plan (`plannedRepo`) and its project (`projectRepo`) name, when they are set. PURE. */
export const repositoriesOfTicket = ({ repos, plannedRepo, projectRepo }: Pick<Entry, "repos" | "plannedRepo" | "projectRepo">): readonly string[] =>
  [...new Set([...repos, ...(plannedRepo === null || plannedRepo === undefined ? [] : [plannedRepo]), ...(projectRepo === null || projectRepo === undefined ? [] : [projectRepo])])];

/** `keys` and every other key of `clones` that names the same checkout: a host may list one folder under two keys (`.github` and `github`), and a pull request is in the ticket's repository whichever of them the board maps its address to. PURE. */
export function sameCheckouts(clones: Clones, keys: readonly string[]): readonly string[] {
  const paths = new Set(keys.flatMap((key) => (clones[key] === undefined ? [] : [clones[key]])));
  return [...new Set([...keys, ...Object.keys(clones).filter((key) => paths.has(clones[key]))])];
}

/**
 * Split `pulls` into those the board watches and those it refuses. `cloneOf` answers the clone key a repository (`owner/name`) is the checkout of on this host, or undefined when it is none. A pull request is refused when its repository is no
 * clone of this host, and, when the ticket has repositories (`ticketClones` is not empty), when its clone is not one of them. A ticket with none yet (its worker has made no worktree) is held to the first rule alone. PURE.
 */
export function splitOpened(pulls: readonly OpenedPull[], ticketClones: readonly string[], cloneOf: CloneMapper): OpenedSplit {
  const kept: OpenedPull[] = [];
  const refused: { pull: OpenedPull; why: string }[] = [];
  for (const pull of pulls) {
    const clone = cloneOf(pull.repo);
    if (clone === undefined) refused.push({ pull, why: `${pull.repo} is not a repository this machine has a clone of` });
    else if (ticketClones.length > 0 && !ticketClones.includes(clone)) refused.push({ pull, why: `${pull.repo} is not one of its repositories (${ticketClones.join(", ")})` });
    else kept.push(pull);
  }
  return { kept, refused };
}

/** The mapper of the clones in `ctx`'s settings: each clone's repository is read from its declaration or its `origin`. THROWS when the reviewer's gate does not load. */
async function hostMapper(ctx: PoolContext): Promise<CloneMapper> {
  const { clones } = ctx.settings;
  const remote = await warmOrigins(clones);
  return (repository) => cloneKeyForRepository(clones, repository, remote);
}

/** Say `line` in the log once for each `said`, which `ctx` remembers. */
function sayOnce(ctx: PoolContext, said: string, line: string): void {
  if (ctx.recordSaid.has(said)) return;
  ctx.recordSaid.add(said);
  log(line);
}
