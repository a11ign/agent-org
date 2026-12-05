// @ts-check
/** What the board logs while a test acts (A11-496): its `log` writes each line to stderr, which this takes for the length of the act and gives back after, whatever the act does. */

/** Every write to stderr while `act` runs, one entry each: the board's log lines. */
export async function boardLogOf(act: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = [];
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  await restoringAfter(act, write);
  return lines;
}

/** Runs `act`, then puts `write` back as stderr's writer, even when `act` throws. */
async function restoringAfter(act: () => Promise<unknown>, write: typeof process.stderr.write): Promise<void> {
  try {
    await act();
  } finally {
    process.stderr.write = write;
  }
}
