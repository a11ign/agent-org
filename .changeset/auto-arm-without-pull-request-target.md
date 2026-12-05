---
"agent-org": patch
---

`auto-arm.yml` no longer rides `pull_request_target`, which GitHub has refused to start on a public repository by default since 2026-12-04. Since then every run ended `startup_failure`, so only an approving review armed a pull request. Every pull-request event (`opened`, `ready_for_review`, `reopened`, `synchronize`, a base-changing `edited`, and now the removal of a `hold:` label) reaches `relay` on `pull_request`, and `relay` dispatches `main`'s copy. `arm-approved` arms the pull request only when it is approved and unheld. The `arm` job is gone, and the Octo STS policy admits only `workflow_dispatch` on `main`. A pull request approved while held is now armed when the hold is lifted.
