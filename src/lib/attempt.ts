/** What a piece of work came to: its value, or what it threw. The caller checks `ok` and decides what a failure means. */
export type Attempted<T> = { ok: true; value: T } | { ok: false; error: unknown };

/** Runs `work` and returns its value, or what it threw, as an `Attempted`. Nothing it throws escapes. */
export function attempt<T>(work: () => T): Attempted<T> {
  try {
    return { ok: true, value: work() };
  } catch (error) {
    return { ok: false, error };
  }
}

/** Awaits `work` and returns its value, or what it threw or rejected with, as an `Attempted`. Nothing it throws escapes. */
export async function attemptAsync<T>(work: () => Promise<T> | T): Promise<Attempted<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return { ok: false, error };
  }
}

/** The message of `error`, what was thrown: an `Error`'s `message`, or anything else as a string. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
