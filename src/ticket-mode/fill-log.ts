// @ts-check
import { type FillState, type HeldRun, newFillState } from "./health-figures.ts";

/** What the pool remembers of its `fill()` passes, in memory. Each method records one thing a pass reports; {@link FillLog.read} gives a copy to read the figures from. */
export class FillLog {
  #state: FillState = newFillState();

  /** A copy of what the log remembers now: a later report does not change it. */
  read(): Readonly<FillState> {
    return { ...this.#state };
  }

  /** Whether the instance has been told to stop. */
  isStopping(): boolean {
    return this.#state.stopping;
  }

  /** Why the board is starting nothing on purpose, or null. */
  holdReason(): string | null {
    return this.#state.holding;
  }

  /** A pass ran to its end at `at`: any early return it had recorded goes. */
  completed(at: number): void {
    this.#state = { ...this.#state, completedAt: at, early: null };
  }

  /** A pass gave up before its end at `at`, for `reason`. */
  gaveUp(reason: string, at: number): void {
    this.#state = { ...this.#state, early: { reason, at } };
  }

  /**
   * The pass is not starting anything on purpose, for `reason`, or is again (null). A hold keeps when it began while one reason follows another, so its age is the whole hold's (A11-473). The clock `now` is read
   * only when a hold begins.
   */
  holds(reason: string | null, now: () => number): void {
    const holdingSince = reason === null ? null : this.#state.holding === null ? now() : this.#state.holdingSince;
    this.#state = { ...this.#state, holding: reason, holdingSince };
  }

  /** `runs` are the queued runs the latest pass held for what is known of their blockers or plan, each with why (A11-364). */
  held(runs: readonly HeldRun[]): void {
    this.#state = { ...this.#state, held: runs };
  }

  /** The instance is stopping: the pool starts nothing from now on. */
  stop(): void {
    this.#state = { ...this.#state, stopping: true };
  }

  /** A run was recorded as starting at `at`. */
  started(at: number): void {
    this.#state = { ...this.#state, lastStartAt: at };
  }
}
