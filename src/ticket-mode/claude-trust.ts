// @ts-check
// module: making sure Claude Code trusts a run's folders before the run starts, so its start shows no trust dialog nobody answers (A11-468, A11-511)
//
// Since Claude Code 2.1.326, `--add-dir <dir>` asks "Is this a directory you created or one you trust?" for a directory with no trust record, even under `--dangerously-skip-permissions`.
// A record is `projects[<absolute path>].hasTrustDialogAccepted: true` in the global config (`$CLAUDE_CONFIG_DIR/.claude.json`, else `~/.claude.json`), and one on a parent covers every
// folder under it (2.1.337, probed on the host for A11-511). So the board trusts its two roots ({@link trustRoots}), not each run: per-run records were lost, because Claude Code rewrites
// the whole file from the copy it last read, and a process that read it before the board's write puts it back without the record (a lost update no lock here can stop). A root record is
// written once and is in every copy read after it. Before every start {@link ensureTrusted} reads the file back, writes once more when a folder is not trusted, and throws when it still is
// not, so Claude is never launched into the dialog (`pool-start.ts`); one that shows anyway is a defect the board names (`trust-defect.ts`).
//
// THE WRITE NEVER LOSES THE PERSON'S CONFIG. Every other key and field is kept. The file is written whole to a temp file and renamed over; one that cannot be read or parsed, or whose
// `projects` is not an object, is never overwritten. The write is a compare-and-swap: just before the rename the file is read again, and if another writer changed it the change is made
// again from what is there now, up to `SWAP_TRIES` times. That covers the board's own read-to-rename gap, not the lost update above, which the read-back is for.
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { TicketSettings } from "./settings.ts";

/** The permission bits of a file's mode. */
const PERMISSION_BITS = 0o777;
/** A new config is the owner's alone, as Claude Code makes it. */
const OWNER_ONLY = 0o600;

/** How many times a write that found the file changed under it makes its change again before it gives up. */
const SWAP_TRIES = 5;

/** Claude Code's global config, as far as trust goes: the rest of it is kept as it was read. */
export type ClaudeConfig = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The text of the file at `path`, or null when there is none. */
const textOf = (path: string): string | null => (existsSync(path) ? readFileSync(path, "utf8") : null);

const isLink = (path: string): boolean => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};

/** What a write may be told: `beforeSwap` runs between the temp file's write and the read that decides the swap, where a test puts another writer. */
export type TrustWrite = Readonly<{ path: string; beforeSwap?: () => void }>;

/**
 * The folders the board trusts once for every run (A11-511), from `settings`: the state directory's `tickets`, where each run's own directory is made, and the worktree root, where each
 * run's folder is. Every run folder the board makes lies under one of them (`pool-paths.ts`, `pool-state.ts`). PURE.
 */
export function trustRoots(settings: Pick<TicketSettings, "stateDir" | "worktreeRoot">): string[] {
  return [...new Set([join(settings.stateDir, "tickets"), settings.worktreeRoot].map((root) => resolve(root)))];
}

/**
 * The pool's default pre-trust: {@link ensureTrusted} on the real config Claude Code reads, from `env`, with the board's `roots`. In a test run (`AGENT_ORG_UNDER_TEST` set, to anything, by
 * the rstest config) it writes and checks nothing: a test that builds a pool without its own `trustDirs` must never write the person's `~/.claude.json`. PURE: the function it returns does the I/O.
 */
export function defaultTrustDirs(env: Readonly<Record<string, string | undefined>>, roots: readonly string[]): (dirs: readonly string[]) => void {
  if (env.AGENT_ORG_UNDER_TEST !== undefined) return () => {};
  const path = claudeConfigPath(env);
  return (dirs) => {
    ensureTrusted(dirs, { path, roots });
  };
}

/** Where {@link ensureTrusted} writes, and what it trusts: `afterWrite` runs after each write and before its read-back, where a test puts a writer that puts back an older copy. */
export type TrustCheck = Readonly<{ path: string; roots: readonly string[]; afterWrite?: () => void }>;

/**
 * Make sure Claude Code's config at `path` trusts each of `runDirs` (A11-511): write the records for them and the `roots` ({@link recordsFor}), call `afterWrite`, read the file back, and
 * check each is trusted by its own record or a parent's. A read-back that finds one is not (another writer put back an older copy) writes once more. Throws, naming each folder not trusted
 * and the path, when the second read-back still finds one; and throws as {@link trustDirs} does when the file cannot be written. The caller then does not start Claude.
 */
export function ensureTrusted(runDirs: readonly string[], { path, roots, afterWrite = () => {} }: TrustCheck): void {
  const check = { path, roots, afterWrite };
  const missing = untrustedAfterWrite(runDirs, check);
  const stillMissing = missing.length === 0 ? missing : untrustedAfterWrite(runDirs, check);
  if (stillMissing.length > 0) throw new Error(`Claude Code's config does not trust ${stillMissing.join(" or ")}: ${path} lost its trust records after a first write and a second`);
}

/** One write to `path` of the records for `runDirs` and the `roots`, then `afterWrite`, then the read-back, as {@link ensureTrusted} makes it: the folders of `runDirs` the config read back does not trust. */
function untrustedAfterWrite(runDirs: readonly string[], { path, roots, afterWrite }: Required<TrustCheck>): string[] {
  trustDirs(recordsFor(runDirs, roots), { path });
  afterWrite();
  const config = readConfig(path);
  return runDirs.map((dir) => resolve(dir)).filter((dir) => !isTrusted(config, dir));
}

/** The records a start writes for `runDirs`: each of `roots`, and each run folder under none of them. PURE. */
export function recordsFor(runDirs: readonly string[], roots: readonly string[]): string[] {
  return [...roots, ...runDirs.filter((dir) => !roots.some((root) => isUnder(dir, root)))];
}

/** Is `dir` the folder `root` or a folder under it? By path segment, so `/a/tickets` holds `/a/tickets/X` but not `/a/tickets-old/X`. PURE. */
export function isUnder(dir: string, root: string): boolean {
  const path = relative(resolve(root), resolve(dir));
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

/** Does `config` trust `dir`: is there a record with `hasTrustDialogAccepted: true` for it or for one of its parents, the walk Claude Code makes? False when there is no `projects`. PURE. */
export function isTrusted(config: ClaudeConfig, dir: string): boolean {
  const projects = isRecord(config.projects) ? config.projects : {};
  return foldersUp(dir).some((folder) => {
    const entry = projects[folder];
    return isRecord(entry) && entry.hasTrustDialogAccepted === true;
  });
}

/** `dir` as an absolute path, and each of its parents up to the root folder. PURE. */
function foldersUp(dir: string): string[] {
  const folders = [resolve(dir)];
  while (dirname(folders[folders.length - 1]) !== folders[folders.length - 1]) folders.push(dirname(folders[folders.length - 1]));
  return folders;
}

/** The config at `path`, read back. Throws naming the path when it cannot be read or parsed. */
function readConfig(path: string): ClaudeConfig {
  try {
    return parsed(textOf(path));
  } catch (err) {
    throw new Error(`${path}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
}

/**
 * Record each of `dirs` as trusted in the Claude Code config at `path`, writing only when one is not yet, and never over another writer's change ({@link trySwap}). A missing file is
 * created holding only `projects`. Throws, naming the path and leaving the file as it is, when it cannot be read or parsed, its `projects` is not an object, or it changed under every
 * one of {@link SWAP_TRIES} tries. `beforeSwap` runs before each swap's last read, for a test. Returns whether it wrote.
 */
export function trustDirs(dirs: readonly string[], { path, beforeSwap = () => {} }: TrustWrite): boolean {
  try {
    const target = fileOf(path);
    for (let tries = 0; tries < SWAP_TRIES; tries += 1) {
      const done = trySwap(target, dirs, beforeSwap);
      if (done !== "raced") return done === "written";
    }
    throw new Error(`it changed under each of ${SWAP_TRIES} tries to write it, so it was left as another writer left it`);
  } catch (err) {
    throw new Error(`${path}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
}

/**
 * The file the config is written to: `path` itself, or, when `path` is a symlink (a config kept in a dotfiles folder), the file it links to, so the rename never replaces the link. A link
 * to nothing throws: writing there would cut the link off from wherever its file is meant to be.
 */
function fileOf(path: string): string {
  if (!existsSync(path) && !isLink(path)) return path;
  if (!existsSync(path)) throw new Error("it is a symlink to nothing, so it was left as it is");
  return realpathSync(path);
}

/**
 * One try: read the file `target`, trust each of `dirs` in it, write it to a temp file, call `beforeSwap`, and rename the temp file over `target` only if it still reads as it did. `"unchanged"` when every dir was trusted,
 * `"written"`, or `"raced"` when another writer changed the file meanwhile, which leaves it as that writer left it.
 */
function trySwap(target: string, dirs: readonly string[], beforeSwap: () => void): "unchanged" | "written" | "raced" {
  const before = textOf(target);
  const { config, changed } = withTrusted(parsed(before), dirs);
  if (!changed) return "unchanged";
  const temp = join(dirname(target), `.claude.json.agent-org-${process.pid}-${Date.now()}.tmp`);
  const mode = before === null ? OWNER_ONLY : statSync(target).mode & PERMISSION_BITS;
  try {
    writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`, { mode });
    beforeSwap();
    if (textOf(target) !== before) {
      rmSync(temp, { force: true });
      return "raced";
    }
    renameSync(temp, target);
    return "written";
  } catch (err) {
    rmSync(temp, { force: true });
    throw err;
  }
}

/** The config `text` holds: none for no file. Throws when it is not a JSON object, so it is never overwritten. */
function parsed(text: string | null): ClaudeConfig {
  if (text === null) return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new Error(`it could not be read as JSON (${err instanceof Error ? err.message : String(err)}), so it was left as it is`, { cause: err });
  }
  if (!isRecord(value)) throw new Error("it does not hold a JSON object, so it was left as it is");
  return value;
}

/**
 * `config` with `projects[dir].hasTrustDialogAccepted = true` for each of `dirs`, as absolute paths. Every other key, and every other field of a project entry, is kept. A dir already
 * trusted is left alone, and `changed` says whether anything was added. Throws when `projects` is there and is not an object: what it holds is not this code's to replace. PURE.
 */
export function withTrusted(config: ClaudeConfig, dirs: readonly string[]): { config: ClaudeConfig; changed: boolean } {
  if (config.projects !== undefined && !isRecord(config.projects)) throw new Error("its `projects` is not a JSON object, so it was left as it is");
  const projects: Record<string, unknown> = isRecord(config.projects) ? { ...config.projects } : {};
  let changed = false;
  for (const dir of dirs.map((each) => resolve(each))) {
    const entry = projects[dir];
    if (isRecord(entry) && entry.hasTrustDialogAccepted === true) continue;
    projects[dir] = { ...(isRecord(entry) ? entry : {}), hasTrustDialogAccepted: true };
    changed = true;
  }
  return { config: changed ? { ...config, projects } : config, changed };
}

/** The global config Claude Code reads: `$CLAUDE_CONFIG_DIR/.claude.json` when `env` sets that, else `.claude.json` in `home`. PURE. */
export function claudeConfigPath(env: Readonly<Record<string, string | undefined>>, home: string = homedir()): string {
  const dir = env.CLAUDE_CONFIG_DIR;
  return dir === undefined || dir === "" ? join(home, ".claude.json") : join(dir, ".claude.json");
}
