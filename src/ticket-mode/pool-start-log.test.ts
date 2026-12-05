// no-token: gh -- herdr, the tracker, the code host and the clock are the pool fixture's fakes; nothing is spawned
// A11-478: when the board opens a run, its log says so in one `start:` line, which `board_log`'s `start` kind reads
import assert from "node:assert/strict";
import { test } from "node:test";
import { kindsOf } from "./board-log-kinds.ts";
import { poolFixture } from "./pool-fixture.ts";

/** Run `act` with the board's log captured, and return the lines it wrote. */
async function captureStderr(act: () => Promise<void>): Promise<string[]> {
  const written: string[] = [];
  const write = process.stderr.write;
  process.stderr.write = ((chunk: string) => { written.push(String(chunk)); return true; }) as typeof process.stderr.write;
  try {
    await act();
  } finally {
    process.stderr.write = write;
  }
  return written;
}

test("a run the board opens is logged once as `start: <key> started in <workspace>`, a line of the start kind", async () => {
  const made = poolFixture({ keys: ["NBF-1", "NBF-2"], max: 2 });
  const written = await captureStderr(() => made.pool.tick());
  const starts = written.filter((line) => line.startsWith("ticket:serve: start: "));
  const lines = ["NBF-1", "NBF-2"].map((key) => `ticket:serve: start: ${key} started in ${made.entry(key).workspace}\n`);
  assert.deepEqual([made.entry("NBF-1").phase, made.entry("NBF-2").phase], ["running", "running"]);
  assert.deepEqual([...starts].sort(), lines, "one line each, in whichever order the two starts end");
  assert.deepEqual(kindsOf("instance", lines[0].replace(/^ticket:serve: /, "").trimEnd()), ["start"]);
});
