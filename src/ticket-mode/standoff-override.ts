/**
 * The words that mark a security finding, matched anywhere in the review's text, case-insensitively, inside a word too (`vulnerab` is `vulnerable` and `vulnerability`; `auth` is also `author`). The list errs toward refusing: a refused override only costs the worker a round.
 */
export const SECURITY_WORDS: readonly string[] = ["security", "secret", "credential", "token", "permission", "injection", "xss", "csrf", "cve", "vulnerab", "pull_request_target", "chainguard", "ruleset", "auth"];

/** What the board read of the stand-off's pull request at its head: the head the read was at, whether the required checks have settled green, and the checks red there. A pull request it could not read is `undefined`. */
export type ChecksRead = Readonly<{ head: string; settled: boolean; red: readonly string[] }> | undefined;

/** What an override is judged on: the review's text (null when it was not read), and the checks at the head. */
export type OverrideFacts = Readonly<{ texts: readonly (string | null)[]; head: string; checks: ChecksRead }>;

/**
 * Why an `overridden` decision is refused, in words for the record, or null when it may stand (A11-553). A reviewer defect may be overridden; a security finding and a test failure never. An instruction in the deciding agent's brief cannot promise "never", so the board checks at settle,
 * from what it read itself: the review's text was read and names no security finding, and no required check at the stand-off's head is red or unread, all as `facts` says. The first guard that trips is the reason, and the decision is recorded as `upheld` instead. PURE.
 */
export function overrideRefusal(facts: OverrideFacts): string | null {
  const { texts, head, checks } = facts;
  if (texts.every((text) => text === null || text.trim() === "")) return "the review's text was not read, so a security finding in it cannot be ruled out";
  const word = securityWordIn(texts);
  if (word !== null) return `the review's text names "${word}", a security finding, which is never overridden`;
  const red = checksNotGreen(checks, head);
  return red === null ? null : `${red}, and a test failure is never overridden`;
}

/** The first of {@link SECURITY_WORDS} that any of `texts` holds, or null when none does. A text that is null (not read) is skipped. PURE. */
export function securityWordIn(texts: readonly (string | null)[]): string | null {
  const text = texts.filter((each): each is string => each !== null).join("\n").toLowerCase();
  return SECURITY_WORDS.find((word) => text.includes(word)) ?? null;
}

/** The words that say why the checks `read` at `head` are not known green, or null when they are: a read at another head, or none, counts as not green, as does a check still running or red. PURE. */
export function checksNotGreen(read: ChecksRead, head: string): string | null {
  if (read === undefined) return "the board has not read the pull request's checks";
  if (read.head !== head) return `the board's last read of the pull request's checks is at ${read.head.slice(0, 8)}, not ${head.slice(0, 8)}`;
  if (read.red.length > 0) return `required checks are red at ${head.slice(0, 8)}: ${read.red.join(", ")}`;
  return read.settled ? null : `the required checks at ${head.slice(0, 8)} have not settled green`;
}
