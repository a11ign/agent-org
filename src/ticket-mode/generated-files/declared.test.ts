import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGenerated, prefixedGenerated } from "./declared.ts";

const declaration = (...paths: string[]) => JSON.stringify({ generated: paths.map((path) => ({ path, regenerate: `regen ${path}` })) });

test("A11-558: a valid declaration parses into one entry per file, with its command", () => {
  const text = JSON.stringify({ generated: [
    { path: "eslint-suppressions.json", regenerate: "npx eslint --prune-suppressions src" },
    { path: "pnpm-lock.yaml", regenerate: "pnpm install --lockfile-only" },
  ] });
  assert.deepEqual(parseGenerated(text), { ok: true, files: [
    { path: "eslint-suppressions.json", regenerate: "npx eslint --prune-suppressions src" },
    { path: "pnpm-lock.yaml", regenerate: "pnpm install --lockfile-only" },
  ] });
  assert.deepEqual(prefixedGenerated("agent-org", [{ path: "pnpm-lock.yaml", regenerate: "x" }]), ["agent-org:pnpm-lock.yaml"]);
});

test("A11-558: a path in a subfolder and one written with a leading ./ are files inside the repository", () => {
  assert.deepEqual(parseGenerated(declaration("ui/pnpm-lock.yaml", "./a.json")), { ok: true, files: [
    { path: "ui/pnpm-lock.yaml", regenerate: "regen ui/pnpm-lock.yaml" }, { path: "a.json", regenerate: "regen ./a.json" },
  ] });
});

/** The reason a declaration of the one `path` is refused, or "accepted" when it is not. */
const reasonFor = (path: string): string => {
  const parsed = parseGenerated(declaration(path));
  return parsed.ok ? "accepted" : parsed.reason;
};

test("A11-558: a directory, a pattern, an absolute path and a path with .. are each refused with a reason, never thrown", () => {
  const refused = [["src/", "directory"], ["src/*.json", "pattern"], ["/etc/x", "absolute"], ["C:\\x", "absolute"], ["../x", "leaves"], ["a/../../x", "leaves"], ["", "empty"]] as const;
  assert.deepEqual(refused.map(([path, why]) => reasonFor(path).includes(why)), refused.map(() => true));
});

test("A11-558: invalid JSON, a missing list, a missing path or a missing command is refused, and one bad entry refuses the whole file", () => {
  for (const text of ["{", "[]", "{}", '{"generated":{}}', '{"generated":["x"]}', '{"generated":[{"regenerate":"x"}]}', '{"generated":[{"path":"a"}]}', '{"generated":[{"path":"a","regenerate":" "}]}']) {
    assert.equal(parseGenerated(text).ok, false, text);
  }
  assert.equal(parseGenerated(JSON.stringify({ generated: [{ path: "a.json", regenerate: "x" }, { path: "dir/", regenerate: "y" }] })).ok, false, "the good entry does not save the bad one");
});

test("A11-558: an empty list is a valid declaration of no generated files", () => {
  assert.deepEqual(parseGenerated('{"generated":[]}'), { ok: true, files: [] });
});
