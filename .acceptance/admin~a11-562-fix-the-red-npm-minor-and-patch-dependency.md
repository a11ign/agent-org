The `npm-minor-and-patch` update (`eslint-plugin-jsdoc` 65.4.2 -> 65.6.1, `eslint-plugin-astro` 3.2.2 -> 3.2.3) installs and `npm run lint` passes. The newer jsdoc plugin no longer makes some `jsdoc/check-param-names` reports, so three counts in `eslint-suppressions.json` were higher than what ESLint reports and lint exited 2. The file is rebuilt with ESLint's `--prune-suppressions`. Counts only fall; no rule is configured differently and nothing is added. This replaces agent-org#2243.

The block installs from the lockfile and checks that jsdoc 65.6.1 is what is installed. It then runs `npm run lint`, which exits 2 on the dependency commit alone. It fails if any suppression count rose or appeared since the merge base, or if the diff adds `--pass-on-unpruned-suppressions` to any file outside `.acceptance/`.

Acceptance:
```bash
pnpm install --frozen-lockfile --ignore-scripts || exit 1
node -e 'if (require("./node_modules/eslint-plugin-jsdoc/package.json").version !== "65.6.1") process.exit(1)' || exit 1
npm run lint || exit 1
BASE="$(git merge-base HEAD origin/main)" || exit 1
git show "$BASE":eslint-suppressions.json | node -e '
  const fs = require("fs");
  const was = JSON.parse(fs.readFileSync(0, "utf8")), now = JSON.parse(fs.readFileSync("eslint-suppressions.json", "utf8"));
  const grown = Object.entries(now).flatMap(([file, rules]) => Object.entries(rules).filter(([rule, e]) => e.count > (was[file]?.[rule]?.count ?? 0)).map(([rule]) => file + " " + rule));
  if (grown.length) { console.log("added: " + grown.join(", ")); process.exit(1); }
' || exit 1
! git diff "$BASE" HEAD -- . ':(exclude).acceptance' | grep -- '^+.*pass-on-unpruned-suppressions'
```
