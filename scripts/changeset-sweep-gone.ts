import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SWEEPABLE = /^\.changeset\/[^/]+\.md$/;
const FOLDER_README = ".changeset/README.md";
const SWEPT_HEADING = "## Swept";
const USAGE = "usage: node scripts/changeset-sweep-gone.ts --file=<the sweep's acceptance file>";

/**
 * A11-540: the acceptance of a `changeset-sweep` pull request. Every changeset it lists under `## Swept` is gone from the tree, and the list names nothing but changesets.
 *
 *     node scripts/changeset-sweep-gone.ts --file=.acceptance/automation~changeset-sweep-2026-12-07.md
 *
 * Run from the repository root, where the listed paths are read. Prints one sentence for each problem and exits 1; prints how many files are gone and exits 0 when there is none. It changes nothing.
 * A problem is: no `--file`, a file that cannot be read, a `## Swept` list that is empty or missing, a path that is not `.changeset/<name>.md` (`.changeset/README.md` is the folder's own and is
 * never swept), and a listed path that still exists. The path rule is the sweep workflow's own (`.github/workflows/changeset-sweep.yml`), checked a second time here so a list edited by hand
 * cannot name anything else.
 * @param args the command line arguments after the script's name
 * @returns the exit code
 */
function main(args: string[]): number {
  const file = args.find((arg) => arg.startsWith("--file="))?.slice("--file=".length);
  if (!file) return fail(USAGE);
  const read = readAcceptance(file);
  if ("failure" in read) return fail(read.failure);
  const paths = sweptPaths(read.text);
  const problems = sweepProblems(paths, existsSync);
  if (problems.length > 0) return fail(problems.join("\n"));
  console.log(`all ${paths.length} swept changesets are gone`);
  return 0;
}

/**
 * @param message what is wrong
 * @returns the exit code of a failed check
 */
function fail(message: string): number {
  console.log(message);
  return 1;
}

/**
 * @param file the acceptance file to read
 * @returns its text, or the sentence saying why it could not be read
 */
function readAcceptance(file: string): { text: string } | { failure: string } {
  try {
    return { text: readFileSync(file, "utf8") };
  } catch (error) {
    return { failure: `the acceptance file '${file}' cannot be read: ${(error as Error).message}` };
  }
}

/**
 * The paths listed under `## Swept`: one `- <path>` item per line, the path optionally in backticks, up to the next `## ` heading. Every other non-blank line of the section is returned as it was
 * written, so the check refuses it.
 * @param text the acceptance file's text
 * @returns the listed paths, none when there is no `## Swept` section
 */
export function sweptPaths(text: string): string[] {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.trim() === SWEPT_HEADING);
  if (start === -1) return [];
  const section = lines.slice(start + 1);
  const end = section.findIndex((line) => line.startsWith("## "));
  return (end === -1 ? section : section.slice(0, end))
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => line.replace(/^-\s+/, "").replace(/^`(.*)`$/, "$1"));
}

/**
 * @param paths the paths the acceptance file lists
 * @param exists whether a path is present in the tree
 * @returns one sentence for each thing wrong with the list; none when it is a non-empty list of changesets that are all gone
 */
export function sweepProblems(paths: readonly string[], exists: (path: string) => boolean): string[] {
  if (paths.length === 0) return [`the acceptance file lists no path under "${SWEPT_HEADING}", so it proves nothing`];
  return paths.flatMap((path) => {
    if (!SWEEPABLE.test(path) || path === FOLDER_README) return [`'${path}' is not a changeset (.changeset/<name>.md): a sweep deletes nothing else`];
    return exists(path) ? [`'${path}' still exists`] : [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
