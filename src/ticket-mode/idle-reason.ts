// @ts-check

/** The reason `fill` last said it started nothing (A11-359), so the same one is said once and not on every pass. Kept in memory: a restart says it again. */
export class IdleReason {
  #said: string | null = null;

  /** Whether `reason` is the one said last: a pass with no reason (null) after one with none is a repeat too. */
  isRepeat(reason: string | null): boolean {
    return this.#said === reason;
  }

  /** Keeps `reason` as the one said last; null makes the next reason new. */
  keep(reason: string | null): void {
    this.#said = reason;
  }
}
