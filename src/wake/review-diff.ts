/**
 * A LEAF (A11-375): it imports nothing. `src/plugins/manifest.ts` names this type for the gate's `reviewDiffAsync`. Every file that loads the manifest (the closure walks of `acceptance-commands.ts` and
 * `board-snapshot-scope`, and `state.ts`'s leaf check) would otherwise reach `reviewer-start-steps.ts`, and through it the reviewer's token and GitHub account. A type the manifest names lives where loading it costs nothing.
 */

/**
 * A pull request's own diff, as the code host lists its files: `head` against the merge base of `head` with `base` as it is NOW, fetched by the tick, so a `main` the branch merged in is not
 * this pull request's. `baseTip` is the base branch's commit it was worked out against, and `files` every path it changes, both sides of a rename.
 */
export type ReviewDiff = Readonly<{ base: string; baseTip: string; mergeBase: string; head: string; files: readonly string[] }>;
