// @ts-check
// module: the person's decision to close a pull request, read out of a ticket's Decisions (A11-477) -- PURE
//
// `close_pr` CLOSES NOTHING A PERSON HAS NOT DECIDED TO CLOSE. Before it reads the pull request's work or writes a word, the board looks in the ticket's Decisions (`decisionsOf`) for a line that names this pull request, by its address,
// `owner/repo#n` or `repo#n`, and says to close it (a word of the verb "close"). A line inside a code fence is an example and is not read. Only persons and the board's answer routes write Decisions: the ticket hook keeps runs out of them.
import { decisionsOf, linesOf } from "./ticket-decisions.ts";

/** The pull request a decision has to name: its address, its repository (`owner/name`) and its number. */
export type ClosingPull = Readonly<{ url: string; repository: string; number: number }>;

const CLOSE_WORD = /\bclos(?:e|es|ed|ing)\b/i;

/** `text` with every character a regular expression reads as syntax escaped. PURE. */
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * The ways a line names `pull`: its address, `owner/repo#n` and `repo#n`, each whole: not inside a longer name (`other/repo#n` names another repository's pull request) and not followed by a digit (`#57` is not `#5740`). In any case,
 * as GitHub's names are. PURE.
 */
function namesOf(pull: ClosingPull): RegExp {
  const name = pull.repository.slice(pull.repository.indexOf("/") + 1);
  const forms = [escaped(pull.url.replace(/\/$/, "")), `${escaped(pull.repository)}#${pull.number}`, `${escaped(name)}#${pull.number}`];
  return new RegExp(`(?<![\\w./-])(?:${forms.join("|")})(?![\\d\\w])`, "i");
}

/**
 * The first line of `description`'s Decisions that names `pull` and says to close it, trimmed, or null when none does. Only the Decisions are read (`decisionsOf`), and a line a code fence holds is not. PURE.
 */
export function closeDecisionOf(description: string | null | undefined, pull: ClosingPull): string | null {
  const decisions = decisionsOf(description);
  if (decisions === null) return null;
  const names = namesOf(pull);
  return linesOf(decisions).find(({ text, fenced }) => !fenced && names.test(text) && CLOSE_WORD.test(text))?.text.trim() ?? null;
}
