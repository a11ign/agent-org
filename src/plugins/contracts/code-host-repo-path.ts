// @ts-check
/**
 * One path of a repository as the code host reads it (code host contract 4.5, A11-505): a file's text, a directory's listing, or why there is neither.
 *
 * A TYPE FILE, with one constant and the order of a listing. `agent-org mcp`'s `repo_file` answers a person with it, through the board's `/api/repo-file` route, so a file of a repository the board works in is read as the workers'
 * GitHub identity, never over ssh. A read names its repository (`owner/name`), its path (empty for the root) and its ref (null for the host's default branch). A file whose bytes are not text, and a file over
 * {@link REPO_FILE_MAX_BYTES}, are named with their size and never answered as text. `missing` is the host's own "there is no such repository, path or ref"; a read the plugin could not make is null, never `missing`.
 */

/** The largest file a read downloads, in bytes (10 MiB): a larger one answers `too-large` and is not fetched. `repo_file` shows at most 200 KB of a file per call anyway. */
export const REPO_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** Where a read was made: the repository (`owner/name`), the path in it (empty for the root), and the ref (null for the host's default branch). */
export type RepoPathAt = Readonly<{ repository: string; path: string; ref: string | null }>;

/** One entry of a directory: its name, its path from the repository's root, what it is, and its size in bytes (0 for a directory or a submodule). */
export type RepoPathEntry = Readonly<{ name: string; path: string; type: "file" | "dir" | "symlink" | "submodule"; size: number }>;

/**
 * What one path of a repository holds: a UTF-8 text `file` with its blob's `sha` and its `text`; a `binary` file (its bytes hold a NUL or are not UTF-8), named but never answered; a `directory`'s entries, directories first and then by
 * name; `missing` when the host says there is no such repository, path or ref; or `too-large`, a file over {@link REPO_FILE_MAX_BYTES} that was not downloaded.
 */
export type RepoPathRead =
  | (RepoPathAt & Readonly<{ kind: "file"; sha: string; size: number; text: string }>)
  | (RepoPathAt & Readonly<{ kind: "binary"; sha: string; size: number }>)
  | (RepoPathAt & Readonly<{ kind: "directory"; entries: readonly RepoPathEntry[] }>)
  | (RepoPathAt & Readonly<{ kind: "missing" }>)
  | (RepoPathAt & Readonly<{ kind: "too-large"; sha: string; size: number }>);

/** The order a directory's entries are listed in: the `first` entry before the `second` when it is a directory and the other is not, else by name. PURE. */
export const entryOrder = (first: RepoPathEntry, second: RepoPathEntry): number =>
  Number(second.type === "dir") - Number(first.type === "dir") || first.name.localeCompare(second.name, "en");
