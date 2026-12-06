---
"agent-org": patch
---

A merged pull request whose `Closes: none` reason names a pull request's number (a Dependabot bump the branch was cut beside) is no longer read as a row the sweep could not close. The sweep, and the dispatch path of `close-rows-for-merged-pr`, asked GitHub for `issue(number: N)`, got "Could not resolve to an Issue", and named the number as "COULD NOT BE READ -- declared, not closed", so `closeRowsSweep` exited 1 (a11ign/a11ign run 47505749100, merged #5751 naming #5749). Once the row read finds none, they now ask one `issueOrPullRequest(number: N){__typename}` read, through the code host's new `rows().isPullRequestNumber`, and a number that answers `PullRequest` prints `SWEEP: #N is a pull request, not a row -- skipped` (`CLOSE-ROWS:` on the dispatch path) and exits 0. A number that is neither an issue nor a pull request, and a read GitHub refused, still fail as before. A11-539.
