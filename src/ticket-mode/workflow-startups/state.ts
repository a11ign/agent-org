// @ts-check
/**
 * What the workflow-startups source remembers (A11-534): `workflow-startups.json` in the board's state directory, the workflows found stuck in each repository at its last read, by `owner/name`. The board's signals are written from it.
 * It is kept because one read sees only a repository's newest runs: a stuck trigger whose failures have left that window is still stuck until a run on it starts. Written whole, beside the old file, then renamed over it.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { StuckWorkflow } from "./detect.ts";

/** The workflows found stuck, by repository (`owner/name`). */
export type StartupsRecord = Readonly<Record<string, readonly StuckWorkflow[]>>;

/** The file the record is kept in, in the board's state directory `stateDir`. */
export const workflowStartupsPath = (stateDir: string): string => join(stateDir, "workflow-startups.json");

/** The record in `stateDir`, or none when there is no file. A file that cannot be read THROWS: read as empty, a stuck workflow in it would be forgotten and its signal cleared. */
export function loadStartups(stateDir: string): StartupsRecord {
  const path = workflowStartupsPath(stateDir);
  if (!existsSync(path)) return {};
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed)) throw new Error(`${path} is not a record of the workflows that do not start`);
  return parsed;
}

/** Replace the record in `stateDir` with `record`: written beside the old file, then renamed over it. */
export function saveStartups(stateDir: string, record: StartupsRecord): void {
  const path = workflowStartupsPath(stateDir);
  const next = `${path}.next`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(next, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(next, path);
}

/** Whether `value` is what {@link saveStartups} writes: lists of stuck workflows by repository. PURE. */
function isRecord(value: unknown): value is StartupsRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((list) => Array.isArray(list) && list.every(isStuck));
}

/** Whether `value` is a {@link StuckWorkflow}: its texts, its streak, and its first and newest runs. PURE. */
function isStuck(value: unknown): value is StuckWorkflow {
  if (typeof value !== "object" || value === null) return false;
  const { workflow, name, event, streak, first, newest } = value as Record<string, unknown>;
  return [workflow, name, event].every((text) => typeof text === "string") && typeof streak === "number" && isRun(first) && isRun(newest);
}

/** Whether `value` carries what a signal reads of a run: its id, page and creation time. PURE. */
function isRun(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const { runId, url, createdAt } = value as Record<string, unknown>;
  return typeof runId === "number" && typeof url === "string" && typeof createdAt === "number";
}
