---
"agent-org": minor
---

The stand-off round, now the deciding agent's, runs on every machine, whether or not `tickets.planner` is set. It settles a worker's dispute of a plan decision and a reviewer's block that is a defect, and the board writes each decision into the ticket's Decisions under `## Decisions (the deciding agent, <date>)`, with the evidence the agent read. It may amend the plan's decision, uphold it, or override the review as a defect (`overridden`); the board refuses an override and records it as `upheld` when the review's text names a security word or a required check at the head is not green. A stale block the worker answered with a reply and no push opens a stand-off for the deciding agent instead of reading Needs you. An item of the escalation list (`access`, `outward`, `discard`) still reaches the chairman.
