// @ts-check
// module: pre-trusting a run's folders in Claude Code's own config, so its start shows no trust dialog nobody answers (A11-468)
//
// Since Claude Code 2.1.326, `--add-dir <dir>` asks "Is this a directory you created or one you trust?" for a directory its config holds no trust record for, even under
// `--dangerously-skip-permissions`. Every ticket gets a new state directory, so every new run stopped on that dialog. The pool made these folders, so before a start it
// records them as trusted, the way Claude Code itself records an answered dialog: `projects[<absolute path>].hasTrustDialogAccepted: true` in the global config
// (`$CLAUDE_CONFIG_DIR/.claude.json`, else `~/.claude.json`). An exact record for each directory satisfies both of Claude Code's checks: the exact key, and the walk up the parents.
//
// THE WRITE NEVER LOSES THE PERSON'S CONFIG. Every other key, and every other field of a project entry, is kept as it was. The file is written whole to a temp file beside it and
// renamed over, so a reader never sees half of it. A file that cannot be read or parsed, or whose `projects` is not an object, is never overwritten: the write throws, naming the path.
//
// NOR ANOTHER WRITER'S. Claude Code itself rewrites this file, by the same temp file and rename and with no lock (none in the 2.1.336 binary), and so may a second board. So the write is a
// compare-and-swap: just before the rename the file is read again, and if it is not what the change was made from, the temp file is dropped and the change is made again from what is there
// now, up to `SWAP_TRIES` times; after that the write gives up and changes nothing. What is left is the gap between that last read and the rename, two system calls, which no writer that
// takes no lock can close.
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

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
 * The pool's default pre-trust: the real config Claude Code reads, from `env`. In a test run (`AGENT_ORG_UNDER_TEST` set, to anything, by the rstest config) it writes nothing: a test that
 * builds a pool without its own `trustDirs` must never write the person's `~/.claude.json`. PURE: the function it returns does the I/O.
 */
export function defaultTrustDirs(env: Readonly<Record<string, string | undefined>>): (dirs: readonly string[]) => void {
  if (env.AGENT_ORG_UNDER_TEST !== undefined) return () => {};
  const path = claudeConfigPath(env);
  return (dirs) => {
    trustDirs(dirs, { path });
  };
}

/**
 * Record each of `dirs` as trusted in the Claude Code config at `path`, writing only when one is not yet, and never over another writer's change ({@link trySwap}). A missing file is
 * created holding only `projects`. Throws, naming the path and leaving the file as it is, when it cannot be read or parsed, its `projects` is not an object, or it changed under every
 * one of {@link SWAP_TRIES} tries. Returns whether it wrote.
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
 * One try: read the file, make the change, write it to a temp file, and rename that over the file only if the file still reads as it did. `"unchanged"` when every dir was trusted,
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

/** The global config Claude Code reads: `$CLAUDE_CONFIG_DIR/.claude.json` when that is set, else `~/.claude.json`. PURE. */
export function claudeConfigPath(env: Readonly<Record<string, string | undefined>>, home: string = homedir()): string {
  const dir = env.CLAUDE_CONFIG_DIR;
  return dir === undefined || dir === "" ? join(home, ".claude.json") : join(dir, ".claude.json");
}
