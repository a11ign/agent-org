// THE LISTENER'S OFFSET, KEPT IN A FILE (a11ign/a11ign#2907; moved out of the Telegram provider by A11-162). A provider that listens asks for updates from an offset and moves it as it handles
// them, and where the offset is kept is the core's: one small file per host, owned by the listener, whichever provider is listening.
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { dirname } from "node:path";

import { attempt } from "../lib/attempt.ts";

const OFFSET_FILE_MODE = 0o600;
const OFFSET_DIRECTORY_MODE = 0o700;

/**
 * Where the offset is kept, so a restart asks from it. A corrupt or unreadable file is "no offset": the ledger's dedupe makes asking from
 * the beginning of what Telegram still holds safe, and a listener that refuses to start over a bad cache is worse than one that replays.
 */
export function createOffsetStore(path: string, { log = () => {} }: { log?: (line: string) => void; } = {}): { path: string; read: () => number | undefined; write: (offset: number) => void; } {
  return {
    path,
    read: () => readOffset(path, log),
    write: (offset) => writeOffset(path, offset),
  };
}

/** The offset the file at `path` holds, or undefined, said to `log` unless there is simply no file. */
function readOffset(path: string, log: (line: string) => void): number | undefined {
  const file = attempt((): unknown => JSON.parse(readFileSync(path, "utf8")).offset);
  if (!file.ok) {
    if ((file.error as NodeJS.ErrnoException).code !== "ENOENT") log(`offset file ${path} is unreadable (${(file.error as Error).message}); asking from the start`);
    return undefined;
  }
  if (Number.isSafeInteger(file.value) && (file.value as number) >= 0) return file.value as number;
  log(`offset file ${path} does not hold an offset; asking from the start`);
  return undefined;
}

/** Replaces the file at `path` with one holding `offset`. */
function writeOffset(path: string, offset: number): void {
  mkdirSync(dirname(path), { recursive: true, mode: OFFSET_DIRECTORY_MODE });
  const temporary = `${path}.${process.pid}.tmp`;
  writeTemporary(temporary, { offset });
  renameSync(temporary, path);
}

/** Writes `record` to a new file at `temporary`, created 0600 to be renamed into place: a crash leaves the old file or the whole new one, never half of one. One that cannot be written is removed. */
function writeTemporary(temporary: string, record: { offset: number; }): void {
  const descriptor = openSync(temporary, "w", OFFSET_FILE_MODE);
  const written = attempt(() => writeSync(descriptor, `${JSON.stringify(record)}\n`));
  closeSync(descriptor);
  if (written.ok) return;
  unlinkSync(temporary);
  throw written.error;
}
