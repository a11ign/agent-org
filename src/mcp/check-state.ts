// @ts-check
/**
 * What a pull request's check says, as `pr`'s concise answer and `arm`'s green check both read it (A11-477, A11-506). PURE.
 *
 * One reading for both, so `pr` never shows a check as green that `arm` refuses as red, or the other way round.
 */
import type { PullRecordCheck } from "../plugins/contracts/code-host-pull-record.ts";

/** The conclusions that are a pass. */
export const GREEN: ReadonlySet<string> = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

/** Whether `check` has not concluded yet. PURE. */
export const isPending = (check: PullRecordCheck): boolean => check.status !== "COMPLETED" || check.conclusion === null;

/** Whether `check` concluded, and not with a pass. PURE. */
export const isRed = (check: PullRecordCheck): boolean => !isPending(check) && !GREEN.has(check.conclusion ?? "");
