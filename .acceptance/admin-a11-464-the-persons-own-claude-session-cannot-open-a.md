The person's own Claude session can open a pull request. `agent-org session:claim` stamps the checkout it stands in as the interactive session's, through the same writer `row-claim claim` uses, and refuses a ticket run, a repository the project does not declare, and a tree another session stamped. `pr:open` then accepts that owner: it opens a draft with no `Draft-because:` line when `--draft` is given, labels the pull request `session:interactive`, and never arms it. The Acceptance, `Closes`, Region and authorship checks run as they do for any session, and a session that is neither a ticket run nor the person's interactive session stays refused.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/session-claim.test.ts src/work-gate-cross-repo-pr-owner.test.ts src/packaging/project-vocabulary.test.ts
```

Consumer-declaration: none -- no existing command or label changes meaning; `session:claim` and the `session:interactive` label are new.
