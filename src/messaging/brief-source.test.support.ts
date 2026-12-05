// A test-support module (A11-502): the watch has no request source any more. Only the disabled `messaging:watch` ran it, and ticket mode labels
// no row `needs:chairman`. The listener still answers a request message it is shown (its buttons, a walk's Done and Stuck), so the tests of that
// answering side need the first message sent. This source sends it as the removed one did: the brief's event from `requestEvent`, at the step
// the ledger says a walk is on, under a walk's keyboard or the request's.
import { requestActions, walkActions } from "./answers.ts";
import { type RequestRow, requestEvent, requestKey } from "./sources/requests.ts";
import { walkPosition } from "./walk.ts";
import type { Source } from "./watch.ts";

/** A source that asks the chairman about each row `rowsOf` returns this tick; a row whose brief is refused sends nothing and is noted. */
export function briefSource(repo: string, rowsOf: () => RequestRow[] | Promise<RequestRow[]>): Source {
  return {
    name: "requests",
    async observe({ now, history }) {
      const events: Record<string, unknown>[] = [];
      const notes: { key: string; reason: string; }[] = [];
      for (const row of await rowsOf()) {
        const key = requestKey(repo, row.number);
        const { event, options, walk, act, problem } = requestEvent({ repo, row, now, position: walkPosition(history, key) });
        if (problem !== null) notes.push({ key, reason: problem });
        if (event === null) continue;
        const actions = walk === null ? requestActions(options, act) : walkActions();
        events.push(actions.length === 0 ? event : { ...event, actions });
      }
      return { events, notes };
    },
  };
}
