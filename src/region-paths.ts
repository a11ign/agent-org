#!/usr/bin/env node
// @ts-check
// EVERY REPO-RELATIVE PATH NAMED IN A ROW'S PROSE -- a LEAF module, deliberately: no other import in this
// tree, so anything reaching for this one fact does not also drag in whatever else its original owner
// needed.
//
// This started life inside `row-reachability.ts`, and moving it here (#462, B4) is not a style choice:
// `row-claim/file-overlap-rule.ts` needs the identical extraction -- a row's Region must mean the same
// set of files to both tools, or the fact-stated-twice shape recurs with a second regex that can disagree
// about what counts as a path -- but `row-reachability.ts` itself imports
// `@a11ign/screenreader-fleet/cli-flags` (a package specifier, fine for its own CLI parsing, fatal before
// `pnpm install`/`pnpm run build`) for its own `main()`. Importing `regionPathsFromBody` FROM that file would
// have pulled that specifier into `row-claim.ts`'s own import graph, which is reachable from a
// pre-install entry: `pre-install-import-graph.test.ts` caught exactly this the first time it was tried.
// `row-reachability.ts` was also built to run as a SEPARATE PROCESS on purpose (see its own header on
// `reportReachability`) precisely so importing it would not become the default; reaching into it for one
// regex would have quietly defeated that.

// The one import, and it stays leaf-shaped: `git-env.ts` imports nothing itself, so `row-claim.ts`'s
// pre-install import graph gains no package specifier. Every git spawn in this repo scrubs `GIT_*`
// (`git-spawn-classification.test.ts`), including a read-only one: an inherited `GIT_DIR` would have this
// module list another repository's root files and report on them as though they were ours.
import { execFileSync } from "node:child_process";
import { HOME_CHECKOUT, TICKET_ONLY_CHECKOUT } from "./project-config.ts";

import { sandboxGitEnv } from "./lib/git-env.ts";

/** The tree a region is read against by default: the project's checkout, or the worker's own tree when the host declares no project (`isTicketOnlyRun`). */
const defaultTree = (): string => (HOME_CHECKOUT === TICKET_ONLY_CHECKOUT ? process.cwd() : HOME_CHECKOUT);

/** @type {Map<string, string[]>} one answer per checkout: the question is about a repository, so the answer is keyed by it. */
const topLevelCache: Map<string, string[]> = new Map();

/**
 * #1186: DIRECTORY ENTRIES IN A REGION, AND HOW MANY FILES EACH ONE RESERVES.
 *
 * A `/`-terminated entry is a DECLARATION OF EVERY FILE BENEATH IT -- `regionCovers` has a directory
 * branch and B4 uses it (`file-overlap-rule.ts:56`, per #941, deliberately). So `packages/` in a Region
 * refuses any row whose PR touches anything under `packages/` for as long as that row is open.
 *
 * **That is not a no-op, it is a blanket reservation, and it reads as a small Region.** A one-line Region
 * that reserves a thousand files looks exactly like one that reserves one -- which is why the COUNT is the
 * message rather than the fact: the author's error is not knowing the scope they claimed, and telling them
 * it is a directory tells them nothing they did not type.
 *
 * The row was filed with the cause inverted -- that a directory claims NOTHING -- because the instrument
 * was `region.includes(f)`, plain string equality, standing in for `regionCovers`. Both readings produce
 * the same `declaredRegionFiles` output, so nothing about that output could have separated them.
 *
 * THIS DOES NOT CHANGE B4. `file-overlap-rule.ts` is correct and is out of this row's Region; the fix is
 * at declaration time, where #1158 put the surfacing of a path the parser cannot place.
 *
 * @param {string} body a row body
 * @param {(prefix: string) => number} [countUnder] how many tracked files sit under a prefix
 * @returns {{entry: string, files: number}[]}
 */
export function directoryReservations(body: string, countUnder: (prefix: string) => number = trackedFilesUnder): { entry: string; files: number; }[] {
  return (declaredRegionFiles(body) ?? [])
    .filter((entry) => entry.endsWith("/") && splitRegionEntry(entry).key === "") // #2617: another repository's tree is not counted here
    .map((entry) => ({ entry, files: countUnder(entry) }));
}

/**
 * #1193: A DIRECTORY DECLARED WITHOUT ITS TRAILING SLASH RESERVES NOTHING, AND NOTHING SAYS SO.
 *
 * `directoryReservations` keys on the slash, because that is what `regionCovers` keys on -- so
 * `packages/lab/src/training` is declared, reserves NOTHING, and is not reported stray either, since
 * `declaredRegionFiles` did take it. **Both guards are satisfied and the author reserved nothing.**
 *
 * It is the spelling an author reaches by FOLLOWING THE OTHER WARNING. Before #1193 the stray check
 * reported the slash-less form of every declared directory; the obvious way to satisfy *"declares
 * NOTHING: packages/lab"* is to drop the slash, which lands on the one cell with no witness at all.
 * A refusal that is followable and wrong to follow is worse than one that is merely unclear.
 *
 * Not folded into `unrecognisedRegionPaths`: that answers "nothing took this", and something did.
 * The two failures are different and a caller may want one without the other.
 *
 * @param {string} body a row body
 * @param {(entry: string) => boolean} [isDirectory] does this entry name a tracked directory
 * @returns {string[]} declared entries that name a directory but do not end in `/`
 */
export function slashlessDirectoryEntries(body: string, isDirectory: (entry: string) => boolean = namesTrackedDirectory): string[] {
  return (declaredRegionFiles(body) ?? []).filter(
    (entry) => !entry.endsWith("/") && splitRegionEntry(entry).key === "" && isDirectory(entry),
  );
}

/**
 * Does `entry` name a tracked DIRECTORY rather than a file? Asked as "are there tracked files beneath
 * it", so a path that is itself a tracked file answers false -- `packages/agent-org/src/row-file.ts/` holds nothing.
 * @param {string} entry @returns {boolean}
 */
function namesTrackedDirectory(entry: string): boolean {
  return trackedFilesUnder(`${entry}/`) > 0;
}

/**
 * How many tracked files sit under `prefix`. Injected in tests so the count is not a corpus read.
 * @param {string} prefix @returns {number}
 */
function trackedFilesUnder(prefix: string): number {
  try {
    const out = execFileSync("git", ["ls-files", "--", prefix],
      { encoding: "utf8", env: sandboxGitEnv() });
    return out.split("\n").filter(Boolean).length;
  } catch {
    return 0;
  }
}

/**
 * Something in the Region that LOOKS like a repo path and that nothing declared.
 *
 * #1158 clause 3, and the clause that matters: **the failure mode is silence.** A Region that declares
 * less than it says must say so -- the author reads their own path back out of the body and believes it
 * is declared, and nothing in the tooling disagrees with them.
 *
 * Deliberately separate from the derivation above, so the two fail independently: deriving the prefixes
 * fixes every directory that EXISTS, and this catches the rest -- a typo, a path in a repo that is not
 * this one, a file moved since the row was filed.
 *
 * @param {string} body a row body
 * @returns {string[]} path-shaped tokens in the Region that `declaredRegionFiles` did not take
 */
export function unrecognisedRegionPaths(body: string): string[] {
  const section = extractRegionSection(body);
  if (section === null) return [];
  const declared = new Set(declaredRegionFiles(body) ?? []);
  const shaped = section.matchAll(/(?:^|[\s`"'(])([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)/g);
  const out: string[] = [];
  for (const [, token] of shaped) {
    if (declared.has(token)) continue;
    // #1193: THE TOKEN IS THE DECLARED DIRECTORY, MINUS ITS SLASH. The shape above ends each path at a
    // path SEGMENT (`\/[A-Za-z0-9_.-]+`), so it cannot capture a trailing slash: `packages/lab/` is read
    // out as `packages/lab`. That is a different string from the declaration, so neither test below saw
    // it -- `startsWith` fails because the token is SHORTER than the prefix -- and every directory Region
    // that reserved anything was also told it declared nothing. Measured at the time: 13 of 15 open rows.
    //
    // Only the eight tracked top-level names escaped, and not by being handled: `docs/` has no segment
    // after the slash, so the shape never matched it at all. The two cells that looked correct were the
    // two the instrument could not see.
    if (declared.has(`${token}/`)) continue;
    if ([...declared].some((d) => d.endsWith("/") && token.startsWith(d))) continue;
    if (!out.includes(token)) out.push(token);
  }
  return out;
}

/**
 * #975: A ROOT-LEVEL FILE NAMED IN A REGION IS A DECLARATION -- `package.json`, `CLAUDE.md`, `README.md`.
 *
 * `PATH_IN_PROSE` needs one of four prefixes, so a Region naming the repository's most-edited files declared
 * NOTHING for them and the claim-time overlap check was blind to them. Measured on 2026-09-11: 10 of 66 open
 * rows named a root file the parser dropped, found while matching #921's Region to PR #973.
 *
 * ANCHORED TO THE TREE, not to "any word with a dot". A candidate counts only when `origin/main` has a file
 * of that name at the root, so `evidence.json` in prose about a capture declares nothing, while
 * `eslint.config.js` does. That is the same discipline `DIRECTORY_ITEM` has: a rule a person can check against
 * something real, rather than a shape that happens to look like a path.
 *
 * #2959: A ROOT DOTFILE (`.gitignore`, `.npmrc`, `.pnpmfile.cjs`) IS A CANDIDATE TOO. The first alternative
 * takes a leading dot with NO extension required (`.gitignore` has none), and ends on a word character so a
 * sentence's closing full stop is not swallowed into the name. Measured on #2897: the Region listed `.gitignore`,
 * the old shape could not begin with a dot, and `pr:open` refused the row's own file. A dotfile one level down
 * (`scripts/.gitignore`) and `./.gitignore` still do not match: the character before the dot must be a delimiter.
 */
const ROOT_FILE_CANDIDATE = /(?:^|[\s`"'([])(\.[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_])?|[A-Za-z0-9_][A-Za-z0-9_.-]*\.[A-Za-z0-9]{1,10})(?=$|[\s`"',.;:)\]])/g;

export type RootFileReading = { files: Set<string>, source: "origin/main" | "HEAD" | null };

/** @type {RootFileReading | null} Only a SUCCESSFUL reading is memoised -- see `rootFilesOnMain`. */
let rootFilesReading: RootFileReading | null = null;

// #710: `## Region` (any heading level, optional trailing colon and inline text) or a bare `Region:` /
// `**Region:**` line -- both seen in real issue bodies (compare #621's `## Region` heading against this
// row's own trailing `Region: ...` line). A markdown heading line, matched separately, is what bounds a
// heading-form Region section: the text runs until the next one or the end of the body.
const REGION_HEADING = /^\s*#{1,6}\s*Region\s*:?\s*(.*)$/i;
const REGION_INLINE = /^\s*(?:\*\*|__)?Region:(?:\*\*|__)?\s*(.*)$/i;
const MARKDOWN_HEADING = /^\s*#{1,6}\s+\S/;

// #2233: A PARAGRAPH DECLARING A PATH OUT IS NOT THE ROW DECLARING IT IN. `linesUntilNextHeading` runs to
// the next heading, so a Region section swallows every bold-labelled paragraph after its fence -- including
// the one whose whole job is to say a path is NOT this row's. #2230's read *"**Deliberately NOT in the
// Region: ... `.github/workflows/nightly.yml`.**"*, `declaredRegionFiles` returned that workflow, and it is
// the ONE path lane in `docs/lane-ownership.json`: the row was labelled `lane:ceo`, which refuses every
// other session, for a workflow it had said in terms it would not touch. It is #1988's shape one section
// over (`SCOPE_DISCLAIMER` in `acceptance-commands.ts`), which fixed only the Acceptance span -- and the
// Region span is the one feeding BOTH the lane label and B4 file-overlap.
//
// A NAMED LIST OF LABELS, NEVER AN INFERRED ONE, for #1988's reason: a list somebody chose is what makes
// trimming on it safe, and what is derived is only how far the paragraph reaches. The spellings are the
// ones the population has -- measured 2026-09-24 over the 80 open rows' Region sections, every
// bold-opened paragraph after a fence: three declare a path out, and they are `**Deliberately NOT in the
// Region: ...**` (#2230), `**Deliberately out of the Region, ...**` (#2233) and a bold lead-in carrying
// the path itself, `**\`.github/workflows/ci.yml\` is deliberately NOT reserved here.**` (#2208 -- the
// same defect, and the reason the label may follow other bold text). Two more spellings, `Not in scope`
// and `Not in the Region`, are named although NO open row uses them: they are the obvious wording, #1988
// found `Not in scope` in nine bodies, and the next author will not have read this list. Bold is REQUIRED: a sentence that merely
// says "not in scope" mid-line is prose, and prose is left to the path grammar.
const EXCLUSION_LABEL = /^\s*(?:\*\*|__)[^\n]*?(?<![A-Za-z0-9])(?:deliberately (?:not|out)\b|not in the region\b|not in scope\b|out of the region\b)/i;

/**
 * #710: the raw text of a row's OWN declared `## Region` (or inline `Region:`) section, or `null` when
 * the body has no Region section at all. Deliberately returns text, not paths -- `declaredRegionFiles`
 * (below) runs `regionPathsFromBody` over exactly this substring, so a Region section and a whole body
 * are read by the identical path grammar and can never disagree about what counts as a path.
 * @param {string} body
 * @returns {string | null}
 */
export function extractRegionSection(body: string): string | null {
  const lines = body.split(/\r\n|\r|\n/);
  for (const [index, line] of lines.entries()) {
    const heading = REGION_HEADING.exec(line);
    if (heading) {
      const inline = heading[1].trim();
      return inline.length > 0 ? inline : withoutExclusionParagraphs(linesUntilNextHeading(lines, index + 1)).join("\n");
    }
    const plain = REGION_INLINE.exec(line);
    if (plain) return plain[1].trim();
  }
  return null;
}

/**
 * `lines` minus every exclusion paragraph -- label line and continuations, up to the first blank line or
 * fence -- outside a code fence. A blank line ends it: a Region's paragraphs are blank-line separated, and
 * a path on the far side of one is the row's own. Lines inside a fence are never trimmed, so a fenced path
 * beneath an exclusion label still declares.
 * @param {string[]} lines @returns {string[]}
 */
function withoutExclusionParagraphs(lines: string[]): string[] {
  let inFence = false;
  let inExclusion = false;
  return lines.filter((line) => {
    if (FENCE_LINE.test(line)) { inFence = !inFence; inExclusion = false; return true; }
    if (inFence) return true;
    if (line.trim() === "") { inExclusion = false; return true; }
    if (EXCLUSION_LABEL.test(line)) inExclusion = true;
    return !inExclusion;
  });
}

/**
 * Every line after `startIndex`, up to (not including) the next markdown heading or the end.
 * @param {string[]} lines
 * @param {number} startIndex
 * @returns {string[]}
 */
function linesUntilNextHeading(lines: string[], startIndex: number): string[] {
  const rest = [];
  for (const later of lines.slice(startIndex)) {
    if (MARKDOWN_HEADING.test(later)) break;
    rest.push(later);
  }
  return rest;
}

/**
 * #2177: THE ONE SPELLING OF "THIS ROW HAS NO FILES, ON PURPOSE", read by the filer AND the claimer.
 *
 * #989's own words, so the clock, the filer and `row-reachability` name one category rather than three
 * spellings. It lived as a private `const` in `row-file.ts`, so the filer demanded the sentence and the
 * claimer never heard of it and told a correctly declared row to add paths it does not have. It sits
 * beside `extractRegionSection` because that is what scopes it: a regex of its own over the whole body
 * disagreed with the shared extractor both ways (the inline `Region:` form, and a `###` sub-heading that
 * ends the section everywhere else).
 */
export const NOT_A_COMMIT = /its deliverable is not a commit/i;

/**
 * Did this row's `## Region` section say its deliverable is not a commit? Scoped to the section, never
 * the body: the phrase appears in prose on rows that DO change files, and a declaration that can be made
 * by accident elsewhere is the easy path past the check that demands it.
 * @param {string} body
 * @returns {boolean}
 */
export function declaresNoCommit(body: string): boolean {
  const section = extractRegionSection(body);
  return section !== null && NOT_A_COMMIT.test(section);
}

/**
 * #2707: A BARE ROOT-LEVEL FILE WITH NEITHER A DOT NOR A SLASH -- `CODEOWNERS`, `LICENSE`.
 * `ROOT_FILE_CANDIDATE` requires a dot-extension, so a name with none never matches it; `FENCED_PATH_ITEM`
 * requires a `/`, so a single top-level word inside a fence never matches that either. Fenced or not, a
 * name like this fell through both.
 *
 * STANDALONE, the same discipline `DIRECTORY_ITEM` and `FENCED_PATH_ITEM` carry: the WHOLE LINE, bar a
 * list bullet or backticks -- so "the fix touches CODEOWNERS" is prose, not a declaration. Deliberately
 * NOT split on `,`/`and`/`or` the way `DIRECTORY_ITEM` is: a directory's trailing `/` keeps a sentence like
 * "under `docs/`, and `scripts/` for the helper" from isolating either name, but a bare word has no such
 * marker -- "CODEOWNERS and the lane sync test" would split into exactly `CODEOWNERS` plus prose, and
 * anchoring alone cannot tell that apart from a real one-line declaration. One name per line is what #2707
 * itself asks for; a comma- or `and`-joined list of bare names is not a shape this rule takes on.
 *
 * ANCHORED TO THE TREE, `ROOT_FILE_CANDIDATE`'s own discipline: matching this shape is not enough, the
 * name must be one of `known`'s real root files, so an invented or misspelled bare word (`FOOBAR`)
 * declares nothing and this cannot turn a Region's ordinary single-word line into a false declaration.
 * No dot in the character class -- a dotted root file is `ROOT_FILE_CANDIDATE`'s to declare, not this
 * one's, so the two rules never compete over the same name.
 */
const BARE_ROOT_ITEM = /^(?:[-*+]\s+)?`?([A-Za-z0-9][A-Za-z0-9_-]*)`?$/;

/**
 * #941: a STANDALONE directory item -- a whole line, or a whole item of a list on one line (split at `,`,
 * `;`, `and`, `or`), that is exactly one path ending in `/`, bar a list bullet or backticks. `PATH_IN_PROSE`
 * needs a file extension, so `packages/control/ansible/` never matched it and vanished: on 2026-09-11, 14 of
 * 60 open rows with a Region declared nothing at all, 12 of them for this reason -- 5 written a directory
 * per line, 7 as one line of comma-separated directories.
 *
 * STANDALONE ONLY: an item with any other word in it -- "`scripts/` for the helper" -- is prose, not a
 * declaration. The Region's prose was read as a declaration twice on 2026-09-11 (#848, #920), and a prefix
 * must not reopen that.
 *
 * ANY ROOT, not a list of them. The standalone rule is what keeps prose out; a hand-written list of roots
 * only drops the ones nobody typed. The first version listed `packages|scripts|docs|.github` and read
 * `examples/`, `data/` and `.claude/skills/` as `[]` -- #941's own defect for three of the eight roots
 * the tree tracks (worker-judge's review of #945). `region-paths.test.ts` checks every tracked root.
 */
const DIRECTORY_ITEM = /^(?:[-*+]\s+)?`?((?:[a-z0-9][a-z0-9-]*:)?(?:[A-Za-z0-9_.-]+\/)+)`?$/;

/**
 * #999: A FENCED LINE UNDER `## Region` IS A DECLARATION, NOT PROSE TO PATTERN-MATCH.
 *
 * `PATH_IN_PROSE` requires an extension of two to four letters, so a file that has none was never SEEN --
 * not dropped with a message, never a path at all. The live instance is #911, whose subject is
 * `scripts/git-hooks/pre-push`: its Region names that file and the test beside it, and `declaredRegionFiles`
 * returned ONE entry, the test. The file the row was actually about was invisible to every consumer of the
 * Region, `fileOverlapReason` (B4) included.
 *
 * Measured on `origin/main` at `40e36ba4`: 11 tracked files under the four declarable prefixes have no
 * extension, and FOUR are the git hooks -- `pre-push`, `pre-commit`, `post-checkout`,
 * `reference-transaction`. Those are files rows change. A hook's filename is its contract with git, so
 * renaming one to suit a parser is not available: `pre-push.sh` is run by nothing.
 *
 * WHY THE FENCE, AND NOT A LOOSER `PATH_IN_PROSE`. Deleting `\.[A-Za-z]{2,4}` from that regex is the
 * obvious fix and it is the wrong one: it runs over PROSE as well, so every mention of a directory --
 * `packages/lab/src`, `docs/adr` -- would become a declared FILE, silently undoing #941/#945's prefix rule
 * in the same direction as the bug. The Region's prose has already been read as a declaration twice
 * (#848, #920). A fenced block is structured: a line inside it is something a person wrote AS a path, in
 * the section whose whole purpose is naming paths, which is the one place the guess is not a guess.
 *
 * STANDALONE, the same discipline `DIRECTORY_ITEM` carries: the whole line is one path, bar a list bullet
 * or backticks. `scripts/git-hooks/pre-push and the test beside it` is prose that happens to sit in a
 * fence, and it declares nothing here.
 *
 * A `/` IS REQUIRED, which is what keeps this from reading any fenced word as a path. A root-level file
 * has none, and needs none: #975's `ROOT_FILE_CANDIDATE` already declares those, ANCHORED to the tree.
 * These are deliberately NOT anchored -- a row routinely declares a file it is about to CREATE (#911's own
 * test file did not exist when its Region was written), and a rule that reads the tree would refuse
 * exactly the new files a Region exists to reserve.
 */
const FENCE_LINE = /^\s*(?:```|~~~)/;
// #2617: AN ITEM MAY NAME ANOTHER REPOSITORY OF THE PROJECT, `nvda-worker:src/x.ts` -- the prefix is that repository's declared KEY (ADR
// 0040, decision 2; `project-config.ts`'s `code[].key`). A bare path is the project's FIRST repository's, so every Region written before
// this row reads exactly as it did. The prefixed form needs a `/` or a `.` after the colon, so a fenced line like `npm:test` is not a path.
// #3149: A TRAILING PARENTHETICAL IS A NOTE, NOT PART OF THE PATH -- `agent-org:src/x.test.ts (new)` is what #3134 was filed with, and the template
// says nothing against it. Read whole or not at all: `(new)` after the path, nothing else, so a line that is prose still declares nothing.
const FENCED_PATH_ITEM = /^(?:[-*+]\s+)?`?((?:[a-z0-9][a-z0-9-]*:(?=[^:]*[/.])[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*|[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+))`?(?:\s+\([^()]*\))?$/;

/** `.` and `..` name no directory in the tree: `../x/` is outside it and `./` is all of it. */
const isTreePath = (entry: string) => !splitRegionEntry(entry).path.split("/").some((segment) => segment === "." || segment === "..");
const LIST_SEPARATOR = /[,;]|\band\b|\bor\b/;

const REGION_KEY_PREFIX = /^([a-z0-9][a-z0-9-]*):(?=[^:]*[/.])/;

/** A Region path token, keyed or bare: the shape `unrecognisedRegionPaths` reads, plus the `key:` prefix it cannot see (#855). */
const REGION_PATH_TOKEN = /(?:^|[\s`"'(])((?:[a-z0-9][a-z0-9-]*:)?[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)/g;

/**
 * #877: every path token of the body's `## Region` section as written, `key:` prefix kept -- the one reader of a keyed token, because
 * `unrecognisedRegionPaths` and `declaredRegionFiles` cannot see one (a whitespace, backtick, quote or paren must precede the path).
 * `[]` when the body has no Region section. Split each with {@link splitRegionEntry}.
 * @param {string} body
 * @returns {string[]}
 */
export function regionPathTokens(body: string): string[] {
  const section = extractRegionSection(body);
  return section === null ? [] : [...section.matchAll(REGION_PATH_TOKEN)].map((match) => match[1]);
}

/**
 * #2617: A Region entry as `{ key, path }` -- `key` the declared repository key it is prefixed with, `""` for a bare path, which
 * belongs to the project's first repository (the empty key, ADR 0040 decision 2). PURE, and the one place the prefix is read.
 * @param {string} entry
 * @returns {{ key: string, path: string }}
 */
export function splitRegionEntry(entry: string): { key: string; path: string; } {
  const key = REGION_KEY_PREFIX.exec(entry)?.[1];
  return key === undefined ? { key: "", path: entry } : { key, path: entry.slice(key.length + 1) };
}

/**
 * #2617: does this Region entry cover `file` of the repository whose key is `repoKey`? The entry's own key must be that repository's
 * -- `nvda-worker:src/x.ts` covers nothing in the first repository even when a file there has the same path -- and then it is
 * {@link regionCovers}, so the directory rule is not stated twice.
 * @param {string} entry @param {string} repoKey @param {string} file
 */
export function regionCoversIn(entry: string, repoKey: string, file: string) {
  const { key, path } = splitRegionEntry(entry);
  return key === repoKey && regionCovers(path, file);
}

/**
 * #941: does a declared Region entry cover this repo-relative file? A directory entry (`docs/`) covers
 * everything under it and nothing that merely shares its spelling (`docsite/`); a file entry covers itself.
 * The ONE answer, so the overlap rule and the lane derivation cannot read a prefix two ways.
 * @param {string} entry @param {string} file
 */
export function regionCovers(entry: string, file: string) {
  return entry.endsWith("/") ? file.startsWith(entry) : entry === file;
}

/**
 * #710: the paths a row's OWN `## Region` section declares it will touch -- NOT every path its prose
 * mentions anywhere (that question is `regionPathsFromBody`'s, unchanged, and still what
 * `row-reachability.ts`'s STARTABLE check wants). A row citing a file as a worked example, a fixture, or
 * something someone else's PR already touches is not declaring intent to change it, and
 * `fileOverlapReason` needs exactly that narrower question. `null` when the body has no Region section at
 * all -- CANNOT_ASK, distinct from `[]` (a Region section that names no source path).
 *
 * #941: a standalone directory item is declared as that PREFIX (`packages/control/ansible/`), after the
 * files -- see `DIRECTORY_ITEM` and `regionCovers`. It used to vanish, so a Region of only directories
 * declared the empty set and overlap-checked as touching nothing.
 *
 * #975: so is a ROOT-LEVEL file the tree has (`package.json`) -- see `ROOT_FILE_CANDIDATE`.
 *
 * #999: and so is a standalone path on a line inside a FENCED block, extension or no extension -- see
 * `FENCED_PATH_ITEM`. That is how `scripts/git-hooks/pre-push` declares; prose still needs an extension.
 *
 * #2707: and so is a bare root-level file with neither a dot nor a slash (`CODEOWNERS`, `LICENSE`), fenced
 * or not -- see `BARE_ROOT_ITEM`, anchored to `known` the same way `ROOT_FILE_CANDIDATE` is.
 * @param {string} body
 * @param {{ rootFiles?: Set<string> }} [options] the tree's root files; defaults to `origin/main`'s, and a test
 *   passes its own so the rule can be checked without the repository it runs in
 * @returns {string[] | null}
 */
export function declaredRegionFiles(body: string, { rootFiles: known = rootFilesOnMain().files }: { rootFiles?: Set<string>; } = {}): string[] | null {
  const section = extractRegionSection(body);
  if (section === null) return null;
  // #975: root-level files, which have no prefix for `PATH_IN_PROSE` to match. Anchored to the tree: a
  // candidate declares only when `origin/main` has a file of that name at the root.
  const roots = [...section.matchAll(ROOT_FILE_CANDIDATE)].map((m) => m[1]).filter((name) => known.has(name));
  const lineItems = section.split(/\r\n|\r|\n/).flatMap((line) => line.split(LIST_SEPARATOR));
  const directories = lineItems
    .map((item) => DIRECTORY_ITEM.exec(item.trim())?.[1])
    .filter((path) => path !== undefined)
    .filter(isTreePath);
  // #2707: a bare root file has neither a dot for `ROOT_FILE_CANDIDATE` nor a slash for `FENCED_PATH_ITEM`,
  // fenced or not -- so it is read as a standalone WHOLE LINE (see `BARE_ROOT_ITEM` on why not a list item
  // too), then anchored to `known` the same way `ROOT_FILE_CANDIDATE` is.
  const bareRoots = section.split(/\r\n|\r|\n/)
    .map((line) => BARE_ROOT_ITEM.exec(line.trim())?.[1])
    .filter((name) => name !== undefined)
    .filter((name) => known.has(name));
  return [...new Set([...regionPathsFromBody(section), ...directories, ...roots, ...bareRoots, ...fencedPaths(section)])];
}
/**
 * Every path declared by a line inside a fenced block of `section`. Lines outside a fence are left to the
 * prose grammar, which is the point of the split.
 * @param {string} section @returns {string[]}
 */
function fencedPaths(section: string): string[] {
  const out = [];
  let inFence = false;
  for (const line of section.split(/\r\n|\r|\n/)) {
    if (FENCE_LINE.test(line)) { inFence = !inFence; continue; }
    if (!inFence) continue;
    const path = FENCED_PATH_ITEM.exec(line.trim())?.[1];
    if (path !== undefined && isTreePath(path)) out.push(path);
  }
  return out;
}

/**
 * Every repo-relative path named anywhere in an issue's body text, deduplicated. `.matchAll` needs a
 * fresh regex state each call, hence a plain module-level constant with the global flag is safe here:
 * `matchAll` does not mutate `lastIndex` on the source regex.
 * @param {string} body
 * @returns {string[]}
 */
export function regionPathsFromBody(body: string): string[] {
  return [...new Set([...body.matchAll(pathInProse())].map((m) => m[1]))];
}

/**
 * Repo-relative source paths named anywhere in a row's prose — its Region, and whatever else it cites.
 *
 * #2233: THE EXTENSION IS READ WHOLE OR NOT AT ALL. It used to end `\.[A-Za-z]{2,4}` with nothing after
 * it, so a longer extension matched its first four letters and stopped: `corpus.jsonl` declared
 * `corpus.json`, `x.service` declared `x.serv`, `x.timer` declared `x.time`. The last two name nothing
 * and were inert; **`corpus.json` is a name that can exist**, so a row naming one file reserved, and
 * reported in the merge-blocking `ownedPaths`, its neighbour.
 *
 * Both halves of the fix are needed and neither is the other: the run is now any letters-and-digits
 * length (so `.service`, `.timer` and `.jsonl` declare as written), and the lookahead refuses to stop
 * partway through one (so an extension nobody imagined still cannot become a different file). The
 * lookahead is what carries the property *"never the wrong file"*; the longer run only decides how many
 * real names get declared instead of nothing.
 */
export function pathInProse() {
  const alts = trackedTopLevelDirs().map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return new RegExp(`(?:^|[\\s\`"'(])((?:${alts})\\/[A-Za-z0-9/_.-]+\\.[A-Za-z][A-Za-z0-9]+(?![A-Za-z0-9_]))`, "g");
}

/**
 * The repository's own top-level directories, from git rather than from a list.
 *
 * #1158: `PATH_IN_PROSE` carried `packages|scripts|docs|\.github` as literals, so a Region naming
 * `.claude/rules/agent-practices.md` **inline** declared NOTHING while the same path **fenced** declared
 * normally -- two spellings of one intent, disagreeing in silence. `row-file` accepted the row, the author
 * saw their path in the body, and B4 reserved nothing.
 *
 * **Adding `.claude` to the list would fix today and rebuild the trap for the next directory**, which is
 * exactly what happened between #975 and this. So the list is derived: a directory exists in this repo or
 * it does not, and that question has an answer git can give.
 *
 * **`git` runs in `checkout`, the PROJECT's (`HOME_CHECKOUT`), whatever directory the process works in (#3366).** With no `cwd` this
 * listed the directories of whichever repository the tick was standing in -- the TOOL's (`src`, `host`, `docs`) -- so a Region path such as
 * `packages/...` was silently not recognised as a path (found by the census of #3363, `git-reads-name-their-checkout.test.ts`).
 *
 * Memoised per checkout on first use -- one `ls-files` per process and repository, and this module is imported by a dozen test files.
 * @param {{ checkout?: string }} [where] the repository whose top-level directories are wanted; the project's by default
 * @returns {string[]}
 */
export function trackedTopLevelDirs({ checkout = defaultTree() }: { checkout?: string; } = {}): string[] {
  const known = topLevelCache.get(checkout);
  if (known) return known;
  const out = execFileSync("git", ["ls-files"], { encoding: "utf8", cwd: checkout, env: sandboxGitEnv() });
  const dirs = new Set<string>();
  for (const line of out.split("\n")) {
    const slash = line.indexOf("/");
    if (slash > 0) dirs.add(line.slice(0, slash));
  }
  const sorted = ([...dirs] as string[]).sort();
  topLevelCache.set(checkout, sorted);
  return sorted;
}

/**
 * The files the repository has at its root, AND WHICH REF ANSWERED -- #995.
 *
 * `origin/main` rather than the working tree: a Region declares a file of THIS project, and an untracked
 * scratch file beside the checkout is not one. It falls back to `HEAD` (a clone with no `origin/main` ref,
 * which a fresh worktree can be mid-fetch), then to nothing.
 *
 * ## Why it returns the SOURCE and not just the files
 *
 * It used to return a bare `Set`, so **a fallback read, a failed read and a successful read of a tree with
 * no root files were the same value.** A caller could not tell "this repository has no root-level files"
 * -- which cannot happen here; there are eleven -- from "I could not ask." The empty answer then silently
 * declared that no Region names a root-level file, which is the exact state #975 had just fixed the parser
 * to avoid. A guard that skips quietly is indistinguishable from one that never ran, and this repository
 * has recorded that shape four times.
 *
 * `source` is `null` only when NOTHING answered. A caller that needs to know can ask; `declaredRegionFiles`
 * does not, because its own contract is unchanged either way -- but the fact now exists to be asserted, and
 * `region-paths.test.ts` asserts it.
 *
 * ## Why a FAILED reading is not memoised
 *
 * The memo was on the value, and `new Set()` is truthy -- so one failed read poisoned the process: every
 * later call returned the cached empty set without retrying, and every root file stayed undeclarable for
 * the life of that process. A worktree read mid-fetch, or a `git` that failed once, was permanent. Only a
 * reading with a source is cached now; a failure is re-asked next call.
 *
 * ## Why a SUCCESSFUL reading is still memoised
 *
 * Measured on this checkout: `git ls-tree origin/main --` costs **25.1 ms** per call (20 calls). A claim
 * check reads several rows' Regions, and `row-reachability` reads every open row's -- 67 of them tonight,
 * which is 1.7 s of git for an answer that cannot change while the process runs, since the ref is
 * `origin/main` and not the working tree. A tree that gains a root file mid-process is a test writing a
 * fixture, which is why the reading is exported: a test passes its own `rootFiles` rather than fighting a
 * memo, and `declaredRegionFiles` has taken that option since #975.
 * `repoRoot` exists so the failure path can be DRIVEN rather than stubbed: point it at a directory git
 * cannot answer about and the reading really does come back with no source, through the same `execFileSync`
 * every other call uses. A stub would prove the branch is reachable, not that git's refusal reaches it.
 * @param {{ repoRoot?: string }} [options]
 * @returns {RootFileReading}
 */
export function rootFilesOnMain({ repoRoot }: { repoRoot?: string; } = {}): RootFileReading {
  if (rootFilesReading && repoRoot === undefined) return rootFilesReading;
  const repo = repoRoot ?? defaultTree();
  for (const ref of (["origin/main", "HEAD"] as const)) {
    try {
      const listing = execFileSync("git", ["ls-tree", ref, "--"],
        { cwd: repo, env: sandboxGitEnv(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      const names = listing.split("\n")
        .filter((line) => line.includes(" blob "))
        .map((line) => line.slice(line.indexOf("\t") + 1).trim())
        .filter(Boolean);
      if (names.length === 0) continue;
      const reading = { files: new Set(names), source: ref };
      // The memo is for THIS repository's own reading; a caller that named a root is asking about a
      // different tree and must not fill, or read, the cache.
      return repoRoot === undefined ? (rootFilesReading = reading) : reading;
    } catch (error) {
      void error; // an unreadable ref is "cannot say", and the next one may answer
    }
  }
  // NOT MEMOISED. "Nothing answered" is a fact about this moment -- a fetch in flight, a git that failed
  // once -- and caching it would make one bad moment permanent for the process.
  return { files: new Set(), source: null };
}

/**
 * #707: does `body` state a non-empty value for `fieldName` -- naming the field itself is not enough, the
 * "I checked" shape #603's owned-path sign-off already refuses by name. `null`/empty-after-trim text (a
 * heading with nothing under it before the next one) reads as absent, not present-but-blank.
 * @param {string} body @param {string} fieldName
 * @returns {boolean}
 */
export function hasTemplateField(body: string, fieldName: string): boolean {
  const section = extractLabeledSection(body, fieldName);
  return section !== null && section.trim().length > 0;
}

/**
 * #707: the raw text of a row's OWN section for ANY of the three required template fields -- Region,
 * Acceptance, or Open-check -- or `null` when the body has none. The same heading/inline shape as
 * `extractRegionSection` above (`## <Field>`, any heading level, optional trailing colon and inline text,
 * OR a bare `Field:` / `**Field:**` line), generalised to a field name so a third and fourth copy of the
 * identical regex pair do not drift from each other or from Region's. `extractRegionSection` itself is
 * left untouched rather than rewritten to call this -- #710's tests pin its exact behaviour, and the risk
 * of a subtle regression there outweighs the small duplication of the pattern-building logic here.
 * @param {string} body @param {string} fieldName exact label as it appears in a heading or inline colon
 *   line, e.g. "Acceptance" or "Open-check" -- matched case-insensitively, word-bounded
 * @returns {string | null}
 */
export function extractLabeledSection(body: string, fieldName: string): string | null {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // The trailing inline VALUE is captured ONLY after an explicit colon -- `## Field: value`. Without the
  // colon required, a real template heading's own descriptive suffix (the actual text this repo's
  // template uses: "## Open-check — the command that shows this row is still open", em-dash, no colon)
  // was captured AS the value, reading a heading with real content on the FOLLOWING lines as though it
  // had none. `.*$` after the optional group still consumes the rest of the line either way, so a
  // colon-less descriptive heading is recognised as a bare heading and this function correctly falls
  // through to the lines beneath it.
  const heading = new RegExp(`^\\s*#{1,6}\\s*${escaped}\\b(?::\\s*(.*))?.*$`, "i");
  const inline = new RegExp(`^\\s*(?:\\*\\*|__)?${escaped}:(?:\\*\\*|__)?\\s*(.*)$`, "i");
  const lines = body.split(/\r\n|\r|\n/);
  for (const [index, line] of lines.entries()) {
    const headingMatch = heading.exec(line);
    if (headingMatch) {
      const trailingInline = (headingMatch[1] ?? "").trim();
      return trailingInline.length > 0 ? trailingInline : linesUntilNextHeading(lines, index + 1).join("\n").trim();
    }
    const inlineMatch = inline.exec(line);
    if (inlineMatch) return inlineMatch[1].trim();
  }
  return null;
}
