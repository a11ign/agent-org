## What

Deletes the 3 changesets that release v0.382.0 consumed (A11-540). Nothing reads a consumed changeset: the release script tells released from unreleased by what a release tag deleted, not by what `main` holds. It touches no other path.

## Swept

- `.changeset/queue-again-changes-the-model.md`
- `.changeset/the-deciding-agent-settles-a-workers-dispute-and-a-reviewers-defect.md`
- `.changeset/the-leak-scan-names-the-documentation-ranges.md`

## Acceptance

```bash
node scripts/changeset-sweep-gone.ts --file=.acceptance/automation~changeset-sweep-2026-12-07.md
```
