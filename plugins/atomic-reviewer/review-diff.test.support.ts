/**
 * A test-support module (A11-375): the `reviewDiff` seam of the reviewer port, answered without `git`, for the tests that start or reprompt a reviewer over a checkout that is never made. The port works out a pull
 * request's own diff before every prompt and refuses when it cannot, so a test whose checkout is a stub needs a diff that is one too. It answers for whatever base and head it is asked, and records each ask.
 */
import type { ReviewDiff } from "../../src/plugins/manifest.ts";

/** The files the stub diff lists unless a test names its own. */
export const STUB_DIFF_FILES: readonly string[] = ["src/a.ts"];

/** A `reviewDiff` seam that answers `files` for the base and head it is asked, and the asks it was given, in order. */
export function answeredReviewDiff(files: readonly string[] = STUB_DIFF_FILES) {
  const asked: { pr: number; session: string; base: string; head: string; repoRoot?: string }[] = [];
  const reviewDiff = async (options: { pr: number; session: string; base: string; head: string; repoRoot?: string }): Promise<ReviewDiff> => {
    asked.push(options);
    return { base: options.base, baseTip: "ba5e7140", mergeBase: "3e26eba5", head: options.head, files };
  };
  return { reviewDiff, asked };
}
