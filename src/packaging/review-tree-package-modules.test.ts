// no-token: gh -- `linkReviewDependencies` is handed a real temporary disk and no `gh`; nothing here reaches GitHub
/**
 * #3558: A REVIEW TREE HAS EACH PACKAGE'S OWN `node_modules`, so `tsc -p packages/cli` resolves a registry `@a11ign/*` there.
 *
 * Measured 2026-10-04 with `tsc -p packages/cli --noEmit`: exit 0 in the tick's checkout, exit 1 in a review tree at
 * `src/cli.ts(24,49): error TS2307: Cannot find module '@a11ign/documents'`. pnpm puts a package's own dependencies under
 * `packages/<dir>/node_modules`, and `linkReviewDependencies` linked the ROOT's and nothing else.
 *
 * THE SOURCES MUST BE RIGHT (#2181): a third-party entry is the tick checkout's store, a WORKSPACE entry is THIS tree's package of that
 * name (a link that reaches the primary's package makes the tree measure `main`), and a registry `@a11ign/*` entry is the store's.
 * Real symlinks on a real disk, so "resolves to" is `realpathSync`, not a string compared with the string the code wrote.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, symlinkSync, readdirSync, realpathSync, lstatSync, existsSync, readFileSync,
  readlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linkReviewDependencies } from "../wake/reviewer-tokens-and-checkouts.ts";

const realFs = { existsSync, readFileSync, mkdirSync, readdirSync, lstatSync, readlinkSync, symlinkSync, rmSync };

/** `realFs`, with every write it makes recorded in `writes`. */
function countingFs() {
  const writes: string[] = [];
  const counting = { ...realFs,
    symlinkSync: (...a: Parameters<typeof symlinkSync>) => { writes.push(`symlink ${a[1]}`); return symlinkSync(...a); },
    rmSync: (...a: Parameters<typeof rmSync>) => { writes.push(`rm ${a[0]}`); return rmSync(...a); } };
  return { writes, counting };
}

test("#3558 (a): a package of the tick's checkout that has a `node_modules` gets one in the tree, with the same entry names", () => {
  linked((paths) => {
    assert.deepEqual(readdirSync(paths.cli).sort(), ["@a11ign", "@axe-core", "yaml"],
      "the entries of the tick's `packages/cli/node_modules`, bar `.bin`: the shims of a package's own workspace bins run the PRIMARY's source");
    assert.deepEqual(readdirSync(join(paths.cli, "@a11ign")).sort(), ["documents", "evidence"]);
    assert.deepEqual(readdirSync(paths.lab).sort(), ["@a11ign", "a11ign"]);
    assert.equal(lstatSync(join(paths.cli, "@a11ign")).isDirectory(), true, "a REAL scope directory: a link to the primary's would be written through");
  });
});

test("#3558 (b): a third-party entry resolves to the same real path as the tick's, and so does a registry `@a11ign/*` one", () => {
  linked((paths) => {
    const from = join(paths.primary, "packages", "cli", "node_modules");
    for (const entry of ["yaml", "@a11ign/documents", "@axe-core/playwright"]) {
      assert.equal(realpathSync(join(paths.cli, entry)), realpathSync(join(from, entry)), entry);
      assert.match(realpathSync(join(paths.cli, entry)), /\/primary\/node_modules\/\.pnpm\//, `${entry} is the store's`);
    }
  });
});

test("#3558 (c): a WORKSPACE entry resolves INSIDE the tree, and never to the tick's package", () => {
  linked((paths) => {
    for (const modules of [paths.cli, paths.lab]) {
      const real = realpathSync(join(modules, "@a11ign", "evidence"));
      assert.equal(real, realpathSync(join(paths.tree, "packages", "evidence")));
      assert.equal(readFileSync(join(real, "marker"), "utf8"), paths.tree, "this tree's source: a link copied verbatim from the tick's would read the PRIMARY's marker");
    }
    assert.equal(realpathSync(join(paths.lab, "a11ign")), realpathSync(join(paths.tree, "packages", "cli")), "the unscoped workspace package too");
  });
});

test("#3558 (d): a package with no `node_modules` in the tick's checkout gets none, and a package the tree no longer has is skipped", () => {
  const paths = world();
  try {
    rmSync(join(paths.tree, "packages", "lab"), { recursive: true });
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never }) ?? null, null);
    assert.equal(existsSync(join(paths.tree, "packages", "docs", "node_modules")), false, "`docs` has none in the tick's checkout");
    assert.equal(existsSync(join(paths.tree, "packages", "lab")), false, "and nothing re-creates a package the PR removed");
    assert.equal(existsSync(paths.cli), true, "CONTROL: the package that has one in both is linked in the same run");
  } finally {
    rmSync(paths.dir, { recursive: true, force: true });
  }
});

test("#3558 (e): running it twice changes nothing, and a `node_modules` that is a link to the primary's is replaced, never written through", () => {
  linked((paths) => {
    const { writes, counting } = countingFs();
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: counting as never }) ?? null, null);
    assert.deepEqual(writes, [], "a second run on a right tree writes nothing: it runs on every head-changing push");

    rmSync(paths.cli, { recursive: true });
    symlinkSync(join(paths.primary, "packages", "cli", "node_modules"), paths.cli);
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never }) ?? null, null);
    assert.equal(lstatSync(paths.cli).isDirectory(), true, "a real directory again");
    assert.equal(realpathSync(join(paths.cli, "@a11ign", "evidence")), realpathSync(join(paths.tree, "packages", "evidence")));
    assert.deepEqual(readdirSync(join(paths.primary, "packages", "cli", "node_modules")).sort(), [".bin", "@a11ign", "@axe-core", "yaml"],
      "nothing was written into the tick's checkout");
  });
});

// --- THE LINKS AN EARLIER HEAD MADE (reviewer-agent-org-255, CHANGES_REQUESTED at 382e0bbf)
//
// The tree is re-pointed on every head-changing push and its `node_modules` is not part of the checkout, so what the first head linked is still
// there for the second. A link the second head no longer declares is a dependency its code can import and its manifest does not name.

/** `linked`, then `change` what the NEXT head would differ in, then link the SAME tree again, then `body`. */
function repointed(change: (paths: ReturnType<typeof world>) => void, body: (paths: ReturnType<typeof world>) => void) {
  linked((paths) => {
    change(paths);
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never }) ?? null, null);
    body(paths);
  });
}

/**
 * The live shape, reduced: the tick's checkout has `cli` (third-party `yaml`, workspace `@a11ign/evidence` by a RELATIVE link as pnpm writes
 * it, the registry's `@a11ign/documents`, a scope of third-party packages, the unscoped workspace `a11ign` that `lab` has) and `lab`, and
 * `docs` with no `node_modules`; the review tree has the same packages, each with source of its own and none with a `node_modules`.
 */
function world() {
  const dir = mkdtempSync(join(tmpdir(), "review-tree-package-modules-"));
  const primary = join(dir, "primary");
  const tree = join(dir, "reviews", "reviewer-7");
  for (const root of [primary, tree]) {
    for (const [d, name] of [["cli", "a11ign"], ["lab", "@a11ign/lab"], ["evidence", "@a11ign/evidence"], ["docs", "@a11ign/docs"]]) writePackage(root, d, name);
    writeFileSync(join(root, "packages", "evidence", "marker"), root);
  }
  mkdirSync(join(primary, "node_modules", ".pnpm", "yaml@2", "node_modules", "yaml"), { recursive: true });
  mkdirSync(join(primary, "node_modules", ".pnpm", "@a11ign+documents@0.1.0", "node_modules", "@a11ign", "documents"), { recursive: true });
  mkdirSync(join(primary, "node_modules", ".pnpm", "@axe-core+playwright@4", "node_modules", "@axe-core", "playwright"), { recursive: true });
  for (const p of ["cli", "lab"]) mkdirSync(join(primary, "packages", p, "node_modules", "@a11ign"), { recursive: true });
  const cli = join(primary, "packages", "cli", "node_modules");
  symlinkSync("../../../node_modules/.pnpm/yaml@2/node_modules/yaml", join(cli, "yaml"));
  symlinkSync("../../../../node_modules/.pnpm/@a11ign+documents@0.1.0/node_modules/@a11ign/documents", join(cli, "@a11ign", "documents"));
  symlinkSync("../../../evidence", join(cli, "@a11ign", "evidence"));
  mkdirSync(join(cli, "@axe-core"));
  symlinkSync("../../../../node_modules/.pnpm/@axe-core+playwright@4/node_modules/@axe-core/playwright", join(cli, "@axe-core", "playwright"));
  mkdirSync(join(cli, ".bin"));
  const lab = join(primary, "packages", "lab", "node_modules");
  symlinkSync("../../../evidence", join(lab, "@a11ign", "evidence"));
  symlinkSync("../../cli", join(lab, "a11ign"));
  return { dir, primary, tree, cli: join(tree, "packages", "cli", "node_modules"), lab: join(tree, "packages", "lab", "node_modules") };
}

function writePackage(root: string, dir: string, name: string) {
  mkdirSync(join(root, "packages", dir), { recursive: true });
  writeFileSync(join(root, "packages", dir, "package.json"), JSON.stringify({ name }));
}

/** Run `body` on a fresh world that has been linked once, and always remove it. */
function linked(body: (paths: ReturnType<typeof world>) => void) {
  const paths = world();
  try {
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never }) ?? null, null,
      "the link itself answered null: nothing refused it");
    body(paths);
  } finally {
    rmSync(paths.dir, { recursive: true, force: true });
  }
}
const gone = (path: string) => lstatSync(path, { throwIfNoEntry: false }) === undefined;

test("#3558 (f): a dependency the tick's package no longer holds is unlinked from the re-pointed tree, workspace or not", () => {
  const cliModules = (paths: ReturnType<typeof world>) => join(paths.primary, "packages", "cli", "node_modules");
  repointed((paths) => {
    rmSync(join(cliModules(paths), "@a11ign", "evidence"));
    rmSync(join(cliModules(paths), "yaml"));
    rmSync(join(cliModules(paths), "@axe-core"), { recursive: true });
  }, (paths) => {
    assert.deepEqual([gone(join(paths.cli, "@a11ign", "evidence")), gone(join(paths.cli, "yaml")), gone(join(paths.cli, "@axe-core"))], [true, true, true]);
    assert.deepEqual(readdirSync(join(paths.cli, "@a11ign")), ["documents"], "CONTROL: the one it still holds is still linked");
    assert.equal(realpathSync(join(paths.lab, "@a11ign", "evidence")), realpathSync(join(paths.tree, "packages", "evidence")), "and another package's own link is not touched");
  });
});

test("#3558 (g): a workspace package the pull request RENAMED is unlinked, and a package renamed away loses its `node_modules`", () => {
  repointed((paths) => {
    writePackage(paths.tree, "evidence", "@a11ign/evidence-core");
    writePackage(paths.tree, "lab", "@a11ign/lab-renamed");
  }, (paths) => {
    assert.equal(gone(join(paths.cli, "@a11ign", "evidence")), true, "the tick's entry still names `@a11ign/evidence`; the tree has no package of that name");
    assert.equal(gone(join(paths.lab, "..")), false, "CONTROL: the package directory is the PR's and stays");
    assert.equal(existsSync(paths.lab), false, "`lab` has no same-named package in the tick's checkout any more, so it has no dependencies to be given");
    assert.equal(realpathSync(join(paths.cli, "@a11ign", "documents")).includes("/.pnpm/"), true, "CONTROL: the registry entry survives the same re-point");
  });
});

test("#3558 (h): a stale scope that is a LINK into the primary is unlinked, never emptied through", () => {
  const paths = world();
  try {
    const store = join(paths.primary, "node_modules", ".pnpm", "@axe-core+playwright@4", "node_modules", "@axe-core");
    rmSync(join(paths.primary, "packages", "cli", "node_modules", "@axe-core"), { recursive: true });
    mkdirSync(join(paths.tree, "packages", "cli", "node_modules"), { recursive: true });
    symlinkSync(store, join(paths.cli, "@axe-core"));
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never }) ?? null, null);
    assert.equal(gone(join(paths.cli, "@axe-core")), true);
    assert.equal(existsSync(join(store, "playwright")), true, "the store's package is still there: the scope was unlinked and not swept through");
  } finally {
    rmSync(paths.dir, { recursive: true, force: true });
  }
});

// --- THE ROOT'S REGISTRY `@a11ign/*` (#3816)
//
// Since the split `@a11ign/screenreader-fleet` and `@a11ign/toolchain` are the REGISTRY's: in the tick's checkout they are links into `.pnpm`, outside
// `packages/`. The root linked third-party entries, skipped the `@a11ign` directory whole, and `removeStaleLinks` then deleted every entry of the tree's
// scope that was not a workspace package, so a reviewer of a PR importing one died at ERR_MODULE_NOT_FOUND before its Acceptance ran (#3806, #3834).

/** Run `body` on a fresh root-scope world that has been linked once, and always remove it. */
function rootScopeLinked(body: (paths: ReturnType<typeof rootScopeWorld>) => void) {
  const paths = rootScopeWorld();
  try {
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never }) ?? null, null);
    body(paths);
  } finally {
    rmSync(paths.dir, { recursive: true, force: true });
  }
}

/** The root scope of the tick's checkout: `registry-pkg` is the store's, `ws-pkg` is its own workspace package, by the relative link pnpm writes. */
function rootScopeWorld() {
  const paths = world();
  writePackage(paths.primary, "ws-pkg", "@a11ign/ws-pkg");
  writePackage(paths.tree, "ws-pkg", "@a11ign/ws-pkg");
  writeFileSync(join(paths.tree, "packages", "ws-pkg", "marker"), paths.tree);
  writeFileSync(join(paths.primary, "packages", "ws-pkg", "marker"), paths.primary);
  const store = join(paths.primary, "node_modules", ".pnpm", "@a11ign+registry-pkg@1.0.0", "node_modules", "@a11ign", "registry-pkg");
  mkdirSync(store, { recursive: true });
  writeFileSync(join(store, "marker"), "the store's");
  mkdirSync(join(paths.primary, "node_modules", "@a11ign"), { recursive: true });
  symlinkSync("../.pnpm/@a11ign+registry-pkg@1.0.0/node_modules/@a11ign/registry-pkg", join(paths.primary, "node_modules", "@a11ign", "registry-pkg"));
  symlinkSync("../../packages/ws-pkg", join(paths.primary, "node_modules", "@a11ign", "ws-pkg"));
  return { ...paths, scope: join(paths.tree, "node_modules", "@a11ign"), store };
}

test("#3816 (a): the root's registry `@a11ign/*` entry is linked to the store, and a workspace one to the TREE's package", () => {
  rootScopeLinked((paths) => {
    assert.equal(realpathSync(join(paths.scope, "registry-pkg")), realpathSync(paths.store), "the registry's entry leads where the tick's does");
    assert.equal(readFileSync(join(paths.scope, "registry-pkg", "marker"), "utf8"), "the store's");
    assert.equal(readFileSync(join(paths.scope, "ws-pkg", "marker"), "utf8"), paths.tree, "a workspace entry is THIS tree's source, never the tick's (#2181)");
    assert.equal(lstatSync(paths.scope).isDirectory() && !lstatSync(paths.scope).isSymbolicLink(), true, "a REAL scope directory: a link would be written through");
  });
});

test("#3816 (b): a registry entry the tick's checkout no longer holds is unlinked, and a second run writes nothing", () => {
  rootScopeLinked((paths) => {
    const { writes, counting } = countingFs();
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: counting as never }) ?? null, null);
    assert.deepEqual(writes, [], "it runs on every head-changing push: a right tree is left alone");

    assert.equal(existsSync(join(paths.scope, "registry-pkg", "marker")), true, "POSITIVE CONTROL: it was linked, so its absence below is the removal and not never having been there");
    rmSync(join(paths.primary, "node_modules", "@a11ign", "registry-pkg"));
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never }) ?? null, null);
    assert.equal(gone(join(paths.scope, "registry-pkg")), true, "a dependency the tick no longer has is not left for the reviewed code to import");
    assert.equal(existsSync(join(paths.scope, "ws-pkg", "marker")), true, "CONTROL: the workspace link is still there");
  });
});

test("#3816 (c): a package the tree declares wins over a registry entry of the same name", () => {
  const paths = rootScopeWorld();
  try {
    writePackage(paths.tree, "registry-pkg", "@a11ign/registry-pkg");
    writeFileSync(join(paths.tree, "packages", "registry-pkg", "marker"), paths.tree);
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never }) ?? null, null);
    assert.equal(readFileSync(join(paths.scope, "registry-pkg", "marker"), "utf8"), paths.tree, "the PR moved it into the workspace: the tree's source is what is reviewed");
  } finally {
    rmSync(paths.dir, { recursive: true, force: true });
  }
});

test("#3816 (d): a tick checkout with no root `@a11ign` scope still links, and leaves the tree's scope with only its workspace packages", () => {
  const paths = world();
  try {
    assert.equal(existsSync(join(paths.primary, "node_modules", "@a11ign")), false, "the fixture: no scope at the root");
    assert.equal(linkReviewDependencies({ path: paths.tree, repoRoot: paths.primary, fs: realFs as never }) ?? null, null);
    assert.deepEqual(readdirSync(join(paths.tree, "node_modules", "@a11ign")).sort(), ["docs", "evidence", "lab"]);
  } finally {
    rmSync(paths.dir, { recursive: true, force: true });
  }
});
