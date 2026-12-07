#!/usr/bin/env node
// RULE: DOES THIS ROW'S OWN REGION OVERLAP AN OPEN PR'S ACTUAL FILES? -- B4, #462.
//
// "No two open pull requests touch the same file." An intersection of changed-file lists, at claim time
// and at push time, naming the other PR -- no hotspot list to maintain, no registry, no judgement, and it
// catches the file nobody has flagged yet. It ALREADY found its first collision before it was built:
// `ceo` authorised a change to `.github/workflows/auto-arm.yml` while another PR held that exact file,
// two sessions independently intersected it, and #406 merged first with the second PR opened clear --
// no conflict was resolved, because none was allowed to happen.
//
// THE GATE IS USUALLY SILENT, so it cannot be validated by running it and watching it pass. Measured
// 2026-09-08T04:48:51Z: 4 open PRs, 23 files, ZERO pairwise overlap -- that is this check's normal
// reading, and a guard whose normal reading is silence is exactly the shape that shipped green against
// its own defect four times in this repository already. Its own test constructs the overlap.
//
// CHANGESET FILES ARE EXCLUDED, on both sides. Two PRs each adding their own `.changeset/*.md` do not
// collide; until A3 lands, treating them as a collision would block a dependency bump behind an unrelated
// script addition for no reason connected to this rule's own purpose.
//
// SO ARE THE SHARED MANIFESTS AT A REPOSITORY'S ROOT (agent-org#464): `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`. Nearly
// every row touches them, and an overlap on them ALONE shelved ready rows every tick; two PRs editing different lines merge cleanly
// and two editing the same line conflict, where the merge queue says so. A subdirectory's `package.json` is another package's file and
// still collides, and a row whose Region is only manifests still has a Region (this is not the empty-Region refusal).
//
// AN EMPTY FILE LIST IS REPORTED, NEVER FOLDED INTO "NO CONFLICT" -- #462's own finding: checking one PR's
// files and getting zero looked like "no overlap, proceed" and was actually a MERGED PR whose head had
// become an ancestor of `main`, so its diff read empty by construction. An OPEN PR reading zero files is
// the same shape and just as worth a second look, so it is surfaced as a diagnostic note rather than
// silently treated as clean -- never a hard refusal on its own, since a stale reading on someone ELSE's PR
// must not block every other claim in the queue.
//
// #1419: A LIST IS COMPARED WITH ITS OWN TOTAL BEFORE IT IS COMPARED WITH THE REGION. `gh pr list --json files` caps
// each PR's list at 100 and never says so. Measured on #1412 (113 changed files): the list returned its FIRST 100,
// every one a `.changeset/*.md`, so the changeset filter emptied it and every claim printed "#1412 reports ZERO
// changed files" -- while its 13 real files, `package.json` among them, sat at positions 101-113 and could never
// overlap anything. So the lookup reads each PR's `changedFiles` in the same call and pages REST `pulls/<n>/files`
// for any list shorter than it; and the rule REFUSES a PR whose list still does not match its count as NOT
// COMPARABLE, naming both numbers, rather than reading "no overlap". A PR whose count really is 0 is still only a note.
//
// #2101: A ROW AND ITS OWN PULL REQUEST ARE ONE PIECE OF WORK, AND ONE PIECE OF WORK CANNOT COLLIDE WITH
// ITSELF. B4 compared a row's Region against EVERY open PR, its own included, so a PR opened before the
// claim -- the two in the wrong order -- made its own row permanently unclaimable by everybody, the
// session that would finish that PR included. Measured 2026-09-23: #2077 opened 32 seconds after #2076
// was filed, one file each side and the same file; the row sat `backlog` for 1h41m with a
// CHANGES_REQUESTED on its PR and nobody able to take either, and #2084/#2083 shelved behind the same
// file, until `product-manager` closed #2077 by hand. NEITHER ESCAPE THE REFUSAL NAMES EXISTS THERE:
// "sequence with that PR's author" names a bot account, and "narrow this row's region" is impossible when
// the Region is one file.
//
// SO THE EXCLUSION IS BY DECLARATION, NEVER BY GUESS. A PR is this row's own only when its body says
// `Closes #<this row>`, read by `extractClosesDeclaration` -- the same parser B7 already gates every merge
// on (#1966), so it is a field the org relies on rather than a convention invented here. A PR that
// declares NOTHING, or declares ANOTHER row, still collides exactly as before: B4's value is that it is
// unconditional about two SESSIONS touching one file, and this row is one `if` away from disabling it.
//
// #2769: `--adopt` NAMES THE BRANCH IT IS RE-STAMPING, AND A PR OPENED FROM THAT BRANCH IS THE ROW'S OWN WORK WHATEVER ITS `Closes` SAYS.
// A sanctioned split PR declares `Closes: none -- <reason>` because a later Done-when is still open, so `declaredClosedRows` reads it
// as `[]` and it looked like a stranger to the very claimant resuming it: measured on #2760 / #2766 (2026-09-28), the released claim's
// PR could not get a fresh CI run because nobody could take the row that owned it. The fact is the ADOPTER'S, passed as `adoptedBranch`
// by `adoptWorktree` alone -- a FRESH claim creates its branch, so no open PR can hold it -- and it matches ONLY a PR of the first
// repository (the tree being adopted is this one's), by head-branch equality, with no extra `gh` call (`headRefName` rides the
// `pr list` already made). A stranger's PR on the same file still refuses, and still needs `Closes #<row>` to be excused.
//
// #2493: A HELD PR THAT IS WAITING ON THIS ROW CANNOT MERGE FIRST, SO IT IS NOT A COMPETITOR EITHER. #2399 was
// refused for a file #2376 held, and #2376 was waiting on #2399: it declared `Closes #2359`, so it was a stranger
// to the asking row, and the wait lived in a comment nothing reads. The exclusion needs BOTH facts (`ceo`, #2400
// section 2), because either alone is a hole: a `hold:` label with no edge is a PR that may still merge when the
// hold lifts, and an edge with no hold is a PR that `deliberateRefusals` will let merge first. See
// `isHeldPrWaitingOn`. The gate reads the same two facts (`work-gate.ts`'s `blockedOnOpenPr`).
//
// #2617 (child 3b of #69): B4 READS EVERY CODE REPOSITORY THE PROJECT DECLARES, NOT THE FIRST. "No two open pull requests touch the
// same file" is a claim about the PROJECT's open work, and the project's work is in every repository `.agent-org/project.json`'s
// `code` lists (a layer repository's pull requests hold files a row of the tracker's Region can name, `nvda-worker:src/x.ts`).
// THE FIRST REPOSITORY'S ENTRIES ARE UNCHANGED IN SHAPE -- no `repo`, no `repoKey` -- so every reader written for one repository, and
// every fixture, sees what it always saw; an entry from another repository carries both, and a refusal names the repository as well
// as the pull request, because `#7` alone would name two different pull requests.
// A REPOSITORY THAT CANNOT BE READ MAKES THE WHOLE READ `null`, which every caller already reads as INCONCLUSIVE and never as "no
// overlap": a second repository that fails must not become a quiet pass on the strength of the first one answering. It says WHICH one.
import { REPO } from "../project-identity.ts";
import { homeProjectDeclaration } from "../project-config.ts";
import { extractClosesDeclaration, closesReferences } from "../acceptance-commands/acceptance-report-and-closure.ts";
import { gh, lookup } from "../merge-guard/lookups.ts";
import { rows } from "../plugins/rows.ts";
import { holdersOf } from "../pr-hold-state.ts";
import { declaredRegionFiles, extractRegionSection, regionCovers, regionCoversIn, splitRegionEntry } from "../region-paths.ts";
import { CLAIM_LABEL } from "../claim-labels.ts";
import type { OpenPullFiles } from "../plugins/contracts/code-host-rows-facts.ts";
import { readClaimedRows } from "../ticket-port/rows-by-label.ts";
import { isAcceptancePath } from "../acceptance-file.ts";
import { lookupBlockedByEdge } from "./blocked-by-edge-rule.ts";
import { attempt } from "../lib/attempt.ts";

// ADR 0044: and each pull request's own `.acceptance/` file, for the same reason -- a shared directory is no shared change.
const isChangeset: (path: string) => boolean = (path): boolean => path.startsWith(".changeset/") || isAcceptancePath(path);

/**
 * agent-org#464: THE SHARED MANIFESTS AT A REPOSITORY'S ROOT, named once. Nearly every row edits one of them, and two pull requests
 * that each edit a different line merge cleanly while two that edit the same line conflict where the merge queue says so -- the
 * changeset's case one level up. Measured 2026-10-09 (a11ign/a11ign#928): two ready rows shelved every tick on `package.json` alone.
 * ROOT ONLY: `packages/x/package.json` is another package's file and still collides ({@link isSharedManifest}).
 */
const SHARED_MANIFESTS: ReadonlySet<string> = new Set(["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"]);

/** A repo-relative path that is a shared manifest at the ROOT of its repository (the key of a `<key>:` entry already stripped). */
const isSharedManifest = (path: string): boolean => SHARED_MANIFESTS.has(path);

/** What B4 does not compare, on every side: a changeset or acceptance file, or a root shared manifest. */
const isExcludedFromOverlap = (path: string): boolean => isChangeset(path) || isSharedManifest(path);

/** #2617: the tracker the project's own rows live in -- the first entry, which the empty key names (ADR 0040, decision 2). */
const primaryTrackerRepo = () => homeProjectDeclaration().tracker[0].repo;

/**
 * THE VERDICT, PURE.
 *
 * @param myFiles this row's own declared Region paths -- files, and (#941) directory prefixes
 *   ending in `/` (changeset entries already excluded by
 *   the caller is NOT required -- this function excludes them itself, so either side can pass a raw list)
 *
 *   every OTHER open PR, its changed files, the count GitHub reports for them -- #1419: the list is only
 *   comparable when it matches the count -- (#2101) the rows its body declares it closes, and (#2493)
 *   whether it carries a `hold:` label. (#2617) `repo` and `repoKey` are on a pull request of any repository but the first: ABSENT
 *   IS THE FIRST'S (the empty key), and a Region entry is compared only with the files of the repository it is prefixed for
 * @param [options] the number
 *   of the row being asked about, so its OWN pull request can be excluded (#2101). ABSENT EXCLUDES NOTHING: a
 *   caller that does not know which row it is comparing for gets the unconditional B4 of before. `adoptedBranch` (#2769) is the
 *   branch of the tree `--adopt` is resuming: an open PR from it is this row's own work even when it declares `Closes: none`.
 *   `blockersOf` (#2493) is asked ONLY for a held PR that overlaps, and ABSENT EXCLUDES NOTHING likewise.
 * @returns a number for a pull request of the first repository, `owner/repo#N` for another's
 */
export function fileOverlapReason(myFiles: string[], otherPrFiles: {
        number: number; files: string[]; changedFiles: number; closes?: number[] | number | null;
        held?: boolean; blockersOf?: (row: number) => number[] | null; repo?: string; repoKey?: string; branch?: string;
    }[], { rowNumber = null, blockersOf, adoptedBranch = null }: { rowNumber?: number | null; blockersOf?: (row: number) => number[] | null; adoptedBranch?: string | null; } = {}): { reason: string | null; emptyOtherPrs: (number | string)[]; } {
  const mine = new Set(myFiles.filter((p) => !isExcludedFromOverlap(splitRegionEntry(p).path)));
  const emptyOtherPrs: (number | string)[] = [];
  if (mine.size === 0) return { reason: null, emptyOtherPrs };

  for (const other of otherPrFiles) {
    const reason = otherPrRefusal(other, mine, { rowNumber, blockersOf, adoptedBranch, emptyOtherPrs });
    if (reason !== null) return { emptyOtherPrs, reason };
  }
  return { reason: null, emptyOtherPrs };
}

/** An open pull request as B4 compares it. */
type OtherPr = Parameters<typeof fileOverlapReason>[1][number];

/** What is known of the row asking, and where a pull request with no changed file is noted. */
type Asking = { rowNumber: number | null; blockersOf?: (row: number) => number[] | null; adoptedBranch: string | null; emptyOtherPrs: (number | string)[]; };

/** Why `other` refuses the claim of the Region entries `mine`, or null. `asking` says whose claim it is. */
function otherPrRefusal(other: OtherPr, mine: Set<string>, asking: Asking): string | null {
  // #2101: BEFORE THE COMPARABILITY CHECK, not after. A row's own PR with a truncated file list would
  // otherwise be refused as NOT COMPARABLE -- the same deadlock arriving through #1419's door -- and
  // there is nothing to compare either way: this is the row's own work.
  if (isOwnPrOf(other, asking.rowNumber, asking.adoptedBranch)) return null;
  if (!Number.isInteger(other.changedFiles) || other.files.length !== other.changedFiles) return notComparableReason(other);
  // #1419: the empty-list path, decided explicitly. A PR whose OWN count is 0 is #462's shape (a merged head read as
  // an empty diff) and stays a note; a COMPLETE list that is all changesets simply cannot collide and is no note.
  if (other.changedFiles !== 0) return sharedFilesReason(other, mine, asking);
  asking.emptyOtherPrs.push(other.repo === undefined ? other.number : `${other.repo}#${other.number}`);
  return null;
}

/** The refusal for the files `other` touches that `mine` covers, or null when there are none or `other` is held and waits on the asking row, which `rowNumber` and `blockersOf` say. */
function sharedFilesReason(other: OtherPr, mine: Set<string>, { rowNumber, blockersOf }: Asking): string | null {
  const theirs = other.files.filter((p) => !isExcludedFromOverlap(p));
  // #941: an entry ending in `/` is a directory the row declared, and it covers every file under it.
  // #2617: an entry is compared only with the files of the repository it is prefixed for (a bare one is the first's).
  const overlap = theirs.filter((p) => [...mine].some((entry) => regionCoversIn(entry, other.repoKey ?? "", p)));
  // #2493: AFTER THE OVERLAP IS KNOWN, so the closed rows' `blockedBy` is read only for a held PR that
  // actually collides -- the one read this exclusion is allowed to add.
  if (overlap.length === 0 || isHeldPrWaitingOn(other, rowNumber, blockersOf)) return null;
  return `overlaps ${prName(other)}, which already touches: ${overlap.join(", ")}. B4: no two open `
    + "pull requests touch the same file -- sequence with that PR's author, or narrow this row's "
    + "region to what does not overlap.";
}

/**
 * #2493: is this overlapping PR HELD AND WAITING ON THE ASKING ROW -- so it cannot merge first, and B4's
 * "sequence with that PR's author" would name somebody who is waiting on you?
 *
 * BOTH FACTS, NEVER ONE (`ceo`, #2400 section 2): (a) a `hold:` label, so `deliberateRefusals` will not let
 * it merge, AND (b) every row it closes is `blockedBy` the asking row, the edge being the data GitHub already
 * has and the thing `blocker-cleared` wakes the holder on. An unheld PR on the same file is a real collision.
 *
 * `every` IS VACUOUSLY TRUE OF AN EMPTY LIST, and a held PR declaring `Closes: none` closes nothing and so
 * waits on nothing: the empty case is refused HERE, by name, rather than left to fall out of `every`.
 * `blockersOf` answers `null` when the lookup failed, and a failed lookup reads as NOT excluded -- the
 * refusal stands -- because the exclusion is the one thing here that lets a claim through.
 *
 * WHO ANSWERS "WHAT BLOCKS THAT ROW": the caller's `blockersOf` option (the gate, from the rows it already read), else
 * the PR's own `blockersOf` (a held PR out of `lookupOpenPrFiles` carries a lazy one over the same `run`, so the claim,
 * `check` and the spawn filter get the exclusion without each having to be edited to ask for it).
 *
 *
 *
 * @param blockersOf the rows blocking a given row, or `null`
 */
function isHeldPrWaitingOn(other: { held?: boolean; closes?: number[] | number | null; blockersOf?: (row: number) => number[] | null; }, rowNumber: number | null | undefined, blockersOf: ((row: number) => number[] | null) | undefined): boolean {
  const resolve = blockersOf ?? other.blockersOf;
  if (other.held !== true || !Number.isInteger(rowNumber) || typeof resolve !== "function") return false;
  const closed = closedRowsOf(other);
  if (closed.length === 0) return false;
  return closed.every((row) => resolve(row)?.includes(Number(rowNumber)) === true);
}

/**
 * The rows a listed PR declares it closes. `closes` is a LIST because a PR may declare several rows; a
 * caller holding one may write it bare, which is how the hand-run fixtures and Open-checks in the rows
 * themselves are written.
 */
function closedRowsOf(other: { closes?: number[] | number | null; }): number[] {
  if (Array.isArray(other.closes)) return other.closes;
  return Number.isInteger(other.closes) ? [Number(other.closes)] : [];
}

/**
 * #2101: is this open PR the row's OWN work? A declaration says so, and only about a row we were
 * actually told the number of -- an absent `rowNumber` excludes nothing, which is what keeps every caller
 * that does not know its row (and every existing test) refusing exactly as it did.
 *
 * #2769: OR its head branch is the one `--adopt` is re-stamping (`adoptedBranch`), which a `Closes: none` split PR needs because it
 * declares no row at all. Absent `adoptedBranch` excludes nothing, and a PR of another repository is never matched: a branch NAME
 * is not unique across repositories.
 */
function isOwnPrOf(other: { number: number; closes?: number[] | number | null; branch?: string; repo?: string; }, rowNumber: number | null | undefined, adoptedBranch?: string | null | undefined): boolean {
  const isAdoptedBranch = typeof adoptedBranch === "string" && adoptedBranch !== "" && other.repo === undefined && other.branch === adoptedBranch;
  if (isAdoptedBranch) return true;
  if (!Number.isInteger(rowNumber)) return false;
  return closedRowsOf(other).includes(Number(rowNumber));
}

/**
 * #3475: THE OTHER HALF OF B4 -- A ROW'S REGION AGAINST THE REGIONS OF THE ROWS ALREADY CLAIMED.
 *
 * `fileOverlapReason` compares a Region with open pull requests' files and with nothing else, so a row that is claimed and has no
 * pull request yet holds no file at all, and the window is the whole of the work between claim and first push. Measured 2026-10-04:
 * `worker-3423` claimed #3423 at 13:02:04Z with `watch.ts`, `event.ts` and `core.ts` in its Region; `worker-3414` claimed #3414 at
 * 13:29:55Z with the same three; no pull request existed to compare with (#148 opened at 13:34:33Z, 4m38s after the second claim), so B4
 * passed on an empty list, truthfully, and the two rows ran into three conflicting pull requests.
 *
 * ONE MORE INPUT TO THE COMPARISON THE RULE ALREADY MAKES, DERIVED EACH TIME AND WRITTEN NOWHERE -- no label, no `blocked-by` edge to
 * remove. A shelved row is the gate's own B4 shelving: not offered, its reason names the holder, and it clears when the holder's row
 * closes or is released. Stacking on the holder stays a person's choice and is named in the refusal as the other way out.
 *
 * THE SAME EXCLUSIONS AS FOR PULL REQUESTS: changesets (both sides); the asking row itself; a row whose `blockedBy` edge names the
 * asker, or is named by it (`blockersOf`, the sibling of {@link isHeldPrWaitingOn}); and a claimed row whose own open pull request
 * declares `Closes #<row>` is counted ONCE, by that pull request's files, which are the truth once they exist -- so a collision
 * with it is `fileOverlapReason`'s to name, and this function skips the row rather than naming it twice. `openPrs` is the list
 * `fileOverlapReason` was given. A PR that declares `Closes: none` closes no row, so its row is still counted here.
 *
 * `blockersOf` answers `null` for a row it cannot place, and `null` reads as NOT excluded -- the refusal stands, as for a held PR.
 * A Region entry is compared only with entries of the same repository key (a bare one is the first's), #2617's rule. A directory
 * entry (`dir/`, #941) meets every entry under it, and the refusal names the more specific entry of the two.
 *
 * @param myFiles this row's declared Region entries, as written
 * @param claimedRows the other rows that are `in-progress`, each with its Region entries
 *
 * @returns the refusal, or `null` when no claimed row shares a file
 */
export function claimedRegionOverlapReason(myFiles: string[], claimedRows: { number: number; files: string[]; }[], { rowNumber = null, blockersOf, openPrs = [] }: {
    rowNumber?: number | null; blockersOf?: (row: number) => number[] | null;
    openPrs?: { closes?: number[] | number | null; }[];
} = {}): string | null {
  const mine = regionEntriesOf(myFiles);
  if (mine.length === 0) return null;
  const countedByPr = new Set(openPrs.flatMap(closedRowsOf));
  for (const claimed of claimedRows) {
    const shared = competingEntries(claimed, mine, { rowNumber, countedByPr, blockersOf });
    if (shared.length > 0) return claimedOverlapRefusal(claimed.number, shared);
  }
  return null;
}

/** The entries of `mine` that the row `claimed` competes for: none for the asking row (`rowNumber`), one `countedByPr` already, or one that `blockersOf` joins to the asker. */
function competingEntries(claimed: { number: number; files: string[]; }, mine: string[], { rowNumber, countedByPr, blockersOf }: { rowNumber: number | null; countedByPr: Set<number>; blockersOf?: (row: number) => number[] | null; }): string[] {
  if (claimed.number === rowNumber || countedByPr.has(claimed.number)) return [];
  const shared = sharedRegionEntries(mine, regionEntriesOf(claimed.files));
  return shared.length === 0 || areBlockedOnEachOther(rowNumber, claimed.number, blockersOf) ? [] : shared;
}

/** The refusal naming the claimed row `number` and the `shared` entries it declares. */
function claimedOverlapRefusal(number: number, shared: string[]): string {
  return `overlaps the Region of #${number}, a row already claimed (\`${CLAIM_LABEL}\`) that has no open pull request `
    + `declaring \`Closes #${number}\` yet, and which declares: ${shared.join(", ")}. B4: no two rows are worked on the same `
    + "file at once -- this row waits until that row closes or is released (the gate offers it again by itself), or stack it "
    + `on that row's branch with its author. If that row holds no code, its holder labels it \`${NO_CODE_LEFT_LABEL}\` and the gate `
    + "offers this row on the next tick.";
}

/**
 * The Region entries that count for B4: all of them but changesets and root shared manifests, which the merge queue settles.
 */
const regionEntriesOf = (entries: string[]): string[] => entries.filter((entry) => !isExcludedFromOverlap(splitRegionEntry(entry).path));

/**
 * The entries of `mine` and `theirs` that meet: same repository key, and one path equal to or covering the other. The MORE SPECIFIC
 * of the two is named, as written, so a directory against a file names the file.
 */
function sharedRegionEntries(mine: string[], theirs: string[]): string[] {
  const shared = new Set<string>();
  for (const mineEntry of mine) {
    for (const theirsEntry of theirs) {
      const met = moreSpecificOf(mineEntry, theirsEntry);
      if (met !== null) shared.add(met);
    }
  }
  return [...shared];
}

/** Of `mineEntry` and `theirsEntry`, the one the other covers, or null when they do not meet. */
function moreSpecificOf(mineEntry: string, theirsEntry: string): string | null {
  const [mineRegion, theirsRegion] = [splitRegionEntry(mineEntry), splitRegionEntry(theirsEntry)];
  if (mineRegion.key !== theirsRegion.key) return null;
  if (regionCovers(mineRegion.path, theirsRegion.path)) return theirsEntry;
  return regionCovers(theirsRegion.path, mineRegion.path) ? mineEntry : null;
}

/**
 * A `blockedBy` edge in EITHER direction between two rows: one cannot be worked first while the other waits on it, so neither is the
 * other's competitor. `null` from `blockersOf` is "cannot say" and excludes nothing.
 */
function areBlockedOnEachOther(asker: number | null, claimed: number, blockersOf: ((row: number) => number[] | null) | undefined): boolean {
  if (typeof blockersOf !== "function" || !Number.isInteger(asker)) return false;
  return blockersOf(claimed)?.includes(Number(asker)) === true || blockersOf(Number(asker))?.includes(claimed) === true;
}

/**
 * THE LABEL THAT SAYS "I HOLD NO FILES" -- #3541. A holder sets it on its claimed row when no code is left to write (or `ceo` /
 * `product-manager` set it on the holder's word), and removes it if code turns out to remain. {@link claimedRegionsOf} drops a row
 * carrying it, and the shelving reason names it, from this one constant.
 *
 * THE INCIDENT, SO THE NEXT READER DOES NOT WIDEN THE RULE: `worker-3418` claimed #3418 at 18:57:29Z and said "No code is left to
 * write" at 19:01:21Z; nothing the gate reads carried that, so the row went on reserving its Region -- `package.json`, named in the
 * narrowing paragraph to say the row no longer edited it -- for another 63 minutes, until `ceo` rewrote the body at 20:00:34Z. #3509
 * was shelved on it fifteen ticks running, and the rows chained behind #3509 waited behind that.
 *
 * WHAT THE LABEL TRADES AWAY: it is the holder's own word and nothing checks it. A holder that labels a row and then edits the file
 * reproduces, for that window, the state before #3475 (two rows on one file), and the pull-request half of B4 catches it when the
 * first push is made -- the same trade #3475 made in the other direction. It drops ONLY the claimed-row reservation: an open pull
 * request declaring `Closes #<row>` is compared by its files as ever, labelled or not.
 */
export const NO_CODE_LEFT_LABEL = "no-code-left";

const hasLabel = (row: any, name: string) => (row?.labels ?? []).some((label: any) => String(label?.name ?? label) === name);

const FENCE_LINE = /^\s*(?:```|~~~)/;

/**
 * #3475: THE CLAIM'S READ OF WHO HOLDS WHAT -- the tracker's open `in-progress` rows, bodies and `blockedBy` edges included. `null` on a
 * failed read, which is INCONCLUSIVE and NEVER "nobody holds a file": the caller refuses on it, because a comparison that cannot be made
 * must not pass as a comparison that found nothing.
 *
 * #5039: READ WITHOUT SEARCH. This was `gh issue list --label in-progress`, which `gh` sends as a GraphQL SEARCH, whose allowance the
 * scheduler App's installation spent on 2026-10-11 and refused every claim for it. {@link readClaimedRows} reads the connection instead.
 *
 * @param [deps] `repo` is the TRACKER whose rows are listed
 */
export function lookupClaimedRegions({ run = gh, repo = REPO, rootFiles }: { run?: (args: string[]) => string; repo?: string; rootFiles?: Set<string>; } = {}): { number: number; files: string[]; blockedBy: number[]; }[] | null {
  return lookup(() => claimedRegionsOf(readClaimedRows({ run, repo }), rootFiles === undefined ? undefined : { rootFiles }));
}

/**
 * #3475: THE OTHER ROWS THAT ARE CLAIMED, in the shape {@link claimedRegionOverlapReason} reads, from open rows that carry `in-progress`
 * and a body -- the gate's `openRows` (which already carry `labels`, `body` and `blockedBy`), so the gate makes no call of its own for
 * this. A row whose body has no Region section declares no file and is dropped: it can collide with nothing.
 *
 * #3541: a row labelled {@link NO_CODE_LEFT_LABEL} holds no file and is dropped too, and a row's Region is read by its fence
 * ({@link claimedRegionFiles}). The label is read from the same list, so it costs no call.
 *
 * @param rows `null`/absent is "not read", and yields `null` -- NEVER `[]`, which would say nobody holds a file
 * @param [options] passed to `declaredRegionFiles`, so a test can name its own tree
 */
export function claimedRegionsOf(rows: any[] | null | undefined, options?: { rootFiles?: Set<string>; }): { number: number; files: string[]; blockedBy: number[]; }[] | null {
  if (!Array.isArray(rows)) return null;
  return rows
    .filter((row) => hasLabel(row, CLAIM_LABEL) && !hasLabel(row, NO_CODE_LEFT_LABEL))
    .flatMap((row) => {
      const files = claimedRegionFiles(String(row?.body ?? ""), options) ?? [];
      const blockedBy = (row?.blockedBy?.nodes ?? []).map((n: any) => Number(n.number));
      return files.length === 0 ? [] : [{ number: Number(row.number), files, blockedBy }];
    });
}

/**
 * #3541: A CLAIMED ROW'S REGION, WHERE THE FENCE IS THE DECLARATION. A Region section that holds a fenced block declares what is
 * inside the fence and nothing around it: the prose beside a fence is where a row says what it does NOT edit, and the Region reader
 * declares a root-level file named anywhere in the section, so that sentence reserved the file (#3418's `package.json`). A section
 * with no fence is read as `declaredRegionFiles` reads it, prose included. Only the claimed-row reservation reads this way: a row's
 * OWN Region (the asking side) is read as today, so a row that names a path in prose still asks for it.
 *
 * Reads the fence out of `extractRegionSection`'s text and hands the fenced lines back to `declaredRegionFiles` under a heading, so
 * the path grammar is the one grammar and the two cannot disagree about what a fenced line declares.
 *
 *
 * @returns `null` for a body with no Region section, as `declaredRegionFiles`
 */
function claimedRegionFiles(body: string, options?: { rootFiles?: Set<string>; }): string[] | null {
  const fenced = fencedLinesOf(extractRegionSection(body) ?? "");
  return declaredRegionFiles(fenced === null ? body : `## Region\n${fenced.join("\n")}`, options);
}

/**
 * The lines of every fenced block in `section`, fences included, or `null` when it holds none.
 */
function fencedLinesOf(section: string): string[] | null {
  let inFence = false;
  const kept = section.split(/\r\n|\r|\n/).filter((line) => {
    const isFence = FENCE_LINE.test(line);
    if (isFence) inFence = !inFence;
    return isFence || inFence;
  });
  return kept.length === 0 ? null : kept;
}

/**
 * #2617: A PULL REQUEST'S NAME IN A REFUSAL -- `#7` for the first repository's, which is what every refusal has always said, and
 * `#7 in owner/repo` for another's, because two repositories both have a #7 and a bare number would name either.
 */
function prName(pr: { number: number; repo?: string; }): string {
  return pr.repo === undefined ? `#${pr.number}` : `#${pr.number} in ${pr.repo}`;
}

/**
 * #1419: WHY A PR CANNOT BE COMPARED, IN NUMBERS. A reader must be able to check both against GitHub.
 */
function notComparableReason(other: { number: number; files: string[]; changedFiles: number; repo?: string; }): string {
  const count = Number.isInteger(other.changedFiles) ? `its ${other.changedFiles} changed files` : "no changed-file count";
  return `cannot compare with ${prName(other)}: its file list came back with ${other.files.length} of ${count}, so B4 `
    + "cannot say whether this row overlaps it and refuses rather than reading \"no overlap\" (#1419). Retry once that "
    + "PR's list reads complete, or sequence with its author.";
}

/**
 * This row's own declared files, read from its issue body's `## Region` section -- #710: what this row
 * DECLARES it will change, never every path its prose merely mentions (a worked example, a fixture, a
 * quote of someone else's file). `null` on a failed lookup OR a body with no Region section at all -- the
 * caller (`sessionEligibilityReason`) already treats a `null` result as "cannot ask" and skips the
 * overlap check rather than refusing, so a genuinely Region-less row is never blocked over a comparison
 * it cannot make. `[]` for a Region section that names no source path (prose only) -- a real, comparable
 * answer, distinct from having nothing to read at all. A standalone directory line is a prefix since #941.
 *
 * #2617: the row is read from `repo`, the TRACKER it lives in (default the first), and its entries may carry a repository prefix
 * (`nvda-worker:src/x.ts`) -- returned as written, for `fileOverlapReason` to place. One `gh` call, whatever the repositories.
 *
 * #727 (#732): A ROW LABELLED {@link NO_CODE_LEFT_LABEL} ASKS FOR NO FILE, whatever its Region still names. The label is the holder's word that
 * the row edits nothing now (a build merged and only a host read is left), and until now only the RESERVATION side read it
 * ({@link claimedRegionsOf}): the asking side read the body alone, so a reopened verify-only row was refused against an unrelated open
 * pull request on the files its finished build had edited. `labels` rides the same `gh issue view` as `body` -- the same argv (`bodyAndLabelsOf`, #732) as the template check's body read, so the claim still makes one call -- and
 * the answer is `[]` -- a real, comparable "no files" -- never `null`, which would say the question could not be asked.
 */
export function lookupMyRegionFiles(issueNumber: number, { run = gh, repo = REPO }: { run?: (args: string[]) => string; repo?: string; } = {}): string[] | null {
  return lookup(() => {
    const parsed = rows().bodyAndLabelsOf({ repo, number: issueNumber, run });
    if (hasLabel(parsed, NO_CODE_LEFT_LABEL)) return [];
    return declaredRegionFiles(parsed.body ?? "");
  });
}

/**
 * Every OTHER open PR and its changed files, in ONE bulk call -- `gh pr list --json files` returns every
 * open PR's diff in a single round trip, so this never loops per PR the way a naive port of `gh pr view
 * <n> --json files` would. `null` on a failed lookup.
 *
 * #1419: the same call also reads each PR's `changedFiles`, and a list shorter than it is paged through REST, which
 * returns every file. Only a short PR costs that extra call.
 *
 * #2101: and `body`, for the same reason -- ANOTHER FIELD ON THE CALL ALREADY BEING MADE, never another call. It
 * is what tells a row's own pull request from a competitor for its files.
 *
 * #2617: THAT CALL IS MADE ONCE PER DECLARED CODE REPOSITORY (`repos`, default `.agent-org/project.json`'s `code`), the first's entries
 * first. A claim's whole B4 read is therefore `1 + (repositories)` `gh` calls -- the row's own Region and one `pr list` each -- plus
 * one REST page per pull request whose list came back short (#1419) and one `blockedBy` read per held pull request that overlaps
 * (#2493). `trackerRepo` is whose rows a body's `Closes` is read against (see {@link declaredClosedRows}).
 *
 *
 * #2493: and `labels`, on that same call, for whether the PR is held.
 *
 * A HELD PR ALSO CARRIES `blockersOf`, lazy and over this same `run`, so every caller of the rule that got its PRs
 * from here can ask the one question the exclusion needs and no caller has to remember to pass it. It is CALLED only
 * for a held PR that overlaps (`fileOverlapReason`); merely carrying it costs nothing.
 *
 * #2769: and `headRefName`, on that same call, as `branch` -- what `--adopt` matches its own PR by.
 */
export function lookupOpenPrFiles({ run = gh, log = (line) => process.stderr.write(`${line}\n`),
  repos = homeProjectDeclaration().code, trackerRepo = primaryTrackerRepo() }: {
        run?: (args: string[]) => string; log?: (line: string) => void;
        repos?: readonly { key: string; repo: string; }[]; trackerRepo?: string;
    } = {}): {
    number: number; files: string[]; changedFiles: number; closes: number[]; held: boolean; branch?: string;
    blockersOf?: (row: number) => number[] | null;
}[] | null {
  return lookup(() => openPrsOfEach(repos, { run, log, trackerRepo }));
}

/**
 * Every repository's open pull requests, read in order, or `null` at the first repository whose read failed: the repositories after it are not read.
 * @param repos the repositories, each with its key
 * @param deps the reader, the log and the tracker repository `openPrsOf` takes
 */
function openPrsOfEach(repos: readonly { key: string; repo: string; }[], deps: Parameters<typeof openPrsOf>[1]): NonNullable<ReturnType<typeof openPrsOf>> | null {
  const [first, ...rest] = repos;
  if (first === undefined) return [];
  const prs = openPrsOf(first, deps);
  if (prs === null) return null;
  const others = openPrsOfEach(rest, deps);
  return others === null ? null : [...prs, ...others];
}

/**
 * #2617: ONE REPOSITORY'S OPEN PULL REQUESTS, in the shape `fileOverlapReason` reads. A failed read is said aloud WITH the repository
 * and is `null`, so the caller makes the whole read `null` -- INCONCLUSIVE -- and the line says which repository it was:
 * with two, "the open pull requests could not be read" no longer says which half a person should go and look at.
 */
function openPrsOf({ key, repo }: { key: string; repo: string; }, { run, log, trackerRepo }: { run: (args: string[]) => string; log: (line: string) => void; trackerRepo: string; }) {
  const read = attempt((): OpenPullFiles[] => rows().openPullsWithFilesOf({ repo, run }));
  if (!read.ok) {
    log(`row-claim: could not read ${repo}'s open pull requests (${String((read.error as Error).message).split("\n")[0]}) `
      + "-- B4 is INCONCLUSIVE, never \"no overlap\" (#2617).");
    return null;
  }
  return read.value.map((pr) => {
    const listed = pr.files.map((f) => f.path);
    const files = listed.length < pr.changedFiles ? pagedPrFiles(pr.number, listed, { run, log, repo }) : listed;
    const held = holdersOf((pr.labels ?? []).map((label) => label.name)).length > 0;
    const entry = { number: pr.number, files, changedFiles: pr.changedFiles,
      closes: declaredClosedRows(pr.body, { prRepo: repo, trackerRepo }), held,
      ...(pr.headRefName ? { branch: pr.headRefName } : {}) };
    const located = key === "" ? entry : { ...entry, repo, repoKey: key };
    return held ? { ...located, blockersOf: lookupBlockersOf({ run, repo: trackerRepo }) } : located;
  });
}

/**
 * #2101: THE ROWS A PULL REQUEST DECLARES IT CLOSES, as numbers -- `[]` for a body that declares nothing,
 * a `Closes: none` opt-out, or a malformed one. NO SECOND PARSER: `extractClosesDeclaration` is B7's own,
 * and a divergence between what B4 excludes and what the merge gate reads is exactly the drift that would
 * let a PR be its own row here and somebody else's row there.
 *
 * #2617: ONLY THE ROWS OF `trackerRepo`. A bare `#7` names an issue of the PULL REQUEST'S OWN repository (`prRepo`) and
 * `owner/repo#7` names that repository's, so a pull request of a layer repository that says `Closes #7` closes ITS #7 -- not the
 * tracker's row 7 -- and must not be excused from a claim on that row. Both default to the project's first, so a body that names
 * no repository, read for the first repository, returns what it always did.
 *
 *
 * @param [where] the repository the body is on, and the tracker whose rows are asked about
 */
export function declaredClosedRows(body: string | null | undefined, { prRepo = REPO, trackerRepo = primaryTrackerRepo() }: { prRepo?: string; trackerRepo?: string; } = {}): number[] {
  const declaration = extractClosesDeclaration(body);
  if (declaration.kind !== "closes") return [];
  return closesReferences(declaration)
    .filter((reference) => (reference.repo ?? prRepo) === trackerRepo)
    .map((reference) => reference.number);
}

/**
 * #1419: EVERY FILE OF ONE PR, THROUGH REST's PAGES. A failure here keeps the short list and says so: letting it throw
 * would make `lookup` return null for the whole read, and a null read skips B4 entirely -- the defect this row fixes,
 * arriving by a different door. The short list then reaches the rule, which refuses it as not comparable.
 */
function pagedPrFiles(number: number, listed: string[], { run, log, repo }: { run: (args: string[]) => string; log: (line: string) => void; repo: string; }): string[] {
  try {
    return rows().pullFilePathsOf({ repo, number, run });
  } catch (error) {
    log(`row-claim: could not page #${number}'s files past ${listed.length} (${(error as Error).message}) `
      + "-- B4 will refuse it as not comparable (#1419).");
    return listed;
  }
}

/**
 * #2493: THE ROWS BLOCKING A GIVEN ROW, read from GitHub's own `blockedBy` edge, for a caller that holds no
 * rows of its own (the claim, `check`, the spawn filter, all of which reach it through `lookupOpenPrFiles`). One
 * `gh issue view` per call, and `fileOverlapReason` makes a call only for a held PR that overlaps. `null` on a
 * failed lookup, which the rule reads as "not excluded". The gate does not use this: it already holds `blockedBy`
 * for every open row.
 *
 * #2617: `repo` is the TRACKER whose rows are asked about (default the first).
 */
export function lookupBlockersOf({ run = gh, repo = REPO }: { run?: typeof gh; repo?: string; } = {}): (row: number) => number[] | null {
  return (row) => {
    const read = lookupBlockedByEdge(row, { run, repo });
    return read === null ? null : (read.blockedBy?.nodes ?? []).map((n) => Number(n.number));
  };
}
