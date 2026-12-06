## What it is

a11ign/a11ign's hourly `closeRowsSweep` failed once (run 47505749100, 2026-12-05 09:43Z). Merged #5751 said `Closes: none` with a reason naming #5749, which is a Dependabot pull request. The sweep read the number as a row, got "Could not resolve to an Issue", and exited 1 with "SWEEP: could not close 1: 5749". This is step 2 of 2 of A11-539 (step 1, the nightly workflow, merged as a11ign/a11ign#5766).

## Change

- `plugins/github/rows/closing-pull-reads.ts`, `closing-rows.ts`, `src/plugins/contracts/code-host-rows-closing.ts`, `src/plugins/fakes/code-host-closing.ts`, `src/plugins/conformance/rows-closing.ts`: one new `rows` read, `isPullRequestNumber`, one `issueOrPullRequest(number){__typename}` query. `true` only for `PullRequest`; a number that is neither (GitHub's NOT_FOUND) and a refused read throw.
- `src/close-rows-for-merged-pr.ts`: `planClosesNone` takes an optional `isPullRequest` and answers `{ kind: "pull-request" }` when the row read found none and the number is a pull request. The dispatch path prints `CLOSE-ROWS: #N is a pull request, not a row -- skipped`.
- `src/close-rows-sweep.ts`: the sweep passes the same read and prints `SWEEP: #N is a pull request, not a row -- skipped`; the PR then "declared NO closing references" and the sweep exits 0.

## Acceptance

Case 9 of `src/close-rows-sweep.test.ts` replays the 12-05 case on the fake code host: a merged pull request with no closing reference, whose `Closes: none` reason names a number the world holds as a pull request, ends with no failed row, prints the skip line and `sweepExit` is DONE (0). Case 10, its control, names a number that is nothing and still ends with the row failed and exit 1. Cases 12 and 13 of `src/close-rows-for-merged-pr-closes-none.test.ts` run the dispatch script's `main()` as a process against a stand-in `gh`: a pull request's number prints `CLOSE-ROWS: #5749 is a pull request, not a row -- skipped`, exits 0 and makes no `gh issue view` of it; the control, where the number is not a pull request, still prints `COULD NOT BE READ`.

Acceptance:
```bash
set -e
P=$(mktemp -d); cp -r src/packaging/fixtures/project-tree/. "$P"; sed -i "s|@@PROJECT@@|$P|" "$P/.agent-org/host.json"; git -C "$P" init -q; git -C "$P" add -A; git -C "$P" -c user.name=ci -c user.email=ci@localhost commit -q -m fixture
AGENT_ORG_HOST="$P/.agent-org/host.json" npm exec -- rstest run --config scripts/rstest/rstest.config.ts src/close-rows-sweep.test.ts src/close-rows-for-merged-pr-closes-none.test.ts plugins/github/rows/closing-pull-reads.test.ts src/plugins/fakes/code-host-closing.test.ts
```

Mutation: in `src/close-rows-sweep.ts` drop the third argument of `planClosesNone` (the `liveIsPullRequest` reader), and case 9 of `src/close-rows-sweep.test.ts` fails with `failed: [5749]`.

Consumer-declaration: none -- no host file key changes. The code host contract gains one read, `isPullRequestNumber`, which the GitHub plugin and the fake implement.
