// @ts-check
import { attempt } from "../../lib/attempt.ts";

/** Where a repository declares its generated files, relative to its root: the files no two tickets contest, because a command rebuilds each from the tree (A11-558). Nothing is built in, and a file not declared counts for overlap as it always did. */
export const GENERATED_DECLARATION = ".agent-org/generated.json";

/** One generated file: its path relative to the repository root, and the shell command a worker runs at that root to rebuild it. */
export type Generated = Readonly<{ path: string; regenerate: string }>;

/** What reading a declaration gave: the files it names, or why it was refused. */
export type Declaration = Readonly<{ ok: true; files: readonly Generated[] }> | Readonly<{ ok: false; reason: string }>;

/**
 * Read the `text` of `.agent-org/generated.json`, `{ "generated": [ { "path": "eslint-suppressions.json", "regenerate": "<command>" } ] }`. Refused, with a reason and no throw, for invalid JSON, a missing `generated` list, an entry without a
 * `path` or a `regenerate` command, and a path that is not one file inside the repository (absolute, with `..`, a directory, or a pattern). One bad entry refuses the whole file, so a half-read declaration never decides an overlap. PURE.
 */
export function parseGenerated(text: string): Declaration {
  const parsed = attempt(() => JSON.parse(text) as unknown);
  if (!parsed.ok) return { ok: false, reason: "it is not valid JSON" };
  if (!isObject(parsed.value) || !Array.isArray(parsed.value.generated)) return { ok: false, reason: "it has no `generated` list" };
  return filesOf(parsed.value.generated);
}

/** The declared files of `repo` as the overlap names them, `<repo>:<path>`, one for each of `files`. PURE. */
export const prefixedGenerated = (repo: string, files: readonly Generated[]): string[] => files.map(({ path }) => `${repo}:${path}`);

/** Whether `value` is a plain object, and not null or an array. PURE. */
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The files of the `items` of a `generated` list, or the reason the first bad one is refused. PURE. */
function filesOf(items: readonly unknown[]): Declaration {
  const entries = items.map((item, at) => entryOf(item, at));
  const refusal = entries.find((entry): entry is string => typeof entry === "string");
  return refusal === undefined ? { ok: true, files: entries.filter((entry): entry is Generated => typeof entry !== "string") } : { ok: false, reason: refusal };
}

/** The entry `item`, found at index `at` of the `generated` list, or why it is refused. PURE. */
function entryOf(item: unknown, at: number): Generated | string {
  if (!isObject(item)) return `generated[${at}] is not an object`;
  const { path, regenerate } = item;
  if (typeof path !== "string") return `generated[${at}] has no \`path\``;
  if (typeof regenerate !== "string" || regenerate.trim() === "") return `generated[${at}] (${path}) has no \`regenerate\` command`;
  const refusal = pathRefusal(path);
  return refusal === null ? { path: path.replace(/^(\.\/)+/, ""), regenerate } : `generated[${at}]: ${refusal}`;
}

/** What makes a path not one file inside the repository: a test of the path, and the words that say it. */
const PATH_RULES: readonly (readonly [(path: string) => boolean, string])[] = [
  [(path) => path.trim() === "", "is empty"],
  [(path) => /^([\\/]|[A-Za-z]:)/.test(path), "is absolute"],
  [(path) => path.split(/[\\/]/).includes(".."), "leaves the repository"],
  [(path) => /[\\/]$/.test(path), "is a directory"],
  [(path) => /[*?[\]{}]/.test(path), "is a pattern"],
];

/** Why `path` does not name one file relative to the repository root, or null when it does. PURE. */
function pathRefusal(path: string): string | null {
  const rule = PATH_RULES.find(([refuses]) => refuses(path));
  return rule === undefined ? null : `${JSON.stringify(path)} ${rule[1]}`;
}
