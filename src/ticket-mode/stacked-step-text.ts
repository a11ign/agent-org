// @ts-check
import type { MergedStep, StepBase } from "./board-view/plan-steps.ts";

/** What the brief of a step stacked on the step before it says (A11-557): the steps done, the open pull request it is built on, the command that makes its worktree, and how it opens its pull request on that base. */
export type StackedStepBrief = Readonly<{ steps: readonly MergedStep[]; base: StepBase; worktreeCommand: string; opening: string }>;

/** The rules of a stacked step, each worded for the step `step` of the brief `brief`: the rules of any stacked run (`stackText` in `worker-files.ts`), said of the step before it. */
const RULES: readonly ((brief: StackedStepBrief, step: number) => string)[] = [
  ({ base, worktreeCommand }, step) => `Make your worktree from step ${base.step}'s branch: \`${worktreeCommand} ${base.repo} --from ${base.branch} --step ${step}\`. It makes your branch, \`<the ticket's branch>-step-${step}\`, from the pushed copy of that branch, in the worktree step ${base.step} left. Check the branch first: \`gh pr view ${base.url} --json headRefName\`, and use that one where it differs.`,
  ({ base, opening }) => `Open your pull request in place of the pull request step below, with its base set to step ${base.step}'s branch: ${opening}. Never push to step ${base.step}'s pull request or its branch.`,
  ({ base }) => `Link it, bottom first: \`gh stack link ${base.url} <your pull request url>\`. Run no other \`gh stack\` command.`,
  ({ base }) => `Say in your pull request body that it is stacked on step ${base.step}'s pull request ${base.url}.`,
  ({ base }) => `Step ${base.step}'s branch may move while you work, as its review is answered. Never rebase it, merge it in, or force-push while you work: agent-org merges that branch into yours for you after you stop. If that merge conflicts, a round after that starts with the conflict, and that round merges the branch in by hand. If \`git fetch\` shows that branch rewritten, that is expected: finish your work.`,
  ({ base }) => `Once step ${base.step}'s pull request has merged, agent-org retargets yours to the default branch itself. It then merges the default branch into yours. If that conflicts, you get a conflict round that names the pull request that merged: merge the default branch in, keep both changes, re-run the checks and push. Until it retargets, your pull request's base can be a stale branch. That is expected, not a failure: do not retarget, rebase, push or merge to fix it.`,
  ({ base }) => `A stacked step needs no person to merge: once your pull request is approved, its required checks are green and step ${base.step}'s has merged, the arm bot merges it with GitHub's stack merge. Never unstack a stack: that is the person's, and the hook refuses it.`,
];

/** The steps `steps` of a plan, one line each: the pull requests that finished it, and whether it is still in review. */
const doneLines = (steps: readonly MergedStep[]): string => steps.map(({ step, of, prs, open, counted }) =>
  `- step ${step} of ${of}${open ? ", open, in review" : ", merged"}: ${prs.join(", ") || "no pull request recorded"}${counted ? " (counted by the board: the Partial line named no step)" : ""}`).join("\n");

/**
 * The section for a step the board queued while the pull request of the step before it is still in review (A11-557), which replaces the one for steps already merged: the step before is open, not merged, and this step, the one after the last of `brief`'s steps, is built
 * on its branch, with its own pull request based on that one. The rules are those of any stacked run: never rebase or force-push, agent-org merges a moved base in, and agent-org retargets the pull request when the one below merges. PURE.
 */
export function stackedStepText(brief: StackedStepBrief): string {
  const { base, steps } = brief;
  const last = steps.at(-1);
  const step = (last?.step ?? base.step) + 1;
  const rules = RULES.map((rule, at) => `${at + 1}. ${rule(brief, step)}`).join("\n");
  return `\n## Steps in review: you are stacked on step ${base.step}\n\nThis ticket's plan has numbered steps, one pull request each. The board queued you while the pull request of step ${base.step} is still in review, and built you on its branch \`${base.branch}\` (the pull request is ${base.url}). These steps are done:\n\n${doneLines(steps)}\n\nThis run does step ${step} of ${last?.of ?? step}, and only that step.\n\n${rules}\n`;
}
