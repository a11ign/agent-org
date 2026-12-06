// @ts-check
/**
 * The settings rows of `tickets.operator` (A11-555), in the order `config-schema.ts` lists them: the operator run's switch, its two caps, its model and its budget per session.
 */
import type { SchemaEntry } from "./config-schema.ts";

const HOST = "host.json" as const;

/** The rows of the operator run's settings, spread into the schema where the `tickets` block's other rows are. */
export const OPERATOR_ROWS: readonly SchemaEntry[] = [
  { key: "tickets.operator", file: HOST, group: "Workers", type: "{ enabled, runsPerDay, actionsPerRun, model, maxBudgetUsd }", absent: "default", default: "{ \"enabled\": true, \"runsPerDay\": 24, \"actionsPerRun\": 8, \"model\": \"haiku\", \"maxBudgetUsd\": 0.5 }",
    explanation: "The operator run (A11-555): every 30 minutes, when needs_attention holds an item the board lets it work, the board asks one headless session on a cheap model what to do about each such item, and carries out the answer itself, through the same tools the chairman's session calls (respond, retry, queue on the saved choice, rerun_checks, ask_rebase, link, comment). The session has no tool of its own and cannot act. The board never shows it an item that is a person's (a session ask, a trust defect, a run that needs you, a full tracker, a held filing), refuses any action the item's kind does not allow, and stops after actionsPerRun actions; it starts at most runsPerDay sessions a UTC day, and none when nothing is left to work. Each action is a board log line that starts \"operator: \" (board_log kind operator), and each run's items, actions, cost and the answer's state are kept in operator-runs.json for 14 days.", breaks: "An enabled that is not true or false, a runsPerDay that is not a whole number of 0 or more, an actionsPerRun that is not a whole number above 0, a model that is not one word, a maxBudgetUsd that is not a number above 0, and any other key are refused by name. Too high an actionsPerRun lets one wrong answer reach further; too low a runsPerDay leaves routine items for a person.", edit: { editable: false, why: "an object is changed as a whole: edit tickets.operator" } },
  { key: "tickets.operator.enabled", file: HOST, group: "Workers", type: "true or false", absent: "default", default: "true",
    explanation: "false stops the operator run: no session starts, and nothing else changes.", breaks: "Not true or false is refused by name.", edit: { editable: false, why: "an object is changed as a whole: edit tickets.operator" } },
  { key: "tickets.operator.runsPerDay", file: HOST, group: "Workers", type: "whole number of runs, 0 or more", absent: "default", default: "24",
    explanation: "The most sessions the operator starts in a UTC day (N). The count is read from operator-runs.json, so a board restart does not reset it. 0 runs none.", breaks: "Not a whole number of 0 or more is refused by name.", edit: { editable: false, why: "an object is changed as a whole: edit tickets.operator" } },
  { key: "tickets.operator.actionsPerRun", file: HOST, group: "Workers", type: "whole number of actions, 1 or more", absent: "default", default: "8",
    explanation: "The most actions one session's answer may take (M). An entry past it is refused and logged as over the cap; leaving an item for the deciding agent, the chairman or the filer is not an action.", breaks: "Not a whole number above 0 is refused by name.", edit: { editable: false, why: "an object is changed as a whole: edit tickets.operator" } },
  { key: "tickets.operator.model", file: HOST, group: "Workers", type: "one word", absent: "default", default: "haiku",
    explanation: "The model the operator's session runs on. Set it to sonnet if a week of operator-runs.json shows Haiku leaving routine items or choosing wrongly.", breaks: "Not one word is refused by name.", edit: { editable: false, why: "an object is changed as a whole: edit tickets.operator" } },
  { key: "tickets.operator.maxBudgetUsd", file: HOST, group: "Workers", type: "number of dollars above 0", absent: "default", default: "0.5",
    explanation: "The most one operator session may spend, in dollars: claude stops the session at it, and the run is recorded as over-budget with no action taken. With the default runsPerDay the day's ceiling is 24 times this.", breaks: "Not a number above 0 is refused by name.", edit: { editable: false, why: "an object is changed as a whole: edit tickets.operator" } },
];
