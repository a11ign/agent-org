// @ts-check
/**
 * The settings rows of `tickets.idleFill` (A11-559), in the order `config-schema.ts` lists them: the idle fill's switch and its cap of runs per UTC day.
 */
import type { SchemaEntry } from "./config-schema.ts";

const HOST = "host.json" as const;

/** The rows of the idle fill's settings, spread into the schema where the `tickets` block's other rows are. */
export const IDLE_FILL_ROWS: readonly SchemaEntry[] = [
  { key: "tickets.idleFill", file: HOST, group: "Workers", type: "{ enabled, perDay }", absent: "default", default: "{ \"enabled\": true, \"perDay\": 10 }",
    explanation: "Whether the board fills idle slots from the ready backlog (A11-559). When free slots have stayed free for more than 15 minutes and no queued run can start, the board queues tickets from the tracker on the saved model and effort, up to the free slots and perDay a UTC day. A ticket is ready when it carries the ticket label (tickets.providers.tracker.ticketLabel), is in Backlog or Todo, has an Acceptance and a Done-when section, has no open blocker, carries no \"do not queue\" label, is not a parent, is not on the board, no other instance holds it, and its last run did not hand it to a person. Urgent comes first, then high, medium, low and none, the oldest first within a priority; a ticket whose files are disjoint from what runs comes before one that overlaps. Each such queue is logged as queued by=board reason=idle-fill. At the cap the board queues nothing more that day and needs_attention lists idle-fill-cap, naming the ready tickets that wait.", breaks: "An enabled that is not true or false, a perDay that is not a whole number of 1 or more, and any other key are refused by name. Too high a perDay spends more of the Claude allowance on runs nobody queued; a tracker without labelled (tracker contract 1.13) or with no ticketLabel gets no fill.", also: ["tickets.idleFill.enabled", "tickets.idleFill.perDay"], edit: { editable: false, why: "an object is changed as a whole: edit tickets.idleFill in the host file, or its keys below" } },
  { key: "tickets.idleFill.enabled", file: HOST, group: "Workers", type: "true or false", absent: "default", default: "true", switch: true,
    explanation: "false stops the idle fill: the board queues nothing from the backlog, and nothing else changes. Runs it already queued stay on the board.", breaks: "Not true or false is refused by name.", edit: { editable: true, input: "boolean", applies: "board" } },
  { key: "tickets.idleFill.perDay", file: HOST, group: "Workers", type: "whole number of runs, 1 or more", absent: "default", default: "10",
    explanation: "The most runs the idle fill queues in a UTC day. The count is kept in idle-fill.json in the state directory, so a board restart does not reset it, and the Runs page and board_status show it. At the cap needs_attention lists idle-fill-cap until the next UTC day.", breaks: "Not a whole number of 1 or more is refused by name.", edit: { editable: true, input: "number", applies: "board" } },
];
