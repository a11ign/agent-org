The board reports a workflow whose trigger never starts (A11-534, step 3 of 3). A run GitHub refuses to start ends `startup_failure` with no job, so no check goes red: agent-org's `dependabot-auto.yml` sat on `pull_request_target` for 20 hours unreported. The code host contract 4.7 gains the optional `recentWorkflowRuns(repository, limit)`, which the GitHub plugin reads with one page of `gh api repos/<repository>/actions/runs`. Every 10 minutes, at a tracker refresh, the board's workflow-startups source (A11-533's stub, now filled) reads the newest 100 runs of each repository the board serves, and writes one `workflow-not-starting` signal into `board-signals.json` for each workflow whose newest 3 completed runs on one event all ended `startup_failure`, naming the repository, the workflow, the event, the streak and the first failing run. `needs_attention` lists it. A stuck trigger stays reported until a run on it starts, also when its failures have left the 100 runs read (the record is `workflow-startups.json`); a repository whose runs could not be read keeps what was found of it. A board with no reviewer gate reads the repositories its clones' origins name. Steps 1 and 2 (toolchain #72, agent-org #2189) moved `dependabot-auto` off `pull_request_target`; the ticket's grep below still holds.

Acceptance:
```bash
! grep -n 'pull_request_target' .github/workflows/dependabot-auto.yml .github/chainguard/dependabot-approve.sts.yaml | grep -v ':\s*#'
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/workflow-startups/detect.test.ts src/ticket-mode/workflow-startups/sweep.test.ts plugins/github/workflow-runs.test.ts src/ticket-mode/board-signals/board-signals.test.ts src/plugins/built-in.test.ts plugins/github/index.test.ts src/plugins/cli.test.ts
grep -F 'export const CODE_HOST_CONTRACT_VERSION = "4.7";' src/plugins/contracts/code-host.ts
grep -F '"contract": "4.7"' plugins/github/package.json
npm run typecheck
npm run lint
```

Mutation: in `src/ticket-mode/workflow-startups/detect.ts`, make `triggerKey` answer the workflow alone, and `detect.test.ts`'s "a trigger that never starts is found beside one of the same workflow that does" fails. Skip the loop over `previous` in `stillStuck`, and both tests of a stuck trigger whose failures have left the runs read fail. Drop the `setSignals` call in `sweep.ts`, and `sweep.test.ts`'s first test fails.

Consumer-declaration: code host contract 4.7 adds one OPTIONAL read, `recentWorkflowRuns`; a 4.6 plugin is read as one that cannot be asked, and the board then writes no workflow-startups signal. `board-signals.json` gains entries under the existing `workflow-startups` source, of the existing kind `workflow-not-starting`, and the board writes a new state file, `workflow-startups.json`, which only this source reads; no host-file key changes.
