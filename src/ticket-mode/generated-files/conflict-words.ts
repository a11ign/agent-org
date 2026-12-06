// @ts-check
import type { Generated } from "./declared.ts";

/**
 * What a round is told when some of `files`, the files a merge conflicted in, are among the `generated` files its repository declares (A11-558), or null when none is. A GENERATED FILE'S CONFLICT IS RESOLVED BY REGENERATING IT: whichever side the merge
 * takes, the command rebuilds the file from the merged tree, so a worker never reads a conflict marker in it. The worker merges the base in and does not rebase, since the house rules forbid a force-push. When every conflicted file is generated the
 * round merges, takes either side of each, runs each command at the repository root, commits and pushes; when a source file conflicts too, the generated ones are named with their commands, to be rebuilt once the source is resolved. PURE.
 */
export function regenerationWords(files: readonly string[], generated: readonly Generated[]): string | null {
  const among = generatedAmong(files, generated);
  if (among.length === 0) return null;
  const list = among.map(({ path }) => path).join(", ");
  if (among.length === new Set(files).size) return `Only generated files conflict (${list}). Merge the base in, take either side of each, run ${commandsOf(among)} at the repository root to rebuild each, commit, and push. Never edit one by hand.`;
  return `Of these, ${list} ${among.length === 1 ? "is a generated file" : "are generated files"}: resolve the source files, then rebuild each generated one with ${commandsOf(among)} at the repository root. Never edit one by hand.`;
}

/** The words a merge-queue conflict round adds to the conflict it names, whatever the conflict is in: the repository's `generated` files and their commands, or null when it declares none. PURE. */
export function queueRegenerationWords(generated: readonly Generated[]): string | null {
  if (generated.length === 0) return null;
  return `If the conflict is only in generated files (${generated.map(({ path }) => path).join(", ")}), take either side of each, rebuild each at the repository root with ${commandsOf(generated)}, commit, and push; never edit one by hand.`;
}

/** The `generated` files among `files` (paths relative to the repository root), each once, in the order `files` names them. PURE. */
const generatedAmong = (files: readonly string[], generated: readonly Generated[]): Generated[] =>
  [...new Set(files)].flatMap((file) => generated.filter(({ path }) => path === file));

/** Each of the `among` files with the command that rebuilds it: "`npx eslint ...` (eslint-suppressions.json)". PURE. */
const commandsOf = (among: readonly Generated[]): string => among.map(({ path, regenerate }) => `\`${regenerate}\` (${path})`).join("; ");
