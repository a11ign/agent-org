// @ts-check
import { withinTime } from "../../install/time-limit.ts";
import { READ_RETRY_MS } from "../queue/start-reads.ts";
import { repoOf } from "../board-view/waits-on.ts";
import { openPulls } from "../board-view/view-types-and-filters.ts";
import type { PoolContext } from "../pool-context.ts";
import { log, messageOf } from "../pool-state.ts";
import type { Git } from "../worktree.ts";
import { type Generated, GENERATED_DECLARATION, parseGenerated, prefixedGenerated } from "./declared.ts";

/** How long the board keeps what it read of a repository's declaration before it reads it again. */
export const GENERATED_TTL_MS = 10 * 60_000;

/** The remote-tracking refs a default branch is read from, in order: the one the clone knows as its default, then the two names a default branch has. */
export const DEFAULT_BRANCH_REFS = ["origin/HEAD", "origin/main", "origin/master"] as const;

/** What the board kept of one repository: when it was last asked for (moved back after a read that failed, so it is read again sooner), and the files the declaration named (none when it could not be read). */
type Kept = Readonly<{ at: number; files: readonly Generated[] }>;

/** What each pool (its context) kept, by repository. */
const kept = new WeakMap<object, Map<string, Kept>>();

/**
 * The generated files `repo` declares, as the pool `ctx` last read them (A11-558); none for a repository not read yet or whose declaration could not be read. A DECLARATION THE BOARD CANNOT READ COUNTS AS NONE: a missing file, an unreadable clone and
 * a refused file each leave the repository with no generated files, so every file counts for overlap, and a bad declaration makes the board stricter, never looser.
 */
export const generatedOf = (ctx: PoolContext, repo: string): readonly Generated[] => keptFor(ctx).get(repo)?.files ?? [];

/** Every file the pool `ctx` has read a declaration of, repository-prefixed (`<repo>:<path>`) as the overlap names them. */
export const declaredPaths = (ctx: PoolContext): string[] => [...keptFor(ctx)].flatMap(([repo, { files }]) => prefixedGenerated(repo, files));

/**
 * The repositories of the pool `ctx` whose declaration is to be read now: those a queued or live run, or a run with a pull request open, works in, that this machine has a clone of, and that were never read or were read {@link GENERATED_TTL_MS}
 * ago (or {@link READ_RETRY_MS} ago, when the read failed). The time of the read is taken here, as it is begun, so the next pass does not ask again while it is out. The read is made beside the pass (`pool-start-reads.ts`), and the pass decides from what it last kept, so no start waits for git.
 */
export function takeGeneratedToRead(ctx: PoolContext): string[] {
  const at = ctx.now();
  const due = [...reposAtWork(ctx)].filter((repo) => ctx.settings.clones[repo] !== undefined && at - (keptFor(ctx).get(repo)?.at ?? -Infinity) >= GENERATED_TTL_MS);
  for (const repo of due) keptFor(ctx).set(repo, { at, files: generatedOf(ctx, repo) });
  return due;
}

/** Read the declaration of each of `repos` at once, for the pool `ctx`, and keep what each says. Never throws. */
export async function readGenerated(ctx: PoolContext, repos: readonly string[]): Promise<void> {
  const read = await Promise.all(repos.map(async (repo) => [repo, await readOne(ctx, repo)] as const));
  for (const [repo, files] of read) keptFor(ctx).set(repo, keptAfter(ctx.now(), files));
}

/** What to keep of a read made at time `at`: its `files`, or, for a read that failed (null), no files and a time that makes the repository due again after {@link READ_RETRY_MS} and not after {@link GENERATED_TTL_MS}. PURE. */
const keptAfter = (at: number, files: readonly Generated[] | null): Kept =>
  files === null ? { at: at - GENERATED_TTL_MS + READ_RETRY_MS, files: [] } : { at, files };

/** What the pool `ctx` kept, by repository. */
function keptFor(ctx: PoolContext): Map<string, Kept> {
  const found = kept.get(ctx) ?? new Map<string, Kept>();
  kept.set(ctx, found);
  return found;
}

/** The repositories the queued and live runs of the pool `ctx` work in, and those of the runs with a pull request still open. */
const reposAtWork = (ctx: PoolContext): Set<string> =>
  new Set(ctx.store.get().entries.filter((entry) => entry.phase !== "finished" || openPulls(entry).length > 0).flatMap((entry) => [repoOf(entry), ...(entry.repos ?? []), ...openPulls(entry).map(({ repo }) => repo)]).filter((repo): repo is string => typeof repo === "string"));

/** What the declaration of `repo` says in the clone the pool `ctx` has of it: its files, or null, with the reason said, when it could not be read or was refused. */
async function readOne(ctx: PoolContext, repo: string): Promise<readonly Generated[] | null> {
  try {
    return filesIn(ctx, repo, await withinTime(ctx.readMs, `the read of ${repo}'s ${GENERATED_DECLARATION}`, declarationText(ctx.git, ctx.settings.clones[repo])));
  } catch (err) {
    return none(ctx, repo, `could not be read: ${messageOf(err)}`);
  }
}

/** The files the declaration `text` of `repo` names, none when it has no declaration (null), or null when the declaration is refused, which the pool `ctx` says. */
function filesIn(ctx: PoolContext, repo: string, text: string | null): readonly Generated[] | null {
  if (text === null) return [];
  const declared = parseGenerated(text);
  return declared.ok ? declared.files : none(ctx, repo, `refused: ${declared.reason}`);
}

/** No answer for `repo`, because its declaration `why`: said once for the pool `ctx`, so the same reason is not logged again on the next read. Every file counts for overlap meanwhile. */
function none(ctx: PoolContext, repo: string, why: string): null {
  const said = `generated:${repo}:${why}`;
  if (!ctx.recordSaid.has(said)) log(`${repo}: ${GENERATED_DECLARATION} ${why}; every file counts for overlap`);
  ctx.recordSaid.add(said);
  return null;
}

/**
 * The text of the declaration on the default branch of the `clone` as the clone last fetched it, read by `git`, or null when the branch has none. It fetches nothing: the board's own fetches (a worktree's, a base merge's) keep the
 * clone's default branch current, and a read that fetched too would run beside them in the same clone. Throws when the clone cannot be read.
 */
async function declarationText(git: Git, clone: string): Promise<string | null> {
  const ref = await defaultRef(git, clone);
  const listed = (await git(clone, ["ls-tree", "--name-only", ref, "--", GENERATED_DECLARATION])).trim();
  return listed === "" ? null : git(clone, ["show", `${ref}:${GENERATED_DECLARATION}`]);
}

/** The first of {@link DEFAULT_BRANCH_REFS} the `clone` has, asked of `git`. Throws when it has none. */
async function defaultRef(git: Git, clone: string): Promise<string> {
  for (const ref of DEFAULT_BRANCH_REFS) if (await hasRef(git, clone, ref)) return ref;
  throw new Error(`the clone has none of ${DEFAULT_BRANCH_REFS.join(", ")}`);
}

/** Whether the `clone` has the `ref`, asked of `git`. */
const hasRef = (git: Git, clone: string, ref: string): Promise<boolean> => git(clone, ["rev-parse", "--verify", "--quiet", ref]).then(() => true, () => false);
