Dependabot's `npm-minor-and-patch` group (a11ign/agent-org#2106) moves `@changesets/cli` from 3.0.3 to 3.1.0 in `package.json` and `pnpm-lock.yaml`. Every pin of that CLI that Dependabot does not edit now names 3.1.0 as well: the `changeset` script in `package.json`, `changesets-version` and its header comment in `.github/workflows/release.yml`, and `CHANGESETS_VERSION` in the release dry run of `.github/workflows/ci.yml`. With the pins agreeing with the lockfile again, `release-tag-on-merge.test.ts` ("the call names pnpm ... the changesets it names is the one the lockfile installs") and `release-dry-run.test.ts` pass, and `suite (3)` is no longer red.

Acceptance:
```bash
set -euo pipefail
# Every pin names 3.1.0, and nothing names 3.0.3 any more.
grep -q '"@changesets/cli": "3.1.0"' package.json
grep -q '"changeset": "pnpm dlx @changesets/cli@3.1.0"' package.json
grep -q 'changesets-version: 3.1.0' .github/workflows/release.yml
grep -q 'CHANGESETS_VERSION: 3.1.0' .github/workflows/ci.yml
grep -q "'@changesets/cli@3.1.0'" pnpm-lock.yaml
! grep -n '3\.0\.3' package.json .github/workflows/release.yml .github/workflows/ci.yml
# The two tests that tie the pins together, against a fresh copy of the fixture project CI's suite job uses.
FX="$(mktemp -d)"
cp -r src/packaging/fixtures/project-tree/. "$FX"
sed -i "s#@@PROJECT@@#$FX#g" "$FX/.agent-org/host.json"
(cd "$FX" && git init -q && git add -A && git -c user.name=f -c user.email=f@example.invalid commit -qm fixture)
AGENT_ORG_HOST="$FX/.agent-org/host.json" pnpm exec rstest run --config scripts/rstest/rstest.config.ts src/packaging/release-tag-on-merge.test.ts src/packaging/release-dry-run.test.ts
rm -rf "${FX:?}"
```

Consumer-declaration: none -- no existing host file changes meaning. Only version strings in this repository's own release tooling move, with the dev dependency Dependabot bumped.
