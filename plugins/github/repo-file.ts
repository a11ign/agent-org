/**
 * One path of a repository as GitHub's contents API reads it (code host contract 4.5, A11-505): a file's text, a directory's listing, or why there is neither.
 *
 * ONE GET THROUGH THE PLUGIN'S `gh`, as the workers' GitHub App: `gh api -H "Accept: application/vnd.github.object" repos/<owner>/<name>/contents/<path>[?ref=<ref>]`. The object media type is the one GitHub answers for a file
 * of 1 to 100 MB (the default answers it with a 403), and it answers a directory as `{ entries }`. A submodule in a directory is listed by GitHub as a `file` of size 0, so it is listed so. The ref goes IN THE ADDRESS'S QUERY, never as `-f ref=`: a field flag makes `gh api` a POST, which `isRead`
 * (`gh.ts`) counts as a write the client never tries again. Each path segment and the ref are percent-encoded.
 *
 * An answer with `entries` is a directory; any other object answer is a file, a symlink GitHub did not follow (answered as a file whose text is its target, which is what git stores for it), or a submodule (answered as `binary`: it holds no text,
 * only the commit it points at, its `sha`). A file's `content` is base64. The contents API answers a file over 1 MB with no content (`encoding: "none"`), and the plugin then GETs the same address again with the raw media type. A file
 * over `REPO_FILE_MAX_BYTES` is not downloaded. A file whose bytes hold a NUL or are not UTF-8 is `binary`, and its text is never answered.
 *
 * GitHub's 404 ("Not Found", "No commit found for the ref") is `missing`. Any other failure, and an answer of a shape this does not read, is null: "could not ask", never "there is no such path".
 */
import type { RepoPathAt, RepoPathEntry, RepoPathRead } from "../../src/plugins/contracts/code-host-repo-path.ts";
import { type AsyncGh, GhFailure } from "./gh.ts";

/** What a read asks for: the repository (`owner/name`), the path (empty for the root), and the ref (undefined for the default branch). */
export type RepoPathAsk = Readonly<{ repository: string; path: string; ref: string | undefined }>;

/** The contract's largest file a read downloads (`REPO_FILE_MAX_BYTES` in `code-host-repo-path.ts`, 10 MiB), held here because a plugin imports core's types only. */
export const REPO_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** The media type that asks the contents API for a file's bytes as they are. */
const RAW = "Accept: application/vnd.github.raw";
/** The media type every first read is made with: the only one, besides raw, the contents API answers for a file of 1 to 100 MB (with no content), and one that answers a directory as `{ type: "dir", entries }`. */
const OBJECT = "Accept: application/vnd.github.object";

/** What GitHub prints for an answer of 404: no such repository, path or ref, or one the App cannot see. */
const NOT_FOUND = /\(HTTP 404\)/;

const ENTRY_TYPES: ReadonlySet<unknown> = new Set<RepoPathEntry["type"]>(["file", "dir", "symlink", "submodule"]);

type ContentsItem = Readonly<{ entries?: unknown; type?: unknown; name?: unknown; path?: unknown; size?: unknown; sha?: unknown; content?: unknown; encoding?: unknown; target?: unknown }>;
type ListedItem = ContentsItem & Readonly<{ type: RepoPathEntry["type"]; name: string; path: string }>;

const isText = (value: unknown): value is string => typeof value === "string";
/** The contract's order of a listing (`entryOrder` in `code-host-repo-path.ts`): the `first` entry before the `second` when it is a directory and the other is not, else by name. PURE. */
const entryOrder = (first: RepoPathEntry, second: RepoPathEntry): number => Number(second.type === "dir") - Number(first.type === "dir") || first.name.localeCompare(second.name, "en");
const isSize = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isListed = (item: ContentsItem): item is ListedItem => isText(item.name) && isText(item.path) && ENTRY_TYPES.has(item.type);
const atOf = ({ repository, path, ref }: RepoPathAsk): RepoPathAt => ({ repository, path, ref: ref ?? null });

/**
 * ONE PATH, AS `asked`, read through `gh`, or null for "could not ask". A 404 is `missing`. A file over {@link REPO_FILE_MAX_BYTES} is `too-large` and is not downloaded; a file over the contents API's 1 MB is fetched again raw. PURE
 * over `gh`.
 */
export async function readRepoPathAsync(asked: RepoPathAsk, gh: AsyncGh): Promise<RepoPathRead | null> {
  try {
    return await readAt(asked, gh);
  } catch (error) {
    return error instanceof GhFailure && NOT_FOUND.test(error.stderr) ? { ...atOf(asked), kind: "missing" } : null;
  }
}

/** The read of `asked` through `gh`: a directory from an answer that lists `entries` (or is a list), a file from any other object answer, null for any other. THROWS what `gh` throws, and a parse error. */
async function readAt(asked: RepoPathAsk, gh: AsyncGh): Promise<RepoPathRead | null> {
  const address = contentsAddress(asked);
  const answer = JSON.parse(await gh(["api", "-H", OBJECT, address])) as unknown;
  if (answer === null || typeof answer !== "object") return null;
  const listed = Array.isArray(answer) ? answer : (answer as ContentsItem).entries;
  if (Array.isArray(listed)) return directoryOf(atOf(asked), listed as readonly ContentsItem[]);
  return itemOf(atOf(asked), answer as ContentsItem, () => gh(["api", "-H", RAW, address]));
}

/** The contents API's address of `path` in `repository` at `ref`: each path segment and the ref percent-encoded, and the ref in the query. PURE. */
export function contentsAddress({ repository, path, ref }: RepoPathAsk): string {
  const segments = path.split("/").filter((segment) => segment !== "").map(encodeURIComponent);
  const below = segments.length === 0 ? "" : `/${segments.join("/")}`;
  return `repos/${repository}/contents${below}${ref === undefined ? "" : `?ref=${encodeURIComponent(ref)}`}`;
}

/** The listing of the `items` of the directory `at`, directories first and then by name, or null when an item is not one the API lists. PURE. */
function directoryOf(at: RepoPathAt, items: readonly ContentsItem[]): RepoPathRead | null {
  if (!items.every(isListed)) return null;
  const entries = items.map(({ name, path, type, size }): RepoPathEntry => ({ name, path, type, size: isSize(size) ? size : 0 }));
  return { ...at, kind: "directory", entries: entries.sort(entryOrder) };
}

/**
 * The read of the one `item` at `at`: a file (decoded from base64, or from `raw` when the API sent no content), a symlink GitHub did not follow, whose blob is its target, or a submodule, named by the commit it points at. Null for a
 * shape this does not read.
 */
async function itemOf(at: RepoPathAt, item: ContentsItem, raw: () => Promise<string>): Promise<RepoPathRead | null> {
  const { type, sha, size } = item;
  if (!isText(sha) || !isSize(size)) return null;
  if (type === "symlink" && isText(item.target)) return { ...at, kind: "file", sha, size: Buffer.byteLength(item.target), text: item.target };
  if (type === "submodule") return { ...at, kind: "binary", sha, size };
  if (type !== "file") return null;
  if (size > REPO_FILE_MAX_BYTES) return { ...at, kind: "too-large", sha, size };
  const text = item.encoding === "base64" && isText(item.content) ? textOf(Buffer.from(item.content, "base64")) : rawTextOf(await raw());
  return text === null ? { ...at, kind: "binary", sha, size } : { ...at, kind: "file", sha, size, text };
}

/** `bytes` as UTF-8 text, or null when they hold a NUL or are not UTF-8. PURE. */
export const textOf = (bytes: Uint8Array): string | null => (bytes.includes(0) ? null : strictUtf8(bytes));

/** `bytes` decoded as UTF-8, or null when they are not UTF-8. PURE. */
function strictUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * The `raw` answer's text, or null when it is not text. `gh`'s output reaches this already decoded as UTF-8, so bytes that were not UTF-8 are U+FFFD by now: a NUL or a U+FFFD is read as binary. A text file that holds U+FFFD itself is
 * read as binary too, which names it rather than answer it. PURE.
 */
function rawTextOf(raw: string): string | null {
  return raw.includes("\u0000") || raw.includes("�") ? null : raw;
}
