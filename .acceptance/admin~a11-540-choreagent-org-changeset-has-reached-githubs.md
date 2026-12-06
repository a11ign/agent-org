`.changeset/` stops growing and no reader lists it through the Contents API (A11-540). `changesetNamesOf` reads the folder's git tree and throws when GitHub says it cut the list, so the release reading reports the pending count as unknown; `changeset-sweep.yml` opens one pull request a day that deletes the changesets the newest release consumed (`scripts/changeset-sweep-gone.ts` is its acceptance); this pull request prunes the 1233 changesets `v0.381.3` consumed once, so `main` drops from 1234 changeset files to below 1000 when it merges.

Acceptance:
```bash
set -e
test "$(grep -rn 'contents/.changeset' src scripts plugins .github host | wc -l)" = 0
test "$(git ls-files '.changeset/*.md' | wc -l)" -lt 1000
P=$(mktemp -d); cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"; git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
A11Y_PRIVATE_TMP_BASE="$(mktemp -d)" AGENT_ORG_HOST="$P/.agent-org/host.json" npx rstest run --config scripts/rstest/rstest.config.ts plugins/github/rows/health-rows.test.ts src/packaging/changeset-sweep-gone.test.ts src/packaging/changeset-sweep-workflow.test.ts src/packaging/changeset-sweep-run.test.ts src/org-health-release-failed.test.ts
```

Consumer-declaration: none -- `changesetNamesOf` keeps its name and arguments and now returns `string[]` (it was `any`); no host file key or contract version changes.
