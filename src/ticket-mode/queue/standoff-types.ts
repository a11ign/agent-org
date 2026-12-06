// @ts-check
// module: what a run records of a stand-off (A11-290) -- the types, apart from the entry that holds it

/**
 * What the deciding agent decided about a stand-off (A11-290, A11-553): it `amended` the disputed decision in the plan, `upheld` the decision and the review's reasons, or `overridden` the review's block as a reviewer defect, and why. The board
 * refuses an `overridden` decision that a security finding or a red check forbids (`standoff-override.ts`) and records it as `upheld`.
 */
export type PlannerDecision = Readonly<{ decision: "amended" | "upheld" | "overridden"; reason: string }>;

/**
 * A STAND-OFF (A11-290): a re-review of a pull request's head that stayed not convinced at an unchanged head, after the worker answered its block with no commit. It is recorded when the verdict door refuses the re-review (an equal patch),
 * and it goes to the planner first when the worker's reply disputes a decision of the plan or the ticket, then to the worker; a person sees it only after both routes have ended.
 * `review` is the reviewer's block the worker answered, as it wrote it (null when the host did not give its text); `reasons` is the re-reviewer's verdict file as it wrote it; `reply` is the worker's replies on the pull request since the block, or null when none was read; `decisions` is the lines of the ticket's Decisions that changed and summoned the re-review (null when none did): a re-review that stays not convinced after them goes to the planner at once, with them quoted. `stage` is where the stand-off stands: `open` (recorded, not routed), `planner` (the planner's round
 * is queued or running), `planned` (the planner has decided: `planner` says how), `worker` (the worker's round is queued or running) and `done` (both routes that apply have ended). `decidedAt` is when the planner's round ended.
 * `contested` (A11-553) marks a stand-off the board opened itself: the worker answered a stale block with a reply and no push, so there is no re-review, `reasons` is the block's own text, and the stand-off goes to the deciding agent whatever the reply says.
 * `recorded` is false while the deciding agent's decision is not yet written into the ticket's Decisions (the tracker refused the write): the board writes it again on each watch, and an `overridden` decision waits for it.
 */
export type Standoff = Readonly<{
  url: string; head: string; review: string | null; reasons: string; reply: string | null; decisions: string | null;
  stage: "open" | "planner" | "planned" | "worker" | "done";
  planner?: PlannerDecision;
  decidedAt?: number;
  contested?: true;
  recorded?: false;
}>;
