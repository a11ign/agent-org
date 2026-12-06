// THE LEAK SCAN `gate` RUNS (#2792, ADR 0040 decision 6 step 2; a11ign/a11ign#2623). This repository is PUBLIC, so what is committed here is
// published. The scan reads the tool's OWN generic patterns (`src/lib/generic-leak-patterns.ts`: a private LAN IPv4 address, a named SSH private key
// file) over every file in the tree and REFUSES on a hit, naming the file and the value. It deliberately does not call `allLeaksIn`, which reads
// a project's declaration (`.agent-org/project.json`) that this repository does not hold: the tool is configured by the project that runs it.
//
// Usage: node .github/scripts/leak-scan.ts [--root=<dir>]   (default: the current directory)
// Exit:  0 = clean, 1 = a leak was found, 2 = the scan could not examine anything (an empty scan is not a clean one).

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { GENERIC_LEAK_PATTERNS } from "../../src/lib/generic-leak-patterns.ts";

const SKIPPED_DIRECTORIES = new Set([".git", "node_modules"]);

// A (file, value) exemption, never a value-class one: the same value appearing in a NEW file is still a leak. The one entry is a fixture that
// exists to prove the tool REFUSES an SSH key path, so it has to contain one. The value is assembled from parts so this file does not itself
// carry the contiguous string the pattern matches.
const EXEMPT = Object.freeze([
  { file: "src/packaging/tracker-leak-refusal.test.ts", value: ["~/.ssh/", "a11y-fixture", "_ed25519"].join("") },
]);

/** Every file under `root`, relative to it, in a stable order. */
function filesUnder(root: string): string[] {
  const found: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && !SKIPPED_DIRECTORIES.has(entry.name)) visit(join(directory, entry.name));
      else if (entry.isFile()) found.push(relative(root, join(directory, entry.name)));
    }
  };
  visit(root);
  return found.sort();
}

function isExempt(file: string, value: string): boolean {
  return EXEMPT.some((entry) => entry.file === file && entry.value === value);
}

/** Matches in `text` collapsed, so a hard-wrapped line cannot hide one. */
function leaksIn(text: string): Array<{ name: string; value: string; hint?: string }> {
  const collapsed = text.replace(/\s+/g, " ");
  return GENERIC_LEAK_PATTERNS.flatMap(({ name, pattern, hint }) =>
    [...collapsed.matchAll(new RegExp(pattern.source, "g"))].map((match) => ({ name, value: match[0], hint })));
}

/** The refusal line for one leak: the pattern's own advice, when it has one, follows the value. */
function refusalLine(file: string, { name, value, hint }: { name: string; value: string; hint?: string }): string {
  return `LEAK: ${file}: ${name}: ${value}${hint === undefined ? "" : ` -- ${hint}`}`;
}

export function scan(root: string): { scanned: number; leaks: string[] } {
  let scanned = 0;
  const leaks: string[] = [];
  for (const file of filesUnder(root)) {
    const text = readFileSync(join(root, file), "utf8");
    if (text.includes("\0")) continue;
    scanned += 1;
    for (const leak of leaksIn(text)) {
      if (!isExempt(file, leak.value)) leaks.push(refusalLine(file, leak));
    }
  }
  return { scanned, leaks };
}

function main(): void {
  const root = process.argv.find((arg) => arg.startsWith("--root="))?.slice("--root=".length) ?? process.cwd();
  const { scanned, leaks } = scan(root);
  if (scanned === 0) {
    console.error(`CANNOT_ASK: no file under ${root} was examined, so "no leaks" would mean nothing`);
    process.exit(2);
  }
  for (const line of leaks) console.error(line);
  if (leaks.length > 0) process.exit(1);
  console.log(`leak scan: ${scanned} files examined, 0 leaks`);
}

if (import.meta.url === new URL(process.argv[1] ?? "", "file://").href) main();
