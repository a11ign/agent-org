// @ts-check

/** Lets one run of a sweep through at a time: a sweep asked for while one is under way is answered at once with its idle value. Also keeps what the run a caller last tracked settles on. */
export class SweepGate {
  #busy = false;
  #tracked: Promise<void> = Promise.resolve();

  /** Runs `sweep` unless one is already under way, which answers `idle` at once. The gate is shut before the first `await`, so two calls in one turn never both run, and it opens however `sweep` ends. */
  runAlone<T>(idle: T, sweep: () => Promise<T>): Promise<T> {
    if (this.#busy) return Promise.resolve(idle);
    this.#busy = true;
    return this.#runThenOpen(sweep);
  }

  /** Keeps `started`, a sweep the caller just started, as what {@link SweepGate.settled} answers. */
  track(started: Promise<void>): void {
    this.#tracked = started;
  }

  /** What the sweep last tracked settles on: resolved until one is tracked. */
  settled(): Promise<void> {
    return this.#tracked;
  }

  /** Runs `sweep`, and opens the gate once it ends, whether it resolved or threw. */
  async #runThenOpen<T>(sweep: () => Promise<T>): Promise<T> {
    try {
      return await sweep();
    } finally {
      this.#busy = false;
    }
  }
}
