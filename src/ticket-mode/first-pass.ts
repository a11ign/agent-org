// @ts-check

/** Whether this instance's first watch pass has read the restart record (A11-279): that first pass is itself a restart, and only it. */
export class FirstPass {
  #passed = false;

  /** Whether no pass has been recorded yet. */
  isFirst(): boolean {
    return !this.#passed;
  }

  /** Records that a pass read the restart record: no later pass is the first. */
  pass(): void {
    this.#passed = true;
  }
}
