import { test } from "node:test";
import assert from "node:assert/strict";
import { GOOD } from "./reading.test.support.ts";
import { daysBetween, MAX_CADENCE_DAYS, MAX_NAME, MAX_MISSES, MAX_TEXT, MAX_WORD, parseReading, parseReadingText, periodStart, READING_SCHEMA } from "./reading.ts";

/** The reason `value` is refused for; the call fails when it was accepted. */
const reasonOf = (value: unknown): string => {
  const parsed = parseReading(value);
  assert.equal(parsed.ok, false, "the reading was accepted");
  return parsed.ok ? "" : parsed.reason;
};

test("A11-548: the contract's own example is a reading, and what is read is only its own fields", () => {
  assert.deepEqual(parseReading(GOOD), { ok: true, reading: GOOD });
  const extra = parseReading({ ...GOOD, colour: "red", misses: [{ ...GOOD.misses[0], extra: 1 }] });
  assert.deepEqual(extra, { ok: true, reading: GOOD }, "a field a newer reading adds is left unread, not refused");
  const untitled = { ...GOOD, title: undefined };
  assert.equal(parseReading(untitled).ok && "title" in parseReading(untitled), false, "the title is optional");
  assert.equal(parseReading({ ...GOOD, misses: [] }).ok, true, "a period that missed nothing is a reading");
});

test("A11-548: a reading of another schema, or not an object, is refused with the reason", () => {
  assert.match(reasonOf({ ...GOOD, schema: 2 }), /schema is 2/);
  assert.match(reasonOf({ ...GOOD, schema: undefined }), /schema/);
  for (const value of [null, "text", 3, [GOOD]]) assert.match(reasonOf(value), /not a JSON object/);
  assert.equal(READING_SCHEMA, 1);
});

test("A11-548: a name that is not lower-case words joined by hyphens is refused, because it keys the announcement and the run of misses", () => {
  for (const name of ["", "CI-health", "ci health", "ci_health", "-ci", "ci-", "ci--health", "../ci", 7, undefined]) assert.match(reasonOf({ ...GOOD, name }), /name must be/, String(name));
  assert.match(reasonOf({ ...GOOD, name: "a".repeat(MAX_NAME + 1) }), /at most 64 characters/);
  for (const name of ["a".repeat(MAX_NAME), "ci", "token-cost", "a1-b2"]) assert.equal(parseReading({ ...GOOD, name }).ok, true, name);
});

test("A11-548: a period is a real UTC calendar date, and a cadence a whole number of days", () => {
  for (const period of ["2026-13-01", "2026-02-30", "26-11-30", "2026-11-30T00:00:00Z", "", 20261130, undefined]) assert.match(reasonOf({ ...GOOD, period }), /period must be/, String(period));
  for (const cadenceDays of [0, -7, 7.5, "7", MAX_CADENCE_DAYS + 1, undefined, null]) assert.match(reasonOf({ ...GOOD, cadenceDays }), /cadenceDays must be/, String(cadenceDays));
  assert.equal(parseReading({ ...GOOD, cadenceDays: MAX_CADENCE_DAYS }).ok, true);
  assert.equal(parseReading({ ...GOOD, period: "2028-02-29" }).ok, true, "a leap day is a date");
});

test("A11-548: the text is non-empty plain text of at most 3,500 characters with no markdown table", () => {
  for (const text of ["", "   ", undefined, 5]) assert.match(reasonOf({ ...GOOD, text }), /text must be non-empty/);
  assert.match(reasonOf({ ...GOOD, text: "x".repeat(MAX_TEXT + 1) }), /at most 3500/);
  assert.equal(parseReading({ ...GOOD, text: "x".repeat(MAX_TEXT) }).ok, true);
  assert.match(reasonOf({ ...GOOD, text: "| a | b |\n|---|---|\n| 1 | 2 |" }), /no markdown table/);
  assert.match(reasonOf({ ...GOOD, text: "the table\n| a | b |" }), /no markdown table/, "a row on a later line is found");
  assert.equal(parseReading({ ...GOOD, text: "a | b is a pipe inside a line" }).ok, true, "a pipe inside a sentence is not a table");
});

/** A miss whose `field` is empty, a number, or longer than a word is refused. */
function assertFieldIsRefused(field: string): void {
  for (const bad of ["", 3, "x".repeat(MAX_WORD + 1)]) assert.match(reasonOf({ ...GOOD, misses: [{ ...GOOD.misses[0], [field]: bad }] }), /misses\[0\] must have/, `${field}: ${String(bad).slice(0, 8)}`);
}

test("A11-548: misses is a list of targets each with an id, a label, a value and a target, and an id is missed once in a period", () => {
  assert.match(reasonOf({ ...GOOD, misses: undefined }), /misses must be a list/);
  assert.match(reasonOf({ ...GOOD, misses: "none" }), /misses must be a list/);
  for (const field of ["id", "label", "value", "target"]) assertFieldIsRefused(field);
  assert.match(reasonOf({ ...GOOD, misses: [GOOD.misses[0], { ...GOOD.misses[0], value: "70%" }] }), /misses\[1\] repeats the id/);
  assert.match(reasonOf({ ...GOOD, misses: Array.from({ length: MAX_MISSES + 1 }, (_, at) => ({ ...GOOD.misses[0], id: `t${at}` })) }), /at most 100/);
  assert.match(reasonOf({ ...GOOD, misses: [null] }), /misses\[0\] must have/);
});

test("A11-548: a title is optional text, refused when it is given and is not", () => {
  for (const title of ["", "  ", 4, "x".repeat(MAX_WORD + 1)]) assert.match(reasonOf({ ...GOOD, title }), /title must be/);
});

test("A11-548: a text that is not JSON is refused with the parser's reason, and a JSON one is read as the object", () => {
  const refused = parseReadingText("{ not json");
  assert.equal(refused.ok, false);
  assert.match(refused.ok ? "" : refused.reason, /not valid JSON/);
  assert.deepEqual(parseReadingText(JSON.stringify(GOOD)), { ok: true, reading: GOOD });
});

test("A11-548: periodStart and daysBetween read UTC dates, across a month, a year and a clock change", () => {
  assert.equal(periodStart("2026-11-30"), Date.UTC(2026, 10, 30));
  assert.equal(periodStart("2026-11-31"), null);
  assert.equal(daysBetween("2026-11-30", "2026-12-07"), 7);
  assert.equal(daysBetween("2026-12-28", "2027-01-04"), 7);
  assert.equal(daysBetween("2026-03-23", "2026-03-30"), 7, "the UK clock change falls in this week, and a UTC date does not move");
  assert.equal(daysBetween("2026-12-07", "2026-11-30"), -7);
  assert.equal(daysBetween("nope", "2026-11-30"), null);
});
