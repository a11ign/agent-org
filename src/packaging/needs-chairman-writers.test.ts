/**
 * A11-499: NOTHING OUTSIDE THE ROWS CONTRACT ADDS `needs:chairman`, OR TELLS A SEAT TO.
 *
 * The row-mode work gate raised the label with no escalation item (`docs/human-waits.md`, sections E, F and G2, F11) on a red check marked
 * `Cleared-by: human`, a full disk, a `human` review gate, every `Waiting-for:` true, a hiding label nothing can check and a refused
 * `priority:chairman` row, and its `chairman-answered` order offered applying the label again. Only the disabled row-mode tick
 * (`a11ign-work-tick.timer`) reached them, so A11-499 removed them. A removed path cannot be run to prove it is gone, so this reads the source
 * instead: a label write that names the label, a call to the rows contract's `briefChairmanOnPull`, or order text telling a seat to add the label,
 * in any non-test source of `src/` or `plugins/`.
 *
 * Excluded: the rows contract itself (`plugins/github/rows/`, its interface, its fakes and its conformance suite), which ADR 0019 step 7 removes; comments, which
 * describe and do not order; and `KNOWN`, each remaining site with the reason it stays. A `KNOWN` entry that no longer matches fails too, so the list
 * shrinks as the sites go.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SCANNED = ["src", "plugins"];
const CONTRACT = ["plugins/github/rows/", "src/plugins/fakes/", "src/plugins/conformance/", "src/plugins/contracts/code-host-rows.ts"];

/** The label, by its value or by the names the source imports it as (`NEEDS_CHAIRMAN_LABEL`, `CHAIRMAN_LABEL`, `NEEDS_CHAIRMAN`). */
const NAMES_LABEL = /needs:chairman|\bNEEDS_CHAIRMAN(?:_LABEL)?\b|\bCHAIRMAN_LABEL\b/;
/** A write of a label, read on the line that names the label only (a write of another label beside it is not this one). */
const LABEL_WRITE = /addLabel|add-label|--label\b|\blabels:\s*\[/;
/** Words that turn a mention of the label into an instruction to add it. */
const ADD_IT = /\blabel (?:it|a row|the row)\b|\bgive it\b|\bput the ask on a row with\b|\band a brief\b|\bapply (?:it|the label)\b|\badd (?:the )?\\?`/i;
/** The chairman's BRIEF, in the capitals the brief's own heading uses, so the word "brief" in prose is not read as one. */
const BRIEF_WORD = /\bBRIEF\b/;
/** How many lines above an instruction the label may be named, so a sentence split over two source lines is still read whole. */
const WINDOW = 2;
/** The rows contract's write of the label and a brief on a pull request. */
const BRIEF_CALL = /\bbriefChairmanOnPull\(/;

/** Each site that still matches, by file, with why it stays. */
const KNOWN: Record<string, string> = {
  "src/messaging/core.ts": "refuses an announcement that asks something: a refusal, not a hand-off (docs/human-waits.md, section E), and not one of A11-499's sites",
};

const isComment = (line: string): boolean => /^\s*(\/\/|\/\*|\*)/.test(line);

/** Each scanned file with the lines `chairmanLabelWriters` finds in it. */
function writersInTree(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of SCANNED.flatMap((dir) => sourcesUnder(join(ROOT, dir)))) {
    if (CONTRACT.some((prefix) => file.startsWith(prefix))) continue;
    const lines = chairmanLabelWriters(readFileSync(join(ROOT, file), "utf8"));
    if (lines.length > 0) found.set(file, lines);
  }
  return found;
}

/** The lines of `text` that write the label, call the brief, or tell a seat to add the label (for an instruction, the label named on its line or up to `WINDOW` code lines above it). */
function chairmanLabelWriters(text: string): string[] {
  const code = text.split("\n").filter((line) => !isComment(line));
  return code.filter((line, at) => {
    if (BRIEF_CALL.test(line)) return true;
    if (NAMES_LABEL.test(line) && LABEL_WRITE.test(line)) return true;
    const named = code.slice(Math.max(0, at - WINDOW), at + 1).some((near) => NAMES_LABEL.test(near));
    return named && (ADD_IT.test(line) || BRIEF_WORD.test(line));
  });
}

/** Every non-test TypeScript or JavaScript module source under `dir`, as a path relative to the root. */
function sourcesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" || name === "fixtures" ? [] : sourcesUnder(path);
    return /\.(ts|mjs)$/.test(name) && !name.includes(".test.") ? [relative(ROOT, path)] : [];
  });
}

test("A11-499: nothing outside the rows contract adds needs:chairman", () => {
  const found = writersInTree();
  const unknown = [...found].filter(([file]) => !(file in KNOWN)).map(([file, lines]) => `${file}: ${lines.map((line) => line.trim()).join(" | ")}`);
  assert.deepEqual(unknown, [], "a writer of the chairman's label, or an order to add it, outside the rows contract");
  assert.deepEqual(Object.keys(KNOWN).filter((file) => !found.has(file)), [], "a KNOWN site that no longer matches: remove its entry");
});

test("POSITIVE CONTROL: each shape the removed sites had is found", () => {
  const removed = [
    "      briefChairmanOnPull({ repo: pr.repo, number: pr.number, label: NEEDS_CHAIRMAN_LABEL, body: brief.body, run });",
    "    rows().addLabelToRow({ number, label: NEEDS_CHAIRMAN, run });",
    "        + `or, IF IT WAITS ON A PERSON, label it \\`${CHAIRMAN_LABEL}\\` -- that names a referent, `",
    "      + \"IF YOUR OWN SHELL IS FAILING WITH ENOSPC you cannot fix this from here: label a row `\" + CHAIRMAN_LABEL + \"` and \"",
    "    `parked on the chairman: a date does not move the chairman, so give it \\`${NEEDS_CHAIRMAN_LABEL}\\` and a BRIEF, or a wait the gate can read`));",
    "    return `the owner label: \\`${ANSWER_PREFIX}<session>\\` for a seat's act, or \\`${NEEDS_CHAIRMAN_LABEL}\\` with a \\`BRIEF for the chairman\\` for the chairman's`;",
  ];
  for (const line of removed) assert.deepEqual(chairmanLabelWriters(line), [line], line);
});

test("POSITIVE CONTROL: a sentence split over two lines, the label named on the first, is read whole", () => {
  const split = [
    "        + `- it was answered: \\`gh issue edit ${row.number} --remove-label ${CHAIRMAN_LABEL}\\`, and record what you will do about it;\\n`",
    "        + \"- it was NOT answered and something is still owed: remove the label and apply it again, after stating the NEW act the chairman \"",
  ].join("\n");
  assert.equal(chairmanLabelWriters(split).length, 1);
});

test("POSITIVE CONTROL: a row created with the label, a gh call that sets it, and an order to add it are found", () => {
  for (const line of ["  rows().createRow({ title, labels: [NEEDS_CHAIRMAN_LABEL] });", "  run([\"issue\", \"create\", \"--label\", \"needs:chairman\"]);", "  + `add \\`${NEEDS_CHAIRMAN_LABEL}\\` to the row`"]) {
    assert.deepEqual(chairmanLabelWriters(line), [line], line);
  }
});

test("NEGATIVE CONTROL: a reader of the label, a comment, prose about a brief and another label's write beside it are not found", () => {
  const kept = [
    "  if (!labels.includes(PARKED_LABEL) || labels.includes(NEEDS_CHAIRMAN_LABEL)) return false;",
    "    && !labelsOf(r).includes(CHAIRMAN_LABEL));",
    " * `needs:chairman` is rule 2's answer (the label plus its brief).",
    "// label it `needs:chairman` was the old answer",
    "  if (labels.includes(NEEDS_CHAIRMAN)) return \"the brief is posted\";",
    "    \"remove-label\": () => github.removeLabel(row, NEEDS_CHAIRMAN),\n    \"set-answer\": () => github.addLabel(row, answerLabel),",
    "        + `Read the row, take the label off (\\`gh issue edit ${row.number} --remove-label ${CHAIRMAN_LABEL}\\`), and record what you will do about it. `",
  ];
  for (const line of kept) assert.deepEqual(chairmanLabelWriters(line), [], line);
});
