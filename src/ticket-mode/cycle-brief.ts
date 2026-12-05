// @ts-check
// module: the planner's brief for the round that breaks a wait cycle of blockers alone (A11-497)
import type { Ticket } from "./source.ts";
import { connectorsText, MISSING_SKILL, quoted, STALLING_COMMANDS } from "./brief-common.ts";
import { relationsWords } from "./cycle-decision.ts";
import { CYCLE_DECISION_FILE } from "./cycle-files.ts";
import { ESCALATION_RULE } from "./escalation.ts";
import { outcomeExamples } from "./outcome.ts";
import type { CycleEdge } from "./queue/queue-cycle.ts";
import { OUTCOME_FILE } from "./worker-files.ts";

/** What the planner reads of a wait cycle: the board's sentence for it, its blocker relations, and each of its tickets as the board holds them. */
export type CycleFacts = Readonly<{ sentence: string; edges: readonly CycleEdge[]; tickets: readonly Ticket[] }>;

/** One ticket of the cycle as the brief shows it: its key, title and link, then its description quoted, which holds its Decisions. */
const ticketSection = ({ key, title, url, description }: Ticket): string => `### ${key}: ${title}\n\n${url}\n\n${quoted(description)}`;

/**
 * The planner's round for a wait cycle made only of blocker relations between queued runs (A11-497), as markdown. Nothing live in the cycle can be released, and a wait cycle is not on the escalation list, so the cycle does not go to a
 * person: it comes to the planner, who reads the tickets, their Decisions and their blocker relations, and DECIDES which relation the board stops waiting on. It writes that one relation to `cycle-decision.json`; or it escalates with a
 * `needs-human` outcome, only when the reason is an item of the escalation list.
 */
export function cycleBriefText({ seat, ticketDir, facts, notes, connectors = [] }: Readonly<{
  seat: Ticket; ticketDir: string; facts: CycleFacts; notes?: string; connectors?: readonly string[];
}>): string {
  const relations = facts.edges.map(({ from, to }) => `- ${to} blocks ${from}`).join("\n");
  return `# ${seat.key}: wait-cycle round (planner)

These queued tickets wait on each other through their blocker relations alone, so none of them can start, and the board has no live run of theirs to release. A wait cycle is not on the escalation list, so it does not go to a person: it comes to you. You are the planner. You are unattended: nobody will answer a question, so decide, write your decision, and end by writing the outcome file below. You change no code, open no pull request and change nothing in the tracker.

## The cycle

${facts.sentence}

Its blocker relations, the only ones you may break:

${relations}

## Its tickets

${facts.tickets.map(ticketSection).join("\n\n")}

## What to do

1. Read each ticket, its \`## Decisions\` (a person's decisions, which you neither amend nor override), and what each says it needs from the others. Decide which blocker relation is the one the work can go without: the ticket that can start first and leave the other's need to a later step, or the relation that was recorded in error. Where you would have recommended an option, take it.
2. **Break one relation.** Write \`${ticketDir}/${CYCLE_DECISION_FILE}\`: \`{ "from": "<the ticket that stops waiting>", "blocker": "<the ticket it no longer waits on>", "reason": "<one line: why this one>" }\`. It must be one of ${relationsWords(facts.edges)}. The board stops waiting on that blocker for that ticket and starts it: the tracker still lists the relation, and the board's comment says why it no longer waits on it.
3. **Escalate** only when the reason is an item of the escalation list below. Do not write \`${CYCLE_DECISION_FILE}\`: stop with a \`needs-human\` outcome whose \`escalation\` names the item. A cycle that only needs an order is not one. If every relation can be broken only by contradicting a ticket's own Decisions, that is the \`contradicts\` item.

${ESCALATION_RULE}

${MISSING_SKILL}

${STALLING_COMMANDS}
${connectorsText(connectors)}${notes?.trim() ? `\n## On this machine\n\n${notes.trim()}\n` : ""}
## The outcome file

Write \`${ticketDir}/${OUTCOME_FILE}\` as the last thing you do, after \`${CYCLE_DECISION_FILE}\`, with exactly one of:

\`\`\`json
${outcomeExamples(["planned", "needs-human"])}
\`\`\`

Write \`planned\` when you have written your decision; the Stop hook refuses it until \`${CYCLE_DECISION_FILE}\` names one of the cycle's blocker relations. A person may answer you here after a \`needs-human\` outcome. If one does, carry on with what they said, and write the outcome file again as the last thing you do.
`;
}
