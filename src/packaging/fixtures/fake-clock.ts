/** A clock a test moves by hand: the code under test reads `now()`, and the test's fakes `advance` it as their work costs time. */
export class FakeClock {
  #ms: number;

  constructor(ms: number) {
    this.#ms = ms;
  }

  now(): number {
    return this.#ms;
  }

  advance(ms: number): void {
    this.#ms += ms;
  }

  set(ms: number): void {
    this.#ms = ms;
  }
}
