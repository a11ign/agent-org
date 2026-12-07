import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { attempt } from "../lib/attempt.ts";

/** The tail of a transcript read first for its newest message, and the most it grows to when that tail holds none (a last line of one huge tool result). */
const TRANSCRIPT_TAIL_FIRST_BYTES = 256 * 1024;
const TRANSCRIPT_TAIL_LAST_BYTES = 32 * 1024 * 1024;

export type TimedRecord = { at: number; record: any };
type Wanted = { by: number; wanted: (record: any) => boolean };

/** The newest line of a transcript that `wanted` accepts and that is at or before `by`, with its time, read from the tail of `path` as `newestMessageAt` reads it; `null` when none is found. */
export function newestLineAt(path: string, by: number, wanted: Wanted["wanted"]): TimedRecord | null {
  const fd = openSync(path, "r");
  try {
    return newestInGrowingTail(fd, { by, wanted });
  } finally {
    closeSync(fd);
  }
}

function newestInGrowingTail(fd: number, accept: Wanted): TimedRecord | null {
  const size = fstatSync(fd).size;
  for (let window = TRANSCRIPT_TAIL_FIRST_BYTES; ; window *= 2) {
    const newest = newestOf(tailLines(fd, size, Math.min(size, window)), accept);
    if (newest !== null || window >= size || window >= TRANSCRIPT_TAIL_LAST_BYTES) return newest;
  }
}

/** The lines in the last `length` bytes of the `size`-byte file open at `fd`. A window that does not begin the file begins in the middle of a line, which is dropped. */
function tailLines(fd: number, size: number, length: number): string[] {
  const bytes = Buffer.alloc(length);
  readSync(fd, bytes, 0, length, size - length);
  const lines = bytes.toString("utf8").split("\n");
  if (length < size) lines.shift();
  return lines;
}

function newestOf(lines: string[], accept: Wanted): TimedRecord | null {
  let newest: TimedRecord | null = null;
  for (const line of lines) {
    const found = line.includes("\"timestamp\"") ? acceptedLine(line, accept) : null;
    if (found !== null && found.at > (newest?.at ?? -Infinity)) newest = found;
  }
  return newest;
}

/** `line` as `accept` takes it. A line that does not parse is the one a writer is in the middle of. */
function acceptedLine(line: string, accept: Wanted): TimedRecord | null {
  const taken = attempt(() => acceptedRecord(JSON.parse(line), accept));
  return taken.ok ? taken.value : null;
}

function acceptedRecord(record: any, { by, wanted }: Wanted): TimedRecord | null {
  if (!wanted(record) || typeof record.timestamp !== "string") return null;
  const at = Date.parse(record.timestamp);
  return !Number.isNaN(at) && at <= by ? { at, record } : null;
}
