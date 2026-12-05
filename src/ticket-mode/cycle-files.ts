// @ts-check
// module: the files the planner's round for a wait cycle is given or leaves beside its outcome file (A11-497)

/**
 * What the board leaves beside the outcome file of the planner's round for a wait cycle of blockers alone (A11-497), which no worker may write. The round has the mark `cycle-planner-run`, which holds the cycle's blocker relations
 * as JSON (`{ "id": "<keys>", "edges": [{ "from": "<KEY>", "to": "<KEY>" }] }`), and its Stop is refused until it has written `cycle-decision.json`: `{ "from": "<KEY>", "blocker": "<KEY>", "reason": "<one line>" }`, one of those
 * relations, which the board stops waiting on. A round that escalates writes no decision: it ends `needs-human`, naming an item of the escalation list.
 */
/** The mark the board leaves for the planner's round for a wait cycle, holding the cycle's blocker relations. */
export const CYCLE_PLANNER_FILE = "cycle-planner-run";
/** What the planner's round for a wait cycle writes: the blocker relation the board stops waiting on, and why. */
export const CYCLE_DECISION_FILE = "cycle-decision.json";
