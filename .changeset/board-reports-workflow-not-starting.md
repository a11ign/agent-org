---
"agent-org": minor
---

The board reports a workflow whose trigger never starts (A11-534). A run GitHub refuses to start ends `startup_failure` with no job and turns no check red, so `dependabot-auto` on `pull_request_target` went unreported for 20 hours. Every 10 minutes the board reads the newest 100 workflow runs of each repository it serves, and `needs_attention` lists, as a `workflow-not-starting` item, each workflow whose newest 3 completed runs on one event all ended `startup_failure`, naming the repository, the workflow, the event, how many runs failed and the first failing run. GitHub serves the run page's error text through no API, so the item points to the run page. Code host contract 4.7 adds the optional `recentWorkflowRuns`, which the GitHub plugin reads with one call per repository; a 4.6 plugin still loads, and the board then reports none.
