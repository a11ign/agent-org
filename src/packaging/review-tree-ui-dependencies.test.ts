// no-token: pnpm -- the install is a recording stand-in over a temporary disk; nothing here reaches a registry, a browser download or GitHub
/**
 * A11-459: A REVIEW TREE HAS ITS `ui/` PACKAGE'S DEPENDENCIES AND THE BROWSER ITS TESTS DRIVE.
 *
 * `ui/` is a package of its own, not a workspace member, so the root links gave a review tree no `ui/node_modules`, and a pull request whose Acceptance runs the UI tests ended its reviewer with no
 * verdict ("ui-deps-missing"). The same Acceptance runs `pnpm --dir ui exec playwright-core install chromium`, which the reviewer's sandbox cannot do (no write to `~/.cache`), so the tick makes
 * the install and the browser itself, in the async start the board runs (the synchronous one runs on the board's thread and stays spawn-free), on a real disk.
 */
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { uiSteps } from "../wake/reviewer-tokens-and-checkouts.ts";
import { linkPrimaryDependenciesAsync } from "../wake/reviewer-start-async.ts";

const realFs = { existsSync, readFileSync, mkdirSync, readdirSync, lstatSync, readlinkSync, symlinkSync, rmSync };
const cleanups: (() => void)[] = [];
afterEach(() => { while (cleanups.length > 0) cleanups.pop()?.(); });

/** A tick's checkout with root dependencies, and a review tree that has a `ui/` package when `ui` says so, with a lockfile of its own when `lock` says so. */
function world({ ui = true, lock = true } = {}) {
  const dir = tmpDir("review-tree-ui-");
  const primary = join(dir, "primary");
  const tree = join(dir, "tree");
  mkdirSync(join(primary, "node_modules", "yaml"), { recursive: true });
  mkdirSync(join(primary, "packages"), { recursive: true });
  mkdirSync(join(tree, "packages"), { recursive: true });
  if (ui) {
    mkdirSync(join(tree, "ui"), { recursive: true });
    writeFileSync(join(tree, "ui", "package.json"), JSON.stringify({ name: "agent-org-ui" }));
    if (lock) writeFileSync(join(tree, "ui", "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  }
  return { primary, tree };
}

/** An install that records `<cwd relative to the tree> pnpm <args>` and, for `install`, lays the `ui/node_modules` a real one would. */
function recordingInstall(tree: string, failOn?: string) {
  const calls: string[] = [];
  const run = ({ cwd, args }: { cwd: string; args: string[]; }) => {
    calls.push(`${cwd.slice(tree.length + 1)}: ${args.join(" ")}`);
    if (failOn !== undefined && args.includes(failOn)) throw new Error(`ERR_PNPM_TEST ${failOn} failed`);
    if (args[0] === "install") mkdirSync(join(cwd, "node_modules"), { recursive: true });
  };
  return { calls, async: async (step: { cwd: string; args: string[]; }) => run(step) };
}

const INSTALL = "ui: install --frozen-lockfile --ignore-scripts";
const BROWSER = "ui: exec playwright-core install chromium";

test("a tree with a ui/ package gets ui/node_modules and the Playwright browser from the tick, in that order", async () => {
  const paths = world();
  const install = recordingInstall(paths.tree);
  assert.equal(await linkPrimaryDependenciesAsync({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never, install: install.async }), null);
  assert.deepEqual(install.calls, [INSTALL, BROWSER], "the install, then the browser");
  assert.ok(existsSync(join(paths.tree, "ui", "node_modules")), "ui/node_modules is in the tree");
  assert.ok(existsSync(join(paths.tree, "node_modules", "yaml")), "the root links are still made");
});

test("a tree with no ui/ package runs no install and no browser step", async () => {
  const paths = world({ ui: false });
  const install = recordingInstall(paths.tree);
  assert.equal(await linkPrimaryDependenciesAsync({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never, install: install.async }), null);
  assert.deepEqual(install.calls, []);
  assert.deepEqual(uiSteps(realFs as never, paths.tree), []);
});

test("a ui/ package with no lockfile of its own is installed without one", () => {
  const paths = world({ lock: false });
  assert.deepEqual(uiSteps(realFs as never, paths.tree)[0]?.args, ["install", "--no-lockfile", "--ignore-scripts"]);
});

test("an install that fails starts the tree with a note naming it, the browser step is not tried, and nothing is refused", async () => {
  const paths = world();
  const install = recordingInstall(paths.tree, "install");
  const answer = await linkPrimaryDependenciesAsync({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never, install: install.async });
  assert.match(JSON.stringify(answer), /note.*pnpm install --frozen-lockfile --ignore-scripts.*in .*\/ui failed.*UI tests here/);
  assert.deepEqual(install.calls, [INSTALL]);
});

test("a browser that cannot be installed is a note naming it", async () => {
  const paths = world();
  const install = recordingInstall(paths.tree, "chromium");
  assert.match(JSON.stringify(await linkPrimaryDependenciesAsync({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never, install: install.async })), /pnpm exec playwright-core install chromium.*in .*\/ui failed/);
});

test("a tick checkout with no dependencies is refused before any ui/ step runs", async () => {
  const paths = world();
  rmSync(join(paths.primary, "node_modules"), { recursive: true });
  const install = recordingInstall(paths.tree);
  assert.match(String(await linkPrimaryDependenciesAsync({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never, install: install.async })), /does not exist/);
  assert.deepEqual(install.calls, []);
});
