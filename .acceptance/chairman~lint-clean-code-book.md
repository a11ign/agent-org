The repository's lint is eslint-plugin-clean-code-book's `recommended`, `typescript`, `ai` and `jsdoc` configs, vendored as a tarball under `vendor/` and pinned through the lockfile. The reports the tree already had are ESLint bulk suppressions in `eslint-suppressions.json`, so new code must pass every rule. No `eslint-disable` comment names the old plugin's rules. The lint cache keys on the suppressions file, and `ci-lint-job.test.ts` accepts the vendored tarball pin.

Acceptance:
```bash
node --test src/ci-lint-job.test.ts
npm run lint
npm run typecheck
test -f vendor/eslint-plugin-clean-code-book-0.0.0-main.5e93434.tgz
grep -n '"eslint-plugin-clean-code-book": "file:vendor/eslint-plugin-clean-code-book-0.0.0-main.5e93434.tgz"' package.json
grep -n 'eslint-suppressions.json' scripts/lint-cache.ts
! grep -rnE 'eslint-disable.*clean-code/' --include='*.ts' --include='*.tsx' --include='*.astro' src scripts plugins ui
```
