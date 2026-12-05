`agent-org mcp` gains `arm` (A11-506), so a person's session asks the arm bot for an approved, green pull request that sits out of the merge queue with no ssh, as the workers' GitHub identity.

- `arm(pull, key, who?, confirm)` sends the board's new arm route (`src/ticket-mode/pull-arm-route.ts`, under `/api/pulls/`), which reads the ticket and the pull request through the board's tracker and code host, and answers a pull request already queued, merged or armed with nothing written.
- It refuses with a 409 that names every unmet condition: open, into the default branch, approved at its head or at the board reviewer's equal patch (`readEqualPatchApproval`, A11-482), green on its required checks, no `hold:` label. Nothing is recorded or dispatched.
- Otherwise it records the decision in the ticket's Decisions (`recordDecision`), and only then calls `requestStackMerge`, which dispatches `auto-arm.yml`'s `arm-approved`: auto-merge for a plain pull request, the stack merge for a stacked one. The board never merges.
- The tool then reads the pull request every 10 s, at most 9 times, and says whether it reached the merge queue, merged, is armed and waits for its checks, or neither yet.
- The hold check needs the pull request's labels: code host contract 4.6 adds the optional `PullRecord.labels`, which the GitHub plugin reads in the snapshot it already makes. A 4.5 plugin reports none, and `arm` refuses rather than guess.
- The hook refuses the route to every run (`BOARD_PULL_ROUTE_REFUSAL`); `arm` is in `MCP_TOOL_NAMES`, and, a generic name, not in `OWN_TOOL_NAMES`.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/pull-arm-route.test.ts src/mcp/arm-tool.test.ts src/ticket-mode/hook-pull-routes.test.ts src/mcp/server.test.ts src/mcp/pull-tools.test.ts src/ticket-mode/pull-route.test.ts plugins/github/pull-record.test.ts plugins/github/index.test.ts src/plugins/built-in.test.ts src/plugins/fakes/code-host.test.ts plugins/github/conformance.test.ts
```

Live check (After merge, by a verifier run once the release is installed on the host): `arm` with `confirm: true` on an approved, green, unqueued agent-org pull request answers "in the merge queue" or "armed"; quote the answer, its Decisions line, and `pr`'s merge line on A11-506.
