// @ts-check
// module: one Decisions write per ticket at a time (A11-467) -- the lock the answer route and the decision route share
//
// Both read the ticket's description, add an entry and write the whole description back. Two at once for one ticket would each start from the same text, and the second write would drop the first one's entry
// while both answered 200. So each holds the ticket here for its read-and-write, and the other is refused while it does. A key is held by its upper-case form, as a tracker matches keys without regard to case.

const held = new Set<string>();

/** The refusal of a Decisions write while another holds the ticket. */
export const DECISIONS_BUSY = (key: string): string => `a decision or an answer for ${key} is being written: send yours when it has been`;

/** Hold `key` for a Decisions write: true when it was free and is now held, false when another write holds it. Release it with {@link releaseDecisions}. */
export function holdDecisions(key: string): boolean {
  const ticket = key.toUpperCase();
  if (held.has(ticket)) return false;
  held.add(ticket);
  return true;
}

/** Release `key`, held by {@link holdDecisions}. */
export const releaseDecisions = (key: string): void => {
  held.delete(key.toUpperCase());
};
