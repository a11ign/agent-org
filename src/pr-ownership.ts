/**
 * IS THIS PULL REQUEST THE CLAIMANT'S? One answer, for the open lookup and the merged lookup alike (#3445).
 *
 * `claimFactsFrom` asked it twice and answered twice: the open lookup took a head equal to the claimed branch OR ending `-<row>`, the merged one only
 * the branch itself. #3390's work went to `a11ign/agent-org` as #134 on `agent/chairman-answered-3390`, merged at 11:19:39Z, and the claim named
 * `agent/a-needs-chairman-row-3390`: the merged release never fired, and the holder was nudged as idle 46 minutes later, a wake that re-reads a whole context to
 * say nothing.
 *
 * A LEAF, like `claim-stall.ts`, which calls it: it imports nothing from the gate.
 *
 * NOT A RUNG: the body's prose. #134's body names the row in a sentence after `Closes: none`, and a sentence is not a field.
 */
import type { FailureEvent } from "./failure-ledger.ts";
import { SESSION_PREFIX } from "./project-vocabulary.ts";

/** The rungs, in the order they are tried; `ownsPr` returns the first that matched. */
export const RUNGS = Object.freeze(["branch", "row-suffix", "title", "session-label"]);

/**
 * `trackerRepo` is the home repository (`owner/repo`) the row lives in, which the title rung's reference names; without it that rung cannot match, and a rung that cannot be read is no match, never a guess. `soleHolder` is whether the session holds no other claimed row: only then does its label say WHICH row a pull request is for
 */
export type Claim = { row: number, branch: string | null, session: string, trackerRepo?: string, soleHolder?: boolean };
/** a `gh pr list --json` object, open or merged */
export type OwnablePr = { headRefName?: string, title?: string, labels?: ({ name?: string } | string)[] };

/** A character that can sit inside a repository reference, so `x/a11ign#3390` is not read as `a11ign#3390`. */
const REFERENCE_CHAR = /[\w./-]/;

/**
 * The rung that says `pr` is the claimant's, or `null`. The property is "if and only if one rung says so", in either repository and in either lane.
 * What it does NOT decide: a merge dated before the claim is another instance's work, which is a question about TIME and stays with the caller.
 * @param {Claim} claim @param {OwnablePr} pr @returns {typeof RUNGS[number] | null}
 */
export function ownsPr(claim: Claim, pr: OwnablePr): typeof RUNGS[number] | null {
  const head = pr.headRefName;
  if (head !== undefined && claim.branch !== null && head === claim.branch) return "branch";
  if (head !== undefined && head.endsWith(`-${claim.row}`)) return "row-suffix";
  if (claim.trackerRepo !== undefined && pr.title !== undefined && titleEndsWithReference(pr.title, `${claim.trackerRepo}#${claim.row}`)) return "title";
  // MEASURED LIVE (#3445, Done-when 3): a standing seat holds several rows, and `session:orchestrator` on #3460 (row #3397's) read as the work of
  // #3443 and #2913 beside it, and `session:ceo` on three dependabot pull requests suppressed #1756's idle nudge. The label names a session, not a row.
  if (claim.soleHolder === true && carriesSessionLabel(pr, claim.session)) return "session-label";
  return null;
}

/** @param {OwnablePr} pr @param {string} session @returns {boolean} */
function carriesSessionLabel(pr: OwnablePr, session: string): boolean {
  return (pr.labels ?? []).some((label) => String(typeof label === "string" ? label : label?.name) === `${SESSION_PREFIX}${session}`);
}

/**
 * Whether a title ENDS with `reference` (`owner/repo#n`), bare or in the parentheses both agent-org titles carry it in. The character before it must not
 * extend it (`x/a11ign/a11ign#3390` is another repository's), and "ends with" already refuses `#13390` for row 3390 because the reference carries its `#`.
 * @param {string} title @param {string} reference @returns {boolean}
 */
function titleEndsWithReference(title: string, reference: string): boolean {
  const bare = title.trimEnd().replace(/\)$/, "");
  if (!bare.endsWith(reference)) return false;
  const before = bare.slice(0, bare.length - reference.length).slice(-1);
  return before === "" || !REFERENCE_CHAR.test(before);
}

/**
 * `owner-unresolved` events (#4450): a pull request the owner ladder could name nobody for (its `ceo` rung). `sourceOf` is the ladder (`ownerOfPr`), handed in so this stays a leaf.
 * THE REF IS THE PULL REQUEST (`<repo>#<n>`), so one that stays unowned is one event however many ticks see it.
 * agent-org#1271: a pull request the ladder could not look up because the open rows were not read (`ownerRowsUnread`, set by `withClosingRowOwners`) is
 * left out and counted on `say`: a refused read is not the ladder failing to name an owner, and a tick that read nothing must not file one.
 * @param {any[]} prs @param {(pr: any) => { source: string }} sourceOf @param {string} homeRepo the repository of a pull request that carries no `repo`
 * @param {(line: string) => void} say where the count of the pull requests left out goes (stderr, like the other recorders)
 */
export function unresolvedOwnerEvents(prs: any[], sourceOf: (pr: any) => { source: string }, homeRepo: string,
  say: (line: string) => void = (line) => process.stderr.write(`${line}\n`)): FailureEvent[] {
  const unowned = prs.filter((pr) => sourceOf(pr).source === "ceo");
  const unread = unowned.filter((pr) => pr?.ownerRowsUnread === true).length;
  if (unread > 0) say(`owner-unresolved: ${unread} pull request(s) not recorded, the open rows were not read this tick`);
  return unowned.filter((pr) => pr?.ownerRowsUnread !== true).map((pr) => ({ classKey: "owner-unresolved", ref: `${pr?.repo || homeRepo}#${pr?.number}` }));
}
