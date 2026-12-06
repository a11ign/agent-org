/** Shared by the readings tests: the contract's own example (the header of `reading.ts`), and readings made from it. */
import type { Miss, Reading } from "./reading.ts";

/** One missed target as a reading lists it. */
export const PASS_RATE: Miss = { id: "acme/app firstRunPassRate", label: "acme/app: First-run pass rate", value: "72%", target: "at least 80%" };
export const QUEUE_FAILURES: Miss = { id: "acme/app mergeQueueFailureRate", label: "acme/app: Merge-queue failures", value: "9%", target: "under 5%" };

/** The contract's example, as an object a test changes one field of. */
export const GOOD = {
  schema: 1, name: "ci-health", title: "CI health", period: "2026-11-30", cadenceDays: 7,
  text: "acme/app First-run pass rate: 72% (target at least 80%) MISSED\nacme/app Merge-queue failures: 2% (target under 5%) MET",
  misses: [PASS_RATE],
} as const satisfies Reading;

/** A reading of `period` that missed `misses`, from the example, with `over` changing any of its fields. */
export const readingOf = (period: string, misses: readonly Miss[] = [PASS_RATE], over: Partial<Reading> = {}): Reading => ({ ...GOOD, period, misses, ...over });
