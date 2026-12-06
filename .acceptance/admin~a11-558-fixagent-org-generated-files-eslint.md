A repository declares its generated files in `.agent-org/generated.json` (`{ "generated": [ { "path", "regenerate" } ] }`), and the board's overlap hold no longer counts them: two tickets whose only shared file is a declared generated file such as `eslint-suppressions.json` both start and show no overlap note, two that share a source file still wait (the note names the source file), and a file that is not declared still counts. The board reads the declaration from each clone's default branch (kept ten minutes; a missing, refused or unreadable one counts as none, so it can only make the board stricter), stamps the list on each run, and a conflict round whose conflict is in a generated file is told to merge, take either side, run the declared command and push, never to edit it by hand. agent-org declares `eslint-suppressions.json`, `pnpm-lock.yaml` and `ui/pnpm-lock.yaml`.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/generated-files/ src/ticket-mode/overlap-hold.test.ts src/ticket-mode/stack-rebase.test.ts src/ticket-mode/pool-merge-queue.test.ts src/ticket-mode/queue-view.test.ts src/packaging/messaging-units-start.test.ts src/remedies-say-pnpm.test.ts
node -e 'const j=JSON.parse(require("fs").readFileSync(".agent-org/generated.json","utf8")); if(j.generated.length!==3) process.exit(1)'
```

Consumer-declaration: none -- ticket mode's own overlap hold, pool reads and conflict rounds; `ticket:serve` and the board page are the only consumers, and both change in this pull request.
