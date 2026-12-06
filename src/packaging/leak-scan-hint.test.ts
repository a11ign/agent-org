import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scan } from "../../.github/scripts/leak-scan.ts";

/** Private addresses the scan refuses, built from parts: the scan reads this file too, so it must not hold one, and the fixture trees are written at run time. */
const PRIVATE_ADDRESSES = { ten: ["10", "0", "0", "7"].join("."), home: ["192", "168", "1", "9"].join("."), twelve: ["172", "16", "0", "4"].join(".") } as const;
/** The RFC 5737 documentation ranges the refusal must name. */
const DOCUMENTATION_RANGES = ["192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24"] as const;

let root = "";
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "leak-scan-hint-")); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

function writeFixture(file: string, text: string): void {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(join(root, file), text);
}

test("a private address in a test file is refused, and the refusal names the three RFC 5737 ranges", () => {
  writeFixture("src/some.test.ts", `const host = "${PRIVATE_ADDRESSES.ten}";\n`);
  const { leaks } = scan(root);
  assert.equal(leaks.length, 1);
  const [line] = leaks;
  assert.ok(line?.startsWith(`LEAK: src/some.test.ts: private LAN IPv4 address: ${PRIVATE_ADDRESSES.ten} -- `), line);
  for (const range of DOCUMENTATION_RANGES) assert.ok(line?.includes(range), `the refusal names ${range}: ${line}`);
});

test("every private range the pattern matches is refused with the hint", () => {
  for (const [name, address] of Object.entries(PRIVATE_ADDRESSES)) {
    writeFixture(`fixtures/${name}.txt`, `worker at ${address}\n`);
  }
  const { leaks } = scan(root);
  assert.equal(leaks.length, Object.keys(PRIVATE_ADDRESSES).length);
  for (const line of leaks) for (const range of DOCUMENTATION_RANGES) assert.ok(line.includes(range), line);
});

test("an address in each RFC 5737 documentation range is clean", () => {
  writeFixture("src/a.test.ts", "const a = '192.0.2.7';\n");
  writeFixture("src/b.test.ts", "const b = '198.51.100.7';\n");
  writeFixture("fixtures/c.txt", "worker at 203.0.113.7\n");
  const { scanned, leaks } = scan(root);
  assert.equal(scanned, 3);
  assert.deepEqual(leaks, []);
});

test("a refusal that has no hint (a named SSH key file) carries no trailing separator", () => {
  writeFixture("notes.md", `load ${["~/.ssh/", "id", "_ed25519"].join("")} first\n`);
  const { leaks } = scan(root);
  assert.equal(leaks.length, 1);
  assert.ok(!leaks[0]?.includes(" -- "), leaks[0]);
});
