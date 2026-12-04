// @ts-check
// module: pre-trusting a run's folders in Claude Code's own config, so its start shows no trust dialog nobody answers (A11-468)
//
// Since Claude Code 2.1.326, `--add-dir <dir>` asks "Is this a directory you created or one you trust?" for a directory its config holds no trust record for, even under
// `--dangerously-skip-permissions`. Every ticket gets a new state directory, so every new run stopped on that dialog. The pool made these folders, so before a start it
// records them as trusted, the way Claude Code itself records an answered dialog: `projects[<absolute path>].hasTrustDialogAccepted: true` in the global config
// (`$CLAUDE_CONFIG_DIR/.claude.json`, else `~/.claude.json`). An exact record for each directory satisfies both of Claude Code's checks: the exact key, and the walk up the parents.
//
// THE WRITE NEVER LOSES THE PERSON'S CONFIG. Every other key, and every other field of a project entry, is kept as it was. The file is written whole to a temp file beside it and
// renamed over, so a reader never sees half of it. A file that cannot be read or parsed is never overwritten: the write throws, naming the path.
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

/** The permission bits of a file's mode. */
const PERMISSION_BITS = 0o777;
/** A new config is the owner's alone, as Claude Code makes it. */
const OWNER_ONLY = 0o600;

/** Claude Code's global config, as far as trust goes: the rest of it is kept as it was read. */
export type ClaudeConfig = Readonly<Record<string, unknown>>;

/** The global config Claude Code reads: `$CLAUDE_CONFIG_DIR/.claude.json` when that is set, else `~/.claude.json`. PURE. */
export function claudeConfigPath(env: Readonly<Record<string, string | undefined>>, home: string = homedir()): string {
  const dir = env.CLAUDE_CONFIG_DIR;
  return dir === undefined || dir === "" ? join(home, ".claude.json") : join(dir, ".claude.json");
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `config` with `projects[dir].hasTrustDialogAccepted = true` for each of `dirs`, as absolute paths. Every other key, and every other field of a project entry, is kept. A dir already
 * trusted is left alone, and `changed` says whether anything was added. PURE.
 */
export function withTrusted(config: ClaudeConfig, dirs: readonly string[]): { config: ClaudeConfig; changed: boolean } {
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

/** The config at `path`: none when the file is missing. Throws, naming the path, when it cannot be read or is not a JSON object, so it is never overwritten. */
function readConfig(path: string): ClaudeConfig {
  if (!existsSync(path)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`${path} could not be read as JSON (${err instanceof Error ? err.message : String(err)}), so it was left as it is`, { cause: err });
  }
  if (!isRecord(parsed)) throw new Error(`${path} does not hold a JSON object, so it was left as it is`);
  return parsed;
}

/**
 * The file the config is written to: `path` itself, or, when `path` is a symlink (a config kept in a dotfiles folder), the file it links to, so the rename never replaces the link. A link
 * to nothing throws: writing there would cut the link off from wherever its file is meant to be.
 */
function fileOf(path: string): string {
  if (!existsSync(path) && !isLink(path)) return path;
  if (!existsSync(path)) throw new Error(`${path} is a symlink to nothing, so it was left as it is`);
  return realpathSync(path);
}

const isLink = (path: string): boolean => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};

/** Write `config` to `path` whole: to a temp file beside it, with the mode the file had (owner-only for a new one), then renamed over it. A temp file whose write or rename fails is removed. */
function writeConfig(path: string, config: ClaudeConfig): void {
  const target = fileOf(path);
  const temp = join(dirname(target), `.claude.json.agent-org-${process.pid}-${Date.now()}.tmp`);
  const mode = existsSync(target) ? statSync(target).mode & PERMISSION_BITS : OWNER_ONLY;
  try {
    writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`, { mode });
    renameSync(temp, target);
  } catch (err) {
    rmSync(temp, { force: true });
    throw err;
  }
}

/**
 * Record each of `dirs` as trusted in the Claude Code config at `path`, writing only when one is not yet. A missing file is created holding only `projects`. Throws, naming the
 * path, when the file cannot be read or parsed: it is then left as it is. Returns whether it wrote.
 */
export function trustDirs(dirs: readonly string[], { path }: { path: string }): boolean {
  const { config, changed } = withTrusted(readConfig(path), dirs);
  if (changed) writeConfig(path, config);
  return changed;
}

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
