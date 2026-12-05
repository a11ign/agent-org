// no-token: none -- pure functions over records in memory
import { test } from "node:test";
import assert from "node:assert/strict";
import type { CheckRecord, ChecksFile } from "../after-merge/checks.ts";
import { type ArchiveFacts, ARCHIVE_AFTER_DAYS, checksDone, MAX_ARCHIVES_PER_PASS, toArchive as chooseTickets } from "./archive-choice.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-05T12:00:00.000Z");
const closed = (key: string, days: number, openChildren = 0) => ({ key, closedAt: NOW - days * DAY, openChildren });
const check = (key: string, n: number, state: CheckRecord["state"]): CheckRecord => ({ id: `${key}#${n}`, key, url: null, line: "a line", owner: null, runner: "agent", listedAt: 1, state });
const checksOf = (...records: CheckRecord[]): ChecksFile => ({ checks: Object.fromEntries(records.map((record) => [record.id, record])) });
/** The keys `chooseTickets` picks of `closed` by `facts` at `now`. */
const toArchive = (closed: Parameters<typeof chooseTickets>[0], facts: ArchiveFacts, now: number): string[] => chooseTickets(closed, facts, now).map(({ key }) => key);
const NO_FACTS = { openPulls: new Set<string>(), kept: new Set<string>(), checks: checksOf() };

test("A11-535: a ticket closed more than 7 days ago with nothing open is archived; one closed within the days is not", () => {
  assert.equal(ARCHIVE_AFTER_DAYS, 7);
  assert.deepEqual(toArchive([closed("A11-1", 8), closed("A11-2", 3), closed("A11-3", 6.9)], NO_FACTS, NOW), ["A11-1"]);
});

test("A11-535: an open sub-issue, an open pull request or a key the board keeps (an unsettled run, a reliability watch) keeps a ticket", () => {
  const facts = { ...NO_FACTS, openPulls: new Set(["A11-2"]), kept: new Set(["A11-3"]) };
  assert.deepEqual(toArchive([closed("A11-1", 8, 1), closed("A11-2", 8), closed("A11-3", 8), closed("A11-4", 8)], facts, NOW), ["A11-4"]);
});

test("A11-535: a ticket is archived once every After-merge check of it passed or was superseded, or it has none; an open or a failed one keeps it", () => {
  const checks = checksOf(check("A11-1", 1, "passed"), check("A11-1", 2, "superseded"), check("A11-2", 1, "passed"), check("A11-2", 2, "open"), check("A11-3", 1, "failed"));
  assert.deepEqual([checksDone(checks, "A11-1"), checksDone(checks, "A11-2"), checksDone(checks, "A11-3"), checksDone(checks, "A11-4")], [true, false, false, true]);
  assert.deepEqual(toArchive(["A11-1", "A11-2", "A11-3", "A11-4"].map((key) => closed(key, 8)), { ...NO_FACTS, checks }, NOW), ["A11-1", "A11-4"]);
});

test("A11-535: a pass archives the oldest first, and at most its limit", () => {
  const many = Array.from({ length: MAX_ARCHIVES_PER_PASS + 5 }, (_, i) => closed(`A11-${i + 1}`, 8 + i));
  const chosen = toArchive(many, NO_FACTS, NOW);
  assert.equal(chosen.length, MAX_ARCHIVES_PER_PASS);
  assert.equal(chosen[0], `A11-${MAX_ARCHIVES_PER_PASS + 5}`, "the one closed longest ago comes first");
});
