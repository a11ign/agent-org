# agent-org

## 0.361.2

### Patch Changes

- be639a9: The board no longer retargets a stacked pull request to `main` because an earlier pull request from its base's branch name merged (A11-466). A base counts as merged only when its branch is deleted, its head is the commit a merged pull request merged, or its head is on the default branch (GitHub's compare says `behind` or `identical`). A branch that moved on after that merge keeps its stacked pull requests, so they no longer carry its unreviewed commits into `main`.

## 0.361.1

### Patch Changes

- e9cbe0a: A dependency-update writer request that made no ticket three times is asked again once a day, where it was never asked again and left "for a person to look at" (A11-462). `docs/human-waits.md` lists every path that hands work to a person, with its file and line, the escalation item it maps to or none, and the fallback it has or lacks.
- 59f7a9f: The board's `hold:board` label can be created: its description is now within GitHub's 100-character cap, so `gh label create` is no longer refused with HTTP 422 and a pull request removed three times from the merge queue is held. The localReview eval test no longer depends on the clock.
- e575a00: The watchdog no longer restarts the board for `no-start` while the board holds starts on purpose: the queue is paused, the host's load is past its cores, or the Claude allowance is spent (A11-472). Each `fill()` pass that starts nothing for one of these reasons records it in `holding`, as it already did for a draining update, a stopping instance and a failing preflight. The health figures then report nothing startable until the next pass, so a dip in the load between passes no longer reads as runs that could start. The watchdog also reads `holding` itself and logs `would restart (no-start), but the board holds starts on purpose: <reason>`. A board whose queued runs could start, with nothing to explain why, is still restarted, and `no-fill` is unchanged. `board_status` now shows the hold after its runs line.

## 0.361.0

### Minor Changes

- d779115: The person's own Claude session can open a pull request. `agent-org session:claim`, run in a checkout of a declared repository, stamps the tree through the same writer `row-claim` uses, and `pr:open` then opens the pull request, draft when asked and with no `Draft-because:` line, labelled `session:interactive` and never armed, with the same Acceptance and `Closes` checks. A ticket run cannot claim, a tree another session stamped cannot be claimed, and a session that is neither stays refused (A11-464).
  
  A named session (`A11Y_SESSION` set) cannot claim, `worktree:stamp` refuses the reserved name, and the gate reads a `session:interactive` label as ended so its orders go up the ladder.

## 0.360.2

### Patch Changes

- a20c221: A reviewer that ended with no verdict file and whose one prompt failed or wrote none (a board restart took its pane, say) is replaced by one fresh reviewer for its head, once per head, instead of being surfaced as "verdict not posted" for a person to clear (A11-459). `Repost.fresh` is the mark, kept in `reviewers.json`; a start the host refuses puts it back, and a fresh reviewer that also ends with no file is the failure the run says, as before. The review tree of a pull request whose tree has a `ui/` package now gets `ui/node_modules` (`pnpm install` in `ui/`, frozen to its own lockfile when it has one) and the Playwright chromium (`pnpm exec playwright-core install chromium`, into `~/.cache/ms-playwright`) from the tick, so the UI Acceptance runs under the reviewer's sandbox, which can neither reach the registry nor write the cache. A failed step refuses the tree, and the next tick retries.

## 0.360.1

### Patch Changes

- cdbb71f: A `working` outcome whose `waitingOn` has a `session` item must name an item of the escalation list in that item's `escalation`, as a `needs-human` must (A11-460). The Stop hook refuses one that names none, or one off the list, and holds it only for the bound every refusal has. The escalation rule every brief quotes now says that a fact a command on the host can read (what `agent-org doctor` prints, a version, a file's content) is not a person's to confirm: the planner writes the command and the output that passes, and a worker whose plan still says a person confirms it runs the command, quotes its output in the pull request body, and carries on. Waits on fleet jobs, CI runs, pull requests, tickets and background work name no person and are not checked.

## 0.360.0

### Minor Changes

- 5753363: `agent-org mcp` gains `add_decision(key, text, who?)` (A11-467, step 2 of 2): it appends a person's decision to the ticket's Decisions through the board's tracker, as `## Decisions (<who>, <date>)` with one `**Decision:**` bullet, so a decision is recorded in the ticket before anything acts on it. It calls a new board route, `POST /api/queue/<KEY>/decision` with `{ text, who? }`, which needs no run on the board, places and de-duplicates the entry as the answer route does, and answers 400 for a malformed request or a tracker that cannot edit text, 404 for a ticket the tracker does not have, 409 while another decision or an answer for the same ticket is being written (the answer route now holds the same per-ticket lock for its write, so neither drops the other's entry), 503 when the tracker cannot be read and 502 when it refuses the write. The ticket hook already refuses every run a call to `/api/queue/<KEY>/<verb>`, and every tool of a server registered as `agent-org`, `add_decision` included.

## 0.359.1

### Patch Changes

- 4226491: A run no longer stops at Claude Code's "Adding a new directory" trust dialog (A11-468). Since Claude Code 2.1.326, `--add-dir` asks whether a directory with no trust record is trusted, even under `--dangerously-skip-permissions`, and every ticket's state directory is new, so every new run stopped there with "Waiting on a person: Security guide". Before herdr starts Claude, the board now records the run's start folder and its `--add-dir` directory as trusted in Claude Code's config (`projects[<dir>].hasTrustDialogAccepted`, in `$CLAUDE_CONFIG_DIR/.claude.json` or `~/.claude.json`), keeping every other key, writing atomically, and never overwriting a file it cannot parse. A failed write is logged and the run starts anyway. A pane that still shows a Claude Code trust dialog is never answered by the board, and its card now reads "Waiting on a person: Claude Code is asking to trust <dir>: answer it in the terminal".

## 0.359.0

### Minor Changes

- 4d25024: `agent-org mcp`, a stdio MCP server over this machine's board (A11-467). A person adds it from a laptop with `claude mcp add agent-org -- ssh <host> agent-org mcp`, and any agent can then read the board and act on it in one or two calls: `board_status`, `needs_attention` (session asks, Needs-you cards, crashed runs with the tickets they hold, approved pull requests stuck out of the merge queue, a board that starts nothing it could, pull requests that conflict or are red, each with the tool that acts on it), `ticket`, `search_tickets`, `run_log`, and the actions `answer_session_ask`, `queue`, `retry`, `respond`, `approve`, `stop`, `remove`, `pause` and `unpause`. Every tool is a call to the running instance's own API with its key; answers are at most about 2 KB, and `detail: true` gives the full record. It acts with the person's key: it refuses to start under `AGENT_ORG_TICKET`, and the ticket hook refuses a run's command that starts it, every tool of a server registered as `agent-org`, and the server's own tool names (`board_status`, `needs_attention`, `answer_session_ask`) under any server name, whatever `tickets.connectors` allows.

## 0.358.0

### Minor Changes

- 9102d1f: `tickets.lessons` is now on by default (A11-432, step 3 of 3). The worker eval ran its first set with lessons off and on at the same commit. On the 6 tickets both runs worked, the reviewer was convinced by 5 with lessons on and 3 with them off, and the tests column was the same. So the board now runs the daily retro and worker and planner briefs carry their repository's lessons unless the host file sets `tickets.lessons` to false. The retro's model is now told never to write or keep a lesson that asks a worker to merge a pull request, enable auto-merge, mark it ready, request a review, force-push or push to main. The worker eval accepts `--key tickets.lessons=on|off` and carries the host's lessons into its worker's brief. A worker that fails in the eval now says why in its note (its result's error, such as a usage limit, or its first stderr line), and its output is kept in `record/worker-failed.txt`.

## 0.357.2

### Patch Changes

- fb83588: The interim guards are retired on the agents host, so their code is gone. `agent-org doctor` no longer shows the `keep-herdr.conf`, `gh-wrapper watchdog` and `gh-read-cache-off.conf` rows. `agent-org onboard` and `agent-org start herdr --move` no longer look for those files or remove them. A host that still has one of them keeps it until a person removes it by hand.

## 0.357.1

### Patch Changes

- dc6657f: The readiness score's offline test (A11-443, step 2 of 2). `node scripts/check-readiness.ts` scores past tickets with the board's own scorer and sets each score against how the ticket's runs went: rounds per run and Needs-you rounds from the outcome records, and re-plans from the run log. Over the 10 tickets whose first recorded run is oldest it found no clear link: the stored run scored all 10 between 62 and 78, so no ticket scored low, and none of them had a re-plan or a Needs-you round. `tickets.readiness` stays off by default, and a test now holds that default to the stored result in `evals/readiness/result.json`.

## 0.357.0

### Minor Changes

- e75f2ce: The worker eval can now measure the review of a worker's local diff before its pull request opens (A11-440, step 2 of 2). `node scripts/run-eval.ts --set <set> --key tickets.localReview=on` has each worker run the same pre-PR review a board's worker would, offline, and counts the reviewer's tokens; `node scripts/run-eval.ts bar` sets the off and on runs against the bar for turning the setting on by default. Run on the first set, the bar was missed: 5 of 10 tickets convinced with it off and with it on, and the reviews cost about 6.1M tokens with no feedback round saved. So `tickets.localReview` stays off by default, and its description in Settings says why.

## 0.356.1

### Patch Changes

- 0723388: The board's call failure figure counts a call by how it ended, not by its first attempt (A11-345). On 2026-11-16 at 02:47Z, six minutes after a restart, one Linear call timed out on a stale connection and was answered on its retry; it was counted as failed, so "Linear failures" read 1 of 45, 2.1%, and the reliability watch reopened the ticket. Now a call whose retry got through is a call that worked; a call that failed every attempt, or that the breaker refused part-way, is still a failed call, and a brief outage is still counted once. Doctor's per-attempt `linear-calls.json` still counts every failed attempt (`src/ticket-mode/outside-client.ts`).

## 0.356.0

### Minor Changes

- 7ad8213: Worker and planner briefs carry their repository's lessons, and the board has a Lessons page to edit or delete them (A11-432, step 2 of 3). While `tickets.lessons` is on, each worker and planner brief (batch planning included) gets a "Lessons from earlier runs" section with the lessons of the run's repository, each naming the runs it came from, read from `<stateDir>/tickets/lessons/<repo>.json` as the run starts. With it off, the default, briefs are unchanged. The new Lessons page (`/lessons`, in the sidebar after Outcomes) lists every repository's lessons and lets a person edit a lesson's text or delete it, through `GET /api/lessons`, `POST /api/lessons/edit` and `POST /api/lessons/delete`; the next brief carries the edit, or no lesson. The daily retro now reads the lessons file again after its model answers, so an edit or delete made meanwhile is kept.

### Patch Changes

- 034861b: The answerer's offline test (A11-438): `node scripts/replay-auto-answer.ts` replays past Needs-you questions a person answered through the answerer and scores its agreement with the person's answers. `tickets.autoAnswer` turns on by default only at 95% agreement on at least 20 answered questions. The first replay, of 10 questions, answered none at the 0.9 threshold, so the key stays off by default.

## 0.355.0

### Minor Changes

- 30a8a5b: The worker eval stores and compares its runs (A11-431, step 2 of 2). A run of a set is stored by its set and sha under `<stateDir>/evals/`, and `node scripts/run-eval.ts compare --set <set> <A> <B>` prints two runs side by side, each score's change per ticket and in total. `--key <switch>=on|off` runs a set with one switch of the host file on or off, for a feature that ships off. The new host-file key `tickets.evalTokenCap` (300,000,000 tokens by default) stops a run before its next ticket once the cap is reached, and the run says how far it got. `evals/sets/first.json` is the first set of ten merged agent-org tickets, and `docs/run-eval.md` gives its measured cost.

## 0.354.0

### Minor Changes

- edc34e5: The Tickets page can show each ticket's readiness score (A11-443, step 1 of 2), behind the new `tickets.readiness` setting, which is off by default. When it is on, a cheap model (haiku, with no tools) scores each listed ticket from 0 to 100 on whether it has acceptance criteria, a clear scope and a named repository. The score is kept by the hash of the ticket's description, so a ticket is scored again only when its description changes, and a failed call is not tried again until then. A score under 60 shows its reasons and an "Improve with the writer" button, which opens the New ticket dialog filled in with the ticket and its reasons; nothing is sent until the person sends it. The score never holds a ticket back from the queue.

## 0.353.0

### Minor Changes

- 178f28d: A ticket worker can have the reviewer review its local diff before its pull request opens (A11-440, step 1 of 2), behind the new `tickets.localReview` setting, which is off by default. When it is on, the worker's brief asks it to run `agent-org ticket:review-local` after its last commit, fix each blocking finding and run it again, and `pr:open` refuses to open the pull request until a review ran at the worker's current commit. A review that is still not convinced refuses the pull request: its blocking findings are fixed first. Only a reviewer that could not run lets it open, when its body says so under `## Local review`. The reviewer is the one the eval harness asks: Codex, read-only, with the `row-review` skill and the ticket as the spec. The board's own review of each new head still runs after the pull request opens.

## 0.352.0

### Minor Changes

- f29e8dc: A daily ticket-mode retro writes each repository's lessons (A11-432, step 1 of 3), behind the new `tickets.lessons` setting, which is off by default. When it is on, the board reads the last 7 days of each repository's runs once a UTC day: reviewer findings, rounds started by red checks or a conflict, cap and stand-off events, and the reasons runs were handed to a person. It asks a model, with no tools, for the causes that recur in at least two runs, and writes `<stateDir>/tickets/lessons/<repo>.json`: at most 15 lessons, each naming the runs it came from. A lesson no retro finds again for 30 days is dropped. Worker and planner briefs do not include the lessons yet.

## 0.351.0

### Minor Changes

- 6d16ad6: A repository whose review runs as a CI workflow that posts a comment, not a review, no longer reads on the card as if nothing reviewed the head. The host file's new `tickets.reviewComments` names such comments by their author and the text their body starts with (`[{ "author": "ci-bot", "startsWith": "Review finished" }]`). Where no review is at a pull request's head and the newest matching comment was posted, or last edited, after the head arrived, the card reads `review comment by ci-bot at <head>, awaiting approval` where it read `review: none yet at <head>`. Only the words change. The comment is never an approval: the run stays Awaiting review, the arm bot is not asked to arm it, and readiness and merging still wait on an approving review. Code host contract 4.2 adds the optional `PullFeedback.commentReviewAtHead` and an optional fourth argument to `readPullFeedback`. The GitHub plugin reads it in the query it already makes and adds no GitHub call. It takes the head's arrival as the later of the head commit's time and a force-push to it, because GitHub gives no time for an ordinary push. Absent or empty, the setting changes nothing.

## 0.350.0

### Minor Changes

- 250280d: A worker's Needs-you question whose answer is already written down can be answered before a person is asked (A11-438, off by default). With `tickets.autoAnswer: true`, a cheap model (`tickets.autoAnswerModel`, `haiku` by default) reads the ticket, its parent, their files, the repository's AGENTS.md, CLAUDE.md and README.md and the Decisions of the other tickets on the board, and answers a question that names no item of the escalation list, or the `reserved` or `contradicts` item, when it is at least `tickets.autoAnswerThreshold` sure (0.9 by default) and cites its sources. The run carries on with the answer, its card shows the answer with its sources, and a person overrules it through the answer route. Every other question waits on a person as before. `GET /api/interventions` counts automatic answers and a person's answers apart (`autoAnswers`, `personAnswers`).

## 0.349.1

### Patch Changes

- 22d3f97: The Runs board marks the critical path of the runs its blockers join, such as a planned batch's: each run on the longest chain still to finish says "On the critical path: A11-500 → A11-501 → A11-502", so a person can see which tickets decide when the batch finishes (A11-442, step 2 of 2). A run with no blocker and nothing waiting on it is on no path, a Completed, Cancelled or Checked run drops off it, and a run on a cycle of blockers is left to the cycle's own note. The line comes after the run's own lines, so a clamped row keeps its reason.

## 0.349.0

### Minor Changes

- fdcf98c: The queue footer suggests a model and effort (A11-435): while tickets are selected, it reads `Suggested: sonnet/medium · 94% first-pass, n=31, on dependency-update tickets in agent-org` when past runs of a label the selected tickets share, in their one repository, give one. The suggestion comes from the outcome log (A11-430) through the new `GET /api/suggestion?keys=`, and only advises: Queue sends the batch's own model and effort, as before. A model and effort needs `tickets.suggestMinSample` runs the reviewer has reviewed (20 by default), and its rate is the Outcomes view's first-pass rate: each pull request approved at its first review before it is suggested; with fewer, nothing is shown. An outcome log that cannot be read shows `No suggestion:` with the reason.

## 0.348.1

### Patch Changes

- 4a7b042: The board's merge of a blocker's moved branch into a finished stacked run first brings the run's worktree up to its own branch on the remote, when the remote is ahead and holds every commit the worktree has. Anyone else's push to the run's branch (a person, the code host's update, another clone's merge) left the worktree behind, and the merge made on the stale head was refused by the remote on every sweep until the run was parked as Needs you ("the merge of A11-435 was refused by the remote", #2059, 82 commits behind). A worktree holding a commit the remote does not have is left as it is, so that push is still refused and nothing is overwritten or dropped.

## 0.348.0

### Minor Changes

- 7acbcac: A worker eval (A11-431, step 1 of 2): `node scripts/run-eval.ts --set <name|file.json>` replays up to 10 merged tickets through a headless worker. Each one runs in a throwaway clone at its base sha, with the current brief, model and effort. It prints, per ticket and in total, whether its check passes, the offline reviewer's verdict, its similarity to the merged diff, the files it touched outside it, its tokens and its wall time. Nothing leaves the machine: pushes land in a local bare repository, git refuses every URL that is not a local path, `gh` and `agent-org` are local stand-ins, and the worker starts with no MCP server. `docs/run-eval.md` says how to use it. The reviewer eval now starts its reviewer through the same `codexReview` (`src/run-eval/codex-reviewer.ts`).

## 0.347.4

### Patch Changes

- 51d44d4: `agent-org ticket:stack-live-check` and `node plugins/github/merge-flow-command.ts` now run `gh` through an async `spawn` instead of `spawnSync` (A11-433). The live check now drives `sweepRetargetsAsync`, the same retarget sweep the board runs, rather than its synchronous twin. Exit codes and output are unchanged. When `gh` cannot start, runs past its time or prints more than 64 MiB, the reason now names the call as `spawn` where it named `spawnSync`. `plugins/github/command-exec.ts` leaves `blocking-calls.baseline.json`, so the lint ban now covers it.

## 0.347.3

### Patch Changes

- 280a57c: A planned batch's tickets with no unfinished blocker start side by side, as far as the free slots go: the board opens every run a pass chose at once, instead of one after another with each waiting for the one before it to read the tracker, open its pane and settle (A11-442, step 1 of 2). Who starts is decided as before: blocked tickets wait or stack, two tickets whose plans claim the same file are held by the overlap rule, and stacked review rounds, which merge their base in a shared clone first, still open one after another.

## 0.347.2

### Patch Changes

- fb2cb43: GitHub Issues as the tracker, end to end (A11-447, step 2 of 2). A ticket of GitHub Issues queued, worked and merged on fakes now ends closed, as a Linear ticket ends Done, and a test runs that on the fault-injection fixture instance with `github-issues` as its tracker. Core no longer assumes Linear in three places: a GitHub Issues host that still holds Linear's old `tickets.linearKey` no longer has it read as its tracker's key, and `agent-org doctor --fix` no longer offers to move it into a block that refuses it; the Pick view's empty list, its Assignee row and a run that ends on a ticket the tracker has none of say "the tracker" where they said "Linear"; and with no tracker enabled, the Plugins page offers `plugin enable linear` before `plugin install github-issues`.

## 0.347.1

### Patch Changes

- 1bebc81: When a ticket run's worker hits the Claude allowance, the board starts no other ticket run until the reset Claude Code named, and once the reset has passed it tells each run parked on the allowance to carry on, without a person (A11-434, step 2 of 2). The allowance counts as back 2 minutes after the named reset, so a run isn't refused again at the reset itself. A run sitting on Claude Code's limit menu has the menu cancelled first. A run that doesn't take the prompt is told again after 15 minutes, not on every pass. The hold on starts is kept in the queue file, so it survives a restart. It lapses on its own after the reset, and it ends early when a held run answers again, for example after a person switches it to usage credits. A board restart no longer sends its resume prompt to a run held on the allowance. A talk session, and a new-ticket request a person makes in the form, still start. An after-merge check run waits, as it does while the queue is paused. Once the reset has passed, a run that sits on some other dialog drops its hold and shows as Needs you, instead of staying hidden behind the hold.

## 0.347.0

### Minor Changes

- 84c651e: The board has an Outcomes page, `/outcomes`, linked from the sidebar under Runs (A11-430, step 3 of 3). It shows what a week's runs cost and how they went, read from `/api/outcomes`: by model and effort, by repository and by label, each group's runs, cost, the reviewer's share, rounds per pull request, first-pass approval rate and Needs-you rate. Every figure is a button that lists the runs behind it under the tables, each linking to its run's page. Every dollar figure says it is at configured prices, and a floor (unpriced or unread tokens) reads "≥". Previous week and Next week step the window through `?from=&to=`. An outcome log the instance cannot read is its sentence in the error banner, never an empty week.

## 0.346.1

### Patch Changes

- 184980b: `agent-org ticket:pair` now runs the worker terminal's pairing program with an async spawn instead of `spawnSync` (A11-433). The command exits with the same status as before. When the program cannot start, the error now names the call as `spawn` where it named `spawnSync`. `src/ticket-mode/pair-command.ts` leaves `blocking-calls.baseline.json`, so the lint ban now covers it.

## 0.346.0

### Minor Changes

- d43e462: A second tracker plugin, `github-issues` (A11-447, step 1 of 2): the open issues of one GitHub repository are the board's tickets, read and written through GitHub's REST API with a token. It passes the tracker contract suite, as `linear` does. States are `state:` labels and the issue's open or closed state, priorities are `priority:` labels, a label group is the part of a label before `: `, a project is a milestone, and sub-issues and blocked-by are GitHub's own; `plugins/github-issues/README.md` gives the whole mapping. Core's remaining Linear assumptions, and an end-to-end run on a fixture whose tracker is GitHub Issues, are step 2.

## 0.345.5

### Patch Changes

- c4490ce: A pull request the board put back in the merge queue, which the queue then removes for a conflict or a person dequeues, now says why on its card ("removed from the merge queue by <who>: <reason>") instead of sitting out of the queue with no line (A11-437). The merge queue's rules are now part of the pure pull-request state machine, with property tests that check every such wait shows a reason.

## 0.345.4

### Patch Changes

- 7e2e7c5: The board no longer holds its loop on a synchronous herdr prompt when it sends a refused plan back to its planner (A11-433). That prompt now goes over the async herdr, so the board keeps working while herdr answers. `src/ticket-mode/pool-resume.ts` leaves `blocking-calls.baseline.json`.

## 0.345.3

### Patch Changes

- 77ee307: A ticket run whose worker hits the Claude allowance reads "Waiting: allowance until 14:00" on the board, with the reset Claude Code named, and is no longer ended as Failed for stopping without an outcome, nor shown as Needs you on Claude Code's limit menu (A11-434, step 1 of 2). It is not resumed, marked stalled or prompted while it waits. The board reads the limit from the worker's transcript, and from a blocked worker's pane when the transcript has not said it.

## 0.345.2

### Patch Changes

- ed88ca2: A run the board starts again because its pane lost its environment no longer waits for a person when herdr fails the new start transiently (A11-436). The board closes the old workspace first, so a herdr that then never answered left the run crashed with no retry. The run now gets the board's own crash retry, as a failed first start does ("trying again 1 of 2 in 30 s"). A failure that is not transient still waits for a person.

## 0.345.1

### Patch Changes

- 27ad275: A parent ticket sent to the queue is queued as its open sub-issues instead of refusing the whole batch. A writer run that filed an epic (A11-429 and its 19 children) handed the parent to the queue with its children, and Select all on a page listed before the sub-issues existed picked the parent's checkbox: both were refused with "a parent is not queued", and nothing was queued. `POST /api/queue` and a writer run's queueing now replace each parent with its open sub-issues, in the order Queue its children uses, a sub-issue that is itself a parent by its own sub-issues, and a ticket named twice once. A parent is still never queued itself.

## 0.345.0

### Minor Changes

- e893f17: `GET /api/outcomes` rolls the outcome records of a time window up by model and effort, by repository and by label (A11-430, step 2 of 3): each group's cost, the reviewer's share of it, rounds per pull request, first-pass approval rate and Needs-you rate, each figure with the runs behind it. The window is `?from=` and `?to=` (an ISO date or time, or ms), a week to now by default. Dollars are priced at `tickets.prices` in the host file, read again on each request, else at the trace's published table, and every figure says "at configured prices"; a model with no price, or tokens that could not be read, make the dollars a floor. A run's record now also names its pull requests and each review the Codex reviewer posted on them, with that review's tokens, read from the reviewer's Codex sessions, so a pull request reviewed twice carries both reviews' usage. An unreadable outcome log or price table is a 500 naming it, never an empty rollup. A host file whose `tickets.prices` is not a list of valid rows now refuses the board's start, naming the field.

## 0.344.3

### Patch Changes

- f71df93: `agent-org doctor` on Linux now shows one row for each of the three interim guards set by hand on the agents host: `keep-herdr.conf`, `gh-wrapper watchdog` and `gh-read-cache-off.conf`. A row passes once its guard is off disk. It fails while the guard is on disk and its replacement is proven, which `agent-org onboard` reads too: the row says the guard can be removed, and names the command that removes it. While the replacement is not proven, the row also fails, says the guard is kept, and names what proves its replacement. So a passing row always means the guard is gone. Before this change, a retired guard had no row, and the read-cache row failed even when onboard would have kept the guard.

## 0.344.2

### Patch Changes

- 4059357: The board no longer runs a synchronous `git remote get-url` when it looks up a clone's repository (A11-433). Every lookup now reads the origins that the sweep has just read asynchronously, and `agent-org doctor` reads them the same way. `src/ticket-mode/reviewer-port.ts` leaves `blocking-calls.baseline.json`.

## 0.344.1

### Patch Changes

- 956939a: The pool's herdr calls now go through the one client for outside services (A11-436 step 3 of 3), as Linear's and `gh`'s do. Each call is cut at its own time and made once; herdr's breaker refuses at once with "herdr is unavailable" after ten failed calls in a row; and the call counts once in a new `herdr` figure. A herdr that never answers now fails as transient, and the start error keeps herdr's failure as its cause, so a run whose start it failed is started again by the board instead of being left crashed. `/api/health` serves `outsideCalls`, every outside call as one failure figure, beside each service's own, and the board's header reads "Failed calls per 100: <all> (Linear …, GitHub …, herdr …)". A crashed run's recovery also waits for herdr's latest call to succeed.

## 0.344.0

### Minor Changes

- 31f0376: A plugin's secret can be entered on the board's Plugins page (A11-445). The Linear key and the Telegram bot token are write-only password fields once the plugin is installed: the instance stores the value in a mode-600 file or the macOS Keychain, points the setting at it when it named no place, runs the plugin's own check and shows what it found. The value is never shown again, and is in no answer, log line or later read. A plugin with such a secret now has an Install button; one whose secrets are all set by commands still shows the commands.

## 0.343.4

### Patch Changes

- 55eafeb: A pull request whose check fails is no longer held for ever as "not this run's" (A11-429). Two holds never let go. A check that other runs' pull requests also failed was held even while main reported it passing, so a batch of runs that failed one check together held one another, and main going green released none, since none was waiting on main. And a ticket named in the check's error lines (a failing test's title, `… (A11-211)`) was taken as its owner even when that ticket was long done, so the board filed no fix ticket and the hold waited on a ticket that would never merge again. Now a check main reports passing is the run's own, whatever other pull requests do, and a named owner the board holds as completed, canceled or a duplicate counts as no owner.

## 0.343.3

### Patch Changes

- dde0b3a: The board's `gh` calls now go through the one client for outside services (A11-436 step 2 of 3). The code host plugin is handed the client as `deps.outside`, bound to GitHub, and the runner the board's loop reads and writes GitHub through (`asyncGhRunner`) makes each `gh` through it: a read that met a connection reset, a timeout or a 5xx is tried again, a write is made once so it is never repeated, one GitHub answered (a 404, `gh pr checks` while checks are pending) is not, ten failed attempts in a row open GitHub's breaker so the next call is refused at once with "GitHub is unavailable", and the call counts once in `/api/health`'s GitHub figure. Which `gh` failures are transient is now read in one place, `programKindOf` in `src/ticket-mode/outside-client.ts`, which also classes a thrown `GhFailure` for the crash retry and counts the `gh` calls the client does not make (row mode's synchronous ones). herdr moves onto the client in step 3.

## 0.343.2

### Patch Changes

- 9184687: The board's "Linear failures" figure counts a brief outage once (A11-345). On 2026-11-15 at 00:12Z the host lost its network for a minute or two, and the board made three Linear calls one after another into it; each was counted, so the figure read 3 of 143, 2.1%, and the reliability watch reopened the ticket. Now a call that fails for good on the network, a 5xx or a 429 begins an outage of that service, which ends at its next answer; a later call that fails the same way while the outage is under five minutes old is only observed. Past five minutes every failed call counts again, so a service that stays down still reads as failing. A 4xx, a failure a retry covered and crashed-run recovery (`networkUpSince`) read as before (`src/ticket-mode/outside-client.ts`).

## 0.343.1

### Patch Changes

- 75dea93: The README is a short front page (under 150 lines) with a table linking a page for each task under `docs/guide/`: install, onboard, services, ticket mode, configuration, plugins, other machines' instances, troubleshooting, and working on agent-org. The text moved as it was, with headings one level up and relative links written from the page's folder; the Releases section stays in the README. The host-file key table is now in `docs/guide/configuration.md`, and `readme-keys.test.ts` reads it there. A new test keeps the README under 150 lines, linking to the six task pages, and checks that every relative link in the README and the guide pages names a file that exists. The package now ships `docs/guide/`, so the README's links resolve in an installed copy.

## 0.343.0

### Minor Changes

- 31b3228: Every round a ticket-mode run ends appends the run's outcome record to `<stateDir>/tickets/outcomes.jsonl` (A11-430, step 1 of 3): its model and effort, repositories, labels, each round's outcome, time and tokens by model (input, output, cache reads and writes), how many rounds handed it to a person, and its final state. A resumed round counts only the turns written after the round before it ended, so no turn is counted twice, and a message Claude Code writes once per content block counts once. A batch planning run's tokens are split evenly across its tickets, the remainder one each to the first, so the shares add up to the run's. A round whose transcript cannot be read writes no record and shows "Its tokens could not be read" on the run's Timeline. The run's Properties now show those tokens: before, a message's usage was added once per content block, and a resumed session's earlier rounds were counted again.

## 0.342.6

### Patch Changes

- 72d8376: Calls to Linear now go through one client for outside services (`src/ticket-mode/outside-client.ts`, A11-436 step 1 of 3): each attempt is cut at its service's time, a failure is tried again only when the one rule (`failureKindOf`) says another try can get past it (the network, a 5xx, a 429; never a 401 or another refusal), a breaker per service refuses calls at once after 10 failed attempts in a row and lets one through again after 30 s, and a call counts once in `/api/health`'s call figure however often it is tried. The plan attach, the result write and a crashed run's restart read the same rule, so a run that meets an open breaker is retried like one that met a reset, not left crashed. The tracker plugin is handed the client as `deps.outside`; `deps.retryFetch` is gone. `gh` and herdr move onto the client in steps 2 and 3.

## 0.342.5

### Patch Changes

- affa864: Lint now refuses a new synchronous spawn (`spawnSync`, `execFileSync`, `execSync`) or synchronous herdr call in `src/ticket-mode/` and `plugins/` (A11-433). `blocking-calls.baseline.json` lists the files that still make one, and that list only shrinks. It also names, with a reason, each CLI entry point a person runs, which may block. The lint cache key now includes that file.

## 0.342.4

### Patch Changes

- 30f27d0: On the Plugins page at 390px, a check row (Integrations and Claude plugins tabs) keeps its dot beside its words instead of on a line of its own above them (A11-446). The design docs record the herdr-won't-open failure and the Claude plugins tab's states as designed, each with its captures, and BRIEF.md's "Proposed, not yet in the code" list no longer names work that is built.

## 0.342.3

### Patch Changes

- 36e9e25: `request-thread-load.test.ts` no longer fails the suite at random. Its throwaway instance was sent SIGTERM and not waited for, so an instance still shutting down could write its `state` directory after the test's private TMPDIR check, which failed the whole shard. Stopping a child process is now one helper, `stopChild` (`src/lib/stop-child.ts`): SIGTERM, SIGKILL after a grace period, resolved once the process has exited. The throwaway instance and `ticket:capture`'s processes both stop through it, and `ticket:capture` now waits for a killed process to be gone before it cleans up.

## 0.342.2

### Patch Changes

- c1221b5: A browser that is already paired with the board is no longer stuck on the pairing page. iPad Chrome left the board's `SameSite=Strict` session cookie off its page loads but sent it with the Pair button's request, so the board showed the pairing page and then answered every code with `no route POST /pair`. The cookie is now `SameSite=Lax`, so a page load carries it, and a Pair from a browser that is already paired is answered as paired, without spending the code, so the page reloads onto the board.

## 0.342.1

### Patch Changes

- 129caf9: A new-ticket writer run may create up to 25 tickets, up from 10, so an epic with up to 24 children fits in one run. The hook still refuses any creation past the cap, and the New ticket dialog shows the new number.

## 0.342.0

### Minor Changes

- 6db0b19: A check that holds a ticket's pull request as red on main / not this run's, with no owner named by a `Blocked-by:` line or the check's refusal, now gets one fix ticket for each repository and check (A11-428). The board's dependency sweep asks the ticket writer for it, with the check's error lines quoted as data, and queues the one ticket the run made on the saved choice. A run that made no ticket is asked again later. Every held pull request's card names the fix ("… is red on main / not this run's; owned by A11-600"). When the fix's pull request merges, the board brings each held pull request up to date with main, so its checks run again with the fix in them. This works in repositories that run no CI on main. The new host setting `tickets.fixRedMain` (default true) turns this off and keeps the hold as it was.

## 0.341.0

### Minor Changes

- ea78b6f: The board UI works on a tablet and a phone (A11-427). At 1024px and below the sidebar gives way to a sticky top bar: the mark, the tabs Tickets / Runs / Settings, the notification bell, the instance chip and the search icon. At 640px and below the tabs are a bottom tab bar with the number of runs running on Runs, and the tab bar steps aside while a sheet or a dialog is open. Tickets offers its projects and goals as a Project and a Goal chip that open one dialog (a bottom sheet on a phone), Runs keeps its status filter as a strip of pills under the bar, and Settings its sections. Every control takes a 44px tap, a text field is 16px on a phone, rows become cards, New ticket, Review changes, the plugin confirms and Run options become sheets, and no page scrolls sideways. A desktop wider than 1024px is unchanged.

## 0.340.0

### Minor Changes

- 3ce9297: The board UI has a "Search tickets" palette (A11-387). On an instance whose tracker can search, ⌘K / Ctrl+K on any page, or the new button at the top of the sidebar, searches every open ticket, whoever holds it and whatever its project. The palette also matches runs in the queue by key and title. Open ticket goes to Tickets with the ticket ticked and ready to queue, and a banner there leads back to the project and Assignee scope you came from. View run goes to the run's page. The palette lists the 3 tickets you opened from it most recently. Nothing changes on an instance whose tracker cannot search.

## 0.339.0

### Minor Changes

- c2b8a03: The New ticket dialog offers "After writing: Keep in backlog / Queue them" (A11-420). With "Queue them", `POST /api/writer` takes `after: "queue"` (any value other than `"backlog"` or `"queue"` is refused with a sentence naming both) and stamps the run with `queueAfter: { model, effort, plan: true }`, taken from the saved choice's `model` and `effort` at request time. When the run ends cleanly, the pool queues its tickets in the order the run made them, through a new server callback (`queueWritten`) that runs the same `refuseTaken` and `queueTickets` as `POST /api/queue`, and records `afterWriting` on the run: `{ queued: n }`, or `{ notQueued: "Written, but not queued: <why>. They are in the backlog." }`. A request stopped while its tickets are being read queues none: the run is asked again just before the add. It is all or nothing: a run that does not end cleanly, or files a ticket that cannot be read back, queues none. The dialog shows a Queue pill and "Write and queue", the run card adds "Queues them when done", and the Done notification marks each ticket the queue holds "Queued" and says they were queued only once the live queue holds them all, or shows the amber note with a "Queue them" button that queues the rest through `POST /api/queue`. A run queued before this change has no `queueAfter`, and its tickets stay in the backlog.

## 0.338.3

### Patch Changes

- 494a520: The Copilot coding agent (`app/copilot-swe-agent`) is a declared identity, so the tickets' reviewer reviews its pull requests like a worker's. It refused them as outside the org, and the member who assigned Copilot the work may not approve them on GitHub, so they could never merge (a11ign/agent-org#2023). A fork is still read as a stranger's.

## 0.338.2

### Patch Changes

- df4e8bc: The `gh` wrapper's pacing clock reads milliseconds on a uutils `date` (Ubuntu 26.04's, this host's and CI's `ubuntu-latest` since 2026-11-08). `pace_ms` read `date +%s%3N`, but uutils ignores the `3` and prints the nanoseconds without their leading zeros, so on this host a start was a 19-digit nanosecond count, and the per-minute pacing window of 60000 "milliseconds" was 60 microseconds: calls were never paced. The same zero-dropping makes a start in the first 100 ms of a second 10 to 1000 times too small, which puts the starts of ten different seconds in one 1000 ms window; that is the likely reason `src/gh-secondary-burst.test.ts` (b) read 5 or 6 admissions on unrelated pull requests since 2026-11-08 (A11-424). The clock is now `date +%s%N` cut to milliseconds, which is nine zero-padded digits on both GNU and uutils `date`; a `date` that prints anything else falls back to whole seconds, as before.
  
  A `starts` file an earlier wrapper wrote in nanoseconds (this host's hold some) is read as no starts at all: a start more than one window ahead of now is dropped from the window, so it cannot stay in the file for good, count against the bound, or make a call sleep for years under `starts.lock`.

## 0.338.1

### Patch Changes

- 18cdbc0: The board's "Linear failures" figure counts a call once, however many times the Linear client tries it (A11-345). Before, every attempt was counted, so one call that failed all four attempts while the host had no network (2026-11-08 00:17Z: 174 attempts, 4 failed, 2.3%) read as four failures and breached the 1% the reliability watch holds, and reopened the ticket for a host outage that one call out of 171 had met. Now the first attempt of a call is counted (failed if it failed, so a failure a retry covers still shows) and the retries go through a new tracker dep, `retryFetch`, which counts nothing but still tells the ledger whether the attempt got through, so a retry that is answered still reads as the network being up again (`networkUpSince`). Doctor's own count in `linear-calls.json` still counts every attempt (`src/plugins/loader.ts`, `src/ticket-mode/call-outcomes.ts`, `plugins/linear/linear.ts`).

## 0.338.0

### Minor Changes

- c607e69: The board no longer ends its handling of an approved, armed pull request that sits BLOCKED behind a cancelled required check after one rerun (A11-403). Before it reruns, it asks the code host whether a run of that workflow at the head has not completed (`runsInProgress`, code host contract 4.1, optional; the GitHub plugin lists the runs at the head), and waits for the next watch if one has, because a rerun joins the workflow's concurrency group and cancels a healthy sibling run. It reruns one run for each watch and takes at most two reruns for a head (three cancelled runs). At the third, it logs one `cancelled-rerun` event with `stopped`, and the run's card says "cancelled 3 times, the board has stopped rerunning it; a new push or a rerun clears it". Step 1 of 3: the second `ci` run itself is removed by steps 2 and 3.

## 0.337.6

### Patch Changes

- e51b9d6: The `pool-org-repos` test waits for a wrong-repo's clone and for the run it starts again, not for a fixed number of turns of the event loop, so a loaded runner no longer turns `suite` red on a run it read before the move finished (A11-401).

## 0.337.5

### Patch Changes

- b3400c9: A ticket the board reopened and that is completed again with no fix merged on its run log is no longer left unwatched for ever: after 30 minutes without a recorded merge its close is taken for the fix, and its window begins once a release after the close is installed (A11-345).

## 0.337.4

### Patch Changes

- 4193858: A ticket the board watches from its own table of closed tickets (A11-282, A11-345) and has reopened is watched again only from a release installed after its next fix merged, not from the second it is closed again, so the hour of failures before the fix is no reading of it and does not reopen it a second time (A11-345).

## 0.337.3

### Patch Changes

- ea07dbb: A run that crashed only on transient network errors (A11-345's `fetch failed`) is started again once the board's own calls to Linear and GitHub succeed after the retry cap, which ended it for good: A11-231 stayed crashed for two days after the 10-28 outage and held A11-232 behind it (A11-399). The board waits 10 min, 30 min, then 2 h after each crash past the cap, and restarts a run at most 3 times in any 24 h. A run that crashed for any other reason is not restarted. A crashed run that queued tickets wait on says so on its card ("A11-232 waits on A11-231, which crashed", and what the board does next), and the waiting ticket reads "Waits on A11-231, which crashed" in place of a plain queued wait.

## 0.337.2

### Patch Changes

- 078247a: The board thread no longer holds its loop for the herdr calls and the reads it made every pass, which the board's figure "synchronous holds an hour" counted: the pane read of an idle run, the run-directory sweep's listing, the read of herdr's start from the service manager, the start dialog and safety-prompt reads, the prompts to a worker, the closes of a parked run and of a run stopped for an update, a CI budget or a ticket wait, the instance's start, the clones' origins and the organisation's repositories. The journal now names every hold the figure counts (a line for a synchronous call of 100 ms or more, not 250), `board-thread-sync-guard.test.ts` lists the synchronous calls that stay with their loop and a rate, and `scripts/loop-load.ts` fails on any hold of the board thread under a slow `gh` and `herdr`.

## 0.337.1

### Patch Changes

- db0fd15: The board asks the arm bot to arm a pull request again after a merge-queue removal the change did not cause when only the board's reviewer approved its head. The merge queue's reading of "approved at this head" counts the reviewer's verdict (`verdictAtHead`) beside `approvedAtHead`, which still leaves the reviewer out, so the reviewer's comments and reviews are still not read as feedback for the worker, and `pullAnswer` still reads "Approved" only for a person. A newest verdict that asks for changes, the reviewer's included, and GitHub's review decision still refuse it. a11ign/agent-org#2006 and #2008 were approved only by the reviewer, removed from the queue, and never armed again (A11-397).

## 0.337.0

### Minor Changes

- e6bcbe2: The code host's event operations answer a promise, and the board awaits each one where it called it (A11-395, step 2 of 2; code host contract 4.0). `readQueueFailure`, `holdFromQueue`, `readDefaultBranchRed`, `readMergeFlow`, `readClosedWork`, `pullsNaming`, `sweepRetargets`, `stackMergeFactsOf`, `requestStackMerge`, `readCiRun`, `readCheckLog`, `rerunFailedChecks`, `rerunRuns`, `updateBranch`, `closePull` and `commentOnPull` ran `gh` on the board's thread and held its loop for as long as it took; the GitHub plugin now runs them through `deps.execAsync`. An operation that threw rejects with the same first line, `sweepRetargetsAsync` (2.2) is folded into `sweepRetargets`, and `armMerge` stays synchronous because nothing on the board's loop calls it. A code host plugin of major 3 is refused (`READ_MAJORS`), and the pool's `respond` answers a promise that the server awaits, so a refusal still reaches the request.

## 0.336.1

### Patch Changes

- 2ac9a78: The board thread no longer holds its loop for three of the prompts it sends a worker's pane (315 ms a call, `herdr agent prompt`): the CI-budget warning, the notice of a pull request the run waits on that has trouble, and the wake that says push access is fine. They go through `sendToAgentAsync` (`ctx.herdrCall`), so the board's figure "synchronous holds an hour" no longer counts them. A run that is stopped while herdr answers is not ended `needs-human` by the waited-pulls watch afterwards, nor logged a push check by the lost-push wake.

## 0.336.0

### Minor Changes

- b7d3098: A queued ticket that overlaps a run in its repository starts at once, stacked on that run's branch, and no longer runs beside it off `main` (A11-374). What a ticket with no plan claims is, in order: the files of its open pull requests, the paths its ticket's `## Region` names, else its whole repository, so a ticket queued without a plan is no longer treated as overlapping nothing; a run at work with no files known holds its whole repository. The run it overlaps must have an open pull request or a pushed branch to build on (the board reads the branch of a run at work beside the pass); until then the ticket waits, saying "Waits for <KEY> to push its branch". A ticket that overlaps two open stacks stacks on the one most recently updated, and its brief names the other's branch. The card says why it is stacked ("overlaps `<file>`", or "same repository, files not known"), and A11-248's restack, the arm bot's stack merge and A11-370's CI, notes and start priority apply to it as to a blocker. A conflict round no longer counts toward the board's round cap: only rounds that answer a review do. A conflict round counts toward it only when the pull request's base has not moved since its last conflict round, which is the worker's own failure to resolve it. Every conflict round's reason starts "Conflict <n> on #<pr>:", and from the 4th conflict on one pull request its feedback names the pull requests it keeps colliding with. `ticket:serve` and its pool are the only consumers; the queue file gains `regionPaths`, `overlapStack`, `pushed`, `conflictRounds` and `conflictBase`.

## 0.335.1

### Patch Changes

- 7d0ff20: The board thread no longer holds its loop for the `herdr` calls a run's start and end make. The close of an ended run's workspace (250 ms to 1 s, its result dropped at every call site) and a start's pane, agent listing and close on failure go through an asynchronous call that carries herdr's own refusal (`ctx.herdrCall`, over `herdrRunAsync`), so the board's figure "synchronous holds an hour" no longer counts them. The pass's fill and every start wait for the closes that are out, so a run queued again never opens a workspace beside the one it replaces and a listing never reads a workspace that is closing, and an instance that ends waits for them for up to five seconds.

## 0.335.0

### Minor Changes

- 65ab004: Starting a reviewer no longer holds the board's loop (A11-379). A start held it about nine times, about 10 s in all, because the reviewer port's `herdr`, `git`, install, token mint and claim calls were synchronous spawns on the board's thread. Reviewer contract 2.0: `start`, `live`, `settled`, `close`, `retire`, `listedPulls`, `repostVerdict`, `reprompt` and `unblock` answer a promise (`verdictFileOf` reads files only and stays synchronous). Code host contract 3.0: `readReviewClaims` and `writeReviewClaim` answer a promise, run through `deps.execAsync`, and the claim protocol (`claimHead`) awaits them. The atomic reviewer makes no synchronous spawn: `herdr` runs through an async runner, the checkout, install, token mint, verdict door and Codex trust lookup through `execAsync`. The port stays in the board's process, so the claims it has seen from other instances are kept. A start, a close or a retire in flight holds its seat: a second call for it is refused (or answers busy, for a close) until the first settles, and the git work against one clone is done one call after another. A reviewer plugin of major 1 and a code host of major 2 are refused.

## 0.334.2

### Patch Changes

- b6ab431: The worker, review-round and planner briefs now quote one scope rule (`brief-scope.ts`). A ticket's outcome beats its out-of-scope list: a run that finds the list in the way of the outcome treats that code as in scope. A problem found on the path of the change is fixed in the same pull request when it is in the same package, or named under `## Found on the path` in the body, never only as a decision made without a person. A cost moved to another step of the journey, such as from page load to the first click, does not meet the outcome. A ticket about speed or load traces the requests from opening the view through its first interaction before anything changes. A live check counts only if it could have failed on the base, and data that cannot show the behaviour is added or stubbed, or the behaviour is reported unchecked.

## 0.334.1

### Patch Changes

- cd1b453: A merged pull request's `Partial:` line that only describes the run's own pull requests no longer keeps a finished ticket at Needs you. When its words say the ticket completes when the pull requests have merged (`The ticket completes when both have merged.`), name no step before the last, and every pull request they name is recorded merged, the board reads the body as `Closes`. The pull count used to read a run's declaration is every pull request the run has (the outcome's, the hook's record, and the others the tracker links that are merged or open, less earlier plan steps'), and the declaration waits until none of them is open. A11-370 and A11-254 showed it.

## 0.334.0

### Minor Changes

- 1ee72f6: Finished new-ticket requests move off the Tickets page into a notification centre behind a bell in the sidebar's head, on every page (A11-383). The panel lists each Done and Failed request with the tickets it filed or why it failed, filters them (All, Succeeded, Failed), and clears them one at a time or all at once. A request that finishes while the page is open opens the panel, marked New, without taking the focus. Requests still under way keep their card on Tickets, which no longer has a Dismiss button. The board polls its requests once for every page, and `POST /api/writer/dismiss-finished` clears every finished request in one write.

## 0.333.1

### Patch Changes

- 9744247: Doctor's `merge flow` row reads GitHub, and the remotes of the host's clones, without holding the instance's loop still (A11-395, step 1 of 2). The GitHub plugin gains an async form of each operation the board makes on an event (`readQueueFailureAsync`, `holdPullRequestAsync`, `releasePullRequestAsync`, `readDefaultBranchRedAsync`, `readOrganisationFlowsAsync`, `readRepositoryFlowsAsync`, `readClosedWorkAsync`, `pullsNamingAsync`, `stackMergeFactsOfAsync`, `requestStackMergeAsync`, `readCiRunAsync`, `readCheckLogAsync`, `rerunFailedChecksAsync`, `rerunRunsAsync`, `updateBranchAsync`, `closePullAsync` and `commentOnPullAsync`), each making the same `gh` calls in the same order as its synchronous form. The code host does not hand them out yet, so the board is unchanged; the contract major that does is step 2.

## 0.333.0

### Minor Changes

- 0025dec: The board thread no longer holds its own loop for the calls its tick and sweeps make to herdr, GitHub and a child process, which delayed every write (Queue, Stop, Approve…) and `GET /api/session-asks`, and which the board's reliability figure "synchronous holds an hour" counts. The `gh` wrapper's start-up check runs in a child process the instance waits for without holding its loop; the tick lists herdr's workspaces and agents (`readAgentsAsync`) through the asynchronous herdr the starts already used; the clone sweep lists the organisation through the code host's new `repositories.readRepositoriesAsync`; and the sweep of the stacked pull requests' bases asks its new `sweepRetargetsAsync`, five `gh` reads for each pull request, which had held the loop a second at a time. Code host contract 2.2 adds those two operations, OPTIONAL: a code host without them is read through the synchronous ones, as before, and the GitHub plugin gives both. `/api/health`'s `blocking` list now names the code that asked for a herdr call and not `herdr-agents.ts`. `scripts/loop-load.ts` is repaired: it reached the real Linear with its placeholder key, since the tracker's transport (`freshFetch`, A11-359) never went through the offline `fetch` the script preloaded, and so timed the internet, 300 ms a tracker read, against its 200 ms bound; its network is now refused from the machine itself at once, and what holds the board thread there is the one synchronous call a quiet tick still makes (`systemctl --user show`, which reads herdr's start).

## 0.332.1

### Patch Changes

- 6c6fae6: The steps of a reviewer's start and end that spawn a program have async forms (`src/wake/reviewer-start-async.ts`, `herdrRunAsync` and `readAgentsAsync` in `src/herdr-agents.ts`), so the board's loop can go on while a reviewer starts (A11-379, step 1 of 2). Nothing calls them yet: the reviewer port still starts a reviewer as it did, and row mode's synchronous forms answer as before.

## 0.332.0

### Minor Changes

- dfeca4b: The Tickets page has a project picker and searches the whole workspace (A11-378). The sidebar's Projects now list every open project the tracker has, after "My tickets, all projects". Picking a project reads only that project's open tickets, a page at a time, and the Assignee row then filters within it. The page opens on the project this browser picked last, or on your own tickets on a first visit. Choosing Anyone no longer pages through every open ticket in the workspace. The search box also asks the tracker for open tickets that match by key or by words, whoever holds them and whatever their project. Any it finds outside the list are shown below it, can be opened, and can be queued. Tracker contract 1.9 adds the optional `projects`, `projectPage` and `search`, and Linear implements all three.

## 0.331.5

### Patch Changes

- 39d307e: A ticket's comments reach its planner and its worker. The briefs carried the ticket's title and description only, so a worker whose ticket had a later comment naming the real cause, and saying it superseded the description, re-raised the theory the comment had ruled out. The tracker contract is 1.8: the optional `readComments(key)` gives every comment with its author and time, and the Linear plugin reads them a page at a time, at most ten pages, leaving out the board's claim records. The planning, batch planning and work briefs carry every comment a person wrote, oldest first, with its author and date, say that a later comment can correct or supersede the description, and ask the plan (`## Comments acted on`) or the pull request body (`Comments acted on`) to name the comments acted on and those set aside. The board's own completion, After-merge, closed-work, put-back and wait-cycle comments are left out. A thread past 30 comments or 60,000 characters keeps its newest, and says how many earlier ones it left out, from when to when, and where to read them; a comment past 6,000 characters is cut with the cut said. A tracker that refuses the read, or has no `readComments`, is said in the brief, and the run still starts.
- f95479e: The board's clone sweep reuses the organisation's repository list for 15 minutes instead of running `gh repo list` on every pass (A11-377). Each pass held the board's loop for about 1.5 s. On v0.331.4 that was every held-loop line, 6 in 20 minutes, at `repositories.ts:55`. A plan or a worker that names a repository still reads the list fresh.

## 0.331.4

### Patch Changes

- 77e70e6: The After-merge sweep reads this host's doctor from a child process (A11-377). The doctor's checks spawn synchronously: they mint each App role's token, run `claude mcp list` and ask pnpm its version. On the board's thread they held its loop for seconds on each read. On agents-ts that was `wrapper.ts:136`, `doctor.ts:431`, `doctor.ts:436`, `doctor.ts:1125` and `linear/checks.ts:52`, 367 of 683 held-loop lines in three hours. The child takes about 7 s, and the board's loop runs on meanwhile.

## 0.331.3

### Patch Changes

- 56f35d6: The watchdog asks `/api/health` with the board's key, and never restarts an instance that answers 401 or 403 (A11-377). Before, it sent no key, so the route refused it, and the watchdog counted the refusal as no answer. From 14:22 on 2026-10-28 it restarted the board every four minutes, 64 times. Each restart re-ran the start-up checks and the doctor, which was most of the "held the loop" lines. The held-loop line now also names the caller of a code-host `gh`, not `call-counter.ts`.

## 0.331.2

### Patch Changes

- 1803ee7: The doctor hands the plugins a real asynchronous `execAsync` (A11-376). Before, it wrapped the synchronous `exec` in a promise, so each `gh` a plugin's health check ran from the board's thread held the board's loop for about half a second. On v0.331.0 that was 84 of 144 held-loop lines in 24 minutes.

## 0.331.1

### Patch Changes

- dc67a64: A ticket labelled `board-reliability` names one figure of `GET /api/health` and a threshold in a `Figure:` line of its `## Done-when` (`synchronous holds under 10 an hour`, `Linear failures under 1%`, `loop lag p99 under 100 ms`, each optionally `, for 7d`). The board watches the figure from the release that carries the fix, for the ticket's window, and when a reading reaches the threshold it reopens the ticket once with the readings and queues it on the saved default model and effort. A11-282 and A11-345 are held to figures of their own, `doctor` lists each open reliability ticket with its current figure, and a ticket labelled `board-reliability` with no `Figure:` line is a doctor warning (A11-366).

## 0.331.0

### Minor Changes

- 333ee60: The GitHub plugin reads each repository's open pull requests once per sweep, in one GraphQL query that every reader shares, and `/api/health` serves how many calls it makes (A11-365). Before, `reviews.ts` ran 35 `gh pr view` a minute and `open-pulls.ts` 12 `gh pr list` a minute on 2026-10-27, a call for each pull request for each reader, each holding the board's thread for about a second. Now the reviewer's state, the board's feedback, the replies, the open list, the dependency bot's pull requests, and a merged pull request's findings all read one snapshot per repository, kept for 30 seconds, dropped by every write the plugin makes to the repository; a pull request that is not open is read by its number once and remembered. A repository that cannot be read is not asked again for 10 seconds and its pull requests are never read one by one instead. Which checks a base requires now comes from the base's rulesets and branch protection in the same query. The asynchronous REST reads that repeat (the runs of a branch and their jobs, a merged pull request's diff) are sent with their ETag, so a 304 costs the rate limit nothing. Every `gh` the plugin starts is counted by kind, per minute and per sweep, logged, and served as `githubCalls` on `/api/health`. The code host contract is 2.1: `readCallCounts` and `refreshPull`, both optional; a caller that writes down what it read to compare it later (the head and description a stand-off round is given, the heads a Decisions round is given, the heads and files a run ends with, a round's replies) reads afresh first. A test holds `plugins/github/` to no pull request read outside the snapshot but the four operations the contract keeps synchronous (A11-356); row mode's `rows/` is held to a ratchet.

## 0.330.1

### Patch Changes

- 52d892d: A live read never gates a start (A11-364, on A11-359's bounded reads and A11-363's fill figures). `fill()` no longer awaits any read of the tracker, the code host or a remote: the pool makes the reads of blockers, stacked heads and plan paths beside the pass (`pool-start-reads.ts`), each given `ctx.readMs` (now 20 s), and `fill` decides from what they last recorded. Every blockers read is stamped (`blockersReadAt`), and blockers older than 30 minutes are read again before a start that depends on them; a ticket whose read has not been made or has failed is held alone, with "blockers unread: <error>, retrying at <time>" (or the plan's reason) on the board, takes no slot, and is asked again 25 s after the read started. A read that ends wakes the pool, as does a plan attach that queues the ticket again. The runs a pass held, and why, are in `fill.held` of `GET /api/health`.

## 0.330.0

### Minor Changes

- 9c32b25: The board restarts itself when it stalls, and shows why. `GET /api/health` serves rolling figures: event-loop lag p50 and p99 over a minute and an hour, synchronous holds an hour, Linear and GitHub call failures per 100, the time since a run started, the startable queued runs and free slots, and the time since a `fill()` pass completed with the reason the latest one returned early. The new `watchdog` service (`agent-org ticket:watchdog`, every minute, outside the board's loop; `agent-org update` registers it) restarts the instance when startable runs and free slots have seen no start for 10 minutes, when no `fill()` pass has completed for 5 minutes, or when `/api/health` does not answer within 30 s. It logs and counts each restart (`tickets/watchdog.json`), waits while a run is still starting, and leaves a stopped instance alone; more than 2 restarts in an hour make the board ask for one defect ticket for the hour. A stopping instance starts nothing more and waits up to 15 s for runs whose agents are not open yet, so a restart keeps running runs running. Doctor and the board's sidebar show the figures and flag a loop p99 over 100 ms, call failures over 1%, and any watchdog restart in the last day (A11-363).

## 0.329.0

### Minor Changes

- 61b03bf: A pull request stacked on another branch has checks, a review and a card that says what it waits on (A11-370). `ci.yml` ran only on pull requests to `main`, so agent-org#1984, stacked on #1982, got no checks, its reviewer (which starts on green checks) never started, and nothing on the board said why: the `pull_request` trigger now has no base filter, and `main` stays behind the merge queue's `merge_group` run. The runs page says `waits on #<base> (<state of the base>)` on a stacked member and `#<n> (<ticket>) is stacked on it` on the base (`board-view/stack-wait.ts`), and a queued run that has a pull request stacked on it starts before the other queued runs of its model (`nextStarts`).

## 0.328.3

### Patch Changes

- 6720c19: A run whose worker wrote `working` and waits on a pull request that is blocked now hears of it at once. While its agent is idle on a `working` note, the pull requests it waits on (`waitingOn` a pull request) and the ones it opened are read like a run's own: a review asking for changes at the head, a red required check or a conflict is told to the worker in one prompt, once for each head, and not at the wait's `until` (`pool-wait-pulls.ts`, `wait-on/wait-pulls.ts`). A pull request a run opens is recorded by the PostToolUse hook (`opened-record.ts`) and kept on the run (`Entry.opened`), so one opened in another repository is among the run's pull requests whatever its outcome lists. A changes-requested review that stands for an hour with the worker idle ends the run `needs-human`, naming the pull request and whether the worker was told, so it reads Needs you. On a machine with `tickets.drafts: false` the hook lets a worker open a ready pull request in a round that answers feedback too, and mark its own pull requests ready (`gh pr ready` with no argument, or with the URL of one it opened).

## 0.328.2

### Patch Changes

- 0c30539: A pull request the merge queue removes for a test that passes on rerun is no longer left out of the queue until a push that never comes (agent-org#1983, A11-371). The first removal for a job the code failed reruns the failed jobs of the `merge_group` run behind it and asks no worker; the card says "ejected from the merge queue: <job>, retrying". When the rerun passes, the failing test is written to the flake log (A11-300) and the arm bot is asked to arm the pull request again, once for the head. When the rerun fails again, has not concluded after 30 minutes, or the pull request is removed again at the same head, the failure goes to the run as a round that quotes the failing test, and the card says "sent to the run". Nothing is rerun when the code host cannot read a run's conclusion, the pull request would not be armed after a pass (not approved at its head, in conflict, held, or its re-arms spent), or the host refuses the rerun: the round starts as before.

## 0.328.1

### Patch Changes

- 4c34f0f: The board no longer loses Linear within an hour of a restart (A11-359; A11-345's one retry on `Connection: close` did not hold, and while Linear was lost no queued run started). Every call to Linear, a query, a mutation, a plan download or an upload, now opens a connection of its own and closes it after (`src/fresh-fetch.ts`), so a keep-alive socket that Linear closed while the loop was busy can never be reused and reset. A call that fails to reach Linear, runs past 10 s, or is answered 429 or 5xx is tried again on a new connection after 200 ms, 800 ms and 2 s, up to three times. `fill()` no longer gives up in silence: each read it makes (blockers, the heads of stacked blockers, plan paths, the host's preflight) has a time of its own (`readMs`, a minute), a ticket whose read fails or times out is held with its reason on its card (`blockersFailure`, `pathsFailure`) while the other queued runs start, a failed project read keeps the repository a run last had, a failed refresh keeps the blockers each run last had, and a pass that starts nothing says why in the log, once for each reason. The board logs a line with its failure rate for every failed call, and `agent-org doctor` has a `linear calls` row that fails when more than 1 call in 100 failed over the last hour.

## 0.328.0

### Minor Changes

- 3dc4e5a: The board no longer holds its own loop while it reads GitHub (A11-356, code host contract 2.0). In ten minutes on 2026-10-27 the GitHub plugin's synchronous `gh` held the board thread 755 times for about a second each (`reviews.ts:18` alone 35 times a minute), so every card showed state minutes old, queue writes landed long after the call and the tracker's pooled sockets went stale. The code host's reads that the sweeps make on every pass (`readOwnLogin`, `readPullFeedback`, `readReviewState`, `readReplies`, `readPullState`, `openPullUrlsOf`, `readBranchCi`, `openDependencyPulls`, `readMergedFindings`) now answer a promise and run `gh` through `deps.execAsync`; the pool's sweeps (`watchFeedback`, `reviewNewHeads`, `startGreenReviewers`, `releaseReviewers`, `retargetStacked`) wait on them, a few reads at a time, and each sweep runs one at a time. The GitHub plugin reads a repository's open pull requests with one `gh pr list` that every pull request of it and every caller shares for ten seconds, where each caller read each pull request with its own `gh pr view`; doctor's stacking rows ask through `execAsync` too. `plugins/github/sync-gh-guard.test.ts` refuses a synchronous spawn under `plugins/`, requires those reads to reach `deps.execAsync` and never `deps.exec`, and names every operation that still runs `gh` synchronously (the writes and the reads done on an event), with why. A code host plugin of major 1 is refused; `peekReviewState` (optional) gives the reviewer plugin, whose start is synchronous, the state the sweep has just read. ADR 0015.

## 0.327.2

### Patch Changes

- 27c40ec: The board finds a Linear ticket by its key whether or not Linear has archived it: an After-merge comment for a closed ticket (A11-209 and four others) was refused as "Linear has no ticket", because Linear leaves archived tickets out of a lookup unless it asks for them. A lookup that still matches nothing now names its filter (team key, number, archived tickets included). The sweeps that list open pull requests per clone (reviewers and dependency updates) resolve a clone to its repository from the declaration or the clone's git remote and no longer make a repository name from the clone's key, so the clone of `a11ign/.github` listed under the key `github` is swept as `a11ign/.github` and `a11ign/github`, which is no repository, is not asked for. `agent-org doctor` fails a `clones` entry that names no real repository.

## 0.327.1

### Patch Changes

- 2270bec: The After-merge verifier no longer files a ticket for a check that was not ready or could not run. A check about a delay after release ("7 days after release", "over 7 days", or an `agent` check's plan `Window:`) is scheduled for its change's installation plus that window, shown as "due <date>" on its ticket's Run detail, and given to no verifier run before then; a check an earlier release closed failed for want of its week is opened again and scheduled. A verifier run that cannot run a check on this host ends `cannot-run-here`, naming what it lacks: the check stays open and the board files one ticket for each missing capability, not one for each check. A new-ticket run whose filed ticket cannot be read back from the tracker is read again with backoff, and if it still cannot be read its card reads Done naming the key the writer reported, not Failed (A11-361).

## 0.327.0

### Minor Changes

- ee34aef: The board plans from the organisation's repositories and clones one on demand (A11-355). A ticket was planned only into a repository the host had cloned, and the host file's `clones` was kept by hand, so work in a new repository (A11-351's, in `corpus-backups`) fell back to the ticket's project, ended `wrong-repo` at `ticket:worktree`, and asked the chairman; neither Retry nor an answer could resume it. Now the organisation (the owner of the machine's clones' remotes) is listed live, archived repositories left out, as the account the board acts as. A planner's brief offers the repositories with no clone beside the clones, and a plan that names one has it cloned, beside the others over https with the host's git credentials, and recorded in the host file's `clones`. A run that ends `wrong-repo` naming a repository of the organisation is moved there, cloned first if it must be, and queued again with no person asked, at most twice; a `wrong-repo` naming anything outside the organisation still reads Needs you. Retry works on a `wrong-repo` run (it closes the parked workspace, and queues the run in the organisation repository it named), and a run it cannot retry answers 409 with the reason, where it answered 200 over an unchanged run. The board's feedback sweep clones every live organisation repository with no clone, and doctor lists them (`organisation clones`, a warning).

## 0.326.0

### Minor Changes

- 3505aa5: `agent-org update` now ends every run by installing what the installed release ships to the agents host, from `<tool>/current` and never from a checkout (A11-354): the units, the launcher, the workers README, the `gh` and seat wrappers, the reviewers' door and the row-review skill. A release's changed unit (A11-348's `tmp-prune` pair sat on the host at its 2026-10-17 copy because `host:install` is refused in a ticket run and nothing else ran it) is on the host within one update cycle. It writes only what differs, restarts a changed timer that is running, starts a unit that was not installed before, and leaves to the person a timer that is installed and `disabled`, an orphan unit, and what needs root or a person's dotfile. A file it replaces is kept beside the new copy as `<file>.bak-<stamp>` (once per distinct content) and the changed lines go to the update's log; `host:install` keeps replaced files the same way. `host:check` no longer reports `host-install-pending` for host.json's `tool` checkout on a host that runs the installed tool, since nothing moves that checkout.

## 0.325.6

### Patch Changes

- abf9649: A finished run the board watches whose pull request has sat changes requested at its head for more than 30 minutes with no push now gets its feedback round from the board itself, as Respond to review would start it, and no longer waits on a person (`stale-block.ts`, `pool-watch.ts`). The stale-block note on the card appears only when the board cannot start a round, and says why: a draft waits for Approve, a run that ended another way for Respond to review, a stand-off whose routes have ended for a person.

## 0.325.5

### Patch Changes

- 0856ac4: Doctor's `merge flow` row reads every repository of each organisation that owns a clone of the host, not only the repositories the clones name, so a new repository fails it until it is set up (A11-274, step 4 of 4). A repository's arm flow now also needs an active ruleset with a merge queue that requires `gate`, as A11-237 set it up: auto-merge and `auto-arm.yml` arm nothing without the queue. An archived repository is passed over, a private repository still passes with the merge bot (A11-291), and a cloned repository the listing does not hold is read by name. An organisation whose listing fails fails the row. `node plugins/github/merge-flow-command.ts --owner a11ign` prints the row from a checkout and exits 1 while any repository lacks the flow. The board says each change of a failing plugin row once on its log (`ticket:serve: plugin github: merge flow fails: …`), as it runs the checks behind Settings → Plugins, and once when it passes again; what it said is kept in `<stateDir>/plugin-rows-said.json`, so a restart does not repeat it.

## 0.325.4

### Patch Changes

- 50cc2d3: `a11ign-tmp-prune.timer` now also removes the entries of `/tmp` that the agent user owns and that nothing has written for 24 hours, whatever they are called (A11-348). Until now the janitor removed only named families (test fixtures; review leftovers and scratchpads wait for an announced cycle), so the workers' own logs, body files and `a11-<n>-*` scratch directories were "unrecognised" and stayed, and the board asked a person once `/tmp` held over 1,000 entries. The new `aged` family is every direct child of `/tmp` that no other family owns, except a `claude-<uid>` scratchpad root; it is walked only by a run that names it (`--timer`); an entry is removed only when the agent's uid owns it, the newest write in its top two levels is over 24 hours old, and no running process holds it open, stands in it, names it in its argv or environment, or runs it as its executable, or has a unix socket bound inside it (the last read from `/proc/net/unix`, since a listening socket is not a path in any fd list); an entry on another filesystem than `/tmp` (a mount point) is left alone. It runs under the same budget as before (300 removals a minute, a pause after each, a directory renamed to `.prune-tmp-doomed-*` first), plus a 30 s wall-clock bound per run, and entries whose own mtime is inside the window cost one `lstat` and none of the read cap, so a crowd of young entries cannot keep an old one from being reached. The unit's `ExecStart` is now `prune-tmp.ts --apply --timer` (the fixtures, the unfinished trees and the aged entries); `--fixtures-only` still means the fixtures alone, and a run with neither flag still lists and removes the review, scratchpad and fixture families only. The board's "/tmp holds N entries" alert names `a11ign-tmp-prune.timer`, says what it removes and where its count is logged (`journalctl --user -u a11ign-tmp-prune.service`); it still clears when the count is back under 1,000. A symlink directly under `/tmp` is aged by its own time, not its target's. A liveness read that cannot be made now refuses instead of reading as "nothing holds it": an unreadable `/proc/net/unix` makes the whole held set unknown (every entry of every family is refused, like an unlistable `/proc`), and a directory or entry below an old entry that cannot be listed or read makes its age unknown (an entry that was merely removed under the walk still counts for nothing).

## 0.325.3

### Patch Changes

- 0b60637: A ticket the tracker holds In Progress that has no run on the board and holds a queued run back is no longer left for 15 hours (A11-253 held A11-254 and A11-256 that long, with all ten pull requests merged). Each feedback sweep completes it when every pull request it links has merged and one of them closes it, and otherwise queues it on the saved model and effort from `choice.json`, without a plan run; a ticket is queued only when its latest claim names this instance (one moved to In Progress by hand, one whose run was dismissed and one another instance claimed are left to a person), the tracker is asked again just before the board acts, and a refusal is said once and tried again. The stale-wait sentence on the Runs page and in `doctor` now names the action the board takes (`completes it`, `queues it`, or that a person decides) instead of only saying nothing is working on the ticket.

## 0.325.2

### Patch Changes

- fffecaa: A worker's hand-back on lost push access no longer reaches a person unchecked (A11-346). Before the card is raised the board pushes the run's branch itself from the run's checkout, with a dry run and then a real push, tried twice. A push that works is logged on the run (a `push-check` event, drawn on the Timeline), the worker is woken with "access is fine, carry on", and no card is raised; a push that fails twice keeps the card with git's error after the worker's reason and in the log. Every worker brief now says that `permissions.push` reads false under an App installation token and is not evidence, to retry a failed push once, and to quote the full `remote:` lines.

## 0.325.1

### Patch Changes

- 06f2d67: The reviewer is told whether a pull request names its ticket `Refs` or `Closes` (A11-274), worked out from its plan step and the other pull requests of the run that holds it: `Refs` while it finishes a step that is not the plan's last or another of the run's pull requests is still open, `Closes` on the last to merge. Before, the reviewer judged the word by the pull request alone, and approved eight sibling pull requests with `Refs` while it blocked the ninth for the same word. The brief carries the word as `closing` (reviewer contract 1.11, optional); a pull request no run holds, a run's only pull request with no step, and one whose sibling's state cannot be read get none, and are judged as before.

## 0.325.0

### Minor Changes

- 37ee3d7: A machine where people review can publish a run before its review: `tickets.providers.publish.when: "awaiting-review"` (`agent-org plugin config slack when=awaiting-review`). Since A11-179, Publish was offered only for a run Ready to merge, which needs every open pull request approved at its head. Where people review, the post is how a reviewer finds the pull request, so a `reviewed` run sat at "review: none yet" with no Publish. With `awaiting-review`, a run out of draft (`reviewed` or `ready-pr`) can be ticked once every open pull request was read at its head and waits on its review alone, with no required check red or running. A draft, a run not read yet and a published run cannot. The board's tick, the Run detail's Publish button, "publishing off" and `POST /api/publish` all ask one predicate (`publishable`), and `/api/queue` carries `publishWhen`. A published run reads Published and stays watched for feedback. `when` is a setting of the publisher concern, valid under any provider, `none` included, and kept on uninstall, like the reviewer's `required`. It is on the Plugins page's Publisher card and in doctor's publisher row. Absent, it is `ready-to-merge`, so no existing machine changes.

## 0.324.5

### Patch Changes

- ea7ffc9: A pull request whose description is edited to answer the reviewer's block is now looked at again within one sweep, whatever state its run is in (A11-274). Before, the board waited for the run to finish, and counted the edit only when the run's round ended after the block. A run that had stopped without an outcome, or was waiting in its terminal, never got that round, so the fix sat unreviewed. The re-review now waits only while the worker is working. It still counts as one of the run's rounds, and at the cap the run is handed to a person. A parked run that stopped without an outcome is also let go once its pull requests merge, as a `needs-human` one already was, so its next step is queued or its ticket completed.

## 0.324.4

### Patch Changes

- 114ef6d: A run that crashes on a transient network error (`fetch failed`, a reset, a timeout, a DNS failure, an undici socket error or a 5xx) is queued again by the board after a back-off of 30 s, then 2 min, twice at most, and each retry is on the run's log. After the retries are used up, or for a crash with any other reason, the run reads Failed with its reason. A tracker write a run makes as it starts (the move to the working state and the claim) is tried again after a network failure and never crashes the run, the Linear client sends a query that failed with `fetch failed` once more on a connection that is closed after it, and the board's log line for a network error names the code under it (`fetch failed (UND_ERR_SOCKET)`).

## 0.324.3

### Patch Changes

- a02d969: The pull request that adds a private repository's merge bot is read as a merge-bot pull request (A11-344). The board took a repository as a merge-bot repository only when its default branch held `.github/workflows/merge-bot.yml`, so the pull request that adds the bot, whose default branch holds nothing until it merges, still had every check counted: auth-capture-check #20 sat with no reviewer for ten hours behind a red `capture` that was no concern of its own. In a private repository with no required check, the board now waits on `gate` alone when the pull request's head (`refs/pull/<n>/head`) holds the bot, as well as when the default branch does. Other checks are listed and reported to the reviewer as an unrequired red. A red `gate`, a ruleset's required checks, a public repository, and a private repository with the bot on neither the default branch nor the head are read as before. The pull request's first merge stays a person's (A11-291).

## 0.324.2

### Patch Changes

- 6d33c1b: A run that used up the board's three rounds (`MAX_FEEDBACK_ROUNDS`) no longer reads Needs you (A11-343). A round cap is not on the escalation list, so a watched run at its cap goes to the PLANNER, as a stand-off does: a review round that starts as the planner, with the rounds so far, the feedback that reached the cap, the ticket's Decisions and the open blockers. The planner writes `cap-decision.json` and ends `reviewed`: `{ "decision": "round", "reason": "..." }` records a Decision (an amended plan is attached when it wrote one) and the board starts one more round of the worker with it, which counts toward no cap; `{ "decision": "waiting", "ticket": "A11-341", "reason": "..." }` marks the run as waiting on that ticket, which reads "Waiting on A11-341" on the board (status Waiting), holds the run's feedback rounds, and starts a round again on the next tracker sweep after that ticket's pull request merged or the tracker completed or canceled it. Only a `needs-human` outcome that names an item of the escalation list reaches a person. The Stop hook refuses the planner's `reviewed` until `cap-decision.json` is usable. A re-review that finds a watched run at its cap goes the same way. A machine with no planner, and a run the board does not watch (one parked on a question), are handed to a person as before. A round that answers only checks which count toward no cap (a check a line of the ticket's Decisions calls unrelated, or one a rerun for a worker's "not mine" found red again, kept as `redAgain` on the pull request's record from head to head) no longer counts toward the cap.

## 0.324.1

### Patch Changes

- 40bdb01: The board no longer logs a verdict for a pushed head no reviewer saw, and starts the reviewer for it (a11ign/agent-org, A11-340). A head's recorded review (`PullHead.review`) reads `none` for a head with no review at that commit: GitHub's review decision follows the pull request and stays `CHANGES_REQUESTED` after a push, so it had put the earlier commit's request on the new head, logged a `verdict` for it, and raised the "has sat changes requested" Needs-you card against it after 30 minutes. A cancelled run of a check that has another run at the same head is a duplicate and no longer keeps `settledGreenOf` from reading the head as settled, so the reviewer starts for it; a check whose only run was cancelled, or whose other run is running or red, still does not settle.

## 0.324.0

### Minor Changes

- ffb7a6e: The board reruns the cancelled duplicate run of a required check that blocks an approved, armed pull request (A11-342). A push and the edit of the pull request's body each start a `ci` run of one head; a concurrency group cancels one of them, and the cancelled `gate` holds the merge (`mergeStateStatus` BLOCKED) though the other run's `gate` is green, so GitHub never queues the pull request (a11ign/announcement-emulator#32 at `8b3d0ba9`). When a finished run's open pull request is approved at its head, armed, BLOCKED, and the only non-green runs of its required checks there are cancelled ones, the board reruns those runs whole (`gh run rerun <id>`) once for the head, with no worker, and records a `cancelled-rerun` event in the run's log, which the run's Timeline words. The code host contract is 1.28: `PullFeedback.blocked`, `PullFeedback.cancelledRequired` and `rerunRuns`, all optional.

## 0.323.1

### Patch Changes

- 823e111: In a repository whose merge flow is the merge bot (private, holding `.github/workflows/merge-bot.yml`, A11-291) and that has no ruleset, the board takes the bot's condition, `gate`, as the one required check (A11-341). Other checks are read as not required, as in a public repository: they are listed, and passed to the reviewer as an unrequired red, and they never hold a reviewer start or open a worker round (a red `capture` held auth-capture-check #20 for ten hours). A red `gate` reads red as before, and a repository with neither a ruleset nor the merge bot counts every check as before.

## 0.323.0

### Minor Changes

- a8270df: `npm run check:changed` checks a change in one command (A11-307): ESLint with `--cache` on the files changed since the merge base, `tsc --noEmit` over the whole program incrementally, and the tests that cover the change, which are every test file that imports a changed file directly or through the import graph, names its path, or is itself changed. It prints what it ran and why. A change to a shared fixture, `scripts/rstest/*`, the runner's setup files, `package.json`, the lockfile or a config falls back to the whole suite and the whole lint. The lint cache lives in `node_modules/.cache/eslint/<key>`, and the key is a hash of `eslint.config.ts`, the lockfile and the installed version of every ESLint package, so a change to any of them drops it; `npm run lint` uses the same cache, and `npm run typecheck` is incremental (`node_modules/.cache/tsc`). The worker brief and the shipped house notes tell workers to run it while they work and the full `npm test` and `npm run lint` only on a fallback. CI's jobs are unchanged.

## 0.322.0

### Minor Changes

- 646aea1: The org verifies its own After-merge checks, and the person's session is no runner of them (A11-302). A plan's `## After-merge checks` section names each line's runner as `board`, `agent` or `person`; `session` is refused, and so is any field that names the chairman's session, and every After-merge line must be in the section. `person` still needs an item of the escalation list. A `board` check names its source in `Observe:` with a pass condition and a window (`Pass: absent | present`, `Window: 30m | 6h | 7d`): `run-log`, `merge-queue`, `ci-history`, `doctor` and `release-assets` join the four event specs. A week-long check passes when its window closes clean and fails on the first breach, citing the event; the window begins when the ticket's change is in a release installed on the host, and a window the board cannot read or that closes without the event it waited for hands the check to an agent. An `agent` check is run by a verifier run the board starts once the change is installed (a Sonnet writer run in `verify` mode with its own limit that files no ticket), which records passed, failed or superseded with one line of evidence through `POST /api/after-merge/<KEY>/<n>` with `"by": "agent"`; a failure files its follow-up through the ticket writer. The board's After-merge list now shows only the checks that wait on the person; the org's checks are on their ticket's Run detail (`GET /api/queue/<KEY>`'s `afterMergeChecks`), the pool bar counts the open ones older than three days (`afterMergeOrg`), and `GET /api/after-merge/audit` says whether any is left on the retired runner. The checks open on the retired runner are re-read once by a planner pass (a `migrate` writer run) that rewrites each as a `board` or `agent` check, keeps it the person's with an item, or marks it superseded with a reason; any it does not answer goes to an agent. `GET /api/session-asks` no longer lists After-merge checks, a close by `session` or `board` is refused, and the escalation rule every brief quotes says the org verifies its own work.

## 0.321.0

### Minor Changes

- 08e18dd: A ticket-mode worker ends its round at the push and no longer waits on CI (A11-306). Workers held a run open 10 to 25 minutes after pushing, on `gh pr checks --watch` or a `sleep` loop, and runs idled between a green head and its review. The worker brief, every review round's steps and the shipped house notes now say: push, write the outcome file, end, and do not wait on CI or the review. The board wakes the run on a red required check (a failure the infrastructure caused is rerun first) and on review feedback, as it did. The Bash hook refuses `gh pr checks … --watch`, `gh run watch` and a `sleep` over 60 seconds, with a message that the board wakes the run; the Stop hook is as it was. The reviewer for a head with no review now starts within 2 minutes of its required checks going green: a pass of the board that does only that, starting the first review of a green head (`startGreenReviewers`, `REVIEW_START_MS`), runs every minute, where the rest of its watch is every 3, and the board logs how long after the checks were first read green each reviewer started, saying so when that is past 2 minutes. A machine that wrote its own `tickets.brief` notes keeps them; the shipped text changes only where no file exists.

## 0.320.1

### Patch Changes

- 901cf8d: A decision added to a ticket's Decisions while its pull requests are open now reaches the worker. The board starts a review round for a finished run whose ticket gained a Decisions line it was not briefed with, without anyone pressing Respond, and the round counts toward no cap. Every review round's brief, whatever started it, opens with a section "The ticket's Decisions changed": the changed lines and "make the pull requests meet them, or reply quoting why they already do". The Stop hook refuses a `reviewed` that pushed nothing and whose final message does not quote the new lines and say why the pull requests meet them. The "a person merges it" card for a merge flow's first install waits while a ticket has Decisions no round has answered (A11-305).

## 0.320.0

### Minor Changes

- 7c1700e: Doctor and the board accept the merge bot of a private repository (A11-291, the chairman's decision: Private repositories get a merge bot, not a ruleset). GitHub Free offers a private repository no ruleset and no merge queue, so a11ign's private repositories (`plugin`, `auth-capture-check`) merge a pull request with `.github/workflows/merge-bot.yml`, which merges one that is approved at its current head with a green `gate`. The code host contract is 1.27: `MergeFlow.private` and `MergeFlow.mergeBot`, read in the same one query as the rest. A repository has a merge flow when it allows auto-merge and holds the arm workflow, or is private and holds the merge bot. Doctor's `merge flow` row passes a private repository by the bot and asks for the bot (not a ruleset) of one without; the card says "the merge bot has not merged it" or "no merge bot" for such a repository; and a pull request that adds the arm workflow or the merge bot to a repository with neither is a first install, on the card and in the body `pr:open` checks.

## 0.319.2

### Patch Changes

- be24c04: A transient error writing a run's result to the tracker no longer sends a finished run to Needs you (a11ign/agent-org A11-304). On 2026-10-26 A11-289 ended `done`, Linear's completion write failed with `fetch failed`, and the card asked the chairman to answer a question that did not exist. A network error, a 5xx or a 429 on the completion of a `done` (or on reading a ticket to record a proposed edit) now keeps the run running with the note "recording the result in the tracker (retrying)" and tries the write again on later ticks, after 5 s, 30 s, 2 min, 5 min and then every 10 min; the worker's outcome is not rewritten, and each failed write is a `tracker-write` event of its own in the run log, which the run's Timeline words. A refusal for the request itself (a 4xx that is not 429, a team with no completed state), or a transient error that lasts more than an hour, ends the run Needs you under the escalation list's `access` item, with the tracker's own words.

## 0.319.1

### Patch Changes

- 0b49e23: Every agent session the board starts has a private `TMPDIR`, and the board clears the legacy entries out of the shared `/tmp` itself (A11-303). The reviewers the board starts (and a new-ticket run and a publish run) were opened with no `TMPDIR`, so their acceptance and mutation runs refilled `/tmp` at about 440 entries an hour. `openPane` now makes `<private base>/run-t-<label>` for every pane the board opens and names it in the pane's environment; the sweep keeps the directory of a session herdr lists and removes it once herdr no longer does. The same sweep removes, a bounded number a pass, the entries in `/tmp` the agent owns that are a day old and open by no process. The host check's `/tmp` alert names the top prefixes of the entries modified in the last hour, so a new leak points at its source.

## 0.319.0

### Minor Changes

- b6e758e: The board reruns a red job once before it asks a worker (A11-300). When a required job is red at a head, the watch reruns that run's failed jobs (`gh run rerun --failed`) and starts a worker round only if the job is red again; a run whose other jobs are still going is waited for, since GitHub reruns the failed jobs of a finished run only. A job that passes on rerun is recorded as a flake in `flakes.json` in the board's state (the test or step that failed, the run and the head), and a test that flakes three times in seven days is listed on the Runs page's pool bar (`GET /api/flakes`) and as a `flaky tests` warning in `agent-org doctor`, for the chairman's session to file a ticket for. A round that ends with no push and a worker's reply that says the failure is unrelated to the change ends in one rerun of the failed jobs, and a person decides if it is red again.

## 0.318.2

### Patch Changes

- 3a91d83: A queued review round no longer holds the files of a pull request that merged or closed: the watch reads the state of every pull request a queued round names, one that merged or closed leaves the round, and a round left with none is dropped so the ticket is completed or queued for its next step (a11ign/agent-org A11-298, which held every announcement-emulator ticket for 30 hours). A review round on an open pull request starts whatever its ticket's blockers are. A wait cycle through a files hold is told once and says the board lifted the hold. A queued run that has waited more than 2 hours on the same ticket is listed on the Runs page and by `doctor`, with what it waits on and whether that ticket can move.

## 0.318.1

### Patch Changes

- b9b25d5: A stand-off is no longer recorded or routed on a sweep that could not read the worker's replies (A11-290, follow-up to the stand-off route). Replies that cannot be read are not "no reply": whether the worker disputed a decision, which only the planner can settle, is unknown, so the board holds the refused re-review's result and asks again on the next sweep instead of sending the stand-off to the worker.

## 0.318.0

### Minor Changes

- 88a07de: The Runs page now names what is wrong with the host itself, in a banner above the runs with when it began (`src/ticket-mode/host-alerts.ts`, `hostAlerts` on `GET /api/queue`): `/tmp` holding more than 1,000 entries (it held 19,960 when the agents host panicked on 2026-10-25), a soft lockup in this boot's kernel log (the host no longer reboots for one, `kernel.softlockup_panic = 0`, so the board is where it is raised), a board or terminal serve the instance could not put back or finds held by another entry, and hang settings that differ from the text `src/host-kernel.ts` holds. The slow reads are made once a minute from the instance's tick, a read that fails keeps its last answer, and an alert clears itself when its condition does: there is no Dismiss. A11-279.

## 0.317.3

### Patch Changes

- 69eb7a1: A re-review that stays not convinced at an unchanged head is no longer lost and no longer ends with a person (A11-290). The verdict door keeps a copy of a verdict it refuses for an equal patch (`refused-<file>`, beside the reviewer's own), and the board logs the re-review on the run as `rereview: still not convinced` with the reasons and comments the result on the pull request (code host contract 1.26, `commentOnPull`). It then routes the stand-off once for each head: to the planner first when the worker's reply disputes a decision of the plan or the ticket, or when the ticket's Decisions changed and summoned the re-review that stayed not convinced (the changed Decision is quoted to the planner at once), which amends the decision in the plan (the reviewer then re-reviews bound by the amendment, reviewer contract 1.10, `rereview.planDecisions`) or upholds it, and then to the worker, whose round carries the re-reviewer's reasons and ends only with a change: the Stop hook refuses a second reply with no change at the same head unless the worker stops on an item of the escalation list. The A11-213 flag fires only after both routes, and its card says what the reviewer, the worker and the planner last said. The health number (`/api/interventions` and the pool bar) counts the stand-offs settled with no person beside the person-interventions.

## 0.317.2

### Patch Changes

- 9e12958: A pull request the merge queue removed is put back in the queue by the board instead of sitting approved and unarmed. When every job that failed in the removal's `merge_group` run failed before the code ran (an install or registry error such as `ETARGET` or a 5xx, a lost runner, a job that could not be set up) and the pull request is still approved at the same head, the board asks the arm bot to arm it again and starts no worker round, at most twice for a head; the third removal starts a round as before. A worker round for a removal that ends with no push puts the pull request back in the queue too, and the log says why it was not in the queue. A round for a removal is told to push nothing when nothing in the change causes it (A11-295).

## 0.317.1

### Patch Changes

- fc70769: A model or effort choice on the Settings page keeps showing what was saved when the page reads `/api/config` again while the save is in flight (A11-294). The answer was recorded against the config the change started from, so a read that landed first replaced it and the select fell back to the older value; it is now recorded against the config the page holds when the answer arrives. This was an intermittent failure of the `ui` check.
- 671eba7: An update restart no longer ends a run that is still starting as `crashed` (A11-294). A run the board restarted on while it was `starting`, or `running` with no herdr workspace on record, and that herdr does not list, is put back on the queue with the same round (its `review`, `feedback` and `asked`) and starts again; its log says a restart queued it again, and it carries no "lost in a restart" mark. A run that had an agent open is lost and queued again as before. `agent-org update` also holds the restart of the instance until no run is `starting`, for at most two minutes, polling every five seconds, and says so when the wait ran out.

## 0.317.0

### Minor Changes

- 035def6: An approved pull request that nothing merges is named, and doctor finds a repository with no merge flow (A11-291). a11ign/plugin#10 sat approved at its head, mergeable, with every check green, for a day, because four repositories had no merge flow (auto-merge off, no `auto-arm.yml`) and the board's card read "Awaiting review". A pull request approved at its head with green required checks, mergeable and not in the merge queue for 15 minutes now reads "Approved, not merging" with the reason it can read (the repository has no merge flow, auto-merge is not on for it, or only that it is not in the queue), and its run reads Needs you after an hour, under the escalation list's access item. A pull request that adds a repository's first `auto-arm.yml` reads Needs you the day it is approved, since no bot can merge it, and `pr:open` refuses a body that does not say `Needs a person to merge: <why>` for one. Doctor's `merge flow` row asks every GitHub repository a clone of the host names whether it allows auto-merge and holds the arm workflow, names each one that does not, and says what to add. The code host contract is 1.25: `PullFeedback.armed` and `readMergeFlow`, both optional.

## 0.316.1

### Patch Changes

- af5aa95: A run the board handed to a person (Needs you) is watched for its base like every finished run: a pull request of it that conflicts or is behind has `updateBranch` asked, where before the watch skipped it and `a11ign/agent-org#1933` sat `CONFLICTING` for a day with nothing in the log. A real conflict on such a run starts no round, since the run is a person's; the log says `held`, the card of any finished run with a conflicting open pull request says `<pull request> conflicts with <base>`,, and Respond to review carries the conflict into its round.
- aacec6b: The board's UI build is no longer lost after an update, and the board heals itself when it is. The prune that follows an update now keeps the newest older release that holds a UI build, which is the build the board falls back to while `current` has none. Before this, the prune removed it, so the Updating page had nothing behind it. Each UI fetch now stages under its own name, and a build that is already whole is never deleted for one that is not ready, so two fetches racing leave a build and not none. While the Updating page is shown, the ui service fetches the missing build itself, at most once a minute and behind the update lock, so it does not wait for an update timer that a sleeping Mac never fires. `agent-org doctor --fix` fetches a missing build, and doctor's fix line says so. An update now always says when the build is in place.

## 0.316.0

### Minor Changes

- 001f1c7: The queue the board's pages poll every 5 s is a list of what they draw (A11-270, step 4 of 4). `GET /api/queue` sends each run with the fields the Runs and Tickets pages and the board-view code they run read, its ticket's key, title and address, and no log; a run that holds and contests no path (it ended, and so did its ticket) sends none of the files it once held, and `learned` and a blocker's `blockersDeclared` are sent only where the page reads them. On a queue shaped like the agents host's, 1.3 MB of JSON becomes 0.34 MB, and 15 KB on the wire. A new `GET /api/queue/<key>` answers one run in full with its log, 404 for a ticket the queue holds no run of: a run's page draws from the list at once and reads its steps and its timeline from there, in place. The instance gzips an answer of 4 KB or more for a client that takes gzip, and the page's service asks for it, so an SSH tunnel carries the packed bytes; an instance from before sends text as it did, and one from before this release is read as it was. The page-timing script gains a Run page and exports its page list, and `page-timing.test.ts` keeps the 1 s first-load budget over a fake SSH tunnel in CI.

### Patch Changes

- 75323c7: Every ticket-mode run now starts with a private `TMPDIR`, `<base>/run-t-<run id>` (`src/ticket-mode/run-isolation.ts`; `<base>` is `A11Y_PRIVATE_TMP_BASE`, else `~/.cache/a11ign/tmp`), so whatever a worker's tests and tools write with `os.tmpdir()` stops piling up in the shared `/tmp` (about 19,600 entries when the agents host panicked on 2026-10-25). `runEnvOf` builds it with the ticket's variables, so a run started again after a restart (A11-279 step 2) gets the same directory, and a run started before this change, which has the ticket's variables and no `TMPDIR`, is not started again for that. The directory is made when the run starts (a failure to make it starts the run on the shared `/tmp` and says so). On every tick the board touches (and makes again, if the user tmpfiles rule or a cleaner removed it) the directory of each run that is live or holds a workspace, so no other janitor finds a quiet run's directory old, and removes the directory of a run that is neither, one entry per call and at most 500 entries a pass, and not one modified in the last 10 minutes; a symlink named like a run directory is removed as itself. A run queued again for a review round starts in a new, empty directory: the earlier one went with the run's workspace. The instance passes `privateTmpBase`; a pool built without it (every test) gives runs none. A11-279.

## 0.315.0

### Minor Changes

- 4520d52: The board counts person-interventions per day (A11-257): each time a run logs that it needs a person (the board's "needs-you" event) adds one to that UTC day, and each fix a chairman session makes by hand and records with `POST /api/interventions` (`{ "what": "<what was fixed>", "key": "<ticket, optional>" }`) adds one more. The tally is kept for 30 days in the queue file (`Queue.interventions`), `GET /api/interventions` answers the last 7 days with today's total, and the built UI's pool bar shows "Person interventions today: N", with the 7 days in its title. The loop's own route, `GET /api/health`, is unchanged.

## 0.314.2

### Patch Changes

- 8352ca2: A pull request in a declared repository whose name holds a character its key cannot (`a11ign/.github`, declared as the key `github`) is reviewed. The reviewer's seat is named for the declared key (`reviewer-github-6`), and its clone was looked up under that key alone, so a host that lists the clone as `clones[".github"]` (what `git clone` makes) was refused with "declares no absolute `clones.github` path" on every tick, and .github #6 sat unreviewed for more than twenty hours. `cloneOfKey` now asks `clones` for the key first, as it always did, then for the declared repository's name (`cloneOfDeclared` in `declared-clone.ts`); the name is no answer when another declared repository (the primary included) has it for its key or its own name, and the primary has no declared clone. The gate's verify stamps (`verifyCheckoutOf`) find the clone the same way. `agent-org doctor` checks every repository the project declares: a `clone of <owner>/<name>` row passes when the reviewer's label for its key reads back as that key and a clone is listed under the key or the name, and fails, naming the entry to add, when not. The `clones.github` alias added by hand can be removed.

## 0.314.1

### Patch Changes

- ea1d289: A plan whose `## After-merge checks` section the board refuses goes back to its planner instead of to the chairman (A11-288). The board prompts the planner's own pane with the refusal and the exact format, up to twice (a batch is sent back as a whole, with nothing attached in that pass), and then hands the run to the person's session as a `session` wait, never as Needs you. The planner brief now shows the section's exact format with one worked example, and the evidence refusal names the length it found. A ticket line with inner quotes or backticks, curly quotes, an escaped quote or doubled spaces matches its copy in the plan (`lineKey`); records keep the plan's own words.

## 0.314.0

### Minor Changes

- 6b4ebdf: Every open pull request the board opened for a ticket is watched, in any phase of its run (A11-286). A pull request of a ticket queued for its next plan step, queued again, running, or whose run ended asking a person was in no finished run's record, so it could go conflicting unseen (a11ign/agent-org#1921); the board now finds a ticket's pull requests from its run log and reads them on the feedback cadence, and its `pulls` map lists them all. A pull request that conflicts with its base or is behind it is first brought up to date by the code host's `updateBranch`, once for each head, and the card says "conflicts with main: merging main in"; only a conflict the host reports as real starts a conflict round, which names the files, the base and the merge command and runs ahead of the next step, which waits until the round has pushed and is then queued again. A run that holds a workspace, a stacked run and a pull request in the merge queue are not pushed to. The code host contract is 1.24: `PullFeedback.behind`, optional.

## 0.313.8

### Patch Changes

- 702d89e: The herdr web UI plugin moves to its newest release again (A11-287). Release v0.4.16 renamed the plugin's manifest id from `devswha.herdr-web-ui` to `devswha.ovis`, so `herdr plugin install` added a second `plugins.json` entry and every reader kept the old one: `agent-org update` re-ran the install every ten minutes, the read-back never saw the tag, doctor kept warning, the terminal service kept running the old copy, and `onboard` on a fresh machine failed on the renamed entry. A herdr plugin is now found by its GitHub repository, the entry on the highest release tag is the current one, the terminal service runs its root, and once it does `agent-org update` uninstalls the older copies. An install, read-back or uninstall that does not take is one error line with herdr's own output, is recorded in `herdr-status.json`, and makes that update run exit 1; later runs on the same release stay quiet, a newer release tries again, and `doctor` fails the plugin row until it is fixed.

## 0.313.7

### Patch Changes

- e458cb7: The planner records a dependency on another ticket up front (A11-272, step 3 of 3). A plan whose step needs another ticket's work now names it in a `## Blocked by` section, one `Blocked-by: <KEY>` line for each ticket (`plan-blockers.ts`; the single planner's brief says so, and a `Blocked-by:` line anywhere else in a plan is not read). When the board attaches the plan it records each such ticket as a blocker of the ticket in the tracker, drops the ticket's read blockers so they are read again with the relation, and holds it until that ticket's work has merged (`waitMerged`), so the queue orders A11-231 and A11-229 before any run starts and no run has to wait on the other while holding files. A tracker that refuses the blocker, or takes none, is logged and the plan is attached all the same. A plan that names no blocker is attached as before. The worker brief also says that a `ticket` wait ends the turn and that the board queues the run behind that ticket and resumes its session.

## 0.313.6

### Patch Changes

- 66c3b04: `src/host-kernel.ts` now holds the text of `/etc/sysctl.d/90-a11ign-hang.conf` (`HANG_CONF`), with `kernel.softlockup_panic = 0` and `panic_on_rcu_stall`, `panic_on_oops` and `panic` kept, and each line carries its reason. The header records why the file exists (a11ign/a11ign#3846: a 2 h 15 min unnoticed hang) and why the soft-lockup line changes (A11-279: on 2026-10-25 a 26 s soft lockup that would have cleared became a reboot that killed every run). `node src/host-kernel.ts --hang-conf` prints the text, and `host:check` now raises a finding when the file or a live `/proc/sys/kernel` value differs (`HANG SETTINGS DIFFER`), when kdump is not loaded (`KDUMP NOT LOADED`), and when this user cannot read the newest crash record in `/var/lib/systemd/pstore` (`CRASH RECORDS NOT READABLE`), each with the exact command the chairman runs as root; a refused read is `NOT READ`. These are manual-fix findings (`host:install` cannot clear them, so the host-drift gate does not wake a session for them every tick) and are left out on a host with no user systemd. `--hang-conf` beside another flag is refused. Nothing in the module writes under `/etc`, so no check can put `softlockup_panic = 1` back. A11-279.

## 0.313.5

### Patch Changes

- eff159d: The board finds and breaks every wait cycle on the tick (A11-272, step 2 of 3). A ticket, a run's blockers, the wait its idle worker declared and the files it holds are read as one graph (`board-view/wait-cycles.ts`): on 2026-10-25 A11-231 waited on A11-229 while A11-229 was held behind A11-231's files, and nothing saw it. A run in a cycle whose worker declared a ticket wait on another ticket of it is now let go at once, without waiting for the wait's first reading: the tracker records the blocker, its workspace closes, and it is queued behind the ticket with its session. A cycle the board cannot break (blockers alone, a pull request wait, a batch's run) is named and left. The chairman's session hears of each cycle once, as one tracker comment on its smallest key (recorded in `tickets/wait-cycles.json`, tried again if the tracker refuses it, and told again when a cycle clears and forms again). The card of a run parked on a wait now has the status Waiting, never In progress, and says what it waits on and until when (`Waiting on ticket A11-229 (In Progress), until 16:30`); a ticket in a cycle names it on its card, and the Runs page shows one banner for each cycle. `scripts/check-wait-state.ts` runs the ticket's After-merge check over a queue.

## 0.313.4

### Patch Changes

- e084a5c: A release counts as released only once its UI build is attached (A11-284). Every release has a tag minutes before CI attaches `agent-org-ui-<tag>.tar.gz`, and `agent-org update` failed with exit 2 on every machine in that window. When it follows the newest release it now skips a tag that declares a UI build (`agentOrg.shipsUiBuild`) whose checksum answers 404, says so in one line, stays on the current version without restarting anything, exits 0, and records the newest released tag as `latest`; the next update moves once the build is attached. A probe that fails any other way still reaches the build's own failure, and `--version` and `toolVersion` pins are not walked. The board's ui service, when a release version folder has no build, now serves the newest older release folder's build (which shows Updating, then Back) and otherwise an "Updating Atomaut" page that reloads itself, instead of "The UI build is missing", which a checkout and the main channel keep.

## 0.313.3

### Patch Changes

- 1956616: A run whose pane herdr restored without its environment is started again with it, and the board's and the terminal's tailnet serves are put back by the instance. herdr restores a pane's directory and Claude session, not the `AGENT_ORG_TICKET`, `AGENT_ORG_TICKET_BRANCH` and `AGENT_ORG_TICKET_HOST` the board gave `workspace create`, so after the 2026-10-25 reboot the gh wrapper refused a resumed run's `gh pr create`. Before a run is resumed the board now reads its Claude process's environment (`herdr pane process-info`, then `/proc/<pid>/environ`); a run that lacks a key is closed and started again in the same folder with `claude --resume`, the environment the board sets at start (`runEnvOf`, shared with `start()`) and the resume prompt, and its card says "its environment was restored". A run that is working is left alone until it first sits at a prompt; an environment that cannot be read leaves the run alone. The instance also checks the `ui` and `terminal` serves in its first pass and every 25 s or more after, serves again a free port, reports a port another entry holds (never replacing it), and says each change once in its log; `agent-org doctor` already fails a tailnet port that is not served. The event tunnel (`event-tunnel.ts up`) resolves the exposure from the instance's host file when `AGENT_ORG_HOST`'s file names none, waits up to 45 s for the exposure to be ready, and its unit is started again after 30 s on failure with no limit on the tries. A11-279.

## 0.313.2

### Patch Changes

- bab7166: Every board page answers while the instance is busy. The instance's HTTP server now runs on a thread of its own, the request thread, and every read (`/api/config`, `/api/tickets`, `/api/queue`, `/api/plugins` and the rest) is answered there from the latest snapshot of the queue and the pool, which the board thread posts after every change and every second. The board thread still runs the pool, the tick and the sweeps, and is still the queue's one writer: a write (Queue, Stop, Approve…) is forwarded to it whole and answered by the routes it always had, so a write can still wait while a sweep's `gh` runs. With a 2 s `gh` holding the sweeps, a read's p99 fell from 1.95 s to under 100 ms. `GET /api/health` now answers both threads' loops (`loop.requests`, `loop.board`), `boardSnapshotAgeMs`, how old the board thread's last snapshot is, and `requestThreadSyncCalls`, the synchronous spawns on the request thread since it listened, each also logged as an ERROR. `GET /api/session-asks` stays on the board thread, since it writes the After-merge checks file. A request thread that exits is started again, up to 3 times a minute; a 4th exit stops the instance, and its service restarts it. A11-282.

## 0.313.1

### Patch Changes

- 0f57c47: A board page the tab has drawn before draws its last data at once after a click in the sidebar, and refreshes it in place, instead of starting again from a blank skeleton. Each read's last good answer is kept in the tab's `sessionStorage` for its instance and path (the connections list too), so Tickets, Runs, a run's page, Machine, Models, Workers and Plugins draw while their reads are still in flight; storage that is refused or full is simply not used. Until the instance's own answer arrives, the controls that write (Save, Restore, plugin actions, run verbs, Queue and Grill on Tickets, the worker pool, the model selects) wait, so nothing acts on data that has changed since. A page whose SSH instance cannot be reached draws its last data under the existing unreachable frame, and the Plugins page now shows the proxy's last known plugins as the Unknown board when it holds none of its own. A11-270.

## 0.313.0

### Minor Changes

- d30de42: An ask that only the person's session can do (running a command on the person's machine, reading the board, a live check against a release) no longer reaches Needs you (A11-275). A worker declares it as a `session` wait, `{ "session": "<the exact command, where it runs, and what a pass looks like>" }` in a `working` outcome's `waitingOn`, and ends its turn: the run stays In progress, waiting. The board lists the ask in the session's queue, `GET /api/session-asks`, as `kind: "waiting-run"` beside the After-merge checks, and the session answers it with `POST /api/session-asks/<KEY>/answer` and `{ "ask", "result" }`. The result is kept in `session-answers.json` in the board's tickets directory, finishes the wait, and is in the prompt that wakes the worker. The briefs, the stop hook's refusal and the shipped house notes tell a worker to use it instead of `needs-human`.

## 0.312.0

### Minor Changes

- 8c619c0: The `agent-org` a person types is checked against the installed tool (A11-285). `agent-org doctor` has an `agent-org command` row: it asks the login shell what `agent-org` is (an alias, a function or a file on `PATH`), and fails one that runs another copy, naming the file and line, that copy's version against the installed one, and the exact fix; a checkout host.json names as `devTool` passes while it is at least as new. `agent-org command:check [--fix] [--ask]` reads the same row and, with `--fix`, comments the alias or function out (or replaces the file on `PATH`) with the installed shim, keeping a backup of the file. `install.sh` and `agent-org onboard` end by running it and do not report success while the shell's `agent-org` would run another copy; unattended, they replace it and say so. `onboard` writes the shim itself. `agent-org update`, `host:install` and `start` refuse to run from a copy that is older than the installed tool (`--allow-older-copy` overrides, for development). An org host's `agent-org` launcher now runs `<agent-org home>/tool/current`, as its services do. See `docs/installing-and-updating.md`.

## 0.311.3

### Patch Changes

- 5329749: A run that ended `needs-human` on a pull request's requested changes no longer stays at Needs you once that review is dismissed or approved with no new push and the pull request reads mergeable. The end of the run records which of its open pull requests were changes requested (`outcomeBlocks`), and the watch records whether each reads mergeable. When every blocked pull request that is still open reads a review other than changes requested at the head the run ended at, and every open pull request is mergeable, the run reads Awaiting review and its card says `the blocker cleared: the requested changes on a11ign/agent-org #1885 were lifted`, with the question still one click away. GitHub still computing whether it merges (`UNKNOWN`), a pull request not read yet, and a run that was not blocked on a requested change at its end clear nothing. The run stays parked until the pull request merges, which releases it as before.

## 0.311.2

### Patch Changes

- 9bb19f6: A run left at a prompt by a restart is resumed by the board, and an idle run is never shown as only running. herdr 0.9.3 lists Claude agents with no name, so every prompt the board sent a run by its name was refused (`agent_not_found`); on 2026-10-25 runs sat interrupted for up to 1h40m after a reboot while their cards said running. Ticket mode now reaches a run's agent by its pane. After a new boot, a new start of `agent-org-herdr.service`, or the instance's own start, each running run that is idle at a prompt or interrupted, with no outcome but a `working` note, is sent one resume prompt in that pass, and its card says "Resumed after a restart at …". A run idle at a prompt for ten minutes with no outcome is resumed once ("Idle since …, resumed at …"), and handed to a person (Needs you, its pane kept) if it is still idle ten minutes later. A run whose workspace a restart lost is queued again first, and its brief says its worktree holds the earlier run's work. A11-279.

## 0.311.1

### Patch Changes

- c7c2fe7: A ticket the board asks the writer for on its own (a Dependabot major or a red update group) is filed and shown Done instead of Failed (A11-267). The dependency sweep reads the team of its epic A11-251 from the tracker each sweep and sets it on the writer run and in the request, and asks for nothing while the epic cannot be read. A new-ticket brief has one ordered Team rule in the same words for every run: the request's own team, else the form's parent; the team `tickets.pick` names; the workspace's only team; and needs-human only when none is left. The Stop hook judges a new-ticket run by the writer's outcomes (`created`, `decided`, `needs-human`), so a writer that filed its ticket can record it; a ticket worker still cannot end on `created`, and a writer cannot end on a worker's outcome.

## 0.311.0

### Minor Changes

- dd4767b: A member of a stack that holds nothing of its own is closed (A11-248). When the member below it merged and the board has merged the default branch into it, a later sweep reads its files; if the list is complete and none is a change of its own (none, or only `.acceptance/` and `.changeset/`), a second read on a later sweep finds the same, and no other run is stacked on it, the board closes it with a comment naming the merged member and says so on the card ("#N closed: everything it held merged with #M"). A close the host refuses is shown with its reason and tried again on the next sweep; a code host that cannot close says the pull request is to be closed. The code host contract is 1.23: `closePull`, optional.

## 0.310.0

### Minor Changes

- 8a2c87f: The instance measures how long its loop makes a request wait, and names what held it (A11-282, step 1 of 2). `GET /api/health` answers the loop's p50, p99 and max over the last minute, the worst since start, and the ten call sites whose synchronous `gh`, `git`, `herdr` or other spawns held it the longest, counted from start without editing any call site; a spawn of 250 ms or more is one line on the instance's stderr. The page service answers its own loop at its root `/api/health`. The board's sidebar shows `Loop p99 18 ms` under the connection pill, in the warning tone from 100 ms (`Loop p99 1.2 s: background work is holding the board`), with every reading in its tooltip, and nothing for an instance from before. `AGENT_ORG_TICK_MS`, `AGENT_ORG_TRACKER_MS` and `AGENT_ORG_FEEDBACK_MS` shorten the instance's intervals for the load script. `node scripts/loop-load.ts` times every read of a throwaway instance with a 2 s stand-in `gh`, and `node scripts/loop-watch.ts --minutes 60` reads this machine's instance over an hour.

## 0.309.1

### Patch Changes

- 8997a97: The board's SSH tunnel to another machine's instance recovers within 5 seconds instead of up to a minute. A request that finds the tunnel dead (the link dropped but ssh has not noticed yet, which its keepalive takes up to 45 s to do) opens it again at once, and a read is answered from a second try on the new tunnel; a write is never sent twice. Opening the tunnel again reuses the remote's port and key from the last good tunnel, so it is one ssh handshake and no `agent-org ticket:remote-info` on the remote; that is read again after the remote refuses the key, when such an open fails, or on a second restart with no answer between. A tunnel is restarted at most twice until a request is answered through it again, so an instance that is stopped there is not restarted on every poll. A remote that cannot be reached is tried again after 0.5 s, then less often, up to every 5 seconds (was 2 s up to once a minute), and a page's read that arrives when a retry is due within 3 seconds makes it then and waits up to 3 seconds for it. A11-270.

## 0.309.0

### Minor Changes

- adba6d7: The next run of a ticket accounts for the work its closed pull requests held (A11-249, step 2). A plan's brief, a batch plan's brief and the worker's brief now carry a "Work from closed pull requests" section that names the list the board kept for each pull request closed without merging. The plan must carry a `## Work from closed pull requests` section with a bullet for each commit (by SHA, at least seven characters) and each file (by path, or by a directory above it) saying `carried over` and where, or `dropped` and why; a plan that leaves one out is refused with the items it misses, and a pull request that held nothing asks for no account. The reviewer contract is 1.9: `ReviewBrief.closedWork` is the list, one line per commit and file, and the atomic reviewer's first-review prompt makes each item the pull request body's section leaves out, and each `carried over` the diff does not show, a finding.

## 0.308.0

### Minor Changes

- f4fa79d: Each After-merge check is sent to its runner, and one left open a week is sent again, once, overdue (A11-277, step 3 of 3). `GET /api/session-asks` is the person's session's queue: it lists every open check the session runs as `kind: "after-merge-check"`, with its ticket, its line, who runs it, what evidence would close it (the plan's `Evidence:`, or one line saying what was seen and where), when it was sent, whether it is overdue, and the route that closes it. A check is sent the first time the queue lists it, and `?since=<at>` from an earlier read lists only what was sent since. A person check on an escalation item is never sent to the session: it waits under "Needs you" at the top of the Runs page's After-merge list, with the item's label. A check open 7 days after it was sent (to the session, or shown to the person under Needs you), or after the board began to watch it, is marked overdue once and never again; a person's check on no escalation item now reads "the session", which runs it; a session check is sent again, and a board check nobody saw pass goes to the session and stays watched. The escalation rule every brief quotes now says an After-merge check the session runs is not a stop, and names the queue and the close route.

## 0.307.0

### Minor Changes

- b20866c: A run's card on the Runs page draws what its pushes cost in CI (`CI: 3 pushes, 48 jobs, ~184 min`) as a line of its own under the note, and the line turns amber (the existing warn tone) once the ticket is over its `tickets.ciBudgetMinutes` or the run is held at twice it (A11-261). Run detail still lists the line among the run's notes.

## 0.306.0

### Minor Changes

- 54b4be2: The board now reads what each ticket's pushes cost in CI (A11-261). The code host contract is 1.22: an optional `readBranchCi` reads the workflow runs on a ticket's branch with each job's runner labels and times (the GitHub plugin asks `actions/runs` and each unsettled run's jobs, re-run attempts included, and reads a completed run once). The board adds up each job's minutes rounded up to a whole minute and weighted as GitHub bills (macOS ×10, Windows ×2, other hosted runners ×1, self-hosted none), keeps a total per run and per ticket, and a run's card shows `CI: 3 pushes, 48 jobs, ~184 min`, with the ticket's total when it differs. A new host-file key, `tickets.ciBudgetMinutes` (300 by default, 0 for none), sets the weighted minutes a ticket may run: past it the worker is told once in its pane to batch its pushes and the card says the ticket is over budget; at twice it, and at each further whole budget, the board holds the run by itself. A live run is stopped and queued again as an update drain stops one, keeping its Claude session, and starts its next round a pass later with the reason and the push-once rule at the head of its brief; no person is asked and the hold counts toward no round cap. A code host plugin of contract 1.21 reads no branch's CI, so the board shows and holds nothing on it.

## 0.305.1

### Patch Changes

- 861d232: `GET /api/plugins` answers at once from the plugins' last checks, with `checkedAt` (when they finished, null before the first) and `checking`, and runs them again behind the page when they are older than a minute, the host file changed, an action was taken, or the read asks with `?check` (the page's Retry and "Read the plugins again"). The board starts the checks at its start, so the first read normally finds them. Each plugin's checks, and the messaging plugin's, run in a child process of their own, all at once, and a plugin whose checks have not finished within 10 seconds is one failing row ("its checks did not finish within 10 seconds"); the child and the programs it started are stopped. The checks synchronously run `security`, `claude mcp list` and `gh`, which held the board's whole process still: on a loaded host every Settings page waited about 9 s, and its other reads timed out. The Plugins page says how old the checks are under its header ("Checked 2 min ago", "· checking again…", or "Checking the plugins…" with every card unknown until the first finish), reads again every 2 s while they run, and the attention badge counts only checks that have finished. `agent-org doctor` runs the checks as before. `node scripts/page-timing.ts [--connection <name>] [--runs <n>]` times each page's reads through the page's service path. A11-270.

## 0.305.0

### Minor Changes

- b13716b: A plan names who runs each After-merge check, and the board closes the checks it can see by itself (A11-277, step 2 of 3). The planner brief asks for a `## After-merge checks` section: one bullet per After-merge line, with `Runner: session | person | board`, an `Escalation:` item for a `person` check, an `Observe:` spec for a `board` check, and one line of `Evidence:`. The board refuses to attach a plan that leaves out an After-merge line naming nobody to run it, or names a runner, escalation item or spec it cannot record. When a line becomes a check, it takes the plan's runner, and the board passes a `board` check by itself, with its evidence posted on the ticket, when the dependency sweep files a ticket (`sweep-ticket`), a review lands on a named pull request (`review`), a run's pull request in a repository merges with no person (`queue-merge`), or the board wakes a worker on its declared wait (`wake`).

## 0.304.1

### Patch Changes

- ba00307: A test can no longer take a host's tailnet serves off. On 2026-10-25 a test that switched a plugin off reached the real Tailscale plugin and removed the agents host's live board (:9443) and terminal (:9444) serves, twice. Under the test runner the real `exec` now refuses `tailscale` before anything is spawned, unless a test sets `A11Y_TESTS_MAY_RUN_TAILSCALE=1` on purpose. The exposure contract goes to 1.2: `unserve` names the caller's loopback port, and the Tailscale exposure removes an entry only when it proxies there, so a second instance on another port leaves this one's serves alone. A11-279.

## 0.304.0

### Minor Changes

- 9de214b: After-merge checks are records of their own, read for their owner and closed with evidence (A11-277, step 1 of 3). `ownerOf` reads who runs a line from its prefix (`Chairman session: …`, `On the agents host: …`), its subject (`The chairman chooses …`) or A11-173's trailing clause, each at most 6 words, so all 33 lines on the board on 2026-10-25 read an owner. Each listed line is copied once into `<stateDir>/tickets/after-merge-checks.json` by a sweep at the end of the tracker refresh, with its runner (`session`, `person`, or the session "for <role>"), and outlives its run's dismissal. `GET /api/queue` lists the open checks as `afterMergeChecks`, oldest first; `POST /api/after-merge/<KEY>/<n>` closes one passed, failed or superseded with one line of evidence, which the next sweep posts on the ticket once; a failed check offers a pre-filled follow-up, recorded with `POST /api/after-merge/<KEY>/<n>/follow-up`. The Runs page's After-merge list shows each row's runner and age, with Passed, Failed and Superseded, and "File a follow-up" opens the New ticket dialog pre-filled.

## 0.303.0

### Minor Changes

- e49f04f: A Before-merge Done-when line that no branch can meet (it needs a published release, a person's own machine, or anything else a worker cannot reach) no longer blocks a pull request or reaches a person (A11-275). The planner names each such line in a `## Moved to After merge` plan section, with a reason (`release`, `machine` or `unreachable`) and who runs it. When the plan is attached, the board moves the line under the ticket's `### After merge` with who runs it, and records the move in a `## Decisions (the planner, <date>)` entry, before any worker starts. A plan that quotes a line the ticket does not hold under `### Before merge` is refused. The atomic reviewer treats such a line as After merge in every prompt, says so in its review, and does not block on it.

## 0.302.1

### Patch Changes

- 6895a79: A run whose worker declares a wait on another ticket gives up its slot and its files (A11-272). On 2026-10-25 A11-231 wrote `waitingOn: [{ ticket: "A11-229", until: "done" }]` and stayed `running`, holding its whole footprint, while A11-229 needed those files and stayed queued behind them: each waited on the other. Now, once the wait's first reading finds the ticket not done, the board records it as a blocker in the tracker, closes the run's workspace, and queues the ticket behind it with its Claude session (`stoppedForBlocker`). The run is held until the tracker reads the ticket completed or canceled, through the tracker's relation, or the stop's own record while the tracker does not list it. It never stacks on the ticket. Merged pull requests that leave the ticket open do not let it go, so the worker is not resumed into the same wait. When it starts again it resumes its own session. A ticket already done when first read is an ordinary declared wait, as before. And a run never holds its files against a ticket it waits on: one its idle worker declared a wait on, the ticket whose run has a pull request it waits on, or one of its blockers not yet done, each followed through the tickets those wait on. A worker woken from its wait, or at work again, holds its files as before, and a planner is shown the same claims as before. A fleet job or CI run names no ticket, so a run parked on one still holds its files against the others. The run timeline says "Queued again · a wait on another ticket".

## 0.302.0

### Minor Changes

- ef71472: Every worker brief and the shipped worker house notes now carry the push-once rule (A11-261): run the repository's tests, typecheck and lint locally before pushing, push once per meaningful change, never push only to see what CI says, batch fix-ups, and keep heavy workflow jobs off a pull request while it is still a draft. The atomic reviewer is told that a change to a CI workflow that adds a per-push job without a `paths:` filter or a cancelling `concurrency:` group, or that runs heavy jobs on drafts, is a finding. The notes file of a machine that already has one is not overwritten, so the brief is what reaches its workers.

## 0.301.1

### Patch Changes

- a8c66ca: `agent-org update` no longer leaves a release without the UI build it declares. `current` never moves to a release that declares a build and has none, and a build that cannot be downloaded, verified, unpacked or renamed into place fails the update, naming the step and the error, with `current` where it was. An update that finds nothing newer but a build missing fails too, once the status file is written, where it used to print an error and exit 0. A fetched build is said as `✓ UI build for vX installed (N files)`. `doctor` fails (it used to warn) when the running version declares a UI build and has none, naming `agent-org update` as the fix. On macOS, the first update from a checkout loads each rewritten launchd job again from its new plist, as it already reloaded systemd: a loaded job kept the plist it was loaded with, and so kept running the old code. The auto-update job that is running the update is not booted out; the update says so on stderr.

## 0.301.0

### Minor Changes

- 46ee005: One escalation list decides what reaches a person (A11-257). A planner no longer stops for a "behaviour grill": it settles everything off the list itself, taking the option it would have recommended, writes `**Behaviour:** settled by the planner` for a screen with each decision and its reason, and a `Product:` bullet under "Decisions made without a person" is no longer a defect. A worker never stops to ask about anything off the list: an unplanned choice goes under "Decisions made without a person" in its pull request. A `needs-human` outcome names its item in `escalation` and a `QUESTION.md` starts with `**Escalation:** <id>`; the Stop hook refuses a stop that names none (a Talk session, a new-ticket run and a publish run are exempt), and the card starts with the item's words, or "Off the escalation list:" for a stop that got past the hook's bound. Pick no longer holds a ticket for an open decision or an ungrilled screen. A review that requests changes against the plan or the ticket's Decisions is answered with a reply that quotes the decision and the round ends `reviewed`. The reviewer is bound by the plan's decisions as well as the ticket's, ranks the ticket's Decisions first, and writes a note and not a finding where it disagrees (reviewer contract 1.8: `ReviewBrief.planDecisions` and `ReviewBrief.escalation`).

## 0.300.0

### Minor Changes

- 120e39b: A pull request the merge queue removes is answered by the board (A11-264). A removal for failed checks starts a fix round whose brief names the failing job and step and their error lines from the `merge_group` run, and says the failure is on the merged result; a removal for a conflict starts a conflict round; any other reason is named on the card. A pull request removed three times for failed checks with no push between is held from the arm bot with the label `hold:board` and the card says "removed from the merge queue 3 times: <job>"; the label is lifted when its head changes. The code host contract is 1.21: `PullFeedback.queue`, `readQueueFailure` and `holdFromQueue`, all optional, so a plugin of 1.20 behaves as before.

## 0.299.1

### Patch Changes

- b1bc4d9: `ticket:ui` serves Atomaut at `/` (A11-202). Every `GET` that is not an instance call is answered from the built UI, an unpaired browser is shown the pairing page for any page address, and `/next` and `/next/<rest>` are redirected to `/` and `/<rest>` with the query kept. A link to the old board's page (`/?connection=<name>#run-<KEY>`, `#writer-<id>`, `#/settings`) lands on the run's page, Tickets or Settings, with its instance chosen. The old board (`ui.html`), its script routes (`/board-view.js` and four more) and the tests of both are gone; `ticket:capture` opens a path of the board and waits for a page's heading, doctor and install say `/` where they said `/next`, and with no build every page answers the missing-build page while the instance's calls still answer. Run detail draws its Timeline, a plugin's card says where the plugin is, the Tickets and Settings pages show the quiet Reconnecting line while the instance restarts, the Plugins page reads again by itself after one, and a dialog gives the focus back to the button that asked for it.

## 0.299.0

### Minor Changes

- a2f82c9: The reviewer now honours a person's answer written into a ticket's Decisions: when a pull request's head is blocked and its ticket's decisions change (a `## Decisions` or `## Behaviour` section; the board wrote an answer there, or a person edited it in the tracker), the head is re-reviewed once, counted as a round, and the reviewer is told which Decisions lines changed. A reply or new description line that says a person decided something without linking the ticket is passed to the reviewer as unsupported, and the reviewer prompt says it does not answer the finding. The reviewer contract is 1.7 (`rereview.decisions`, `rereview.unsupported`, both optional); a reviewer of 1.6 ignores them.

## 0.298.0

### Minor Changes

- bd3c43a: A person's answer to a run that asked them a question now reaches the ticket: `POST /api/queue/<KEY>/answer` with `{ "answer", "who"? }` writes the run's question and the answer into the ticket's description under `## Decisions (<who>, <date>)`, through the tracker plugin, and then sends the answer to the waiting run. A worker's brief says to read the ticket's Decisions before the plan and to link the Decisions entry whenever it tells a pull request that a person decided something. A planner's plan for a ticket with Decisions carries a `## Ticket decisions` section, and a plan that states a `Conflicts:` or has no such section is not attached. A run may not name the board's key or a queue action route in a command. `docs/answering-a-run.md` has the call.

## 0.297.1

### Patch Changes

- e90cee1: A repository whose name has a dot (any GitHub Pages repository, `<org>.github.io`) is reviewed. The atomic reviewer used to refuse a clone whose name was not already a reviewer key ("its name `a11ign.github.io` cannot be a reviewer key"), every tick, so the repository's pull requests waited for review for ever. The key is now made from the name: dots and other characters a key cannot hold become `-` (`a11ign-github-io`), a name ending in `-<digits>` gets a `-repo` suffix, and two clones that make the same key, or a clone that makes a key the project declares, are told apart by `-h<7 hex>` of the real name. A clone whose name is already a key keeps it, so no running reviewer is renamed. The seat's label is the only machine name; the reviewer still posts to the repository by its real name. herdr's agent names are made by the same function, and come out as before.

## 0.297.0

### Minor Changes

- 19e9b3a: The work a pull request holds when it is closed without merging is listed, kept and posted on its ticket (A11-249). The board's tracker refresh now looks at every run that holds a pull request, in any phase, and for each one the tracker names closed it asks the code host (contract 1.20, the optional `readClosedWork`, read from the compare of the base with the head commit) for the commits not on its base and the files they change. The list is written under the ticket's folder (`closed-pulls/<owner>-<repo>-<n>.md` and `.json`) and posted on the ticket as "Closed pull request #N: work not on <base>", with the branch, the head and every commit's full SHA. A pull request whose commits are all on its base is recorded as "no unique work". The flow never deletes the branch. The next run's brief and the plan check follow in step 2.

## 0.296.2

### Patch Changes

- f256652: The tool depends on `@a11ign/toolchain` `^0.11.0` (was `^0.7.0`), the release that carries `dependabot-config` (A11-253, under A11-251). `.github/dependabot.yml` of this repository is now that command's output, and `src/packaging/dependabot-config.test.ts` fails when it differs. The tool's own code is unchanged: the `lib/*` helpers it imports and the six copies `bootstrap-copies-match-toolchain.test.ts` compares behave the same at 0.11.0.

## 0.296.1

### Patch Changes

- 42d546c: A run that ended `needs-human` because of something about its pull request no longer stays at Needs you once that pull request has merged. The board closes the run's parked workspace, then does what it does for any run whose pull request merged: a `Partial: step N of M` merge queues step N + 1, and a `Closes` merge completes the ticket. The card says `the blocker cleared: a11ign/agent-org #1885 merged` (and `…; step 2 of 2 queued` for the next step), with the question the run asked still one click away. A `needs-human` run that holds no pull request but names one in its reason is treated the same once that pull request, which the tracker links to the ticket and the board read open, merges; one that names a pull request already merged when first read, or none, is left alone, as is any other kind of hand-back and a cancelled ticket. A workspace herdr will not close stays parked, and the next refresh tries again.

## 0.296.0

### Minor Changes

- c7114b7: A Dependabot major update, or a grouped update whose `gate` stays red after one rerun, becomes a ticket by the writer path (A11-255). The board's feedback sweeps gain one more: it lists the open pull requests the dependency bot opened in the repositories it serves, asks the ticket writer for one ticket for each major (keyed by repository, package and major, so a later pull request for the same major is not a second ticket), reruns a red group's failed jobs once for its head and asks for one ticket naming the failing jobs and their error lines when the same head is red again, and queues the ticket the writer made. The request is built from parsed fields only, so a pull request's body never steers the writer. What it asked is kept in `dependency-tickets.json` beside the queue. The code host contract is 1.19: `openDependencyPulls(repository)` is a new OPTIONAL operation that lists the open pull requests the dependency bot opened, filtered by author, and the GitHub plugin answers it with a plain `gh pr list` that it filters by author itself (no search-backed `--author`). A plugin of 1.18 is read as one that cannot be asked.

## 0.295.1

### Patch Changes

- 8fe2a52: The board's feedback watch restacks the stacked pull requests before it reads any for a conflict (A11-248). The server runs the watch and the restack on separate timers, so when the member below merged and GitHub read the member above as conflicting at once, the watch could start a plain conflict round that named neither the stack nor the merged member. The pool's `watchFeedback` now runs the restack first, so the conflict round is the restack's, naming both; a restack that throws is said in the log and the watch still runs. The restack stays idempotent per merged member, so nothing is restacked twice. A stacked finished run's pull requests are now read twice an interval instead of once.

## 0.295.0

### Minor Changes

- df4d7c2: A worker's `working` outcome may declare what it waits on: `waitingOn` as a list of `{ fleetJob }`, `{ ciRun }`, `{ pullRequest, until: merged|reviewed }` and `{ ticket, until: done }`, with `until` as the deadline. The board reads each event itself (a fleet job through `fleet job status <id> --json`, a CI run and a pull request through the code host, a ticket through the tracker), at most once a minute per run, only while the agent is idle, and prompts the worker's pane ONCE when all have finished or any has failed, saying what happened (a job's state and results path, a run's conclusion, the reason first on a failure). Past `until` with events still pending it prompts once with their progress, and marks the run Stalled after `tickets.stallMinutes` more of idleness. The card reads `Waiting on fleet job fj-1 (4 of 6 pages, about 20 min)`, never Stalled, for a declared wait inside its deadline. A worker woken for an ended wait that declares the same items again is marked Stalled and not woken. The stop hook lets a declared `working` stop with no shell or Monitor running, and the worker brief and the shipped house notes say to declare the wait, end the turn and write no wait loop. A11-236's undeclared wait (`waitingOn` as text, held by the worker's own shell) now gets the same one prompt at its bound before it reads Stalled. `OUTCOME_EXAMPLES.working` is the declared form, and a `working` outcome's `until` is now checked as a full ISO time on a real day (a bare date is refused). See `docs/wake-on-event.md`.

## 0.294.4

### Patch Changes

- 89311b7: A reviewer that herdr will not start is no longer retried in silence. The board counts herdr's refusals per pull request head (in `reviewers.json`, so a restart keeps the count), says herdr's own reason on the pull request's line from the first, and reads the run that holds the pull request as Needs you on the second refusal in a row for the same reason, with that reason on its card. A different reason, a start that works, a new head, or a pull request that is no longer open takes it off. `agent-org doctor` has a `reviewer starts` row that fails with each pull request, its head, how many times it was refused, and herdr's reason. The board still tries again on every sweep, so a fix made elsewhere is picked up on its own (A11-241).

## 0.294.3

### Patch Changes

- 16f36b8: The code host contract is 1.18: `pullsNaming(key, repositories)` is a new OPTIONAL operation that lists the pull requests of some repositories whose title or body names a ticket's key, with their state, and the GitHub plugin answers it with `gh search prs`. A plugin of 1.17 is read as one that cannot be asked. A work run (a retried or re-queued one above all) is now told, in its brief, the pull requests its ticket already has on the code host (the ones whose `Closes` or `Refs` line names the ticket): an open one with its head, its failing checks and its `Partial:` step, a merged or closed one with its state, and to continue from there. Respond on a run whose record holds no open pull request, such as one a restart's crash emptied, now queues a round on an open pull request the code host holds for the ticket, instead of being refused with "has no pull request open" (A11-240).

## 0.294.2

### Patch Changes

- 8c83add: When the member below a finished stacked run's pull request merges, the board merges the default branch into that pull request (A11-248). Nothing did before: `#14` of a11ign/announcement-emulator sat 8 commits behind `main` and conflicting after its two blockers merged. `retargetStacked` reads the stacked blocker's pull requests live (`readPullState`), and for the open member whose base is the default branch now it calls the code host's `updateBranch` once for each merged member, as the workers' account, never by a rebase and never by a force-push (A11-150, the house rules). A conflict starts the run's conflict round, whose feedback names the stack, the merged member and the default branch; at the round cap it starts none. The card shows `#N restacked on main after #M merged`, the conflict, or GitHub's refusal, which is tried again on the next sweep. The members above follow when the restacked branch moves (`rebaseStacked`). The stacked worker's brief says so. `pool-tracker.ts` shares one `stackMergeFactsOf` read between the restack and the stack merge, and a branch the restack moved is not handed to the arm bot in the same pass.

## 0.294.1

### Patch Changes

- df00d6d: A restart of the instance no longer ends a run that was in its first minute as "crashed: the pool restarted while it was running" while its worker carried on (A11-240). On start-up every run the queue holds as `starting` or `running` is looked up in herdr by its name: one herdr lists with a pane is adopted, a `starting` one included; one whose pane is gone ends "lost in a restart" and is queued again once if the board has no pull request on record for it. A run already marked crashed whose pane herdr lists `working` is taken back on the next watch pass. The card says which of these happened.

## 0.294.0

### Minor Changes

- d715cc3: A running run that waits on its own background work is no longer shown as Stalled while it waits (A11-236). A `working` outcome may carry `waitingOn` (the job) and `until` (an ISO time). An idle run whose pane shows a live shell or Monitor, or whose note names a `waitingOn`, reads "Waiting on background work for <time>: <job>" until `until`, or three hours after the outcome was written when it gives none, and `tickets.stallMinutes` does not stall it meanwhile. Past that bound, with no newer outcome, it is Stalled and the reason names the job. The worker brief and the shipped house notes show the new `working` shape. A run with no live work and no named job stalls exactly as before.

## 0.293.5

### Patch Changes

- b82367e: The code host contract is 1.17: `readCiRun(repository, runId)` is a new OPTIONAL operation that reads a workflow run (its status, conclusion, address, name and the jobs completed of all it lists), and the GitHub plugin answers it with `gh run view`. A plugin of 1.16 is read as one with no CI-run read. The board also gains, unused until the next release, the reads and the verdict for a worker's declared wait (`waitingOn` and `until` of a `working` outcome): nothing in a run changes yet.

## 0.293.4

### Patch Changes

- 3c8a26e: A reviewer for a repository with a long key starts. herdr refuses an agent name over 32 characters, and `reviewer-announcement-emulator-11` is 33, so no announcement-emulator pull request from #10 on was ever reviewed. One function, `herdrAgentName`, now names every herdr agent: a name herdr accepts is unchanged, a longer one is shortened to 32 characters or fewer with a hash of the full name, and the workspace keeps the full label the board and the terminal show. Every `agent` call (start, prompt, read, get, wait, send-keys) passes its label through it, and a refusal of the start quotes herdr's own reason (A11-241).

## 0.293.3

### Patch Changes

- e162036: A fleet box that differs from the pins manifest reaches the chairman's announcement channel (A11-205). A fifth incident source, `incident:fleet-drift`, reads `runs/fleet-drift-mirror.json`, the mirror `fleet-watch` writes of control's hourly `fleet:drift` record. It is open while the record lists a difference (or says the manifest could not be read) and names the boxes and the fields (`Windows`, `Edge`, `NVDA`, `Worker code`), never an address. Its `firstSeenAt` is the record's own start of the run, so the core's 30-minute hold-down counts from when the box began to differ, and it resolves, with one "cleared", when the record lists none. A missing mirror, a record the hourly check never wrote, and a mirror or a record more than two hours old read `cannot-ask`: no event, never a clear. `createReaders` takes a `fleetDriftPath`, which the host wiring points at `runs/fleet-drift-mirror.json` beside the fleet-watch state file.

## 0.293.2

### Patch Changes

- eb29529: A `Partial:` line that says nothing remains (`none`, `nothing`, `n/a`, `last step`, `nothing remains` and the like, in any case) is refused by `pr:open`'s and CI's `closes` report, which tell the worker that the last step closes the ticket: write the closing keyword and the key, and no `Partial:` line. The board reads such a line in a merged pull request as `Closes`, so the ticket is completed and the card shows no partial merge (A11-239). On agent-org#1877 (A11-219) the body said `Partial: none; this is the last step.` and the ticket stayed In Progress.

## 0.293.1

### Patch Changes

- d8af92a: The board catches a reviewer stopped on a Codex dialog (A11-221, step 2). The reviewer contract is now 1.6 and gains the optional `ReviewerPort.unblock`, which the pool calls for a started head with no posted review. The atomic reviewer reads the pane only when herdr lists the seat's agent `blocked`. If the dialog is Codex's "Trust this folder?" for a repository root that is one of `host.json`'s `clones`, it trusts the root in Codex's config and answers with `enter` (at most twice per seat and head); a trust dialog for any other root, a root it cannot read, an entry a person set to `untrusted`, and every other dialog get no key and are reported as stuck. A stuck reviewer shows `the reviewer stopped on a dialog it cannot answer: "<first line>"` on the pull request's review line, and the run that holds the pull request is handed to a person as Needs you with the same first line until a look finds no dialog. The reviewer's workspace is left open for a person to answer in herdr. A look that cannot be made (herdr does not list the session, or the pane cannot be read) is `unread` and keeps the last look's finding rather than clearing it. A reviewer of contract 1.5 reports no dialog.

## 0.293.0

### Minor Changes

- a48a9b6: An approved stacked pull request with its required checks green now reaches the merge queue with no person, even when it turned ready after its approval. GitHub refuses auto-merge for a pull request in a stack, so the arm bot merges the bottom open member of a stack with GitHub's stack merge (the previous release); the board now hands such a pull request back to the arm bot, once per head (and again after 15 minutes if it is still open), whenever its checks go green or its head moves after a member below it merged. The board never merges: it dispatches the arm bot's `arm-approved` job, which re-reads everything with its own token. When GitHub refuses the stack merge, the run's card shows GitHub's reason (`GitHub refused the stack merge of <pull request>: <reason>`) until the pull request's head moves, and then the board asks again; if the arm bot cannot be dispatched, the card says `The board could not hand <pull request> to the arm bot: <reason>` and the next sweep tries again. A pull request that is not in a stack is left to auto-merge, as before. The worker brief for a stacked step says no person is needed to merge it, and that a stack is never unstacked. The code host contract is 1.16: `stackMergeFactsOf` and `requestStackMerge` are optional, and a code host of 1.15 is read as one that asks the arm bot for nothing.

## 0.292.2

### Patch Changes

- b84cff7: `/api/queue`'s `update` now also carries `next`: the version an `agent-org update` is moving the instance to while it runs (the folder it is building, or the version `current` names once swapped and before the restart), read from the update's own lock and folders and null otherwise. A board page left open uses it to show the update in progress, instead of a plain "Reconnecting…", when the restart comes. Nothing the update does changes, and the current page ignores the field.

## 0.292.1

### Patch Changes

- d19e263: A run's queue entry now carries the numbered steps of its plan (`plannedSteps: [{ n, title }]`, read from the plan files when the run starts), the step it is on (`currentStep`) and where it ran (`worker: { instance, host }`), for the Run detail page (A11-219, step 1 of 2). A worker whose plan has numbered steps is told to write `currentStep` in its outcome file as it moves on, and the board reads it while the agent works; the outcome file accepts `currentStep` on every kind and refuses anything but a whole number of 1 or more. `/api/queue` sends all three.

## 0.292.0

### Minor Changes

- 0bfdd2d: `agent-org onboard` installs herdr when it is not on PATH, at the version the release pins (0.9.3, `TOOL_HERDR_VERSION`, held to `install.sh`'s `HERDR_VERSION` by a test), and says `✓ Installed herdr v0.9.3`. It runs the steps of herdr's own installer against the pinned entry of `herdr.dev/latest.json`, never the newest version, and checks the download's SHA-256 and that the binary prints the pinned version before it is put in place. It is the first step, before the profile, the clones and every write: when the install fails, onboard stops with `✗`, the exact command to run by hand and nothing written, run or started, and the herdr, instance, ui and terminal services are not started without herdr. A herdr that is already there is left alone. `install.sh` notes that onboard installs herdr when it is missing, and still ends OK. `doctor`'s `herdr` fix gives the command (onboard, and the pinned download for the machine) and its `herdr version` row compares with the pin: a different version warns with the pinned step in place of `herdr update`. Auto-update never installs, upgrades or restarts herdr.
- ce1bdfe: A finding the reviewer blocked on, answered without a new commit, is now re-reviewed on the same head. The board remembers the pull request description the reviewer started with, and re-reviews a blocked head when the description has changed since, or when the worker's account (or a person the org declares) replied after both the block and the last look. The reviewer is told the description's changed lines and the replies, and still reviews the whole diff. Before this, a finding fixed by editing the description left the pull request blocked until a person pushed an empty commit; and a reply from the workers' GitHub App never reached the reviewer, because `gh api user` spells the account `a11ign-workers[bot]` and GraphQL spells it `a11ign-workers`. A re-review waits for the end of the run's round and counts as one of the run's `MAX_FEEDBACK_ROUNDS` rounds, so a dispute ends with the run handed to a person and not in a loop. The reviewer contract is 1.5: `ReviewBrief.rereview.body` is optional, and a reviewer of 1.4 ignores it.

## 0.291.1

### Patch Changes

- 0365a0f: `agent-org start herdr` no longer ends silently with Node's "Detected unsettled top-level await" and exit 13 (A11-225): `start`, `stop` and `status` run through a new entry, `service-cli.ts`, so the move's dynamic import no longer waits on the entry's own `await`. `start herdr --move` now says each step as it finishes (unit registered, old server stopped, unit started, server answering in the unit) and ends on a result line, and a failing step names itself and its fix. Every `launchctl`, `systemctl` and `herdr` call, the unit start and the guard retirement have a time limit with a message. `start`, `stop`, `status` and `update` run through a wrapper that names the command if the process ever exits with its work unfinished.

## 0.291.0

### Minor Changes

- cd55052: `agent-org onboard` reads like a setup wizard. In every list, Space ticks and unticks the highlighted item and Enter confirms, the filtered list included (typing filters, and a space is never typed into the filter), and the list's last line says so: `↑↓ move · space select · enter confirm · type to filter`. The Linear key step is "Connect to Linear": it says the key is kept in the macOS Keychain (a private file on Linux), where to create one (Linear → Settings → Security & access → Personal API keys, with Read and Write access), asks for it at a prompt that does not echo, checks it against Linear at once and says whose account it is, and asks again for a key Linear refuses; where the key is kept is no longer asked (`--linear-keychain` and `--linear-key-file` still name another place), and the Keychain takes the key on `security -i`'s standard input instead of an argument. The clone confirmation lists the repositories by name with the path each goes to, each clone prints one ✓ or ✗ line when it ends, and the summary table is printed once. Each plugin is one ✓ or ✗ line in the setup words of its manifest's new optional `agentOrg.setUp` (`Linear connected as the tracker`, `GitHub connected as the code host`, `Board served on this machine`), a step may add a `summary` line of its own (`StepResult.summary`, an additive field of every contract), and onboard ends with `agent-org is set up on this machine.` or `agent-org is not fully set up: N steps above need fixing.` and the commands to run next. The internal wording, the clone commands, each service and doctor's whole report show with the new `agent-org onboard --verbose`. The exit status is unchanged.

## 0.290.4

### Patch Changes

- f644c9e: Registering a service on macOS no longer fails with `Bootstrap failed: 5: Input/output error` when its label is already loaded, so `agent-org onboard` can be run again on a Mac that has run it once (A11-224). `agent-org start <service>` and update's restarts go through the same routine. A label that is not loaded is bootstrapped, as before. A loaded one is kickstarted with `-k` when its plist is the text already on disk, and booted out, waited for (up to 25 s, polling `launchctl print`, because `bootout` returns before launchd has let go of the label) and bootstrapped when the plist changed. herdr is still only kickstarted without `-k`. Update's restart of a registered service that is not loaded now bootstraps it, and of one that is not registered says `agent-org start <name>` registers it. A launchctl failure names the service, the launchctl command and its error, and the one line that fixes it by hand (`launchctl bootout …; launchctl bootstrap …`), and no longer repeats launchctl's "Try re-running the command as root" advice. The systemd path is unchanged.

## 0.290.3

### Patch Changes

- 650540a: The atomic reviewer no longer stalls on Codex's "Trust this folder?" dialog in a repository it has not reviewed before (A11-221). Before it claims a head and starts Codex, it finds the review checkout's clone root (the root Codex resolves a worktree's trust to) and, when that root is one of `host.json`'s `clones`, adds `[projects."<root>"]` with `trust_level = "trusted"` to `$CODEX_HOME/config.toml` (else `~/.codex/config.toml`) if the config has no entry for it. The config is parsed to find an entry, the entry is appended as text so the person's comments stay, and the result is parsed again before it replaces the file by a rename; an entry that exists, `untrusted` included, is left exactly as it is, and a path the host file does not name is never written. A config that cannot be read or parsed refuses the start, naming the file. `agent-org doctor` gains a `codex trust` row that lists each host repository Codex does not trust, with the fix, and `agent-org onboard` gains a `codex trust` step that trusts every chosen repository when the reviewer is atomic. Adds the `smol-toml` dependency, used only to parse.

## 0.290.2

### Patch Changes

- 22f0b29: A planning run's plan that fails to attach to its ticket on a network error (`fetch failed`, a timeout, a reset) or a 5xx from the tracker is tried again by the board, after 5 seconds, 30 seconds and 2 minutes, from the files already in the plan folder, before it asks a person: the card says "attaching the plan (retry N)" meanwhile, and a fourth failure ends the run Needs you with "the plan could not be attached after 4 tries". A refusal the tracker answered with (a 4xx, a validation error) still goes to a person at once, naming it. The tracker contract is 1.7: an error `attachPlan` throws may carry the HTTP `status`, which the Linear plugin now sets (A11-216).

## 0.290.1

### Patch Changes

- df7ccbd: `GET /api/plugins` also answers the Claude Code plugins the host file lists in `tickets.plugins` (`claude`: each one's install, its fix sentence, the contract it declares and its contract rows) and how many plugins need attention (`attention`: agent-org plugins that failed or have a failing check, packages the registry refused, and Claude plugins that do not load, whose health is unknown, or that have a contract row). The answer to a plugin action names the backup the save kept (`backup`). Nothing else about the plugins, their checks or their actions changes (A11-201).

## 0.290.0

### Minor Changes

- ad8828e: A new-ticket request takes a placement, Auto or Manual (A11-199). `POST /api/writer` accepts `placement: "auto" | "manual"`. Under Auto the writer chooses the ticket's project, repository, goal, priority and parent from the request, and the priority is no longer fixed at 0 when the request names none (it is chosen from the tracker's numbers). Under Manual the writer uses each choice the request names as given, and chooses the rest; leaving a choice out means the writer chooses it, and `"none"` is a priority the person chose. A body with no `placement` is read as its choices imply (Manual when it names any of the five, else Auto), so a caller from before placement keeps its behaviour except that a request naming no priority now has the priority chosen for it. Anything else is refused with `placement must be "auto" or "manual"`, and an Auto request that names a choice is refused with `auto placement names no project, repository, goal, priority or parent: send placement manual to name them`. `/api/writer` shows each run's `placement` (a run stored before it is read by the same inference), and each ticket a run made carries its `title`, `priority` and `project` as the tracker held them. The request's limits move to `src/ticket-mode/writer-limits.ts`, which the board's page can import.

## 0.289.2

### Patch Changes

- 2246e94: `ticket:ui` keeps the last good read of each SSH remote connection's page reads, with the time it was read, in memory and in a mode-600 file per connection under the state directory, so it survives a restart. When it cannot reach that remote (the tunnel, the instance or the key), its 502 "cannot reach" answer keeps the same sentence and adds `lastKnown: { value, readAt }` for a read it kept. Local and https connections, writes and "not JSON" answers keep nothing. The new Atomaut board shows it as the Instance unreachable view (A11-195).

## 0.289.1

### Patch Changes

- 3939afd: `/api/settings` rows say which page of the Atomaut Settings split they are on (`page`: Models for the model and effort keys, Workers for the Workers group, Machine for the rest), and what each key is by default (`default`) and when a change is in force (`inForce`), in the words a review of a change uses. Nothing else about the settings, their review, save and restore changes (A11-200).

## 0.289.0

### Minor Changes

- 4876bb0: When main goes green again, the board brings each pull request it held as "red on main / not this run's" up to date with main, through the code host's update-branch and the workers' identity, with no worker turn, so their checks run again and the card says "main is green again: updated from main". The board now records which main check a held pull request waits on, and updates it only when main's head reports every check it is red on as passing: a failed read of main, or a check still running there, keeps the hold. A pull request with a red check of its own is not updated by this rule, a pull request that conflicts gets the existing conflict round, and one the host refuses is asked again on the next watch. The code host contract is 1.15: `DefaultBranchRed` gains an optional `passing`, and the base contract an optional `updateBranch`, which `plugins/github` implements as `PUT .../pulls/{n}/update-branch` with `expected_head_sha`.

## 0.288.1

### Patch Changes

- d65987d: The board page no longer shows a red error while `agent-org update` restarts the instance or the page's service: a read with no answer, or a 502 or 503 from a proxy, shows a quiet "Reconnecting…" line, tried again after 2 s, 4 s, 8 s ... up to 60 s, and the line clears by itself when the instance answers. The page also reads the queue again at once when its tab is shown or its window is focused, so a tab left open comes back to current state with fresh Open terminal links, and an Open terminal link older than 5 s reads the run's pane again when clicked. The board UI's `usePoll` does the same and reports `reconnecting`. Red stays for an error the server answered with.

## 0.288.0

### Minor Changes

- 4844aad: A plan claims the narrowest paths, and the board shows exactly what holds a run (A11-212). The planning brief, single and batch, now lists the paths every other queued and running ticket holds and asks for files or folders only that ticket writes into, per-feature folders and test data, no edit to a registration point another ticket prepared, an `## Overlaps that remain` section, and an integration point prepared in the plan of the ticket that creates it; a batch's `order.json` orders a ticket `after` another only for its code or a file both change, not for a shared folder. A plan that claims a directory another queued or running ticket also writes into is sent back once by the planner's Stop hook and refused on the board when it still does, naming the narrower paths (`claims-given.json` and `claims-retried.json` sit beside the run's outcome; a file claim is never refused). The card of a run held for an overlap names every path both touch, and flags a hold caused only by a folder claim as one to narrow ("Waits on A11-196 #12: both touch ui/src/shell/App.tsx; a folder claim, not a shared file: narrow A11-196's `ui/src/shell/` in its plan").

## 0.287.8

### Patch Changes

- 976c138: A disputed review reaches a person (A11-213). The atomic reviewer is given the ticket's explicit decisions (a `## Decisions` or `## Behaviour` section, or a line marked as the chairman's decision) and told that they override a general direction: where a rule it holds (such as "permissions only shrink") goes against one, it says so, quotes the decision, and does not request changes for it. The reviewer contract is 1.4 (`ReviewBrief.decisions`, optional). A review round whose worker judges a requested change wrong, or already settled by the ticket, replies on the pull request quoting the ticket and ends `needs-human` naming the pull request and the finding, and never ends `reviewed` while that review still blocks the head. The board stamps when it first reads a pull request changes-requested at a head (`PullHead.blockedSince`), and a finished run whose pull request has sat blocked for more than 30 minutes with no push and no run is handed back, so it reads Needs you.

## 0.287.7

### Patch Changes

- ee74c11: An unattended run now declines a Claude Code safety prompt raised by one of its worker's subagents, and by the main agent on Claude Code 2.1.310, which draws a bare `No`. The worker is told which subagent ran which command, the card names the subagent, and the worker brief says its subagents inherit the rule to guard every delete with `${VAR:?}` and never a bare `*` after `cd`.

## 0.287.6

### Patch Changes

- cbddd2d: The instance API's answers have named, exported types (A11-189), so the board UI's typed client (`ui/src/api/`) imports them and a server change that breaks the UI fails `tsc`: `ConfigView`, `QueueView`, `WritersView`, `TicketView`, `TicketsPageView`, `PickView`, `QueueChildrenView`, `ChoiceView` and `SavedChoice` from `ticket-mode/server.ts`, `ConnectionsView` from `ui-server.ts`, and `RunAction` from `board-view/pull-status-and-notes.ts`. Each is derived from the code that builds the answer. No route, status or answer changes: `/api/config` is built by a function of its own and `withTaken` is generic over the ticket it is given.

## 0.287.5

### Patch Changes

- b21e57d: A release now ships the board UI's build, and `install.sh` and `agent-org update` fetch it (A11-191, part of A11-187). `release.yml` gains two jobs after the release: `ui-build` finds the tag the push released, builds `ui/` at it and packs `agent-org-ui-<tag>.tar.gz` and its `.sha256`, and `ui-attach` adds both to the GitHub Release. A release that ships a build says so with `"agentOrg": { "shipsUiBuild": true }` in its `package.json` (this one and every later one). For such a release `install.sh` (a new step, `Downloaded its UI build`, and `curl` and `gzip` in its preflight) and `agent-org update` download the two files, check the tarball against the checksum, and unpack it into `versions/<tag>/ui-build/` before `current` moves, where `ticket:ui` serves it at `/next`. A checksum that does not match, or a release whose build CI has not attached yet, fails the install or refuses the move and leaves `current` where it was; the next `agent-org update` tries again. A release before the marker installs as it always did, with no download. When `update` finds nothing newer it gives the folder `current` names its build if its release ships one and the folder has none, so the first release that ships a build gets it on the host that installed it with an older `update`. `agent-org doctor` gains a `ui build` row that warns when the running version's release ships a build and none is found. `AGENT_ORG_RELEASES_URL` points both at another place to download releases from.

## 0.287.4

### Patch Changes

- 94c8f10: A plan that misses a blocker pull request is sent back once by the board, in the planner's own session, before it goes to Needs you (A11-207). On 2026-10-24 A11-179's plan missed seven A11-160 pull requests and A11-191's missed agent-org#1841, and each cost a person's turn to paste the address back. The planning brief now lists every blocker and every pull request of each, with its state, title and address, marks the ones the plan needs a line for (the merged pull requests whose findings the board read) and shows the exact line the check accepts. The planner's Stop hook runs the board's own check (`blocker-findings-check.ts`, now shared with the settle step) before the planner ends and, on a miss, refuses the stop once with the missing addresses; a second miss goes to Needs you, and the card names the missing pull requests and says one automatic retry was made. A blocker with no pull request needs no line. Tracker contract 1.6 adds the optional `titles` of a `Blocker`, which the Linear plugin fills from the pull request's attachment title.

## 0.287.3

### Patch Changes

- ffc26a2: `ticket:ui` serves the built board UI at `/next/` (A11-190), beside the board at `/`, behind the same browser pairing and the same `/api/connections` and `/c/<connection>/api/...` routes to each instance, so a page built there shows this machine's instance or a remote one as today's board does. It looks for the build in `ui-build/` beside the running version, then in the checkout's `ui/dist/`. A client-side route falls back to the nearest page above it, files under `_astro/` are cached for a year, pages and other files are `no-cache`, and a path out of the build is a 404. With no build, `/next` answers a plain 503 page saying the build is missing and how to get it, never a stack trace. `/` and `/api/*` are unchanged.

## 0.287.2

### Patch Changes

- c058573: A blocker with a live run holds the run it blocks, whatever its pull requests so far did (A11-206). On 2026-10-24 the board let A11-204 go because every pull request A11-183 had so far was merged, while A11-183's run was still running and its main pull request was not open yet. A blocker now holds while its ticket has a run that is queued, starting, running (planning, working, in a review round or waiting on a question) or parked on a question; a Talk session is judged by the finished run it resumes. A blocker whose merged pull request declared a `Partial:` line holds until a pull request with the closing keyword merges or the ticket is Done, and a blocker whose merged pull requests are not read yet holds until the next tracker sweep reads their bodies (`blockersDeclared` on the queued run, written by `learnFromBlockers` from the same `readMergedFindings` read). A11-154's rule stays: no live run and every pull request merged and read as complete lets the blocker go even with its ticket In Progress, and a code host that reads no bodies falls back to it. The card names the reason, such as "Waits for A11-183 (running)", "Waits for A11-183 (step 1 of 2 merged)" or "Waits for A11-183 (its merged pull requests are not read yet)".

## 0.287.1

### Patch Changes

- 49945bf: `install.sh` checks git, tar, Node and a way to run pnpm before it clones anything, and lists every problem at once with the command that fixes it for how Node was installed (Homebrew, nvm, fnm, or a download). pnpm 10.34.5 runs through the corepack beside node, else a corepack on PATH, else `npm exec`, and the dependencies line says which when it is not the usual one; `agent-org update` and `agent-org doctor` use the same order, so a Mac with Homebrew Node, which ships no corepack, installs and updates. The installer prints a header, one marked line per step, the outcome and the next commands, with colour only on a terminal, and ends `agent-org install OK: ...` or `agent-org install FAILED: ...` when its output is not a terminal. `--verbose` shows the mirror, the version folder and the current link (A11-185).

## 0.287.0

### Minor Changes

- 45b6cf0: At a terminal, `agent-org onboard` no longer asks for checkout paths one per line. Without `--repo`, it lists the GitHub checkouts in the folder it runs in (that folder and each folder one level down, matched by their remote), pre-ticked and named as GitHub names them, then asks `Add repositories not cloned here?`. A Yes lists your account and its organisations, then their repositories (type to filter), with the host file's repositories pre-ticked, and offers to clone each pick that has no checkout into that folder, showing the `gh repo clone` command first. A summary of each repository, its path and found, cloned or kept is printed before the host file is written, and a repository the host file already names is kept. Without a terminal, `--repo` and profiles work as before and nothing is prompted. The code host contract is 1.14: an optional `repositories` group (`readOwners`, `readRepositories`, `repositoryOfRemote`, `cloneCommand`, `cloneRepository`), which `plugins/github` implements through its own `gh` runner. The tool depends on `@clack/prompts` 1.8.1.

## 0.286.3

### Patch Changes

- a5d6fb4: herdr's `claude` and `codex` integrations are installed by every `agent-org onboard` (`herdr integration install claude`, then `codex`, one line each, also with `--no-terminal`), and the herdr web ui is installed at its newest release tag, never the default branch. Each `agent-org update` run now reads `herdr integration status` and re-installs either integration when it is outdated or missing, moves the herdr plugin agent-org installed (`devswha/herdr-web-ui`) to its newest release tag with `herdr plugin install <repo> --ref <tag> -y`, restarts only the terminal service when the web ui moved, and logs what it changed. `agent-org doctor` fails a `herdr claude integration` or `herdr codex integration` row that is outdated or missing, naming the command, and prints a `WARN` row (the exit code is unchanged) when herdr or an installed herdr plugin is behind its newest release. A herdr upgrade stays a person's step, because it restarts every pane; doctor prints the steps.

## 0.286.2

### Patch Changes

- 7206430: A merged pull request's own `Closes` or `Partial:` declaration decides whether its ticket is complete, not the outcome's `partial` (A11-181). On A11-155 the outcome's `partial` listed what was done while the body said `Closes`, and the board put the ticket back after the tracker's integration closed it. Once a run's pull requests merge, the board reads their bodies through the code host's `readMergedFindings` and records what they declare: `Closes <KEY>` drops the outcome's `partial`, a `Partial:` line (naming a plan step, or on a run with one pull request) replaces it, and a body that declares nothing leaves it. A run whose outcome has a `partial` is not put back or queued a next step until its bodies are read, and a disagreement between outcome and pull request is shown on the card, naming both. The worker's brief says `partial` names what is still owed and is absent when the body says `Closes`. A merged `Partial:` under a plan with no numbered steps now says to close the ticket and file what remains.

## 0.286.1

### Patch Changes

- d0a2606: The board shows Ready to merge only when every open pull request of a run is approved at its current head and its required checks are green there; a run whose feedback round ended `reviewed` and is not there yet reads Awaiting review and says what it waits on (review: none yet, checks red, checks running). A check that fails on the default branch too, or on another run's pull request that touches none of the run's files, starts no fix round and is named on the card as red on main / not this run's, with the ticket that owns it. The code host contract is 1.13.

## 0.286.0

### Minor Changes

- 73f72be: No file outside `plugins/github` calls `gh` any more (A11-160, step 9, the last): the 50 files that remained in `docs/gh-call-baseline.json` ask the code host's `rows` (contract 1.12) for what they need, by name, in seven new sections implemented in `plugins/github/rows/` (`pullwork`: `pr-open`, `pr-hold`, the branch tools, the Stop hook, the route guard; `audit`: the label audit, the stock and un-park readings, the work tick's heartbeat; `closing`: the closing of rows for a merged pull request, the settle and mismatch checks, the worker's state, the worktree removal; `classes`: the CI failure class, the class repeat, the hand-fix ledger, the confidence post, the tracker comment, the fleet nightly, the host kernel's comment; `queue`: the queue table, the stalled queue, the org watch and the trunk readings; `readouts`: the read-only reporters; `plumbing`: the tool-version agreement, the ledger's retry, the survey, the pool probe, the host check and the review eval). A caller that starts the program asks the code host for a runner with its policy (`runnerWith` now takes `env` and `inherit`). The three shell scripts that ran `gh` (`board-report-dispatch.sh`, `manager-spend-post.sh`, `trace-weekly-post.sh`) moved, byte for byte, to `plugins/github/host/`; run `host:install` to point the units at them. `docs/gh-call-baseline.json`'s `files` is empty and `gh-call-ratchet.test.ts` refuses any file outside the plugin that spawns `gh` or holds a `gh` call shape. Core's tests of these callers seed the fake code host's world (`tail.<section>`) instead of stubbing GitHub's answers.

## 0.285.0

### Minor Changes

- 90deefd: The board, the org-health and retro readings, the DORA reader, the trace, the chairman's watch and answers and the tmp prune no longer call GitHub from core: `src/board-*.ts` (data, discussion, document, report, schedule-liveness, snapshot, snapshot-scope, summary-check, truth-audit), `src/org-health/sweep-readings.ts`, `src/org-retro/`, `src/dora.ts`, `src/trace/` (freshness, haiku-tier-report, headless-pilot, publish, trace), `src/messaging/` (github-writer, watch, watch-list, reply-cli, placeholders) and `src/prune-tmp.ts` ask the code host's `rows` (contract 1.11) for what they need, by name, implemented in `plugins/github/rows/` (`board-rows.ts`, `health-rows.ts`, `dora-rows.ts`, `trace-rows.ts`, `messaging-rows.ts`). A caller that runs `gh` itself asks the code host for a runner with its policy (`runnerWith`, `asyncRunnerWith`: a working directory, a bound, a buffer, a hook's git variables taken off, a `guard` that is core's rule, such as the leak guard or the chairman's read-only allowlist), so the process is the plugin's and the policy stays the caller's; `PluginDeps` gained `execAsync` and `ExecOptions` gained `cwd` and `input`. The board's GraphQL documents moved into the plugin. `docs/gh-call-baseline.json` goes down by 24 files. The fake code host's world gained `reports` (`board`, `health`, `dora`, `trace`, `messaging`, `snapshot`), and core's tests of these callers seed it instead of stubbing GitHub's answers.

## 0.284.0

### Minor Changes

- 7cc934d: A partial plan step's merge no longer ends its ticket when the tracker's own integration completes it (A11-178). The tracker contract is 1.5: an optional `undoAutomaticCompletion(key, comment)` moves a ticket the integration completed back to the state it left and posts the comment, and leaves a person's completion alone (the Linear plugin reads the ticket's state history for who moved it); an optional `closingWords` of `Keywords` lists every word the tracker completes a ticket by anywhere in a body. When a finished run's `Partial:` pull requests merged (or it is a later step whose own pull request has not), and the tracker reads the ticket Completed, the board puts it back with a comment naming the merged pull requests, the step and what remains, and queues the next step in the same sweep; a later step is put back as its run starts. A run it could not put back reads Needs you with why, and the board asks again on every sweep. The `closes` report (`pr:open`, and CI's `acceptance` job) now reads the closing words anywhere in a body, and refuses a partial body with one next to its own ticket's key and any body with one next to another ticket's key, which is what completed A11-127 on agent-org#1827; the worker's brief says so.

## 0.283.0

### Minor Changes

- 4d53ed9: Wake, the claim and the filing of rows no longer call GitHub from core: `src/wake.ts` and six files of `src/wake/`, `src/wakes-per-row.ts`, `src/row-claim.ts` and the six rule files of `src/row-claim/`, the three files of `src/row-file/`, `src/claim-stall/`, `claim-label-strip`, `claim-provenance`, `row-reachability` and `duplicate-row` ask the code host's `rows` (contract 1.10) for what they need, by name, implemented in `plugins/github/rows/`. Each operation builds the argument list the caller built, so the call census and the ledger see the same calls; the decisions stay in core. A claim's `gh` is the code host's own runner behind the leak guard, not the `run` its caller hands it (`run` is `git` and the board snapshot only), so a test of a claim seeds the fake code host. `docs/gh-call-baseline.json` goes down by 23 files. The fake code host's world gained `wake`, `claim`, `filing`, `rules` and `misc`.

## 0.282.0

### Minor Changes

- a92dda2: The work gate no longer calls GitHub from core: the 19 files of `src/work-gate/` that held a `gh` argument list, a parse of GitHub's answer or the spawn of `gh` ask the code host's `rows` (contract 1.9) for what they need, by name (`labeledEventTimesOf`, `newestLabellerOf`, `commentActivityOf`, `rowTimelineOf`, `waitRefOf`, `pullsOfBranch`, `newestMergedPulls`, `commitShasOf`, `compareDiffOf`, `failingCheckNamesAt`, `mergeGroupRunsOf`, `readRequiredContexts`, `closedClaimedRowsOf`, `closedRowsCarryingLabels`, `commentOnRow`, `addLabelToRow`, `markPullReady`, `addRowToProject`, and the rest), implemented in `plugins/github/rows/gate-*.ts`. Each builds the argument list the gate built, so the tick's memo, budget and call census see the same calls; the decisions stay in core. The process the gate's executor starts is the plugin's: `ghWithin` keeps the bound and the line it tells over `rows.gateRun`, and `runBatch` keeps the memo, the budget and the chunking over `rows.runTogether`. `docs/gh-call-baseline.json` goes down by the gate's 19 files. The gate arms an ejected pull request with `armPullAuto`, whose `gh` arguments are in another order (`pr merge --auto --merge <n> --repo <r>`). The fake code host's world gained `gate` (a row's label history, the tracker's events, checks, runs, diffs, tags) and a comment's `author`. The plugin's `deps.exec` takes `killSignal` and `maxBuffer` and answers `signal` and `spawnError`, so a cut `gh` is killed with SIGKILL and fails as `execFileSync` failed it.

## 0.281.0

### Minor Changes

- 19e288d: Arming a pull request, guarding its merge and running the merge queue's dispatcher no longer call GitHub from core: `arm-pr`, `auto-arm-sweep`, `merge-guard` (with its lookups and the armed-race rule), `merge-queue` and `pr-armed-state` ask the code host's `rows` (contract 1.8), whose operations live in `plugins/github/rows/` (`armed-state`, `arming`, `sweep-reads`, `merge-guard-reads`). The decisions stay in core and call named operations (`readPullForArming`, `openBlockersOfRow`, `armMergeOf`, `readQueueSeat`, `requiredContextsOf`, `openPullsForQueue`, ...); `run` is optional on them, so a caller that has not moved still hands its own and one that has moved hands none. `CodeHost.armMerge` is real: it arms the merge, asks whether the pull request settled or was armed meanwhile when GitHub refuses, and reads it back. `runArmPr` and its helpers take a `run` of the form `(args) => stdout` (the leading command name is gone); `runMergeQueue` takes no `gh`; an unparseable list of open pull requests is now `could not ask GitHub for the queue` (exit 2) and not an uncaught throw. `ExecOptions.withoutEnv` takes variables off a plugin's program, so the merge queue's `gh` still runs without the git variables a hook sets. The fake code host's world models what arming and the guard read, `runArmPr` takes an optional `deliberate` verdict (default: the real one) so a test can stand in for the one verdict that reads GitHub's own JSON; and `docs/gh-call-baseline.json` goes down: seven files left it (the five callers, the armed-race rule and `host-drift-findings-and-notes.ts`, whose baseline entry was already stale) and two entries (`merge-guard/lookups.ts`, `ready-label-audit.ts`) are lower.

## 0.280.1

### Patch Changes

- ed3f442: CI's `closes` report (`ciClosesReport`, in `CI_BODY_REPORTS`) also passes a ticket-mode pull request's declaration: `Closes A11-127`, or `Refs A11-127` with a `Partial:` line. It read the first as MALFORMED and the second as MISSING, and ticket-mode `pr:open` refuses `Closes: none`, so no ticket-mode body could pass both (a11ign/a11ign#5713 failed `acceptance` this way). It reads a ticket with `pr:open`'s own grammar, now in the leaf `src/ticket-mode/ticket-references.ts` (`referencesIn`, `ticketClosesReport`), with the tracker's default words and any ticket-shaped name as the first word of a `Closes` or `Refs` line, and says which form it found. A closing line that names a row (`#N`), `none` or prose first is left to the row report, so a row that was tried and got wrong is not read past. `Closes #N`, `Closes owner/repo#N` and `Closes: none — <reason>` read exactly as before, and `extractClosesDeclaration`, which the readers of GitHub rows branch on, is unchanged. The cross-repo refusal's exit now names a ticket: a `Cross-repo-red: A11-123` line (a ticket key, read by its shape with no tracker read) clears it, and `#n` or `owner/repo#n` no longer does, since the GitHub rows it named are closed (`declaredRows` is gone and `declaredTickets` replaces it; the code host's `stateOfRow` stays in its contract, unused here). A pull request that newly reds the leg is still not armed without the line. A11-127.

## 0.280.0

### Minor Changes

- fa1c21a: Row mode's GitHub calls are now the GitHub plugin's (`plugins/github/rows/`), behind an optional `rows` group of code host contract 1.7: the GitHub adapter of the ticket port and the 24 files of reads and writes that `src/ticket-port/` held (rows by label and since a time, the merge queue, auto-merge, incidents, approvals, the board, comments, check runs, the pull request reads of the merge guard). Each operation moved unchanged and still takes the `run` its caller hands it, so the gate's timeout, memo and call census still apply; `src/ticket-port/<file>.ts` keeps a delegate with the old name and signature, so no caller changed. `src/ticket-port/` holds no `gh` call, and the call ratchet no longer exempts it. The fake code host has `rows` over an in-memory world, `repoViewArgs` and `repoCloneArgs` are required members of the code host (not row mode's), and a code host's `rows` say whether they act through the caller's `run`. A program that reaches the rows with no activated code host loads the host file's by `require` (`activate-host-sync.ts`), and a code host with no `rows` is refused by name. `docs/gh-call-baseline.json` does not rise.

## 0.279.1

### Patch Changes

- f43b823: The reviewer starts once the checks the base branch REQUIRES have settled green, and a failing check that is not required no longer holds it: the GitHub plugin reads which checks are required (`isRequired`, from the branch's rules and rulesets) when the checks are not all green, and the reviewer's brief names the checks left red. A multi-step ticket's run holds only its current step's paths (the `### Step <N> of <M>` section of its plan) and its open pull requests' files, not the whole plan's, and a queued later step contests only its own step's paths. A pull request whose body says `Partial: step N of M` is reviewed against that step's section of the plan and the ratchets' direction, with the ticket's Done-when named as the last step's. The code host contract is 1.6 (`ReviewState.unrequiredRed`) and the reviewer contract is 1.3 (`ReviewBrief.step`).

## 0.279.0

### Minor Changes

- e31adf6: Merged work completes its ticket without a person (A11-173). A review round's `done` on merged pull requests completes the ticket (with one still open it ends as the round's `reviewed` and completes on the merge), and a `done` drops the run's `partial`. A Completed run's card says `completed: <PRs> merged`. The After-merge lines of a merged run's ticket are posted once as a comment (tracker contract 1.4, the optional `comment`) and listed on the board under "After-merge checks" with who runs each, so such a run is Completed and never Needs you. A `Partial:` line with no step number, on a plan with more numbered steps, queues the next step: the board counts it from the run's record or the plan file, and says so on the card, in the log and in the next step's brief. The worker's brief says `partial` is build work a later run does, never an After-merge line, and that pull requests finishing a ticket together each say `Refs` with no `partial`.

## 0.278.1

### Patch Changes

- 7a370e5: Ticket mode answers a Claude Code safety prompt on an unattended run instead of leaving it waiting for a person (A11-174). When a running agent sits on a permission or confirmation prompt (a dialog that asks `Do you want to ...` and offers `No ... (esc)`, such as the "Dangerous rm operation on possibly-empty variable path" prompt), the pool presses Esc, which is the prompt's No and never Yes, then tells the agent in one message which command was refused and why: for the empty-variable warning, to guard variable paths with `${VAR:?}`. The card says "A safety prompt was declined automatically: <command>" in place of "Waiting on a person". A run gets three declines; a fourth prompt, any dialog the pool does not recognise, and a talk session are left for a person, and the card says "Waiting on a person: <first line of the dialog>". Every unattended brief (plan, batch plan, worker, review, publish and writer) now carries the rule to guard variable paths.

## 0.278.0

### Minor Changes

- 8fb4511: Ticket mode's reads of a red check (the log of the job behind it, and the rerun of its failed jobs), the reviewer's claim on a head and the verdict door every reviewer posts with are now the GitHub plugin's (`plugins/github`), behind code host contract 1.5: `readCheckLog`, `rerunFailedChecks`, `readReviewClaims`, `writeReviewClaim` and the optional `verdictDoor`. The pool, `ticket:review` and the atomic reviewer no longer hold a `gh`; the claim protocol (`claimHead`) stays core's. `src/reviewer/pr-review-verdict.sh` and `install-reviewer-bin.sh` moved to `plugins/github/reviewer/` unchanged, bar the path its fallback reads the project declaration from (a comment and two lines); the host's install and `host:check` take the door's paths from the code host. Because those lines differ, the door installed at `~/reviewer/bin/pr-review-verdict` reads `DRIFTED` in `host:check` until `agent-org host:install` copies the new one over it (the installer keeps the old beside it). `docs/gh-call-baseline.json` loses `src/reviewer/pr-review-verdict.sh`; nothing rises.

## 0.277.2

### Patch Changes

- 45ec139: A review claim GitHub refuses to take no longer blocks reviews silently or for good. `agent-org doctor` now asks the `reviewer` App (which writes the claim) for its "Commit statuses" write permission and the `scheduler` App (which lists it) for read, by reading each App's installation, and names the exact permission to grant when one lacks it (`commit statuses reviewer`, `commit statuses scheduler`). A claim that fails is not recorded as started: the next sweep tries the head again and `ticket:review` can start it once the claim succeeds, its pull request's line reads `cannot claim for review: <GitHub's reason>`, and the board shows one warning for all such pull requests. An instance that is the only one (no other instance's `agent-org/review` status seen on any head within the lease) starts the reviewer anyway when the write was refused after a clean read, and the board says `reviewing without a claim`; with a second instance in sight it does not. The claim's read now goes past the `gh` wrapper's read cache, so a claim written as one App is seen at once when read as another, and `onboard` retires the hand-set `gh-read-cache-off.conf` drop-in, which `doctor` fails while it stands. The reviewer plugin contract is 1.2: `start`'s answer may carry `unclaimed`.

## 0.277.1

### Patch Changes

- c6b9c78: A batch planner that hands tickets back keeps its terminal open for the person: each ticket it asked about or wrote nothing for waits (Needs you) on the batch's one pane, its card says "Planned together with A, B, C: answer in the batch's terminal", and every one of those cards links to that same pane, where the planned tickets have already left. When the person answers there and the run writes `planned` again, the tickets it still holds are settled the same way. A parked pane is never closed as a "leftover" by a queued round or Talk, which waits for the person instead. Talk opens one pane for a run, and for a batch's tickets together, and shows "Talking" on the card, not Planning; pressing it again does nothing on the board and the page goes to the same named tab.

## 0.277.0

### Minor Changes

- 5934e0b: A plan is stamped with the text of its ticket and written again before its worker starts when the description changes (A11-167, ADR 0005); every brief says which text of the ticket it carries; a change while a worker runs is sent to it; and a dependent's planner is given what its blockers' merged pull requests found. Tracker contract 1.3 adds `updatedAt`, `texts` and `detachPlan`, and code host contract 1.4 adds `readMergedFindings`; both are optional.

## 0.276.0

### Minor Changes

- 696015b: Updates apply within minutes while agents run (A11-169). herdr, which holds every worker's pane, runs in a service of its own (`agent-org-herdr.service`, launchd `io.github.agent-org.herdr`) that the instance and the terminal `Want=` but nothing restarts with them; `agent-org start herdr --move`, run once at a quiet moment, moves a server that runs outside it and retires the `KillMode` drop-in and the gh-wrapper watchdog, and `doctor`'s `herdr scope` passes only for a server in the unit. Each release installs into its own folder, `<agent-org home>/tool/versions/<tag>`, built from a bare mirror, and `tool/current` names the newest; `install.sh` makes this layout, and the first `agent-org update` from a checkout install rewrites the units, the launcher and the host file's `tool` once. A run's hooks and commands name the folder it started on, recorded at each start and round, so an update leaves live runs on their version (`doctor` lists each run's), and folders are pruned once no live or parked run names them. The auto-update timer runs every ten minutes and the deferral is gone. A release whose changeset's first line starts `Breaking: ` drains instead: no new run starts, the Board says so, and after `tickets.updateMaxDeferHours` the live runs are stopped and re-queued onto the new version. The conventions plugin's refresh no longer waits for a quiet moment (`plugins-deferred.json` and the `plugin refresh` row are gone); `doctor` fails a `plugin copy` row when a refresh rewrote a folder a live run uses.

## 0.275.0

### Minor Changes

- 2698661: Ticket mode: a ticket whose plan has numbered steps queues its next step by itself. A worker begins a `Partial:` line (and its outcome's `partial`) with `step <N> of <M>`; when that pull request merges, the board replaces the finished run with a queued one for step N + 1 on the same plan (a fresh worker whose brief lists the steps already merged), and the card says `step 1 of 9 merged; step 2 queued`. A merged `Partial` run is no longer read as Completed: where no step can be queued (it names no step, the last step, or one not past the last merged) it reads Needs you with the reason. The last step's `Closes` pull request ends the ticket as before.
  
  A ticket is taken by another instance only when that instance's claim says so. The tracker contract is 1.2: the optional `claim` and `claims` record and read the latest claimant of a ticket, which the Linear plugin writes as a comment `agent-org: claimed by <instance>.<install id>` when a run starts on it. A ticket In Progress after this instance's own finished run, or with no claim at all (moved by hand, or by an instance from before this release), is no longer taken, so it can be queued. Before the queue refuses a ticket as taken it reads the ticket and its claim again, so one moved to Todo since the list was read is queued, and a tracker that cannot be asked answers 503 instead of "another instance holds it".

## 0.274.0

### Minor Changes

- acc319e: The `gh` routing wrapper every agent runs through (`host/gh`), its renderer and the rules about writing it, the App-token minter and the authoring switch's script are now the GitHub plugin's (`plugins/github`), behind an optional `wrapper` group of the code host contract (version 1.3). Core's `host:install`, `host:check`, the tick's re-render and the instance's start-up check ask the activated code host for the wrapper's text, its install target and its refusals (a wrapper that names no App never replaces one that does, A11-84), and still write the file; a code host with no `wrapper` installs none. The wrapper is the template it was byte for byte, but its minter and authoring-switch script now live in `plugins/github`, so an installed wrapper reads `DIVERGED` until the instance restarts (its start-up re-renders it) or `agent-org host:install` runs. Doctor's `gh wrapper` and `app token <role>` rows moved into the plugin's section with their words, a `wrapper roles` row compares the roles the installed wrapper routes to an App with the roles `host.json` declares, and the App-token rows now run on a ticket-only host too. Onboard's step that copies the reviewer App's key into `<AGENT_ORG_HOME>/apps/` is the plugin's, and a step that throws refuses onboard by its sentence. A plugin is given `place`: where the host file says the machine keeps what a wrapper is rendered from. `docs/gh-call-baseline.json` loses `host/gh`; nothing rises.

## 0.273.0

### Minor Changes

- a2a20aa: A reply to the reviewer's `changes requested` review now gets one re-review of the same head, with no new commit. When the board's own account (the run's worker) or a person the org declares answers the review in a comment, a review, or a review-thread comment, the pool starts the reviewer once more for that head, with the replies in its prompt; the head is recorded in `reviewers.json` (`rereviewed`) before the start, so it happens once however many replies follow. The board says `re-review asked by reply at <head>`. An approval that names the standing review clears the block; a re-review that stays `not convinced` is refused by the verdict door at an equal patch, as before, and is not read as a verdict that failed to post. Every ticket-mode reviewer prompt, the first review's and the reprompt's included, now carries the ticket's `## Done-when` section (from the run that holds the pull request) and the rule that a Done-when line under "After merge" is not a merge condition: the review checks that the pull request names how and by whom it will be run. The code host contract goes to 1.2 (`readReplies`) and the reviewer contract to 1.1 (`start` and `reprompt` take a brief); the bundled GitHub and atomic plugins are at those versions. The review claim lets a re-review claim a head after its verdict.

## 0.272.0

### Minor Changes

- cdbcc3b: The **publisher** and the **reviewer** are now bundled **agent-org plugins**: `plugins/slack` (the publisher, contract 1.1) and `plugins/atomic-reviewer` (the reviewer, contract 1.0, named `atomic` through the new optional `agentOrg.name` of a plugin's manifest, so no live host file changes). No concern's code is built into core any more: the built-in rows and the pin that kept core on them (`CORE_RUNS`) are gone, and "none" is the absence of an enabled plugin. `agent-org plugin list|install|enable|disable|uninstall|config` and the Settings page's Plugins section manage both with no core change. The Slack plugin brings the settings `run`, `model`, `effort` and `connectors` (their schema entries moved into its manifest), the `post-pr-to-slack` skill (the hook reads it from the manifest, as data, and refuses it to every run but a publish run), two doctor rows (the run names `{prs}` and `{dir}`; the connectors are a non-empty list anchored at `^mcp__`) and an onboard step that asks for the run and the connectors. The publisher contract goes to 1.1: `agent()` names the publish run's model and effort, which the plugin owns. The atomic reviewer plugin brings the gate's codex reviewer (its port, seats, claims and verdict files moved out of `src/ticket-mode/reviewer-port.ts`; the gate itself stays core's and reaches the plugin through `deps.reviewing`), the doctor rows `reviewer gate` and `codex`, and an onboard step that says what is left of Codex. `ticket:review` starts the enabled reviewer, and refuses by name, with the enable or install command, when there is none.
  
  **Reviews required** is a per-machine setting of the reviewer concern, `tickets.providers.reviewer.required`, valid under any provider (`none` included). Absent, it is true when the block (or the old `tickets.reviewer`) names a reviewer plugin, enabled or not, and false when it names none or there is no block: the machine that runs the atomic reviewer requires it, and the one where people review does not. Required and the reviewer off (none, switched off, or one whose gate does not load): the Board shows the banner "Reviews are required and the reviewer is off", each open pull request's line says "waiting on the reviewer (off)", and `agent-org doctor` fails with `agent-org plugin enable atomic` (or `install`). Not required and no reviewer: each run's open pull requests say "awaiting your review", and nothing else is shown. Disabling the reviewer stops new starts only (a reviewer still running finishes and posts); enabling it resumes on the next board start, with a reviewer on the current head of every open pull request, once per head. A publisher that is installed and disabled hides the Publish buttons and says "publishing off" on each run Ready to merge; enabling it publishes nothing retroactively. `plugin config atomic required=false` sets the key; uninstalling the reviewer keeps an explicit one.

## 0.271.0

### Minor Changes

- b712273: The Settings page has a **Plugins section**, onboard **installs and enables** the plugins it chose, and doctor prints **a section per plugin**. The page lists every concern (Tracker, Code host, Publisher, Reviewer, Exposure, Messaging) with each plugin's name, agent-org's version, its contract version and its state in words (`enabled`, `disabled`, `not installed` or `failed`). It is its own call (`GET /api/plugins`), so the rest of the page is drawn while a plugin's checks run, and a failed call is said inside the section only. Enable, Disable, Install and Uninstall (`POST /api/plugins/action`, local instances only) are the plans of `agent-org plugin`, written through the one writer: the readers' verdict, the backup and the `base` check against a concurrent change all hold, the only tracker and the only code host cannot be disabled (the control is drawn off with the CLI's own sentence beside it), Uninstall and an Install that replaces another plugin ask first, and the switch keeps the settings both plugins declare. Configure opens the plugin's own settings from its schema, edited in place as before; `provider` and `enabled` are shown by the state and the controls. **A secret is never typed in the page**: a plugin that needs one shows the exact command that sets it with a copy button (a manifest's secret setting must declare `setCommand`, or the registry refuses it by name), and has no Install button but its install command. A required concern with no plugin enabled says "No tracker enabled: the board cannot run" (or "No code host enabled: …") with the command; an optional one says "None" with how to add one; a plugin that failed to load is a red row with doctor's reason and fix, word for word.
  
  **Onboard installs and enables what it chose.** A fresh machine ends with explicit `linear` and `github` blocks (`provider` and `enabled: true`), and with one for each optional concern whose choice is not `none`, so `agent-org plugin list`, `disable` and `config` and the page read them; it says `installed linear as the tracker` before it runs that plugin's steps, and keeps a key the host file already holds. A profile's `provider` is checked against the registry (a bundled plugin of the concern, not a fake, plus `none` for a publisher or reviewer) and the questions offer the registry's plugins; the profile keeps schema 1 and its block shape. **Doctor prints a section per plugin**, in concern order, each headed `tracker: linear (enabled, contract 1.1, plugins/linear)` with the plugin's checks beneath and the concern's row closing it; the machine's checks come before the sections, and the exit status is unchanged.

## 0.270.0

### Minor Changes

- 39eac4d: The exposure and messaging are now **agent-org plugins**. `local` (the concern's default: the board listens on loopback and serves nothing) and `tailscale` (the board's page and the worker terminal served on the tailnet with `tailscale serve`, never Funnel) are the bundled exposure plugins `plugins/local` and `plugins/tailscale`, behind the exposure contract (now 1.1), and `telegram` is the bundled messaging plugin `plugins/telegram`, behind the messaging contract (now 1.1). Core asks the activated exposure for the board's name, the `Host` and `Origin` values it answers to, the terminal's address and the serve calls, in `ticket:serve`, `ticket:ui`, `ticket:pair`, `agent-org start` and `stop`, and for the event receiver's Funnel path (`src/event-tunnel.ts`) and the trace pages' address (the kernel notes); the `tailscale` command is run in `plugins/tailscale` and nowhere else (`src/plugins/boundary.test.ts` refuses it, a tailnet host name and `api.telegram.org` anywhere in core). The tailnet doctor rows moved into the Tailscale plugin with their names and words, and so did onboard's Tailscale warning (now three steps: installed, operator, ports). The loopback exposure adds the rows `local ports` and `local terminal`; the messaging plugin adds the rows `telegram token file` and `telegram chat`, which are what `messaging:check` checks.
  
  **Switching exposure is `agent-org plugin enable local` plus a restart.** `enable <name>` of a plugin the concern's block does not name now switches the block to it when the block names another plugin of that concern: it keeps each setting both plugins declare (`port`, `uiPort`, `terminal`), drops the rest (`tailnetPorts`) and a `terminal` that is the outgoing plugin's own tailnet address, and says which. The plugin it leaves is RELEASED first (a plugin's optional `release`), while it is still the enabled one and after the readers have accepted the change: Tailscale removes the two `tailscale serve` entries it holds for this board, and no other, and a release that cannot (Tailscale is not running) refuses the change by name and writes nothing. `disable`, `uninstall` and `install --replace` release the same way. The line that says what must restart now names the instance, the page and the terminal. The Tailscale plugin's `tailnetPorts` entries now name the right services (the page and the terminal).
  
  **Messaging is written by `agent-org plugin`.** `install`, `enable`, `disable`, `uninstall` and `config` of `telegram` change the primary project's `project.json` `messaging` key through the Settings page's path, which keeps its place (A11-157 Decision 7); the key takes `enabled` (absent is true; `false` reads as off and keeps every setting). `reply-cli`, `watch`, `listen`, `route-guard` and `decision-confidence-post` build the provider through the registry; `messaging:pair` stays the core's command and calls the plugin's `pair`; the listener's offset file is the core's (`src/messaging/offsets.ts`). The `messaging:pair` package script now runs `src/messaging/pair.ts`. A provider the registry does not hold is refused by name; the old `KNOWN_PROVIDERS` list is read from the catalog. `agent-org start` and `agent-org stop` are asynchronous inside and unchanged outside. No host file changes meaning: a host with no exposure block, or with `tickets.serve`/`servePorts`, resolves to the bundled plugins as before.

## 0.269.0

### Minor Changes

- b57b614: GitHub is now a bundled **agent-org plugin**, `plugins/github`, behind the code host contract (version 1.1), and ticket mode's reads of a pull request go through it: the feedback on a run's pull requests and the account the workers act as, the reviewer's reading of a pull request (its head, reviews, trust and whether its checks settled) and its state, a repository's open pull requests, and the stacked-pull-request retarget sweep. The stacking-extension doctor rows (`gh stack` and `stacked pull requests`), onboard's step that installs the extension, and what `agent-org update` keeps true for it moved into the plugin with their words unchanged, and `ticket:stack-live-check` now runs from `plugins/github`. Core loads the enabled code host once at start (`ticket:serve`, `ticket:review`), imports no plugin's code, and builds its tests on `fake-codeHost`. The contract grows by `readPullFeedback`'s list of accounts whose feedback is ignored besides the board's own (the reviewer's); a plugin may export `keep` (what `agent-org update` keeps true), and is given the host's `clones`, `policy` (what core decides about checks and the reviewer's trust) and an `env` for a program it runs. The built-in `github` row and its pin are gone. `docs/gh-call-baseline.json` and its ratchet now cover `scripts/`, `plugins/` and every shell script, and exempt `plugins/github/`: the rest of A11-160 moves the remaining GitHub calls in, one pull request at a time, and the baseline only goes down. No host file changes: `provider: "github"` and a missing code host block both resolve to the bundled package.

## 0.268.0

### Minor Changes

- ba3a4c3: Linear is now a bundled **agent-org plugin**, `plugins/linear`, behind the tracker contract (version 1.1). Its GraphQL client and key reader, the doctor rows of its key and its MCP (`tracker key`, `linear mcp`), the onboard steps that store the key and register the MCP for Claude Code, its connector patterns, its settings schema (the Settings page draws the same tracker rows) and the tools a new-ticket run files with (create, attach, the priority numbers, how a created key is read back) moved out of core. Core loads the enabled tracker plugin once at start (`ticket:serve`, `pr:open`), imports no plugin's code and names no Linear endpoint or MCP tool, and `src/plugins/boundary.test.ts` refuses both. The tracker contract grows by `tooling.writer` in a plugin's manifest, and the registry reads `tooling.connectorServers`. `agent-org plugin disable linear` is still refused while it is the only tracker, and a fake plugin (`fake-tracker`) can no longer be installed or enabled on a host. No host file changes: `provider: "linear"` and a missing tracker block both resolve to the bundled package.

## 0.267.0

### Minor Changes

- 8d1ead9: Every external concern of ticket mode is now an **agent-org plugin**: a code module behind a versioned contract (tracker, code host, publisher, reviewer, exposure, messaging), found in a registry and loaded only when enabled. `agent-org plugin list|install|enable|disable|uninstall|config` manages them and writes `tickets.providers.<concern>` through the Settings page's own path (your notes and layout kept, a refused file never written, `host.json.bak` beside it). `tickets.providers.<block>.enabled` is new (absent is true, so no host file changes): disabling the publisher publishes nothing, disabling the reviewer starts none, and disabling the exposure serves the board on loopback only. The only tracker and the only code host cannot be disabled or uninstalled, by name. A plugin that implements a contract major this agent-org does not read is refused by name at start and in `agent-org doctor`, which also names each plugin, says whether it is disabled, runs an enabled bundled plugin's checks and shows messaging. Today's providers stay in core as built-in plugins, so no live host file needs a change; each moves into `plugins/<name>` in its own release.

## 0.266.0

### Minor Changes

- e6b7e86: A red check on a pull request the board holds now starts a fix round by itself, once for each head, for a run Ready to merge, one that ended needs-human, with no outcome or crashed, and one parked on a question: the round's brief names each failing check and the error lines of its job's log, and the jobs behind a failed `gate` in its place. A check that failed for an infrastructure reason (a lost runner, a rate limit, a GitHub 5xx or a network error) is rerun once and named on the card instead, and red again on that head it is named for a person. At the board's 3 rounds any such run is handed to a person and reads Needs you. Respond to review works on any finished run with a pull request open, whatever its outcome, closes a parked run's workspace first, acts as Approve on a draft, and says why when it cannot act. A blocker lets go once its pull requests have merged, whatever state its ticket is in. A round and a Talk never share a Claude session: one waits for a working agent that holds it, closes a leftover that is idle first, and a Talk is refused while a round is queued or running (A11-154).

## 0.265.4

### Patch Changes

- 8a01ed6: A finished run now settles from its own pull requests whatever its outcome was: merged, it is Completed and its ticket is moved to done (a run declared partial keeps its ticket open); closed unmerged, it is Cancelled. A `needs-human` run whose pull request was pushed to after the run ended, or approved at its head, reads Awaiting review with "Answered: awaiting review" or "Approved" instead of its old question, which stays under "The question it asked". The pool records the head of each open pull request when a run ends and on each watch. A conflict a stacked run records with its blocker's branch clears once its pull requests are mergeable, and a card says a note once (A11-153).

## 0.265.3

### Patch Changes

- 012a0c4: `agent-org ticket:capture <route> --size 1280x800` captures a page of the board as a PNG: it starts this checkout's instance and board on free ports from a throwaway host file, pairs a headless browser the way a browser pairs, opens the route at the size, and removes everything it started. `agent-org onboard` installs both Chromium builds, and the system libraries when it can, and `agent-org doctor` fails with the install command for whatever is missing. A worker whose change alters a page of the board captures it, and shows the image in its pull request, when `tickets.capture` is true.

## 0.265.2

### Patch Changes

- 9123818: The board no longer moves a worker's `outcome.json` aside when a person answers its parked run or talks to its finished run. It writes a stale mark beside the file instead, and the Stop hook reads the outcome once and judges one written at or before that mark as no outcome, so the worker writes a new one before it stops. A worker that writes its outcome and stops is never told to write it again, even while the board's watcher runs. The only move that remains is a Grill run's question, which waits while its Stop hook is reading the outcome (A11-152).

## 0.265.1

### Patch Changes

- 39f3b94: A stacked run follows its blocker's moved branch by a merge, not a rebase: agent-org merges the blocker's branch into the run's own branch and pushes it plainly, with no force-push. A merge that conflicts is aborted and starts the run's conflict round, which merges the base in and resolves it, instead of handing the run to a person with "a person resolves it" (A11-150). The board shows "Resolving a conflict with NBF-1 in <file>" meanwhile, and past the round cap it names the cap.

## 0.265.0

### Minor Changes

- 38ad451: Two instances on one project start one reviewer per new head. Before a reviewer starts, the instance claims the head on GitHub with a commit status `agent-org/review` that names the instance and the time; an instance that finds another's live claim starts nothing, and `ticket:review` says which instance holds it. A claim older than the 60-minute lease with no verdict is taken over, and the board says so. The verdict door sets the claim to the verdict when the review posts. The instance's name is the new `tickets.instance` setting, which defaults to the machine's host name.

## 0.264.0

### Minor Changes

- 74d2b9b: `agent-org onboard --profile <name>` sets up a fresh machine from a saved answer file, which holds no secret: the provider blocks, the repositories, the conventions plugin (added from its repository and installed for every session), the worker and review notes, the reviewer's GitHub App, and the exposure. It asks only for the Linear key and the reviewer App's private key. Doctor checks Codex under the atomic reviewer. The hand-set `gh-wrapper-watchdog` and the herdr `KillMode` drop-in are retired on Linux once their replacements are proven, and doctor no longer advises `KillMode=process`. `agent-org update` refreshes the conventions plugin.

## 0.263.1

### Patch Changes

- 677fbc1: The Settings page groups its settings by provider: one collapsible section for each provider and one for the conventions plugin, with the machine's plumbing in a `Machine` section that starts closed. Each setting is one line that says whether it is `Editable` or `Read-only`, its explanation sits behind a `Details` disclosure, and a search box filters the settings by key or description. Editing is as before.

## 0.263.0

### Minor Changes

- c8834d1: The ticket board's settings are grouped into named provider blocks under `tickets.providers`: `tracker` (linear), `codeHost` (github), `publish` (slack or none), `reviewer` (atomic or none) and `exposure` (local or tailscale). Each block reads only its own settings, and a block left out takes its provider's default, which doctor says. The old keys still work for one release, as aliases: doctor names the place each one moves to, and `agent-org doctor --fix` moves them, keeps a backup of the host file beside it, and writes nothing unless the moved file reads the same settings. The Settings page edits a provider's values; a provider is chosen through `agent-org onboard`.

## 0.262.0

### Minor Changes

- 5df9e4e: `tickets.designTools` says whether a machine gives its workers a design tool. Step 7 of every worker's brief told it to decline a design gate's check with "unattended worker, no design tool access", which is right for a machine with no design tool and wrong for one that allows a design connector in `tickets.connectors`: its workers declined the `nbl-ui` design gate and shipped UI with no design check. With `designTools: true`, step 7 has the worker do the check (read the design's values, measure its result, look at the design) and decline it only when a design call is refused, quoting the refusal. Absent or false keeps the old text, so no other machine changes. The key stays in `host.json`, as a machine fact, in the plugin transition (`docs/plugins-versus-host-json-keys.md`). It has a row in the Settings page, in "Plugins and connectors", with a switch.

## 0.261.1

### Patch Changes

- 531673b: The page's proxy passes Talk to it on to an instance. Its allow-list of run actions (`remote-proxy.ts`) did not name `talk`, so the button answered "POST /api/queue/PA-492/talk is not passed on to an instance" through the page, while the board's own route worked. A new test reads every action the page labels and checks the proxy passes it on, so the next action cannot be left out.

## 0.261.0

### Minor Changes

- 3cd4845: A finished run has a **Talk to it** action on the board: it opens the run's own saved session in a new pane, in the browser terminal, so a person can message the agent. It answers a planner's question that no terminal could reach before (a batch planner's `QUESTION.md` was closed with its workspace), and it takes a problem with a draft pull request to the worker that wrote it. The session is resumed with `claude --resume`, so the agent has everything it knew, and a prompt tells it a person is here, to wait for them and to hold its outcome as `needs-human` meanwhile, which parks the run with its terminal open as any run handed back is. The run it replaces goes back on the board as it was when no session can be found or the pane fails to start. Not offered for a run that concluded (`checked`, `done`, `planned`), was stopped, is completed or canceled, or already has its terminal open.
  
  Every action and link on a run is now an icon, with a tooltip saying what it does and its words kept in the page for a screen reader: Remove, Stop, Retry, Close, Approve, Respond to review, Talk to it, Start anyway, Dismiss, Apply edit, Discard edit, Open terminal, each pull request, and the Slack message.

## 0.260.9

### Patch Changes

- c37f2a9: `agent-org doctor`'s `ticket writer` check passes or fails from the skill the enabled plugin declares in its contract, not from the words of `tickets.writer.run`. A skill the writer's plugin does not provide as its writer fails it, with the fix the plugin's contract row gives. A writer whose plugin declares no contract passes, and its detail says the skill is not checked against a contract. The notes on a mode word and on draft wording are gone (A11-139).

## 0.260.8

### Patch Changes

- 80348b9: A ticket whose Acceptance, Done-when or Open-check still leaves a decision open cannot be queued: Pick shows "Needs a decision" with the open line and disables its Select, and Grill settles the decision in a terminal and writes the answers into the ticket. A ticket that changes a screen also needs its behaviour grilled first. A worker never starts on such a ticket and never settles a product decision itself: it ends needs-human with the one question, and the planner's check refuses a plan that records a product decision as made without asking.

## 0.260.7

### Patch Changes

- db5ff4d: A reviewer now starts on every new head of every open pull request the org holds, once its checks settle green, whatever state its run is in: running, `needs-human`, or no run at all, and whoever opened the pull request. Before, only a pull request of a run that ended ready was reviewed, so a fix pushed after "changes requested" was never re-reviewed until `ticket:review` was run by hand. A head with a reviewer or a posted review is still never started twice. `ticket:review` records what it starts in the memory file the pool reads, and says when a head is already reviewed or already has a reviewer. The board shows each open pull request's review state at its current head, beside a run's question, and lists a pull request no run has in a "Pull requests" section.

## 0.260.6

### Patch Changes

- 997ebd3: The README's ticket-mode key table now links each key to its entry in `src/ticket-mode/config-schema.ts`, and each key is described once, in the schema. The facts only the README held (a placeholder's meaning, what an absent key does, an example value) moved into the schema's words, so the Settings page shows them. The canary and revert steps for the keys that have them moved into a short list under the table.

## 0.260.5

### Patch Changes

- 88ce900: The Settings page's Plugins section draws each contract mismatch the check finds as a row, naming the plugin and the host key it does not meet, under a label that says what the rows are. A plugin whose contract matches, or that declares none, draws no row, and an instance that sends no contract draws none.

## 0.260.4

### Patch Changes

- da663ca: `agent-org doctor` checks each plugin `tickets.plugins` names, as a worker's session gets it: one line per plugin, ok when it loads and its declared contract matches the host's keys, and a failure named with the plugin when it does not load or a contract row does not match (A11-140). It reads the same record the Settings page and the run start read, so the three cannot disagree. A contract row about a plugin the host does not enable is listed in `plugin contract`. When Claude Code's install record cannot be read, each plugin is shown as not checked, which does not fail.

## 0.260.3

### Patch Changes

- 9b9e1a6: A ticket run's start waits for its new pane's shell instead of failing the run. herdr refuses `agent start` with `agent_pane_busy` until the pane's shell is at its prompt, and the pool started the agent about 0.2 seconds after it created the workspace. On a loaded host the shell was not ready in time, the start failed, and the run was marked `crashed` with its workspace closed (VE-48 and VE-68, 2026-10-20). A start refused with `agent_pane_busy` is now tried again every 500 ms, up to 30 tries, in the same workspace. Any other refusal fails at once, as before, and a pane that never comes up still fails the run after about 15 seconds.

## 0.260.2

### Patch Changes

- 7aad47e: A plugin may declare its agent-org contract in `metadata.agentOrg` of its `.claude-plugin/plugin.json`: the contract major and the agent-org range it works with, the skills it provides for `planner`, `writer` and `prReview`, and the connectors and commands it needs. `pluginProblems` reads the contract of each plugin a session loads and returns one row per mismatch with the host's keys: a contract major this agent-org does not read, an agent-org version outside the range, a needed connector `tickets.connectors` does not allow, a needed command not on the path, a host key that names a skill the plugin does not provide or a plugin `tickets.plugins` does not enable, and a `tickets.plan` that does not match the plan file the planner writes. A run start is refused with each row's sentence, as it already refuses a plugin the session does not load, and the Settings page reads the same rows. A plugin that declares no contract, and a contract that matches, are unchanged.

## 0.260.1

### Patch Changes

- 5913d61: `ticket:review` and the tickets' reviewer start a reviewer for a pull request of a repository the host clones (`clones` in `host.json`) under the primary's owner, with no entry in the project's `code`. The reviewer checks out in that clone and its verdict posts to that repository (a11ign/agent-org A11-128). Before, it was refused as "not a repository the project declares". A repository neither declared nor cloned is still refused, naming both `project.json` and `host.json`.

## 0.260.0

### Minor Changes

- 8d7e09a: The Settings page now changes values the schema describes in the machine's `host.json` (including its `tickets` block) and in the primary project's `.agent-org/project.json`. A change is checked by the same readers that load the file before anything is written, and a value they refuse is not written: the page shows the reader's message, which names the field. Before a save the page shows each key's old and new value and when it takes effect, and asks to confirm; a key whose wrong value can break the board asks for a second confirmation that names what it can break. Each save first copies the file to a backup beside it and then replaces the file in one step, keeping its prose keys, its key order and its layout. The page can restore the backup. A secret's path can be changed; its contents are never read or written from the page, and a remote instance offers no edit.

## 0.259.0

### Minor Changes

- f26e49c: Ticket mode's Settings is a page at its own address, `#/settings`, in place of the dialog. It describes every key the machine's `host.json` (and its `tickets` block) and each project's `.agent-org/project.json` accept: what the key is for, its value, whether it is enabled, disabled, not set or at its default, and which file the value comes from, with what breaks when it is wrong. A key file or secret path shows its path and whether the file exists, never its contents. A file the tool refuses shows its refusal, and the rest of the page still renders. The plugins section says whether a worker's session would load each plugin, and the connector and deny rules are said in plain words. The editable controls (the new-run, planning and ticket-writer model and effort, and workers at once) keep their behaviour. The page reads `GET /api/settings`, which is read-only.

## 0.258.4

### Patch Changes

- 98891c5: New ticket's writer runs the create-ticket skill in full in both modes, and files its own ticket and attaches its plan through the tracker's tools (A11-135). The board no longer makes tickets from draft files: it reads the run's outcome, checks each key it names against the record the hook kept as each ticket was created, reads each ticket back from the tracker, and shows it as a link. The writer may create one ticket with no `id` and attach files to a ticket it created; the hook refuses an update, a `blocks` relation, an attachment to any other ticket, and an eleventh creation. A build worker is refused every filing tool by name, and the refusal says to use New ticket.

## 0.258.3

### Patch Changes

- a278b32: A Grill new-ticket run whose agent ends its turn on a question is Waiting for you, not failed: its card shows the question, its terminal stays open until you answer there, and the run resumes. It fails only when its agent exits, or when nobody answers for 4 hours. A worker link whose run has ended says so, with a link to the run on the board, instead of spinning.

## 0.258.2

### Patch Changes

- 134f556: Ticket mode finishes the conflict round and the overlap wait A11-82 left open (A11-125). A run the board handed back at its round cap for a conflict now gets a Respond to review round that merges its base in first, as a feedback round does, and never rebases or force-pushes. A plan's `## Paths` section is the one list of paths: the overlap wait reads it, and `pr:open` checks a pull request against it as its Region, with a plan written before the section still read by its prefixed `## Region` lines. A run's pull request files are recorded the moment its run ends, so a queued run that shares one waits from then, and a run whose files are not read yet holds its repository until a watch reads them. A plan the tracker cannot give holds only its own run, which says why it waits, and the other runs start. A run Blocked only on an overlap offers Start anyway, which starts it beside the run it overlapped and records the override on its row. The shared `create-ticket` plan template's `## Paths` section is not in this repository and is handed over in the pull request body.

## 0.258.1

### Patch Changes

- 2b172f0: New ticket has two modes and no review screen (A11-124). Quick runs unattended and the board creates the ticket from each draft when the run ends; Grill opens the run's terminal at once, the writer asks its questions there one at a time, and the board creates the tickets when the grilling ends. The draft-review view and its Approve, Approve and queue and Discard buttons, and their routes, are removed: a person creates nothing by approving a draft. The instruction in `tickets.writer.run` no longer names a mode, because the board passes the mode to the run (`{mode}`, or the brief). Duplicates the writer found are named in the new ticket's description. A run an older board left for review is failed, and no ticket is made from its drafts.

## 0.258.0

### Minor Changes

- 78adaaa: The Pick view has a project sidebar in place of the Projects chips. It shows one project at a time, with its open-ticket count, and the Assignee, Priority, Plan and Goal filters count that project's tickets. The project you choose is remembered; a choice saved before this change is not carried over, since the Pick view no longer keeps several projects at once.

## 0.257.1

### Patch Changes

- 4091a85: Ticket mode's Settings page chooses the ticket writer's model and effort, beside the worker's and the planner's, with the same choices. A choice is stored in `choice.json` as `writerModel` and `writerEffort`, wins over `tickets.writer.model` and `.effort` until it is cleared, and the first option of each, Host default, clears it. It applies to the next New ticket request with no restart: each request is stamped with the model and effort it runs on, the run starts on that stamp, and its card shows it. A request queued before this change, with no stamp, starts on the host file's values.

## 0.257.0

### Minor Changes

- 1ede42f: A worker's outcome file that does not match its contract is refused at the Stop hook, which names the field the contract wants and what the file wrote in its place (`ready-pr needs prs: [{repo, url}], you wrote pr`), so the worker fixes it in the same turn. The pool reads `pr` as a string for one pull request, the near miss, and names the field in any other refusal instead of quoting the first 200 characters of the file. A finished run whose outcome file was unreadable is read again when the file changes, so a corrected file clears Needs you without a Dismiss. The worker brief shows one full example of each outcome kind it may write. A11-118.

## 0.256.1

### Patch Changes

- 4481b02: Every ticket read from Linear works again. The stacking release (#1772) asked Linear for `project { summary }`, which is the Linear MCP's name for a project's short text. Linear's GraphQL API has no such field on `Project` and answers 400 `Cannot query field "summary" on type "Project"`, so the Pick list, the queue refresh and every other ticket read failed. The query now asks for `description`, which is that text, under the name `summary`, so nothing downstream changes. A test checks every query that reads a project, and the fix was run against a real workspace.

## 0.256.0

### Minor Changes

- 590ae88: A host can name commands that must pass before a ticket run starts: `tickets.preflight`, a list of `{ name, run, timeoutSeconds }`. While one fails, no ticket run starts and every queued one stays Queued, and the board shows a notice with the command's name and the first line it printed, so a worker is never started into a failure it cannot fix. A pass stands for a minute, a failure is tried again after a minute, and the pool never runs one command twice at once. Publishing and the new-ticket writer are not held. `agent-org doctor` runs each command and reports it, with its output. agent-org knows nothing about what a command checks. Without the setting, nothing changes: no command runs and no run is held.

## 0.255.0

### Minor Changes

- da87b5e: Ticket mode stacks a blocked ticket on its blocker's pushed branch, not only on an open pull request (A11-116). A run starts on top of a blocker once that blocker's branch is pushed in the repository the run works in, with or without a pull request, and its pull request is based on that branch. A ticket's repository defaults to its Linear project's, read from the `github.com/<owner>/<repo>` address in the project's summary, unless the planner names another; the board says "the worker chooses the repo" only for a project with none. When the blocker's branch moves, agent-org rebases the stacked run onto it once its worker has stopped, from the commit it was branched at, and a rebase that conflicts is left to a person. A Blocked run says why it waits.

## 0.254.5

### Patch Changes

- f30a831: The Pick view opens on the key's own open tickets again when `tickets.pick` is absent or `"assigned"`, and still reaches everyone else's. A11-108 had made that default read every open ticket the key can see, so the page could filter it by assignee. On a workspace of NetBox Labs' size that list is 19 MB and takes 53 seconds, past the page's 30 second and 8 MB limits, so the board showed no tickets and no queue and said it could not reach the instance. The instance now answers `/api/people`, a small read of who holds the open tickets, which the Assignee row counts from, and `/api/tickets?assignee=<person, unassigned or anyone>`, which reads one scope a page at a time. The page reads another person's tickets, Unassigned or Anyone only when it is chosen, and each page joins the list as it arrives. A team or a project in `tickets.pick` still lists every open ticket of it at once. A board on an older instance reads as before.

## 0.254.4

### Patch Changes

- 609628e: `agent-org doctor` no longer fails the `gh wrapper` check on a host file that declares no `primary` project. A machine that runs only the ticket board has no project to render a wrapper from, so the check said "field `primary` REFUSED: it is missing" and `doctor` could never pass there. It now reports the check as not applicable. A host that declares a `primary` is checked as before.

## 0.254.3

### Patch Changes

- 9735702: A ticket worker's `pr:open` runs on a machine that declares no project. A host file with `tickets` and no `primary` made every worker's `pr:open` refuse with "host.json has no primary field", so no ticket pull request opened since v0.232.0 made `pr:open` the workers' route. A run with `AGENT_ORG_TICKET` set on such a host now loads with no project, board or tracker, and asks for no `.acceptance/` file or acceptance report, because no project's CI reads one. Its Region, changeset and `Closes` checks are unchanged, and a host that declares a `primary` is unchanged. `pr:open` also takes its diff against the branch `origin/HEAD` names rather than `origin/main`, so a repository whose default branch is `develop` can be checked.

## 0.254.2

### Patch Changes

- 9a86022: The ticket board no longer holds a queued run for another ticket's `.acceptance/` or `.changeset/` files, which are named by ticket, so two tickets in one repository start together when their source files differ. A pull request whose file list was cut short holds only the files it listed, and a queued run that touches none of them starts. The board shows such a cut list as a note on the queued run, and still names the path and the ticket when a shared source file holds a run back.

## 0.254.1

### Patch Changes

- 7fd1ba3: Production code no longer takes a boolean parameter that selects between two behaviours: each such function is now two named functions, or takes the fact its boolean carried as a named property. `clean-code/no-flag-arguments` is an error in `npm run lint`. Behaviour is unchanged.

## 0.254.0

### Minor Changes

- 1738994: The Pick view has an Assignee filter beside Projects, Priority, Plan and the label rows (A11-108). It chooses the signed-in person (the default, so the list is unchanged until the filter is used), Anyone, Unassigned, or each other person with an open ticket, each with its count. A ticket that is not in the signed-in person's own list shows its owner on its row, so it is not queued by accident, and the counter and the empty state name the chosen scope. The list is read once, with every open ticket's assignee, and filtered on the page, so no request is made per person. `tickets.pick` keeps its meaning and sets the default: a team or a project starts on Anyone. A tracker that cannot say whose key it is lists everyone's tickets, and says why in the row's title.

## 0.253.1

### Patch Changes

- 28c160b: Ticket mode retargets a stacked pull request to the repository's default branch when the pull request its base is merged into merges and its branch was not deleted, so the stacked one no longer stays aimed at a dead branch (a11ign/agent-org#1749). The board's run says `Needs retarget` for a base whose branch is gone with nothing merged on it, and for a retarget GitHub refuses, and the worker brief tells a stacked worker to expect a stale base. The stack step asks for a pull request, not a draft pull request. `onboard` and `update` keep the `github/gh-stack` extension a worker's `gh stack link` needs installed for the workers' account, and `doctor` checks it and names a repository GitHub refuses stacked pull requests for (A11-106).

## 0.253.0

### Minor Changes

- 1954323: Ticket mode's board has a New ticket button on a machine that names `tickets.writer`: a person's request runs a short writer run of the ticket-writing skill, which leaves drafts for review. Each draft is shown editable on the board, with its duplicates linked above its buttons, and Approve, Approve and queue, or Discard. Only an approved draft creates a ticket, through the tracker with the instance's key, assigned to its user so it shows in Pick, with its project, goal, labels, priority, parent and relations. A machine that names no `tickets.writer` shows no New ticket button, and nothing changes for it. The writer's tracker access is read-only, and the routes work through remote connections and the tailnet-served board. A11-94.

## 0.252.0

### Minor Changes

- ac018cd: Ticket mode: a worker whose ticket needs no code and whose Done-when items all hold ends its run with `{ "kind": "done", "reason": "...", "evidence": ["..."] }` (A11-91). The board moves the ticket to its team's completed state, posts the reason and the evidence on it, and shows the run Completed. A `done` with no reason or no evidence is `needs-human`, naming what it lacks, and so is one for a planning or review run, a ticket with open sub-issues, or a tracker that cannot complete it. `checked` is unchanged: the ticket stays open. The worker's brief says when to write `done` and when `checked`. A worker may also propose an edit to its ticket's title or description on `done`, `checked` or `needs-human`: the board shows the proposal beside the current text, and writes it only when a person clicks Apply edit, refused if the ticket changed since the worker read it. Discard drops it.

## 0.251.0

### Minor Changes

- 56553b0: `agent-org ticket:pair` pairs the worker terminal as well as the board. With `tickets.serve` set and `tickets.terminal` on this machine it prints the board's code and then the terminal's, from herdr web ui's own `pair` run with the terminal service's variables, so no path is typed; `--terminal` prints the terminal's alone and `--board` the board's. A paired browser that follows a run's "Open terminal" link is redirected, with a terminal pairing code in the address, when this machine's terminal can mint one; otherwise the link goes out plain, as before. `onboard`'s last message, `doctor`'s new `pairing` check and the README say how to pair a new device for both.

## 0.250.0

### Minor Changes

- 56ec401: The hourly `agent-org update` held every new release back for as long as any run was live, so on a busy host the install never moved (the agents host sat on v0.243.0 while v0.248.0 was out). A live run now holds a release back only while a restart would interrupt a worker: when herdr's server is inside the instance's cgroup (checked from `/proc` and systemd, or the launchd job's process group on macOS) and an agent is mid-tool-call. Otherwise the move goes ahead, and the reason is logged on one line. A hold lasts at most `tickets.updateMaxDeferHours` (2 by default, a whole number of 1 or more) from its first deferral for that release, then the update goes ahead. `--force` is unchanged.
  
  Each run writes `<home>/update-status.json`. `doctor` reads it for a new `update lag` check (how many releases behind the install is, since when, and what it is deferred for; it fails past the defer limit plus an hour) and a new `herdr scope` check, which fails when a herdr server still inside the instance's cgroup would take every worker down with a restart, and prints both fixes.

## 0.249.1

### Patch Changes

- 9fccbd8: agent-org lints its code with ESLint and `@george2f/eslint-plugin-clean-code`, the recommended Clean Code rules, all at `warn` except two that have no hits. `npm run lint` runs it over `src/` and `scripts/`, and CI's new `lint` job runs it and `gate` requires it. The workers' brief asks for lint beside the tests and typecheck, so a fix is linted before it is pushed. ESLint, `typescript-eslint` and the plugin are pinned exact.

## 0.249.0

### Minor Changes

- e7b874e: A ticket worker's pull request now names its ticket with the tracker's closing keyword (`Closes <KEY>` for Linear) when it completes the ticket, and with the non-closing one (`Refs <KEY>`) plus a `Partial: <what remains>` line when it is partial. `pr:open` refuses a body that links its ticket only with the non-closing keyword unless it says the pull request is partial, so a completed ticket no longer stays In Progress after its pull request merges. The board also completes the ticket itself when a completing run's pull request merges and its body did not, and says so on the ticket. The brief, `pr:open` and the board read the tracker's keywords through the ticket source, with `Closes` and `Refs` as the default. A11-92.

## 0.248.0

### Minor Changes

- 4e49023: A parked run whose pull request conflicts with its base is resumed now. A run that parked on a question (`needs-human`), or ended with no outcome or crashed, is not watched, so the board left its pull request alone. A conflict is a state the worker can clear by itself, so one that is CONFLICTING or DIRTY closes the parked workspace and queues a review round that resumes the same worker, which merges the base in. Its new feedback does not wake it: only a conflict does, and within the same cap of three rounds. A run the tracker completed or canceled, or whose pull requests all merged or closed, is left alone.
  
  Review briefs also tell the worker what to do when no check has started on its head commit: read `mergeable` and `mergeStateStatus` first, and merge the base in when the pull request conflicts. GitHub runs no `pull_request` workflow on a conflicting pull request, so a worker no longer parks as "CI never started" and asks a person to re-run CI. The tests carry `A11-89` in their names.

## 0.247.0

### Minor Changes

- af537f2: A new setting, `tickets.prReview`, names the skill a ticket worker runs on its whole diff before it pushes or opens a pull request, such as `"a11ign:clean-code-review"`. When it is set, the worker's brief has it run after the last commit, with the repository's checks re-run after each fix, and the pull request's body records it in a `Pre-PR review:` line that `pr:open` checks. The ticket hook refuses `gh pr create`, `pr:open create` and `git push` until that skill has run since the last commit, and it logs each review and commit in a file beside the outcome file, which no worker may write. A review round is gated the same way. With the setting absent, nothing changes: the brief, the hook and `pr:open` behave as before.

## 0.246.0

### Minor Changes

- 3f1c876: The board can be served on your tailnet. `tickets.serve: "tailscale"` serves the page and the worker terminal with `tailscale serve`, on `tickets.servePorts` (`9443` and `9444` by default), and never with Funnel. `start` and `onboard` set the entries up after their checks pass, `doctor` checks them, and `stop` removes only the two entries this feature made, leaving every other serve and Funnel entry on the host alone. The page accepts this machine's MagicDNS name as its `Host` as well as `127.0.0.1`, and the board hands the page the tailnet address of the terminal. Browser pairing is unchanged. Without `tickets.serve`, nothing changes. A11-87.

## 0.245.0

### Minor Changes

- a6e833a: A worker may end its turn on `working` only while its session has live background work that will wake it: a background shell or a Monitor. The stop hook reads that from the session's transcript and refuses `working` with nothing running (`nothing is running that will wake you; wait in the foreground or arm a Monitor on the process`), and a transcript it cannot read is allowed out loud. The board reads the pane's status line (`· 1 shell, 1 monitor`): a run idle with no background work for three minutes is marked stalled `background work gone` and told once, `your background work is gone; check it and carry on`, instead of waiting thirty minutes. A11-31 started `pnpm fleet:patch` detached and wrote `working` with nothing to wake it, so it would have sat In progress until the thirty-minute stall flag, which only flags it. A detached process wakes nothing, so the worker brief now says to arm a Monitor on its PID or its log.

## 0.244.0

### Minor Changes

- 9093f08: The host's `gh` wrapper now has one writer, and that writer refuses a wrapper that names no GitHub App while `host.json` declares one, or that would drop the Apps an installed wrapper already names. On 2026-10-17 a wrapper with an empty App table replaced one with four, and no App token was minted for any role for an hour and twenty minutes. `host:install --allow-no-apps` is the one way past the downgrade guard, for a host that really dropped its Apps. A tick that is refused says so as a note and writes nothing.
  
  `doctor` checks the installed wrapper against the one `host.json` declares, and mints a token for each declared role, naming the minter's reason when one fails. The instance checks the wrapper at start-up: a divergence is logged as an error and re-rendered through the same writer, and a role whose mint fails is logged on every start. Ticket workers may not write the host's `gh` or `agent-org` in its bin directory, by a file tool or a command, and may not run `host:install`. The tests never write the real home's bin directory.

## 0.243.0

### Minor Changes

- 8c5679a: A ticket-mode reviewer's verdict is no longer lost when its post fails. The verdict door (`pr-review-verdict`) posts once more when the reviewer's App token was not minted or was rejected (HTTP 401), and exits `6` with the cause when that second post fails too. The ticket pool checks, after a reviewer has ended, that its review is on its pull request: one that is not gets its verdict file posted again through the door, with the token minted first, up to three attempts per head (remembered on disk), and a reviewer that wrote no file is prompted once. A verdict that still is not posted is said on the run, as `verdict not posted: <reason>`, in the log and on the board. A11-83.

## 0.242.1

### Patch Changes

- eb3dea5: The tmp janitor classifies the fixture families that now fill `/tmp`. The timer's run found nothing to remove on 2026-10-17 (`0 classified path(s)`) while `/tmp` held 6,939 entries, because the test suites of this host's other repositories write their fixtures there and `FIXTURE_PREFIXES` named only agent-org's own. The list now carries those prefixes, grouped by the repository that makes them. The removal budget, the pause, the niced unit and the one-hour window are unchanged.

## 0.242.0

### Minor Changes

- af5797a: Ticket mode no longer leaves a run stuck when its pull request turns conflicting after a sibling merges. The feedback watch reads each finished run's pull requests for a merge conflict (`mergeable` or `mergeStateStatus`, where GitHub says it, not while it is still computing), and a conflicting one resumes the same worker as a review round: the worker merges the base branch in (never a rebase, never a force-push), resolves each conflict keeping both changes, re-runs the checks, pushes, and replies saying which files conflicted. It counts toward the round cap of three, and a run already Ready to merge or awaiting review is reopened for it. Draft pull requests get no round.
  
  Two queued runs in one repository that touch the same path no longer start side by side. A plan's `## Paths` section (`repo:path` bullets, a trailing `/` for a directory) and the files each open pull request changes make a run's footprint, and a queued run waits as Blocked, saying "Waits on A11-81 #1736: both touch pool.ts", until the run holding the path has its pull request merged or closed. Runs that share no path, and runs in different repositories, still start together. The planner's briefs ask for the `## Paths` section, and a batch planner orders tickets of one repository that touch the same area with `after` in `order.json`.

## 0.241.1

### Patch Changes

- a791430: Ticket mode's reviewer workspaces are closed once their verdict is posted, and a pull request that has merged or closed has its reviewer workspace and its `~/reviews/<seat>` checkout removed, so the tickets session no longer holds a workspace for every merged pull request. A checkout with uncommitted changes (mutation leftovers, say) is reported in the log with the paths it had, then removed. A head that moves still starts a fresh reviewer, and a reviewer is still never started twice for a head while its pull request is open; a pull request GitHub shows merged or closed is not started (A11-81).

## 0.241.0

### Minor Changes

- 3f22808: `pr:open` checks a ticket-mode run's pull request against its ticket, read through the tracker, where it read a GitHub row and so refused every pull request a ticket worker opened (A11-31's worker could not open its PR on 2026-10-17). The Region comes from the ticket's description and its plan files, the body names its ticket with `Refs <KEY>` or `Closes <KEY>` in place of `Closes #N`, the owner is the run itself, `tickets.drafts` decides whether the pull request opens ready or as a draft, and a changeset or a `no-release:` line is required where the repository has changesets. A ticket worker's brief now says to open its pull request with `pr:open`. A GitHub-row create is unchanged. (A11-74)

## 0.240.0

### Minor Changes

- 30068e3: Ticket mode puts a ticket back in the tracker state it had before the board moved it to `tickets.workingState`, when its run ends without a pull request: a run that is stopped, crashes or checks its ticket, a queued run that is removed, or a parked run that is dismissed. Before, such a ticket stayed "In Progress" in the tracker with no run doing the work. A run that needs you keeps its ticket In Progress while it is parked, and Dismiss puts it back. A person who has moved the ticket since is left to it, and a restore the tracker refuses is logged and tried again on the board's next refresh.

## 0.239.0

### Minor Changes

- a774bca: A batch planner can say a ticket waits for its blocker to merge rather than stacking on the blocker's open pull request: `"wait": "merged"` beside `after` in its `order.json` entry. The ticket stays Blocked, and the board says "Waits for NBF-1 to merge", until the blocker's pull request merges, then it starts on the default branch. Without the field a ticket stacks as before (`"wait": "stacked"` says so explicitly), and any other value refuses the whole order. The batch planner's brief says when to choose each: stacking for code that builds on the blocker's diff, merged for work that needs the blocker's change live. A11-77, after the board started A11-44 on a blocker's open pull request its plan said to wait for.

## 0.238.0

### Minor Changes

- b61109b: A ticket-mode worker that ends a turn while its own background work is still running (a shell, a Monitor or a task that will wake it) writes `{ "kind": "working", "reason": "..." }` instead of `needs-human` (A11-80). The Stop hook accepts it once, and refuses a later stop on the same file so a woken worker says how the run stands. The pool keeps the run running, holding its slot, with the reason as its latest note; the outcome it writes next replaces the note and ends the run as usual, and a parked run that writes `working` is live again. A run idle with no newer outcome for the new `tickets.stallMinutes` (default 30, refused by name unless a whole number of 1 or more) is marked Stalled on the board, without being ended or prompted. The worker brief says to use `working` only while its own background work is genuinely running, never to park a question.

## 0.237.0

### Minor Changes

- bf59b16: Ticket mode's Pick view filters by label group. The source port carries each ticket's labels with their group (`labels` on `Ticket` in `src/ticket-mode/source.ts`, optional, so a tracker without labels needs nothing), and Linear reads them, with each label's parent, in the same Pick request. Pick shows one row of chips for each label group among the listed tickets, named after the group (a "Goal" group gets a "Goal" row), plus a "Labels" row for labels in no group when there are any; each works like the Projects row (All, several at once, AND across rows), is remembered in the browser, and offers "(no <group>)" for the tickets not yet labelled. Each ticket row shows its group labels as small tags. The decisions are pure functions in `src/ticket-mode/label-filters.ts`, which the board's page service sends as `/label-filters.js`.

## 0.236.1

### Patch Changes

- 4065398: Restarting the ticket instance no longer interrupts its workers (A11-78). Under systemd the instance started ticket mode's herdr server inside its own service, so `systemctl --user restart` (which `agent-org update` and the hourly auto-update run) sent SIGTERM to the server and every worker in it; herdr then resumed each worker with "Interrupted · What should Claude do instead?". The server now starts in a scope of its own (`systemd-run --user --scope`), a starting instance answers start dialogs only on runs it started itself, a reviewer is recorded before it starts and adopted when herdr still lists it, and `agent-org update` defers with `deferred: N runs live` (exit 0) while the instance has a live run, unless `--force`.

## 0.236.0

### Minor Changes

- bb63f4c: Ticket mode no longer queues a parent ticket (A11-76). The Pick list's read carries each ticket's open sub-issues (Linear `children`, not completed, canceled or a duplicate) in the same request, as `Ticket.children` on the tracker-agnostic source port. The page marks a ticket with open sub-issues as a parent, counts them and gives it no checkbox; it offers "Queue its children" instead, which calls the new `POST /api/queue-children` (also passed on over SSH and https by `remote-proxy.ts`). That route queues the open sub-issues in their "blocked by" order, or in identifier order with a note where the tracker gives none. `POST /api/queue` refuses a parent with a 400 naming its open sub-issues (`refuseParents` in `queue.ts`). A ticket whose sub-issues are all done or canceled is an ordinary ticket again.

## 0.235.0

### Minor Changes

- 2945773: `agent-org onboard` now makes ticket mode work out of the box on a new macOS or Linux machine. Each of these steps was done by hand on the agents host on 2026-10-17:
  
  - **Web terminal (A11-66).** Onboard installs bun into `~/.bun/bin` when the machine has none. It downloads the release zip and reads it with node's `zlib`, so it needs no `unzip` and no `sudo`. It installs the herdr plugin `devswha/herdr-web-ui`, writes `tickets.terminal` when that key is absent, and starts a new `terminal` service. The service runs the plugin's supervisor on `127.0.0.1` for `tickets.herdrSession`, as a launchd agent or a systemd user unit. It sets `HERDR_SOCKET`, which is the variable the plugin reads.
  - **Linear for workers (A11-71).** With a readable key, onboard registers Linear's MCP for Claude Code at user scope, authenticated by the key. It adds Linear's read and comment tools to `tickets.connectors`. The key is never printed.
  - **Host file without `AGENT_ORG_HOST` (A11-68).** Onboard records the host file's path in `<home>/host-file`. Every command looks for the host file in this order: `$AGENT_ORG_HOST`, the recorded path, the instance unit's `AGENT_ORG_HOST`, then `<home>/host.json`. A `ticket:*` command is passed that host file, and the workers' `GH_CONFIG_DIR` from the host file. The instance, ui and auto-update units carry the same `GH_CONFIG_DIR`.
  - **Auto-update.** A new `auto-update` service runs `agent-org update` every hour, as a systemd timer or a launchd interval job. Update still restarts the services only when the checkout moved. Opt out with `--no-auto-update` or `agent-org stop auto-update`. `--update-channel main` makes it follow `main`.
  - **Bad unit settings (A11-67).** `doctor` and `status` report a systemd unit that loads as `bad-setting`, with the line `systemd-analyze verify` refused. `agent-org start` is the fix.
  - **More doctor checks.** `doctor` also checks that `claude mcp list` shows `linear` connected, that the terminal answers `/api/health` on the port `tickets.terminal` names, and that auto-update is registered.

## 0.234.0

### Minor Changes

- c14d26b: Ticket mode: a worker that checked a ticket and found nothing to change ends on a new outcome, `{ "kind": "checked", "reason": "..." }` (A11-72). The board shows it as Checked with its reason, never in Needs you, it is not retried, and its workspace is closed as soon as the outcome is recorded, as a `planned` one's is. The worker's brief says when to write `checked` and that `needs-human` is only for a real question or decision only the person can make, and both planning briefs say that a ticket that is only a parent (an epic whose work is all in its children) gets a plan saying so, which suggests queueing its children instead. Every finished run now offers **Dismiss** (A11-73): it takes the run off the board and closes its workspace if it is still open, and never touches the ticket, its branch or its pull requests. A queued or live run is refused, and so is a run the publish run under way is posting. A parked (`needs-human`) run keeps its workspace open for the person's answer, as before, and can be dismissed too.

## 0.233.0

### Minor Changes

- 55f4022: Ticket mode's Pick view can list a team's or a project's open tickets, and a batch planner's `order.json` can no longer store a repository that is not one of the host file's `clones`.
  
  - A11-69: a new host setting, `tickets.pick`: `"assigned"` (the default, the same request as before), `{ "team": "<key>" }` or `{ "project": "<name>" }`, which lists every open ticket of that team or project, whoever it is assigned to. Any other value refuses the board's start by name. An empty Pick view now says why and names the setting (`GET /api/pick`), and the count says whose tickets it lists.
  - A11-70: the batch planner's brief names the `clones` keys as the only values `order.json`'s `repo` may take, besides `null`. When the board reads an `order.json` that places a ticket in any other repository, the ticket is given no planned repository and is handed to a person with the reason on its run; Retry works it without planning it again. The rest of the order, its blockers included, still stands.

## 0.232.0

### Minor Changes

- 001a3ac: Ticket-mode workers can open their pull requests, and any org pull request can be given the atomic review on demand. The host's `gh` wrapper no longer sends a worker that has `AGENT_ORG_TICKET` set to `pr:open`, which needs a GitHub row and a gate claim that ticket mode does not have (A11-75). The worker's own ticket hook decides which `gh pr create` it may run. The new `agent-org ticket:review <pull request url> [--head <sha>]` starts the same atomic reviewer the pool starts, in the tickets' herdr session, for a pull request the pool does not know: one a person opened for a run that ended `needs-human`, or one the chairman's session wrote. It makes every refusal the reviewer port makes.

## 0.231.4

### Patch Changes

- 4ff14e8: `ticket:serve` starts on a host file that holds only `clones` and `tickets`. It used to crash at import with a `ProjectDeclarationRefusal` stack for a missing `primary`, even with no reviewer configured. A host that sets `tickets.reviewer` with no `primary` now logs the named refusal once and starts without a reviewer. `ticket:remote-info` reads `~/.agent-org/host.json` when `AGENT_ORG_HOST` is unset or empty; a set variable naming an unreadable file is still refused by name (agent-org#1723).

## 0.231.3

### Patch Changes

- 9d6c6a9: The Linux service unit writes `WorkingDirectory=` unquoted, as systemd requires. The quoted path was refused as "not absolute", so `agent-org start instance` wrote a unit that never started (agent-org#1712). `ExecStart=`, `Environment=` and the launchd plist are unchanged.

## 0.231.2

### Patch Changes

- f56a86d: Ticket mode's reviewer, behind `tickets.reviewer`, now gets the gate's own review prompt (`awaitingVerdictPrompt`) instead of a stub, and starts only for a settled-green head on a pull request that is not a draft. A machine with `drafts` on starts no reviewer. The once-per-head memory (the head each reviewer was started for, the reviewers started, and the verdicts a worker was asked to answer) is written under `stateDir` at `tickets/reviewers.json`, so a restarted pool starts no second reviewer on a reviewed head and asks no second round for an answered verdict. A memory file that cannot be read is said once in the log and remembers nothing. A reviewer's own review never moves `feedbackAt`. agent-org#1720.

## 0.231.1

### Patch Changes

- 151c060: The machinery canary now reads `board-disagrees-with-reality` as the number of board offers the tick made, not as unknown. It was never sourced, so a flag whose only effect was to make board offers noisily could not read `degraded` and the canary could not revert it. An unread board is still unknown and never zero (a11ign/agent-org#1716, a11ign/a11ign#5681).

## 0.231.0

### Minor Changes

- 0b63144: Ticket mode can open pull requests ready for review instead of as drafts, and can start the gate's reviewer on them.
  
  - `tickets.drafts: false` makes a worker open each of its pull requests ready (no `--draft`). Its run is Awaiting review with no Approve, and is watched for feedback as a run Ready to merge is. The hook allows a non-draft `gh pr create` only for a run in this mode. Absent or `true` is unchanged.
  - `tickets.reviewer: "atomic"` starts the gate's codex reviewer on each ready head of a watched run's pull request, in the tickets' herdr session, once per head. It posts as `a11ign-reviewer`. A not-convinced verdict resumes the same worker for a feedback round, up to 3. A pull request whose author is outside the org gets no reviewer.
  - A `tickets.drafts` or `tickets.reviewer` value of the wrong shape refuses the board's start, naming the setting.
  - Both flags are documented beside the other `tickets.*` settings in the README, with canary signals and revert.

## 0.230.4

### Patch Changes

- 01d699b: The stop hook reads the row's `## Region` when the row's own tracker has no pull request of the row, and asks the code repositories the Region names for one. A pull request there that closes the row by its reference (`Closes a11ign/agent-org#N`) satisfies the stop, where it was refused, because only the tracker's repository was read (agent-org#1713). A repository the Region does not name is never read. An unreadable Region or repository is a said allowance (UNREAD), never a refusal, and writes no ledger line. The row's own pull request is now also matched by the `Closes` reference, not only by its branch, suffix or title.

## 0.230.3

### Patch Changes

- 523f776: A ready `lane:orchestrator` row with no file to commit now keeps the gate's order, so the standing `orchestrator` takes it, instead of becoming an engineer one-shot seat that has nothing to commit and ends on the stop hook's bound. The lane converts a row only when its Region declares a file to commit and does not say its deliverable is not a commit, the same test the ceo lane applies (a11ign/agent-org#1714).

## 0.230.2

### Patch Changes

- d486c3c: A signal first recorded inside the hour before a flag now reads a number for `before`, not `unknown`. The canary took a signal with no sample before the window as having no baseline, so a flag whose only signal was new got a baseline it could not have and was read as unknown. Such a signal now reads the sum it recorded in the hour before, with the unrecorded part of that hour counted as zero, and a signal with history still reads `unknown` when most of the hour before was not recorded (a11ign/agent-org#1684).

## 0.230.1

### Patch Changes

- b810b25: `install.sh` and `agent-org update` install a release's dependencies with one pinned pnpm, 10.34.5 (the version the releases are built with), run by version through the corepack Node ships beside `node`. They no longer use whichever pnpm is first on PATH, or corepack's default pnpm, either of which can be a version that machine cannot start. `agent-org doctor` gains a `pnpm` check that this pnpm runs. `agent-org update` now exits non-zero when it cannot install a release's dependencies, and says when the checkout is already at that release rather than "NOT moved".

## 0.230.0

### Minor Changes

- 64ca647: The `board-disagrees-with-reality` order can be keyed per (row, question) pair instead of on the whole set of disagreements, behind `orgHealth.boardTruthPairKey`, which defaults OFF. The set key meant one new disagreement anywhere on the board changed the key and offered every standing disagreement again: on 2026-10-16 the journal holds 32 such offers under 31 distinct keys, while the distinct (row, question) pairs behind them number 36. With the flag ON, a pair is offered when it first appears, or when it returns after it has been off the board for more than 120 minutes (offered again as `:2`, `:3`, ...), and a pair that stands is not re-offered. The pairs are kept in `board-truth-pairs.json` in the state directory. With the flag OFF, the order is the set-keyed one it has always been.

## 0.229.2

### Patch Changes

- 001f0ec: `agent-org doctor` now asks a service's port whether or not the service is registered. A service started by hand used to read "nothing answers" although it did. It now reads as answering, and the registration check says it was probably started by hand and how to register it so it starts at login.

## 0.229.1

### Patch Changes

- 463f70f: `agent-org start ui` runs the page's service, `ticket:ui`, which the instance and UI split named. `onboard` starts the instance and ui services, and `doctor` checks that each one is registered and answers on its port (`tickets.port` and `tickets.uiPort`).

## 0.229.0

### Minor Changes

- 0170c89: agent-org installs with one command, `curl -fsSL https://raw.githubusercontent.com/a11ign/agent-org/main/install.sh | bash`, which clones the newest release tag (or `--version vX.Y.Z`) into `~/.agent-org/agent-org` and writes an `agent-org` launcher into `~/.local/bin`. Six new commands run the install: `onboard` writes the host file and starts the instance service, `doctor` checks the install and prints a fix for each failure, `start`, `stop` and `status` run a service (`instance` or `ui`) under launchd or systemd, and `update` moves to the newest release and restarts each service that was running.

## 0.228.0

### Minor Changes

- e21bd1d: Ticket mode is now two services. `agent-org ticket:serve` is the instance: the queue, workers, herdr, the tracker and the `/api/...` routes on 127.0.0.1, answering only to its key, with no page and no pairing. The new `agent-org ticket:ui` serves the page on its own port, `tickets.uiPort` (4748 by default), pairs browsers, and passes a paired browser's `/c/<connection>/api/...` calls to the chosen instance with that instance's key and its own `Host`. The instances it shows come from `~/.config/agent-org/connections.json`: `{ "local": true }` for this machine's, `{ "ssh": "<target>" }` over the existing SSH tunnel, and `{ "https": "<address>", "keyFile": "<path>" }` for one exposed behind TLS, where plain http to another host is refused and the key file must be mode 600. With no file the page shows this machine's instance. A `profiles.json` is read as the connections file, with a log line, until the next major version. `ticket:pair` now asks `ticket:ui` for its code. Open the board at the page's port after upgrading: the instance's port no longer serves it.

## 0.227.0

### Minor Changes

- 729bbf7: A same-repository pull request with a `session:` label that the review-trust check classes OUTSIDE is now named, and its reader is woken when its not-convinced verdict says only that no CI Acceptance run is available (agent-org#1667). Both are behind `reviews.outsideSessionPr`, which is OFF by default, so nothing changes for a project that pins a tag until the flag is switched on. With the flag ON, a pull request classed OUTSIDE for ten minutes raises the org-health signal `session-pr-classed-outside`, which names the pull request, its author's login, its session and the minutes, and pages `ceo`. With the flag ON, a verdict whose only finding is the missing CI Acceptance run reaches the pull request's reader, while a verdict with any other finding is still withheld as before. The machinery canary's samples are unchanged.

## 0.226.3

### Patch Changes

- 5d0a90c: `trace manager-spend` names the day's wakes by cause (a11ign/agent-org#1699). Under the first table it prints a second one, `Wakes by cause, largest first`: each cause's wakes, the wakes a run served, and its share of the day's wakes, with a wake that carries no cause shown as `(no cause)`. The rows add up to the day's wake total. The first table is unchanged, byte for byte, and `managerSpendReading` returns the same rows under a new `causes` field.

## 0.226.2

### Patch Changes

- ea81cca: The flag-without-a-switch check reported `UNKNOWN -- the open ready rows of a11ign/agent-org could not be read` on every tick and never said why. The read's error was discarded, so the line could only say that the read failed. The owed-rows read now keeps the first line of the thrown error, and the `unknown` names it, so the tick's line says what refused the read (a11ign/agent-org#1700).

## 0.226.1

### Patch Changes

- 51d229d: The ticket board shows each run the publish run is posting as Publishing, with the yellow spinning ring and an Open terminal link to the publish run's own herdr pane. Before, those runs stayed Ready to merge with nothing on their rows to show a publish run was working on them. Publishing is a new status with its own filter and count, shown from the press of Publish until the publish run ends. The link fills the machine's `tickets.terminal` with the publish run's workspace and pane, which the board already holds, and shows once the publish run has a pane. When the publish run ends, each run is Published, or is Ready to merge again with the reason the board gives, as before.

## 0.226.0

### Minor Changes

- acc0c28: The ticket board can show other machines' boards over SSH. A profiles file, `~/.config/agent-org/profiles.json` (or under `$XDG_CONFIG_HOME`), names this board as `{ "local": true }` and each other machine by its ssh target, and the header gains a switcher. The local board reads a remote board's port, key and terminal address with the new `agent-org ticket:remote-info` over ssh, holds an `ssh -N` tunnel to it with BatchMode and no TTY, reopens it when it drops, and passes a paired browser's `/p/<profile>/api/...` calls through it with the remote's own `Host` and the key in `x-ticket-token`. The key stays in memory. Open terminal on a remote run goes through the same connection. With no profiles file the board is unchanged.

## 0.225.3

### Patch Changes

- e9bf131: The verdict parser reads a hyphen-joined refusal as a refusal: `not-convinced`, `Not-Convinced` and `not-yet-convinced` used to match only the bare `convinced` (the `not\s+` in the word pattern needed whitespace), so a reviewer's `not-convinced` was read as an approval (agent-org#1659, found in agent-org#1649). The spaced forms, the bare `convinced`, the `un-?convinced` arm and the three-word bound are unchanged.

## 0.225.2

### Patch Changes

- 0e8ed9f: The worker stop hook's bound names the block an answer has since cleared (agent-org#1687, agent-org#1693). When a worker's turn ends again after a BLOCKED declaration on its row was answered, the declared reason now quotes that block's first line: `second bound after an answered block (<first line>); the turn ended again with no pull request and no declaration`. A row with no answered earlier block keeps today's text byte for byte, and a block still owed an answer, or one whose time cannot be read, keeps it too. A ruling on the restated block still writes the declaration and no label or comment.

## 0.225.1

### Patch Changes

- bb5c4f1: An outside reviewer's written verdict that never reaches its pull request is now a health signal, `verdict-written-undelivered`, and so is a conflicting pull request whose worker is idle, `conflicting-pr-worker-idle` (a11ign/agent-org#1649). Both trip at 15 minutes. The drop was in the reader: Codex puts a `• ` bullet before the first line of a final message, the strict reader rejected `• BEGIN REVIEW VERDICT`, the door was never called, and a11ign/agent-org#1615 had no review. `reviews.verdictDelivery` ships OFF; ON, the gate reads the bulleted block and posts it, and both signals read nothing while it is OFF.

## 0.225.0

### Minor Changes

- 71947e5: The work gate re-queues a merge-queue ejection whose failure was a network error in an install step, once, behind the new machinery flag `queue.reenqueueInfra` (agent-org#1647). A failed merge-group job whose failed step is an install and whose log carries a network signature (`ECONNRESET`, `ETIMEDOUT`, `EAI_AGAIN`, `ENOTFOUND`, `ECONNREFUSED`, a registry 5xx) is read as infrastructure and the pull request is armed again, inside the once-per-head bound the other re-queue keeps; a failure that names a file the pull request changes stays the owner's, and a log with no recognised signature stays `unknown`. The flag is OFF when absent and is switched with `agent-org machinery:flag on queue.reenqueueInfra`. A new health signal, `ejected-network-not-requeued`, counts the ejections of that shape that stay the owner's (the bound is spent, the arm failed, or the flag is off), and the tick's log names each with its error line. `ci.yml` sets `npm_config_fetch_retries` to 5 for every install, so a short outage does not eject a queue entry at all.

## 0.224.0

### Minor Changes

- 71d85f8: A failed App-token mint no longer sends an authoring call (`pr create`, `pr merge`, `pr review`) as the shared account when the flag `gh.refuseFallbackAuthor` is ON. The wrapper mints again, a bounded number of times (`A11Y_APP_AUTHOR_MINTS`, default 3), and when every mint fails it REFUSES the call: non-zero, nothing sent, the reason on stderr, and one incident line per mint in the ledger. Reads still fall back to the account. The flag is OFF when absent, so nothing changes until it is switched on. A new health signal, `gh-author-fallback`, counts account-attributed authoring calls in the ledgers within the last ten minutes and reads unread (not zero) when the ledgers cannot be read (agent-org#1666).

## 0.223.1

### Patch Changes

- a7d624b: The app-role-silent line on the host's stderr now names why the last token mint failed. A declared GitHub App role that made no calls was reported only as silent; when the ledger holds an `app-token <role>` failure for it, the line now ends with that failure's reason, its exit status and its time (`the mint failed at <time>: <reason> (exit <n>)`), or `no app-token incident in the ledger` when there is none. Nothing else changes: the failure's dedupe key and the failure event are the same as before (agent-org#1682).

## 0.223.0

### Minor Changes

- 2d1fb37: Behind `prs.ownerlessAsk` (OFF when absent), a pull request with no live `session:` label whose owner is `ceo`, `owner-gone` or the chairman is asked of `orchestrator` when it is red, ejected or hung, or approved and out of the merge queue past `UNQUEUED_MINUTES`, or when the queue ejected it green and it is kept as the owner's. Each order names the pull request, its owner source and the minutes. A pull request under `ceo` or `owner-gone` that is OUTSIDE the org is never asked. With the flag OFF nothing changes (agent-org#1671, split from a11ign/agent-org#1648).

## 0.222.4

### Patch Changes

- 5960365: The work gate's closed `answer:` read (the biggest `repository.issues` caller, about 61% of a tick's issue points, measured on a stubbed gate run) costs far fewer GraphQL points. It no longer asks for the label of a session that has ended (absent from herdr and recorded ended, `engineers` never): that label is taken off every row afterwards, so its alias, one point per label per kind, bought nothing. And while the labels asked for are the same, the result is kept for 5 minutes (`KEPT_ANSWERS_MAX_AGE_MS`, in the gate's `kept-reads.json`) instead of being read every 2-minute tick; a refused read is never kept and a read with no REST-conditional state (a test, the first-wave rehearsal) keeps nothing. A closed row that owes an answer is therefore noticed up to 5 minutes later. `TICK_POINTS_CAP` is unchanged.

## 0.222.3

### Patch Changes

- 1cecd9b: The hand-fix ledger no longer counts a pull request whose GraphQL author is null as an unread actor. An Actions token opens such a pull request, and its null author was judged `unknown`, so a change whose every carried commit named an automation or org account was reported UNREAD (39 of them in the 2026-10-17 retrospective). A null pull-request author is now silence: the carried commits' own logins decide the change. A change with no resolvable carried login stays UNREAD (agent-org#1672).

## 0.222.2

### Patch Changes

- df98ac1: A daily approved-unqueued reading whose p90 read met a budget refusal is no longer filed as a finished day (a11ign/agent-org#1674). Its comment's p90 cell says `gate-budget: refused`, so the next tick with budget reads the p90 again and edits that day's comment in place, keeping its count. A day still refused when the next day's tick runs is stamped `count=unread` in its key, so its streak ends and no incident files on a day nobody could measure. `budgetRefusedIn` sits beside the day's key parsing in `src/approved-unqueued.ts`; a day with no refusal in its text is posted once and not read again, as before.

## 0.222.1

### Patch Changes

- d523a30: The retrospective's "Lead time, next to latest" no longer counts a version that `latest` has overtaken as a wait (a11ign/agent-org#1669). A version never promoted was counted at its current age even after `latest` had moved past it, so the median and max grew with the calendar. Such a version is now `superseded`: counted apart, and out of the median, the max and the waiting count. Only a version newer than `latest`, in version order, is still waiting. The reading prints the superseded count after the UNPROMOTED clause.

## 0.222.0

### Minor Changes

- 932d761: A red pull request the chairman opened with no session on it is no longer silent. Behind the new `prs.ownerlessAsk` flag (OFF when absent), its `pr-checks-failing` order goes to `orchestrator` instead of being withheld, where `prs.ownerRouting` used to hold every follow-up on it. With the flag OFF nothing changes. The health signal `ownerless-pr-unreached` counts such pull requests unreached for `UNQUEUED_MINUTES`, and is watched once the flag is switched on (a11ign/agent-org#1648).

## 0.221.1

### Patch Changes

- 2751c56: With `outside.acceptance` on and `A11IGN_PR_ACCEPTANCE_BY_GATE` off, the work gate runs the acceptance shadow: each eligible pull request's acceptance verdict is computed and logged as `outside-acceptance: SHADOW #n …; blocks nothing.`, beside the job's verdict (`unread` when there is no `acceptance` check run). Before, nothing read `outside.acceptance` (agent-org#1612). A guard shadow no longer skips the real acceptance gate when `outside.guards` is on. With the flag absent or false, nothing changes.
- 57f621e: Nothing under `.github` or `src` names the pin-bump class, fact, route or measure any more, since agent-org#1593 deleted the pin they served. `ci-failure-class.ts` loses the `waiting-on-pin-bump` class, the `wait-for-pin-bump` route and the `waitsOnPinBump` fact (the classifier is five classes and five routes); the daily retrospective loses its "pin and bump" read and line, so `pin-bump-measure.ts`, its tests and the `retro.pinBump` machinery flag (registry entry and ledger entry) are deleted; `outside-nightly.yml` no longer names `project-ref-bump.yml` as its precedent.

## 0.221.0

### Minor Changes

- c12dc95: Ticket mode watches the pull requests of a run Ready to merge and answers new feedback on its own, and a person can publish reviewed pull requests to a chosen channel from the board.
  
  - A run Ready to merge, or Published, is watched every 3 minutes. A review that comments or requests changes, a conversation comment or an inline comment newer than the run's last round, from anyone but the account the workers use, queues a review round that resumes the same worker to answer it. So does a check that failed on the head commit since then. The board starts at most 3 such rounds. The next trigger hands the run to a person as Needs you. Merged or closed pull requests are never watched. The reads go through `src/ticket-port/pull-feedback.ts`.
  - A new action, Respond to review, queues a review round straight away on a run Ready to merge, Published, or handed back after the 3 rounds. The worker is told a person asked it to answer the current feedback, and the count of automatic rounds starts again. Approve is now offered on drafts Awaiting review only.
  - On a machine that sets `tickets.publish`, a run Ready to merge gets a Publish tick, and "Publish selected (N)" starts one publish run for every ticked run. It holds one slot, and it is the only run the hook lets use the `post-pr-to-slack` skill and the connectors `tickets.publish.connectors` names. When it writes `published` and `published.json`, each run shows Published with a link to the message. A publish run that fails, or takes over 30 minutes, leaves its runs Ready to merge, and the board says why.
  - A review run is told to wait for checks in the foreground, with `gh pr checks <url> --watch --interval 30` and each Bash call under 10 minutes, never by ending its turn. One that waited in the background was parked as `no-outcome` mid-review (NBF-1463).
  - A parked run whose worker writes a new outcome file after it parked is settled with that outcome once its agent is idle, as if it had been resumed and finished. Before, a worker that woke, wrote `reviewed` and went idle between two looks stayed `no-outcome`.
  - A failed review round is retried as the same round, keeping what started it and its count of automatic rounds.

## 0.220.1

### Patch Changes

- 47679a2: `declaredIdentities` reads the workers' and leads' accounts from their `gh` config directories (`<dir>/gh`), as the `gh` wrapper and `declaredGhAccount` do. It read the bare `<dir>`, which holds no `hosts.yml`, so `a11ign-ai-workers` was never declared. Every pull request a worker opened as that account (the wrapper falls back to it when an App token cannot be minted) was reviewed as a stranger's: read-only, its Acceptance never run, and its not-convinced verdict waking no session. agent-org#1615 and #1663 were stalled that way.

## 0.220.0

### Minor Changes

- a577328: A queued ticket-mode run now starts on top of a blocker that has an open pull request, a draft included, in the repository its planner recorded for it (`plannedRepo`, set when the ticket was planned in a batch). Before, it waited for that blocker to be done. The board shows such a run as Queued, with "Stacked on <KEY> #<n>". Its brief names each such blocker's pull request and branch. It tells the worker to make its worktree from that branch with the new `ticket:worktree <repo> --from <branch>`, and to run `gh stack link <blocker's pull request> <its own>` after opening its draft pull request. The rule applies to every "blocked by" in the tracker, whoever recorded it. A run with no planned repository, or a blocker that has no open pull request in that repository, still waits. The tracker's blockers now carry their `branch`, read from Linear's `branchName`. The hook allows `gh stack link` and refuses every other `gh stack` command.

## 0.219.1

### Patch Changes

- b58b483: agent-org's CI no longer checks out a11ign: `PROJECT_REF`, the cross-repository checkout it pinned, `project-ref-bump.yml` with its Octo STS policy, Renovate's regex rule (`renovate.json`) and the `ci-pins-the-project` test are deleted, and the `suite` job runs the whole suite against this repository's own fixture project (`src/packaging/fixtures/project-tree/`, copied to a temporary directory and committed, with `AGENT_ORG_HOST` naming its host declaration) from the checkout's root. `ci-failure-class.ts` no longer reads the pin bump a red `gate` may be waiting on (`waitsOnPinBump` is never set; the class and route stay until agent-org#1654 removes them), and `pnpm test` treats a set `AGENT_ORG_HOST` as a laid project and names the command CI now runs (agent-org#1593).

## 0.219.0

### Minor Changes

- 4def630: The ticket board plans the tickets queued together in one planning run. It does so when `tickets.planner.run` names the new placeholder `{keys}`, which is filled with the batch's keys, separated by a comma and a space. A batch is the tickets one press of Queue plans first, at most 8 to a run, in queue order. While the run works, each ticket of the batch shows as Planning, links to the run's one terminal, and the batch holds one worker slot. The run writes `<dir>/<KEY>/` per ticket, holding its plan files or a `QUESTION.md`, and `<dir>/order.json`, giving each ticket's repository and the tickets of the batch it waits on. A ticket with plan files has them attached and is queued again to be worked, with its planned repository recorded on its queue entry as `plannedRepo`. A ticket with a question, or with nothing, ends as Needs you, and the rest carry on. The board records the order in Linear as "blocks" relations through a new optional `TicketSource.addBlockers`, and skips a relation Linear already has. It writes no relation from an order that names a ticket outside the batch, a ticket waiting on itself or a cycle, and logs why. Stop on any ticket stops the whole run, and Retry plans a ticket again on its own. An instruction that names only `{key}` plans every ticket alone, as before, so a host file that does not change keeps today's behaviour. One change reaches every run: a run queued while the board was reading blockers, such as a ticket queued again by its batch, now waits one pass for its own blockers to be read before it starts, where before it could start with them unread.

## 0.218.7

### Patch Changes

- 2e9836c: The comment beside `TICK_POINTS_CAP` records why it stays 60: the scheduler account spent about 74% of the hourly GraphQL pool, and `repository.issues` was 55% of the points (agent-org#1620). No behaviour changes.

## 0.218.6

### Patch Changes

- 42ef31b: The outside arming pass puts an approved draft back to a draft (`gh pr ready --undo`) when it readied it and `arm-pr` then refused, so the refusal no longer leaves it ready and unarmed (agent-org#1628).

## 0.218.5

### Patch Changes

- 671fb38: The outside arming pass reads a pull request back after a NONZERO `arm-pr` exit too, and reports what GitHub says (a11ign/agent-org#1626). `arm-pr` exits 1 (the retired-session label refusal), 3 (ARMED_THEN_LABEL_FAILED) and 4 (JUMP_UNCONFIRMED) after its arm write, so the pull request can be armed while the pass logged `COULD NOT ARM`. Now a read-back that shows it armed is `armed` and logs `OUTSIDE-ARM: #n armed -- read back: <reason>. BUT arm-pr exited <code> (<last line arm-pr said>)`; a nonzero exit whose read-back shows nothing armed (exit 1 for authorship, before any write) is `failed` as `COULD NOT ARM -- arm-pr exited <code> (...); read back: NOT ARMED`; a read-back that throws is `failed` and names the exit. `src/arm-pr.ts` and its exit codes are unchanged.

## 0.218.4

### Patch Changes

- e75ea69: A `gh api graphql` call is now recorded in the `gh` call ledger with the name of the read it made (`api graphql repository.issue.closedByPullRequestsReferences`: the operation's own name, else the path of the query's first selection), so `api-pool-low` and `node src/gh-ledger.ts <ledger> --by-query [--since <iso>] [--until <iso>]` say which read spends the pool and not only `api graphql` (agent-org#1618). A ledger line written before this still reads. An un-park refused because the tick had spent its GraphQL budget is no longer asked again on the next tick: the row waits 15 minutes (kept in `unpark-deferred.json` in the state directory) and the log says `DEFERRED unpark #n`; a refusal for any other reason is still `COULD NOT unpark` and is asked again.

## 0.218.3

### Patch Changes

- 02c718f: The outside arming pass reports a pull request armed only after reading it back from GitHub (a11ign/agent-org#1622). `arm-pr` exits 0 for a deliberate refusal as well as for an arm, so the pass logged "armed" for a pull request it had just ejected from the merge queue (a11ign/a11ign#1595, `autoMergeRequest: null`). Now an exit 0 is read back: an armed read is `armed`, a captured `arm-pr: NOT arming #n -- ...` line is `left` and logs `OUTSIDE-ARM: #n NOT ARMED -- <line>`, and an exit 0 with neither, or a read-back that throws, is `failed`. A nonzero exit is `failed` as `COULD NOT ARM`. Every refusal the job and `arm-pr` make is tested through the pass, and the verdict leaves a pull request whose labels were not read.

## 0.218.2

### Patch Changes

- 6533158: An open-rows answer that parses but is not a list is read as refused, and now says why on stderr: `NOTE: the open rows could not be read (the answer was not a list: ...); read as refused`, on the same tick as the claim-stall line. Before, it was the one `null` of the open-rows read that wrote nothing (agent-org#1401 had three such ticks). A `null` still means "read as refused" (a11ign/agent-org#1624).

## 0.218.1

### Patch Changes

- 13e88f9: The tool reads the home repository's name from the project declaration (`.agent-org/project.json`) instead of writing it in code. The review door (`reviewer/pr-review-verdict.sh`) no longer defaults `GH_REPO` to that name: with `GH_REPO` unset it reads the repository from the declaration beside it, and refuses (exit 2) when the declaration cannot be read.

## 0.218.0

### Minor Changes

- ebd3cd0: The project's nightly org jobs can run from agent-org's own workflow. `agent-org outside-nightly --repo=<owner/name> --only=<jobs> --report-issue=<n>` runs `ready:audit`, `trunk-sweep`, `close-rows-sweep` and `org-watch` against the named repository, from a checkout of the project, and only when the project's `.agent-org/decisions.json` has `"outside.nightly": true`; absent, `false` or unreadable is off and nothing is run. `--read-flag` prints `on=true` or `on=false` for a workflow to read. The `org-watch` finding is posted on the report issue unless a comment from the last 50 minutes already states it, so the project's own job and this one do not say it twice. The workflow, `outside-nightly.yml`, runs after the project's clocks and mints its token only when the flag is on.

## 0.217.2

### Patch Changes

- bac11e8: The outside home of a project's `ownedPaths` job reads the flag `outside.ownedPaths` and ships OFF (#1598). `shadowOwnedPathsVerdict` asks for no verdict unless the flag is a literal `true`; on, it records the owned-path sign-off verdict of each agent pull request (its `files` and `body` against the project's `docs/owned-path-facts.json`) beside the job's and blocks nothing. An outside pull request meets no sign-off request.

## 0.217.1

### Patch Changes

- 1de1da1: agent-org names no project in its non-test source (a11ign/agent-org#1591). The project is read from `.agent-org/project.json` through `project-config.ts`, or taken as a parameter. `crash-recover` resolves its default host declaration when it runs, and with `AGENT_ORG_HOST` unset and no checkout resolvable it now refuses (exit 70) instead of reporting "nothing done" and exiting 0.

## 0.217.0

### Minor Changes

- 9668a6b: The outside home of a project's deliberate refusals, behind the flag `outside.refusals` in a project's `.agent-org/decisions.json` (absent = off, shipped OFF; agent-org#1578, the epic "agent-org stands alone"). ON is shadow: for each open, same-repository pull request by an org identity whose `deliberateRefusals` job has settled at its head, the host gate asks the verdict the arming doors already ask (`deliberateRefusalVerdict`, the job's own `merge-guard` and `closes-mismatch-check` verdicts) and appends it, beside the job's, to `outside-refusals-shadow.jsonl` in the gate's state directory (`settleOutsideRefusals`, called in `readArmingOf`). It holds, labels and refuses nothing, and a head already recorded is not asked again. The project's job stays in `gate`'s `needs`.

## 0.216.2

### Patch Changes

- 6efce8b: The gate orders a row closed on the claimant's own VERIFIED note only. A comment by another seat on the shared account (marked `decided-by` for another seat) is not that note, and neither is one that says NOT closing or a Done-when item NOT met, so a note refusing the close no longer orders it closed (a11ign/agent-org#1596; a11ign#5311).

## 0.216.1

### Patch Changes

- ab69764: The board-truth audit no longer calls two sibling rows of the `agent-org stands alone` epic near-duplicates when they name different functions in `agent-org stands alone (<function>): ...` (agent-org#1583). The epic's rows share a title template and differ in one word, so each new sibling was flagged against the others and re-tripped `board-disagrees-with-reality`. A title not of that form, or two naming the same function, are still compared by words alone.

## 0.216.0

### Minor Changes

- cf812db: `agent-org outside-reports <ci-health|outsider-verdict|token-cost|weekly-review>` runs one of a project's weekly reports from the org's side (agent-org#1582, epic "agent-org stands alone"). It is behind `outside.reports` in the project's `.agent-org/decisions.json` (absent is off, and off does nothing at all) and runs the script the project names in `units.reports.<name>`, so a project that declares none runs none. `token-cost` and `weekly-review` are host reports and are refused under GitHub Actions (a runner has no session transcripts and no board credential). `.github/workflows/org-reports.yml` runs the other two on a schedule, only where the repository variable `OUTSIDE_REPORTS_PROJECT` names a project. Nothing in the project changes: its own jobs run beside it, and each report is idempotent per period, so a second actor posts nothing.

## 0.215.1

### Patch Changes

- 418fec5: The outside home of a11ign's `guardSweep` reads the flag `outside.guards` and ships OFF (#1580). `shadowGuardsVerdict` asks for no verdict unless the flag is a literal `true`; on, it records the org-side tree-wide-guard verdict beside the job's and blocks nothing.

## 0.215.0

### Minor Changes

- 3743190: `agent-org outside-trunk` runs a project's trunk jobs from the org's side: the close-rows sweep, `trunk-revert-guard` and `workflow:liveness` for each new commit on the trunk, and `board:liveness`. It is behind `outside.trunk` in the project's `.agent-org/decisions.json` (absent is off, and off does nothing at all), is called paced from the host gate beside the route-outcome pass, and has a scheduled workflow that runs only where the repository variable `OUTSIDE_TRUNK_PROJECT` names a project (agent-org#1576, epic "agent-org stands alone"). Nothing in the project changes: its own `trunk.yml` jobs run beside it, and a second actor finds the rows closed and the commits answered and does nothing.

## 0.214.1

### Patch Changes

- 7a2538f: The outside home of the board report, shipped OFF behind `outside.board` (agent-org#1574, of "agent-org stands alone"). `.github/workflows/board-outside.yml` runs `board:report`, `board:document` and `board:summary-check` on the project's `main` from this repository, with an Octo STS token for the project, only when the project's `.agent-org/decisions.json` says `"outside.board": true` (absent is off). With the flag on, a SCHEDULED run that finds the day's edition already written (the `# Board report — <day>` comment, the day's Discussion) writes nothing, so the project's own job and this home can both run and the second does nothing; a dispatch is never skipped. `board-discussion --outside-on` reads the flag by exit code. A project that pins a tag changes nothing until it sets the key.

## 0.214.0

### Minor Changes

- e28a2ee: The outside home of arming, behind the flag `outside.arm` in a project's `.agent-org/decisions.json` (absent = off, shipped OFF; agent-org#1573, the epic "agent-org stands alone"). ON, agent-org arms the project's open pull requests from outside it, beside the project's own `arm` / `arm-approved` / `sweep` / `stalled` jobs, which keep running and find their work done. The host gate arms an open, unheld, non-draft, same-repository pull request against `main` that nothing has armed, before its checks are green (`settleOutsideArm`, called first in `readArmingOf`), and readies then arms a draft an approving review has reached; `auto-arm.yml` gains the scheduled jobs `outside-sweep` and `outside-stalled`, which read the flag before anything is minted. `auto-arm-sweep` and `queue-stalled` take `--outside-switches=<decisions.json>`, and `arm-pr --outside-arm-state=<decisions.json>` prints `true` or `false`. The sweep's mint also needs the project's Octo STS policy for the identity `outside-arm` (a11ign/a11ign#5619).

## 0.213.1

### Patch Changes

- 88c2ec1: `outside.acceptance` (a11ign/agent-org#1579, the epic "agent-org stands alone", a11ign#928): the outside home of a11ign's `acceptance` job, shipped OFF. `shadowAcceptanceVerdict` in `src/acceptance-commands.ts` does nothing unless the switches record it is handed (`readSwitches` over `.agent-org/decisions.json`) holds `outside.acceptance: true`; on, it records the #1502 org-side verdict beside the job's (`agree`, `disagree`, `not-compared`) and `blocks` is `false`. `orgSideAcceptanceVerdict` gains a `rowLabels` seam, which the job's `class` report needs and the outside run was not handed.

## 0.213.0

### Minor Changes

- 33bcbd2: The ticket board has an Approve action for a run whose pull requests await review or are ready to merge. A person who has reviewed the pull requests presses it, and the ticket is queued again as a review run. The review run resumes the worker that wrote the code, in its own Claude session, which the board now saves when a run ends; a run that ended before this release resumes the newest session Claude Code kept for the ticket's folder, and a fresh worker starts only when there is none. It marks each pull request ready, waits up to 30 minutes for its checks and its review, fixes and answers what they find, pushes, and waits for the checks on that push. A review run may run `gh pr ready`, which every other worker is still refused. It ends Ready to merge, which needs every check passing on the last commit, or hands the run back as Needs you. A live review run shows as Reviewing. The new optional `tickets.review` names a markdown file added to every review run's brief: which checks must pass and which reviewer to wait for on this machine.

## 0.212.10

### Patch Changes

- 27e6e52: The trace-freshness check no longer calls a store stale because it has no turn from the last ten minutes. A store is stale only when a message the ingest owes a turn for has none: a message past the five-minute hold-back at the previous ingest, that is still turnless after this one (a11ign/agent-org#1570, the metrics-outage repeat of 2026-10-16). A session inside one long tool call wrote a message and then nothing, so the store was quiet for 12 minutes while its last settled message was not owed yet. Each transcript is compared on its own newest owed message (`owedTurns`), and the store is checked for a turn at or after it (`unmetOwed`). `working` is kept for display only, and `STALE_AFTER_MS` is unchanged.

## 0.212.9

### Patch Changes

- f551d60: A claim of a backlog row no longer leaves `backlog` on it beside `in-progress` (a11ign/agent-org#1568). `labelSetForClaim` now drops `backlog` with `ready` and keeps every other label. A release of a row claimed from backlog writes `backlog` back, so the row is not left with neither state.

## 0.212.8

### Patch Changes

- 03a16f7: A chairman brief whose `Ask:` or a `Steps:` item names a worker and asks for a hand act on it (press, click, restart, power on or off, log in, at the console) is refused, and nothing is sent, unless the brief has an `Ansible tried: <playbook> -l <worker>, failed: <log path or comment url>` line. The fleet is managed through Ansible (a11ign/a11ign#4405), so the refusal names that line and says to file an Ansible row instead. A ceo brief of 2026-10-15 asked him to press "Restart now" on worker 15 and was sent like any other brief (agent-org#1566). A brief that names no worker, a worker named in a decision, and a hand act on his own machine are sent unchanged.

## 0.212.7

### Patch Changes

- 03d04ed: The board-truth audit reads each child of an all-closed epic through the ticket port scoped to the child's own repository. An epic in one repository whose children are in another was UNREAD on every tick, because the epic's port answers only for its own scope, so `outcome-closed-by-non-build-row` was never asked (a11ign/agent-org#1564). A child that still cannot be read leaves the question UNREAD, and the digest now names what failed and which child, where it named only the question before.

## 0.212.6

### Patch Changes

- 9956c5d: A claim whose row number is in another declared tracker is refused with the way out, not a bare refusal. An undeclared key that is a declared repository's `owner/repo`, name or owner names the declared key (`--tracker=`) that repository has, and lists every match when an owner owns two. A 404 on the row read names the other declared trackers. The 404 stays `claim-refused`, because GitHub also answers 404 for a repository the token cannot see; a rate limit gets no such line (a11ign/agent-org#1562).

## 0.212.5

### Patch Changes

- e8e7256: `pnpm test` refuses from a standalone clone. It ran the suite there, and most of its files need the project laid around them, so it printed a red count that CI never shows. The script is now `scripts/test-entry.ts`: it names CI's laid-out command and the narrow form that works in a clone, and inside a laid project it runs the suite as before.

## 0.212.4

### Patch Changes

- 8ab9e3b: A shared-failure hold no longer lapses at 15 minutes while its incident row is open and unclaimed. The held pull requests wait for the row to close, so no worker is woken for a failure the row was filed to keep them from diagnosing separately. A closed row still releases them at once, and an unclaimed open row past 15 minutes is named once in the gate log.

## 0.212.3

### Patch Changes

- 8193029: A ledger ref a person has read as NOT an occurrence of its class can now be left out of that class's count (agent-org#1551). The ledger is append-only, and `countedSince` drops every ref before a time, genuine ones with it, so a detector's false positive counted for ever and `class-repeat` ordered a guard post-mortem over it. A class in `.agent-org/failure-classes.json` may now carry `notOccurrences`, a list of `{ "ref": "<ledger ref>", "reason": "<why it is not the class>" }`: `class-repeat` leaves those refs out of that class only, and the ledger line stays as the record. Use `countedSince` when the guard fixed the defect, and `notOccurrences` when the ref was never the class. A `notOccurrences` that is not a list of non-empty `ref` and `reason` strings makes the index a stated gap, never a count that puts the false refs back.

## 0.212.2

### Patch Changes

- bd2769a: A pull request that is a STEP of a row, and says the row stays open, is no longer read as that row's deliverable. A `Closes: none` reason that names a row is the deliverable unless the same body also carries a `Part of` or `Refs` line naming that same row, so the daily pass stops filing `row-not-finishable` for a step (a11ign/agent-org#1550). A `Closes` list is read as before, and a row the step line does not name is still the deliverable.

## 0.212.1

### Patch Changes

- 33a7227: A refused chairman row `ceo` has already answered is no longer told again as a first telling after a tick that did not read the primary's Ready rows (a11ign/agent-org#1545, a11ign#4405). The refusal ledger forgot a row whenever the tick's shelf did not contain it, and a tick that did not read the lane shows an empty shelf: `decide` now passes `primaryUnread` (a refused or event-gated primary read) to `hierarchyOrders` as `laneUnread`, and on such a tick the ledger keeps its entries and a blocker is not read as closed. A tick that read the lane and did not refuse the row still forgets it, so the next refusal is a first telling as before, and a changed reason or an unwritable ledger is told as before.

## 0.212.0

### Minor Changes

- cd3bcaf: A row that ends in a reading now has a close-out (a11ign/agent-org#1536). A worker whose claim names no pull request (`Claimed-nothing:`) closes its row with `worker:state done <row> --met=<item>:<comment>,...`, naming each Done-when item it reads as met and the comment that holds the reading. The row is closed first, with that list as its closing comment; the worker is released only once that close has landed, so a failed close leaves the row open and the worker not released. A `done <row>` with no `--met` is refused (`missing-met`), and so is a reading that leaves a Done-when item unmet (`unmet-done-when`) or names a comment not on the row (`unknown-comment`): nothing is written and nothing is closed. A `done` on a claim with an open or merged pull request reads exactly as before.
  
  The gate's claim-stall tick now orders an `in-progress` row closed to `product-manager` when its claimant has been idle for 15 minutes after its own `VERIFIED` or "Done-when … met" comment (`verifiedCloseOrder`, `idle-claimant.ts`). The order names the row and the note, and asks `product-manager` to close the row only when each Done-when item is met. A row whose commit git cannot answer is held, not ordered.

## 0.211.3

### Patch Changes

- e340883: The orchestrator's one-shot lane is handed the row readers the tick reads with, as the ceo's lane already was (`withOneShotLanes` in `src/wake.ts`). With `workers.orchestratorOneShot` ON, a plain ready `lane:orchestrator` row is converted to a one-shot run again, and a `fleet-gated` row or one whose Acceptance names a fleet or lab command keeps the gate's `orchestrator` order. Since #1527 the lane had been inert: with no reader handed, it converted no row. The flag OFF path is unchanged.

## 0.211.2

### Patch Changes

- 57e4fd8: A killed tick's wake now says which phase it was in (a11ign/agent-org#1542). The start marker a tick writes names the phase it last began (`phase`) and when (`phaseAt`), and the marker is rewritten whole, through a temporary file and a rename, at each phase boundary, so the next tick never reads half of one. The killed-tick order says `It was in phase "<name>" for at most <m s>` and points the reader at that phase's journal first, then the cost lines. A marker an older tick wrote names no phase, and the order says so and keeps the advice it always had. A marker that cannot be written does not fail the tick: the first refusal is said once on stderr, and the killed-tick order then has no phase to name.

## 0.211.1

### Patch Changes

- a669708: A failing check whose output says `Cleared-by: review` holds its pull request for a reviewer (`awaiting-review`, a reviewer ordered at the head, no `pr-checks-failing`), and `Cleared-by: human` files the chairman a brief instead. A check with no marker, or one unmarked failing check among marked ones, is red as before. `review-gated-unasked` reports a review-gated red pull request with no reviewer ordered for two hours (a11ign/agent-org#1538, a11ign#5528).

## 0.211.0

### Minor Changes

- ad30a1c: `gate-snapshot-read rows --json` prints the open rows the gate last read as ONE JSON object, `{ source, readAt, ageMs, rows }`, with each row's number, title, labels and body as the store holds them. A row the store has no body for prints `"body": null`, never `""`, and a row with no stored label list prints `"labels": null`, so a caller reads "no hold written" apart from "the store holds no body" (a11ign/a11ign#5575 reads a fleet hold off each row's body with it). `readAt` is the instant the gate read the rows and `ageMs` the time since, never negative. Without `--json` the text output is unchanged. `--json` on `prs` or `board` is refused with the usage line and exit 2, not ignored; a missing store is still said on stderr and exits 1.

## 0.210.7

### Patch Changes

- ba936f9: A red pull request that has no ready row now gets an engineer. Its `pr-checks-failing` order was addressed to the engineer pool and refused whenever every engineer had held a row, and nothing started a process for it, so it could stay red and undelivered for hours (a11ign/agent-org#1520, a11ign/a11ign#5528). The pilot now starts one engineer for that pull request, named for the pull request, and starts no second one while it runs. It takes no row, so no claim is made, and the same host load, pace and memory limits apply as to any other start.

## 0.210.6

### Patch Changes

- 3a4feb2: An installation refused for a rate limit while its hourly pool still has calls left is a **secondary** limit wherever the wrapper and the ledger classify a refusal: `host/gh` queues it for two minutes (`A11Y_GH_QUEUE_SECONDARY_SECONDS`), not an hour, and `gh-ledger.ts`'s `refusalKind` files it as secondary too. The reading is one real probe of the refused pool, asked once per refusal; a pool at zero stays primary, and a refusal with no reading keeps its old kind (#1518). Every real call the wrapper makes now takes one of `A11Y_GH_PACE_INFLIGHT` (8) in-flight slots and one start in a rolling `A11Y_GH_PACE_WINDOW_MS` (60000 ms) under `A11Y_GH_PACE_PER_MINUTE` (120), kept per role in `A11Y_GH_PACE_DIR`, so the producers on one installation share the bound across processes. Those three numbers are a judgment, not GitHub's documented values, which the installation's calls do not reach. A project that installs the wrapper must run `host:install` again; until it does, `host:check` reports the installed `gh` as DIVERGED.

## 0.210.5

### Patch Changes

- 65465b9: `host:check` and `host:install` print, as their first line, the project checkout and HEAD the project's units were read from: `project units read from <checkout> @ <short sha>, <n> files` (a11ign/agent-org#1505). Two readings from two directories no longer disagree silently. `host:install` lists each unit it will remove, and the directory it compared against, before it removes anything. A project units directory that exists and holds none of its units, while `a11ign-*` units are installed, is a PROBLEM line, and `host:install`'s remedy says it would remove every installed unit it does not ship.

## 0.210.4

### Patch Changes

- a7bd48c: A `lane:orchestrator` row labelled `fleet-gated`, or whose Acceptance names a fleet or lab command, is no longer turned into a one-shot run when `workers.orchestratorOneShot` is on (a11ign/agent-org#1527). Its order keeps the gate's session, the standing `orchestrator`, as it does with the flag off: a spawned seat has no inventory and no control host, so it cannot reach the plane and only ends on the stop hook's bound. A row whose body cannot be read keeps the gate's order too. `withOrchestratorOneShot` takes the `rowOf` and `readRow` readers for this, and with neither handed it converts no row.

## 0.210.3

### Patch Changes

- c13ee92: A CI run that checked out a superseded merge commit now fails acceptance as a stale merge ref, not as the pull request's own defect. Its failure said "the diff could not be read", was classed `own-defect` and routed to the owner, and a rerun reuses the same merge commit, so it could not clear it (a11ign/agent-org#1524). That failure is now classed `stale-merge-ref` and routed to a push or an update of the branch, which makes GitHub build a new merge commit. A diff that was read and a test that failed are still the pull request's own defect.

## 0.210.2

### Patch Changes

- c76d6e0: The tick's teardown ends a worker seat that herdr lists with no pane (`paneless`) once every row it held is CLOSED: its workspace closes and the line `treated N listed agents with no pane as ended` stops repeating (a11ign/agent-org#1519). A paneless seat that still holds an open row, a paneless seat whose row GitHub could not read, and a plain `unknown` seat still starting up are left running.

## 0.210.1

### Patch Changes

- 69130b3: A refusal for a rate limit that names an installation (`for installation ID <n>`) while the GraphQL pool probe reads healthy now says "a secondary limit: the installation was refused while its pool reads N of M left", with the pool's count, where it said "another resource, search or secondary, which the message does not name" (#1523). The probe's count is the evidence for a secondary limit, so the line names it. An unreadable probe, and a refusal that names an account and no installation, keep their words.

## 0.210.0

### Minor Changes

- da2f637: A manager's `pr list` and `issue list` are read from the gate's snapshot, not re-read through the API (agent-org#1517, widening #1510). The wrapper refuses a manager's list naming a heavy `--json` field (`statusCheckRollup`, `body`, `comments`, `reviews`, `files`, `commits`, `timelineItems`), or a `--limit` over 50 or none at all; the refusal names `agent-org gate-snapshot-read` and exits before the call and before the ledger. A manager's allowed list is priced off the pool's counter as `project item-list` is (`GH_DEBUG=api`; a caller's other `GH_DEBUG` is refused). A worker's and the gate's own lists are untouched. The new `agent-org gate-snapshot-read <prs|rows|board>` prints the gate's stored list with its age and makes no `gh` call. `recordPoolAlarms` names a session whose priced calls spend more than 500 points in a ten-minute window, once an hour.

## 0.209.3

### Patch Changes

- 5236a31: A `herdr` probe of an ended seat no longer writes to the work tick's journal from every caller. Each `execFileSync("herdr", …)` outside the shared runner (`src/worker-state.ts`, `src/prompt-session.ts`, `src/host-units.ts`, `src/crash-recover.ts`, `src/fleet-gated-nightly.ts`, `src/ticket-mode/pool.ts`) inherited the tick's stderr, so each `agent_not_found` / `pane_not_found` answer for a seat that had ended was printed once per probe per tick. They now go through `herdrRun` in `src/herdr-agents.ts`, which captures stderr and re-emits only a refusal other than "gone". A caller that catches a "gone" answer reads the seat as gone, a caller that lets it escape still gets it thrown, and a refusal such as `agent_blocked` still reaches the journal. agent-org#1462.

## 0.209.2

### Patch Changes

- 5898856: An org-health reading now names a repository whose last whole read is older than the sweep plus one tick (`GRAPHQL_SWEEP_MINUTES` + 2.1 min), with its age, so a repository that goes unread for longer than the sweep promises no longer waits unseen. a11ign/agent-org#1418 (found on a11ign#5408, where nine partial ticks ran between 20:00Z and 21:10Z and three pull requests waited about 20 minutes with no alert). A repository with no stamped whole read is reported as UNKNOWN (`CANNOT_TELL`), never as clear. Poll hosts, which stamp no whole reads, are not asked.

## 0.209.1

### Patch Changes

- 2db33bb: `host/gh` refuses `gh project item-list` unless `--limit` is 50 or less. A whole-board listing spends about 52 points of the GraphQL pool every manager shares, and the wrapper let it through unpriced: its ledger line read `graphql?`, so the ledger could not say what the call cost. A call with no `--limit`, or with one over 50 (in every spelling, `--limit N`, `--limit=N`, `-L N`, `-LN`), now exits 1 before gh-real and before the ledger, so it writes no line, and names the helper that reads one row (`agent-org row-file --promote=<n>`) or the whole board (`board-snapshot`). An allowed listing is priced: its line is `graphql` with the pool's counter after the call, read from the debug head `GH_DEBUG=api` makes gh-real print for the listing alone, and that head is taken out of the caller's stderr. A caller's `GH_DEBUG` set to anything but `api` is refused for this command before the call, since that head would hide the counter. Other `gh project`, `issue`, `pr` and `api` calls are unchanged. agent-org#1510.

## 0.209.0

### Minor Changes

- 0b3a016: The org side runs a project's tree-wide guards on an agent pull request, and the result gates arming (a11ign/agent-org#1503, receiving side of a11ign#5460, ADR 0045 cut c). A guard is a tracked `*.test.ts` that imports the `declareTreeWideGuard` marker and calls it (comment-stripped, the same reading a11ign's `guardSweep` discovery makes); `treeWideGuardFilesIn(cwd)` finds them in a merge checkout and `runTreeWideGuards` runs them under the project's own runner (`pnpm exec rstest run --config scripts/rstest/rstest.config.ts`, read off its `VERDICT` line; plain `node --test` where the project has no such config) with tokens and secrets scrubbed from the environment. `treeWideGuardVerdict` is `pass`/`fail`/`not-run` and never a pass on doubt: no files found (the sweep's floor of 1), a run that ran nothing, fewer files than asked, an unreadable verdict, a timeout or an unprepared checkout are all `not-run`. `firstRefusalOf` combines this with the acceptance verdict so one arming is gated by both. The tick runs it only when `A11IGN_PR_TREE_WIDE_GUARDS_BY_GATE=on`; the default is off, so merging this changes no live behaviour. The new code is in `src/lib/tree-wide-guard-org-side.ts` because `work-gate/tick.ts` must load with no `node_modules`; `./tree-wide-guard` (the marker) is unchanged and still exported for pinned a11ign tool versions.

## 0.208.1

### Patch Changes

- 36de8cb: Below `GRAPHQL_RESERVE` (1000) a paced gate tick skips the org-health reads only, and keeps reading the other repositories' open pull requests until the new `GRAPHQL_FLOOR` (500); below the floor it skips both, as before. Before, the reserve dropped the two together, so a settled-green pull request in another repository got no reviewer order for ~20 minutes each hour (a11ign/agent-org#1417). `Pacing` carries `belowFloor` beside `paced`, and a skipped lane is still reported unread, never clean. The floor is a judgement (half the reserve), not a measurement of one tick's cost.

## 0.208.0

### Minor Changes

- 82c7e0f: The org side can run an agent pull request's acceptance command, for same-repository agent branches only, and its verdict gates arming (a11ign/agent-org#1502, receiving side of a11ign#5460, ADR 0045 cut c). It runs on the HOST GATE, in a detached worktree of the pull request's merge ref, as an event on the project (plan a11ign#928 section 2). A pull request is eligible only when GitHub says it is not from a fork, its head repository is the base, its branch is `agent/*` and its author is an identity the host declares; every unreadable field is "not eligible", and an ineligible pull request has no checkout made and no command run. `orgSideAcceptanceEligibility`, `orgSideAcceptanceVerdict`, `checkoutPullRequestMerge`, `installPullRequestCheckout` (the checkout's lockfile installed offline with no lifecycle scripts; a checkout that cannot be prepared is `not-run`, never `fail`) and `releasePullRequestCheckout` are in `src/acceptance-commands.ts`; `acceptanceGateOf` in `src/work-gate/pr-orders.ts` arms only a `pass` AT THE HEAD the pull request is now at, and the `pr-green-unarmed` order names the withheld ones and says not to arm them by hand. **OFF by default**: `A11IGN_PR_ACCEPTANCE_BY_GATE=on` in the tick's environment turns it on, runs at most two commands per tick, and remembers a verdict by head in `acceptance-verdicts.json` in the reviewer state directory. The `acceptance-commands` CLI that a project's workflow runs is unchanged.

## 0.207.17

### Patch Changes

- 56035d3: A probe of a seat that has ended no longer writes herdr's `agent_not_found` / `pane_not_found` to the work tick's journal. The herdr runner in `src/herdr-agents.ts` now captures stderr and re-emits it only when it is a refusal other than "gone"; the three spawn sites in `src/wake.ts`, `src/herdr-agents.ts` and `src/work-gate/reads.ts` go through it, so every ended seat stopped writing once per probe per tick (agent-org#1487). A refusal that is not "gone" still reaches the journal, and a "gone" answer still rides on the thrown error for the callers that read it.

## 0.207.16

### Patch Changes

- 3eb5c25: The host gate refuses to arm an agent pull request that a11ign's `deliberateRefusals` job would have refused: a `hold:` label, a head that is not the branch's recorded tip, approvals that do not cover the head, a first commit that lacks the row's named tests, or a `Closes` GitHub will not honour (declared against `closingIssuesReferences`, and `Closes: none` against a closure). `arm-pr` and the sweep ask one verdict, `deliberateRefusalVerdict`, say the job's own reason once on the pull request, and arm nothing; a read that fails is a refusal to arm, never clear. A pull request whose head is in a fork, or whose author is no org login, is met by neither. Before, the gate armed such a pull request and a11ign's job was the only refusal (a11ign/agent-org#1501, receiving side of a11ign#5460).

## 0.207.15

### Patch Changes

- 5b372c2: A listed herdr agent whose pane is gone is ended, not a live holder (a11ign/agent-org#1413). `herdr workspace list` keeps a workspace whose pane was closed, in status `unknown`, so a closed row kept its claim labels while its `worker-<n>` stayed listed, and an order addressed to it was retried for ever. `readAgents` asks `herdr pane read` for each `unknown` agent's root pane and marks the entry `paneless` only when herdr answers `pane_not_found`; any other failure leaves it unmarked. The entry stays listed, so presence still means the seat exists and a start is not repeated. The closed-claim release does not count a paneless holder, so its labels are stripped on the next tick, and `sessionUnknown` treats its orders as unknown, so they are dropped at the existing `UNKNOWN_SESSION_MS` bound (#1416).
- 1d347d9: `api-pool-low`'s Spender sentence now states the pool's own used points (`limit - remaining`) beside the ledger's total and the share of them the ledger accounts for, and says so when that is under 90%; the `host/gh` hourly rollup keeps the pool's counter movement as a row's 8th field, so an hour trimmed out of the ledger reads as the counter saw it and not as its floor (agent-org#1420).

## 0.207.14

### Patch Changes

- e438b9a: The ledger's graphql points for a counter-less line are now shared out between the counter readings around it, not floored at one point. The ledger keeps one baseline per token window instead of per account, so an account that runs several token pools (`app:scheduler`) no longer reads most of its calls as floor. `--per-hour` and the hourly rollup that a trim writes settle the same way. a11ign/agent-org#1482.

## 0.207.13

### Patch Changes

- ae1b131: A worker or seat pane that `crash-recover` resumes after an unclean boot now has `AGENT_ORG_HOST` set: the resume command types `AGENT_ORG_HOST=<host declaration path> claude --resume ...`, so a pane started again after a crash has the host declaration the spawn gave the first one (agent-org#1484).

## 0.207.12

### Patch Changes

- 9b11ac0: `worker:state blocked` no longer puts the answer label back on a row a manager has already ruled on. When the reason is one a manager (orchestrator, product-manager or ceo) has ruled on since the worker's last `BLOCKED` comment with that same reason, the declaration writes neither the `answer:<session>` label nor a second comment: it prints one line naming the ruling comment and its time, and exits 0. A different reason is declared as before, and so is a repeat no manager has answered. The same holds when the worker's stop hook makes the declaration at its bound. Before, a repeat restored the label on a row nothing was owed on (a11ign/agent-org#1493).

## 0.207.11

### Patch Changes

- 5ddf1c9: A reviewer instance no longer mints its GitHub App token itself, so the App's private key is not read from the reviewer's sandbox (agent-org#1348). Wake mints the `reviewer` token into the instance's token directory (`node_modules/.cache/app-tokens`) before the pane opens, through `app-token.ts` into a scratch directory that replaces the token only on success, and refreshes it on each tick once it has less than 30 minutes left. A spawn whose mint fails is refused with the reason, and no pane opens. A host that does not declare `reviewer` as a `github-apps` role mints nothing, as before. Outside reviewers get no token.

## 0.207.10

### Patch Changes

- 0654fe1: The 5xx rerun ships ON (`CI_RERUN_ON_5XX.enabled`, agent-org#1180 behind the switch row a11ign#5230). A required check that went red on a GitHub 5xx, with no later error, is rerun once by the tick. The explicit OFF passed as `flags` to `rerunRedOn5xx` is today's route.

## 0.207.9

### Patch Changes

- d7449e6: The `worker:stop-hook`'s bound now routes the row it bounded: at the third refusal in a row for a claimed row with no pull request and no declaration, the hook makes the `blocked` declaration its refusal names, through `worker:state blocked`'s own path (the row carries `answer:product-manager` and the reason). Before, the bound only wrote a `stop-hook-bound` ledger line and routed nothing, so the row stayed claimed, undeclared and silent (a11ign/agent-org#1488, a11ign/a11ign#5478). A declaration the row cannot take is said on stderr and the stop is still allowed.

## 0.207.8

### Patch Changes

- 037b32c: Org health reports `required-red-on-5xx` (reruns the tick made on a GitHub 5xx, per day, with run ids) and `manual-reruns` (a person's rerun of a 5xx-red run), each only when the caller hands over its facts.

## 0.207.7

### Patch Changes

- dc2ec0b: The machinery canary reads an hour the account pause held Claude work as no baseline. `machineryCanaryTick` marks each sample it takes while `gate.accountLimitPause` holds an active pause (read by `pauseRecorded`, the one reader `account-limit.ts` also uses), and `signalReading` reads an hour BEFORE a flag's switch-on that holds such a sample as `unknown`, with a detail that names the pause, rather than as a surge over zeros (a11ign#5497). A flag whose every signal is `unknown` at the end of its hour stays `watching`, and is not `passed`. A pause that begins inside the hour a flag watches is still read, so a real regression is still reverted. The record is read from a leaf module, `account-limit-record.ts`, which both `org-health.ts` and `account-limit.ts` import: importing `account-limit.ts` into `org-health.ts` breaks the messaging tools' import graph (agent-org#1425).

## 0.207.6

### Patch Changes

- 2be9b1b: A closed row whose claim labels were left on it by its own merged pull request is released by the claim-stall tick, and the line saying so is written once per stand, not once per tick (a11ign/agent-org#1463, #1325). No merge settle clears an agent-org row's claim labels, because the close-rows sweep runs in the host repository's CI and was never copied here; the release now happens in the gate's closed-row read, which keeps its memory of the line in `closed-claim-lines.json` under the state directory.

## 0.207.5

### Patch Changes

- 61693f1: The usage-limit menu is no longer raised as a decision order (agent-org#1481). `raisePaneDialogs` read the menu as a dialog and sent its owner an order offering "switch to usage credits", so each time the allowance was spent every seat on the account became a decision order. A pane that shows the limit menu is now read as showing no dialog: the dated account wait and `limitMenuTick` own that screen. A non-limit dialog is raised exactly as before.

## 0.207.4

### Patch Changes

- 5fc5a51: The retrospective's hand-filed pin-or-bump count reads the issues created in the last 7 days, newest first, stopped at that boundary, instead of every issue of the repository in one list capped at 1,000. A repository past 1,000 issues read `unknown` on every day; it now reads the count, and a window longer than the pages the read may walk still reads `unknown`, never 0 (agent-org#1430).

## 0.207.3

### Patch Changes

- 3d7e7c5: A refusal for an unset `AGENT_ORG_HOST` made from a worktree of a clone that a host declaration's `clones` map names now names that declaration's path and the value to set (`AGENT_ORG_HOST=<path>`), where it named only the guessed `beside` path and no file to set (a11ign/agent-org#1433). The declaration is read only to name it; the refusal stays a refusal, and nothing is defaulted from it.

## 0.207.2

### Patch Changes

- 9c8a8a3: A pull request held on a declared wait is no longer ordered to rework a NOT CONVINCED verdict (agent-org#1466). The rework order was re-issued every tick for a PR carrying a `hold:*` label or an open `blockedBy` edge at its head, so `MAX_DELIVERIES` escalated it to `ceo` for a wait the tick had already read (a11ign#5496). The exemption is the one `failingChecksOrder` already takes for a red check on a held or waiting PR, and it ends the same way: the hold comes off, the edge closes, or a new head is pushed, and the order comes back on the next tick. A convinced verdict and the unreviewed-convinced order are unchanged.

## 0.207.1

### Patch Changes

- 179b20a: The daily retrospective reads the Claude allowance's pause from `account-limit.ndjson`: one line says how much of the 24 hours Claude work was held (`Claude work paused 22h51m of 24h`, or `not paused`, or `unknown` when the log cannot be read), and the idle minutes leave out the ticks that started inside the pause, saying how many minutes were excluded. A `worse` read on a day the pause covered more than half of is `paused`, not a regression. On 2026-10-15 the five numbers that read worse were all the 23 paused hours, and the retrospective filed them as an org failure (agent-org#1429).

## 0.207.0

### Minor Changes

- 1ecc054: The decision provider reads calibrated per-question confidence floors from `.agent-org/confidence-floors.json` (`{ "<use>.<question>": 0..1 }`), beside `decisions.json` and not in it, so the switches file still holds booleans only. A question's floor is its own `minConfidence` when it has one, then its calibrated floor, then the host's floor. An absent file means no calibrated floors, quietly; one that cannot be used says so once and every question takes the host's floor (agent-org#1445, #1205 Change 3).

## 0.206.21

### Patch Changes

- 03499eb: A refused `priority:chairman` row can be told to `ceo` once per reason, and not again after `ceo` has answered it on the row (agent-org#1456). Behind the machinery flag `chairman.refusedOnce` (off by default; switch it with `machinery:flag`). The order for a row refused for a native blocked-by edge (`blocked by #5311 -- declared on the row, and it clears itself`) was re-delivered every ~23 minutes with the same text, though `ceo` had answered on the row three times, and the stuck path could not name the row because its key carried no repository (`STUCK ... names no row of a repository this project declares`). With the flag on, `hierarchyOrders` keeps a first-telling ledger in `chairman-refusals.json` in the state directory, keyed by the row's repository and number, and silences a refusal only when a `decided-by: ceo` comment on the row is newer than its first telling. A changed reason, or a blocker the reason names that has closed while the row is still refused, is told again; a row with no `ceo` answer is told exactly as before. With the flag on, the cause key is `ceo/chairman-row-refused/row-<key>#<n>/<digest>` for a row of another repository and `row-<n>/<digest>` for the primary's, so `stuckSubjectOf` reads it. With the flag off, the order and its key are main's, unchanged.

## 0.206.20

### Patch Changes

- 4d74dfd: A lock-gridlock episode still standing an hour after its holder was woken is escalated once to `product-manager` (agent-org#1426). On the first tick a fired episode has stood 60 minutes (`BLOCKING_ESCALATE_MINUTES`) with at least 5 rows still shelved (`BLOCKING_MIN_ROWS`), product-manager gets one order under `ready-row-unclaimable`, with the holder, its held row, the shelved rows, the minutes, and the three ways out in order: the holder lands its change (with its pull request's review decision), its Region splits or narrows, or the shelved rows are re-sequenced behind it by `blocked-by`. The order says it escalates the wake already sent to the holder and releases no claim. Each held row gets a `lock-gridlock-escalated` row comment. The escalation writes no `lock-gridlock` ledger line, so it does not count as another occurrence. The episode records `escalated`, and a record written before that key reads it as not escalated.

## 0.206.19

### Patch Changes

- 6f25166: The pre-push armed-PR guard no longer refuses a push to an armed, green, up-to-date PR whose review is `CHANGES_REQUESTED` or `REVIEW_REQUIRED`, since such a PR cannot merge while `main` requires an approval. Only a PR whose decision is `APPROVED` still refuses, because its merge can complete underneath the push.

## 0.206.18

### Patch Changes

- 68fe9fc: A webhook-mode reconcile no longer treats a moved repository as explained by an event that named it before the content was read (a11ign/agent-org#1431). An event moves `bumpedAt` without re-reading anything, so a repository named after its baseline could hide a delivery the receiver never got. Held tags now keep `factsReadAt`, the time the content they were compared with was read: an event explains a move only when it named the repository after that read, and a repository no event named since then files one missed-delivery incident. The filed window starts at `factsReadAt`, not `bumpedAt`. A held tag written before this change falls back to `bumpedAt`, as before.

## 0.206.17

### Patch Changes

- f37a865: A tick the graph pacing kept off the primary's tracker lanes no longer says they were refused. The lanes were not asked, so `OUTAGE:` no longer fires for them, `claim-stall` no longer logs `could not be read -- NO claim was evaluated` for the open rows, and the offer says `PRODUCT ROW OFFER NOT READ (share X/Y): the open rows were skipped by pacing this tick` in place of `NO PRODUCT ROW OFFERABLE`. A primary lane that was asked and came back refused is still named as refused on the PARTIAL line, and a refused open-rows read now says gh's reason on stderr (a11ign/agent-org#1401). Off with `gate.graphqlPacing`, the same flag as the pacing.

## 0.206.16

### Patch Changes

- dfeb6b2: The machinery canary's bar is built from the higher of the hour before a flag and the trailing day's hourly mean, so one quiet hour no longer sets the bar at the org's base rate and reverts a flag that never touches a claim (a11ign/agent-org#1424, a11ign#5444). A day less than half recorded is not a baseline, and the rule is unchanged for it.

## 0.206.15

### Patch Changes

- 0c51a83: A queued handoff order whose session the org does not know (no pane, not a standing seat, reviewer or lead seat) is dropped once it has been unknown for two hours (`UNKNOWN_SESSION_MS`, the same bound as `HANDOFF_STALE_MS`). Before this, such an order was redelivered every tick and never dropped: 593 lines in 26 hours for agent-org#1416. `dropUnknownHandoffs` runs on each tick after the ended-session settle. Each drop appends a `dropped` record carrying the prompt (so `prompt:session` re-sends it), prints one `DROPPED` line, and comments on the row the order names. A session that comes back clears its clock, and nothing is dropped while the account is paused.

## 0.206.14

### Patch Changes

- fb2f1eb: A claim command run from a copy of `src/` outside a git work tree is the stale-rule guard unable to ask, not a failed claim: its `CANNOT ASK whether this checkout's copy of the rule is current: <dir> is not inside a git work tree` refusal is written as `claim-guard-held`, with no class and no repeat, and still counted by signal 26 through `readClaimRefusals` (agent-org#1458). Every other `CANNOT ASK` refusal of the rule's copy stays `claim-refused`.

## 0.206.13

### Patch Changes

- 689d85b: `tick-cost.jsonl` keeps at least a day of ticks. The cap it is cut past rises from 2 MiB to 4 MiB, so the newest half it keeps is 2 MiB: about 800 ticks and 30 hours at the rate the readback measured (about 26 an hour, about 2.5 KiB each). The half it kept before, 1 MiB, held about 400 ticks and 15 hours, so the tick-wall readback (agent-org#1210) could not read 24 hours from it (agent-org#1379).

## 0.206.12

### Patch Changes

- 5013b48: A claim refused because another session already holds the row (`is already claimed by`), or because its `Waiting-for:` is not yet true, is the claim guard working: it is written as `claim-guard-held`, with no class and no repeat, as the worktree cap, a B4 overlap and the rate limit already are (agent-org#1453). Every refusal text `row-claim.ts` builds is now listed once beside its kind in `CLAIM_REFUSAL_TEXTS`, and a refusal added without a kind turns `src/row-claim-refusal-kind.test.ts` red.

## 0.206.11

### Patch Changes

- 79dae06: `calibrateFloors` (`src/confidence-floors.ts`) reads the model-routing decision log and returns, per question, the lowest confidence floor at which the routing's answers were right at 0.8 over at least 30 judged answers, or the flat 0.7 with the reason it stands (a11ign/agent-org#1205). Pure: it reads no file and writes nothing, so it ships inert until a11ign/agent-org#1445 has it set the floors the provider reads.

## 0.206.10

### Patch Changes

- 704c9d5: A seat parked on the Claude limit menu (its pane offers "Stop and wait for limit to reset" and "Switch to usage credits") is freed by the tick once the reset in its transcript has passed: the tick sends it `esc` and nothing else, and says one line, `freed N seats from the limit menu: <labels>`. A menu seat is no longer told the declare-or-decide text, which kept a whole org blocked after the allowance came back (a11ign/agent-org#1412). Off with `gate.accountLimitPause`, the same flag as the account pause.

## 0.206.9

### Patch Changes

- 76a8d8d: With `prs.ownerRouting` on, a refusal (`pr-review-blocked`) on a pull request whose owner has ended (`owner-gone`) is ordered to the `engineers` pool, not to the ended `session:` label and not to `product-manager`. The prompt says the worker is fresh, names the branch, and carries the refusing review's words. The flag off, every order is unchanged (agent-org#1370, builds on #1325).

## 0.206.8

### Patch Changes

- 4e2ec6a: A gate tick whose only unread lanes were skipped BY DESIGN (`gate.graphqlPacing` below the pool's reserve, or a webhook tick no event named a repository on) now exits `PACED` (4) and says `N lane(s) skipped by pacing, none refused`, where it exited `PARTIAL` and the tick logged `one lane could not be read` on every tick: 663 consecutive ticks read as a fault that never clears (agent-org#1414). A refused lane, with or without paced ones beside it, is still `PARTIAL` with the old wording. The all-paced lines are in `src/repeating-lines.allowlist.json`; the refused ones are not.

## 0.206.7

### Patch Changes

- 280ec7d: The `host/gh` ledger carries the pool's own counter, so `api-pool-low`'s Spender sentence accounts for the pool and not for the floor. Measured 2026-10-13 for `a11ign-scheduler[bot]` (19:08Z to 20:08Z): the pool went from full to 5 of 5000 and the ledger held 1,557 graphql lines for it, none with a `cost` (a response names its cost only when the query asked `rateLimit { cost }`, and `gh pr list` and `gh issue view` build their own), so every line read as the one-point floor: about 30%. An `api graphql` call is now asked with `-i`; the response head's `X-Ratelimit-Used` and `-Reset` are written as the line's 11th and 12th fields and the head is taken out of the copy before the caller reads it. `settle` (`src/gh-ledger.ts`) reads the counter's movement between two readings as the points spent between them: a call whose reading it has is `read`, calls it has no reading for (`pr list`, `issue view`) share the movement with the reading that closed it (`shared`, an inference, said as one), and what no ledgered call accounts for is `unplaced`. The sentence says which: `4900 points by the pool's own counter: 3200 read off it, 1699 shared between calls it was not read for, 1 floor`. A ledger with no counter reads as it did, a floor, and says so. The wrapper's pinned digest in `host-project-paths.test.ts` moves with it.

## 0.206.6

### Patch Changes

- 5ef8b30: With the machinery flag `prs.ownerRouting` on (default OFF), an outside pull request that has not been updated for 7 days files one triage row (labelled `outside-pr-idle`, boarded in the Backlog) and wakes no session. A second tick files nothing for the same idle episode. With the flag off nothing is filed.

## 0.206.5

### Patch Changes

- ba36ae2: In `webhook` mode the gate applies its event gate without `gate.graphqlPacing`: a repository no event named and read within the 15-minute sweep is not re-read, and is reported unread. The flag was absent from the canary state, so the gate took a whole read every tick and its GitHub calls per hour did not fall at the webhook switch (agent-org#1353). The revert is `"source": "poll"`.

## 0.206.4

### Patch Changes

- d372938: A hold-reminder order quotes the manager direction posted on the held pull request (a11ign/agent-org#1397). The order that wakes a holder, and the decision asked of the escalation seat, were built from the hold's own facts, so a manager comment posted after the hold, such as "drop your hold", never reached either. Both now quote the newest three manager directions posted after the hold, verbatim and attributed by seat and author, each cut at 1200 characters, and name how many older ones they leave out. A manager comment counts only when its last `decided-by` marker names a manager seat; a comment with no seat marker is not quoted.

## 0.206.3

### Patch Changes

- 67677a7: With the machinery flag `prs.ownerRouting` on (default OFF), a dependency bot's pull request (Dependabot or Renovate) that goes red, conflicts or gets a not-convinced verdict is ordered to a worker, not to `ceo`, and `ceo` is not woken for it. Its other follow-ups stay withheld as before. The flag is off by default, and with it off every order is as it was (agent-org#1368).
- ebdf80e: The machinery-flag ledger no longer calls a canary-homed flag without a switch row when that row is in another declared tracker: a `ready` or `in-progress` row naming the flag in a non-home tracker now clears it, and a tracker whose read is refused makes the answer unknown rather than clean. `src/flag-switch-ledger.ts`. agent-org#1372.

## 0.206.2

### Patch Changes

- c452016: The reviewer's hand-off is one its App can perform, and an Acceptance that fails as written is `not convinced` (agent-org#1398, chairman class 3, a11ign/a11ign#928). The door refused `not convinced (environment)` with "hand the row to orchestrator", a label the reviewer App cannot write (no Issues write), so the refusal reached nobody. It now refuses an `(environment)` verdict only when it quotes no command, and names the verdict file, which the gate reads, as the hand-off. `row-review` says an Acceptance that fails as written is `not convinced`, with its command quoted, and that `(environment)` is for a failure that disappears outside the sandbox.

## 0.206.1

### Patch Changes

- 1613126: The tick reruns a required check that went red on a GitHub 5xx once, through the ticket port, and writes one `checks rerun on 5xx` line per rerun to `ci-reruns-on-5xx` beside the delivery ledger. Ships OFF (`CI_RERUN_ON_5XX.enabled`); with it off the tick is unchanged.

## 0.206.0

### Minor Changes

- 2915cc3: The ticket board can move a ticket to a working state as a worker starts implementing it. On a machine that sets the new `tickets.workingState`, such as "In Progress", a ticket not yet started, a planned one included, moves there when its run starts, through the new `TicketSource.moveToWorkingState`, which Linear implements. A ticket already started or finished stays where it is, and a planning run moves nothing. A team with no state of that name keeps the ticket's state, and the board's log says so, as it does for a move the tracker refuses; neither stops the run.

## 0.205.2

### Patch Changes

- b096a39: The ticket board no longer starts a worker that would run without the plugins `tickets.plugins` names. A worker starts in its ticket's own folder, which Claude Code treats as a project of its own, so a plugin installed only for another project was never loaded there, though the worker's settings enabled it and `claude plugin list` in that folder reported it enabled. The board reads Claude Code's install record before each run. A plugin installed only for another folder, not installed, or missing from the plugin cache ends the run before it starts, with the command that installs it for every folder. An unreadable record refuses nothing. Both briefs now tell a worker to stop for a person when a skill they name is missing, rather than follow a copy of its files.

## 0.205.1

### Patch Changes

- c185e79: A planned ticket whose team has no state of the planner's name keeps its state, and its plan is still attached. Before, the board refused it and the run ended for a person, so a planner state such as "Planned" broke planning for every team that calls its unstarted state "Todo". The board's log now names the ticket and the missing state. `TicketSource.attachPlan` returns that note, or null when it did all it was asked.

## 0.205.0

### Minor Changes

- 2ea7271: The ticket board can plan a ticket before it is worked. On a machine that sets the new `tickets.planner`, the Pick footer offers Plan first whenever a selected ticket has no plan of its own, and Queue says how many it will plan. Each such ticket's first run is a planning run, on a planning model and effort set in Settings apart from the run's (opus at high effort until changed). It is told the machine's planning instruction, changes no code, and is refused a commit, a push, a worktree and a pull request. When it writes the new `planned` outcome, the board attaches the files it left to the ticket and moves an unstarted ticket to the planner's state, through the new `TicketSource.attachPlan`, which Linear implements. The ticket goes back on the queue where it was, and its run is told the plan was not agreed with a person, so its pull request lists each decision the plan made. A plan the tracker refuses ends the run for a person, with its files kept. The Board shows a planning run as Planning, and a run's row names the planning model before the run's. The stop hook's refusal points at the outcomes the brief lists.

## 0.204.0

### Minor Changes

- fc50850: The ticket board's Pick tab filters by priority: Urgent, High, Medium, Low and No priority, each with its count, several at once, remembered in the browser. A priority keeps the epic above a ticket it keeps, as the plan filter does, and an epic's own priority does not decide it. `visibleTickets` in `board-view.ts` now takes its filters as one object.

## 0.203.0

### Minor Changes

- 42bf477: The ticket board's Pick footer chooses the model and effort for the batch about to be queued. They start as the default from Settings, and changing them applies to that batch only: the default is not saved, runs already queued keep their own, and the next batch starts from the default again. The footer says when a batch differs from the default and offers Use the default. A queue the board refuses keeps the batch's choice. The Pick tab's top bar now wraps, so the page fits a phone's width.

## 0.202.0

### Minor Changes

- 2c5cdaf: The ticket board no longer puts a secret in its URL, and a browser pairs once rather than at every start. A browser that has not paired is shown a pairing page: the new `agent-org ticket:pair` prints a one-time code, good once within 10 minutes and spent by five wrong guesses, and typing it gives the browser a session of its own as an HttpOnly cookie that lasts a year and survives restarts. The board keeps only the sessions' hashes, in `<stateDir>/tickets/browsers.json`, and deleting that file unpairs every browser. The board refuses to start on a file that does not hold sessions, rather than unpair every browser silently. Only the key makes a pairing code, so a paired browser cannot pair another. A script sends the board's key from `<stateDir>/tickets/board.key` as `x-ticket-token`, where it used to read a token from the board's output. Both files have mode 600, and the board refuses a key file another user owns or can read. `ticket:serve` prints the plain URL, and a code only when its output is a terminal. A request body that is not a JSON object, or is over 64 KB (1 KB for pairing), is a 400, and a key header with bytes outside ASCII is refused rather than crashing the board.

## 0.201.0

### Minor Changes

- 1a4e1d7: The ticket board has a Settings panel, opened from its header, for the choices that stand between runs: the model and the effort a ticket queued from now on runs with, and how many workers run at once. Each change is saved as it is made, and one the board refuses goes back to what is saved, with the reason shown in the panel. The Pick tab's footer names the model and effort Queue will use, and the Board names how many workers run at once, each with a link to change it. The model and effort are saved through a new `POST /api/choice`, which changes only the part it names, so two pages open at once cannot undo each other. Queueing no longer saves them. A saved model or effort the board no longer offers falls back to the default. The footer no longer hides under a section header that scrolls beneath it.

## 0.200.0

### Minor Changes

- ef01682: The ticket board's Pick tab marks a ticket that has no plan of its own, on a machine that names in the new `tickets.plan` the pattern a plan's file name matches, such as `"-plan-[^/]*\\.md$"` for NBL's create-ticket. A worker briefed without a plan starts without the agreed approach, so the mark shows which tickets need one first. It is muted when the ticket's parent has a plan, because a worker is briefed with its parent's plan too. An epic is never marked or counted, because no worker starts one. A Plan filter, with counts, shows only the tickets with a plan or only those without, each still under its epic, and is remembered in the browser. The names of each ticket's uploads come back with the list of tickets, in the same request to Linear, so the Pick tab makes no extra calls.

## 0.199.5

### Patch Changes

- 4d8576e: With the machinery flag `prs.ownerRouting` on (default OFF), a pull request the org does not own (review trust OUTSIDE, or authored by the chairman) keeps only the orders that ask a reviewer for a verdict. Its red checks, conflict, not-convinced verdict and changes-requested no longer wake a session. The flag is off by default, and with it off every order is as it was (agent-org#1325).

## 0.199.4

### Patch Changes

- 3252b1b: The test suite no longer reaches the network. It made live calls: the gate, run as a process by eight test files, asked githubstatus.com once a tick, 16 times a run, and a review-depth case reached api.typesafe.ai through the real `fetch`. On a laptop that is a test reading the internet, and in CI a GitHub incident changed what a test about something else saw. A second rstest setup file, `src/offline-setup.ts`, runs after the private `TMPDIR` and replaces each test worker's `fetch` with `offlineFetch` (`src/offline-fetch.ts`). It adds the same preload to `NODE_OPTIONS`, so every Node process a test starts, the gate's status worker among them, gets it too. Loopback and `data:` go through, GitHub's status page answers that all is well, and anything else fails as a dropped network does. A test's own stub still wins. The review-depth case meant "no triage block" but, through a default parameter, ran the JEV block with no fake `fetch`. It now builds the host with no triage block, and each "ask nobody" case asserts nobody was asked. No change to what the tool does.

## 0.199.3

### Patch Changes

- baff31b: A same-head re-fail reaches the owner a second time, behind `checks.sameHeadRefail` (agent-org#1185, half 2 of #1166), shipped OFF. A settled-red order's key named the head and not the run, so a rerun that failed the same way was the first failure's key and the delivered ledger dropped it; the owner was told once and never that the rerun failed too. With `agent-org machinery:flag on checks.sameHeadRefail --session=<you>`, a check that fails again at a head where an earlier run of it already reported a failure gets its own key (`.../<head8>/refail-<n>`), its order says it FAILED AGAIN, and the wake tick adds the failing assertion from the job's log. A head that has failed once, and every head with the flag OFF, keeps its key and its words byte for byte; a run that was only CANCELLED is not an earlier failure.

## 0.199.2

### Patch Changes

- 2e36a46: A reviewer instance can mint its GitHub App token and run a keyed repository's Acceptance again. `reviewerEnvironment` sets `A11Y_APP_TOKEN_DIR` to `node_modules/.cache/app-tokens` in the instance's own tree, beside the npm cache it already writes there, because `host/gh`'s default token directory is read-only in the reviewer's sandbox. Since agent-org#1347 a failed mint refuses the reviewer's call, so a reviewer could not post once the token an unsandboxed caller had cached expired (agent-org#1342). A keyed repository's reviewer also gets `AGENT_ORG_HOST`, as every worker does (#850): an agent-org checkout declares no project, so an Acceptance that imports the vocabulary refused at import in review (agent-org#1378) while it passed in the worker's pane. The primary's reviewer gets no `AGENT_ORG_HOST`, because its checkout declares its own project.

## 0.199.1

### Patch Changes

- 62246b6: Retiring a reviewer seat ends the runs of its causes (a11ign/agent-org#1392). A reviewer seat that was retired while one of its causes was at the delivery cap left that cause refused for ever: the cap is read from the ledger, and nothing could start a run to reset it. Retiring the seat now writes a `RESET` line for each cause it owns that has a run, and the gate starts a capped cause again when its seat is absent from the registry and a complete listing. The `RESET` is written before the new delivery, so the new run is not counted as the seventh. A live seat stays capped.
- db911bf: The stalled-claimant check no longer nudges an idle claimant whose claimed row names a machinery flag the canary is still watching. `canaryWatching` (`src/work-gate/claim-stall-tick.ts`) reads the canary file for flags that are switched on, have no final verdict (`passed` or `reverted`), and are inside their hour; such a holder reads as `canary-hour` (waiting), not stopped. A row's own declared wait keeps its kind, and a canary file that cannot be read still nudges a quiet holder.

## 0.199.0

### Minor Changes

- bfe47f4: A queued ticket-mode run waits while a ticket that blocks it in the tracker is not done, and starts once it is: when the tracker completes the blocker, or, for a blocker on the queue, once its run is Completed, which its pull requests merging is enough for. The board shows such a run as Blocked, with its own filter and the tickets it waits on, and it holds no slot, so a run queued later with nothing blocking it starts first. A canceled or duplicate blocker never lets go. Linear's "blocked by" relations are read through a new optional `blockers` on the ticket source, before a run first starts and again every two minutes, and nothing starts while the tracker cannot say. A run that waited names its blockers and their pull requests in its brief, and is told to check that a release it depends on is out before relying on it.

### Patch Changes

- 48222b3: A `release:*` announcement is no longer read as asking the chairman: a `?` at the end of a line, a `needs:chairman` or `answer:` label, and the word "reply" in its notes do not hold it back or flag it in the audit (a11ign/agent-org#1388). A release that quotes a change log, such as the v0.196.1 notes, was refused by the audience guard for those words. `announcementAsks(key, text)` in `src/messaging/audit.ts` is the one predicate, read by the delivery guard and the audit detector alike. Every other announcement kind is still read for all three checks, so a `milestone` or `incident` that asks is still refused.

## 0.198.0

### Minor Changes

- b4a9f2f: A ticket-mode worker's brief adds two checks before the commit. A subagent that has not seen the worker's reasoning reviews the diff, read only, for behaviour it changed but meant to keep, and each real finding is fixed with a test that fails without the fix. And each behaviour the pull request body claims, fixed, kept or changed, needs a test assertion of exactly that behaviour, run on the base: a fix fails there, and a kept behaviour passes there too. Review of nbl-ui-netbox#794 found three behaviour changes a passing suite missed, and a claimed fix whose test checked a neighbouring value.

## 0.197.1

### Patch Changes

- a8cd293: A tick that exits `CANNOT_ASK` because it could not read its lanes now records one blind sample in the machinery canary before it exits, so `blind-ticks` counts it. Such a tick also no longer restarts the held-order and approved-unqueued clocks the canary keeps for its suppressions.

## 0.197.0

### Minor Changes

- 9e9860d: A ticket-mode worker can call the connector tools the host file names in the new `tickets.connectors`, as regular expressions anchored at the tool's name with `^mcp__`, such as `["^mcp__claude_ai_Linear__(get|list|search|extract)_"]` for Linear's reads. Its brief names them, so it can read its ticket's parent, its blockers and related work in the tracker. Every other connector stays refused, a write to the same connector included, and a machine that names none refuses every connector, as before.

## 0.196.1

### Patch Changes

- 8f5592f: A reply that quotes a NOT CONVINCED review is no longer read as that verdict. `verdictAtHead` (`src/review-verdict.ts`) took a verdict phrase from any comment, so the PR author's own reply on agent-org#1352 ("Reply to the NOT CONVINCED review at `c84ce2fc`: ...") was the verdict at the head: the gate ordered `verdict-not-convinced` six times and never started a reviewer. A comment now counts only when it opens in the reviewer's form (`**Review of #<n> at ...`, or `Re-read of`) and was not written by the PR's own author. A review body counts as before, and a comment whose author is not named still counts.

## 0.196.0

### Minor Changes

- f0caee9: On the ticket board's Pick tab, a parent folds the tickets under it away and starts folded, remembered in the browser, and Expand all opens every parent with the sections. A parent's checkbox picks every ticket under it, at any depth, that is not on the queue already, and shows part ticked when only some are picked. A parent is never queued itself, so Select all and a section's checkbox leave it out too. A parent that is not yours now has the same checkbox.

## 0.195.4

### Patch Changes

- 1d34430: The trace's head-moved check reads the head out of a settled-red order key that ends `/conflicting` or `/refail-<n>`. `HEAD_OF_KEY` in `src/trace/aggregate.ts` was anchored at the end of the key, so such a key read no head, and a repeat whose head had moved to a different one counted as unchanged. Keys with no head before the suffix still read none.

## 0.195.3

### Patch Changes

- 9ff49cd: No test reaches the real `gh`. Traced on 2026-10-13 with a logging `gh` first on `PATH` and a stack hook in the test workers: six test files made 18 real calls, which CI's token-less `gh` refused and a laptop's answered with the engineer's account. Three wake files built `spawnClaimer` without `readRow`, so the tier check read the row's labels from GitHub. They pass an ordinary row now. `spec-lint.test.ts` left three of `readAll`'s readers at their defaults. `row-file.test.ts` left `createIssue`'s `run` at its default. `work-gate.test.ts` ran `rowsOffBoardOrSay` against the real `gh` on purpose and accepted either answer. Two readers had no seam, so each gains one with the same default: `rowsOffBoardOrSay` takes a `run`, and `retroClasses` takes `readOpenPrs`. Its test now pins both branches, a refused read said on stderr and an answered one silent. No change to what the tool does.

## 0.195.2

### Patch Changes

- f104dcf: `host/gh` refuses a reviewer's call when the reviewer App's token cannot be minted, and says why on stderr: it used to post the review as the account (`a11ign-bot`), which counts as the human's approval on `main`. Every other role still falls back to its account (a11ign/agent-org#1347, ruled on #1343).

## 0.195.1

### Patch Changes

- 732a124: A pull request from outside the org (a fork, or an author not declared by the org) is reviewed read-only: the reviewer is a read-only codex sandbox with no network, no dependency install, no command from the pull request, and no GitHub account in its environment, and the verdict is posted from outside the sandbox by the gate. A same-repository pull request by a declared identity is reviewed as before, with the same spawn arguments (agent-org#1311).

## 0.195.0

### Minor Changes

- 821c1b2: The ticket board reads a run as Completed once its pull requests have merged, as Linear's GitHub integration reports them, even while Linear still has its ticket in progress, which happens wherever a team's workflow does not complete a ticket on a merge. A run whose pull requests all closed unmerged reads as Cancelled. The In progress filter shows a still yellow dot, and only a working run's own icon spins. On Pick, a ticket sits under its parent whatever its own status, and a parent that is not yours, such as an epic someone else owns, heads its children without a checkbox; the board reads such parents through a new `GET /api/parents`.

## 0.194.2

### Patch Changes

- 2138612: The machinery canary's `blind-ticks` counts only the lanes the gate refused. A repository the gate skipped by design (paced below the pool's reserve, or not named by an event) is still named on the PARTIAL line, but no longer samples as a blind tick, so switching pacing on no longer raises the counter that says the org is blind. a11ign/agent-org#1329.

## 0.194.1

### Patch Changes

- 5619ec2: A `corpus` refusal from the acceptance scan names the fallback when it came from one. From a worktree with no `node_modules` there is no TypeScript parser, the scan reads a `runsRoot()` sentence in a string as a read (the case #1327 fixed), and the refusal now says it was found by the fallback full-text scan, why no parser could be loaded, and that it may not be a finding about the file (a11ign/agent-org#1340).

## 0.194.0

### Minor Changes

- 8cad42d: A ticket-mode worker's brief now carries everything a ticket's plan lives in. It gets the files attached to the ticket, not only the uploads its description links to, and each keeps its attachment title as its file name when that is a plain file name. A ticket that is part of a parent ticket also gets the parent's description, quoted so that its acceptance criteria for every part never read as the worker's own, and the parent's files in a `parent` folder. The brief asks the worker to read those files first, and, before it commits, to check its diff against each acceptance criterion and each decision that binds the ticket, naming in the pull request any it leaves unmet. The brief is written from the ticket as Linear has it when the run starts, so an edit made after the ticket was queued reaches the worker. The branch stays the one it was queued with. Only uploads to Linear are fetched with the key. A pull request or other link attached to the ticket is never requested.

## 0.193.3

### Patch Changes

- 5aaf42c: The `flag-without-a-switch` org-health reading also counts a machinery flag whose home is the canary state (`machinery-canary.json`) when it is merged more than two hours and still absent from that state, with no open `ready` or `in-progress` row naming it. The canary state is read through the reader `machinery-flag.ts` uses, and an unreadable canary file, a merge date git cannot give, or an open-row read that did not happen makes the reading unknown rather than clean (a11ign/agent-org#1324). `gate.graphqlPacing` is the flag this first finds.

## 0.193.2

### Patch Changes

- 8d70c69: A missed-delivery drift is one incident row per repository set, not one per reconcile window. A repository set that drifts again while its row is open joins that row, and one that drifts again within 24 hours of the row closing is folded into it rather than filing a second row (a11ign/agent-org#1330).

## 0.193.1

### Patch Changes

- 21e89dc: The acceptance-command scan charges a file `corpus` only for a `runsRoot()` CALL in its code, not for a string literal that merely names it (a11ign/agent-org#1327). A row whose Acceptance file sits next to a test that only quotes `runsRoot()` in a title or a message was refused at `pr:open` as needing a corpus it never reads. The two env-var spellings (`RUNS_ROOT`, `A11Y_RUNS_ROOT`) stay charged even inside a string, because `process.env["A11Y_RUNS_ROOT"]` is a real read; a `runsRoot()` call inside a template substitution stays charged too.

## 0.193.0

### Minor Changes

- a2bbca8: A ticket-mode run that ends `needs-human`, `wrong-repo` or with no outcome is parked rather than closed: its herdr workspace stays open and holds no slot, so a person can answer the agent. When the agent works again the run is live again, its old outcome is moved to `outcome.prev.json`, and the worker writes a new one. The board's new Close action shuts a parked run's workspace and keeps its outcome. The host file's optional `tickets.terminal`, a web address with `{workspace}`, `{pane}` and `{key}`, gives each live or parked run an Open terminal link, such as herdr web ui's terminal for that pane.

## 0.192.1

### Patch Changes

- d0e33a5: A `ci-shared-failure` incident row the gate files is boarded when it is filed: it is on Project 1 at Status `Backlog` with the `out-of-release` and `backlog` labels, so `row-off-board` no longer orders product-manager to board a row that has no Region or Acceptance (a11ign/a11ign#5405). A board step that fails leaves the row not filed, and the next tick joins it and boards it. The incident body says it is a signal for `orchestrator` and carries no claimable work.

## 0.192.0

### Minor Changes

- 24f1530: The ticket board's Board tab is a runs view after GitHub's Actions runs: every run in one list with a status icon (a spinning ring while it works, a check once done, a cross when it failed), and a filter per status with its count. A run is Completed once the tracker completes its ticket, which Linear does when the ticket's pull request merges: `TicketSource` gains an optional `stateTypes` read, the Linear source answers it in one batched request, and the board asks every two minutes about finished runs whose ticket is still open.

### Patch Changes

- 5367408: A claim refused because this checkout's copy of the rule is behind the release is written to the failure ledger as `claim-guard-held`, the guard working, not as `claim-refused`, so it is no class and no repeat (agent-org#1316, a11ign/a11ign#5282). A class in `.agent-org/failure-classes.json` may carry `countedSince` (an ISO time): its ledger refs before that time are no occurrence, so a class whose guard was fixed does not repeat on the history of the defect it fixed. A `countedSince` that is not a time makes the index unreadable, a stated gap, never a silent count of everything.

## 0.191.2

### Patch Changes

- d329827: The daily reading on #928 can quote the count of hand-filed pin or bump rows and of stuck Renovate PRs, behind the machinery flag `retro.pinBump`, which is OFF by default and switched with `machinery:flag`. With it OFF the report is unchanged. With it ON, the home repository's issues are read as a plain list (never a search) and each population repository's open PRs are read, and one line quotes both figures; a refused read shows as `unknown`, never 0 (agent-org#1245, after the leaf of agent-org#1172).

## 0.191.1

### Patch Changes

- 26f66fd: A sweep that overran its 60-minute CI box and was released by the guard is no longer counted as a `sweep-overrun` repeat. The release is recorded once as `sweep-window-released`, a counter with no class and no repeat, and the row keeps its overrun comment. `sweep-overrun` is written only for a claim refused on that Region after the overrun notice, with the refused row as the ref (agent-org#1314).

## 0.191.0

### Minor Changes

- ebf4960: Ticket mode reads `tickets.plugins`, the Claude Code plugins every worker runs with, and enables them in each worker's own settings file: a worker starts in its ticket's folder, where none of the person's project settings apply. Workers are no longer told they have no browser, so a machine whose tools can take screenshots gets them in its draft pull requests, and the hook no longer refuses one machine's screenshot skill by name.

## 0.190.0

### Minor Changes

- 3d68c59: A new flag, `gate.accountLimitPause` (default off; `machinery:flag on gate.accountLimitPause` turns it on), pauses the account's Claude work while a Claude session shows its allowance message (agent-org#1307). The pause is recorded per account (the home directory the seats share) in `account-limit.json` until the reset it names; a record that cannot be read holds the pause until it is repaired, and a flag whose state cannot be read is not taken as off. While it holds, no row is claimed for a Claude spawn, no Claude worker, manager or `claude -p` decision run starts, and no prompt goes to a Claude seat. Codex reviewers, review orders, the merge queue, CI reruns and the sweeps carry on, and a claimed row keeps its claim. Entering and leaving the pause are each said once. Revert: switch the flag off.

## 0.189.3

### Patch Changes

- e5434c7: The tick's standing record row is created with `lane:ceo`, `backlog` and `out-of-release` instead of `lane:ceo` alone, so the gate's `settleOffBoardRows` boards it at Backlog and `row-off-board` no longer asks a manager for a Status the sanctioned `row-file --board` refuses a standing record. a11ign/a11ign#5275, agent-org#1229.

## 0.189.2

### Patch Changes

- a77e855: `denialShape` names `nested-shell-c` for a `bash|sh|zsh|dash|ksh -c` whose script holds a `$` or a backtick, whether or not an `rm` is in it, so a denied nested shell with no removal in it is no longer `other` (agent-org#1275). The shell set and the `-c` option form match the PreToolUse hook `refuse-unreadable-command.ts`.

## 0.189.1

### Patch Changes

- 9166ac5: The claim path reads its row over REST (`gh api repos/<repo>/issues/<n>`, and the comments as `--paginate --slurp`, the last 100 kept) instead of `gh issue view`, which is GraphQL. An exhausted GraphQL pool no longer refuses every claim, because the core REST pool is separate. A REST `state` is lower case and is mapped to the `OPEN`/`CLOSED` the claim reads; a failed or non-JSON answer still throws and refuses, as it did before. A rate-limited refusal names its cause on the ledger line (`api-pool-exhausted; gh said: ...`), and still counts as guard-held. agent-org#1302.

## 0.189.0

### Minor Changes

- dac3e17: Ticket mode reads two optional host-file keys. `tickets.brief` names a markdown file that joins every worker's brief under "On this machine", so a machine can say how its workers share it, such as which command starts a dev server without taking a fixed port. `tickets.deny` lists Bash commands the PreToolUse hook refuses as well as its own, each a regular expression with the reason the worker is told. A host that declares neither is unchanged.

## 0.188.7

### Patch Changes

- 8add992: Ticket mode's status sections start collapsed, open and close from anywhere on their header, keep that header in view while their list scrolls, and can all be opened or closed with one button.

## 0.188.6

### Patch Changes

- 190f62d: `readPrs` no longer writes `work-gate: the open list is read whole (too-old: ...)` for a repository whose open list is EMPTY. An empty list is never remembered (the first-wave rehearsal answers `[]` to every call), so a repository that went empty kept its old entry, which aged past the reconcile and logged the line on every tick for as long as it stayed empty: 60 consecutive ticks on 2026-10-13 while a11ign/a11ign had no open pull request (05:27Z to 07:47Z), which `repeating-lines` rightly reported as a defect. The read is unchanged (it was always the whole one); only the line, which is now written after it and only for a list that is not empty or a read that was refused. a11ign/agent-org#1300; the digest of 2026-10-13T07:50Z.

## 0.188.5

### Patch Changes

- f7b98ff: A release dispatch that published clears the release-failure streak (a11ign/agent-org#1298). The publish check looked for a job named `release`, but a called workflow's jobs are named `release / <job>` (run 38332090768: `release / publish`), so no dispatch read as published, every release read as promote-only, and a release that shipped kept the earlier failure as the newest verdict. The check now matches `release / publish` with a `success` conclusion, and a promote-only dispatch, whose `release / publish` job is skipped, still reads as no verdict.

## 0.188.4

### Patch Changes

- 106d51a: The release-failure alarm (`failureStreak`, signal `release-run-failed`) no longer counts a `status` run's success as a release, so two failed pushes followed by a promotion read as a streak of 2, not zero. A `push` success still clears the streak. A `workflow_dispatch` success clears it only when that run's `release` job published (`releaseJobPublished`, read from the run's jobs); a dispatch that only promoted an existing tag does not. a11ign/agent-org#1273.

## 0.188.3

### Patch Changes

- eea1e16: A refusal that is the claim guard working (the worktree cap, a B4 overlap, a tree or branch that already exists, and a read the rate limit refused) is now written to the failure ledger as `claim-guard-held`, not `claim-refused`. `class-repeat` counts it as no class and no repeat, so it no longer trips `class-repeat` on a claim-refusal storm. The failures of the claim path (an unreadable read, B4 not askable, a rule copy behind the release, an unknown tracker key) stay `claim-refused`, with the cause on the line. Signal 26 still reads both kinds. a11ign/a11ign#5282.

## 0.188.2

### Patch Changes

- 19a5c82: A claim that meets an existing local branch of its own row adopts it, with its commits, when an earlier claim record names that branch or its trailing row number is this row's and origin holds it: a row the gate released is no longer refused its own pushed work. Another row's branch, a local-only branch no record names, and a branch a tree already stands on are still refused, and a claim that loses keeps an adopted branch rather than deleting it.

## 0.188.1

### Patch Changes

- efdb885: A pull request refused for a red cross-repo leg is disarmed, not only commented on. `runArmPr` now runs `gh pr merge --disable-auto` on a `cross-repo-red` verdict, reads the auto-merge request and the merge-queue seat back, and reports the outcome (`disarmed`, `already in the queue` or `already merged`) on the marker comment's first line and in the log. A queued pull request is dequeued through the existing dequeue primitive; if the dequeue fails, or the pull request is still armed after the write, the run exits `CANNOT_ASK` and the comment names the command to run by hand. `open-blocker` and `ejected` refusals are unchanged. agent-org#1278.

## 0.188.0

### Minor Changes

- ff2eb4a: A ticket-mode worker now chooses the repository itself: it starts in the ticket's own folder beside the host file's `clones`, reads the ticket, and makes its worktree with the new `ticket:worktree <repo>` command, which keeps the branch rules in code. The board shows the repositories once they are made. Nobody picks a repository: the Pick tab's repositories bar is gone, and `POST /api/queue` no longer takes `repos`. The Pick tab also filters by Linear project (several at once, with counts) beside the search and folds each status group, both remembered in the browser. The page's logic is a tested module (`board-view.ts`), served to the browser with Node's type stripping.

## 0.187.0

### Minor Changes

- 8494be0: Ticket mode's queue starts paused: a ticket you queue waits on the Board until you press Start workers, and Pause stops new starts while leaving running workers alone. The choice is kept in the queue file, so it survives a restart of the board. The Queue bar now shows on the Pick tab only.

## 0.186.1

### Patch Changes

- d65c5a6: A claim on a row whose `Waiting-for:` line is unmet is refused before any write (`unmetWaitingFor` in `claim-stall.ts`, asked by `row-claim.ts`), so a claim the gate released on a declared wait is not taken again while the wait holds. A condition that is true, or unknown, is still claimable.

## 0.186.0

### Minor Changes

- 1771bab: The reviewer can review with a `row-review` skill (agent-org#1268): the Spec item table, Tests and correctness, and Standards, with the verdict rule that a partial, missing or deferred Done-when item, an unexplained out-of-Region path, an untested changed behaviour, a correctness defect or a duplicated helper is `not convinced`. `skills/row-review/` ships in this repository (the adaptation of mattpocock/skills `code-review`, MIT, with its `LICENSE`), `host:install` copies it to `~/.codex/skills/row-review`, and `host:check` reports it NOT INSTALLED or STALE. The reviewer's order names it only behind the machinery flag `review.rowReviewSkill` (OFF by default; `agent-org machinery:flag on review.rowReviewSkill --session=<you>`). With the flag off the order is the old one with one sentence removed: it asked for "one comment" where the reviewer role file says to post none. `node scripts/review-eval.ts --set blind-2026-10-12 --require 9/11` re-runs the skill over the eleven labelled pull requests (five `not convinced`, six `convinced`) with the reviewer's own model and effort, posts nothing, and exits 1 unless at least nine agree and every `not convinced` does.

## 0.185.1

### Patch Changes

- 744e392: `closing-pr-merged` reads a `Closes owner/name#n` line, so a merged pull request that says `Closes a11ign/agent-org#1204` names that row while it is still open. Before, only the unqualified `Closes #n` was read, and a row whose PR had merged stayed open. A row number named by another repository never closes this tracker's row.

## 0.185.0

### Minor Changes

- 7de7ba3: Ticket mode: `agent-org ticket:serve` starts a local board where you pick your assigned Linear tickets, queue each to one or more repositories with a model and effort, and a pool of Claude workers (one herdr workspace per ticket, in its own session) turns each into draft pull requests or an outcome saying why not. `ticket:hook` holds each worker to a draft and an outcome file. Configuration is the host file's `clones` and an optional `tickets` block, which no existing reader reads, so a host that declares neither is unchanged. The README gains a "Ticket mode" section.

## 0.184.7

### Patch Changes

- b94c4b9: The herdr calls that open a workspace, start an agent and close a workspace (`openPane`, `agentStartArgs`, `closedNote`, with `herdrReason`) move from `wake.ts` into `herdr-agents.ts`, and they and `readAgents`/`readAgentSessions` take an optional `{ session }`. Absent, every call names `--session org` exactly as before, so the tick's behaviour is unchanged. A second mode can now run the same calls in its own herdr session.

## 0.184.6

### Patch Changes

- 0a76029: A tick whose open rows were not read records no `owner-unresolved` failure. A pull request the owner ladder could not look up because the rows list was empty (the read refused, or nothing read) reaches the `ceo` rung still, but it is no longer filed as the ladder failing: the tick says how many it left out on stderr, and a pull request whose rows WERE read and who still lands on `ceo` is recorded as before (agent-org#1271).

## 0.184.5

### Patch Changes

- 712f0f2: A claimed worktree refused for its toolchain names why the claim's install did not leave one: `the claim's install: install failed: <first error line>`, `not ready: <what>`, or `no install ran` when the claim reported none. The outcome is read from the claim's own STARTED line, so a refusal says what the install did instead of only that `typescript` does not resolve (a11ign/agent-org#1265).

## 0.184.4

### Patch Changes

- 46c4f8e: The order that says a row closed under an open half of itself carries its own cause, `row-closed-under-open-half`, instead of reusing `ready-row-unclaimable`. That cause keeps its one meaning, a refused claim, so the trace and the seats' routing no longer read a closed row as a refused one (agent-org#1060). The order is still said once per (row, half), and its record and its routing identity are unchanged.

## 0.184.3

### Patch Changes

- 644654b: `PROJECT_REF` in this repository's CI is advanced by a Renovate regex rule (`renovate.json`, extending `local>a11ign/.github`; a11ign/a11ign#5153, item 1), the one pin that was not Renovate's. A bump is a digest update of a11ign/a11ign `main` opened on `bot/project-ref-bump`, the branch `src/ci-failure-class.ts` reads to class a pull request red only on pin drift as waiting on the bump, and the preset's automerge hands it to GitHub's auto-merge, so this repository's own `gate` and the merge queue decide it. `src/packaging/renovate-project-ref.test.ts` runs the rule's pattern over the real `ci.yml` and holds the branch name to `PIN_BUMP_BRANCH`; `ci.yml` copies `renovate.json` into the project tree beside the tool so that test can read it. `project-ref-bump.yml` is NOT deleted here: it goes in its own pull request once one Renovate bump has merged. Revert: `"enabled": false` in `renovate.json`.

## 0.184.2

### Patch Changes

- f0635e9: The GraphQL pacing gate (`gate.graphqlPacing`, still off by default) now reports what its webhook event gate drops. A repository no event named is listed as unread, with its reason, instead of being skipped silently. On an event-gated tick that names neither the home repository nor a due sweep, the primary's tracker lanes and `orgHealth` are skipped and reported unread, as a paced skip already is.

## 0.184.1

### Patch Changes

- 9013abe: A pull request the reviewer approved at its head, that GitHub still holds as `REVIEW_REQUIRED`, is now filed under its own cause, `pr-approval-not-counted`, and addressed to `ceo`, instead of `pr-checks-failing` to its owner. A red head still reads `pr-checks-failing`, and a draft keeps the reviewer's order (#1249). The approval is in hand, so the reviewer is not asked again, and the question of which rule still owes a review belongs to `ceo`.
- 60efeea: With `workers.ceoOneShot` ON, the ceo's one-shot lane converts a ready `lane:ceo` order only when its row is a PATH row, one that names the files it changes in its Region. A DECISION row (no Region, an empty Region, or a Region that says its deliverable is not a commit) keeps the gate's order, so the standing ceo seat takes it as before (a11ign/agent-org#1138). The flag is still OFF by default, and with it OFF nothing changes.

## 0.184.0

### Minor Changes

- 461faec: The health check can now name an approved pull request held at `REVIEW_REQUIRED` for more than 10 minutes, with its age and the approving identity, behind the machinery flag `health.approvedRequired` (a11ign/agent-org#1248). The flag is OFF by default, so nothing changes until the flag is turned on. The finding says the approval does not count toward the merge rule (usually a permission or a rule that excludes the approver), not that a check is failing. A new head, a merge or a close clears it.

## 0.183.3

### Patch Changes

- 0e159bb: A refused issue read in the claim now says why `gh` failed, on the refusal's first line and so in its `claim-refused` failure-ledger line: `could not read issue #N from <repo> -- refusing to guess whether it is claimed (gh said: <gh's first stderr line>). …`. Before, the cause was on the second line, which the ledger never kept, so a rate limit, a missing issue and a 401 all read the same (a11ign/a11ign#5282, agent-org#1246). With gh silent the line reads as before.

## 0.183.2

### Patch Changes

- 612e0ad: The daily reading's count of hand-filed pin or bump rows and of stuck Renovate PRs (`src/pin-bump-measure.ts`) is a pure leaf that reads nothing, and a refused read is `unknown`, never 0. Nothing calls it yet; its wiring behind a default-OFF flag is a separate row (agent-org#1172).

## 0.183.1

### Patch Changes

- 3355851: `ownerOfPr` gains an `automation-writer` rung after `owner-gone` and before `chairman-author`: a pull request the writer app (`octo-sts`) opened on an `automation/` branch, with no live session label, no row owner, no branch owner and no stamp, names `ceo` with `source: "automation-writer"` instead of falling off the ladder, so `owner-unresolved` stops recording a correct address as "nobody could be named" (a11ign/a11ign#5210 and #5283). It reads the writer's login in all three spellings (`octo-sts`, `app/octo-sts`, `octo-sts[bot]`) and the `automation/` branch prefix; a worker account's pull request on an `automation/` branch and the writer's pull request on any other branch still reach `ceo`'s last rung and are still recorded. The stalled, conflicted, verify, remedy and not-convinced orders say "the writer app opened it" for it, not "its label names you". a11ign/agent-org#1239.

## 0.183.0

### Minor Changes

- 643b3b3: The gate can now pace its GraphQL spend against a reserve of 1000 points, behind the machinery flag `gate.graphqlPacing` (a11ign/agent-org#1240). The flag is OFF by default, so nothing changes until `agent-org machinery:flag on gate.graphqlPacing` is run. While it is on and the pool is below the reserve, a tick skips `orgHealth` and the other repositories' lanes first, and names each skipped lane as unread, so a skip never reads as clean. On a webhook host, the other repositories are read only where the event queue names their code or tracker repository, or where their last read is 15 minutes old. The primary's claims and wakes are never skipped.

## 0.182.9

### Patch Changes

- 2721813: The org-health pass asks its `gh` reads together through the first-wave mechanism (agent-org#1225): the release runs, release failures, fleet-build incidents, team access, the latest merge and the board's reads are read as one wave, and the effects (raising release incidents, lifting holds, posting the board's truth) run after it on the data that wave read, once. The class-repeat rows and the release-behind cache stay effects, outside the wave. The tick's `gh` spawn count on the org-health fixture is held at a ceiling in `docs/gh-call-baseline.json` by `src/packaging/tick-budget.test.ts`.

## 0.182.8

### Patch Changes

- 32c4e55: An announcement that asks the chairman something can now be refused before any send, behind the machinery flag `messaging.refuseAskingAnnouncements` (OFF; agent-org#1222, a11ign/a11ign#5112). With the flag ON, `deliver()` refuses an `announcement` whose text ends a line in `?`, or carries a request marker (`needs:chairman`, `answer:`) or the word "reply", outside a `release:` key. The refusal names the remedy (put the ask on a row with `needs:chairman` and a BRIEF, #3409), is written to the ledger as `invalid` with `misuse: announcement-question`, and is recorded once in the failure ledger under `messaging-audience-misuse`. Nothing reaches the provider. The predicate is the audit's own `asksSomething`, so the guard and the audit cannot disagree. With the flag OFF, which is the default, nothing changes.

## 0.182.7

### Patch Changes

- a664fe5: `blocker-cleared` no longer types an order for a row of another tracker whose open pull request closes it by that tracker's own reference (`Closes owner/repo#N`). The reference is read against the row's own tracker, so the holder is no longer asked to pick up work that is already in review. A bare `#N` counts only when the pull request is in the same repository as the row; a bare `#N` in a pull request of another repository no longer resumes the primary row `#N`.

## 0.182.6

### Patch Changes

- f5b6ab0: `prune.holdOpenPr` (agent-org#1167) is registered as a machinery flag, so `agent-org machinery:flag on prune.holdOpenPr --session=<you>` can switch it (agent-org#1221). It shipped OFF with nothing able to turn it on: the flag was read from the canary state but was in no registry, so the command refused it and the org-health digest listed it as `flag-without-a-switch`. `prune.holdOpenPr` is now in `FLAG_REGISTRY` and in `FLAGS_WITH_ANOTHER_HOME`, so the switch is accepted and the digest no longer counts it. The flag stays OFF until it is switched, and the prune is unchanged while it is off.

## 0.182.5

### Patch Changes

- 44af960: No behaviour change: the gate's stale-wait lift and board truth audit are each split into a read step and an effect step, run in the same order on the same data. `liftableWaits` and `readBoardTruthAudit` read; `applyHoldLifts` and `postBoardTruth` act. The read steps are tested against a recorded runner that refuses any effect (agent-org#1209).

## 0.182.4

### Patch Changes

- aa82285: `holds.recheck` (agent-org#1165) is wired to its flag and has its switch (agent-org#1187). It shipped OFF with nothing able to turn it on: `perPullRequestOrders` called `sharedFileOrders(prs)` with no option, and the flag was in no registry, so `machinery:flag on holds.recheck` was refused and the org-health digest listed it as `flag-without-a-switch`. `decide` now reads the flag from the canary state (`recheckFlagOn`, absent or unreadable is OFF) and passes `{ nowMs, recheck }` to `perPullRequestOrders`, which passes `recheck` to `sharedFileOrders`; a caller that passes a bare clock, as every caller did, gets today's ordering byte for byte. `holds.recheck` is in `FLAG_REGISTRY` and in `FLAGS_WITH_ANOTHER_HOME`, so `agent-org machinery:flag on holds.recheck --session=<you>` is the switch and the digest no longer counts it.

## 0.182.3

### Patch Changes

- 2b0db7f: The trace pages are no longer the node's one file-path Tailscale handler: `host:install` ships `trace-publish-serve.service`, a loopback-only server (`127.0.0.1:8788`, read-only, GET and HEAD, no listing) on the publication directory, and the `8443` tailnet mount is `tailscale serve --bg --https=8443 http://127.0.0.1:8788`, a proxy handler, so an operator can change Funnel mounts without root. The unit restarts on failure and `host:check` asks of it what it asks of the other long-running services (agent-org#1159).

## 0.182.2

### Patch Changes

- 72849c9: A merge-queue entry that stands `AWAITING_CHECKS` for more than ten minutes (`QUEUE_ENTRY_NO_RUN_MINUTES`) with no `merge_group` run on its group's head commit is named by the gate, dequeued and armed again ONCE with no model turn, commented on the pull request (`queue-entry-no-run: <sha>`), and counted per day (a11ign/agent-org#1195; a11ign#928 sat 50 minutes on an entry whose CI never started). It is behind the machinery flag `queue.queueEntryNoRun`, which ships OFF and is switched by `machinery:flag`; with it OFF the cause reads and writes nothing. A run list that could not be read is "unread", never "no run". The act is taken on the tick after the entry is first seen, and the once is keyed on the pull request (a re-queue builds a new group sha) and written before the dequeue. A repeat on the same pull request is not re-queued: it is raised as the `queue-entry-no-run` org-health signal, with `queue-head-age` carrying the position-1 entry's age; both are `digest` classes. The entries read, the runs-by-sha read and the `dequeuePullRequest` mutation are argument builders in `src/ticket-port/queue-entry-reads.ts`, so `docs/gh-call-baseline.json` is unchanged. The dequeue was not run against a live entry and whether it clears auto-merge is not known.

## 0.182.1

### Patch Changes

- c30f446: The claim guard that refuses a worktree's removal reads its row in the repository the tree belongs to: a `wt-<key>-<n>` directory is the tracker keyed `<key>`, and a `wt-<n>` directory is the first tracker's. A key no tracker declares is refused as undeterminable, never read in the primary's repository, where the same number is another row. `rowsClosed` reads the same row (agent-org#1216).

## 0.182.0

### Minor Changes

- c61135a: A tick that overran its threshold no longer wakes a session (agent-org#1208, chairman a11ign#928): `reportIfSlow` records the tick's cost line on ONE standing row, a comment edited in place that carries the rolling 24 h table of slow ticks and the p50/p95 tick wall, and `slowTickOrders` is gone. The row is the one `units.tickRecordIssue` names in `.agent-org/project.json`, never found by title. A tick that was KILLED still wakes, unchanged (`killedTickOrders`). A write the record could not make is not silent: it is kept in `tick-record.json`, the next tick retries it, and org-health carries one `tick-record-unwritten` line (a digest class, so it rides the next order and never wakes ceo per overrun). The standing row is named by `units.tickRecordIssue` or, when none is declared, created once (`lane:ceo`, not `ready`) and its number kept in the tick's state; never found by title. Tick wall p50/p95 and `tick-overran` wakes per day (slow reads 0, killed is the one that wakes) are read from the same cost file and wake ledger by the weekly report and by a new `tick-wall-high` org-health reading (a digest class).

## 0.181.25

### Patch Changes

- 6fd1e03: Behind `prune.holdOpenPr` (off unless ON in `machinery-canary.json`), the worktree prune keeps a removable tree while an open PR names it: a PR whose head branch is the tree's branch, or whose labels carry the tree's session. The held line names the PR. A listing of open PRs that cannot be read keeps every removable tree and says so. Off, the prune is as before and GitHub is not asked. `src/prune-worktrees.ts`. a11ign/agent-org#1167.

## 0.181.24

### Patch Changes

- 046d421: A required check that went red on a GitHub 5xx now has a decider for a single rerun, in `src/ci-rerun-on-5xx.ts`. It is shipped OFF (`ci.rerunOn5xx`), so nothing changes until the switch is turned on. With the switch on, a failed job whose last error line is a GitHub 5xx and whose head has had no rerun is answered `rerun`; every other case is answered `owner`, as today. The rerun itself is not made yet: it goes through the ticket port in a follow-up (agent-org#1180, #1217, #1218).

## 0.181.23

### Patch Changes

- 8de015d: The red-check class is now read from the failing assertions by default (`CI_CLASS.assertionsOnly` ships ON, a11ign/agent-org#1166 behind the switch row a11ign#5216). A passing test that prints "rate limit" or "502" beside a real failure is `own-defect`, routed to its owner, not `infrastructure`. A runner lost before any assertion ran is still `infrastructure`. `readCiFailure`'s `flags` argument takes `{ assertionsOnly: false }` for the whole-log read the classifier had before.

## 0.181.22

### Patch Changes

- 2e2011f: The ticket port reads a repository's open pull requests through `readOpenPullHeads`: number, url, head branch and label names, read through an injected runner. A refused runner, a non-list answer and a listing that fills its limit are each a named failure, never an empty list. Nothing calls it yet; agent-org#1167 is its consumer, so nothing changes in behaviour. `defaultGh` in `worktree-removal.ts` is exported, its spawn unchanged (agent-org#1193).

## 0.181.21

### Patch Changes

- f37bb50: A webhook reconcile no longer files a missed delivery when only a repository's ETag moved. The tag can change between two reads of the same issues list (the same five items, different tags), so drift now needs the newest `updated_at` or the item count to have moved too; a tag that moved over the same content is counted for the day in `read-cache/event-drift-suppressed.json` and not filed. The drifts of one reconcile pass are filed as one incident naming every drifted repository, not one per repository (a11ign/agent-org#1207).

## 0.181.20

### Patch Changes

- fc36764: The daily retro counts two things nothing counted before (a11ign/agent-org#997, split from #5098): red pull requests the gate held as a shared failure and then released, read from the tick journal's `ci-shared-failure: holding …` and `ci-shared-failure: released …` lines, and `ci-shared-failure` incident rows closed as "not the same failure", read from their closing comments. A pull request counts once per window, and its release counts only when its hold began inside the window. Each count above 0 files an incident through `recordFailures` in `dailyRetrospective`, one per pull request (per UTC day of release) and one per closed row. A count nobody could read (the journal, or the closed-row read refused, at its 500-row ceiling, or missing comments past its first page) reads `unknown`, never 0.

## 0.181.19

### Patch Changes

- b0ae172: A red check's class is read from its failing assertions, behind `CI_CLASS.assertionsOnly`, which ships OFF. A passing test that prints "rate limit" or "502" beside a real failure is no longer classed as infrastructure once the flag is on: the rate-limit and lost-runner text is read from the failing assertion lines when one is named, and from the whole log when none is, so a runner lost before any assertion ran is still infrastructure (a11ign/agent-org#1166).
- 0613252: With `worktree.rebuildCheck` on (shipped OFF), the wake refuses to start a worker in a claimed worktree whose `typescript` does not resolve, names the cause, releases the claim, and writes the refusal on the row once for that cause. A worktree whose `node_modules` link resolves nothing used to be handed to its worker, which then skipped the local typecheck and pushed straight to CI (a11ign/agent-org#1130). With the switch off, the spawn is unchanged (a11ign/agent-org#1169).

## 0.181.18

### Patch Changes

- 64180be: A draft pull request refused at its current head now wakes its holder, as an undrafted refusal does (agent-org#958, split from a11ign/a11ign#5036). `reviewBlocked` read `mergeCandidates`, which drops every draft, so a draft a reviewer refused (CHANGES_REQUESTED) at its head was in no order while the same refusal on an undrafted pull request woke its holder. The draft is admitted only at the head it has now: a draft with no verdict stays `draft-awaiting-verdict`'s, a refusal at an older head stays outside the cause, and red, held and conflicting drafts stay excluded.

## 0.181.17

### Patch Changes

- 13fc66e: The repeating-lines allowlist covers the gate's two steady counters, `gate-rest: N of N conditional reads answered 304` and `read memo: N identical read(s) answered from memory`, each with its reason (agent-org#1196). Both are the org working as designed and were offered to `orchestrator` as faults after 36 to 42 consecutive ticks.

## 0.181.16

### Patch Changes

- 7dafcc2: A `claim-stalled` nudge is no longer typed for a holder whose own pull request is open and not red (a11ign/agent-org#805). An open pull request means the holder is working, so the claim reads `pr-owned`, not idle, and the young-pull-request regime that typed nudges for it is removed. The red-check nudge (`redCheckNudgePrompt`) is kept: a red own pull request is the one exception the #1151 ruling names. A held pull request (`hold:` label) is still not dropped from the `blocker-cleared` own-pull-request check, as before (#2493). A `blocker-cleared` order for a row in the other tracker (a11ign/agent-org) can still type after its pull request opens; that is a11ign/agent-org#1162.

## 0.181.15

### Patch Changes

- 1c26925: A holder that declares its wait in a `Waiting-for:` line of the row's body is no longer nudged or ledgered as `claimed-worker-stalled` while the condition is unmet. The claim-stall reader read only the waits the row's fields carry, so `Waiting-for: merged #4437` in a body was ignored. The line is now read against the same facts the work gate reads for ready rows; a condition that is met, or unknown (a `manual` wait, an unread reference, an unreadable line), is not an excuse (a11ign/agent-org#1183).

## 0.181.14

### Patch Changes

- 7d6869c: `agent-org trace -- --aggregate` prints a "by tracker" block for each complete week: merged rows, turns and dollars for product and for org, read from each merged row's Region (a11ign/agent-org#4081). A turn whose rows are of both trackers, or whose row's Region was not read, is UNCLASSIFIED and is never guessed. A standing lead's no-row turns stay inside overhead, printed as "standing seats, not attributed", and are not split by any ratio. Every week also prints the identity "every turn of the week = product + org + unclassified + UNMEASURED + UNPLACED + overhead", so the parts can be checked against the total. `aggregate` takes `trackerOf` (a map of merged-row number to tracker class); a run that does not read Regions puts every merged row in unclassified.

## 0.181.13

### Patch Changes

- 95df00e: org-health can name an approved pull request that has been DIRTY for more than 30 minutes with no push to its head, with its age, and clears it when the PR rebases or merges (agent-org#1168). It sits behind `health.approvedDirty`, which ships OFF, so nothing changes until that switch is decided on. Two readings ride the same switch: a PR carrying 3 or more `hold:` labels, and a head whose last two runs failed the same jobs.

## 0.181.12

### Patch Changes

- dd3348a: `pr:open --repo <repository>` reads a bare Region path of a row QUALIFIED to that repository (`Closes owner/repo#N`) against that repository's tree, as it already did for a row whose body states the repository (#3083). agent-org#805 lists `src/claim-stall.ts` bare in its Region, and a PR for it opened in agent-org refused both paths as "outside" the Region (a11ign/agent-org#1182). The sentence a body states still wins over the qualifier, and a row of the home repository, or a path keyed to another repository, covers nothing new in another tree.

## 0.181.11

### Patch Changes

- 05f9a76: `close-rows-sweep` reads the merged-PR list again when GitHub answers it with a transient 5xx (`HTTP 5xx`), up to 3 attempts with a 1 s then 2 s pause, and never on a 4xx. Before, a single 502 on that read exited `CANNOT ASK` and turned `trunk`'s `closeRows` job red. The retry is behind `SWEEP_RETRY_TRANSIENT=1` and is OFF unless that variable is set, so the sweep makes one read as before until the switch is turned on. a11ign/agent-org#1175.

## 0.181.10

### Patch Changes

- e42fce6: `rows.autoUnpark` is a machinery flag: `agent-org machinery:flag on|off rows.autoUnpark --session=<you>` switches it, and `machinery:flag list` shows it. It was refused as "not a flag any module reads", so the flag ledger counted it as unset for ever. The flag now sits in the registry, and the ledger records that `machinery:flag` is its home, so it is no longer reported unset (a11ign/agent-org#1161).
- 87374fc: The comment a stalled release leaves on the row names the nudges that went unanswered, and says the pull request is left open as it is. It read "the nudge was not answered" for a holder that had been nudged three times, and "no pull request" for a holder whose pull request was open. A release with no nudge count reads exactly as before. agent-org#743, follow-up on the row #1152.

## 0.181.9

### Patch Changes

- d19b9e0: The work gate's shared-file ordering can re-check a hold against the current files and put an approved, green pull request ahead of an unapproved one that opened earlier, and tell a DIRTY-against-`main` pull request to rebase now instead of holding it (agent-org#1165). All three sit behind `holds.recheck`, shipped OFF, so the ordering is unchanged until the flag is switched on. `sharedFileOrders` takes `{ recheck }`, defaulting to off.
- acb0ad4: The `row-off-board` decision class exists (agent-org#911, Move 3 of a11ign/a11ign#4505): the unlabelled remainder `settleOffBoardRows` cannot place is decided by a one-shot run instead of the standing `product-manager` seat. The question defaults to `backlog` and allows `backlog`, `ready`, `parked`, `epic` and `escalate`. `ready` is applied only for a row with no blocker, Waiting-for, `hold`, answer owed or future Not-before, `parked` only for a row that declares one of those, and `epic` boards at Backlog in lane any. `escalate`, an answer outside `allowed`, a row whose gap is gone and every other doubt return no action, so the seat decides. The tier question is Haiku by default and Sonnet when the provider's pick or confidence says so. **Nothing is switched on:** `seatModeOf("row-off-board")` stays `seat` until a project's `seats.json` says `run`, and deleting `src/decision-run/classes/row-off-board.ts` is the revert.

## 0.181.8

### Patch Changes

- 4493697: A review order for a keyed repository's pull request names the reviewer's role file by its absolute path under the project root, not the relative `.agent-org/roles/reviewer.md`, which a keyed repository's review checkout does not have (a11ign/agent-org#1142). The relative path sent each such reviewer searching the whole home directory for the file, held the disk and stretched every tick. The project's own pull requests keep the relative path.

## 0.181.7

### Patch Changes

- 67c0fd2: The work gate decides once whether its process is the gate: `tick.ts` imports `isGateProcess` from `reads.ts` instead of keeping its own copy of the same argv test (a11ign/agent-org#1146). Behaviour is unchanged.

## 0.181.6

### Patch Changes

- 7f14673: The `row-call-count-signal` wake cause has a decision class (a11ign/agent-org#908, Move 3 of a11ign/a11ign#4505): `src/decision-run/classes/row-call-count-signal.ts` asks "one unit, or split?" with `one-unit` as the default, posts a `one-unit` verdict in the shape `formatRowCallCountAssessment` writes, and hands `split` and `escalate` back to the standing seat. Nothing changes until a project's `seats.json` sets the cause to `run`; the class is `seat` by default and that one line is its revert.

## 0.181.5

### Patch Changes

- a1b8cda: A claimed engineer idle on a red pull request is told to fix the red check within 10 minutes, and three unanswered nudges release the claim (a11ign/agent-org#743, a11ign#4437). Until now the nudge for such a holder was the generic "continue", a `waiting-ci` or `waiting-review` declaration excused it for as long as its pull request stayed open (red or not), and nothing counted nudges, so a holder with any open pull request read `nudged` for ever and kept its slot (agent-org#713 and #736 sat idle on red pull requests for hours). `redOwnPrs` reads the holder's own pull requests through `red-pr.ts`'s `brokenChecks` (the newest run of each name, a hold's own two jobs left out); under it the idle period is 10 minutes with or without a declaration, `waiting-ci` and `waiting-review` are voided, a young pull request has no grace, and a reviewer's pane, an approval or a check still running no longer excuse it, while a row's wait field and the pull request's own `awaiting-evidence` or `hold:` label still do. The nudge (`redCheckNudgePrompt`) names the failing checks and says to fix and push. A holder with a pull request open is now counted per stall (`nudges` in `claim-stalls.json`, absent for the first): a nudge is unanswered when its holder was idle for a full idle period after its delivery, the first and second are followed by the next nudge numbered `n of 3`, the third by the same `stalled` release the no-pull-request path performs (`ready` restored, no `answer:`), and the pull request is left as it is. A stall ends on a commit, a push, a pull request opened or a new claim after the latest nudge; a row comment or a changed file does not end it. The failure ledger still files one event per unanswered nudge (the superseding nudge carries it). A holder with no pull request is read exactly as before. The release comment `wake.ts` writes does not yet name the nudges; the order and the request carry `nudges` for it.

## 0.181.4

### Patch Changes

- 3656a47: The gate's read memo is forgotten after a hold is released in a child process. `releaseHoldViaModule` runs `pr-hold.ts --release`, whose `gh` writes the memo cannot see, so a read of the same pull request later in the tick was answered from before the release. The memo is now forgotten once the child returns, whether it exited 0 or not (a11ign/agent-org#1145).

## 0.181.3

### Patch Changes

- 3353915: The `ready-rows-untiered` decision class exists (a11ign/agent-org#909, Move 3 of a11ign/a11ign#4505): a ready row with no tier decision can be tiered by a one-shot run. `sonnet-line` (the default) posts `Tier: sonnet -- <reason>`; `haiku-label` posts the reason and adds `tier:haiku`, and is allowed only when the row's Acceptance is a command in a fenced block; `escalate` writes nothing and returns the order to the standing seat. The class is a file; `seatModeOf("ready-rows-untiered")` stays `seat` until a project says otherwise.

## 0.181.2

### Patch Changes

- 992ee0b: An unlabelled pull request whose branch or closing reference names an open row nobody holds is owned by `product-manager` as `owner-gone`, not recorded `owner-unresolved` (a11ign/agent-org#1136, a11ign#5201). `rowsNobodyHolds` now runs for any pull request no row rung answered, labelled or not, so the tenth such PR routes like a dead owner's. A pull request that names no row still falls to `ceo` and is still recorded. The order for an unlabelled pull request says it carries no `session:` label, never "ENDED".

## 0.181.1

### Patch Changes

- dc30595: `event-tunnel.ts up` and `down` read `tailscale serve status --json` first and change nothing when the receiver's Funnel path is already as asked, and read it again afterwards and fail when it is not (a11ign/a11ign#5197). tailscaled refuses a non-root change to the serve config whenever the config holds a file-path handler anywhere in it, so a path mounted once by root can now keep the tunnel unit active, and a refused `down` is no longer reported as done.

## 0.181.0

### Minor Changes

- 9f83ba2: The Haiku veto threshold is a project setting, `routing.sonnetVetoMinP` (a11ign/a11ign#5208). It was a constant of 0.7; it is now read from the project declaration, and an absent key is still 0.7, so no project changes behaviour until it sets the key. The value must be from 0.5 to 0.99: anything else is refused at load, naming the field. The routing decision line names the threshold it used.

## 0.180.0

### Minor Changes

- 51ebf89: The org-health tick counts a flag the code ships OFF that no declaration sets (agent-org#1135, class `hand-reroute`): `flag-without-a-switch` reads every `export const <NAME>_FLAG = "<group>.<name>"` in `src/` against `.agent-org/project.json`, `decisions.json`, `seats.json` and the host declaration (`host.json`), written nested (`{ "rows": { "autoUnpark": false } }`) or flat (`{ "rows.autoUnpark": false }`), and orders `product-manager` (and `ceo`) once a day with each unset key and the merge and pull request that added it. A flag set to `false` is decided and not counted; absent is the violation. The three `machinery:flag` flags (`queue.reenqueueEjected`, `queue.chainWaitWake`, `rows.closedUnderOpenHalf`) are switched elsewhere and are not counted. A declaration that cannot be read (or a wrong `$AGENT_ORG_HOST`) makes the reading UNKNOWN on stderr and never a list. Only the work gate asks, so nothing else that runs a tick reads the project's declarations; no host changes behaviour beyond one new order per day while a flag stays unset.

## 0.179.6

### Patch Changes

- 6100bcc: `serveByRun` (`src/serve-by-run.ts`) applies every row a class names in its answer, not only the served item (a11ign/agent-org#1133). A `ready-queue-empty` answer that posts on several rows was sent to its seat because the one-post rule refused it. Each post, with its optional change, is now applied through `applyDecision`, and every row is checked before the first is written: a post on a row the class did not name refuses the whole answer, and a row that goes stale part-way falls back with its reason naming how many rows were already written. Production is unchanged until a class declares the rows it names (`ServeByRunDeps.namedItems`); with no declaration only the served item is named, as before.
- 7ad9402: The weekly token-efficiency aggregate no longer aborts when one line of the spare-cycles file does not parse (a run of NUL bytes left by a torn or concurrent append). `readInstances` (`src/wakes-per-row.ts`) skips that line and counts it: each reading prints `UNREADABLE spare-cycles lines: N skipped, not read as instances` when N is above zero, and the weekly aggregate (`src/trace/trace.ts`) names the count in its footer, on stderr under `--json 1`. Valid lines on either side are still read. a11ign/agent-org#1122.

## 0.179.5

### Patch Changes

- b021900: The gate's `unclaimed-blocker-cleared` order to `product-manager` now carries a `Head: <sha>` line, the `origin/main` commit the gate read that tick (a11ign/agent-org#1129). The `unclaimed-blocker-cleared` decision class guards `promote` on that line, so until now an order stated none and the class could never promote. When the gate could not read the head the order carries no `Head:` line, as before, and the order's key is unchanged so a moving `main` does not re-ask a clearing.

## 0.179.4

### Patch Changes

- dab3ee5: The daily retro prints a `Circular waits` line beside the top blocker line: how many circular waits the gate found in the last 24 hours, how many of those were broken, the longest one in minutes, and how many still stand (`- Circular waits: 2 found (1 broken, longest 90 minutes; 1 standing)`). Zero found prints `0 found`; a `blocking-impact.json` that was not read or does not parse prints `unknown`, never `0 found` (agent-org#930).

## 0.179.3

### Patch Changes

- 6e441fb: A decision run can now serve the `unclaimed-blocker-cleared` cause: one row whose blocker closed is promoted to `ready` or held with a stated reason, by a one-shot Haiku run (Sonnet when the provider says so). Nothing changes for a project until its `.agent-org/seats.json` sets the cause to `run`, and deleting that line is the revert. A promotion is written only when the order names the head the run re-read the row's Open-check at and every edge is closed; the default is `hold`.

## 0.179.2

### Patch Changes

- d70c3b0: The work gate answers a `gh` read it has already made in the tick from memory instead of asking GitHub again (a11ign/agent-org#1095). A tick made 567 to 745 calls, the same `pr list --state merged --limit 100` eight times, and ran out of its 300 s (`GATE OUT OF BUDGET`) before it printed an order, spending the primary rate limit on its own repeats. The memo is held by the gate process alone and keyed by repository and argv; a refused read is never kept, and any call that is not a read forgets every answer. The tick ends with one `read memo:` line saying how many reads it answered from memory.

## 0.179.1

### Patch Changes

- 9ef218d: A decision run can serve the `org-health` cause: `src/decision-run/classes/org-health.ts` is a `DecisionClass` whose `posted` answer posts the day's board-truth table on the record issue and whose `escalate` (the default) hands the order back to the standing seat, so a run never writes a per-row fix. Nothing is switched on: `seatModeOf("org-health")` stays `seat` until a project says otherwise. a11ign/agent-org#906.

## 0.179.0

### Minor Changes

- fa64cde: `agent-org machinery:flag on|off <name> [--signals=a,b] --session=<you>` turns a machinery flag on or off, and `machinery:flag list` shows each flag with who set it and when (a11ign/agent-org#1061). The record is written through `withMachineryFlag` into `machinery-canary.json`, the one the gate's readers consult. A name no module reads, a signal the tick does not record, and a state file that does not parse are refused with nothing written. `off` clears a `reverted` verdict, so a flag the canary turned off can be tried again.

## 0.178.6

### Patch Changes

- 324fa84: B4 file-overlap blocking at the claim yields to a `priority:emergency` row that the gate honours, the same way it yields to a `priority:chairman` row (a11ign/agent-org#989). The yield takes the gate's own verdict from `readEmergencyPriority`, so a label the gate ignores gives no yield; honoured emergency rows and chairman rows still exclude each other. A claim that goes ahead on the yield leaves a note naming the incident and the holder it walked past. With `emergencyPriority.enabled` unset, nothing about the label is read and the claim is refused as before.

## 0.178.5

### Patch Changes

- a8f737f: The `answer-owed` decision class exists (a11ign/agent-org#905, Move 3 of a11ign/a11ign#4505): a worker's scope question on one row can be answered by a one-shot run, Haiku by default and Sonnet when the provider picks it or answers under its floor. `answered` posts the decision and removes `answer-owed:<session>`, `relabel` moves it to a session from a closed list, and `escalate` (also the default, and the only answer for a ruling, rule change, admin write or chairman decision) writes nothing and returns the order to the standing seat. The class is a file; `seatModeOf("answer-owed")` stays `seat` until a project says otherwise.

## 0.178.4

### Patch Changes

- 7fcf469: The daily retro prints two lines for the emergency-priority ledger kinds over its 24 hours: honoured uses (`emergency-priority-used`) and misuses (`emergency-priority-not-honoured`), each distinct ref counted once. A readable ledger with none prints `0`; an unreadable one prints `unknown`, never `0` (agent-org#990).

## 0.178.3

### Patch Changes

- b81daba: A ready `lane:ceo` row that carries a path, not a decision, can be run by a one-shot seat that carries the ceo brief instead of waiting for the standing `ceo` seat (a11ign/agent-org#914, Phase 1b of a11ign/a11ign#4505, the second lane after #832), behind `workers.ceoOneShot` in the host declaration, which is OFF. With it on, `wake.ts` turns the gate's order for such a row into one addressed to `engineers` with the sibling cause `ready-ceo-row-unclaimed` (`SPAWN_CAUSES` is untouched) and `briefRole: "ceo"`; the spawn path starts the spare named for the row, briefs it with `ceo.md`, writes #947's record of the spawn before the claim and takes it back if the claim is refused or the spawn fails; and a row whose Acceptance names a fleet or lab command, or that is under a future `Fleet-hold-until`, is held while a ceo run is live. `SPAWN_BRIEF_ROLES` now lists `ceo`. With the flag off the order, what `deliver` does with it and the record file are unchanged, and no record is written. `ROUTED_TO`, `FLEET_LAB_PATTERNS`, `fleetOrLabAcceptance` and `laneReason` are not edited. Revert: remove `workers.ceoOneShot` (or set it to `false`).

## 0.178.2

### Patch Changes

- ad4ad33: The other-tracker un-park pass (a11ign/agent-org#5177) no longer skips a tracker whose open-row read was refused without a word: the tick's log names that tracker and says its parked rows stay parked this tick. The flag `rows.autoUnpark` is read only from the `machinery-canary.json` record, so a `rows.autoUnpark` key in a project's `project.json` does nothing; the comments now say so. Nothing is turned on by this change.

## 0.178.1

### Patch Changes

- 8f5e694: The `ready-queue-empty` decision class exists (a11ign/agent-org#910, Move 3 of a11ign/a11ign#4505): whether any shelved row is promotable can be decided by a one-shot run, Haiku by default and Sonnet when the provider picks it or answers under its floor. `none-promotable` (also the default) posts the reason on each examined row, `promote` posts and sets `ready` only on a row whose Open-check was re-read at the head the order names, and `escalate` writes nothing and returns the order to the standing seat. The class is a file; `seatModeOf("ready-queue-empty")` stays `seat` until a project says otherwise.

## 0.178.0

### Minor Changes

- 488d46d: A host can expose the event receiver to GitHub: `events.tunnel: "tailscale-funnel"` ships the `event-tunnel` unit, which serves the receiver's loopback port at `events.publicUrl` over Tailscale Funnel (`none`, the default, ships nothing; the revert is that one word and `host:install`). A `poll` host that opens the funnel also runs the receiver, so the feed is proven before the gate reads it; `source` is not changed by it. `node src/event-tunnel.ts register` creates the webhook secret file (mode 600, never replaced, never printed) and sets the scheduler App's webhook URL and secret by the App's own JWT; `deliveries` lists the App's recent deliveries. a11ign/a11ign#5197, the last mile of #5043.

## 0.177.2

### Patch Changes

- cc5005a: The claim-stall pass no longer runs git for facts a row's reading never asks for. A held row's newest own commit and push were read (`git rev-parse` and `git log`, for the branch and for `origin/<branch>`) while its facts were built, so a row owned by an open pull request, a merged one or a blocker paid four subprocesses for nothing; they are now read when the reading asks, and each of a row's four git facts (commit, push, worktree changes, work at risk) is read at most once per tick. A git that will not answer for a commit now holds the row by name (`is HELD, not released`) instead of skipping it as `not evaluated`; it is still neither nudged nor released. agent-org#1083.

## 0.177.1

### Patch Changes

- aa02aa2: In `webhook` mode the gate reads only the pull requests the tick's scopes name and records when each dated wait comes due (a11ign/a11ign#5043, agent-org#1093). `readPrs` on the checkout's own repository keeps the open list it last read whole, re-reads (with `gh pr view`, through the ticket port's `pullViewArgs`) only the pull requests `A11Y_TICK_SCOPES_FILE` names, and patches them in; no remembered list, a list older than the reconcile, a `sha` or merge-group scope or a failed view reads whole as before, and an empty list is never remembered. `readOpenRows` writes each repository's `Not-before:`, `Fleet-hold-until:` and aged-backlog instants to the due-index (`src/work-gate/due-index-write.ts`), never from an empty list or one at the row cap. `poll` mode (no scopes file, no `webhook` declaration) makes today's calls and writes nothing; the revert is `"source": "poll"` in `host.json`.

## 0.177.0

### Minor Changes

- 2d76e91: A daily timer posts yesterday's `trace manager-spend` reading on the project's record issue (`units.traceWeeklyIssue`, on `tracker[0].repo`), at 07:45 London, so the manager-spend table is on the issue every morning and not only when someone runs it by hand. The post is once a day: a marker is written after a successful post, and a second run the same day posts nothing. A run exits non-zero, and posts nothing, when the trace store is absent, empty or stale (its newest event is before the reported day ends), when the reading fails, and when the project declares no record issue. A refused post is retried by the next run. The unit does not start at `host:install` and needs no `[Install]` to be started by the timer. agent-org#912.

## 0.176.9

### Patch Changes

- dc38580: The gate's un-park pass (#4050) now also runs over every other declared tracker's open rows, not only the home one, so a row of another tracker that stays parked after its native blockers close (a11ign/agent-org#904, parked ~18h) can be un-parked. Each such row is read with its own repository: its label writes, closed-date reads and comments name that repository, and its `Waiting-for:` lines are checked against that repository's facts rather than the home ones. A non-home row is never promoted by the tick (`row-file --promote` acts only on the home tracker); it is refused with a reason and routed to `backlog` with `answer:product-manager`. The whole other-tracker pass is behind the machinery flag `rows.autoUnpark`, which ships OFF, so nothing changes until it is turned on (a11ign/agent-org#5177).

## 0.176.8

### Patch Changes

- f9a63f1: An order whose class a project sets to `run` in `.agent-org/seats.json` is served by a one-shot decision run and falls back to its standing seat on any failure (a11ign/agent-org#904, Move 3 cutover seam of a11ign/a11ign#4505). `serveByRun` (`src/serve-by-run.ts`) looks the cause up in the registry, asks `seatModeOf`, leases the item, builds the brief, picks the tier through `decide` (Haiku unless the pick or a low-confidence answer says Sonnet), runs `runDecision` and applies with `applyDecision`; a refused, failed, timed-out, stale or leased order is prompted to its seat exactly as before. The run happens in the tick before `deliver` (which is synchronous) and `deliver`'s per-order loop asks the new `serve` option for the answer already in hand. A served wake is appended to `served-by-run` beside the wake ledger and `settleWakeOutcomes` writes it to the trace with `servedBy: "run"` and the run id; a seat's settled wake carries `servedBy: "seat"`. No class ships with this row and the option is absent by default, so behaviour is unchanged until a project names a class `run`; deleting the file, or setting the cause to `seat`, is the one-line revert.

## 0.176.7

### Patch Changes

- cc1c819: The closed-claim read goes over REST, so an exhausted GraphQL pool no longer leaves a closed row's claim unread (a11ign/agent-org#1113). `readClosedClaimedRows` reads each listed row with `issues/<n>`, and for a closed row still carrying the claim label, its last 100 comments, its timeline's cross-referencing pull requests (at most five) and each one's head (`pulls/<n>`). It answers the same shape as before: the keyed rows with their tracker tag, `null` on a refusal (never an empty list), and an HTTP 404 on the issue as an absent row. A refusal on any of those reads still makes the read UNREAD and names its cause on the log.

## 0.176.6

### Patch Changes

- 6c4972a: A `priority:chairman` row of a KEYED tracker now takes the spawn slot ahead of plain rows, as a home row's does. `scopeTick` passed no offer hierarchy to `decide`, so a plain row with a lower number was offered first and the chairman's order carried no `startFresh`. The keyed scope's own tracker now reads its verified chairman rows (`readChairmanPriorityOfOffer`, inside the tracker's repository) and hands them to `decide` as `offerHierarchy`, as `main` does. The labeller still decides: a label added by a login outside `CHAIRMAN_LOGINS` does not make a row the chairman's, and a scope with no tracker is unchanged. a11ign/agent-org#1085.

## 0.176.5

### Patch Changes

- a3b2205: `host:check` no longer reports a program that is there as PROGRAM MISSING when its `ExecStart` names the program under `%h`. systemd expands `%h` (and `$HOME`) to the home before anything runs, and `programCandidates` now does the same before resolving the path, so `%h/repos/control/src/fleet-watch.ts` is read as `<home>/repos/control/src/fleet-watch.ts` and not as a directory under the unit's `WorkingDirectory` (agent-org#1112). A missing program is still reported, against the home.

## 0.176.4

### Patch Changes

- 7a2293c: The gate's polling reads go through the ETag/304 reader and the tick holds the GraphQL budget, behind `gate.restConditional` (a11ign/a11ign#5169, the wiring of #5128; the building blocks are agent-org#1096). With the marker present, `readPrs` and `readOpenRows` ask GitHub's REST list with the stored `If-None-Match` and answer a `304` from the kept body; a pull request whose head sha and `updatedAt` are unchanged is not re-read, unless a check on it is still running or the kept detail is ten minutes old (neither moves `updated_at`). A list that would cost no more than viewing its changed members is read whole, as it always was. The tick, when it is the gate and the flag is on, holds `tickBudget` (`TICK_POINTS_CAP`), charges every GraphQL read made through `defaultRun`, the capturing runner and `runBatch`, cuts back a cause already past half the cap once three quarters is spent, and writes `gate-budget:` and `gate-rest:` lines on exit for the live hour. The reads are selected by whether their `run` stands for the gate's own `gh` (`standingFor`), which holds through the first wave's rehearsal and replay wrappers, so `readTrackerLanes`, `readOtherScopes` and the keyed lanes read conditionally and a test's `run` never does. Flag off, nothing here runs and the reads are the ones the gate has always made; revert is deleting the marker. Every failure of the conditional path is said on stderr and answered by the read as it was; a refusal is `null`, never `[]` (#1286), and the first-wave rehearsal's `[]` is never kept.

## 0.176.3

### Patch Changes

- 0267481: A Ready row whose body declares an open `Waiting-for: merged <ref>` (or `closed <ref>`) is shelved in `blocked`, not offered to the pool (a11ign/agent-org#1075). The gate offered it on every tick and a worker claimed it with nothing to build, until the wait cleared; the shelving reason names the line (`Waiting-for: merged a11ign/agent-org#41 is not true yet`). The condition is read by `wait-condition.ts`'s `conditionHolds` against the facts the gate already reads, and the wait is read once before the decision, so `orgHealthNow` takes the same read. A wait that is unknown (an unreadable line, `manual`, or a reference the facts do not hold) and a tick with no facts are offered as before: a failed read never shelves a row.

## 0.176.2

### Patch Changes

- ded48b1: A refused closed-claim read says why (a11ign/agent-org#948). `readClosedClaimedRows` no longer swallows the `gh` failure: the refusal is logged as `closed-claim: the read of <repo> was refused: <cause>`, with gh's first stderr line, else its exit status or signal, else the error's message, and a bad JSON answer or a null `data.repository` say so in their own words. The tick's UNREAD line names the same repository so the pair reads together. The read still answers `null`, never an empty list.

## 0.176.1

### Patch Changes

- 6d6ea31: A failure entry the ledger refused no longer wakes `orchestrator`. `repeatedOrdersNow` returns no order when `recordFailures` reports `refused`, as it already did for `skipped`, so the order is sent only for a filing that happened. The repeat is retried on the next tick (agent-org#1101, fix-forward of agent-org#1098 and a11ign/a11ign#5147).

## 0.176.0

### Minor Changes

- 18609bc: The hourly worktree prune covers the agent-org checkout as well as the project's. Installed with a `tool`, the unit makes one pass over the tool's checkout and one over the project's, each named by the host's declaration, so the tool's own worktrees stop piling up toward the cap of 100 that refuses claims. The tool's pass is bounded at ten minutes and does not stop the project's pass if it fails or hangs. Each pass keeps its own per-run limit and every refusal, and `--force` is never passed.

## 0.175.11

### Patch Changes

- fa0f5bf: An order the gate types into a pane carries an id, `wake:<session>:<epoch ms>`, and `agent-org order:verify <id>` checks it against the wake ledger: exit 0 when the gate delivered it to that session, 1 with the reason when it did not (a11ign/a11ign#5147). A holder the gate delivers the same causeKey to twice, with its PR head unmoved, files one failure entry and wakes `orchestrator` once. This runs only behind the decision switch `orders-verifiable`, which is off by default, so nothing changes until it is turned on.

## 0.175.10

### Patch Changes

- 128b25f: The gate's conditional-read (ETag/304) and per-tick GraphQL budget building blocks land in `src/gh-conditional.ts` (a11ign/a11ign#5128): a reader that sends `If-None-Match` for a repeated URL, a filter that skips a pull request whose head and `updatedAt` are unchanged, a points budget that refuses the spend that would pass its cap, and the `gate-rest-conditional` marker that will turn the metering on. Nothing in the gate calls them yet, so the gate's reads and its behaviour are unchanged by this release. Wiring the reads, and the one-hour measurement, is a separate row (a11ign/a11ign#5169).

## 0.175.9

### Patch Changes

- cf9c92d: The trace freshness check reads the clock once, before the ingest, and judges "past the hold-back" against that reading. A session that spoke once after a quiet spell no longer reads STALE because the ingest took seconds: its message was held back by the ingest at 4:58 old and was counted as owed a turn at 5:18.

## 0.175.8

### Patch Changes

- b7f1b72: Six org-health tests no longer read the host's own claim-refusal ledger (agent-org#1073). `orgHealthTick` reads `readClaimRefusals()` when a caller gives no `claimRefusals`, so `org-health-auto-off-refusal`, `org-health-release-failed`, `org-health-fleet-and-copies`, `org-health`, `wait-condition` and `release-behind-main` were green on a quiet host and red, with an extra `claim-refusal-storm@<hash>` order, on one holding a storm (measured 2026-10-12: 10 failures while the ledger held 78 refusals in 15 minutes). Each now hands `claimRefusals: []` in its facts, or `readRefusals: () => []` where the call goes through `orgHealthNow` or `orgHealthTick`'s options and the readings list is asserted exactly. No source file changes.
- 9a8727b: The worktree prune refuses a dirty tree that holds intent-to-add entries (`git add -N`) before it writes any ref (a11ign/agent-org#825). `git stash create` cannot pin such a tree and refuses it with `not uptodate. Cannot merge.`, so the refusal now names the count, the first three paths, and git's stderr in the reason, and the tree is left as it was. Its content is not pinned.

## 0.175.7

### Patch Changes

- 6f3d8e1: The daily retro's read keeps each acceptance file and merged-PR mark as it reads it, so a tick the gate cuts mid-class resumes from the files already read instead of reading them again. A class that reaches its tick budget stops inside itself, is not kept as read, and the retro offers no order until every class is read.

## 0.175.6

### Patch Changes

- c4fc83c: The daily retrospective's read has its own per-tick budget (a11ign/agent-org#1089). Once the DORA read was complete, the rest of the read (merged lists, open pull requests, journal, transcripts, GitHub reads) ran in one tick with no budget, past the gate's 300 s, so the tick was cut before the order was written and the day was never delivered. Now the read is made in ordered classes (`retroClasses`), and a tick does not start a class once `RETRO_TICK_BUDGET_MS` (60 s) has passed, always reading at least one. Each class's fields are kept in `retro-read-classes.json` as they are read, and the memory's used marks are kept with them, so the next tick resumes at the first unread class. The order is offered only when every class is read; a cut tick logs `org-retro: read stopped at <class> after <n> s` on stderr and offers nothing.

## 0.175.5

### Patch Changes

- d5b8772: The tick's cost line breaks the gate's one `node work-gate.ts` call into its five largest spans, `gateSpans` (a11ign/agent-org#1050). The gate was ONE entry in `phaseCalls` and its own `gh` calls sat in `subcommands` with every other phase's, so 78 to 139 s of gate wall (300 s at the budget since #1082) could not be cut by what it spends: 534 `gh` calls and 181 s were `other`, and the read the gate was killed in was a `node -e` the census cannot name. `work-gate.ts`'s `main` now ends a span at each step through `endGateSpan(name, value)` (`lib/spawn-census.ts`), which returns its value untouched and appends `{ name, wallMs, cpuMs, ghCalls }` to the file the tick names in the gate's environment (`AGENT_ORG_GATE_SPANS`, the gate's alone). The first span begins at the process's start and each begins where the last ended, so the spans sum to the call. The tick reads the file after the gate, keeps the five largest wall first, and writes `gateSpans: null` (never `[]`) for a gate that reported none. A gate killed at its budget adds one span, `unfinished after <last step>`, for the wall the spans that ended do not account for, with no CPU or `gh` count. Lines that are not spans are ignored, and the gate's stdout and stderr are unchanged.

## 0.175.4

### Patch Changes

- 36f9288: `src/work-gate.ts` is split into per-cause modules (a11ign/a11ign#5152), so gate fixes stop queueing one at a time behind the file-overlap rule. The entry goes from 9,441 to 627 lines and keeps the tick's `main` and the declarations that tests outside the gate's Region pin by position. Each cause family is a module under `src/work-gate/causes/` (`pr-*`, `rows-*`, `org-health-*`), and the shared GitHub reads, the orders' formatting and delivery, the shared vocabulary and the tick's helpers are base modules beside them (`reads.ts`, `orders.ts`, `vocabulary.ts`, `pr-state.ts`, `tick.ts`). No behaviour changes. `src/packaging/work-gate-size.test.ts` fails when the entry passes 1,000 lines or when a cause module imports another cause module or the entry. `docs/gh-call-baseline.json` and the git-spawn, one-decider, project-vocabulary and worker-profile registries move with the code they describe.

## 0.175.3

### Patch Changes

- fbb31da: The gate's pinning tests read its source through one helper (a11ign/agent-org#1066). `workGateSource()` in `src/lib/work-gate-source.ts` returns `src/work-gate.ts` followed by every non-test file under `src/work-gate/`, sorted, and the 32 test files that read `src/work-gate.ts` with `readFileSync` call it instead, so a split of the gate (a11ign#5152) moves code between files without moving it out of what those tests pin. No behaviour changes: nothing in `src/work-gate.ts` or `src/work-gate/` is touched, and every pin held on the helper's text unchanged.

## 0.175.2

### Patch Changes

- 1a98c66: The daily retrospective now reads only what changed since its last tick: merged pull requests are walked above a per-repository mark kept in the retro state entry, and `.acceptance/` contents are cached by merge commit there. A tick logs a `RETRO READS` line with the pages, lists and acceptance reads it made and the seconds each took. Incidents and the `unknown` on a refused read are unchanged.

## 0.175.1

### Patch Changes

- 7aac715: The work-tick spawns the gate with a wall budget, `GATE_BUDGET_MS` (five minutes, under the unit's `TimeoutStartSec` of 600 s with `WAKE_ROOM_MS` left for the steps around it), where it had no deadline at all. One slow read used to spend the whole unit timeout and the tick yielded nothing, with no line to say which read it was in (a11ign/agent-org#1080). A gate killed at its budget writes one journal line, `GATE OUT OF BUDGET`, naming the unfinished read on this tick's census and how many reads had finished. The whole order lines it printed before the kill are handed on to `wake` as a partial result; if it printed none, the tick ends `CANNOT ASK` and still records its completion, so `incident:gate-crash` does not read a budget stop as a crashed tick.

## 0.175.0

### Minor Changes

- 0824b79: A failed `release.yml` run on ANY repository the org releases raises an incident naming the run's first error line within one tick, and a second consecutive failure wakes `ceo` (a11ign/agent-org#885 class 1, agent-org#887). `release-run-failed` read one repository, the project's, so five failed releases of agent-org's own `main` from 08:42Z on 2026-10-11 went unseen for 50+ minutes while the host stayed on v0.154.11. The reading is now one per repository (the project's and every `dora` entry, `releaseRepositories()`), each under its own discriminator `release-run-failed@<repo>@<first failed run of the streak>`, so one repository's failure neither hides nor re-keys another's and a later success clears only its own. The failed job's log is read for the first error line of the step that failed (`firstErrorLine`: the line before GitHub's `##[error]` marker that says "Process completed with exit code 1", never an earlier step's "0 errors"), and the detail and the incident quote it. A FIRST failure is an incident only: an `incident` item in the tracker carrying `Incident: incident:release-run-failed` and a `Release-failure: <repo>@<run>` line, filed once per streak (an open item for the repository, or a closed one for the same streak, files nothing) and closed when that repository releases again; the SECOND consecutive failure is also an order to `ceo`, keyed on the streak so a third is the same order and not another page. Cost: one `release.yml` runs call per released repository per tick (eight, 240 an hour of the core pool), one more for the failed job's log while a repository is failing, and the open `incident` list, which `readFleetBuildIncidents` already asks and `host/gh` answers from disk inside 20 s. A caller that gives `orgHealthReadings` only `releaseRuns` still gets the project-only reading it had, and the gate passes both.

## 0.174.9

### Patch Changes

- 59e6c77: The copies `src/lib/cli-flags.ts` and `src/lib/git-env.ts` carry their a11ign originals' comment lines as they stand at `cc4dd7e09` (the fleet's laid directory, `a11ign/lab`, and the fleet's `src/git-safe-env.*` paths), and their headers name that commit. Their headers also stop naming the deleted `agent-org-outward-edges.test.ts` and name org-health's `copies-drifted` reading instead. So `copies-drifted` no longer trips on either copy (a11ign/agent-org#1049).

## 0.174.8

### Patch Changes

- 0287d84: NUL bytes in the claim-orders record are torn-write padding, so `claimOrdersIn` strips them before it parses a line: an entry written whole after a run of NULs is read and counted, and a line that is only padding is skipped without the "skipped an unreadable line" warning the work-tick repeated on every tick (agent-org#1065). A line that still does not parse once its padding is removed warns, as before.

## 0.174.7

### Patch Changes

- 2f382e9: After a herdr restart, the tick's `seats` phase starts every absent persistent seat one after another, and each `herdr agent start` can wait its full 30 s. The starts now share the tick's start budget (a11ign/agent-org#1025), so a seat whose start would begin after the budget is spent is left absent and reported as `SEATS DEFERRED`, and the next tick starts it (a11ign/agent-org#1052). A restart of many seats no longer holds the `wake` phase for N x 30 s.

## 0.174.6

### Patch Changes

- f4b1a22: The gate no longer orders `ceo` to review a pipeline pull request (`pr-codeowner-review-missing`, a11ign/a11ign#5044 step 2). The cause asked for a review from the `a11ign-ai-leads` login, which is an App, and an App cannot be a code owner (a11ign/a11ign#4981), so that review could never be given. The owned-path check (`owned-path-signoff.ts`) is what answers for owned paths now. The cause name stays declared. Its files were keyed by repository and number (a11ign/a11ign#3720) and a refusal on the current head settled it (agent-org#483); with no login mapped there is nothing left for either to decide, so their tests now assert that nothing is named.

## 0.174.5

### Patch Changes

- 0c37487: The retro's report has a new line, "Rows refused by the spec lint (24h)", on the line after the underspecified-stops line (a11ign/agent-org#1056, follow-up to #1017). It counts the spec lint's refusals of the last 24 hours: the distinct rows refused, the findings refused, and the count by field (`files`, `run`, and so on). A ledger that cannot be read prints `unknown`, never `0`. The refusals were already written to the failure ledger, one line each, and nothing read them, so a lint that refused too much was invisible. The kind is now defined in `failure-ledger.ts`; `row-file.ts` still exports it, so an importer of `row-file.ts` keeps its name.

## 0.174.4

### Patch Changes

- f2599d5: The org-health lab-jobs test no longer reads the host's claim-refusal ledger or its declared copies, so a busy host or a drifted checkout cannot fail it. `orgHealthNow` takes an optional `readRefusals` and forwards it to `orgHealthTick` only when a caller supplies one; production still reads the failure ledger by default, so no behaviour changes outside the test. a11ign/a11ign#5157.

## 0.174.3

### Patch Changes

- f0893d3: In webhook mode the tick names the pull requests its events named to the gate, in a file the gate reads from `A11Y_TICK_SCOPES_FILE`, and it re-reads a repository whose dated wait has come due since the previous tick (agent-org#995). A healthy tick whose events named nothing hands over an empty list, so the gate reads nothing as changed; an unhealthy receiver, or a scopes file that cannot be written, leaves the variable unset and the gate reads whole. A corrupt due index makes every declared repository due. Poll mode is unchanged.

## 0.174.2

### Patch Changes

- bbb3723: `src/pr-list-memory.ts` and `src/tick-scopes.ts` (new, not yet called) are the two things a narrowed pull-request read needs. `tick-scopes.ts` carries what a tick's events named to the gate (`readTickScopes` is `null` for a missing or half-written file and `[]` only for a tick that named nothing). `pr-list-memory.ts` remembers each repository's open-PR list with the instant it was read whole; `narrowedPrList` patches it with one `pr view` per named pull request (a `MERGED` or `CLOSED` one leaves, an `OPEN` one replaces or joins), makes no call for a repository no pull request scope names, and answers `whole` with a reason (`missing`, `unreadable`, `too-old`, `unnamed-scope`, `view-failed`) for every case it cannot patch. a11ign/agent-org#993, part of a11ign/a11ign#5043.

## 0.174.1

### Patch Changes

- 6260c9a: The gate says, once, to `product-manager`, when an open pull request's `Closes` names a row that is no longer on its tracker's open list, so a row closed by another repository's merge while this half is unmerged is no longer silent, behind the `rows.closedUnderOpenHalf` flag (default off). `src/work-gate.ts`: `rowsClosedUnderOpenHalf` (pure, from the lists the tick already holds, a refused or cut list says nothing), `closedUnderHalfOrders` (the order and its once-only record). It cannot reopen the row: the ticket port has no such operation (ADR 0046). a11ign/a11ign#5125.

## 0.174.0

### Minor Changes

- b795f8c: `PROJECT_REF` in this repository's CI advances by itself, and a pull request red only on pin drift waits for it instead of stopping a worker (a11ign/a11ign#5151). `project-ref-bump.yml` runs hourly (and on dispatch): when a11ign/a11ign `main` has a commit past the pin whose `gate` check is green, it keeps ONE pull request on `bot/project-ref-bump`, main plus the one `PROJECT_REF` line, and arms it with an Octo STS token (`project-ref-bump.sts.yaml`; a `GITHUB_TOKEN` push would fire no `gate`). Its `refresh` job, on a push to `main` that moved the pin, updates the branch of each same-repository pull request whose newest `ci` run is red on `copies-drifted`, because a re-run keeps the old merge commit. The whole workflow is OFF unless the repository variable `CI_AUTO_BUMP_PROJECT_REF` is `true`. `ci-failure-class.ts` gains the class `waiting-on-pin-bump` and the route `wait-for-pin-bump`: the fact is READ true only when the one non-roll-up red check's log names `copies-drifted@…`, every named copy cites a commit the head's pin lacks, and the OPEN bump pull request's pin reaches it; the provider is not offered the class without the fact. `wake.ts` tells the holder to wait on that route even with no provider; every other order is byte-identical.

## 0.173.1

### Patch Changes

- a0517ee: Promotion to Ready asks the spec lint, and Jev's spec review has its decision use (a11ign/agent-org#1017, a11ign/a11ign#5117). Behind `rows.specLint` in `.agent-org/project.json`, absent meaning OFF, so a project that never declared it promotes exactly as before. With it on, `row-file --promote=<n>` refuses a row whose fenced `spec` block fails the lint, naming the field (`tests.cases[0].then`) and the rule, and refuses a build row (a Region that names a source file, and a `Tests-first:` or `spec` marker in the body) that carries no block. A Region prefix with no checkout on the host is unchecked, never a refusal, and a file is looked for on `origin/main`, not the working tree. Each refused finding is one failure-ledger line, `spec-lint-refused<TAB><ts ms><TAB>#<row> <field> <rule>`. `DECISION_USES` gains `spec-review`: after a promotion that passed the lint, Jev reads the spec, and a score under 3 leaves the row Ready, adds `spec:review` and `answer:product-manager` after a comment that asks, and never blocks; no provider, the use off or a provider that is down adds nothing. Not in this release: the retro's line for the refusals (a11ign/agent-org#1056) and the flag in a11ign's own declaration.

## 0.173.0

### Minor Changes

- 351b358: The work-gate tick now posts, once per UTC day on #928, a reading of the approved pull requests left unqueued for more than 15 minutes (each with its reason: `draft`, `hold`, `failing check` or `not armed`) and the p90 of approval-to-queue over the last 40 merged pull requests per repository against 5 minutes. A count above 0 on two consecutive days records one `approved-unqueued` incident in the failure ledger. The reading is read-only apart from its own keyed comment, and `node src/approved-unqueued.ts --dry-run` prints today's reading without posting.

## 0.172.4

### Patch Changes

- 4ad2022: The starts of one work tick share a 60 s budget (`START_BUDGET_MS`). `herdr agent start` may wait the full 30 s of `defaultRun`'s timeout, and a chairman row or a reviewer is not held by `MAX_SPAWNS_PER_TICK`, so a tick with three starts waited three timeouts and overran its 180 s limit (402 s measured). A start that would begin with the budget spent is deferred to the next tick before its claim, pane or checkout, with its order kept, classified as a wait and counted on a `START BUDGET:` line. The cost line's `subcommands` now names `herdr agent start` apart from `agent list` and `agent read`: `--session` is a value option, so its value `org` is no longer read as the first subcommand word. agent-org#1025.

## 0.172.3

### Patch Changes

- 9c145e3: A claim that would create a worktree is refused, before any write, when its checkout already holds `WORKTREE_CAP` (100) or more live worktrees, the main one included (agent-org#1036, incident a11ign/a11ign#3846). The refusal names the count and the prune (`pnpm run worktrees:prune -- --apply`); a count git cannot give is thrown, so no tree is made on a guess. `claimWithWorktree` asks the count after the adoption branch and before the fetch, and `row-claim-worktree-cap.test.ts` pins the cap at, over, and one under it. A claim that adopts an existing tree creates none, so it is not counted against the cap.
- b69332e: A pull request whose owner session has ENDED and which names no row (`Closes: none`) is now ordered to `product-manager` as `owner-gone`, not to `ceo` as owner-unresolved. The ladder's owner-gone rung read only the rows a PR names, and a PR that names none gave it nothing to decide on, so the PR fell through to `ceo` and was recorded as an unresolved owner. The order now says the owner ended and that the PR closes no row. A live label, an unlabelled PR and a PR whose rows could not be read keep their rungs as before. a11ign/a11ign#5115; a11ign/agent-org#1020.

## 0.172.2

### Patch Changes

- 2dd4dbb: row-file's filing preflight reads the open pull requests and open rows over REST, not GraphQL (a11ign/agent-org#1005, a11ign#4777). `prOpenTimes` in the sweep window, the blast-radius gate's open-row read and the duplicate-row check now call `gh api repos/<repo>/pulls` and `repos/<repo>/issues` with `state=open`, 100 to a page, and spend the core pool instead of the GraphQL pool that the managers App shares. One helper, `openRestListing`, pages the listing and drops pull requests from the issues listing; a listing still open after 100 pages throws, so each caller reads it as unknown and says so.

## 0.172.1

### Patch Changes

- b923f08: The two TESTS-FIRST merge-guard refusals are classified in the verdict log: a PR that moves a named test after its first commit reads `TESTS_FIRST_TESTS_MOVED`, and a first commit that lacks a named test reads `TESTS_FIRST_NOT_IN_FIRST_COMMIT`, where both read `UNCLASSIFIED` before, so reconciliation could not group them (a11ign/agent-org#1009). No refusal changes: no gate decision reads the two new kinds, and the refusal text is the same.

## 0.172.0

### Minor Changes

- 6afa7d3: A lab pull request whose `checks (cross-repo)` leg fails on a test file the newest trunk run passed is not armed unless its body declares `Cross-repo-red: <row>` naming an OPEN row (a11ign/agent-org#992, class `main-red`). The leg is `continue-on-error`, so `gate` read green and such a pull request merged and put `main` red, which `readTrunkRed` then read AFTER the merge (lab#81 on 2026-10-11). `src/cross-repo-red.ts` adds `failingFilesFromRstestLog` (the lab leg runs rstest, whose failed log has ` FAIL  <file> > <name>` lines that `failingTestsFromJobLog` does not read) and `crossRepoRedVerdict`, which judges the PR's failing files against the newest trunk verdict run's and answers `clear`, `cross-repo-red` or `cannot-ask`. A repository with no declared cross-repo leg (the primary) is `clear` with no `gh` call. Both arming doors call it after `blockerVerdict`: the refusal is a DONE, and it is said once on the pull request under `<!-- arm-refused: cross-repo-red <files> -->`, again when the file set changes. A leg or log that cannot be read is `cannot-ask`, never `clear`. The declared row is the exit: when it closes, a later head's leg is judged afresh.

## 0.171.7

### Patch Changes

- de27779: A release announcement that quotes a label name, such as "once its answer:ceo is removed", is no longer filed as `messaging-audience-misuse` (a11ign/agent-org#999). The audience audit read the `answer:` and `needs:chairman` markers in every announcement, so the two release lines the ledger holds as false flags were counted as asking the chairman. A release now has no label markers read against it (`markersOf` in `src/messaging/audit.ts`); its question mark and the word "reply" still count, and a non-release announcement is checked for every marker as before.

## 0.171.6

### Patch Changes

- 526f075: Every refused claim is now one `claim-refused` line of the failure ledger (agent-org#972), so the claim-refusal storm signal (agent-org#889) has something to read. Each `NOT CLAIMED:` or `COULD NOT DETERMINE:` exit of `row-claim` appends the refusal's first line as the reason, and the verdict and exit code do not change. A ledger that cannot be written is said on stderr and the claim still stands. `CLAIM_REFUSED_KIND` moves to `failure-ledger.ts` so the recorder and the reader name it from the same leaf; `org-health.ts` still re-exports it.

## 0.171.5

### Patch Changes

- 2076acc: A test file's `tmpDirForFile` directory is removed even when the removal meets a failure, and a removal that still fails is that file's own failure rather than the merge queue's (a11ign/agent-org#987). The merge-queue run 38150393779 passed all ten cases of `dora-budget-spent-is-not-a-timeout.test.ts` and its directory was left with 4 of the 5 entries it was made with, so the removal began and stopped, and the run's teardown ejected an unrelated pull request. `src/lib/tmp-fixture.ts` now retries a busy removal, tries every registered directory whatever the one before did, throws the failures together naming each path, and removes what is left from the process's own `exit` for a fork that never reaches `after`. Test tooling only; no shipped command changes.

## 0.171.4

### Patch Changes

- 533c58e: `pr:open create --repo <owner/repo>` with no `--head` no longer leaves the pull request unarmed and unlabelled. The arm and the `session:*` label named no pull request, so gh refused them with `argument required when using the --repo flag` after the create had landed. A create made from a tree now names that tree's branch in both steps when `--repo` is given; `--head` still wins, and a create without `--repo` is armed and labelled as before. a11ign/agent-org#952.

## 0.171.3

### Patch Changes

- e37e568: `docs/gh-call-inventory.json` is generated on demand and no longer committed (`.gitignore`; `gh-call-inventory.test.ts` holds the generator against the tree and proves two branches that each add a `gh` call merge in either order), so concurrent pull requests stop conflicting on it. `src/work-gate.ts`: a holder waiting (`Waiting-for: merged|closed #n`) on a pull request that is itself blocked (changes requested, conflicting, red) for 30 minutes is woken once with the choice, and a second period escalates to `orchestrator` (`chainWaitsOf`, `advanceChainWaits`, `chainWaitOrders`), behind the `queue.chainWaitWake` flag (default off).

## 0.171.2

### Patch Changes

- 4b0bc86: A ready `lane:orchestrator` row can be run by a one-shot seat that carries the orchestrator brief instead of waiting for the standing `orchestrator` seat (a11ign/agent-org#832, Phase 1b of a11ign/a11ign#4505), behind `workers.orchestratorOneShot` in the host declaration, which is OFF. With it on, `wake.ts` turns the gate's order for such a row into one addressed to `engineers` with the sibling cause `ready-orchestrator-row-unclaimed` (`SPAWN_CAUSES` is untouched) and `briefRole: "orchestrator"`; the spawn path starts the spare named for the row, briefs it with `orchestrator.md`, writes #947's record of the spawn before the claim and takes it back if the claim is refused or the spawn fails; and a row whose Acceptance names a fleet or lab command, or that is under a future `Fleet-hold-until`, is held while any orchestrator run is live. With the flag off the order, what `deliver` does with it and the record file are unchanged, and no record is written. `ROUTED_TO`, `FLEET_LAB_PATTERNS`, `fleetOrLabAcceptance` and `laneReason` are not edited. Revert: remove `workers.orchestratorOneShot` (or set it to `false`).

## 0.171.1

### Patch Changes

- 9fb30ba: The shared-failure detector reads the `gate` roll-up's own step as no cause in its other spelling too: `Every job that ran, ran clean` is matched as well as `Every job ran, and ran clean`, so a red roll-up whose check is not named `gate` carries no signature. Until now only the first spelling was excluded by step name. a11ign/agent-org#968.

## 0.171.0

### Minor Changes

- 32ee794: In `webhook` mode a repository due for its reconcile is probed once, and a probe that moved with no event behind it files one incident per repository per window as a missed delivery (agent-org#982, a11ign/a11ign#5043). `"source": "poll"` is the revert.

## 0.170.0

### Minor Changes

- 6d68878: `node src/trace/triage-sample.ts --cause <class>` (repeatable) restricts the triage sample to the named cause classes, and refuses a name no manager wake in the window carries rather than drawing an empty sample. `--score <predictions.json> --labels <labels.json>` scores a labelled week-2 sheet against a stricter bar: a class passes only with at least 20 labelled `wake` rows and no missed wake, and under 20 is reported as "not testable this window", a result and not a failure. Without `--labels` the frozen #4074 sheet is scored against the existing bar exactly as before. a11ign/a11ign#4187.

## 0.169.2

### Patch Changes

- bb1aa00: Twelve more list readers use connections, not GitHub search, and the guard walks them (a11ign/a11ign#5076, the third half of #5050). `ready-label-audit.ts`, `untiered-ready-rows.ts`, `board-snapshot.ts`, `provider-low-confidence.ts` and `org-retro.ts`'s claimed rows read `repository.issues(labels:)` through `readRowsByLabel`; the merged, closed and created windows of `board-data.ts`, `close-rows-sweep.ts`, `hand-fix-ledger.ts`, `dora.ts`, `org-retro.ts`, `messaging/watch.ts` and `trace/haiku-tier-report.ts` read the `pullRequests`/`issues` connections newest-first back to the window's start, through the new `ticket-port/rows-since.ts`, and keep each row by its own `mergedAt`/`closedAt`; a window longer than ten pages is refused, never returned in part. `close-rows-for-merged-pr.ts`'s verify-row lookup reads the newest 200 rows and matches the build's marker. `src/packaging/no-search-reads.test.ts` walks all twelve. The price, said in the files: the verify-row lookup does not see a row older than the newest 200. `fleet-gated-nightly.ts`, which lists through `work-gate.ts`'s selector, is its own row.

## 0.169.1

### Patch Changes

- 64119ad: `laneReason` learns that a one-shot seat is the lane owner for the one row it was spawned for (a11ign/agent-org#947, `ceo`'s ruling B). The fact is a record of a spawn (`src/row-claim/lane-stand-in.ts`: seat, row, owner, `writtenAt`), honoured only for exactly that triple, for 24 hours, and while the row is open; a roster field or a name pattern was refused because it would let every spawned engineer claim every `lane:orchestrator` row. `decideClaim` reads the records at its two claim call sites and passes them to `laneReason`, which takes them as an injected dependency defaulting to none, so the merge guard's call and every row with no record are unchanged. `ROUTED_TO`, `FLEET_LAB_PATTERNS` and `fleetOrLabAcceptance` are untouched. Nothing writes a record yet: the spawn-side writer call is #832's, so the rule is inert until then.

## 0.169.0

### Minor Changes

- e16af18: In `webhook` mode the tick's snapshot is moved by the event queue instead of by two ETag probes per repository: a repository an event names is re-read, every other is served from the cache, and a tick in which nothing happened makes no `gh` call in the snapshot step (agent-org#981, part of a11ign/a11ign#5043). A receiver whose heartbeat (`<queue>.alive`) is 120 s old or absent, or a queue that cannot be read, falls back to today's probes and the tick's line says `EVENTS UNHEALTHY`. `poll` stays the default and is byte-for-byte unchanged; the revert is `"source": "poll"` in `host.json`.

## 0.168.2

### Patch Changes

- e9d2ced: A pull request the merge queue ejected for a failure outside its own diff is re-armed by the gate once, when the newest merge group is green, behind the `queue.reenqueueEjected` flag (default off). `src/work-gate.ts`: `requeueEjected` (called from `readArmingOf`), `jobFailuresOf`, `ownershipOfFailure`, `failedEntriesSincePush`, `mergeGroupGreenSince`; a not-own ejection still unqueued after 15 minutes is counted into `approved-unqueued` and said once on the pull request. a11ign/a11ign#5125.

## 0.168.1

### Patch Changes

- db299cc: The tick reads each tracker's `in-progress` rows once, not once per live spare (a11ign#4148 residual, a11ign/agent-org#942). `tearDownSpares` asked the held-rows read for every spare, so a tick with twelve spares on one tracker read the same list twelve times. The read is memoised per tick and tracker: each spare takes its own rows from its `session:` label in that one list. A failed read is remembered for the tick and is each spare's answer on that tracker, with its cause, and is not asked again.

## 0.168.0

### Minor Changes

- 2a69a4b: The agents host recovers from a hard crash by itself (a11ign/a11ign#5127). `src/crash-recover.ts` is run once at boot by `a11ign-crash-recover.service` (shipped as `host/crash-recover.service.in`, `Before=` the tick timer). It detects an unclean shutdown (journald's "uncleanly shut down" or a pstore record not seen before) and then: restores every tracked file that is 0 bytes on disk and non-empty at `HEAD` in the primary and tool checkouts; moves empty git object, ref, `FETCH_HEAD` and worktree-metadata files aside to `~/crash-<date>/`, runs `git fetch --refetch` and `git fsck --connectivity-only`; resumes each pane whose agent is gone with `claude --resume <session id>` plus the org's launch flags (a seat's from `sessions.json`, a worker's `agentArgs` with model and effort from its last traced turn); closes dead `reviewer-<n>` panes for the gate to respawn; runs `systemctl --user reset-failed`; and posts one announcement through `chairman:reply`. A second hard crash within seven days wakes `ceo` as a hardware-health question. `writeFileAtomic` (temp file, fsync, rename, directory fsync) is exported for the state writers. Flag: `host.crashRecover` in `host.json`, on when absent; revert is disabling the unit. A clean boot changes nothing.

## 0.167.0

### Minor Changes

- e60fd9f: A spawned Haiku seat's first order can carry Anthropic's published text for the two things Haiku 5.5 gets wrong, stopping early and reporting a change done without running a check, plus one line to quote file text from `sed`/`grep` output (a11ign/a11ign#5113, the wake half of #5111). Behind `workers.haikuBrief` in the host declaration, read as exactly `true` and absent meaning OFF: with it off the order is byte-identical to before, and a Sonnet seat, a standing seat, a reviewer and a follow-up never carry it. Revert is the flag off.

### Patch Changes

- a06afc3: `ownerOfPr` gains a `chairman-author` rung before its `ceo` fallback: a pull request the chairman opened, with no live session label, no row owner, no branch owner and no stamp, names `ceo` with `source: "chairman-author"` instead of falling off the ladder, so `owner-unresolved` stops recording a correct address as "nobody could be named" (a11ign/a11ign#5041, the seventh occurrence). It reads `CHAIRMAN_LOGINS` only: the worker account, any other person and an unlabelled agent PR still reach `ceo`'s last rung and are still recorded. The stalled-PR, not-convinced, rebase and shared-file orders say "the chairman opened it" for it, not "its label names you". a11ign/agent-org#950.

## 0.166.0

### Minor Changes

- 81fd540: `row-file` refuses a build row whose ` ```spec ` block is missing a required field or has an empty one (agent-org#1015, the validation half of a11ign#5109's structured format): `files`, `tests` (`path`, `cases` with `given`/`when`/`then`), `run` and `out_of_scope` are required, a `then` that asserts nothing is refused, and so is a second block. A row with no `spec` fence is exempt. Behind `rows.specBlock` in `.agent-org/project.json`, absent meaning OFF; revert is the flag off. `specBlockRefusal` is exported for the promote path and the spec lint (a11ign#5117).

### Patch Changes

- 6c1a55e: The managers App is recognised where a reader decides by the owner's login (a11ign/agent-org#796, follow-up of a11ign#4911). `lane-ownership.ts`'s `ROLE_LOGIN.ceo` names the App in its third spelling too (`app/a11ign-managers`, `gh pr list`'s), through one `MANAGERS_APP_LOGINS`. `work-gate.ts`'s `pipelineCodeownerReviewMissing` counts a review as the code owner's when its author is `a11ign-ai-leads`, or is the managers App and the body's last `<!-- decided-by: ceo run: … -->` marker names `ceo` (`ceo`'s ruling on the row): a `product-manager` or `orchestrator` review by the same App no longer clears it, and authorship is not extended, so an App-authored PR is not the owner's own. `pr:open`'s `loginThrough` answers `app:<role>` from `AGENT_ORG_GH_ROLE` when `gh api user` and the GraphQL `viewer` both fail, which `ownsReviewOnlyLane` resolves through `APP_ROLE_LANE_OWNER`, so the review-only-lane check still decides instead of refusing "could not say who is opening it". `pr-review-verdict.sh` says what it does when `gh api user` is refused (exit 4, nothing posted).

## 0.165.0

### Minor Changes

- 96a8866: A `spec` block can be linted (a11ign/a11ign#5117, the Haiku push). `src/spec-lint.ts` reads the block of a build row and refuses, naming the FIELD: a listed file that does not exist and is not `new: true` (`files[2]`), a test case whose `then` names no value (`tests.cases[0].then`), a `run:` that does not parse, names a program not on PATH or never names the tests, "TBD" / "etc." / "as appropriate" / "handle edge cases" without a list, more than six files or more than one subsystem, and an empty `out_of_scope`. What could not be asked (no checkout of a repository, no shell) is reported as `unchecked` and never refuses. Jev's spec-review verdict is a WARNING: below 3 of 5 it carries the `spec:review` label and wakes `product-manager`; a fallback, no provider or an unreadable answer warns nobody, and nothing blocks. The daily retro counts the `Underspecified: <field>` stops by field from one paginated comment list per tracker (`src/ticket-port/comments-since.ts`) and prints "Underspecified stops by field", with a line asking for a `ready` class row for any field above 2 a day. Behind `rows.specLint` in `.agent-org/project.json`, absent meaning OFF; revert is the flag off. This release does not yet WIRE the lint into promotion: `row-file.ts` still promotes as before until the follow-up row lands.

## 0.164.0

### Minor Changes

- 514c68b: A change to the org's own machinery now ships behind a flag the gate watches for an hour, and every suppression fails open in 15 minutes (a11ign/a11ign#5100). Four of the chairman's 2026-10-11 regressions were machinery fixes that were green in tests and broken live. `pr:open` refuses a pull request that touches the gate, claims, the tick, waking, arming, releases or identities unless its body carries `Flag: <name>` (or `Flag: none -- <reason>`), `Health-signals:` (one to three of `claims-refused`, `blind-ticks`, `wakes-held`, `approved-unqueued`, `incidents-not-real`, `rate-limit-refusals`, `release-failures`) and `Revert:`. The gate samples those signals every tick into `machinery-canary.json` in its state directory; the tick that finds a flag on starts its hour, and a signal whose count since reaches twice the hour before (and 3 more) turns the flag OFF, files an `incident` row carrying both readings and orders `ceo`. A signal no tick could read is UNKNOWN, never clean. A GitHub-incident hold on a red pull request is handed to its owner, with the reason and the original order, after 15 minutes unless a claimed row is working it (`expireSuppressions`, which the other suppressors can call). Options, on by default, are the `machineryCanary` key of `host.json`: `enabled`, `windowMinutes`, `degradeFactor`, `minRise`, `suppressionMinutes`; a mistyped one is a logged problem and the defaults stand.

## 0.163.3

### Patch Changes

- 0534c8a: `src/due-index.ts` (new, not yet called) is the index a dated wait's instant lives in, so a repository with no event is still seen when a `Not-before:`, `Fleet-hold-until:` or aged-backlog instant passes between two ticks. `writeDueIndex` replaces one repository's entries and keeps the others', `readDueIndex` returns an empty index for a missing file and `null` with a reason for a corrupt one (a caller treats that as "everything may be due"), and `dueRepos` names the repositories with an instant after the previous tick and not after now. a11ign/agent-org#994, part of a11ign/a11ign#5043.

## 0.163.2

### Patch Changes

- 880158a: A host that declares `events.source: "webhook"` now installs and starts the GitHub event receiver's unit (`event-receiver.service`, agent-org#980), and a `poll` host (the default, or no `events` block) neither lists nor installs it. The unit is `host/event-receiver.service.in`, a long-running loopback service shaped like the OTel receiver's, run with `--port`, `--secret-file` and `--queue` taken from `host.events.receiver` and the host's state directory (`events/queue.jsonl`). It is shipped through `HOST_OPTIONAL_UNITS`, a sibling of `OPTIONAL_UNITS` keyed on the HOST declaration instead of `project.json`; an installed copy on a host that reverts to `poll` is an orphan and `host:install` stops and removes it, so the revert is the one line `"source": "poll"` plus `agent-org host:install`. The tunnel is not started by the unit: its header names the loopback address the tunnel must point at. Nothing about the secret is in the repository, only the path to it.

## 0.163.1

### Patch Changes

- e808c18: `src/event-queue.ts` reads the queue `event-receiver.ts` writes (a11ign/agent-org#979): events after a byte-offset cursor that moves only on `ackThrough`, a half-written last line left for the next read, and the pull requests, issues, commits and merge groups the events name. Nothing calls it yet, so no behaviour changes and `poll` stays the default.

## 0.163.0

### Minor Changes

- 632ebfc: Rows can be Haiku-ready: a row that says `Tests-first: <test file>` has its acceptance tests written before the worker starts (a11ign/a11ign#5109). `row-claim` refuses a claim of a row that says it and names no test file, and the merge guard (the required `--ci-gate` and the full `mergeReadiness`) refuses a PR that moves the named tests after its first commit, or whose first commit does not carry them, unless a reviewer other than the author approves with a review body line `Tests-first: change approved` on a commit that already holds the tests as they will merge. An unmarked row (decomposition, investigation, fleet) is exempt by saying nothing. Behind `rows.testsFirst` in `.agent-org/project.json`, absent meaning OFF, so a project that never declares it makes exactly the calls it made before; revert is the flag off. The PR's rows are read from its own `Closes` line because the gate is REST-only; an unreadable row, commit or review is `CANNOT_ASK`, never clear.

## 0.162.0

### Minor Changes

- 4886f4d: `node src/gh-ledger.ts <ledger> --by-read` groups the gh-call ledger's reads by the caller script, the subcommand, the repository and the arguments' digest, and prints each group's hits and its misses by reason (`absent`, `generation-moved`, `no-snapshot`, ...), so the question a poller asks again and again is one line, not one line per call. `--account` and `--resource` narrow it. A line whose verdict is missing or not the wrapper's grammar is counted as `(no verdict)` and never guessed at, and a call the cache did not look at is counted only in the header.

## 0.161.0

### Minor Changes

- b80f9b4: One spec writer produces every build spec (a11ign/a11ign#5116, the Haiku push). `src/spec-writer.ts` is the gate between a one-shot Sonnet run and `ready`: the prompt is read from `.agent-org/roles/spec-writer.md` (the only prompt source; absent, or with fewer than three or more than five `### Example` headings, it refuses), the draft's tests are run on main, tests that PASS are refused as `no behaviour change specified`, tests that FAIL are committed first and their output recorded as `errors:` before the row is promoted, and a run with no exit code or no output is `cannot-ask`, never red. Behind `rows.specWriter` in `.agent-org/project.json`, absent meaning OFF; revert is the flag off. The model call, the test run, the commit and the promotion are injected: wiring the one-shot machinery (a11ign/a11ign#4505) and a11ign's flag are not in this change.

## 0.160.0

### Minor Changes

- f04978b: Behind `routing.haikuDefault` in `.agent-org/decisions.json` (off unless set), a Tests-first row (its Region names a test file, with a command Acceptance and none of the refusals) routes to Haiku/high unless the provider picks a Sonnet route at P >= 0.7, and a Haiku start moves to a fresh Sonnet session after a third failing pull-request head or a refusal (`engineer-route.ts`, `wake.ts`). Off, every route and cap is as before. a11ign/a11ign#5110.

## 0.159.6

### Patch Changes

- bb640b0: The tick's wake and the filing tool no longer list rows through GitHub SEARCH (a11ign/a11ign#5074, the two measured spenders left after #5050). `wake.ts`'s stuck-cause row reads (the open `answer:ceo` rows, the open parked rows, and the title's rows for the re-ask) are `repository.issues(labels:)` connections through `readRowsByLabel`, and `row-file.ts`'s duplicate-title check is a plain list of the newest 200 open rows compared by title, both under `readUnlessRefused`'s one refusal memory. The price, said in both files: a twin of an open row older than the window is not seen where the search saw it. `src/packaging/no-search-reads.test.ts` now walks `wake.ts` and `row-file.ts`.

## 0.159.5

### Patch Changes

- da72392: The claim-stall count line, `claim-stall: tracker \`agent-org\` (a11ign/agent-org): N claimed rows, N evaluated.`, is allowlisted in the repeating-lines check as a position reading (a11ign/agent-org#941). The tick prints it once per keyed tracker per tick while that tracker holds a claimed row, and `normaliseLine` turns every count to `N`, so one line repeated for 30 ticks and was offered to `orchestrator` as a fault. The faulting forms the same formatter prints (`not evaluated`, `UNREAD`, `NO claim was evaluated`, `is HELD, not released`, `could not run`) are not allowlisted and stay offered.

## 0.159.4

### Patch Changes

- 6eb6395: The work-tick unit carries `CPUWeight=400`, so on a busy host a tick no longer takes an even share of the CPU with the engineers' builds (agent-org#920). The tick-cost line also records `prestartSteps`: each `ExecStartPre` command and its own wall in ms, read from `systemctl --user --timestamp=us+utc show`, `null` for a step whose start or exit time cannot be read and `null` as a whole off systemd. `prestartMs` is unchanged. The rendered unit's text moved, so `host:check` reports an installed work-tick unit stale until `host:install` runs.

## 0.159.3

### Patch Changes

- a2f98da: The gate's shared-failure grouping (a11ign/a11ign#5008) no longer files an incident for two pull requests whose failures are not the same failure, and no longer holds a red PR's wake past the incident (a11ign/a11ign#5098). It
  matched on the `gate` roll-up job's own line, which is red whenever any job is, and on the first `WARN` line of a `checks` log, which is the same on every PR; eight false incidents held control#53's worker for two hours.
  Now: the roll-up is never read; a `WARN` line, an echoed command and the exit code are not the failure (a test runner's `FAIL <file> > <test>` line is); and a non-setup failure is shared only when both PRs fail in one
  file that neither changes nor tests (setup and install steps are still shared on a match). A hold is a reading of its incident row: a CLOSED row releases its holds on the next tick and its signature is not filed
  again for 24 hours unless a PR the row never named joins, and an OPEN row holds for 15 minutes and past that only while it is claimed (`in-progress`). A released order carries the failing job's own line. A hold whose
  row could not be filed is released rather than kept.

## 0.159.2

### Patch Changes

- b968192: A comment the holder posts on its own row is a move on the claim, whatever account the claim record was written under. `commentMove` (`src/claim-stall.ts`) counted only a comment by the claim record's own account, but the record is posted by `a11ign-scheduler[bot]` and a worker comments as `a11ign-workers[bot]` (#793), so no worker comment was a move and a worker whose deliverable was a comment was nudged, then released, for finished work (a11ign#4892, second occurrence of `claimed-worker-stalled`). It now also counts a comment carrying `<!-- decided-by: <session> run: <id> -->` (agent-org#486) that names the claimant's own session; a marker naming another seat, a comment older than the claim record and a claim record itself are still not moves. agent-org#913.

## 0.159.1

### Patch Changes

- 90d9da3: `src/event-receiver.ts` receives GitHub webhook deliveries on `127.0.0.1` only (a11ign/agent-org#978): it verifies `X-Hub-Signature-256` over the raw body, drops a repeated `X-GitHub-Delivery`, appends each accepted event to a local queue and writes a heartbeat file beside it. Nothing starts it and nothing reads the queue yet, so no behaviour changes and `poll` stays the default.

## 0.159.0

### Minor Changes

- f35fde3: The work gate knows a second priority label, `priority:emergency` (a11ign/a11ign#5032, the chairman's ruling of 2026-10-11: only the chairman sets priority, except in an emergency where the org is blocked). It is OFF
  unless the host declaration carries `emergencyPriority: { "enabled": true }`, so no host changes behaviour on upgrade. When on, the label is honoured only while all of these hold, each read from the tracker on
  every tick and none from the label: its newest `labeled` event names the managers App or the leads login, and the row's body carries an `Incident: <ref>` line naming an OPEN item labelled `incident` whose own
  `Incident:` key is an org-blocking one (`incident:trunk-red`, `incident:gate-crash`, `incident:ci-permission`, `incident:claim-refusal-storm`, `incident:release-run-failed`; replaceable with
  `emergencyPriority.incidentKeys`). An honoured row is offered ahead of every `priority:chairman` row, and the gate takes the label off when the incident closes. A label that does not qualify is ignored and
  recorded as `emergency-priority-not-honoured`, and `ceo` is told; an agent's `priority:chairman` is still ignored and recorded as before. Each honoured use is one `emergency-priority-used` failure-ledger line,
  and `messaging:watch` announces it once to the chairman's channel with the row, the incident and `ceo`'s `Emergency-reason:` line. A history or incident that cannot be read fails closed: not honoured, and the
  label is not removed.

### Patch Changes

- 1816982: The host declaration carries `events` (#977, a11ign/a11ign#5043): `source` is `poll` (the default, and today's behaviour) or `webhook`, which names the receiver's `port` (1024-65535), the absolute `secretPath` and the `tunnel` (`cloudflare` or `tailscale`); `reconcileMinutes` is a positive whole number, 20 when a `webhook` host leaves it out. `parseHostConfig` reads and refuses it by field name, and an absent block reads as `{ source: "poll" }`. Nothing consumes the declaration yet.

## 0.158.2

### Patch Changes

- 8150f78: A pull request that touches `package.json`, `pnpm-lock.yaml`, `.npmrc` or `.github/workflows/` now dry-runs the release's version step in CI (agent-org#888; chairman, agent-org#885 class 3, a11ign/a11ign#4988). `ci.yml`'s new `release-dry-run` job, which `gate` waits for, clones the candidate tree and runs what `release-per-merge.yml`'s `version` job runs under the pnpm, `changeset` CLI and Node `release.yml` pins (`pnpm install --frozen-lockfile`, the repository's own `changeset version`, `pnpm install --lockfile-only`; `pnpm dlx @changesets/cli` where there is no lockfile), then runs the consumer's install of that tree (`npx pnpm@<pnpm-version> install --frozen-lockfile --ignore-scripts`, or npm's fresh resolution where there is no lockfile) as a11ign's `agent-org-newest-tag` does. It holds `contents: read`, keeps no credential and pushes nothing; a change that touches none of the four paths is a `success` with its steps not run. `src/packaging/release-dry-run.test.ts` runs the job's own scripts against fixtures: a lockfile that omits `@changesets/cli` fails the version step, and a lockfile that disagrees with `package.json` fails the consumer's.

## 0.158.1

### Patch Changes

- e1f4a3d: The work gate no longer lists rows through GitHub SEARCH (a11ign/a11ign#5050, the gate half of #5039). `gh issue list --label` and `--search` are sent as a search whose allowance is separate from, and far smaller than, the GraphQL points, and the scheduler App's installation spent it. The gate's label lists (`ready`, `backlog`, `needs:chairman`, the claimed rows' comments, the closed `in-progress` debris, the resolver-defect row) are now `repository.issues(labels:)` connections; the closed rows owing an answer are aliased `issues`/`pullRequests` connections; the newest-updated closed rows are `issues(orderBy: UPDATED_AT)`. On a tick whose open list is complete the three open label lists are still answered from it and not sent. Every one of these reads shares one refusal memory: a read the limit refused is not asked again in the tick, whichever list it was, and the line it leaves names the resource that refused it. `src/packaging/no-search-reads.test.ts` now walks `work-gate.ts`, `queue-table.ts`, `work-tick.ts` and `work-gate/`.

## 0.158.0

### Minor Changes

- befa0b3: The merge guard decides whether an approval covers the head, replacing GitHub's last-push-approval rule, which marked an approval stale on every merge-base change. An approval covers the head when every PR commit after the approved one is a merge from `main`; any other commit after it turns `gate` red with `APPROVAL DOES NOT COVER THE HEAD`. Comments never count, a later `CHANGES_REQUESTED` replaces an approval, and an unreadable review or compare is `CANNOT_ASK`, never covered. a11ign/a11ign#5038.

## 0.157.4

### Patch Changes

- 26803ba: The stale-rule guard compares a claim's rule files with the newest release the host can run, not with `origin/main`, and a claim-refusal storm is raised. `src/row-claim/stale-rule-guard.ts` counted `HEAD..origin/main` on the rule modules, so a rule file merged to `main` and not yet released (v0.154.11 was the newest while releases were failing) refused every claim: 163 refusals between 08:09 and 09:15 on 2026-10-11, and no worker started, the one that would have fixed the outage included. It counts `HEAD..<newest release tag>` now (the newest `vX.Y.Z`, ordered numerically as `update-tool` selects), so a checkout behind a RELEASE still refuses and names what that release moved, while a rule file only `main` holds is let through and logged by name (`stale-rule-guard: origin/main holds N rule file(s) that vX.Y.Z does not (...)`). A checkout that holds no release tag cannot tell the release from `main`: it is let through and logged, never refused and never silent; with no `origin/main` either it is still CANNOT ASK. The installed (`node_modules/`) layout still compares with `main`. `org-health` raises `claim-refusal-storm` when more than 10 claims were refused inside 15 minutes, naming the most frequent reason, read from `claim-refused` lines of the failure ledger (the recorder at the claim's refusal exit is a separate row). a11ign/agent-org#885 class 2, agent-org#889.

## 0.157.3

### Patch Changes

- 88053c2: The board-truth audit no longer flags an open epic whose children are all closed while its body carries a `Not-before:` date still ahead, or a `Waiting-for:` condition not yet true (agent-org#840, a11ign#4425 re-raised three times on 2026-10-11). The epic is flagged again once that wait comes true. A condition that cannot be read is not held, so it still flags.

## 0.157.2

### Patch Changes

- 882b3c5: The work gate now passes org-health the open fleet build incidents, so the `fleet-build-mixed-over-4h` order to `ceo` (a11ign/agent-org#943) fires in production once an incident has stood open four hours (a11ign/agent-org#960, part of a11ign/a11ign#4405). It costs one REST call a tick (the open `incident` issues), counted in the per-tick call list.

## 0.157.1

### Patch Changes

- 209a56c: The claim's label reads no longer go through GitHub's SEARCH (a11ign#5039). `gh issue list --label X` is sent by `gh` as a search, whose allowance is separate from, and far smaller than, the GraphQL points: on 2026-10-11 the scheduler App's installation spent it and every claim was refused with `B4 COULD NOT BE ASKED which rows are already claimed` (eighteen times in thirty minutes) while 3,948 points were left. `lookupClaimedRegions` (B4's read of who holds what), the sweep freeze's second look at the same list, the held-rows read (B2), the chairman-rows read and the shared-failure incident rows now read `repository.issues(labels:)`, a connection that the search allowance does not govern, through one reader, `src/ticket-port/rows-by-label.ts`. A failed read is still `null` and still INCONCLUSIVE, never "nobody holds a file". A read refused for a rate limit is remembered for the process (the tick) and not asked again, and the line it leaves names the resource: the refused response's own `X-Ratelimit-Resource`, else one follow-up read of the GraphQL pool. `src/packaging/no-search-reads.test.ts` fails on a `issue list` / `pr list` argv carrying `--label` or `--search` in the files the claim reads through. The gate's own label reads and the per-tick volume cut are the follow-up row, after #5032 merges.
- 8dc613a: `reviewer` is a fourth role in `github.identity` (a11ign/a11ign#5044 step 1, agent-org#955): `GITHUB_ROLES` names it, `host.json` reads it as `user-accounts` unless it says `github-apps`, and the `gh` wrapper accepts `AGENT_ORG_GH_ROLE=reviewer`, which `reviewerEnvironment` now sets on every reviewer instance. A host that declares the role sends the reviewer's calls out on the reviewer App's installation token; a host that declares nothing (every host today) is unchanged, byte for byte: the call goes out as the reviewer's own config account, `a11ign-bot`, with no minter started. The revert is the existing one line, `"mode": "user-accounts"` for the role, then `agent-org host:install`. The App itself is not created here.

## 0.157.0

### Minor Changes

- 246a01d: The daily retro files a `safety-check-denied` ledger incident for every session-day whose transcript holds a denial by Claude Code's removal check (a11ign#4957 sixth class, agent-org#874), naming the command shape. A denial is a `tool_result` whose content STARTS with "Permission for this command was denied by a built-in Claude Code safety check, not by the user."; the same sentence quoted in an assistant message, a user message or the middle of a file read is not one. One incident per working-directory name, session id and UTC day, `ref: <cwd-dir>/<session id>@<YYYY-MM-DD> <shape>`, the shape (`nested-shell-c`, `node-e-rm`, `variable-target`, `other`) read from the first denial's `tool_use`; a denial whose `tool_use` cannot be found is `other`, never dropped. The pure leaf is `src/safety-check-denial-incident.ts`; `readSafetyCheckDenials` in `org-retro.ts` reads every Claude transcript touched in the 24-hour window and the retro prints one line (denials, session-days, first three refs). A transcript that cannot be parsed is counted apart as unreadable, never as clean, and a transcript root nobody could list reads `unknown`. It is not a trended number and not in `FAILURE_KINDS`. A removal a person approved leaves no denial in the transcript and is not seen.

## 0.156.13

### Patch Changes

- e233057: `worker:state blocked <row> --on <n> <reason>` writes a native `blockedBy` edge from `<row>` to `<n>` and posts the reason, with no `answer:` label, because no answer is owed (a11ign/agent-org#921). A closed `--on` row, or the row itself, is refused by name. If the edge cannot be written the command falls back to the label, so the worker is never blocked with nobody told. Without `--on` the command is unchanged.

## 0.156.12

### Patch Changes

- 586f9c2: `pr:open create --draft` is refused unless the body carries a `Draft-because: <reason>` line, before the Acceptance runs and before anything is sent. #4968 made READY the default, and workers still passed `--draft` themselves ("because it is control-plane product code"): a11ign#5035, agent-org#949 and control#51-#54 were open drafts at 12:40Z on 2026-10-11, each a wait with no purpose, since the reviewer and the merge queue are the gate. The refusal names the remedy (drop `--draft`, or say why in one line). `edit` has no `--draft` and is untouched. a11ign/a11ign#5036.

## 0.156.11

### Patch Changes

- 6d3a459: Org health has a signal for a fleet that stays on mixed Windows builds: `fleet-build-mixed-over-4h`. An OPEN `incident` issue in a11ign/a11ign whose body carries `Incident: incident:fleet-build-mixed` on a line of its own, and that has stood open four hours or more, offers `ceo` an order naming the incident, its box count and its age. A refused read of the open incidents is a stated unknown, never a clear. The reader is `readFleetBuildIncidents` (one REST call on the core pool) and the reading is `fleetBuildMixedReading`; the tick takes the answer as `facts.fleetBuildIncident`. a11ign/agent-org#943.

## 0.156.10

### Patch Changes

- 4e90415: The private-TMPDIR leak report says what each leaked entry is (agent-org#939, from two red `main` runs that ended on one `a11y-git-sandbox-*` left by `region-paths-checkout.test.ts` with every test passing). Each leaking file's line keeps its earlier text and appends, for the first five entries it names, whether the entry is a directory (with how many entries it holds and the first three names), a file, or something else, and how long before the teardown it was last modified. An entry that vanished between the directory read and the `lstat`, or that cannot be read, is reported as such and is still a leak. `findLeaks` reads one `lstat` and at most one `readdir` per named entry, never a walk. The runtime caches stay excluded and a leak stays red by default; only the report changes.

## 0.156.9

### Patch Changes

- 70a17ea: The gate and the queue table read the required checks from the rulesets. Classic branch protection was deleted on every repository on 2026-10-11 and each `merge-queue-main` ruleset took over `required_status_checks`, so `requiredCheckNames` (`work-gate.ts`) and `requiredContexts` (`queue-table.ts`) read `branches/main`'s `protection` object, got `{"enabled": false, "contexts": []}`, and fell back to treating every check as blocking. Both now call one `readRequiredContexts`: it unions the contexts of every `required_status_checks` rule in `GET repos/{repo}/rules/branches/main` (readable with `pull`), and asks `branches/main`'s classic list only when no ruleset rule gave one. Unknown is still `null` and still fails open. A tick on a repository whose rulesets answer pays one call; one the rulesets do not cover pays two, and the `CANNOT READ the required checks` line now names both reads. a11ign/a11ign#5020.

## 0.156.8

### Patch Changes

- 2669c31: `pr-open create` refuses a `Closes` of a row whose Region spans two or more repositories while another repository's pull request, still open, also names that row (a11ign/agent-org#923). The refusal names that pull request and the first-half declaration that is the right one for this half: a `none` line whose reason names the row. A single-repository row, a row with no other open pull request, and a pull request in the row's own repository that names it all pass as before. An open-pull list that cannot be read refuses by name, so a failed `gh` is never read as "nothing is open" (#1286). The open-pull read is `openPullsOf` in `src/ticket-port/open-pulls.ts`, with `gh` handed in by `pr-open.ts`, so the gh-call baseline does not grow.

## 0.156.7

### Patch Changes

- 4cfaf12: The `gh` call ledger's 10th field names the read cache's verdict for a read it looked at: `miss-absent`, `miss-generation-moved`, `miss-no-snapshot`, `hit-ttl` and the others, with the arguments' digest, the key's digest and the repository. The ledger held the subcommand and never the arguments, so why the gate's and the tick's polling reads missed the cache (agent-org#742, a11ign#4148) could not be read off it. A line from before it reads unchanged.

## 0.156.6

### Patch Changes

- dbd2d12: A merged option a consumer never set is an incident two hours after the merge (agent-org#839, class `closed-on-merge-not-outcome`, a11ign/a11ign#4953 ask 2). agent-org#873's refusal stops a CLOSE while the consumer's declaration lacks the value; this is the detector for when it was not in force or was passed with `Closes: none`. `inert-option-incident.ts` (a pure leaf, the shape of `merged-row-open-incident.ts`) reads the `Consumer-declaration:` lines of each merged pull request's added acceptance file through `consumer-declaration.ts`'s parser and the consumer's file at its default branch; a key that is not the value 120 minutes after `mergedAt` is one ledger line of the EXISTING kind `closed-on-merge-not-outcome` (ref `<repo>#<pr>:<key>`), and a file that cannot be read is `unknown`, never an incident. `org-retro.ts` reads it with the existing `lookupConsumerFile` (no new `gh` call site) and the daily report names the file, key, wanted and found value and the switch row.

## 0.156.5

### Patch Changes

- 29ce266: The board-truth audit reports a closed non-build child of an open epic whose children are all closed, when that child has no `Chairman-ruling: <url>` line whose URL is a comment by `DanBeckDev` (agent-org#881). A non-build child is a row titled `SPIKE`, `Decision` or `Measure`, or a row whose Region lies wholly under `docs/`. The finding is `outcome-closed-by-non-build-row`: it names the epic, the child and the missing field, with chairman-brief lines for `product-manager` to post, and the audit posts nothing to the chairman. The children are read through the ticket port (`TicketPort.readItem`, ADR 0046); a refused read, a child that cannot be read, or an epic with exactly the port's cap of 50 children is UNREAD, never agreement. The one comment-author read is a counted `gh api` call, the +1 on `docs/gh-call-baseline.json` for `src/board-truth-audit.ts`.

## 0.156.4

### Patch Changes

- 3726071: Release tags no longer carry an installed `node_modules/`. agent-org had no `.gitignore`, and the release commit is staged with `git add -A`, so every tag from v0.155.5 carried 2,278 tracked `node_modules/` files and a plain `npm install` of such a tag failed (a11ign/agent-org#931). A `.gitignore` naming `node_modules/` now keeps it out; `src/packaging/gitignore-covers-install.test.ts` pins the rule with a positive and a negative control, and a staging case that stages a scratch project the way a release does.

## 0.156.3

### Patch Changes

- c87ce65: `src/decision-run/apply.ts`: `applyDecision` posts a decision and changes state through the ticket port only when the item reads back, has no event newer than its brief, and the answer is allowed; `leaseItem` / `releaseItem` hold one run per item for at most 10 minutes. agent-org#901.

## 0.156.2

### Patch Changes

- 88c8a90: A holder that was nudged and is idle again a full period after the nudge was delivered files a `claimed-worker-stalled` incident from the tick, on any declared tracker (a11ign/agent-org#860, a11ign#4957 cause 3). The only writer was a release carrying `nudgedAt`, and twelve agent-org holders sat idle for up to ten hours: a holder with an open pull request is never released (#2999), a `Claimed-nothing:` claim is never released (#3407) and a keyed row's release is withheld (#834), so each read `nudged` for good with no line in the ledger. `claim-stall.ts`'s `idleAgainReading` marks the `nudged` reading `idleAgain` when the holder's herdr status has been `idle`/`done` for one period (`idleLimitMs`, the same M or N the nudge used) counted from the later of its first idle tick after the nudge and the nudge's delivery, and `stalledNudgeEvents` writes the event with the ref a release uses (`<session>/#<row>/<nudgedAt>`), so a release later is the same line. The run's start is kept in `claim-stalls.json` (`idleSince` on a nudged entry) and dropped the tick the holder is not idle, so a holder that worked starts the period over. `IDLE_CLAIMANT_MINUTES` drops from 45 to 30, the chairman's bound for a holder with a pull request; the 10-minute figure for a stopped holder and the 60-minute `row-not-finishable` incident bound are unchanged.

## 0.156.1

### Patch Changes

- 8d0888c: The model router asks the provider once per row body. `routeOnly` keeps a `route-memory.jsonl` beside the decision log, keyed by a sha256 of the row id, title, body, labels and questions; a later start of the same unchanged row reuses the remembered provider answer, asks zero times and writes one `route reused` line, which `provider-confidence` does not count. A changed body, title, label or Region is another key and asks again. Only an answer the provider gave is remembered (a fallback or refusal is not), and an unreadable memory costs a call, never a route. During a claim outage the gate re-routed the same rows every tick and one row was asked 25 times, which skewed the confidence reading and `route-accuracy`. a11ign/a11ign#4990.

## 0.156.0

### Minor Changes

- fcc0145: `trace manager-spend --day <YYYY-MM-DD>` prints a UTC day's manager spend (at the primary price and with cache reads at $0.20/M), manager wakes by outcome, and wakes served by a run, read through `readStore` and de-duplicated by event id, against the $109 baseline and the $60 to $80 target band. A wake with no `servedBy` is counted in its own figure and is neither run nor seat. a11ign/a11ign#4505, agent-org#903.

## 0.155.12

### Patch Changes

- 5faf7db: A CI failure shared by two or more open pull requests (same failing check, step and first error line) is held at the gate instead of waking each worker, and is filed or joined as ONE `ci-shared-failure` incident row listing the PRs. When the PR closing that row merges, every noted PR that is still open and behind is updated through `PUT /pulls/{n}/update-branch`; a refused update (a conflict) is written to the row as `Refresh-failed:` and that PR's worker gets its order again. An unnoted PR whose check went red before the merge and is still unrefreshed 10 minutes after it is refreshed too. A PR's own failure, a hung check, an ejection and a refused log read still wake as before. a11ign/a11ign#5008.

## 0.155.11

### Patch Changes

- 360a74e: An Acceptance that loads TypeScript through `tsx` is refused at filing and at `pr:open` (a11ign/agent-org#870). `tsx` is not a dependency of this tool (a11ign#4389) and Node strips types itself, so `node --import tsx --test x.test.ts` dies on `ERR_MODULE_NOT_FOUND: Cannot find package 'tsx'` on every host and in CI (PR #844 got no verdict); `no-loader.test.ts` reads units and package scripts and never an Acceptance, so nothing refused the spelling at the door and 37 shipped `.acceptance/` files carry it. `tsxAcceptanceReason(body, tool)` refuses a command that names `--import tsx`, `--import=tsx`, `--loader tsx`, `pnpm exec tsx` or a `tsx <file>` runner, names the line, and gives the way out (`node --test <file>`). It is called by `acceptancePathsReason` (so `row-file` and `row-file --promote=`) and by the `acceptance` report CI and `pr:open` share, before the command is run. The one-shot registry runner is not refused (it fetches `tsx` rather than failing to resolve it, and it is the placeholder Acceptance of many test fixtures). A bare `tsx` counts only at a command's own position, so `git grep tsx` and a path such as `src/tsx-fixtures/a.test.ts` are not refused; prose outside the Acceptance is not read; a body that declares `Hand-run:` keeps that meaning. A body with none of the spellings reads exactly as before.
- 3e8f1ef: The gate no longer only PRINTS a circular wait: a pull request that closes a row waiting on a row B4 shelves because of that pull request (agent-org#878 shelving #884 while its worker waited for #884, 1h45m red, agent-org#5009). The first tick that reads the cycle wakes the pull request's holder once, with the two ways out (narrow the pull request off the overlapping file, or take the shelved row's change into it when it is small and in Region). A cycle still standing on the next tick files a `b4-deadlock` ledger event, writes a comment on both rows it names and wakes `orchestrator`; a pull request nobody is known to hold goes straight there. `b4-cycle.ts` gains `advanceDeadlocks` (pure: wake, escalate, broken) and `blocking-impact.ts` keeps the cycles in `blocking-impact.json` (`deadlocks`, and `brokenDeadlocks` for 24 hours) and exports `deadlockSummary` for the daily pass. The `DEADLOCK` line, `deadlocksAmong` and `deadlocksOf` are unchanged. A gap in observation or an unwritable record makes no order, as it makes no incident.

## 0.155.10

### Patch Changes

- 85a7036: The daily retro trends `idleClaimedHours` (a11ign/agent-org#862, a11ign/a11ign#4957, the chairman's headline metric): worker-hours spent idle on a claimed row with no open pull request and no fresh `worker:state` declaration, summed over every claimed row of EVERY declared tracker, over the day. `idleMinutes` counts the gate's idleness while a claimable row existed; this counts the claimed worker's. `idleClaimedHours()` in `idle-claim-incident.ts` is the pure sum and `readIdleClaimedHours()` in `org-retro.ts` is the live read (each tracker's open `claimed` rows, each code repository's open pull requests by `session:` label, the worker declarations and the wake ledger). Any list that cannot be read makes the number `unknown`, never 0. The figure is a floor: an idle run is counted from the latest of the window's start, the claim, the holder's last declaration and its last turn's start. The report prints it with the count of claimed rows and the rows whose claim could not be dated, and the readings file carries it.

## 0.155.9

### Patch Changes

- 08ec9a1: CI's `PROJECT_REF` moves from `1d11a3726` to `eaebb69cd`, the a11ign/a11ign#4960 merge (agent-org#884, which unblocks agent-org#862's retro row), and the lab is laid by `scripts/lay-layer.ts`, the name a11ign/a11ign#4393 gave the script. Twelve test files read project facts that moved in those 536 commits; each now states the fact as the project has it. No `src/` behaviour changes.

## 0.155.8

### Patch Changes

- 573f093: A promotion to Ready refuses a Region whose top-level directory the row's repository does not have, as `--ready` filing already did (#855), so a backlog row is not let past it. `promoteRefusalReason` calls `absentRegionTopDirReason` with `act: "promote"`, and the keyed Region token reader moves from `row-file.ts` into `regionPathTokens` in `region-paths.ts`, the one reader. A keyed entry whose clone is not declared on the host is still not checked. a11ign/agent-org#877.

## 0.155.7

### Patch Changes

- c32ef93: An Acceptance runs in the claimed worktree, and a leading `cd` into the primary checkout is run in the worktree instead (a11ign/agent-org#859, a11ign#4957 cause 2). `pr:open`'s check and CI's `acceptance-commands.ts` both called `execSync(command, ...)` with no `cwd`, so a command ran wherever `pr:open` was started and the rows' own `cd /home/agent/repos/agent-org && ...` read the PRIMARY checkout, which carries the change only after the merge. There is now one runner, `runAcceptanceCommand`: it runs each command with `cwd` at the top level of the worktree the process was started in, and a `cd` that OPENS the command (or its `bash -c '...'` string) into the primary checkout of that repository, or a directory in it, is run as `cd .` or `cd ./sub` and says so on the run's first line (`RUN-IN-WORKTREE: ...`), which keeps the fourteen open rows that carry the `cd` correct without amending their claimed bodies. A `cd` into another repository's checkout, a `cd` that is not leading, and a process that is no working tree are run as written. The file check that precedes a `tsx --test` line resolves a leading `cd`'s target the same way, so a test file only the worktree has is no longer reported missing. The refusal of such a `cd` at filing is agent-org#852's, unchanged.

## 0.155.6

### Patch Changes

- 4f1e276: A closed row now ends its claim and its pane for a `worker-<key>-<n>` holder (`worker-agent-org-730`) as it already did for `worker-<n>` (a11ign/agent-org#757). The closed-claim pass named the rows it asked about with `familyNumber`, which is `null` for a keyed label by design (730 alone would name the home tracker's row 730), so a keyed pane's row was never read, open or closed, and `session:`, `in-progress` and `started` stayed on it until someone took them off by hand. The pass now asks each declared tracker for the rows of the instances listed in it, once per tracker, and the release carries the tracker's key, so the claim is read, commented on and declined in that tracker. A keyed pane is also counted as the worker pane it is when a closed row's leftover labels are judged (ten minutes after the close, as a bare-number one, and no longer the day a standing seat is given). A keyed label naming a tracker the project does not declare is said and read as no row's, and one tracker's refused read is said and does not hold another's closed rows.

## 0.155.5

### Patch Changes

- f62ec36: A worker is started with a `Stop` hook (`agent-org worker:stop-hook`, a11ign/agent-org#853, a11ign#4957 cause 4) that refuses to end a claimed worker's turn while its row has no open pull request and no fresh `worker:state` declaration, and names `agent-org pr:open` and `agent-org worker:state blocked <row> <reason>`. It is bounded: it honours `stop_hook_active`, refuses at most twice in a row for one row, then allows the stop and writes a `stop-hook-bound` line to the failure ledger. It allows the stop, saying why on stderr, when a worker is not claimed or when the declarations or the board cannot be read.

## 0.155.4

### Patch Changes

- 00197de: A routed row's outcome is now written to the decision log by the gate, on the host (a11ign/agent-org#752, a follow-up to #687 and a11ign#4756). Each tick, once herdr's listing is complete, a routed row that has closed and has no outcome gets `merged-first-pass`, `not-first-pass`, `escalated` or `closed-without-merge` through `recordClosedRow`, once per row. The close script cannot do it: it runs on a GitHub runner that has no decision log. The pull request's merge and review rejections are read from the trace store (`pullOutcome`, the definition the stop rule and `route-guard.ts` use), a pull request the store has not reached yet is held and never written as unmerged, and a read that fails writes nothing and says so.

## 0.155.3

### Patch Changes

- f58dddf: A stall release of a claimed row in a second declared tracker lands (a11ign/agent-org#834, split out of #747). `ReleaseRequest` carries the row's tracker key (absent means the home tracker), which `claim-stall-tick.ts` fills from the scope the row was read from, and `performRelease` does the whole release THERE: `stillHolds` reads the holder's `session:` label on that tracker's repository, the release comment is posted to it, `row-claim decline` carries `--tracker=<key>`, and the tree is read and the launch worktree made in the host's clone of it. Before, the order for `agent-org#476` read home #476, found no `session:` label and was refused as stale on every tick. A tracker that cannot be read is `null` (retried next tick), never "no longer held", and a key the project does not declare or a clone the host does not give is refused before anything is read or written. The kept-tree ledger is keyed by the home tracker's row number, so a keyed release neither writes nor deletes under it. The withholding #747 put in (`RELEASE_WAITS_ON`) is removed, so a second tracker's stalled claim is nudged, then released.

## 0.155.2

### Patch Changes

- 8e10cb4: A `hold:<session>` on a pull request no longer outlives its holder unseen (a11ign/a11ign#4970). The gate's tick reads each held pull request's holder: idle 30 minutes with no declared state, or no workspace carries its label, wakes it ONCE, naming the pull request and the hold and giving the three ways out (release it, declare the wait as a `worker:state` field, or re-take it `--until`). If the holder is still idle or gone 30 minutes after that, `orchestrator` (or `ceo`, when `orchestrator` is the holder) is ordered once to decide: release with the reason written on the pull request, or take the work over. No code removes a hold label; the orders only say how. A `blocked` declaration, a `waiting-ci`/`waiting-review` naming this pull request (`waiting-review` not once it is approved) and a working holder are left alone; `done` and a declaration older than the hold are not an excuse. A listing that is not the whole org is silence and the memory is kept. The new cause `hold-holder-idle` is declared (ACTION, `sonnet`/`medium`) and classified FINISH; its memory is `hold-holders.json` beside the stall memory. The daily #928 reading of approved-and-unqueued pull requests (item 4 of the row) is not part of this change.

## 0.155.1

### Patch Changes

- 200bbf6: `pr:open create` opens every pull request ready and armed unless `--draft` is passed (a11ign/a11ign#4968). The wrapper never added `--draft`; the product-PR draft was a convention, and the `armAfterCreate` comment and three tests now say and pin it.

## 0.155.0

### Minor Changes

- fb77559: The stalled-claim pass now evaluates EVERY declared tracker's claimed rows, not only the home tracker's (a11ign/agent-org#747). It read the home tracker's `in-progress` rows alone, so no holder of an `a11ign/agent-org` row was ever nudged: the other trackers' rows reach it with the same readings, the same memory file and the same orders the home rows get. Their nudge memory is kept under `<key>#<row>` (`agent-org#476`, so the home tracker's `476` is another entry), and their order subjects and delivery keys are namespaced the same way (`row-agent-org#476`), with the prompt saying which repository its number is of. A tracker whose rows or claimed-row comments could not be read is said as unread on the tick's log and its memory is kept; it is never read as "no claim". A second tracker's RELEASE is withheld and said so, because `wake.ts`'s `stillHolds` and `row-claim decline` read the home repository's row and would refuse it as stale on every tick until a11ign/agent-org#834 lands; the holder is nudged and the claim stands. The idle-holder interval is unchanged: 10 minutes (`STOPPED_CLAIMANT_MINUTES`) for a stopped holder with no pull request, and 120 minutes (`STALL_INTERVAL_MS`) for the no-progress clock of a working one.

### Patch Changes

- a1880a0: A `--ready` row whose `## Region` names a directory its repository does not have is refused at filing (a11ign/agent-org#855). Each path in the Region is checked against `origin/main` of the repository the entry builds in, so a row that names `packages/guards/...` in a repository with no `packages/` stops at filing and names the repository that does have it. A keyed path (`nvda-worker:packages/...`) is checked against that key's own clone. A single new top-level file is not checked. An entry whose clone is not declared on this host, or is not on this host's disk, is not checked.
- fc5cbbf: A spawn whose engineer brief is not at its absolute path in the home project is refused, `no spawn: the engineer brief is not at <path>`, after the memory and claim prechecks and before the claim (a11ign/agent-org#869, `ceo`'s addition 2 on #850): no row is claimed and no pane is opened, so a pane is never started to be told to read a file that is not there and sit idle on it.
- 00da0e7: An Acceptance that `cd`s into the clone of the repository the row is built in is refused at filing, as #4322 refuses the primary checkout (a11ign/agent-org#852). A row filed into a second tracker (agent-org's own, which `row-file` files org rows by) lands its pull request in that repository, and its Acceptance runs in that clone's primary checkout, which carries the change only after the merge. `builtInCheckoutOf` (`src/built-in-checkout.ts`) takes the tracker `rowTracker` picks off the Region and reads its clone from the host's `clones.<key>`; `primaryCheckoutCdReason` refuses a `cd` into that clone and names it. The home tracker has no such clone, and a host that names none or cannot be read is `cannot tell`, so the check is skipped rather than passed. A `Hand-run:` body is exempt as before.
- 0495a01: A worktree `row-claim claim --branch --worktree` makes is provisioned from the repository's committed pnpm lockfile (a11ign/agent-org#871, replaces #851; a11ign#4957 cause 2): when the new tree has a `pnpm-lock.yaml` and no `node_modules`, the claim, once recorded, runs `pnpm install --frozen-lockfile --ignore-scripts` in it, probes it (`node_modules/.bin/rstest` exists and a trivial `node --test` file runs), and its line ends `/ installed`, `/ install failed: <first error line>` or `/ not ready: <what failed>`. A failed install does not fail the claim; a repository with no lockfile, a tree that already has its modules and an adopted tree are claimed as before. The repository now commits `pnpm-lock.yaml`; `ci.yml` still installs by name (a follow-up joins the two).
- b131f70: A pull request that says a consumer's declaration must carry a value cannot close a row while it does not (agent-org#873, class `closed-on-merge-not-outcome`, a11ign/a11ign#4953). agent-org#782 added `routing.question`, wrote "not in this change" for a11ign's declaration in its acceptance file and closed a11ign/a11ign#4904 on merge; a11ign routed by `traits` for seven hours. The acceptance file now carries one structured line per option, `Consumer-declaration: <owner/repo>:<path> <key>=<value>` (`consumer-declaration.ts`, a leaf: it returns the declarations and the errors, and a malformed line is an error that names the line). `closes-mismatch-check.ts` has a fourth direction: for a pull request with such a line and a `Closes` that names a row, it reads each named file ONCE from the consumer's default branch and refuses while a key is not the value there, naming the file, the key, what it holds (or absent) and the two ways out (`Closes: none -- <reason>`, or land the consumer's declaration first); a file that cannot be read is a refusal naming that. The gh-call baseline of `closes-mismatch-check.ts` rises 2 -> 3 by `ceo` ruling (agent-org#838, option 1). CI wiring is agent-org#863; the detector for an option written with no such line, and the class's `guard`, are not set by this change.
- 5387502: The release runs again: `@changesets/cli` is a declared dev dependency, so the lockfile install has the `changeset` the release workflow runs (#885).
- 586d0d7: The trace-freshness check is tested against healthy schedules (a11ign/agent-org#837). `src/trace/freshness-healthy-schedules.test.ts` generates 200 seeded transcript schedules of bursts, quiets, finished sessions and lost state files, drives each one through the real `ingestTranscripts`, and asserts that a session which is working is never read STALE at any tick after the ingest. The two shapes that were false alarms in production are in the generator: a finished session that keeps rewriting its bookkeeping (#704), and a state file lost in the middle of a run that rebuilds the store and ends it with an old Codex rollout (#709). A POSITIVE CONTROL asserts that a session whose ingest is stopped for fifteen minutes still reads STALE, so the test cannot pass by never saying stale. The hold-back shapes (#836, and the 6-to-10-minute gap of agent-org#842) were excluded here until the #836 fix merged; with it, no healthy schedule reads stale and the exclusions are gone. No behaviour changes: `freshness.ts` is untouched.

## 0.154.11

### Patch Changes

- fa49ee5: The stuck-claim report reads a keyed row's own worktree. `claimRefusalOf` looked at `wt-<number>` for every row, but a row of a keyed repository is claimed into `wt-<key>-<number>` (`wt-agent-org-724`), so its existing tree was never seen, the streak never started and `product-manager` was never told (agent-org#724: 69 `UNDELIVERED` lines in 3 hours, no `ready-row-unclaimable`). The name now follows `claimNames`, and a test pins the two and the refusal's words together. agent-org#819.

## 0.154.10

### Patch Changes

- 0a6f016: A pane the gate spawns starts with `AGENT_ORG_HOST` set to the declaration the gate itself resolved (a11ign/agent-org#850), so `pr:open`, `worker:state` and the tests no longer refuse in a worktree of a repository that holds no `.agent-org/project.json` of its own; a caller's `override` still wins, and a spawn whose environment names a declaration that is not a file is refused naming it, before the claim. The role brief a spawned seat is sent to read is named by its absolute path in the home project, never relative to the worktree, for the engineer and for the orchestrator alike.

## 0.154.9

### Patch Changes

- 986d606: A pull request of agent-org is now run through `closes-mismatch-check` in agent-org's own CI (a11ign/agent-org#863). The check ran only in a11ign/a11ign's `ci.yml`, whose repository argument defaults to a11ign/a11ign, so no agent-org pull request had ever been compared with what GitHub will close for it; a11ign/a11ign#4904 and #4906 were both agent-org pull requests (#782, #770), and the refusal agent-org#838 builds could not have reached them. The step is in `suite`, run from the project the job already lays the tool into (the tool resolves the project's declaration at import and refuses from a bare checkout), with the pull request's number and `github.repository` as its arguments, on `pull_request` only. `gate` needs `suite`, so a refusal, or a lookup the check could not make (exit 2), blocks the merge; `gate`'s needs are unchanged.

## 0.154.8

### Patch Changes

- a970f6b: A merged pull request whose body declares `Closes: none -- <reason>`, where the reason names the row its own branch was built for (`#N` or `owner/repo#N`), now closes that row as built and files its verify row, in the close-out that runs on a merge and in the sweep. Before, GitHub resolved no closing reference, the row stayed open and claimed, and what the reason said was still to do was in no row (a11ign/agent-org#475 and #560). The verify row carries the Done-when items the reason cites (`Done-when 2`), or the reason itself when it cites none; it is blocked by nothing, since its build closes with the act that files it, and it carries `Not-before:` only when an item names a time. The claim is released with the close, a row nobody holds (open, no claim) is left alone and said so, and a row that cannot be read is named and fails the pass instead of being counted closed. A `Closes: none` that names no row of its own (docs and tests) is untouched, GitHub's own answer and a body's `Closes #N` lines outrank it, and the same merge seen twice files one verify row. a11ign/agent-org#750.

## 0.154.7

### Patch Changes

- 67f39ed: The trace-freshness check no longer reads a store as stale when a session speaks again after a quiet. The ingest holds back every message written in the last five minutes, so a session that went quiet and then spoke had messages newer than the store's newest turn that no turn could yet exist for, and the check raised a `metrics-outage` incident on a healthy store (a11ign/agent-org#836, the third false positive of #498). A session now counts as working only when it wrote a message inside the window AND that message is past the hold-back, the one the ingest is owed a turn for (`newestMessageAt` takes the newest message at or before `now - QUIET_MS`). `freshnessLine` says so. A store is still stale when it is more than ten minutes old while such a message exists, and `STALE_AFTER_MS` is unchanged.

## 0.154.6

### Patch Changes

- be846fc: `ROLE_LOGIN.ceo` names the leads' App login as well as `a11ign-ai-leads` (a11ign/agent-org#816, after #811/#815): `a11ign-managers[bot]` (what `pr-open`'s viewer read and REST print) and `a11ign-managers` (a GraphQL `Bot` author, what `arm-pr` and `auto-arm-sweep` read), so a leads session's PR into `.github/workflows/` is refused at all three doors. `APP_ROLE_LANE_OWNER` accounts for every `github-apps` role, so a new App role cannot go unlisted. `managers` is one App for `ceo`, `product-manager` and `orchestrator`: its login cannot tell them apart.
- fc89dc8: The retro's DORA read no longer reads a repository's lead time, change failure rate and time to restore as `unknown` because the tag reads spent its time budget. A tag repository's release commits are now read from the clone `host.json` declares, in one `git for-each-ref` for every tag, instead of one `gh api .../commits/<tag>` call per release (409 calls and 218 s for `a11ign/agent-org`, which left the merged pull request list 17 s of its 240 s); only a tag the clone does not hold, even after the one fetch of its tags, is asked of GitHub. And an `unknown` that a limit caused now says which limit: `timed out after 90 s` for a call that ran its own, `timed out after N s, all that was left of this repository's read budget` for one given only the rest of the budget, and `was not started: this repository's read budget is spent` for one never begun, where all three read `hit its time limit`.

## 0.154.5

### Patch Changes

- 8b8f0ad: The blocking-impact readout of a holder shelving 1 to 4 rows is no longer offered to `orchestrator` as a repeating log line (agent-org#818). `blocking-impact.ts` prints `blocking-impact: <holder> shelves N rows [behind …]: #N …` every tick for every holder; below `BLOCKING_MIN_ROWS` (5) that count is a readout of a count that already has its own threshold and owner, and a ready row held behind an open pull request in review repeated it for an hour (59 ticks measured on 2026-10-11). One entry in `repeating-lines.allowlist.json` allows the unkeyed, keyed and `behind` forms. The episode form (`(episode open)`, the incident at 5 rows for 30 minutes), a line with no row list and the unattributed line are still offered.
- 5b45022: The board-truth audit's duplicate question no longer pairs a pipeline verify row with the build it verifies. A row whose body names the other in a `Verifies: #n` line or a `<!-- verify-row: build #n -->` marker, in either direction, is not its near-duplicate, so `board-disagrees-with-reality` stops re-tripping on each `Verify <build title>` row the pipeline files when a build closes (a11ign#4901 against #4488). Two unrelated rows with similar titles still pair. agent-org#765.

## 0.154.4

### Patch Changes

- 0ce08c0: `gh api user` under a role that authenticates as a GitHub App is answered from the declaration instead of reaching GitHub, which refuses an installation token `GET /user` with a 403 (a11ign/agent-org#791). `host.json`'s `github.identity.<role>` takes an optional `slug` (the app's name in `github.com/apps/<slug>`, without `[bot]`; refused by field name when it is not one, or when it sits on a `user-accounts` role), `AppIdentity` carries it, and the rendered `app_declared()` sets `app_slug`. `host/gh` prints `{"login":"<slug>[bot]"}` for `api user` and `<slug>[bot]` for `api user --jq .login` (`-q`, `--jq=`, `-q.login`, `-q=`; `user` or `/user`) when the call goes out under the role's App, and records the ledger line as `app:<role>` with resource `declared` (no pool spent). A role with an App and no `slug`, any other `api user` form, an explicit `GH_TOKEN`, a role with no App and a mint that failed are sent through as before. `pr:open`'s review-only-lane check, the review door's `gh api user --jq .login` and the weekly post's login read the App's login instead of failing.

## 0.154.3

### Patch Changes

- fdde1c0: A spawned seat can be briefed with a named role brief, the engineer's by default (a11ign/agent-org#828, Phase 1b of a11ign/a11ign#4505, capability only). `addressed` takes an optional `briefRole` on its `spawned` branch, and `src/spawn-role-brief.ts` holds the list (`SPAWN_BRIEF_ROLES`: `engineer`, `orchestrator`) and `briefRoleSentence(role)`, which refuses any other name and any role whose brief file is absent, naming it. The engineer's sentence moved there unchanged, byte for byte. Nothing passes the option yet: no lane is routed, `SPAWN_CAUSES` and `spawnableRole` are untouched, so no behaviour changes.

## 0.154.2

### Patch Changes

- dbd53db: A pull request that adds a non-test file calling `gh` outside `src/ticket-port/`, or adds call sites to a file that already does, now fails `src/packaging/gh-call-ratchet.test.ts` (agent-org#826, Phase 0b of a11ign/a11ign#4505, the detector ADR 0046's ruling owes after #484). `docs/gh-call-baseline.json` holds, for each of the 95 files outside the port that call `gh` today, the most `spawns` and `calls` it may have (136 and 389 in all, read from `docs/gh-call-inventory.json` at `1a682ec2`). The test reads a fresh inventory through `buildInventory` and `judgedRoot`, so it has no second scanner, and names the file and both numbers; a count below its entry, or a file that is gone, does not fail, so the baseline is only ever edited to lower it. New GitHub-specific code goes through the ticket port or the code-host port.

## 0.154.1

### Patch Changes

- 8e5d244: The worktree prune's salvage ref is named per tree, not per directory basename. Two dirty trees that shared a directory name (`…/a/tree` and `…/b/tree`) pinned to the same `refs/salvage/<name>-<epoch>`, so the second `update-ref` refused with `reference already exists` and its work was kept but not salvaged. The name now carries 8 hex digits of the tree's absolute path: `<basename>-<hash>-<epoch>` (and `…-head-<epoch>` for a detached HEAD). A failed `git stash create` or `update-ref` now names git's stderr in the "could not be pinned" line (first 200 characters), not only the command that failed. a11ign/agent-org#807.

## 0.154.0

### Minor Changes

- 7633530: The `gh` call ledger can name who spent the pool, per hour (a11ign/a11ign#4148 residual, a11ign/agent-org#741). `host/gh` took the ledger's caller from the calling process's command line cut to 160 characters BEFORE the `--import .../crash-exit.ts` preload every unit starts under, which alone is about 100 of them, so the script's name never reached the reader (19% of one afternoon's list calls read `work-g`/`work-t`, 9% a bare `node`); it now takes the preload out first. The `<ledger>.hourly` rollup gains a seventh field, the caller's script, so a per-caller reading survives the 2 MiB trim: `gh-ledger.ts <ledger> --per-hour --top <n>` prints each hour's top callers beside its total. A six-field rollup line (from before this) is read as it always was, kept six fields by the next trim, and named `(caller not recorded)`, never given a guess. After install (`host:install`) the wrapper on the host is the new one; `host:check` reports DIVERGED until then.

## 0.153.0

### Minor Changes

- c313467: `node src/route-guard.ts` reads the engineer starts by route over a trailing window (`--since=7d`): each route's share of the starts the provider decided, with the fallback, refused and override starts counted apart so the parts sum to the starts read, and, beside it, the first-pass merge rate of Haiku/high, Sonnet/medium and Sonnet/high over the rows the provider routed (a pull request merged with no `CHANGES_REQUESTED` review, joined to the decision log by the row id; a tier under `MIN_RATE_ROWS` merged rows is "not readable" and shows no rate). `--record` files ONE failure-ledger incident per lower tier more than 5 points under Sonnet/high's, naming the tier and the constants in `engineer-route.ts` to change; it never edits them, and a second day's reading files none, because the ledger already holds that (class, ref) pair. `--post` tells the day's reading once as an announcement (nothing asked), through the messenger or the epic comment, and nothing without a declared provider. Another tracker's rows (`row-agent-org-<n>`, a11ign/agent-org#756) are counted in the starts and said so, and are not joined to a first-pass result: each tier's line says how many it left unread. A first-pass read that failed prints `NOT READ`, files nothing and exits 2 (a11ign/agent-org#724, #4875 item 4).

## 0.152.3

### Patch Changes

- 576f132: `host:check`'s `SESSION ON AN UNDECLARED MODEL` no longer calls an engineer the router started on Haiku drift. The worker the gate starts on a profile the router chose (`haiku/high`, via the provider or the fallback) carries no `tier:haiku` label, and a keyed worker (`worker-<key>-<n>`) never reached the row-label read at all, so both were judged against the org's Sonnet and woke `orchestrator` with `cause:host-units-stale` (`worker-agent-org-791`, 2026-10-10 and 2026-10-11; `worker-4918`, 2026-10-11), with a remedy (`/model <alias>`) that would have undone the routing. An engineer instance (`worker-<n>`, or `worker-<key>-<n>` for a key the project's tracker declaration names) is now expected on the org's models or Haiku; a worker on any other model, a `tier:haiku` row's worker on Sonnet, and every standing seat on Haiku (`orchestrator`, `ceo`, `product-manager`, which are still the resumed-session drift) are findings as before. A keyed worker's row is another tracker's, so its tier label is not read from the first tracker's issue of that number. a11ign/agent-org#795.

## 0.152.2

### Patch Changes

- b8f87b5: wakes:per-row measures an agent-org row (agent-org#804). The org records a `worker-<key>-<n>` instance's row as the bare number, which read as the project's own tracker's row, so no claimant was found and 83 of 176 rows read UNMEASURED; `keyInstanceRows` keys those numbers to the instance's own tracker. The summary line now reads `measured M of N, UNMEASURED K = P%`, and a reading over 10% UNMEASURED prints `PARTIAL` beside the mean.

## 0.152.1

### Patch Changes

- 2c80fca: The gate and the `gh` wrapper spend fewer GitHub calls per tick. (1) `readWithFirstWaveTogether` makes `issue list --label ready|backlog|needs:chairman` from the one 500-row open list when that list came back complete (fewer than 500 rows) and carries the fields the label read asked for, so a tracker's three or four `issue list` calls become one; a full page falls back to the per-label reads, so a row beyond the cut is still found. (2) `host/gh` revalidates a plain `gh api <path>` GET past its 20 s entry with `If-None-Match` (the tag held WITHOUT its `W/` prefix, which GitHub otherwise answers 200) and replays the stored body on a 304 with exit 0 and an empty stderr; the ledger records it as `etag`, which spends no point. A call the wrapper cannot cut a header block off byte for byte (`--paginate`, `-H`, `-f`, `--template`, a write, `graphql`) is left exactly as it was. The installed wrapper reads DIVERGED until `host:install` runs. a11ign/a11ign#4899.

## 0.152.0

### Minor Changes

- e3bf47d: A wake event in the trace store says what the wake did. `outcome` is `wrote`, `no-op` or `escalated`, or `null` when the store cannot tell, and `runId` is the session that ran it (agent-org#487, Move 0 of a11ign/a11ign#4505). `wrote` is a `gh issue|pr` write verb in the session's own window (the ledger, or the turn's command text), a file edit or a `git commit|push`; `escalated` is a `prompt:session` to another session with no write; `no-op` is neither, and is only said where nothing could have been hidden: a window whose ledger hour the store is not short of, whose turns' `gh` commands the ledger also holds, with no call whose verb the ledger does not keep (`gh api ...`) and no send of an unnamed sender. A wake that wrote and escalated is `wrote`. A window the store cannot read is `null`, never `no-op`. Outcomes are written in one batch once the oldest settle-able wake is three hours old, because a supersede rewrites the whole store.
  
  `trace -- --wake-outcomes [--since <ISO>] [--until <ISO>] [--store <path>] [--json 1]` prints the split per cause over a window, with `null` on its own line and the wakes not yet settled counted inside it.
  
  Every turn now carries `repoWrite` (whether it edited a file or ran `git commit|push`) and `ghCommands` (how many `gh` commands its text named). The ingest state is version 6, so the next `--ingest` is a cold start that reads each transcript again and supersedes the stored turns with them; until it has, a wake whose turns lack them is `null`, which is why a `no-op` is not said of one.

### Patch Changes

- dd636e3: The three GitHub Apps (`a11ign-scheduler`, `a11ign-workers`, `a11ign-managers`) are named among the org's own logins, in the three spellings GitHub gives an App's author (`<slug>[bot]` in REST, `<slug>` for a GraphQL `Bot`, `app/<slug>` in `gh pr list`) (a11ign/agent-org#797). Before, `classifyLogin` read an App's commit or pull request as a person's, so it counted as a hand fix in the ledger, and `readFixRow` reported a row an App had commented on as having no org comment. The ledger and the fix-row reader now share one list, `ORG_LOGINS` in `src/messaging/sources/readers.ts`, which `hand-fix-ledger.ts` imports and no longer restates, so a login added there is read by both.

## 0.151.4

### Patch Changes

- d6b3082: The `gh` wrapper names a GitHub App role only for a config that is the role's own: an explicit `GH_CONFIG_DIR` that is neither the workers' nor the leads' directory (the reviewer's `a11ign-bot`, a unit's own) gets no app token and goes out as that config's account. It used to read as `workers`, so a reviewer acted as the App that authored the pull request and GitHub refused its approval (nine pull requests stuck at `REVIEW_REQUIRED`, a11ign/agent-org#817). `AGENT_ORG_GH_ROLE` still wins, and an unset `GH_CONFIG_DIR` or the workers' or leads' directory routes as before.

## 0.151.3

### Patch Changes

- 1a35e4c: `pr:open` no longer refuses every worker's pull request into a review-only lane (`.github/workflows/`). It asked `gh api user` who is opening the PR, and since the workers moved to a GitHub App that answers an installation token `HTTP 403 Resource not accessible by integration`, which `pr:open` read as "could not say who is opening it". `loginThrough` now falls back to the GraphQL `viewer { login }`, which answers for an installation token (`<slug>[bot]`); a user token still pays one call, and an identity neither read answers still refuses, so the owner check is unchanged. a11ign/agent-org#811, follow-up of #4910.

## 0.151.2

### Patch Changes

- dde4acb: org-health's `copies-drifted` reads a copy whose original moved into an installed package (agent-org#809). The two tick copies `local-import-closure` and `worktree-resolution` are headed `COPIED FROM @a11ign/toolchain/lib/<stem>` and `COMPARED IN src/packaging/bootstrap-copies-match-toolchain.test.ts`; `readDeclaredCopies` reads the original through the installed package's own `exports` map, and the pair is compared (clear) only when that test is readable and still probes the stem. A package that is not installed, a module it no longer exports, a header naming no comparing test and a test that no longer probes the stem each read `unknown`, so the signal stops repeating `UNKNOWN` every tick without reading a missing original as clear.

## 0.151.1

### Patch Changes

- 10dd010: A reviewer tree laid before the tool checkout was pruned can be installed into (a11ign/agent-org#808). `update-tool` re-installs the clone `--prod` (#714), so the links a tree laid to the clone's devDependencies (`@rstest`, `@types`, `tsx`, ...) dangle, and `pnpm install` died `ENOENT ... mkdir '<tree>/node_modules/@rstest'` through one; the order was `UNDELIVERED` on every tick (reviewer-agent-org-782, 30+ ticks). `installIntoTree` now removes the tree's top-level `node_modules` links that do not resolve (`lstat` says link, `existsSync` says no) before it installs, and only those: a link that resolves and anything that is not a link are kept.

## 0.151.0

### Minor Changes

- 7aa4079: The engineer route can be ONE choice put to Jev instead of four questions composed by hand thresholds (a11ign/a11ign#4904). A project declaration's optional `routing` block (`question: "choice" | "traits"`, `routes`, `guidance`, `cheaperMinP`, `dearerMinP`) selects it; an absent block is today's `traits` rule, byte for byte, and the block is validated at load (an unknown route, a fallback route left out, an unknown key or a threshold outside (0, 1] is refused naming the field). In `choice` mode the provider's pick is taken when cheaper than the fallback at P >= 0.5 or dearer at P >= 0.7; an off-list answer, a pick under its threshold, no distribution or a failed call is the deterministic fallback, and the four questions are still asked and logged. `tier:<model>-<effort>` labels override the provider for any configured route, and a row nothing may lower is never lowered by one. The outcome line gains `[pick …; ran …; because …; P …; <n>ms]`, which `pickedOf` reads back.

## 0.150.2

### Patch Changes

- 5cd32ee: `api-pool-low`'s Spender sentence names an App's calls. A pool whose login is `<slug>[bot]` was filtered against the ledger by that login, but `host/gh` writes an App's calls under `app:<role>`, so every App pool read "no graphql point is recorded" while the ledger held thousands (2,320 for `a11ign-scheduler[bot]` in the hour of 2026-10-10T23:12Z). `ledgerAccountOf` now matches the login to the declared `github-apps` role whose name the slug ends in (the declaration holds no slug), and a `[bot]` login no declared role owns reads `UNREADABLE`. `ledgerSpender` read ONE file, `$GH_CONFIG_DIR/gh-calls.tsv`; it now reads the workers', leads' and reviewer's ledgers too (`ledgerPathsOf`), each distinct file once, and says "no graphql point is recorded" only when every one of them was read. a11ign/a11ign#4916, follow-up of #4148.

## 0.150.1

### Patch Changes

- 8c3feec: A merged `github.identity` switch takes effect on the next tick, and a declared app role that never calls as its app is an incident (agent-org#790, parent a11ign/a11ign#4900). The tick's `host-units.ts --json` read now re-renders `~/.local/bin/gh` alone when the wrapper's identity block (`APP_ROLES` and `app_declared()`) is not the one `host.json` declares, through the same atomic write `host:install` uses: no unit file, no other owned file and no service is touched, and a wrapper that already matches is not written. The new `app-role-silent.ts` returns the roles declared `github-apps` that made calls in the last 10 minutes and none as `app:<role>`; the tick files each once per episode as an `app-role-silent` line in the failure ledger. A role that made no call, and a ledger that cannot be read, are not incidents.

## 0.150.0

### Minor Changes

- 788181d: A GitHub rate limit no longer stops a session (a11ign/a11ign#4898). `host/gh` recognises a primary or secondary rate-limit refusal of a WRITE, keeps the call whole (arguments, working directory, stdin, any `--body-file`) under `<GH_CONFIG_DIR>/refused-queue`, and exits **75**, which means *held, not failed*: the session is told when the call will be made and carries on. `pr-open` reports a held `pr create` as `QUEUED, NOT FAILED` with exit 75 and attaches the arm and the session label to the entry, so they are made after the create does. The gate's tick (`ghQueueTick`) makes each call after its reset, backing off when refused again, and keeps a call that fails for any other reason, or is over six hours old, under `failed/` with the reason. Reads are never queued. `A11Y_GH_QUEUE=off` restores the old behaviour.
  
  The same tick reads each identity's gh call ledger and, when a pool has spent 70% of its hour before it resets, writes one `incident` ledger line naming the top callers (once an hour per pool). **A project that installs the wrapper must run `host:install` again;** until it does, `host:check` reports the installed `gh` as DIVERGED.

## 0.149.2

### Patch Changes

- 41d02e5: A pane that shows a menu or dialog waiting for a choice is an incident on the next tick, raised to the seat that owns the session (a11ign/agent-org#463, epic a11ign/a11ign#4437, class `tool-drift-interactive-prompt`). The tick now reads every live session's pane (the read it already makes for stalls, `herdr --session org agent read <label> --source recent --lines 40`) in a `paneDialogs` phase after the tear-downs, and `src/pane-dialog.ts` says whether the text ends in a live menu: at least two options numbered 1..n or a selector-marked list, with a selector or a key hint (`Press enter to confirm`, `esc to go back`) and a question above it. An idle prompt, a numbered list in ordinary output, a code block, a working pane (`esc to interrupt` is not a hint) and a dialog already scrolled past are not dialogs. The first tick that sees one orders the owner (`reviewer-<n>` and `worker-<n>` to the `product-manager`, a standing seat to itself) with the question, the choices and the pane, once per dialog text and again only when the text changes. The order's first line is `Class: tool-drift-interactive-prompt`, so the failure ledger records it under that kind and a second dialog is a counted repeat. An order that was not accepted is not remembered and is tried again next tick. The memory is `pane-dialog-raised.json` in the host's state directory.
- a2ddafa: `ci-failure-class` now reads a coloured Actions job log (a11ign#4627, found by a11ign#4880). `gh api .../actions/jobs/<id>/logs` exits 1 on the colour codes an Actions log carries, so the read threw, the wake fell back to the order as the gate wrote it, and no class was ever asked or recorded. The log read passes `--allow-escape-sequences` and the escape bytes are stripped before the error lines and the rate-limit and runner-lost facts are matched, so a coloured `##[error]` still matches.
- a0b8f59: `row-file` files a row whose Region entries all carry the key of a declared code repository other than the tool's (`control:ansible/...`, the lab) in the home tracker, not the org tracker. Those repositories are `adopterFacing: false`, so `rowKind` reads such a row `org` for the product share and still does, but the work is not the tool's and its pull request opens in that repository: a11ign/agent-org#771 and #772 were filed in a11ign/agent-org for a `control:` Region and refiled by hand with `--tracker=`. A Region naming the tool's own key, an empty Region, a bare path, an undeclared key or a mix still files in the org tracker, and `--tracker=` still overrides. a11ign/agent-org#773.

## 0.149.1

### Patch Changes

- ee04772: `update-tool` installs the `dependencies` a release adds BEFORE it moves the host's agent-org checkout. It used to install nothing, so a release that adds a runtime dependency (agent-org#522 makes `@a11ign/toolchain` a `dependency` at `^0.7.0` and imports it from 163 files, while the host's checkout holds 0.1.2 with no `lib/`) moved the checkout onto a `node_modules` that lacked it and every program of the tick, the gate and the launcher failed on its first import: the tick crash of 2026-10-09 (a11ign/a11ign#4392) again, with the one session that mends it asleep. The move now reads the `dependencies` of `package.json` at the release tag, compares them with what `node_modules` holds (an exact version, `^`, `~` or `*` is judged by version; any other range by absence, or by having changed from the checkout's own), and when they differ installs them with `pnpm install --prod --no-frozen-lockfile --ignore-scripts --ignore-workspace` in a fresh worktree beside the checkout, so the live `node_modules` is never half-written under a running tick and no clean install deletes it. Only after that succeeds is the finished `node_modules` renamed into the checkout and the checkout advanced; the long-running units are restarted for it. A failing install HOLDS the move (the checkout and `node_modules` stay where they were, the half-made tree is removed) and `host:check` reports `host-install-pending` on `package.json` naming the command and what is missing. The check runs on every run, so a checkout an older mover already advanced onto a release it lacks the dependencies of is mended by the next one. A release whose `dependencies` are unchanged advances with no install, as before. a11ign/agent-org#714.

## 0.149.0

### Minor Changes

- ff27f82: `pr:open` opens a pull request in the repository the row's Region names when that is not the tree's own. It read `refs/remotes/origin/<head>` in the tree it ran from, which is not the other repository's remote, so a branch pushed to a11ign/agent-org for an a11ign row was refused as "unreadable -- push the branch first" whatever was pushed (a11ign#4889: the row stalled with finished work and `ceo` opened the draft by hand). It now reads the branch from that repository (`gh api repos/<repo>/branches/<branch>`), compares it with the local commit the Acceptance runs on, and sends the create, the arm and the session label to that repository. A repository that holds no such branch, holds another commit, or cannot be read refuses, naming the repository and the branch; a Region of the tree's own repository, or one spread over several, is read as before. agent-org#753.

### Patch Changes

- 044a45b: An engineer start for another tracker's row (`worker-agent-org-<n>`) now reaches the model router (a11ign/a11ign#4627, a11ign/agent-org#756). `routesForStarts` kept only orders for which `rowOfOrder` is non-null, and that is `null` for a keyed row, so 32 of 75 engineer starts in 13:00Z to 19:50Z took the ordinary `sonnet/high` profile and left no `model-routing` line. A keyed order is now read from its own tracker (`readRowForTier` takes the key and resolves the repository from the declaration), routed, filed under `agent-org#<n>` (the first tracker's rows stay under the bare number) and logged as `row-agent-org-<n>`, so it cannot collide with a11ign's `row-<n>`. `tierOfRow` looks the route up by the same key. A keyed row that cannot be read or routed is absent and takes the ordinary profile, as before; a keyed row with no route is still not read for the first tracker's `tier:haiku` label.

## 0.148.3

### Patch Changes

- 5fabc88: A compaction's summary call is in the trace store where its usage is readable, and is `unmeasured` (never 0) where it is not. The transcript holds no usage for the call (0 of 1,351 compactions: the summary is a `user` record and `compact_boundary` carries `preTokens`, `postTokens` and `durationMs` only); the exporter's `api_request` with `query_source: "compact"` does. The receiver now keeps `query_source`, and the ingest joins a compaction to the request of its own session within 60 s of its summary record, storing `tokens`, `model` and a `costUsd` priced by `costOf` (null for an unpriced model) on the SAME event, so no event and no turn is added. A compaction no request reaches carries `costUsd: null` and `unmeasured: "no-usage-record"`; the aggregate's compaction line counts those apart as a floor with an ESTIMATED line, and `DEFINITIONS` says the spend is unmeasured and by how much a day it is estimated. A request that arrives after the transcript was read corrects the stored compaction on a later ingest. a11ign/agent-org#478.

## 0.148.2

### Patch Changes

- 28efac4: A row whose Acceptance runs `rstest run` against agent-org without `--config scripts/rstest/rstest.config.ts` is refused at filing (a11ign/agent-org#775). The `node:test` shim lives only in that config, so the bare form prints "No test suites found" for every test file there and the row can never pass; three rows carried it inside an hour (a11ign#4900, #4902, #4904) and a worker cannot amend a row under its own claim. `bareRstestRunReason(body, tool)` sits beside `wholeSuiteAcceptanceReason` and names the missing flag and the corrected command. It reads a command as agent-org's from a `cd` before the `rstest run` (by the directory's name: `~/repos/agent-org`, `/home/agent/repos/agent-org`), and otherwise from the Region's `agent-org:` key; `rstest run` in another repository's directory, `node --test`, and any command that passes `--config`/`-c` are not refused. `row-file` is the only caller, so rows already open are not shelved, and `row-file --promote=` refuses a backlog row that carries the shape, as it does for the whole suite.

## 0.148.1

### Patch Changes

- e67748a: `row-file` now refuses a fourth kind of unfinishable Done-when item, `post-merge-act`: an act that needs the merged result to be true, with no time, seat or row named (a run or `--apply` on the host against the live store, a comment to another row "that the fix is in force", "with the merge commit", an act "after the release" or "once installed"). It names the item and the split (file the build row; the verify row follows it, behind `--blocked-by` on it). An item already `future-time`, `seat-act` or `row-outcome` keeps that kind, an item that says the act is a verify row's or another row's is not flagged, and a row that already follows something (a blocked-by edge, a `Waiting-for:`, `Waits-on-done-when:` or `Verifies:` line) is not refused. A live reading (`live-check`) is still not a refusal and `verify-row` reads the same items it did. agent-org#475 and #560 read `[]` before this and each held a worker after its pull request merged. a11ign/agent-org#751.

## 0.148.0

### Minor Changes

- 44d1909: The tool carries seven of the product's libraries as declared copies, not nineteen: 12 of the 19 `// COPIED FROM` files in `src/lib` are gone and every importer of those takes the same names from `@a11ign/toolchain/lib/<stem>` at the version `package.json` declares (`^0.7.0`; a11ign/a11ign#4425, phase 3, row 5 of 5). Seven stay, for two separate reasons. Six are in the import closure of `work-gate.ts`, `work-tick.ts` and `wake.ts` (`changed-files`, `cli-flags`, `git-env`, `local-import-closure`, `npm-cli-executable`, `worktree-resolution`): that closure runs from the host's installed checkout before any install, and `a11ign/a11ign#2174` requires it to load with no `node_modules` (ruled by ceo on a11ign/agent-org#522; a11ign/agent-org#715 is the parity test for them). The seventh, `walk-scope.ts`, stays because the toolchain's `REPO_ROOT` is its own install directory and not the project (a11ign/a11ign#4718); it imports its two helpers from the toolchain, as the product's own copy does. A project that installs the tool should read what moves with that before taking this release:
  
  - `@a11ign/toolchain` is a `dependency`, not a `devDependency`: the commands, `pr:open` and the rest import it at run time, so an install that leaves it out stops at the first import of one of the twelve. The gate, the tick and `wake` do not: their closure imports nothing from it. Anything that runs the tool from an installed checkout needs `@a11ign/toolchain@^0.7.0` in that install before it takes this version.
  - `agent-org changed-packages`, `ci-changed`, `isolation-gate` and `test-memory-cap` are removed from the command table, because each ran the main guard of a `src/lib` file that is no longer here. The same programs are `@a11ign/toolchain/lib/<name>`; `git grep` over a11ign at `98722a1fe` finds no script, workflow or `package.json` entry that names them. `changed-files` stays: its copy does.
  - `src/lib/tree-wide-guard.ts` stays, as a re-export of the toolchain's, because `agent-org/tree-wide-guard` is a declared export the product resolves (`packages/guards/src/tree-wide-guards.ts`); it goes when the product stops resolving it.
  - The `copies-drifted` org-health signal stays and compares the seven pairs left. It reads `unknown` for two of them (`local-import-closure.ts` and `worktree-resolution.ts`: their originals are no longer at the header's `packages/guards/src/` path), the same line the signal printed for eleven pairs from 2026-10-10T16:14Z; it is shorter, not gone.

## 0.147.0

### Minor Changes

- f6d13b1: The trace store's duplicate ids are counted, and the one command that sums the store exists. `trace duplicates [--store <path>]` prints the ids on more than one line and the extra lines they hold, and exits 1 above zero; `trace -- --ingest` prints the same `duplicate ids: n` line and exits 1 above zero, as it does for an unreadable source. `trace cost --by day|row|cause|session [--since <ISO>] [--store <path>]` sums turns read through `readStore` and repriced from `PRICES` (never the stored `costUsd`, which is a first reading priced on the day of ingest), with a second column that reprices cache reads at $0.20 per million, the rate Claude Code's own cost display reads at. A test refuses a module under `src/` that reads the store file's lines itself. agent-org#476, a11ign/a11ign#4437.

## 0.146.1

### Patch Changes

- badd8de: Haiku/high is chosen on size and containment, not on `mechanical` (a11ign#4902). P(mechanical=yes) had a median of 0.10 on the decision log and never reached 0.65, so the router sent nothing to Haiku. `takesHaiku` now takes a row with P(score <= 2) >= 0.6, or P(score <= 3) >= 0.9 with P(subsystems=yes) <= 0.1 and P(debugging=yes) <= 0.25; a reading not given is not containment. `mechanical` is still logged and decides only an unscored row in a small Region. The Sonnet/medium rule, the debugging hold, the refusals and the no-provider fallback are unchanged.

## 0.146.0

### Minor Changes

- 8698bee: `host.json` gains `github.identity`, settable per role (`scheduler`, `workers`, `managers`) to `user-accounts` (the default, today's behaviour byte for byte) or `github-apps` (an `appId` and an absolute `keyPath`, and an `installationId` when the app has several). For a `github-apps` role `host/gh` puts the app's installation token in `GH_TOKEN`: `src/app-token.ts` signs the app's JWT, trades it for a one-hour installation token and caches it per role, replaced when less than five minutes remain. A failed mint falls back to the role's personal account and records one `incident` ledger line naming the stage (`key`, `installation`, `token`); the role is not retried for a minute. An explicit `GH_TOKEN` still wins, and the ledger names the app (`app:<role>`) rather than the account it did not use. A role not in the three, a `github-apps` role without an app, and a `user-accounts` role naming one are refused by field name. The README gains the option's reference and trade-offs. a11ign/a11ign#4900.

### Patch Changes

- 98264e5: A red main wakes only the order that names it, not every manager order. The wake triage read `mainRed` (the trunk's state, which the tick sets on every order) as a reason to wake WITHOUT asking, so for as long as a main was red none of a manager's orders could be digested (200 of 200 `via: none` orders on 2026-10-10 sat inside one red window). Now only the red main's own order (cause `trunk-red`) and a chairman direction wake before the provider is asked; any other order sent while main is red is asked as usual, is still told `mainRed`, and `names-red-main` is the question that wakes it.

## 0.145.7

### Patch Changes

- ac2efb9: The teardown's `could not read the rows "<session>" holds -- leaving it running` line names WHY, and the keyed read and keyed teardown are pinned. `heldRowsOfSpare` (now exported, with `read` and `gh` seams) records the failing call's own stderr line against the role, and `endFinishedSpares` prints it after the unchanged leading text, so the open-check's grep still matches: `... leaving it running (a11ign/agent-org: GraphQL: API rate limit already exceeded for user ID 328832207.).` The line had no cause because `lookupOtherHeldIssues` swallows the error by design. Measured 2026-10-10 from the tick's journal: 15 sessions, keyed (`worker-agent-org-*`) and unkeyed (`worker-48xx`) alike, logged the line 6 to 18 times per tick through exactly two windows, 20:41 to 20:58 and 21:33 to 21:59 BST, in which `API rate limit already exceeded` was on the workers account's GraphQL pool, and not once between them; a keyed `worker-agent-org-755` was ended clean at 22:07 once the pool was back. The row's premise (the gate cannot read an agent-org engineer's rows) did not hold: #4685 already reads a keyed holder in its own tracker and #4386 already names a keyed owner for a red agent-org pull request (`worker-agent-org-522` was woken for agent-org#713 at 19:51 and 20:05 BST, then escalated by the continuation cap). New tests, each with the mutation that turns it red: the keyed read asks its own tracker, a failed read leaves its cause, the line carries it, a closed keyed row's session is ended, and an unlabelled agent-org PR is owned by the keyed session holding the row it closes. a11ign/a11ign#4893.

## 0.145.6

### Patch Changes

- 5ef5b80: `Closes: none` on the branch a claim record names is refused whichever declared tracker holds the row, and `pr:open` refuses it before anything is sent (agent-org#744, a11ign#4437). `closes-mismatch-check.ts` read the claimed rows of the default tracker alone, so a pull request that was the deliverable of a row of another tracker (the machinery rows of `a11ign/agent-org`) could declare `Closes: none -- <reason>`, merge, and leave the row open with a worker holding its claim: agent-org#475 and #560 and a11ign#4874 were three of the fifteen idle worker panes the chairman counted. `lookupOpenClaimedRows` takes the tracker it reads, `lookupClaimedRowsOfTrackers` reads the one the pull request's repository files into and then every declared tracker, and a tracker that cannot be read is named as "could not tell" and never read as "no claim" (a match in a readable tracker still refuses). `pr:open` runs the same comparison for a `Closes: none` body and refuses with the remedy: declare `Closes <row>` in full form and file what remains as its own row; an unreadable tracker prints `UNCHECKED` and CI asks again.

## 0.145.5

### Patch Changes

- b626281: `src/route-outcome.ts` is the writer of a routed row's outcome (a11ign/a11ign#4627 use 4, agent-org#687): `routeOutcomeOf` names it from a fixed vocabulary (`merged-first-pass`, `not-first-pass`, `escalated`, `closed-without-merge`), taking first pass from `trace/haiku-tier-report.ts`'s own definition, and `recordClosedRow` appends it through `recordRouteOutcome` once per row (two close-outs at the same instant leave one outcome: a per-row lock file held across the check and the append), and only for a row the decision log routed with the `model-routing` use on. Nothing calls `recordClosedRow` yet: the close paths in this package run on a GitHub-hosted runner that cannot read the host's decision log, so the caller is a host-side pass and its own row (a11ign#4759).

## 0.145.4

### Patch Changes

- 77dffed: An idle or done `worker-<n>` pane no longer holds a closed row's claim labels for ever. `holdsClosedRow` held every listed `worker-<n>` in any status ("it is mid-turn on the row it just closed", #3883), but a pane between turns stays listed, and `spareDecision` ends a finished spare only when no OPEN row carries its `session:` label, so the closed row kept the label and the pane and its slot with it (15 worker panes, none working, 10 idle and 5 done, each on a closed row, measured 2026-10-10). A `worker-<n>` now holds a closed row while herdr reports it anywhere but idle or done, and for 10 minutes after the close when it is idle or done; past that the row's `in-progress`, `started` and `session:*` come off and the teardown ends the pane. A missing, unparseable or future `closedAt` still holds, and a standing seat's day is unchanged. The closed-label read also asks every declared tracker, not the home one only, and the strip acts in the repository the row is in; a tracker whose read is refused is named on stderr and the others' rows are still decided (`rows` is `null` only when every read was refused). a11ign/a11ign#4437; a11ign/agent-org#745.

## 0.145.3

### Patch Changes

- 2a17faa: The trace-freshness check no longer reads a store as stale right after a cold start (a11ign/agent-org#709). A `STATE_VERSION` move or a lost state file re-reads every transcript and appends them in directory order, so the end of the store holds the OLDEST turns while its newest turn is minutes old; `newestTurnAt` took the newest turn of the last 1 MB, two days old, and raised a `metrics-outage` incident on a healthy store. It now reads on, a chunk further back at a time, while the newest turn it has found is older than the stale window, until a turn inside the window turns up or the file is exhausted; the 32 MB figure is the largest chunk and no longer a stop. A genuinely stale store still reads stale and a store with no turn still reads `null`. `STALE_AFTER_MS`, the episode rules and the order text are unchanged.

## 0.145.2

### Patch Changes

- da08c98: Wake triage composes on the probability of the four questions that decide, not on five answers each over a flat 0.7 confidence floor (which for a yes/no means p >= 0.85). `compose` in `src/triage-provider.ts` digests iff P(informational) >= 0.65, P(asks the seat) < 0.3, P(names a red main) < 0.2 and P(names a chairman direction) < 0.2, and otherwise wakes; a probability not given wakes, and `repeat` is never a veto. `triageOrder` returns `probabilities`. a11ign/a11ign#4889.

## 0.145.1

### Patch Changes

- b64aa31: The verify row is filed by the path a normal merge takes, and for a live-check item. Before, `close-rows-sweep` (what `trunk.yml` runs on every push to main) never called `fileVerifyRowsFor`, so a build row that closed on its merge never got the `<!-- verify-row: build #N -->` row its live reading was to move to; only a manual dispatch did. `closeOnePr` now files it for the rows it closed and the rows it found closed, off the build rows its one lookup already carries, with the same marker, and a verify row it could not file exits `COULD_NOT_CLOSE` like the dispatch path. A Done-when item that asks for a quoted record on a row, a switch read on, a log line after the merge or a published version is a reading too (`liveCheckItems`); `row-file` does not refuse it, and a seat's act or another row's outcome is still declined. The close line names the verify row it filed, or says plainly that it filed none and which item it did not take. A verify row carries every reading of its build, not the first one. a11ign/agent-org#719.

## 0.145.0

### Minor Changes

- e23537c: `ci-failure-class` and `review-depth` are now asked, not just switched on (a11ign#4888). The wake reads the facts of the first red check on a red-check order (the failing job's log, whether `main` is red at the same time, whether other PRs are red at the same time) and asks `ci-failure-class`; the class and route go in the journal line, and in the order's text when a provider answered. A reviewer start reads the PR's changed paths and the Regions of the rows it closes and asks `review-depth`: `light` runs the reviewer at `low` effort, `full` at `high`, and `.github/workflows/`, auth and security paths are always `full`. With no provider, or when a fact cannot be read, the order and the reviewer are exactly what they were.

## 0.144.6

### Patch Changes

- c79aba9: A row labelled `no-code-left` asks B4 for no file, so a reopened verify-only row is no longer refused on its stale Region (a11ign/agent-org#727, #732). The label (#3541) was read only for a CLAIMED row's reservation (`claimedRegionsOf`); `lookupMyRegionFiles`, the asking side, read the body alone, so a chairman row whose build had merged and whose only item left was a host read was refused against an unrelated open pull request on the files that build edited, and woke `ceo` with `CHAIRMAN ROW REFUSED`. `lookupMyRegionFiles` and `lookupIssueBody` now both ask `--json body,labels`, one argv, so the claim's batched pre-write read still serves them from one `gh issue view` (no new call); `lookupMyRegionFiles` answers `[]`, a real comparable "no files", for a row carrying the label; a failed lookup is still `null`, and the same row without the label still asks for what its Region names.

## 0.144.5

### Patch Changes

- d252eb7: `prune-worktrees --apply` removes a DIRTY worktree once its work is a ref it can read back, instead of leaving it for a person (a11ign/a11ign#4620, from incident #3846). A tree whose tracked files are clean and whose named branch still reads back from `refs/heads/<branch>` as the HEAD it is on is removed like a merged one: the branch survives, so its commits do. A tree with tracked edits is salvaged first: `git stash create` makes a commit of the edits, `refs/salvage/<tree>-<epoch>` is pointed at it and read back, and only then is the tree removed (a detached HEAD is pinned as `refs/salvage/<tree>-head-<epoch>` first). A salvage that cannot be written or read back leaves the tree DIRTY, with the reason on its report line. Every earlier refusal stands first (an ACTIVE tree, a HELD one, a live run, an untracked file that is not ignored), `--force` is never used, and the 25-removals-per-run limit, `nice` and the 250 ms pause are shared with the merged-tree path. The report names each salvage ref beside its tree, and `refs/salvage/*` is never pruned. The new path is on for `--apply` from the command line and off for a caller of `pruneWorktrees` that does not ask for it.

## 0.144.4

### Patch Changes

- 7c8e705: A `priority:chairman` label that the chairman's login did not add is now recorded in the failure ledger by the gate itself, as class `chairman-label-not-chairman` with the ref `<repo>#<row>:<actor>`. The gate already ignored such a label and woke `ceo` to "record it as one", but nothing wrote the line, so the incident existed only if `ceo` typed it by hand and the class-repeat counter never saw it. The line is written once per row and actor (the tick reads the ledger first and skips a ref it holds, so a tick every few minutes is not many incidents), and a row whose history names no actor, or whose newest labeller's account is gone, is recorded with the actor `unknown` and not skipped. A history the gate could not read at all is still not an incident: the label is not honoured that tick and nothing is recorded, so an outage cannot forge a line. The order to `ceo` keeps its text and says the line is already written, so `ceo` takes the label off if it should not stand and does not type one; where the ledger could not be written the order asks for it by hand, as before. a11ign/agent-org#730, a11ign/a11ign#4885, #4879, epic #4437.

## 0.144.3

### Patch Changes

- 6bbdb26: The router sends a mechanical row to Haiku/high up to complexity score 3, where it stopped at 2 and left Haiku 2 of 57 engineer starts in six hours. `HAIKU_MAX_SCORE` is 3, so the rule reads `P(mechanical = yes) >= 0.65 AND P(score <= 3) >= 0.6`; the `mechanical` gate, the debugging hold and the Sonnet/medium rule are unchanged, and a mechanical row at score 3 now takes the Haiku line before the medium one (the order of the two in `composeRoute` is as it was). The route line names `P(score<=3)` once, since the Haiku and medium limits are now the same level. The chairman's direction on the trial report (Haiku first-pass merge 100%, n=16, against 94%, n=210; median cost $0.10 against $0.94), a11ign/a11ign#4627 item 3; a wrong route is bounded by the escalation (a11ign#4630). a11ign/a11ign#4877.

## 0.144.2

### Patch Changes

- c9e7be5: The daily confidence reading is scheduled on the host, so it arrives without a person running it. `decision-confidence-post.ts` (a11ign/a11ign#4755) posts once per UTC day and dedupes itself, but no unit called it, so the only reading that ever arrived was the one posted by hand on 2026-10-10. `host/confidence-post.service.in` is a oneshot that runs it from the checkout with `AGENT_ORG_HOST` declared (without it the program prints `CANNOT POST` and exits 0, a green unit that posts nothing), the workers' account, `HOME`, `PATH` and the compile cache declared as the sibling units declare theirs, and no `[Install]`; `host/confidence-post.timer.in` fires it at 07:50 London every day with `Persistent=true`, so a host that was asleep still posts. Both are in `TOOL_ENTRIES` and `OTHER_TOOL_FORMS`, so `host:check` reads the pair and `host:install` writes it. The timer carries no `Requires=`: the first reading of a day is the clock's to make. a11ign/a11ign#4879, from a11ign/a11ign#4627.

## 0.144.1

### Patch Changes

- 1a6b755: The Haiku trial report (`src/trace/haiku-tier-report.ts`) reads the rows closed since the window opened, not the 300 newest created: `gh issue list --limit 300` returned the newest CREATED, so a row opened before the 300th-newest and closed inside the window was never counted and `n` and the merged count were short by exactly those rows (a11ign/agent-org#707; 17 against `gh`'s 20 for the Haiku arm). The read now carries `--search "closed:<window start>..<now>"`, the window start being the earliest Haiku-model turn the store holds, and a read that fills the limit is halved and read again; a second that still fills it throws rather than print a short count.

## 0.144.0

### Minor Changes

- da467ec: The wake-triage digest share is restored (a11ign#4627 item 2). Five questions each needed an answer at or over a flat 0.7 and 607 of 609 five-answer asks had one under it, so an order was held only when the provider was sure of every answer; the provider's own `asked` value was thrown away too. Each question now has a floor sized to what its answer can do: `asks-this-seat` keeps the host's, `repeat` is 0.5 (the state's own delivery corroborates it), and the two wake guards 0.3 with the same fallback that wakes. ONE confident `asks-this-seat=no` holds an order for the digest; a red main or a chairman direction still wakes, and an order the provider could not answer still wakes. The `asked` line now carries `said` (the provider's raw value and confidence per question) and, when `via` is `none`, the `reason`. `node src/triage-route.ts [--log=<path>]` reads the digest share per UTC day and prints a `LEDGER INCIDENT` line for a day under 5% over at least 50 asks. a11ign/agent-org#718.

## 0.143.0

### Minor Changes

- f1b895b: Engineer routing (`model-routing`) decides on the provider's probabilities with thresholds scaled to what a wrong route costs, not on a confidence floor that demanded p >= 0.85 of a yes/no: Haiku/high needs P(mechanical = yes) >= 0.65 and P(score <= 2) >= 0.6, Sonnet/medium needs P(score <= 3) >= 0.6 and P(subsystems = yes) < 0.5, and anything else is Sonnet/high. Every answer in the decision log now carries the provider's whole `probabilities`, a score's keyed by the 1..5 level. The refusals (`.github/workflows/`, no Acceptance command, `lane:ceo`, `needs:chairman`) and the no-provider fallback are unchanged. a11ign/a11ign#4875.

## 0.142.2

### Patch Changes

- 65fc70c: The hand-fix ledger no longer counts a dependency bot's pull request as a hand fix (a11ign/agent-org#560). `classifyLogin` returned `"human"` for any login in neither `ORG_LOGINS` nor `AUTOMATION_LOGINS`, so every Dependabot bump was `counted`/`derived` and the `hand-reroute` failure class read repeated on a population that is not one (23 of 30 refs measured 2026-10-09). A login `DEPENDENCY_BOT_LOGIN` matches (`app/dependabot`, `dependabot[bot]`, Renovate in both spellings) is now `automation`, read from the one definition in `src/dependency-bot-login.ts`. A person's commit, a declared `Hand-fix:` line and a login that merely contains a bot's name are counted as before.

## 0.142.1

### Patch Changes

- 0a4a8e1: The Haiku trial report (`src/trace/haiku-tier-report.ts`) counts a closed row whose closing pull request names no repository it can read as `unresolved`, and prints that count with the rows that have no closing pull request, in the header of each block: `n=<k> closed (<m> with a merged pull request, <p> with no closing pull request, <u> unresolved)`. It had stopped the whole report on the first such row (a11ign/agent-org#530), which hid every other row; and where it did not, a row it could not resolve would have read as "none merged". With any unresolved row, `first-pass merge` and `review rejections per PR` say `none merged (<u> unresolved, so not a reading)`. a11ign/agent-org#689.

## 0.142.0

### Minor Changes

- dc74b19: The trace store keeps one line per event id. A corrected copy of an event (a turn re-read after a fix to its attribution) used to be appended behind the stored one, so the file held both and a sum over its lines overstated: the chairman's session read $1,525 for a day whose de-duplicated figure is $381. `appendToStore` now rewrites the file (a temp file in the same directory, renamed over it) with each id once, at the position of its last copy, and a batch of only new ids is still a plain append. A line the receiver (`otel-receiver.ts`) appends while a rewrite runs is read back from the file the rewrite held open and kept; the receiver is unchanged. `node src/trace/trace.ts compact-store [--store <path>] [--dry-run]` does the one-off for a store written before this: it prints lines, distinct ids and the lines it would remove by kind, writes `<store>.bak-<UTC date>`, rewrites, and leaves the ingest state's `storeBytes` valid for the new size. `readStore` returns the same events in the same order. a11ign/agent-org#475.

### Patch Changes

- 47c3f5b: `DEPENDENCY_BOT_LOGIN` lives in `src/dependency-bot-login.ts`, a leaf module that imports nothing, instead of in `src/work-gate/pr-orders.ts` (a11ign/agent-org#705). `pr-orders.ts` imports from `../work-gate.ts` (the cycle its header describes) and `failure-recorders.ts` keeps the work gate out of the hand-fix ledger's writer set on purpose, so the ledger could not share the pattern with `isDependencyBotPr` from there (a11ign/agent-org#560). `pr-orders.ts` re-exports the name, so every reader of it from there is unchanged and no behaviour moves.

## 0.141.3

### Patch Changes

- 3973b3d: The Haiku trial report (`src/trace/haiku-tier-report.ts`) finds each closed row's pull request again: it builds the repository from `repository.owner.login` and `repository.name`, the shape `gh issue list --json closedByPullRequestsReferences` returns (it has no `nameWithOwner`), where it read the bare repository name and printed "0 with a merged pull request" and "first-pass merge: none merged" for every row, so stop rules (a) and (b) could not be read. A closing pull request whose repository names neither now stops the report with the row's number instead of matching nothing. a11ign/agent-org#530.
- 79a8bdc: The trace-freshness check counts a session as working only when it WROTE a message inside the window, not when its transcript file was merely touched (a11ign/agent-org#704). A session that has finished its last message still rewrites its `last-prompt` and `cost-state` lines, which carry no timestamp and no message, so its file moved while it produced no turn and raised three false `metrics-outage` incidents on 2026-10-10 (a11ign/a11ign#928). `sessionsWorking` now reads the newest `assistant`/`user` line's own timestamp (a Codex rollout's `response_item`) from the transcript's tail; a root that cannot be read still throws. `freshnessLine` says "a message was written in the last 10 minutes". `STALE_AFTER_MS`, the episode rules and the order text are unchanged.

## 0.141.2

### Patch Changes

- 3b3c3c9: `messaging:pair --help` and `messaging:listen --help` print the usage and exit 0 instead of running the poller (a11ign/agent-org#513). Both entry points ignored every flag they did not read (`pair` took `--root=` only, `listen` took no `argv` at all), so a reader's first `--help` started a Telegram `getUpdates` long-poll, which Telegram answered with a 409 to the chairman's listener: it exited 2 and left the chairman's messages unread for about three minutes. Both now parse their flags with `node:util` `parseArgs` in strict mode BEFORE the config is read, a secret is read, a lock is taken or any request is made; an unknown flag, or a positional, is refused by name with the usage and exit 2. `pair` keeps `--root=<dir>`; `listen` accepts none but `--help`.

## 0.141.1

### Patch Changes

- 9bffd97: The Haiku trial reading (`node src/trace/haiku-tier-report.ts`) now prints the effort each row's turns ran at, so a row started at `low` before the launch moved to `high` is told apart from a row started at `high`. A stored turn carries the `effort` Claude Code wrote on its transcript record (`perTurnEffort`, else `effort`), and `measuresOf` reports a row's one effort, `mixed` where its turns differ, or `unknown` where none names one (never `low`). Each arm prints a line per effort ("at low: 2 rows; first-pass merge ...") and each row's effort beside its number; the stop rule's figures and verdicts are unchanged. The `api_request` records the OTLP receiver stores keep the request's `effort` attribute too. The trace ingest state moves to version 5, so the next `trace -- --ingest` reads every transcript from byte 0 once and gives the turns already stored their effort. agent-org#469.

## 0.141.0

### Minor Changes

- 1ee103a: `pr-review-blocked` no longer orders anyone for a pull request whose only blocking review was posted at an older head than the current one. `withStaleRefusals` (`src/work-gate.ts`) compares each `CHANGES_REQUESTED` review's `commit.oid` with `headRefOid` (a commit that is unnamed, or whose patch is known to equal the head's, keeps the order) and stamps the pull request; `reviewBlocked` leaves a stamped pull request out, and the gate records it once on the pull request through `TicketPort.postDecision`, a record it cannot post leaving the order as it was. A refusal at the current head is ordered as before: to the owner session when the pull request carries a labelled one, to `product-manager` when it is unowned. `reviewer-<n>` is still asked for a verdict at the new head by `draft-awaiting-verdict`. `A11IGN_PR_REVIEW_BLOCKED_BY_GATE=off` in the tick's environment restores today's order, with no write. a11ign/agent-org#489.

## 0.140.3

### Patch Changes

- 480f90a: The messaging audit prints its count line `messaging audit: n checked, m flagged` only when it flagged something (a11ign/agent-org#699). It printed the line on every tick, clean or not, and the repeating-line detector (which normalises digits) read 47 consecutive clean ticks as one repeating fault. A pass that found nothing, including the first-run baseline, now prints nothing; a pass that flagged one or more still prints the line unchanged, and `AuditResult.line` still carries the count for a caller that wants it. A pass that could not do its job (an unreadable ledger or cursor, a cursor that could not be written) still reports why, as before.

## 0.140.2

### Patch Changes

- b63db7f: A shelving of a keyed tracker's row is attributed to the holder its reason names (a11ign/agent-org#695). The tick counted agent-org#475, #522, #530 and #689, shelved behind the claimed agent-org#469 and #521, as `B4 shelvings name a row or pull request nobody is known to hold` for hours: `Shelved` carried no repository, so the bare `#469` in `overlaps the Region of #469` was looked up among the home tracker's rows and found a11ign#469, a merged pull request. `Shelved` now carries `repo` (the tracker its row is in; the gate fills it from each other scope), and `resolverOf` is handed each tracker's open rows by repository (`trackers`): a bare number in a keyed shelving's Region text is that tracker's row first, then that repository's pull request. A home shelving resolves exactly as before. The same repository keys the deadlock walk (a tracker's `blockedBy` edges are never another's) and the row write on a held row, which goes to the keyed repository and is not made when one holder's held rows are in two trackers.

## 0.140.1

### Patch Changes

- 84962e7: A declared code repository that has no `ci.yml` (a11ign/.github) no longer makes the tick print `gh: Not Found (HTTP 404)` twice every tick (a11ign/agent-org#693). `readTrunkRed` reads a 404 on the runs read, told from a 403, a 5xx or a timeout by `gh`'s `(HTTP 404)` text, as "no trunk workflow here": `null`, said once per repository per day (`<repo>: no <workflow> on main, so its trunk is not read`) and not asked again until a marker file in the state directory is a day old. A repository whose marker says it HAD the workflow and now answers 404 stays `undefined` (unread, not green) and is said every tick. `gh`'s stderr is captured in the call, and a refusal that is not a 404 still writes it.

## 0.140.0

### Minor Changes

- 7566778: The gate arms a lone unarmed pull request itself, and `product-manager` is woken for `pr-green-unarmed` only when every candidate is unarmed or the gate could not arm what it tried. `settleUnarmedPrs` (`src/work-gate.ts`) reads the fork from the count the gate already holds (`readArming` returns the candidates that are armed beside the unarmed ones): one unarmed candidate, or several beside an armed one, is armed through the code-host port's `armMerge` (`arm-pr`'s own command, read back from the pull request's state) and recorded as one `postDecision` on the pull request; several unarmed and none armed is the credential-outage arm, where the gate arms nothing and the order goes out with the count in it. A pull request the gate could not arm stays in the order with what it saw. `A11IGN_PR_GREEN_UNARMED_BY_GATE=off` in the tick's environment restores today's order, with no write. a11ign/agent-org#488.

## 0.139.2

### Patch Changes

- d243485: `src/lib/walk-scope.ts` carries a11ign#4848's two `NOT_WRAPPED.test` entries, `expectFailure` and `getTestContext`, and its header names `42cfb887d`, so `copies-drifted` no longer trips on it. a11ign/agent-org#691.

## 0.139.1

### Patch Changes

- fe08acc: `node src/route-accuracy.ts --repos=<checkout>,<checkout> [--log=<decisions>] [--ref=origin/main]` measures the routing provider's accuracy: each row's latest `model-routing` decision joined to the row's merged diff (`git diff --numstat <merge>^1 <merge>` less `.acceptance/` and `.changeset/`), and for `score` and `mechanical` the share of answers that matched the diff, by confidence bucket (under 0.4, 0.4 to 0.55, 0.55 to 0.7, 0.7 and over) and under 0.7 against 0.7 and over. The answer scored is the one the provider gave, not the fallback that replaced it; a row named as an example in the criteria is held out and counted; a bucket under 10 decisions prints `n=<k>, not a rate`; a decision with no merged pull request is named; `subsystems` and `debugging` print `NOT MEASURED`. The reading is `routeAccuracy` in `src/route-accuracy.ts` and is pure. a11ign/agent-org#688, use 4 of a11ign/a11ign#4627.

## 0.139.0

### Minor Changes

- 07f3fae: The gate boards a row that is off Project 1 and carries a Status-naming label, and `product-manager` is woken only for the rest. `settleOffBoardRows` (`src/work-gate.ts`) takes the `row-off-board` facts before the order is made: each row that is provably off the board and past the grace, was read in this tick's open rows and carries exactly one of `ready`, `backlog`, `in-progress` is boarded through the ticket port's `changeState` (the adapter adds the item, then sets the Status) and recorded on the row as one `postDecision` (`kind: row-off-board`). A row with no such label, two state labels, `parked` beside one, an `epic`, one whose write failed or one not among the open rows keeps its place in the order, whose text for those rows is unchanged. The gate declares no release (the port has no milestone write, so no rule is mechanical): a boarded row that declares none is named once, in a paragraph that asks only for the declaration. `A11IGN_ROW_OFF_BOARD_BY_GATE=off` in the tick's environment restores today's order, with no write. a11ign/agent-org#490.

## 0.138.1

### Patch Changes

- c5eabc7: The board audit no longer calls two class-repeat rows for different failure classes near-duplicates. The work gate files every class's row from one title, `Failure class <id> repeated: make its guard stop it everywhere`, so a11ign#4833 (`main-red`) and #4623 (`hand-reroute`) share 10 of 12 words (0.83 against `DUPLICATE_SIMILARITY` 0.8) and `board-disagrees-with-reality` tripped on #4833. `nearDuplicates` now refuses a pair for which `namesDifferentFailureClasses` is true, beside `namesDifferentRepos` (#4137): both titles carry a `Failure class <id> repeated` id, compared lower-cased, and the ids differ. Two rows for the same class id, and a title not of that form, are compared by words alone as before; the repository rule, the thresholds and the `Superseded by` reading are unchanged. a11ign/agent-org#671.

## 0.138.0

### Minor Changes

- 49fbaf8: The body fallback is removed from the acceptance reader (a11ign/a11ign ADR 0044, row 3; agent-org#519). A pull request that adds no file under `.acceptance/` is REFUSED: `ACCEPTANCE-SOURCE: none (...)` and `ACCEPTANCE: MISSING`, and nothing in the body is run, so `ACCEPTANCE-SOURCE: body (deprecated)` is no longer printed. The one exemption is the body of a pull request authored by `dependabot[bot]` (or `app/dependabot`, as `gh` prints it), keyed on the author alone (`PR_AUTHOR`, `BODY_EXEMPT_AUTHORS` in `acceptance-file.ts`), never on the body, a label or a branch name; its commands go through the same classifier and allowlist as a file's, and its source line reads `ACCEPTANCE-SOURCE: body (exempt author dependabot[bot]; this pull request adds no file under .acceptance/; agent-org#519)`. `AcceptanceSource` gains `refused` and `body` carries its `author`; a refused source's section text is `""`, never the body. A workflow that calls `acceptanceSourceOfThisPullRequest` must pass the author (a11ign#4834 does for the core).

### Patch Changes

- 7cdec52: The `main-red` entry of the failure ledger counts a standing red once, not once per run. A red `checks (cross-repo)` leg on a declared code repository is red on every push and each push is a new run, so one red that no push could fix put a new ref in the ledger on every push and tripped `class-repeat` as if its guard had failed. A red read while one is already standing for the same repository, naming no failed job the standing one did not, is now the same red and records nothing; the ledger line keeps pointing at the run that opened it. A green reading ends it (a later red is a new ref), a red naming a further failed job is a new ref, and a reading that could not be made does not end it. To tell a green from a refused read, `readTrunkRed` now answers `undefined` for a runs read that was refused, for no completed verdict run, and for a green run whose jobs could not be read, and keeps `null` for a `main` that was read and is not red; its orders are unchanged. The standing reds are kept in `failure-ledger-main-red` beside the ledger, whose own format is as it was. agent-org#674.

## 0.137.0

### Minor Changes

- 4287649: The `overdue` list of `org-health` is recorded as data and no longer made into an order. `settleOverdueLists` (`src/work-gate.ts`) takes the tick's `org-health` orders of class `overdue`, writes the list once per change, as one `postDecision` through the ticket port on the standing row #928 (the row every `org-health` prompt already says to write on), and drops the order. A change is the sorted `kind#number:reason` key the order already carries, so a merge, a close, a new item or a moved reason writes and a clock that only ticks does not; the last key written is kept in `org-health-overdue-written.json` beside the other state entries. The three stuck-link numbers (`no-merge-while-work-exists`, `red-pr-unattended`, `ready-row-refused`) and every other class keep their order, text and route. A write that fails keeps the order and records nothing, so the list is never lost between ticks. `A11IGN_OVERDUE_LIST_AS_DATA=off` in the tick's environment restores the order, with no write. a11ign/agent-org#491.

## 0.136.1

### Patch Changes

- 75deac4: `agent-org worker:state blocked <row> <reason>` no longer labels the FIRST tracker's row of that number (a11ign/agent-org#460). The row is resolved and never defaulted: a keyed reference (`agent-org#460`, or `owner/name#460`) names its tracker, an undeclared key is refused by name, and a bare number that is a row in several declared trackers is read from the claim (the one whose row carries the session's own claim label) or refused naming every candidate. A `blocked` declaration on a CLOSED row is refused by name, with the reopening it would need. The declaration file records the resolved repository, and the gate no longer reads a declaration for another repository's row as an excuse for this claim.

## 0.136.0

### Minor Changes

- 059e895: `host:install` puts a `claude` wrapper in the first directory on a pane's PATH (`~/.opencode/bin`, never `binDir`, since `~/.local/bin/claude` is a symlink the CLI's self-update rewrites), and it adds `--settings '{"autoMemoryEnabled":false}'` to a `claude` started in a standing seat's workspace other than `ceo`'s. herdr restores a seat as a bare `claude --resume <id>`, so a launch flag typed into a pane did not survive a restart (all four seats came back without it on 2026-10-09). The seat is the workspace's herdr label, matched against a list `host:install` renders from the roster's live entries that are not `spare` and not a family, minus `ceo`, so a roster change reads DIVERGED until it is installed again. A call that already names `--settings` (a spawned worker's), one that does not open with a flag, one holding `--`, and a herdr that does not answer all exec the real binary unchanged. `host:check` notes a pane whose shell resolves `claude` to anything but the wrapper. a11ign/a11ign#4823, follow-up of a11ign/a11ign#3663.

## 0.135.0

### Minor Changes

- 127dcdd: `docs/gh-call-inventory.json` lists every GitHub call site the tool's non-test `.ts` and `.mjs` make, per file: the `gh` spawn sites, the shapes (`issue list`, `api graphql`, ...) counted as array literals, the label constants and label-flag arguments it names, and whether it parses a `Closes` line; and per declared cause, the inventory files that name it. `node --import tsx src/packaging/gh-call-inventory.ts` rewrites it. `src/packaging/gh-call-inventory.test.ts` fails when the committed file differs from a fresh scan, and when a file with a call whose first argument is the quoted command is not in it. Phase 0 of a11ign/a11ign#4505 (the ticket port, D1b, is cut against this list). a11ign/agent-org#485.

## 0.134.1

### Patch Changes

- c943857: The acceptance reader is handed the pull request's author and changes no verdict by it. `resolveAcceptanceSource` takes an optional `author`, `BodyReportInput` and `acceptanceSourceOfThisPullRequest(body, cwd, author?)` carry it, and the CLI entry reads it from `PR_AUTHOR` (`prAuthorFromEnv`: unset or empty is `undefined`, never argv, never the body, a label or a branch name). agent-org#519 builds the narrow exemption on this. agent-org#666.

## 0.134.0

### Minor Changes

- f5f4ecb: A repeating log line that an open row already cites no longer wakes `orchestrator` again. `repeatingLinesTick` takes a `settle` hook, and the gate passes `settleCitedRepeatingLines` (`src/work-gate.ts`): each line the detector would order is looked for, by its normalised first 80 characters, in the rows the tick already holds; a candidate is re-read through the ticket port (`readItem`) and counts only if it is still open and still carries the line. A cited line is dropped from the tick's orders and its count is written to the row as a `postDecision` comment at 30, 60, 120 ... consecutive ticks. An unreadable row, a closed one, a body without the line, a needle under 30 characters or a failed lookup all leave the order as it is today. `A11IGN_REPEATING_LINE_SUPPRESSION=off` restores every order. Rows of a scope that declares no tracker (`a11ign/agent-org`) are not seen, so their lines still wake the seat. a11ign/agent-org#492.

## 0.133.18

### Patch Changes

- 915db91: `agent-tool:update` holds only on mid-turn seats that run a tool the run is about to move. It refused on every mid-turn seat, and the org always has one, so the first live run was refused seven times in 33 minutes, each time naming a different set of seats. A move of `codex-cli` or `codex-daemon` now waits for and names only the reviewers (`reviewer`, `reviewer-…`); a move of `claude-code` only the Claude seats (`ceo`, `orchestrator`, `product-manager`, `worker-…`). A seat whose label matches neither rule is held for every tool being moved (unknown is not idle), and the refusal says which tools each seat is held for. `--let-finish`, `--wait-minutes` and the unread-listing refusal are unchanged. The label-to-product rule is one function, `productOfSeat`. a11ign/agent-org#665.

## 0.133.17

### Patch Changes

- 37e7c6a: A filed stuck-cause row is asked once more an hour after it is answered, as a label row is. #622 closes the filed row when `answer:ceo` is removed, but `escalateStuck` called `reaskCleared` only for a label row and the filed row's key stays in the ledger's `escalated` set, so a cause still true after the close was silent until its causeKey changed. For an `ALREADY ESCALATED` filed-row key with no open row of its title, `reaskFiledRow` now reads the rows of that title and, when there is exactly one, closed at least `REASK_AFTER_MS` ago, files the row once more through `fileRepositoryRow` with a comment naming the one that asked before. The once-rule's memory is the closed rows of the title read back (a second closed row is never followed by a third), so the ledger is not touched. The closing comment now says so. a11ign/agent-org#656.

## 0.133.16

### Patch Changes

- 520f729: The failure ledger records an UNANSWERED claimed-worker nudge, not every nudge. `stalledNudgeEvents` appended one `claimed-worker-stalled` line per FRESH nudge and `repeatsIn` counts two distinct refs under a class as a repeat, so the guard repeated its own class every time it worked: four nudges on four rows on 2026-10-10, each answered within minutes, tripped `class-repeat`. The line is now written by the release that follows a nudge nothing answered (`release` with `why: "stalled"` and a `nudgedAt`), its ref still `<session>/#<row>/<nudge time>`, the nudge's own time and so the wake ledger's key. A fresh nudge stays recorded in the wake ledger (`<session>/claim-stalled/row-<n>/nudge-<ms>`) and is no ledger event. A holder that is never released (a `Claimed-nothing:` claim, one with an open pull request of its own) reads `nudged` for good and so leaves no line. a11ign/a11ign#4826.

## 0.133.15

### Patch Changes

- 0059156: The gate offers `product-manager` the untiered-ready sweep after two ticks above zero (a11ign/agent-org#636, follows #466). `retrospectiveTick` now also reads the `ready` rows with no tier decision on every tick, keeps the count in the state dir (`untiered-ready-reading.json`, beside `dora-reading.json`), and when the count is `read` and above zero on this tick and on the one before it returns one `ready-rows-untiered` order to `product-manager`: it names every row and carries the answer (`tier:haiku` on each mechanical row with a machine-checkable Acceptance, a `Tier: sonnet -- <reason>` line on the others). The `causeKey` is the sorted row numbers, so the same stock is one question and a changed stock is a new one. An `unknown` reading never offers and breaks the run. `ready-rows-untiered` is a declared `JUDGMENT` cause (sonnet, medium), so the wake no longer refuses it for want of a profile. Nothing changes for a project with no `ready` rows lacking a tier decision.

## 0.133.14

### Patch Changes

- f165c07: A stuck-cause row the tick filed in the primary's tracker is closed, with a comment naming the cause key, once its `answer:ceo` is removed (a11ign/agent-org#622). The row is filed `parked` + `answer:ceo` and removing the label is the answer, but only a label row had a reader of the removal, so a filed row stayed open `parked` with no wait and `board-truth-audit`'s `parkedWithoutConditions` named it to `product-manager`. The tick now finds a filed row by its title among the open `parked` rows and closes it when no `answer:` label is left on it; a row re-routed to `answer:<session>`, or moved out of `parked`, is left. The cause is not asked again: the key stays escalated, so it stays quiet until its causeKey changes or it stops being emitted, as `ALREADY ESCALATED` says (a filed row has no re-ask; the label row's `REASK_AFTER_MS` is for a label).

## 0.133.13

### Patch Changes

- e2a8ccc: The work tick runs the messaging audit (a11ign/agent-org#620, follow-up to a11ign/a11ign#4746, #928). `recordTickFailures` in `failure-recorders.ts` now calls `auditMessaging` once per tick, after the other recorders, over the messaging ledger and a `messaging-audit-cursor` beside `failure-ledger`, so an announcement that asks the chairman something appends one `messaging-audience-misuse` line instead of being exported and never run. The count line `messaging audit: n checked, m flagged` goes to stderr with the other recorders' lines (stdout is the tick's orders). A host with no messaging ledger reads as an empty one and writes only the cursor.

## 0.133.12

### Patch Changes

- 8df2e6e: A claim's stall clock starts at the later of the newest claim record and the newest `labeled` event of the holder's `session:<name>` label. A hand start adds the label and writes no record, so the clock started at the previous holder's record and a session started ten hours after it was nudged at its first tick, and released after the grace if it had not moved. The label's time is read through the existing `HostReads.labelEvents` seam, only for a claim whose record is older than the stall interval (a quiet org spends no call) and at most once per claim per tick. A label time that cannot be read keeps the record's time, never an earlier one, and the tick logs why. A claim made by `row-claim` reads as before. a11ign/agent-org#612.
- d9a4ba1: `host:check` no longer reports `PROGRAM MISSING` for a unit whose `ExecStartPre` is `node -e "<code>"` (a load check): `scriptOfNode` returns nothing when node is handed inline code (`-e`, `--eval`, `-p`, `--print`), instead of reading the code as the script path.
- 6087256: `messaging:watch` gives its Telegram provider the announcements channel. `telegramProvider` built the provider without `announcementsChatId`, so with `messaging.announcementsFile` declared every release, milestone, summary and watch announcement still landed in the chairman's chat. It now reads the file (a secret file holding one integer; anything else is a `SecretFileRefusal` naming the file, never "no channel") through `readAnnouncementsChatId` in `messaging/state.ts`, which `decision-confidence-post.ts` now uses in place of its own copy. a11ign/agent-org#603.

## 0.133.11

### Patch Changes

- 9ed9dd1: A red `cross-repo` leg, or a red nightly, of a declared code repository's `ci.yml` on `main` now wakes the fixer. `trunk-red.ts` asked for `event=push` runs and read the run's conclusion and the `gate` job, and a `continue-on-error` leg leaves both `success` while its own job reads `failure` (measured on lab's `main`, 2026-10-10: `checks (cross-repo)` was `failure` on all 11 newest push and schedule runs, and every one of them read `success`). `readTrunkRed` now also reads `event=schedule` runs of a declared code repository, takes the newest verdict run of either event, and reads its jobs even when it is green; a red `cross-repo` job of a green run is red `main`, and the order names the leg, says `gate` read green and sends a nightly's red to `product-manager` rather than to the merger of the newest commit. A refused runs read refuses the whole read, so a nightly is never reported red without the push after it. The primary's `trunk.yml` is read with the same calls in the same order, and a repository with no `cross-repo` job gets the same answer, at the price of one more `jobs` read on a healthy tick (three REST calls per declared code repository instead of one). a11ign/agent-org#539.

## 0.133.10

### Patch Changes

- 5b12676: A ticket port exists, and one consumer calls through it (Phase 0 of a11ign/a11ign#4505, ADR 0046). `src/ticket-port/port.ts` is the interface (`readItem`, `postDecision`, `changeState`, `subscribe`, and a `CodeHostPort` type) and names no GitHub command; `src/ticket-port/github-adapter.ts` implements it, so the labels-as-state mapping is one table in one file. The open-rows-off-the-board read of the tick (`readRowsOffBoard`) asks the tracker through the adapter, with the same calls and the same answers. No behaviour changes. agent-org#484.

## 0.133.9

### Patch Changes

- 52b1db6: `row-file --board=<n>` on an `epic` no longer adds `backlog` beside `epic` (a11ign/agent-org#493, found on a11ign/a11ign#4505). #4456 boarded an epic "at Backlog" by giving it the `backlog` label as well as the Backlog Status, so the daily board check read the row as carrying two state labels and reported it as disagreeing with itself. An epic now gets Status `Backlog` and its lane label and keeps `epic` as its one state label; a row that is not an epic boards exactly as before (`ready`, Status Ready).

## 0.133.8

### Patch Changes

- bc940de: `ci.yml` and `release.yml` no longer install `tsx`: Node 24 runs the `.ts` programs itself, so the release's consumer check is `node --test` on Node 24.21.0 like `ci.yml`. The two workflow helpers, `leak-scan` and `workflow-paths`, are `.ts` (history kept) and `mjs-ratchet.baseline.json` is empty, so the tree holds no `.mjs`, `.js` or `.cjs`.

## 0.133.7

### Patch Changes

- 83d4075: The board-truth audit asks a ninth question, `roadmap-value`: an open row under a roadmap epic (its parent, or its parent's parent, has a `Roadmap` value on a Project the row is boarded to) whose own value on that Project is absent or another one is a finding, in any tracker the audit reads. It names the row, the epic and both values, so the fix is one `gh project item-edit`. `row-file` enforcing the value at filing cannot see a row boarded by hand, linked as a sub-issue afterwards, or whose epic's value changed; this is the net under it. `readBoardFacts` reads the values with ONE aliased GraphQL request per 50 open rows (the rows' own items and their parents' and grandparents'); a refused or misshapen answer is `null` and the question is listed as NOT READ, never counted as agreeing. The comparison is per Project, since the field is the Project's: an epic with a value on Project 2 and none on Project 1 asks nothing of a row boarded only to Project 1. a11ign/agent-org#517.

## 0.133.6

### Patch Changes

- f3bfee9: `row-file` refuses a row filed under a roadmap epic that has no `Roadmap` value, and sets the value when it boards the row (a11ign/agent-org#516, chairman direction on a11ign#928). With `--parent=<epic>` it reads the epic's `Roadmap` field on the project the epic is boarded to; when the epic has a value the filing must carry `--roadmap=<option>` naming one of the project's options (read from the project, never copied into the tool), and is refused with the option list, before anything is filed, when it is absent or unknown. After the row is boarded the value is set on its item on the tracker's board and read back; a failed set, or a read-back that disagrees, exits 2 and names the hand command. `--roadmap=` with no `--parent=` is refused, and an epic that cannot be read is a refusal, not "no value". An epic with no `Roadmap` value changes nothing.

## 0.133.5

### Patch Changes

- 555f7c1: A decision comment, a review and a comment on a pull request carry the role and run that posted them. `host/gh` appends one trailing line, `<!-- decided-by: <role> run: <id> -->`, to the body of `gh issue comment`, `gh pr comment` and `gh pr review`, so a comment posted as `a11ign-ai-leads` says whether `ceo`, `product-manager` or `orchestrator` decided (Move 0 of a11ign/a11ign#4505). The role is the herdr label of the call's workspace and the run is the session id the call ledger already records (`CLAUDE_CODE_SESSION_ID`, else `CODEX_THREAD_ID`); with no run id the line carries the role alone, and a call the wrapper cannot attribute is posted unchanged. `--body`/`-b`, `--body-file`/`-F` (a path or `-` for stdin) are handled in each spelling, and a body that cannot be rewritten is posted as it was, never refused. The line is an HTML comment, so the rendered comment reads as before. agent-org#486.
- 2db81ef: `pr-codeowner-review-missing` no longer names a pull request on which the code owner has already posted an `APPROVED` or `CHANGES_REQUESTED` review against the head the pull request has now (a11ign/agent-org#483, phase 1 of a11ign/a11ign#4505). The cause counted an `APPROVED` review only, so a refusal on the current head left the pull request in the "missing" set and every tick asked the owner for a review already given. A review on an older head, a `COMMENTED` one and a `DISMISSED` one still do not count, so a push after a refusal asks again; an `APPROVED` review that carries no sha settles the cause as before. `AGENT_ORG_CODEOWNER_REVIEW_APPROVED_ONLY=1` in the gate's environment puts the filter back to counting `APPROVED` only. The `NOTE: could not read the closed rows that still owe an answer` line now ends with `Refused at <gh verb>: <why>` (the failing call and the first line of its stderr or error), where it printed nothing of the cause; the read still answers `null`.

## 0.133.4

### Patch Changes

- cd3ae61: A failure-class repeat row is no longer counted as an instance of its own class, so closing it cannot re-trip the `class-repeat` alert it answers. `classRowArgv` filed the gate's repeat row with `--label class:<id>` and `rowOf` counted every closed row carrying one, so the fix became instance N+1 the moment it closed and, being the newest, the discriminator of the next offer (`hold-on-idle-row`, 2026-10-09: #4674 closed and the class "first tripped" in the same second, quoting it as the third occurrence; `owner-unresolved` was inflated the same way by #4624). The class row is now filed without the label, and `rowOf` skips any closed row titled as the class row of some class, whatever labels the classifier (#4633) or a hand put on it. Nothing about a genuine occurrence changes: a row without that title is counted exactly as before. a11ign/agent-org#570.

## 0.133.3

### Patch Changes

- 53ec997: `blockerVerdict` (`src/arm-pr.ts`, asked by both `arm-pr` and `auto-arm-sweep`) no longer counts an open blocker that is itself one of the rows the same pull request closes. A PR that closes both #4305 and #4372 where #4305 carries a native `blocked-by` edge on #4372 was refused for a wait whose only exit was its own merge (a11ign/lab#39 deadlocked, and the edge was removed by hand). The blocker is matched on the closing row's repository and number: a blocker number belongs to the row's own tracker, so a bare `6` on a row in the PR's repository is not `a11ign/a11ign#6`. A row blocked by an open row the PR does not close is refused as before, naming only the blockers that remain, and the unreadable-row `cannot-ask` verdict is untouched. a11ign/agent-org#470; epic a11ign/a11ign#4437.

## 0.133.2

### Patch Changes

- fe4b951: `agent-org agent-tool:update` is the one owner of a Codex (CLI and daemon) and Claude Code version move. It reads the three installed versions, moves only the tools behind their target, smoke-starts a Codex reviewer and a Claude worker headless after the move, and reverts a move whose smoke stopped on a dialog with one `tool-drift-interactive-prompt` incident naming the tool, both versions and the pane text. It refuses while a seat is mid-turn unless told which sessions to let finish, and names a revert that failed. `host:check`'s `CODEX CLIENT AND DAEMON DISAGREE` detail now names it as the owner. a11ign/agent-org#462.

## 0.133.1

### Patch Changes

- 7217428: `ownerOfPr`'s `owner-gone` rung also answers a pull request whose label names an ENDED session and whose rows are OPEN and UNCLAIMED (a11ign#4805), not only closed ones: `product-manager`, not `ceo`, and not an `owner-unresolved` event. The order says which state the row is in. a11ign/a11ign#4808.

## 0.133.0

### Minor Changes

- c5e16fb: The daily retrospective counts the `ready` rows that have made no tier decision. `src/untiered-ready-rows.ts` reads the open `ready` rows of every declared tracker and counts those carrying neither the `tier:haiku` label nor a line opening `Tier: sonnet -- <reason>` (outside a code fence, in the body or any comment, with a non-empty reason); a row that is `lane:ceo`, `lane:orchestrator`, `needs:chairman` or `hold:*` and has no decision is listed apart and not counted. `org-retro.ts` prints the count and the first ten row names. A tracker that cannot be listed, a list at its limit, a row with no labels or comments field, or no declared tracker makes the number `unknown`, never 0. The direction of 2026-10-09 08:45Z ("every mechanical row with a machine-checkable Acceptance is `tier:haiku`, including rows already ready and not yet claimed") ran 80 minutes unexecuted because nothing counted it. a11ign/agent-org#466; epic a11ign/a11ign#4437, move 4.

## 0.132.0

### Minor Changes

- 1fb8cb1: `node src/trace/triage-jev.ts --out <predictions.json> [--threshold <0..1>]` scores Jev on the frozen #4074 sheet (`src/trace/triage-labels-4074.json`) and writes the predictions file `triage-sample.ts --score` reads, with each row's confidence and the label Jev gave kept beside the label written. a11ign/a11ign#4187 Change 4: the reading `ceo` took by hand is now repeatable in minutes. Every request goes through the triage seam (`askProvider`, the one Jev client in the tool); `state` is the row's printed columns and the one `choice` question's `criteria` are the fixture's three label definitions. A row under the confidence (default the host's `triage.minConfidence`, 0.9), a row Jev did not answer, and a row with no `cause` (which is not asked) are written `wake`. At most 10 requests are in flight, the key is never printed, and the run prints requests and the API's own token usage beside the score. Nothing is routed and no host declaration changes.

## 0.131.1

### Patch Changes

- c52c478: B4 no longer shelves a row on a shared manifest alone. `package.json`, `pnpm-lock.yaml` and `pnpm-workspace.yaml` at a repository's ROOT join the changesets in the exclusion, at all three places `isChangeset` was read: the asking row's Region (`fileOverlapReason`), the other pull request's files, and `regionEntriesOf` (the claimed-row reservation). Two pull requests that each edit a different line of a manifest merge cleanly and two that edit the same line conflict, where the merge queue says so; nearly every row touches them, so ready rows sat shelved every tick (measured 2026-10-09, a11ign/a11ign#928: a11ign/a11ign#4442 and #4443 on `package.json` alone). The set is one constant, `SHARED_MANIFESTS`, matched on the path with a `<key>:` prefix stripped and at the root only: `packages/x/package.json` is another package's file and still collides, and a directory entry covering a manifest still meets the other row's entry. agent-org#464.
- b1c84c3: `class-repeat.test.ts` pins, end to end, that the failure ledger's two counters (`unclassified`, `unidentified-caller-order`) read as `clear` through `classRepeatReadings` and that a real unknown ledger key is still an `unknown class`. Test only: the filter landed in a11ign/a11ign#4618. agent-org#508.

## 0.131.0

### Minor Changes

- 1a6ca55: The gate raises a hold on a row nobody is working. Each tick, for every pull request held `--until closed #N`, the wait read's own facts are asked whether #N is open, unclaimed (no `in-progress`, no `session:*` label) and closed by no open pull request, and whether the hold is older than 15 minutes (`idleHoldIncident`, strictly more, its clock the later of the hold and #N's last change). A hold that is raises one `org-health` order to `ceo`, class `hold-on-idle-row`, keyed on the pull request, the target and the date the hold was taken (so the same hold on every tick is one key, not one per minute), naming the pull request, the target and the minutes. It costs no API call: the target and the closing pull requests come from the lists the wait read already holds. A target the facts do not hold, a target that is itself a pull request, a hold with no date and a hold on more than one condition stay silent. The signal NEVER LIFTS THE HOLD: lifting is the holder's, and the order says the three ways out (claim the row, merge the pull request first, or re-take the hold `--until=manual`). a11ign/a11ign#4661, agent-org#571.

## 0.130.2

### Patch Changes

- 7ee7771: `row-claim check` predicts the chairman's yield (a11ign/a11ign#4799, following #4793). `reportB4` printed `B4 REFUSES THIS CLAIM` for a `priority:chairman` row the claim now lets past a holder that is not itself a chairman row, so the read-only prediction and the claim disagreed on exactly the rows the chairman wants started. The decision is no longer the claim's alone: `chairmanYieldVerdict` is the claim's `chairmanYield` without its words and its stderr line, and `check` calls it over the reads it already made (`B4Ask.made`), so a row the claim walks past prints `B4: yields to the chairman's row (a11ign#4793); would walk past <holders>` in place of the refusal. `check` posts nothing for it (the sweep windows' stalled and overrun notices stay the claim's), asks the chairman's rows only after a refusal, and takes them by injection (`chairmanRows`): a caller that injects any other read and not that one gets today's refusal, as does an unreadable history, a label the chairman did not add, a second chairman row, a sweep's freeze and an unread claimed list. A row that is not the chairman's prints exactly what it printed.
- 71d34d5: `host:check` reads the Codex CLI against the Codex daemon (`CODEX CLIENT AND DAEMON DISAGREE`). The two are separate programs on separate release schedules (the daemon updates itself, the CLI does not), they disagree on feature defaults, and the first session that met one stopped on a dialog; nothing on the host read it. The finding is raised when `codex app-server daemon version` reports a `cliVersion` different from the `appServerVersion`, or when a feature whose default differs between the two builds' `features list` is not declared in `~/.codex/config.toml` `[features]`. It lists each such flag with both defaults and its remedy names the `<flag> = <value>` line to add, the value the client already runs with; it reads and never writes. No `codex`, a daemon that is not running, an unreadable `features list` and an unreadable config are each a finding that says which. The daemon's build is the `managedCodexPath` its own `version` output names; `codex` is looked for on the PATH and then in `<home>/.local/bin`. Costs three short `codex` spawns (about 0.2 s together, measured) in each `hostUnitDrift`. a11ign/agent-org#461.

## 0.130.1

### Patch Changes

- 778c6f8: The day's board edition no longer judges the comments of a CLOSED row. `commentsToJudge` skips a row whose `state` is `CLOSED`, and `readProseFacts` now marks the rows its issues read lists as closed (that read is `state=all`, so a row closed hours ago was judged like an open one). On the first edition run of #4250 (2026-10-09T23:00Z) 23 of 24 flagged rows were closed and 21 of them went to `product-manager` as `answer-owed` orders at once, which tripped `order-deferred-too-long`. An OPEN row's comments are judged exactly as before, and a row with no `state` is too. agent-org#573.

## 0.130.0

### Minor Changes

- c98adf5: A worker's turn ends with a declared state, and an idle worker without a fresh one is stalled (a11ign/agent-org#460, epic #4437, class `worker-state-ambiguous`). **New command `agent-org worker:state <state>`** with exactly four states: `waiting-ci <pr>`, `waiting-review <pr>`, `done` and `blocked <row> <reason>`. It refuses an unknown state, a missing pull request or row, and `blocked` without a reason, each by name, and writes nothing. The declaration (session, state, ref, time) is one file per session under `<state dir>/worker-state/`, which the gate reads with no model call.
  
  **What changes for a pinned project.** An idle or `done` claimed worker is excused only by a FRESH declaration (newer than the start of its last turn, which is the last prompt delivered to it, else its claim) whose condition still holds: `waiting-ci` while that pull request is open with a check running; `waiting-review` while it is open and not at changes-requested; `done` while the row is closed or a pull request of the claim merged; `blocked` while the row carries the `answer:<session>` label of the session it was declared on, `--to` or else `product-manager`, and no other (the command applies the label itself, creating it where the repository lacks it, and posts the reason). A worker with none is sent "continue" at #458's 10-minute figure, not the 45-minute clock, and its ledger line is `claimed-worker-stalled`; the nudge says whether it declared nothing, declared before its last turn, or declared something no longer true. **This replaces three inferences with the declaration**: an open pull request with a pending check, a live `reviewer-<n>`, and #4017's one-interval grace for a young pull request no longer excuse a holder that declared nothing. Where the state directory cannot be READ (as opposed to being empty) the older rules stay, because absence is not proof.
  
  A session herdr reports `blocked` is sent the instruction to declare `blocked <row> <reason>` or decide and record why, ONCE per stall (the memory is `blocked-told.json` in the host's state directory), instead of a `BLOCKED` log line every tick; a session that stops being blocked and blocks again is told again. Only `worker-*` sessions are sent it.

## 0.129.2

### Patch Changes

- 0eaa17f: `src/lib/git-env.ts`, `isolation-gate.ts`, `local-import-closure.ts` and `walk-scope.ts` carry the changes their a11ign originals took in #4654 (the consumer's `type=module`), #4713 and #4725 (two comment lines each naming `@a11ign/toolchain/lib/...`), and their headers name the commit they were carried to. `walk-scope.ts` keeps its sibling copies of `walk-scope-declaration` and `walk-scope-discovery` and names them in its header, so the named count is 68. `copies-drifted` no longer trips on these. a11ign/agent-org#565.

## 0.129.1

### Patch Changes

- 45c5ae3: The gate's chairman set now includes CLAIMED chairman rows: `offerHierarchyNow` verifies `priority:chairman` on the open `in-progress` rows as well as the Ready ones (`readChairmanPriorityOfOffer`), so `overlapVerdict` sees a claimed chairman holder and two chairman rows over one file are not both offered. A claimed holder's label added by another login is ignored and an unreadable history fails closed, as for a Ready row; a chairman row over a claimed plain row is still offered. a11ign/a11ign#4800.
- 34d2aec: The review door (`pr-review-verdict`) posts an APPROVE at an equal patch when it supersedes a CHANGES_REQUESTED the same account posted and its body names that review (its id, or `Review of #<n> at <sha8>`, on a line after the verdict line). Before, a verdict that misread the diff stood at an unchanged head with no way for its own reviewer to correct it (a11ign#4558). Every other second review at an equal patch is still refused: a same-state repeat, a CHANGES_REQUESTED over an APPROVED, an APPROVE that names nothing, and an APPROVE over another account's block. a11ign/agent-org#514.

## 0.129.0

### Minor Changes

- 5e39ee2: The messaging audit (`src/messaging/audit.ts`, a11ign/a11ign#4746, row 4 of 5 of #928). An announcement that asks the chairman something (a line ending in `?`, a `needs:chairman` or `answer:` marker, or the word "reply") and an ask with no row or no record are each a failure-ledger entry of class `messaging-audience-misuse`, naming the message ref and which half failed (`announcement-question`, `ask-row`, `ask-record`) and quoting at most 80 characters, redacted. `auditMessaging` reads only the ledger lines past a cursor (the first run baselines, so asks sent before #4745 are not incidents), writes nothing twice, and prints `messaging audit: n checked, m flagged`. The tick's call to it is a follow-up row: `failure-recorders.ts` is outside this row's Region.

## 0.128.2

### Patch Changes

- 4413a0d: The row the tick files for a stuck cause in a repository whose pull requests are not in the primary's tracker is born in a state the org can count. `fileRepositoryRow` ran `issue create` with `answer:ceo` and nothing else, so each row had no state label, no release declaration and no board item and tripped `row-without-exactly-one-state` and `row-off-board` within 20 minutes (a11ign/a11ign#4350, #4581, #4607, #4716). The create now carries `parked`, `answer:ceo` and `out-of-release`, and the row is added to the primary's Project and set to Backlog as part of filing; a board that refuses is reported in the tick log naming the row filed. The dedupe on the title is unchanged and a duplicate is written nothing. A row whose `answer:ceo` is removed is left open and `parked` with no wait, which is a follow-up. a11ign/a11ign#4727.

## 0.128.1

### Patch Changes

- 3b322af: A `priority:chairman` row is no longer refused by B4 at the claim for a holder that is not itself a chairman row, so the row the gate offers is the row the claim accepts. The gate's `overlapVerdict` already yielded (the chairman's direction on a11ign/a11ign#4524) while `row-claim` refused the same row for the same overlap, so #4764 was offered and refused six ticks running. `sessionEligibility` asks B4's two halves over every holder as before and, only when they refuse, reads whether the CHAIRMAN labelled the row (the gate's own `readChairmanPriority` over the tracker's list: the newest `labeled` event's login must be one of `CHAIRMAN_LOGINS`; an unreadable history fails closed to today's refusal). A chairman row then asks B4 again over the chairman holders alone, so two chairman rows still exclude each other; every other check (B2, the `blockedBy` edge, drain, one row per instance, the sweep freeze, a Region or claimed list that could not be read) is unchanged, and a row without the label is refused exactly as before. A claim that goes ahead names the holders it walked past on stderr and in a comment on the row. `sessionEligibilityReason` keeps its signature and is the new `sessionEligibility`'s `reason`. a11ign/a11ign#4793.

## 0.128.0

### Minor Changes

- 5135285: A `dora` entry of the project declaration may carry `adopterDocs`, a non-empty list of path prefixes an outside adopter READS but that ship no code (`README.md`, `RELEASE.md`, `docs/try-it.md`). A Region with ONE entry under an `adopterDocs` prefix of an adopter-facing repository reads as `adopter` for the PRIMARY milestone: `adopterRowKind` returns `adopter` for it, so `row-file`'s `primaryMilestoneRefusal` accepts the row and `milestoneClockFact` counts it, with no edit to either. The key is parsed beside `adopterFacing` with the same discipline: absent stays absent (no key is added), a non-list, an empty list or an empty or non-string member is refused with a `ProjectDeclarationRefusal` naming `dora[i].adopterDocs`, and so is naming it on an entry declared `adopterFacing: false` (a tooling repository's documents reach no outside adopter, so declaring them is a contradiction and not an override). The `because` text of a row that is still org is unchanged. a11ign/a11ign#4084.
  
  NEVER touched, and the test pins it: the releasable-change decision (`dora.ts`'s `isReleasable`, `release-behind-main.ts`'s `isShipped`) does not read `adopterDocs`, because `ceo` ruled (a11ign/a11ign#4084, 2026-10-09) NO to widening `releasablePaths`: it also decides which pull request owes a version, so every README edit would owe a changeset. `productRegionsOf`, the #3820 60% product share, is NOT widened either, by choice: the ruling scopes `adopterDocs` to the primary milestone. If `ceo` wants the share to follow it is one line in `productRegionsOf` and a separate row.
  
  DORMANT until a `dora` entry names `adopterDocs`: no declaration does today, so every row reads exactly as before. a11ign/a11ign's own declaration is the next row, filed after this merges.

## 0.127.2

### Patch Changes

- 7a8b5c7: The model route's questions are sent to the decision provider as TypeSafe's structured criteria: each `choice` option is `{ what, not_for, examples }` and each `score` level `{ summary, signals, examples }`, where #4764 rendered the same data into one string per option. `mechanical` and `debugging` carry options and examples too (they were bare "true of this row" glosses), and every example is a row of ours with the merge that settled it, the file and line counts re-measured per row. `Described` (a string, an object or an array, which is what the API's schema takes for a description) widens the criteria types of `Question` and `ProviderQuestion`; no other use changes and the provider-absent route is byte-for-byte what it was. a11ign/a11ign#4752.

## 0.127.1

### Patch Changes

- 162ea6d: The gate compares each claimed row's live `## Region` and `## Acceptance` with the `Claimed-scope:` hash its claim record holds, and orders `product-manager` (one order per row and live hash, a digest line) to file the added scope as its own row and return the claimed row's text to what was claimed. A never-claimed row, a claim made before the line existed, an unchanged row, prose outside the two sections and a refused read are never ordered. `scopeHash` and the reader of the line move to the leaf `src/claim-scope.ts` (re-exported by `row-claim.ts`), so a tick can read them without importing the claim; the new `org-health` class is `scope-added-mid-row`. a11ign/a11ign#4759.

## 0.127.0

### Minor Changes

- fab4d9b: An ask keeps a record and its message follows the row. Each ask is `{askId, messageRef, row, state, outcome}`, written when it is first sent; one with no row is refused at send, naming why, unless its kind declares it has none (a stall). When the row closes, loses `needs:chairman` or is answered, the original message is EDITED to `✅ <outcome> — <first line>` and nothing is sent, and one pinned message lists the open asks (row, first line, age), rewritten only when the set changes and pinned once. Reminder messages stop for a kept ask: the list is its reminder. A provider that cannot both edit and pin keeps the old lifecycle. a11ign/a11ign#4745.

## 0.126.2

### Patch Changes

- d49ae8e: `host:check` judges a persistent seat against the `model` its roster entry DECLARES (#4740), not only against the org's Sonnet. `expectedModels` read every session that was not a `tier:haiku` worker against `DECLARED_CLAUDE_MODELS` alone, so the liaison, on exactly the `claude-haiku-5-5` its entry names (a11ign/a11ign#4760), was reported as `SESSION ON AN UNDECLARED MODEL` with a `/model <alias>` remedy that would have switched it off the declared model. A seat whose entry declares a `model` is now expected on that model alone, and the finding says `its roster entry declares …` and names the declared model in its `/model` remedy. A declared alias is resolved to the id the org itself names (`haiku` is `HAIKU_MODEL_ID`, `sonnet` is `DECLARED_CLAUDE_MODELS`'s), a context suffix such as `[1m]` is dropped before comparing, and an alias this file knows no id for (`opus`, `fable`) is NOT a finding: those seats are not checked until the table names an id. A seat that declares nothing, every worker, and an unreadable roster are judged as before. `SessionModelDeps` gains `seatModels`, the roster read injectable for a test. a11ign/a11ign#4762.

## 0.126.1

### Patch Changes

- 9ff0980: `wake` tells a `priority:chairman` row when the CLAIM itself refuses it after the precheck passed (a11ign/a11ign#4524, the third reopening). Measured 2026-10-10 08:16-08:26Z: #4764 carried `priority:chairman` and five ticks said `UNDELIVERED ... no spawn: the claim of #4764 as worker-4764 did not hold (NOT CLAIMED: overlaps the Region of #4738, a row already claimed ...)`. Neither suspect was the cause: `startFresh` already lifts `MAX_SPAWNS_PER_TICK` and the pool, and the spawn was refused by B4's second half (a row already `in-progress`), which `spawnClaimability` cannot say because it reads open pull requests only. That refusal was a journal line and nothing else. `spawnWorker` now hands a claim refusal to `claimRefused` (`sayClaimRefusal`), which writes it once per cause on the chairman row; a plain row's refusal stays a journal line, and a failed write is said and retried. B4 is not bypassed.
- 267d390: A merged pull request counts as a claim's landed work only if it merged after the holder's `session:<name>` label was added, as well as after the newest claim record. A hand start adds the label and writes no record, so the newest record was the previous holder's and its merged pull request released the new engineer minutes after its start (a11ign/a11ign#4524, agent-org#562). The gate reads the label's `labeled` event through the new `HostReads.labelEvents` seam, only for a claim that has a merged pull request to judge; a label time it cannot read holds the claim with the reason in the log line and never releases it. A claim made by `row-claim` and a merge after the label release as before. a11ign/a11ign#4789.

## 0.126.0

### Minor Changes

- 157ff5c: The daily pass records a row left open more than 30 minutes after its deliverable merged as a `row-not-finishable` ledger incident. `org-retro` reads every declared tracker's open rows and every declared code repository's merged (last 7 days) and open pull requests, takes a pull request's deliverable from its `Closes` list, a `Closes: none` reason that names the row, or the branch the row's claim record names, and prints `Rows still open more than 30 minutes after their deliverable merged: N; first: ...` in the report. One episode is one ledger line, keyed `<tracker>#<row>@<repo>#<pr>`. A list that could not be read makes the line `unknown`, never 0. Epics and rows another open pull request also names are not incidents.

## 0.125.0

### Minor Changes

- f5080db: `closes-mismatch-check` refuses a pull request that is a claimed row's own deliverable and declares a `none` Closes (a11ign/a11ign#4770, chairman 2026-10-10: one deliverable per row). Of the 29 pull requests merged since 2026-10-08 that declared `none`, five left their row open after the merge, and neither existing direction saw it: a `none` that closes nothing agrees with what GitHub resolved. The third direction compares the PR's head ref with the `Claimed-branch:` of every open claimed row's claim record (read by `claimRecordOf`, so a released claim holds nothing) and names the row and the instruction: declare the row in the Closes line and file what remains as its own row. A fork's branch, and a branch no row claimed (a dependency bump, a docs-only change), pass with `none`. A head or a row list that cannot be read, or a row whose claim record lies beyond the 100 newest comments read, is SKIPPED with the reason printed, never passed as clean, and the check's other two directions still run. Nothing is asked unless the declaration is `none`, so a PR with a Closes line costs no extra call. It runs in the existing `mergeSafety` step, with no new job.

### Patch Changes

- ff92550: Model routing through the decision provider is no longer pinned to Sonnet/high. The `covered` question ("does the Acceptance fully cover the Done-when?") was answered `no` on every logged decision, because a Done-when always runs past the Acceptance command, and composing it as a gate sent every provider route to Sonnet/high: dearer than the file-count fallback it replaced. It is no longer asked, and the answers compose as: mechanical with a score of at most 2 (or the score not given and a Region of at most 3 files) is Haiku/high; a score of at most 3 with subsystems not answered `yes` is Sonnet/medium; debugging an unknown failure, or anything else, is Sonnet/high. Each provider route's decision-log line now ends `[fallback would be <route>]`, and when the provider's last 20 routes averaged dearer than the fallback's a `route-costlier-than-fallback` event is written to the failure ledger (one per UTC day). The `score` levels and the `subsystems` options now carry their signals and examples drawn from merged rows, inside the same string criteria. a11ign/a11ign#4764.

## 0.124.1

### Patch Changes

- 7089043: `src/provider-low-confidence.ts` (new): a question the decision provider is held back on by its floor, on more than 30% of at least 20 decisions in the window, is filed as ONE improvement row of ledger class `provider-low-confidence`, naming the question, the share, the mean and median confidence, the window and the method (raise the provider's confidence on that question). `lowConfidenceQuestions(reading, { minDecisions, share })` is pure over `provider-confidence.ts`'s reading, its two numbers named `MIN_DECISIONS` and `MIN_UNDER_FLOOR_SHARE`; a 422 or a refusal is not a low confidence and is not counted. `fileLowConfidence` never files a second row for a question while one is open (nor one closed inside the window it reads), and with no provider declared or no use switched on it files nothing and does not touch `gh`. The CLI prints what it WOULD file by default; `--file --session=<s>` files. Nothing runs it on a schedule yet, and a project must add a `provider-low-confidence` entry to its `failure-classes.json` before the rows are accepted. a11ign/a11ign#4750.
- 64c7f88: `node src/decision-confidence-post.ts` posts the day's provider-confidence reading once, as an ANNOUNCEMENT: through the messenger to the announcements channel when `messaging.announcementsFile` is declared, to the chairman chat when only that is configured, and as one comment on a11ign/a11ign#4627 when no messaging is configured at all. It carries, per use and question, the decisions asked, the share under the floor, the mean and median, and the questions over #4750's line (more than 30% under the floor on at least 20 decisions); it asks the chairman nothing and has no question mark in it. One post per UTC day: the ledger dedupes the messenger's key and the epic's day marker is asked for before a comment is made. With no provider declared it posts nothing and prints nothing. A host declaration or messaging configuration that cannot be read exits 2 `CANNOT POST` and is never taken for "none". a11ign/a11ign#4755, use 1 and 2 of a11ign/a11ign#4627.

## 0.124.0

### Minor Changes

- 7535a47: The engineer route sets the context window as well as the model and effort (a11ign/a11ign#4738, #4627 use 1b). `routeEngineer` sizes the `--autocompact` window from the Region alone: 200k under 8 files and one repository, 400k from 8 files or two repositories, 600k from 16 files or three, and a Haiku route stays at its ceiling (`clampWindow`). With the provider, the `score` and `subsystems` answers move it one rung, only when each was given at or over the confidence floor and `"model-routing-window": true` is set in `.agent-org/decisions.json`; an answer not given leaves the Region's window and the line says so. The outcome line reads `route sonnet/high window 400k (<basis>) via jev (<why>)`, and `node src/engineer-route.ts [--record]` prints window against compactions, cost and outcome per route from the decision log and the trace store, recording `window too small` for a row that compacted more than twice.
- c9af296: The trace store is ingested on its own five-minute clock, and a stale store raises one incident per episode. `trace -- --ingest` ingests the transcripts, the `gh` ledgers and the deferral log and prints one report line (no rendering, no GitHub call); `a11ign-trace-ingest.timer` runs it every five minutes and then checks the store: no `turn` for ten minutes while a transcript has changed in the last ten is stale, `trace -- --freshness` prints that and exits 1, and the unit comments once on #928 and orders `orchestrator` once per stale episode (again only after a recovery). `readStore` reads the store in chunks: the live store passed V8's longest string and every `trace` mode threw `ERR_STRING_TOO_LONG`.

## 0.123.1

### Patch Changes

- afdd0f0: An idle `worker-<n>` spare is offered a ready row only when the row is the one it was named for (`spareLabelForRow`); for any other row `route` refuses it with `is for #<n> only: one instance, one row (#2407)`, so the order falls to the spawn path and starts a fresh worker. Before, a spare that held nothing in the registry was eligible for every row: `worker-4466` was typed five different rows in 30 minutes (journal, 2026-10-09 09:15-09:45Z) and none was ever claimed. The refusal reads as a capacity wait in `splitRefusals`, not a fault. agent-org#459.

## 0.123.0

### Minor Changes

- c770ffa: The Telegram provider can edit a sent message and pin one (a11ign/a11ign#4744, row 2 of 5 of the split of the one chairman chat), so the asks list can tick a resolved ask in place and keep one message of what is open pinned. `capabilities.edit` and `capabilities.pin` are optional booleans: a provider that declares neither is still a provider. `edit({ messageRef, text, audience? })` calls `editMessageText` and returns `{ messageRef, unchanged }`, where Telegram's "message is not modified" is a success reported as `unchanged: true`; it refuses empty text and, as one message, text over 4,096 characters. `pin({ messageRef, audience? })` calls `pinChatMessage` with `disable_notification: true`. Both act in the chat of the `audience` (absent means `ask`), because a message id means something only inside its own chat. `runProviderConformance` asks for them only when declared and reports the checks `skipped` with the reason otherwise; the fake provider implements both (`edits`, `pinned`). Nothing calls `edit` or `pin` yet: the asks list is a later row of the split.

## 0.122.0

### Minor Changes

- 2cf87e7: The claim record remembers the scope the row was claimed with (a11ign/a11ign#4739, the first of three rows split from #4627, class `row-not-finishable`: scope added to a row after it is claimed is a new row, never folded into the claimed one). `claimRecordComment` takes a `scope` and writes a `Claimed-scope: <hash>` line; `claimRecordFrom` returns it as `scope: string | null`, `null` for no record, for a release and for every claim written before the line existed, so no existing reading changes. The new pure `scopeHash(body)` is a 12-character SHA-256 prefix over the row's `## Region` and `## Acceptance` sections only, whitespace-normalised and read by the same `extractLabeledSection` the template-fields check uses; prose elsewhere in the row gives the same hash, and a widening, a narrowing or an edited Acceptance each give another. The claim passes the hash of the body it had just read for that check, from the declared tracker's repository for a keyed row, and leaves the line out when that body could not be read, because a hash of nothing would read as "the scope was empty". The comparison against the live row is a later row (a11ign/a11ign#4759).

## 0.121.1

### Patch Changes

- a077ae0: `node src/provider-confidence.ts --since 24h` reads the decision log and prints, per use and question, the decisions asked, the share the provider answered and the floor held back, the fall-backs for any other reason (a refusal, a 422, a timeout: counted apart, never as low confidence), the mean and median confidence, and the floor. A log line it cannot read is counted and named by its position; with no provider decisions in the window it says `no provider decisions in the window`. The reading is `confidenceReading` and `formatConfidenceReading` in `src/provider-confidence.ts` and is pure, so posting it daily is a later wiring. a11ign/a11ign#4748, use 1 and 2 of a11ign/a11ign#4627.

## 0.121.0

### Minor Changes

- 4b8aad9: A claimed worker that stopped mid-task (`idle` or `done`, a claim naming a branch, no open pull request, no pending check and no declared wait) is now woken with a "continue" order after 10 minutes, measured from 912 sessions' own turn gaps (a healthy wait's 87.7th percentile; the rule's own answer, about 93 minutes, is above the 10-minute ceiling the row set, so the cap binds). A holder with a pull request keeps the 45-minute clock and the no-progress clock is unchanged. A session that restarted is told once that its background tasks are lost, detected by its agent-session id changing in `herdr agent list` (the claim comes before the process starts, so "started after the claim" would fire on every fresh start). Each stall nudge appends one `claimed-worker-stalled` line to the failure ledger, ref `<session>/#<row>/<nudge time>`, and a recorder that fails is reported and never stops the tick. a11ign/a11ign#4437.

## 0.120.0

### Minor Changes

- 2705896: A routing is ONE counted decision in the decision log, whichever shape wrote its lines (a11ign/a11ign#4754, use 1 of #4627). `decide` wrote a request line with no `outcome` and `recordOutcome` wrote the line that had one, so 75 of the 161 `model-routing` lines read `outcome: None` and a reader counting by outcome counted each routing twice. The request line now carries `outcome: "asked"` (nothing has come of it yet), so every line has an `outcome`; the two lines stay two, because `class-match` records a human's keep or removal days later in another process and a single line written at outcome time would leave nothing for a decision that never got one. `decisionsIn(lines)` is the one reading that counts a routing once over the old shape (a request with no `outcome`) and the new alike, pairing by `use`, `id` and file order; an outcome line with no request (an override, a use switched off) is a routing of its own, and a request never closed reads `asked`. Lines already in the log are not rewritten and still parse, `readAnswer` and the request line's `answers` are untouched, and the header of `decision-provider.ts` names the two line shapes. A reader that took `outcome !== undefined` to mean the outcome line must now also check `answers === undefined` (`engineer-route.test.ts` did, and says so).

## 0.119.0

### Minor Changes

- d8f6ff7: The listener records the chat id of a channel the bot is added to, and `messaging:chats` prints it without the token in sight (a11ign/a11ign#4743, #928 row 5 of 5). Telegram allows one `getUpdates` caller, so only the listener can see the `my_chat_member` and `channel_post` updates a channel produces. `ALLOWED_UPDATES` now asks for both; `inbound.ts` classifies them as a chat notice, which is recorded once per chat as a `chat-seen` ledger line (`{chatId, type, title}`, nothing from a post's text) and is never delivered as a chairman message or a command. A notice is a new `noted` action rather than an `ignore`, because the listener leaves a group, supergroup or channel an `ignore` names. `messaging:chats` reads those lines and prints each chat's id and type; it imports neither the configuration nor the secret, so the token file's path and contents are not reachable from it.

## 0.118.1

### Patch Changes

- 8f40c01: A Haiku-tier worker's `--effort` is read from the ordinary worker profile (`profileFor("ready-row-unclaimed")`, `high` today) instead of being a second typed constant, so the #4382 trial changes the model and nothing else, and a change to the Sonnet workers' effort moves the Haiku one with it. `haiku-tier.test.ts` asserts a Haiku launch and an ordinary launch for the same cause carry the same `--effort`. The model, the autocompact window and the switch are untouched. agent-org#468.

## 0.118.0

### Minor Changes

- 2fbbea7: Every chairman message now declares who it is for, and the sender routes by it (a11ign/a11ign#4742, row 1 of 5 of the split of the one chairman chat). Each messaging kind carries an `audience`: `request` and `stall` are an `ask` (they need the chairman), and `incident`, `summary`, `release`, `milestone` and `watch` are an `announcement` (told to him, asking nothing). A kind with no audience is refused at send, with a ledger line naming the kind (`alert not sent: kind "<kind>" declares no audience`), and is never defaulted.
  
  `messaging.announcementsFile` is a new, optional key of `.agent-org/project.json`: a secret reference like `chairmanFile`, holding the chat id of a one-way announcements channel. Absent, both audiences go to the chairman chat exactly as before. The Telegram provider takes `announcementsChatId` and routes an announcement there; it refuses `actions` on an announcement, and `replyTo` into the channel, so a message that needs an answer cannot reach it. `provider.send` takes `audience` and returns the audience it applied; `capabilities.destinations` says whether a provider has one destination or two, and `runProviderConformance` holds a provider to all of it. Nothing reads `announcementsFile` into a running watcher yet: that wiring is a later row of the split.

## 0.117.0

### Minor Changes

- 50f99c6: A persistent seat's roster entry may declare `model`, `effort` and `autocompact`, and the seat launcher starts the seat with them (a11ign/a11ign#4740, the chairman's direction on #4627: a restart of the liaison threw away his `/model claude-haiku-5-5` and `/effort high`, because a seat started with the fixed `SEAT_START_FLAGS`). `persistentEntries` returns the fields with the name and brief; `startSeat` takes `--model` and `--effort` from them when present and adds `--autocompact <n>` only when `autocompact` is present, every other flag unchanged, so an entry declaring none starts with the argv it always had. A malformed value (a model that is not an id, an effort outside `low`..`max`, a window that is not a positive whole number) is a `SEAT NOT STARTED <name>: roster entry <name>: <field> ...` line for that seat only, never a default and never a throw that would stop every seat. `autocompact` is the WINDOW `--autocompact` takes, which compacts about 35,000 tokens below it, so a Haiku seat declares `HAIKU_AUTOCOMPACT_WINDOW_TOKENS` (130,000, a trigger at 95,000), not the 90,000 in the direction (a trigger at 55,000, under the liaison's current 59k).

## 0.116.9

### Patch Changes

- e5dae36: `row-claim claim`, `dispatch`, `decline` and `conflict` with `--tracker=<key>` now write the keyed tracker: the row is read from its repository, its labels are made and set there, its claim record is commented there, and its card moves on that tracker's own board (one `item-edit` and no snapshot; a tracker that declares no board is claimed with labels alone and says `no board declared for tracker <key>`, never the first tracker's card). The worktree is made from `host.json`'s `clones.<key>` with `git -C`, so the process's directory no longer decides which repository's `origin/main` it comes from, and a keyed claim that stops half-way is undone in the same call, the error saying what was and was not undone. A keyed row's `blockedBy` refusal names the repository (`a11ign/agent-org#12`). The first tracker's claims make exactly the calls they made before. a11ign/a11ign#4737, agent-org#575.

## 0.116.8

### Patch Changes

- 5367d9b: Every routing record now carries its reason on the line a person reads (a11ign/a11ign#4736). The decision log's outcome line is `route <route> via <via> (<why>)`, and the work tick's `routed ...` journal line prints the same text: for a `fallback` the provider's own failure (the switch off, no provider declared, the state too large, the API's HTTP status, a timeout, an answer under the floor with its value and confidence, a malformed answer), for `refused` what refused the row, for `override` the label and, when Haiku was refused, the refusal, and for `jev` the answers that composed the route, an answer not given saying why. A `tier:haiku` refusal reads `tier:haiku was refused: <why>`. A test per `via` pins the line, and a named case pins that a fallback after the API's HTTP 422 carries the failure's text rather than `a small row`.

## 0.116.7

### Patch Changes

- aa02ffe: Model routing's provider call is no longer rejected with HTTP 422. `wire()` (`src/decision-provider.ts`) sent the `score` question as `{type, instructions}`; the API requires `criteria`, an ordered array of level descriptions, and one invalid question rejects the whole request, so all 15 routed starts on a11ign fell back (`"via":"none"`, reason `the API answered HTTP 422`) while the journal read the same as before the switch. A `score` question now carries its five `levels` and sends them as `criteria`. The API scores a level by its position from zero and answers fractionally (`0.04` for the first level), so `readAnswer` rounds to the nearest level and moves it onto the 1..5 scale the callers use; a position that rounds outside the five levels is still malformed.
  
  A fallback now says why where the log can be read: the `route … via fallback` outcome line (and the journal's `why`) carries the reason (switch off, no provider, HTTP error, timeout, state too large, malformed answer), a `jev` route held to Sonnet/high lists the answers not given and why, a refused row says what refused it, and a switches file that exists and cannot be used says so instead of reading as a use that is simply off. A test pins the wire: the posted body is validated against the API's schema with the recorded 200 as the fake's answer.

## 0.116.6

### Patch Changes

- ace8892: The DORA reading asks a repository's ancestry of its declared clone (`clones` in `host.json`, read through `$AGENT_ORG_HOST`) with `git merge-base --is-ancestor` and `git rev-list`, after one bounded `git fetch --tags origin` when the clone lacks a commit, and keeps GitHub's `compare` as the fallback for a repository with no clone or a clone that still lacks the commit. The reading carries `ancestry` (`clone`, or `github compare (<why>)`) and the retro prints a line when the fallback was taken, so `a11ign/agent-org`'s lead time is a number and not `unknown` for a range of 1,341 commits. a11ign/a11ign#4690.

## 0.116.5

### Patch Changes

- ea16b55: A review whose `state` is `DISMISSED` is no longer the standing verdict. `verdictBearers` (`src/review-verdict.ts`) read a review's body and never its state, so a refusal that had been ruled wrong and dismissed stayed the newest verdict at its head: `settledVerdictOrder` kept ordering the author to rework what the ruling said was not owed (`verdict-not-convinced`, 48 STUCK lines in 3 h on agent-org#579), and the no-verdict path that asks for a fresh review never fired. A review with no `state` field still counts, and a refusal that is not dismissed (`CHANGES_REQUESTED`) still reads `not-convinced`.

## 0.116.4

### Patch Changes

- 6a59ef2: The retro's "Claim-stall voidings" counts only the claims that stopped moving (`stalled`, `gone`). `releaseStats` counted every release but `merged`, so a declared wait, a block or a closed row moved the headline number (2026-10-10 read 20, of which one was a stall). Those releases are now reported beside it as `otherReleases`, and `RELEASE_REASON_KINDS` classifies every reason in `ReleaseRequest["why"]`. a11ign/a11ign#4689.

## 0.116.3

### Patch Changes

- 3f51546: The DORA reading and the release-behind-main detector now agree on what a releasable change is: a test file or a changeset under a releasable path is not one, and a pull request whose body carries a `no-release:` reason is not either. A test-only merge to a repository whose tests live under its releasable path (`documents`, `screenreader-fleet`) no longer reads as a missed release or inflates the lead time. a11ign/a11ign#4688.

## 0.116.2

### Patch Changes

- 0c65b72: The spawner names a spare for a row of another tracker. A pool order for `a11ign/agent-org`'s row 481 carries `engineers/ready-row-unclaimed/agent-org#481`, which `rowOfOrder` read as no row at all, so no engineer was ever started for the machinery's own rows. The order's key and number are now read together; the spare is named `worker-agent-org-481` (the name `row-claim`'s `claimNames` gives the same claim, never equal to the first tracker's `worker-481`) and the roster, `withSpareInstances`, the teardown and `isLiveSession` recognise it, for a key the project declares. The `blockedBy` edge and B4's open pull requests are read in the keyed row's own tracker and the refusal names that repository; the claim is made from the keyed clone with `--tracker=<key>` and `wt-<key>-<n>`, and the engineer's order says which repository the row is in. The first tracker's names, readings and claim lines are unchanged. a11ign/a11ign#4685, mirror of a11ign/agent-org#515.

## 0.116.1

### Patch Changes

- 8b3d28b: An `answer:<session>` label is no longer added to a closed row, or to a row whose newest comment asks that session nothing (a11ign/a11ign#4679). The board-truth handoff writer (`readProseAndOrder`) re-raised handoffs already answered and cleared on every edition day: 56 labels landed on closed and answered rows in one minute, each waking its owner with nothing to answer. It now asks `answerLabelRefusal` first, which also refuses a label already given since the newest comment and a row it could not read, and says each refusal on the log.

## 0.116.0

### Minor Changes

- ce0f592: Manager-wake triage asks five atomic yes/no questions over structured order fields and composes the route in code, where #4385 asked one broad `wake|digest|drop` question (69% of its answers sat under the 0.7 floor). The provider sees only `cause`, `causeKey`, `session`, the minutes since the same causeKey was last delivered to the same seat, whether main is red, and whether a chairman direction is attached; never the order text. Questions: asks something only this seat can answer; repeat of something delivered in the last hour; names a red main; names a chairman direction; informational only. Code composes: a red main or a chairman direction always wakes (and, when the state already says so, asks nothing); a repeat inside the hour, or informational-only that asks nothing of this seat, is digested; otherwise it wakes. No provider, no key, `wake-triage` switched off, a refusal, a timeout, or an under-floor answer takes the question's own fallback, which wakes, so the deterministic behaviour is every order wakes. `"provider": "none"` still returns the orders untouched and writes nothing, byte for byte. A held order that is offered to the same seat again within 24 h of its delivery gets one `outcome` line, `needed-action: true`, labelled a PROXY. a11ign/a11ign#4631.

## 0.115.1

### Patch Changes

- 869c5cb: `src/review-depth.ts` adds the review-depth seam: `reviewDepth` answers `light`, `normal` or `full` for a pull request, as data. A workflow, an auth or token path, `SECURITY.md`, `.claude/rules/` or a closed row's gate-bearing path is `full` by code with no question asked; otherwise three atomic questions over a trimmed state go to the decision provider, and no provider, a refusal or low confidence is `normal`. Nothing calls it yet: the reviewer's order in `wake.ts` is a follow-on. a11ign/a11ign#4635.

## 0.115.0

### Minor Changes

- b0386d7: A Haiku start that fails CI twice, or reaches its turn or compaction cap, is restarted on Sonnet at high effort, once per row (a11ign/a11ign#4630). `src/engineer-escalation.ts` is the pure `shouldEscalate({ model, ciFailures, turns, compactions }, caps)`: caps are 2 distinct red pull request heads, 10 compactions (the stop rule's) and 300 turns (measured on the local trace store, the author's choice), a Sonnet start or an unknown model never escalates, and a figure that could not be read never fires. The tick reads each live Haiku start's claim record and transcript in `performEscalations`, closes the Haiku pane, records an `escalation` line in the claim-orders record (which is what makes it once per row and survives a restart that died half way), writes a `use: model-escalation`, `via: none` decision-log line and a row comment, and respawns through `spawnWorker` with the claim neither released nor re-won and a line in the brief saying why. The `arm` line now carries the `model` the worker was started on; workers armed before this change lack it and stay. The row keeps `tier:haiku`. No provider and no network.

## 0.114.1

### Patch Changes

- 7bff816: `pr:hold --until="closed #N"` is refused when #N is open, carries neither `in-progress` nor a `session:` label and has no open pull request closing it: the condition cannot come true while nobody is working the row, so the held pull request would sit green until somebody happens to claim it. The refusal names `--until=manual` as the counted, 4-hour alternative and is made before any label or comment is written. An unreadable target is taken as before (absence is not proof), `manual`, `merged` and the other waits read no row, and a release reads none. `idleHoldIncident` (class `hold-on-idle-row`) reads a hold already in force on such a target as an incident once more than 15 minutes have passed since the later of the hold and the target's last change, with a key stable for the life of the hold; the gate does not call it yet. a11ign/a11ign#4661.

## 0.114.0

### Minor Changes

- 1ab8163: A fixed measurement (`count X at time T`) is a scheduled script, not a held session: a row that declares `Reading-script:` (one allowlisted command to start, `git worktree list | wc -l`), `Reading-checkout: <name>` and its `Reading: <n> at T` schedule has the next due reading run and posted back as `Reading <n> posted` plus `Reading <n>: <value> (<command>, <timestamp>)`. A script outside the allowlist is refused with the reason and never run; an optional `Reading-expect:` bound is only said on the row. The module is the pure runner (`src/scheduled-reading.ts`); installing it on the tick is a follow-up. a11ign/a11ign#4639.

## 0.113.1

### Patch Changes

- 4d820c5: `wake` tells a `priority:chairman` row when the claim would refuse it (a11ign/a11ign#4524, the amended half). A chairman row refused at B4 (or by its `blockedBy` edge) produced a journal line only a reader of the whole journal found: four ticks of `UNDELIVERED ... #4629 would be refused at the claim by the file-overlap check (B4)` on 2026-10-09 were read as plain orders served first. `spawnClaimability` now writes the refusal, naming the overlapping pull request, once on the chairman row (a marker per row and cause; a failed write is said and retried). When that pull request is in the merge queue the line is a wait that names it (`#N waits for #P ..., which is in the merge queue`), the row is told once, and `splitRefusals` files it as DEFERRED for up to an hour (`MERGE_QUEUE_WAIT_LIMIT_MS`) instead of UNDELIVERED, so it no longer makes the tick exit ATTENTION. B4 is not bypassed. A plain row's refusal is unchanged and the merge queue is not read for it.

## 0.113.0

### Minor Changes

- 426f090: `matchFailureClass(incident, index, deps)` (`src/class-match.ts`, via `classifyIncident` in `class-repeat.ts`) asks which known failure class an incident belongs to, as a `choice` through `decide` (use `failure-class-match`), so a defect nobody labelled to a class is still counted (a11ign/a11ign#4437). The provider sees only the incident's `kind`, title and the first line of its cause, and each class's `id`, `name` and `guard`; with more than 12 classes it is asked guard first, then id. The deterministic fallback is an exact match of `kind` on a class's `id` or its new optional `kinds` list in `failure-classes.json`; a confidence under the floor, a refusal, no provider, no key or the use switched off all take it, and an incident it cannot place is `none-of-these` and gets no label. `recordLabelOutcome` appends whether a human kept or removed the label to the decision log. a11ign/a11ign#4633. The gate reaches it through `liveClassRepeatIo().match`: closed `defect` rows with no `class:` label are remembered (3 a tick) and handed to a detached child that asks and applies `class:<id>`, only on a host with a `jev` provider and `failure-class-match` switched on in `.agent-org/decisions.json`.
- c4fe32a: `row-file` asks the decision provider whether a new row duplicates an open one. Code chooses the open rows whose titles share at least half their words with the new title (the board-truth audit's own measure, at most five), and the provider is asked three atomic questions per candidate over both titles and both Region lists, never a body: the same change, the same defect, or one supersedes the other. A `same change` or `same defect` above the confidence floor REFUSES the filing, naming both rows; `one supersedes` is a warning line. The way out is `--distinct-from=<n>` on the filing, recorded on the new row as `Distinct-from: #<n>`. With no provider declared, no key, the use switched off in `.agent-org/decisions.json` (absent means off), a refusal, a timeout or a confidence under the floor, nothing changes: `row-file` takes the exact-title rule (#4294) as before. The decision log records each refusal and whether `--distinct-from` followed it. a11ign/a11ign#4634.

## 0.112.0

### Minor Changes

- 2105b50: A new engineer's model and effort are routed per row (`src/engineer-route.ts`, called from the tick before delivery and read by `tierOfRow` in `wake.ts`). Five atomic questions (mechanical, across subsystems, debugging an unknown failure, does the Acceptance cover the Done-when, a 1 to 5 complexity score) go through `decide` under the `model-routing` use, and the pure `composeRoute` turns the answers into Haiku/high, Sonnet/medium or Sonnet/high. With no provider, no key, the use off, a refusal, a timeout or an answer under the floor, a Region of at most 3 files with a command Acceptance gives Sonnet/medium and anything else Sonnet/high; the fallback never picks Haiku. A `tier:haiku` label and a row `tier:haiku` would refuse (`lane:ceo`, `needs:chairman`, a `.github/workflows/` Region, no command Acceptance) are decided before the provider is asked, and `haiku-tier.json` still stops Haiku starts. Every route is a decision-log line. a11ign/a11ign#4629.

## 0.111.0

### Minor Changes

- 8059ad4: A build row that closes on its pull request's merge files its verify row in the same turn when its Done-when names a live reading (a `future-time` item, #4640's classifier): `Verify <title>` with that one item, a `Not-before:` placed from the item's words and the merge, a blocked-by edge on the build, the build's lane, `out-of-release` and milestone, and a sub-issue link under the build's epic, so the epic counts the build done when the verify row closes. A build with no live reading files nothing, and a second merge or a re-run files no second row. a11ign/a11ign#4641.

## 0.110.1

### Patch Changes

- 0298173: The board-truth audit no longer raises the row of record as the duplicate. `duplicateOf` accepted a twin when it was closed OR lower-numbered, so an open row with a CLOSED row filed after it (the usual shape: the later row is the duplicate and was closed) was asked to resolve a pair already resolved. A twin now counts only when its number is lower than the row's, open or closed; the later row is raised when IT is open. Seen 2026-10-09: #4535/#4537/#4539/#4541 against #4536/#4538/#4540/#4542, and #4623 against the closed class row #4624, whose order to `product-manager` sat deferred ("is working") for over an hour. a11ign/agent-org#507.

## 0.110.0

### Minor Changes

- d0b8687: A row can declare a multi-reading schedule as `Reading: <n> at YYYY-MM-DDTHH:MM:SSZ` lines, and `waitingOn` (given the row's `comments`) reports the next reading with no `Reading <n> posted` receipt as the row's date wait, superseding `Not-before:`; when the last receipt lands the wait is gone. A row with no `Reading:` line, or a caller that passes no comments, gets today's answer. The gate's row listing does not carry comments yet, so wiring them in is a follow-up. a11ign/a11ign#4638.

## 0.109.3

### Patch Changes

- 9d9bd05: `src/ci-failure-class.ts` classifies a red pull request's failure as own defect, flaky, another repository changed or infrastructure, and names its route (owner, one rerun, a cross-repo incident, a rerun after the reset). It asks the decision provider (use `ci-failure-class`) over the trimmed error lines and code-computed facts, and takes the deterministic rule with no provider, no key, the use off, a refusal or a confidence under the floor. Nothing calls it yet: the `work-gate.ts` call site is its own row. a11ign/a11ign#4632.

## 0.109.2

### Patch Changes

- aaa583c: `ownerOfPr` has an `owner-gone` rung between `dependency-bot` and `ceo`: a pull request whose `session:` label names an ENDED session and whose every named row is closed is owned by `product-manager` (`DEAD_OWNER_FALLBACK`), not the `ceo` rung. It is a real rung, so `unresolvedOwnerEvents` does not record it as `owner-unresolved`. `pr-owners.ts` puts the fact `closingRowsClosed` on the PR beside `labelEnded` (false for an empty open-rows read or a PR naming no row), so `ownerOfPr` stays pure, and the shared-file order words the owner-gone seat as such. a11ign/a11ign#4644.

## 0.109.1

### Patch Changes

- 0d3f95b: The gate's closed-answer-rows read says "none" for a repository with no `answer:` label. `gh label list --json` prints ZERO BYTES, not `[]`, when nothing matches, so `readClosedAnswerRows` threw on `JSON.parse("")` and returned `null` -- a refusal -- and the tick printed `NOTE: could not read the closed rows that still owe an answer` on every tick since a11ign/agent-org became a declared tracker (325 ticks by 2026-10-09T20:40Z). An EMPTY stdout is now no labels (`[]`); text that does not parse, a non-array and a thrown `gh` stay `null`, so the day a closed agent-org row owes an answer the line still means what it says. a11ign/agent-org#472.

## 0.109.0

### Minor Changes

- 06c7c86: `row-file` refuses a body whose `## Done-when` has an item the row cannot finish through: one naming a future time (`on day 3`, `after 2026-10-12`, `in three days`, a timestamp after the clock), a seat's or the chairman's act (`ceo approves`, `confirmed by the chairman`), or another row's outcome (`once #4438 merges`). The refusal offers the split: the second row's Done-when and the `Not-before:`, the `answer:<session>` or `needs:chairman` label, or the `--blocked-by` it would carry. A wait already carried as data on the row (a `Not-before:`, a readable `Waiting-for:`, a `Waits-on-done-when:`, a `--blocked-by` edge, an owner label) is not refused, and neither is a row, a seat or a date that is only cited. `promote` does not run the check yet: it cannot see the live blocked-by edges. a11ign/a11ign#4640.

## 0.108.0

### Minor Changes

- 7c33c23: The daily retrospective reports a claim that sat idle more than 60 minutes with no open pull request, or whose pull request has nothing pending (no check running, no reviewer asked, not approved, no evidence label, no hold), as a `row-not-finishable` incident: it prints the count and the first three refs, and records each in the failure ledger once per idle run. The idle decision is `idleClaimantReading`'s own, so a holder with a declared wait is never one, and the threshold is the named `IDLE_CLAIM_INCIDENT_MINUTES = 60`. a11ign/a11ign#4642.

## 0.107.1

### Patch Changes

- d51e3ef: The gate releases a claim whose only remaining step is a wait the holder cannot finish through, when the holder holds nothing. `clockReading` returned `waiting` for any declared wait (a future `Not-before`, `answer:<another session>`, `needs:chairman`, a `Waiting-for:` on a row) and left the claim standing, so an engineer slot and its Region were held for hours or days (`worker-3870` held #3870 for a reading due a day later). Such a claim now reads `release` with the new `why: "wait"`, by the same `workAtRisk` predicate release (8) uses for an open `blockedBy` edge: a dirty tree, an unpushed commit, an unreadable tree or an open pull request keeps today's reading, and `fleet-hold` (the holder's own wait) is not released. The release comment names the wait; the row's wait field stays on it, so the gate offers it again when the wait clears. a11ign/a11ign#4637.

## 0.107.0

### Minor Changes

- 17a1f9a: `decide(use, state, questions, deps)` (`src/decision-provider.ts`) is the one interface every use of the structured-decision provider goes through: atomic `choice` and `score` questions over a trimmed state, a switch per use in `.agent-org/decisions.json` (absent or malformed is every use off), a deterministic fallback per question that also replaces any answer under its `minConfidence`, and an append-only decision log beside the wake ledger with `recordOutcome` for what came of it. It never throws and never asks when the use is off. `triage-provider.ts` keeps the one Jev client (now `askProvider`, many questions per call) and `triageOrder` is `decide`'s first caller with its signature, requests and answers unchanged. a11ign/a11ign#4628.

## 0.106.7

### Patch Changes

- 1c68ffd: `ownerOfPr` has a `dependency-bot` rung (a11ign/a11ign#4624): a pull request opened by Dependabot or Renovate (`app/dependabot`, `dependabot[bot]`, `app/renovate` ...) is owned by `ceo` BY NAME and no longer reads as "nobody could be named". #4386 stamped agent-org's own pull requests from their row and left a pull request no session ever claims untouched, so a11ign/a11ign#4470, #4471 and #4472 (Dependabot, opened an hour after #4386 closed) each landed on the `ceo` rung and were recorded as `owner-unresolved`. A `session:` label on such a pull request still wins; the order's words say a dependency bot opened it, not that its owner is unknown, and the recorder and the resolver-defect flag (both keyed on the `ceo` source) no longer see it.

## 0.106.6

### Patch Changes

- 5f60dd1: The tick names a row shelved by a pull request that closes a row waiting on it (`src/b4-cycle.ts`, a11ign/a11ign#4625). `blocking-impact: DEADLOCK #4516 is shelved by control#32, which closes #4575, which waits on #4514, which waits on #4516: no tick will clear it` is printed once per such shelving, and that row is counted out of the `nobody is known to hold` line instead of being printed there as well. The detector reads only what the gate already read (the open pull requests' `Closes` and the open rows' `blockedBy` edges, closed blockers ignored), through `resolverOf`'s new `waits`; no new call.

## 0.106.5

### Patch Changes

- b02987b: `host/gh` no longer empties the whole read cache about every 5 seconds. A call counts as a write only when it writes: `auth git-credential` (the helper behind every `git fetch` and `git push`) and an `api` call whose named method is GET (`--method GET`, `-X GET`, `-XGET`; `-f`/`-F` are then query parameters) leave the store alone, while a method that is not GET, a body flag with no method, and `--input` still drop it. A real write drops only the repository it names (`-R`, `$GH_REPO`, or the `repos/<owner>/<repo>` of an `api` path) and the reads that named none; a write that names no repository still drops the whole store. Entries are now named `<repository>~<key>`. a11ign/a11ign#4148 part 6, from the measurement in #4616 (561 store-dropping calls in 41.9 minutes, `read-cache/e/` holding 0 entries).

## 0.106.4

### Patch Changes

- 4afe46c: `org-health` no longer prints `class-repeat UNKNOWN -- unknown class` every tick for the failure ledger's two counters, `unclassified` and `unidentified-caller-order` (written by `prompt:session` per order). `groupByClass` leaves them out, so they are neither a stranger nor a candidate for a `Failure class … repeated` row; a ledger key that is neither indexed nor a counter is still a stranger and still reads `UNKNOWN`. a11ign/a11ign#4618.

## 0.106.3

### Patch Changes

- 420bf76: The repeating-lines allowlist knows a keyed `SHELVED row` (a11ign/a11ign#4617). `SHELVED row agent-org#460: blocked by #458 -- ...` is the same state as `SHELVED row #N: ...` and was offered to every `repeating-log-line` wake because the entry matched only the unkeyed spelling; it now matches an optional key before the `#`.

## 0.106.2

### Patch Changes

- f5a3bff: The work gate files a failure-class row in the tracker the class index lives in (`--tracker=`, the home tracker's empty key) instead of a11ign/agent-org, where neither the `Self-healing org` milestone nor the `class:` labels exist and the create was refused every tick; and `refusalOf` logs the first stderr line that is not the launch-override notice, so a real refusal is no longer logged as "launched outside a linked worktree, proceeding anyway" (a11ign/a11ign#4615).

## 0.106.1

### Patch Changes

- d9bb9de: `wake` now honours `startFresh: true` on an order (a11ign/a11ign#4524, reopened). The gate has put it on a `priority:chairman` row's order since agent-org#518, and nothing in the spawner read it, so a chairman row waited on `UNDELIVERED ... no engineer is idle and allowed to claim` for five ticks. When no engineer is idle, such an order now starts a fresh engineer past the two PACE limits, `MAX_SPAWNS_PER_TICK` and the host-load refusal (`startsFresh`, only for a pilot order). The memory floor, the claim's own checks (B4) and the row-named address (`worker-<row>`, so at most one per row) still bind.

## 0.106.0

### Minor Changes

- f7fc195: A row that declares a `Sweep:` runs under the sweep protocol (`src/sweep-window.ts`): while it is claimed `row-claim` refuses any other claim whose Region shares a file with the sweep's, naming the sweep row and the minutes left; a sweep with no pull request 15 minutes after its claim is reported stalled on the row; CI-fix time is boxed at 60 minutes from the pull request opening, after which the window is released, the overrun is recorded as `sweep-overrun` and the holder is told to revert or split; and `row-file` refuses the session holding a claimed sweep a follow-up row into the sweep's area until the merge (a11ign/a11ign#4603, lock-gridlock fix 2 of 4).

## 0.105.3

### Patch Changes

- 8a043e5: A spawned engineer's order, and every later wake for its claimed row, carries `your claim blocks N rows (#a, #b, ...)` when the gate has rows shelved behind the holder (`src/blast-tail.ts`, a11ign/a11ign#4605, fix 4 of 4 for the lock-gridlock class). The line is the third tail on the order beside `calmTail` and `tripsTail`, and it is read from the record the count wrote (`blocking-impact.json` now keeps the last tick's holdings for every holder, below the incident threshold too), never recounted. Nothing shelved, or a record more than one missed tick old, prints nothing.

## 0.105.2

### Patch Changes

- b73e7d3: The failure ledger records a keyed repository's red `main` as a `main-red` event, as it already did the primary's (a11ign/a11ign#4475, move 1a of #4437). `scopeTick` now returns the `trunkRed` reading it already holds, `recordTickFailures` takes one per keyed scope (`keyedTrunkReds`) and turns each into a `main-red` line whose ref is the run's URL, which names the repository, so two repositories' reds are two refs and the same red run read on two ticks is one line. A green or unreadable `main` (`null`) and a scope with no code repository (`undefined`) append nothing, and the primary's line is unchanged. No second ask of GitHub: the reading is the one `otherScopeTicks` made for the scope's order.

## 0.105.1

### Patch Changes

- 32f3a6d: The gate counts the rows it shelves behind each holder, per tick and over time (`src/blocking-impact.ts`, a11ign/a11ign#4602, fix 3 of 4 for the lock-gridlock class). `BLOCKING_MIN_ROWS` (5) rows shelved for `BLOCKING_MIN_MINUTES` (30) minutes, without a break of more than 10 minutes between ticks, is an incident, raised ONCE per holder per episode: a `lock-gridlock` event in the failure ledger (ref `<holder>@<episode start>`, so a second episode is a second ref and the class can repeat), a comment on each held row, and a `ready-row-unclaimable` order to the holder reading `you are blocking N rows; land, split or release` and listing the rows. The record is `blocking-impact.json` in the state directory; the daily retrospective reads it and prints `Top blocker`, the holder with the most row-minutes in the window, or `unknown` for a record it could not read.

## 0.105.0

### Minor Changes

- 03e8d05: `row-file` measures a new row's Region at filing and refuses one that expands to more than 20 files or overlaps more than 5 open rows and pull requests, unless it is split or declares a `Sweep:` line (a11ign/a11ign#4601, lock-gridlock fix 1 of 4).

## 0.104.2

### Patch Changes

- 0261555: The gate no longer orders a worker to fix a red pull request whose row waits on an open native `blockedBy` edge, until the head changes or the edge closes. A wait carried as DATA excused nothing (only a `hold:*` label did), so lab#49 at `a5b63eaf` was ordered 6 times against a cap of 3 and `STUCK ... delivered 6 times` repeated for 63 minutes. `withWaitingEdges` (`work-gate/pr-waits.ts`) stamps `waitingOn: { edges, head }` from the rows already in hand, `head` being the head the wait was first seen at (kept in `pr-waits.json`, forgotten the tick the edge is gone), and `failingChecksOrder` asks `isWaitingRed` beside `isHeldRed`. A push is a new head and the order is emitted again; a closed edge ends the wait; `endedRuns` writes `RESET` for the key that stopped. a11ign/a11ign#4606.

## 0.104.1

### Patch Changes

- f26f4a4: The declared copies in `src/lib/` all name an original that exists, so `copies-drifted` reads `clear` over the 19 of them and not `unknown`. `cli-flags.ts` named `packages/worker-fleet/src/cli-flags.ts`, which left the workspace in a11ign/a11ign#3504, and now names `scripts/cli-flags.ts`; seven copies (`ci-changed`, `isolation-gate`, `test-memory-cap`, `tree-wide-guard`, `walk-scope`, `walk-scope-discovery`, `worktree-resolution`) took the original's last commit and a recounted allowance, their only differences being JSDoc against TypeScript annotations and one renamed path. a11ign/a11ign#4582.

## 0.104.0

### Minor Changes

- 843fb11: Every source file is `.ts`, run by `node file.ts` with no loader. The 110 held-back `.mjs` under `src/` were renamed (history kept), `tsx` left `dependencies`, and `engines.node` is `>=24`, so Node strips the types itself (`process.features.typescript` prints `strip`). The six units (kernel-reboot, otel-receiver, shadow-window, tmp-prune, trace-publish, work-tick) name `%h/.local/bin/node` and a `.ts`, and the work-tick `--import=` preload is `src/lib/crash-exit.ts`. The `bin` and every `exports` entry name a `.ts`, and `@a11ign/toolchain` stays a dev dependency. Node refuses to strip types under `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`, measured on 24.21.0), so the tool runs from a checkout outside it, through `host/agent-org`; a copy installed under `node_modules` can be read but not run. a11ign/a11ign#4389.

## 0.103.0

### Minor Changes

- 3356070: The gate offers Ready rows in one declared order (a11ign/a11ign#4524): a `priority:chairman` row first, then `priority`, then the project's milestone ranking, then the oldest. A `priority:chairman` label counts only when the tracker's history shows a login in `CHAIRMAN_LOGINS` added it (any other actor's is ignored, said on stderr and reported to `ceo`), and its order carries `startFresh: true` for the spawner. `priority` now also overrides the product-share floor, which binds plain rows only. A chairman row is no longer shelved by B4 against a holder that is not itself a chairman row: it is offered and the holder is told to rebase; a chairman row that is refused is reported to `ceo` with the reason. A project ranks milestones with the optional `offerMilestones` list in `.agent-org/project.json` (a milestone number or title, primary first); absent, rows are ordered as before. The Ready-row read now asks for `milestone`.

## 0.102.3

### Patch Changes

- fdad359: The copies `src/lib/git-sandbox.ts` and `src/lib/tree-wide-guard.mjs` carry their a11ign originals' renamed paths again: the comments name `tree-wide-guards.ts`, `local-import-closure.ts` and `git-env.ts` as the originals now do, and the headers name the originals' current last commits (`a0a4e91c8`, `f3b5c5f59`). `tree-wide-guard.mjs` names ten changed lines, the nine type lines and its one import, which stays `./git-env.mjs` because the tool's own `git-env.mjs` sits beside it. So org-health's `copies-drifted` reading no longer trips on either copy (a11ign/a11ign#4557).

## 0.102.2

### Patch Changes

- f7a753e: A Haiku-tier worker starts at `--effort high`, the same as the Sonnet workers, not `low`. `HAIKU_EFFORT` was the floor of `CLAUDE_EFFORTS`, assumed and never measured; `low` would have confounded the #4382 trial, since a Haiku failure could not be told apart from the effort. The Haiku profile test now pins `high`, and a mutation back to the floor turns it red. a11ign/a11ign#4522.

## 0.102.1

### Patch Changes

- b17e82b: The headers of `src/lib/product-home.mjs` and `src/lib/fixture-symbols.ts` name the `.ts` originals the core renamed them to (`scripts/product-home.ts`, `scripts/fixture-symbols.ts`, a11ign/a11ign#4274), so `readDeclaredCopies` reads both and `copyDriftReading` can answer `clear` for them instead of `unknown` (a11ign/a11ign#4515). Reading them showed the originals gained types: `fixture-symbols.ts` is now byte-identical to its original (header: `NOTHING`), and `product-home.mjs` names a fourth changed line, the `productHome` signature it keeps untyped.

## 0.102.0

### Minor Changes

- 3d28c01: A second occurrence of a failure class files the class row by itself (a11ign/a11ign#4451, move 1b of #4437). `readClassRepeat` now also reads the `failure-ledger` (a class key with two DISTINCT refs is a repeat, the same ref twice is one standing event) and counts those events beside the closed `class:<id>` rows. A class with `guard: null`, or whose newest occurrence is inside `CLASS_REPEAT_WINDOW_MS`, is filed ONCE as a `--kind defect` row through `row-file` (milestone "Self-healing org", label `class:<id>`, every occurrence listed, an Acceptance and an Open-check the row-file validators accept); the filing is remembered in `class-repeat-filed.json` in the state directory, written only after `row-file` landed, so a failed filing is retried and a filed one is not repeated. `org-health`'s `class-repeat` order is kept for `ceo` but now says whether the class row was filed (`was filed as #N`) or REFUSED and why (`THE CLASS ROW WAS NOT FILED: row-file refused (…)`). Filing and the ledger read are opt-in through `ClassRepeatIo`; the work gate passes `liveClassRepeatIo()`.

## 0.101.0

### Minor Changes

- c739a38: The daily retrospective prints the chairman's corrections per UTC day beside the spend pace, with a day-over-day trend (`correctionsPerDay`, a11ign/a11ign#4453). An unreadable ledger reads as unknown, never `0`, and a day before the failure ledger existed has no baseline, so no trend fires for it. `chairman-correction` has no recorder yet (#4452 shipped only the `unidentified-caller-order` proxy), so until one exists the line reads `0` for every covered day and says so; the proxy is not counted as a correction.

## 0.100.0

### Minor Changes

- 4069462: The Acceptance is read from the file a pull request ADDS under `.acceptance/`, falling back to the body (a11ign/a11ign ADR 0044, row 1). The file holds the body's own grammar and goes through the same `acceptanceReport` and `extract*Section` functions; the report prints `ACCEPTANCE-SOURCE: file <path>` or `ACCEPTANCE-SOURCE: body (deprecated)`, and two added files are refused as two `Acceptance:` headers are. `pr:open`/`pr:edit` refuse a diff that adds no file, naming it (`.acceptance/<branch with / as ~>.md`) and writing it from a body that carries an `Acceptance:`; `checkBody` takes `readFile` and a diff's `added` list. `.acceptance/` is exempt from the Region check, `ownedPaths` and B4. The reader is exported as `agent-org/acceptance-file`, and `acceptanceSourceOfThisPullRequest` from `agent-org/acceptance-commands`, for a project's workflow to read the same text the commands come from. `Closes` stays in the body.

## 0.99.0

### Minor Changes

- 4ea173f: A MANAGER's gate order (`ceo`, `product-manager`, `orchestrator`) is asked about by the host's triage provider (`triageOrder`, a11ign/a11ign#4384) before it is delivered, and an answer of `digest` or `drop` HOLDS it (a11ign/a11ign#4385). Nothing is dropped: a held order sits in `triage-digest` beside the wake ledger, rides the same seat's next real order as a `HELD FOR YOUR NEXT ORDER` section, and is delivered alone by the work-tick once its oldest item is 60 minutes old (a quiet tick with a due item is no longer quiet). It enters the wake ledger only when delivered. A worker's or reviewer's order, a chairman-bound one, a resumed one, a `--needs-decision` one and every order with no `cause` are never sent to the provider. Below the host's `triage.minConfidence`, or on any provider error, the order is delivered as before; every asked order leaves a `triage: { route, via, confidence }` line. With `provider: "none"` (the one-line revert), or no `triage` block, nothing is asked or written and delivery is byte-identical; orders held under an earlier setting still ride or flush. The route never labels, comments, edits or sends.

## 0.98.0

### Minor Changes

- 329e654: The gate's product share now follows `adopterFacing`. A Region entry under a `dora` repository the project declares `adopterFacing: false` no longer counts as a PRODUCT row for the engineer pool's 6-of-10 floor (`offeredByShare`, `recordEngineerStarts`), so a sweep of such a repository reads as `org`, is recorded as an org start, and is held back while the share is below the floor and a product row is offerable. A row with any entry under an adopter-facing repository stays product, and a project that declares no `adopterFacing` is read exactly as before. The gate still never idles an engineer to hold the ratio: with no product row offerable it prints `NO PRODUCT ROW OFFERABLE` and offers every row. a11ign/a11ign#4399.

## 0.97.0

### Minor Changes

- 1ac70b4: `prompt:session` records every order it queues or delivers in the failure ledger (a11ign/a11ign#4452, move 3 of #4437): the order's class, from a `Class: <key>` token alone on a line of the text (`unclassified` without one), and `unidentified-caller-order` besides when the caller is not a session herdr lists, the measurable proxy for a chairman-session correction. Identity is never self-declared: a text that says it is the chairman, or names `chairman-correction` as its class, is not recorded as it. `chairman-correction` is written by nothing yet, because the host runs every session as one uid and holds no root-owned file naming the chairman. The ref is `<addressee>/<ms>-<digest of the text>`. A refused append is one stderr line (`failure-ledger: NOT RECORDED …`) and does not change the order's exit code; a refused order is not recorded.

## 0.96.0

### Minor Changes

- e38a66b: `team-access-drifted` can now be told that a team is deliberately kept at another level on one repository. A team in the project's access declaration may carry `exceptions`, `{ "<owner>/<name>": "<level>" }`, and the signal then expects that level there instead of the team's `layer`: a team held to `push` that is meant to stay off a repository (`"none"`) is clear when it holds nothing there and tripped when it holds anything else, so a repository kept off on purpose no longer trips for as long as it is declared. `admin` is still a trip anywhere and is refused as an exception's level; an exception naming a repository the declaration does not list, naming an unknown level or not a map is `CANNOT_TELL` with the reason, never ignored. A declaration with no `exceptions` behaves exactly as before. a11ign/a11ign#4467.

## 0.95.1

### Patch Changes

- 1872630: `pr:open` refuses a bare `Closes #N` in a layer repository's PR opened without `--repo` (a11ign/a11ign#4469, split from #4401). `checkRegion` read the PR's repository from the flag alone and fell back to the tracker, so lab#39's `Closes: #4305, #4372` passed from a lab checkout and B4 shelved #4372 for 71 ticks. With `--repo` absent it now reads the checkout's `origin` (the read `repoFlagHint` already made, now one `originRepoOf`) for the bare-number test only; the tree the Region is read against is chosen as before. The refusal names `Closes a11ign/a11ign#<n>`.

## 0.95.0

### Minor Changes

- d263bf0: A row B4 shelves against a pull request that waits on that row is a circle, and `org-health` says so (a11ign/a11ign#4401). `shelvedCircles` reads the gate's shelving list, the open pull requests and the open rows (no new `gh` call) and names a row whose `overlaps <PR>,` reason points at a PR that is held, parked or red AND leads back to the row by its `Waiting-for`, by `blockedBy` on a row it closes, or by that row's `Waits-on-done-when`; a PR that is unheld and green on the same file is a real collision and is not named, and a PR declaring `Closes` for the row is B4's own-PR exemption and is never shelved. The new `row-shelved-against-the-pr-that-waits-on-it` signal orders `product-manager` and `ceo` the tick it holds (the circle cannot clear itself, so no bound is waited), naming both numbers, the route, and why the PR is not counted as the row's own: `Closes: none`, or a bare `#N` in a layer repository's PR, which names that repository's issue and is dropped (write `owner/repo#N`). A refused read is `unknown`, never clear. `orgHealthNow` reads the shelving list once per tick and hands it to both this reading and `idle-with-open-rows`, and the signal is a `DIGEST` class for `ceo` in the suppression table (its first reader, `product-manager`, is ordered unfiltered).
- 4617631: A failure ledger: `failure-ledger` in the state directory, an append-only log of EVENTS that never become a closed row, one `<classKey>\t<ts ms>\t<ref>` line each, beside `wake-deferral-log` (a11ign/a11ign#4450, move 1a of #4437). `src/failure-ledger.ts` is a leaf with `recordFailure`, `recordFailures` (an event already logged under the same key and ref is not written again, so a red `main` seen by every tick is one line), `parseFailureLedger` (throws on a malformed line) and `repeatsIn` (class keys seen with two or more DISTINCT refs in a window). The work gate's primary tick now records three kinds: `main-red` (the red run, from the `readTrunkRed` reading the tick already makes), `owner-unresolved` (an open pull request `ownerOfPr` could name no one for) and `hand-reroute` (the hand-fix ledger's entries, read at most once a day). A recorder never throws into the tick; a refused append is reported on stderr as `failure-ledger: NOT RECORDED …`. The red `main` of a keyed scope is not recorded yet, and `pr-red`, `worker-excluded` and `chairman-correction` are seeded kinds with no recorder.

### Patch Changes

- 61d0412: `host:check` no longer calls a worker on a `tier:haiku` row "SESSION ON AN UNDECLARED MODEL". `sessionModelDrift` compared every live session with `DECLARED_CLAUDE_MODELS`, which holds Sonnet only, so each Haiku-tier worker (`claude-haiku-5-5` by design) sent a `host-units-stale` order for the intended state. A `worker-<n>` session is now expected on `HAIKU_MODEL_ID` when row `n` carries `HAIKU_TIER_LABEL`: Haiku there is clean, Sonnet there is the finding (naming the row and both ids), Haiku on an unlabelled row is still a finding, and a row that cannot be read keeps the old comparison. a11ign/a11ign#4457.

## 0.94.0

### Minor Changes

- 190770e: `row-file --board=<n> --lane=<owner>` boards an `epic`-labelled row (a11ign/a11ign#4456). An epic has no Region, Acceptance or Open-check, so the claimability refusal it shares with `--promote=` could never let it onto Project 1, `row-off-board` named it every tick, and a human boarded it with raw `gh project item-add`. An epic now skips the body check (and only that: a closed or claimed epic is still refused), boards at Status Backlog with `backlog` and its lane label, and never gets `ready`. `promoteGate` is split into `openUnclaimedGate` and `claimableBodyRefusal` to allow it. The `row-off-board` order now names `--board=<n> --lane=any` for an epic.

## 0.93.1

### Patch Changes

- c35caca: `arm-pr` reads a closed row's labels from the repository the row lives in. `labelArmedPr` and `labelsWanted` asked the PR's own repository, so an `a11ign/agent-org` PR closing `a11ign/a11ign#4386` printed `Could not resolve to an issue` and was armed without the row's `session:` label. Both now read `closedRowReferences(prBody, repo)` through one `readRowLabels`, and a bare `Closes #n` still reads the PR's own repository. a11ign/a11ign#4426.

## 0.93.0

### Minor Changes

- 216298e: `org-health` raises `node-cannot-strip` when the `node` a session's PATH resolves, or any `node` an `ExecStart` of a rendered unit names, does not print `strip` or `transform` for `process.features.typescript` (or cannot be run at all), so a distro Node without type stripping cannot quietly come back (a11ign/a11ign#4390, ADR 0043 Decision 8).

## 0.92.2

### Patch Changes

- f815a4f: The release checks its consumer before it tags (a11ign/a11ign#4412, b of #4407). `release.yml` gains a `consumer-check` job that the tagging job `release` `needs`: it runs `src/public-interface.test.ts` (every declared subpath and name is still delivered), then `src/release-consumer-check.test.ts` against a11ign/a11ign's current `main` (every `agent-org/<subpath>` and name a11ign imports is in the declared list). A red check leaves the tag uncut, so a rename that breaks a consumer, as v0.88.0's `.mjs` -> `.ts` did, is held at the merge and never ships. `release-consumer-check.test.ts` pins the job, its order and that nothing excuses it, with a negative control for each; `release-tag-on-merge.test.ts` and `release-triggers-itself.test.ts` now expect the two-job shape.

## 0.92.1

### Patch Changes

- 1638791: A pull request of another repository than its rows (agent-org's) is now owned by the worker its row names, and the fallback that still fires files its own defect (a11ign/a11ign#4386). `scopeTick` never ran the owner ladder, so agent-org#436 and #437 each ordered `ceo` with `NOBODY COULD BE NAMED` while `worker-4371` and `worker-4384` held their rows. A scope with no tracker of its own now reads its pull requests' owners from the primary tracker's rows: the PR's own `session:` label, then a `Closes`/`Fixes`/`Resolves`/`Row:` line or GitHub's closing reference written `<owner/repo>#<n>` (a bare `#n` there is the PR's own repository's issue and matches nothing), then the row number its branch `agent/<slug>-<n>` ends in; two different claimants are a split, not a guess. A pull request that still reaches `ceo`'s rung while naming exactly one live claimant is a resolver defect: the gate files one `resolver-defect` row and comments on it for each later PR, once per pull request. `pr:open create` refuses, before anything is sent, a PR whose owner it cannot name (no `.a11y-owner` stamp and no row in `Closes` carrying `session:`), where it used to skip the label without a word.

## 0.92.0

### Minor Changes

- 8a67f19: agent-org now declares a public interface, so a project reaches it by a NAME and not by a path under `src/` (a11ign/a11ign#4407). `package.json` gains an `exports` map -- `./acceptance-commands`, `./board-data`, `./board-document`, `./leak-patterns`, `./merge-guard-lookups`, `./newest-check-run`, `./pr-open`, `./project-config`, `./tree-wide-guard`, `./package.json` -- and `src/public-interface.test.ts` pins the list, the names each one must export (the ones a11ign's callers use) and the `bin` subcommands a project runs (`acceptance-commands`, `owned-path-signoff`, `board:document`, `worktree:whose`, `worktree:stamp`). A source file may be renamed or moved freely so long as the `exports` target follows it; removing a declared subpath or a declared name fails the test. Targets are `.ts` or `.mjs`, so a consumer imports them under `node --import tsx` exactly as `bin.mjs` runs its programs. Adding `exports` closes `agent-org/src/...` deep imports through the package name; paths read off the filesystem are unaffected. Minor, because while the version is `0.x` a minor is the level a pinned project reads.

## 0.91.0

### Minor Changes

- 333c788: The `gh` wrapper (`host/gh`) refuses `gh pr create` unless `A11Y_PR_OPEN` is set (a11ign/a11ign#4397), and `pr:open` sets it on its own `gh` child. A raw create skips what `pr:open` does (the session label, the `Acceptance:` and `Closes` check, the Region check), and agent-org#436 was opened that way. **A worker that types `gh pr create` now gets a one-line refusal naming `pnpm run pr:open` and exit 1**; it exits before `gh-real` and before the call ledger, so it writes no line. `pr list`, `pr view`, `pr edit` and every other call are untouched, and a runner (no wrapper, such as the release workflow's own `gh pr create`) is not affected. **`host:install` copies the wrapper, so the refusal reaches a host only when the host operator installs it.**

## 0.90.0

### Minor Changes

- 6602e95: A row labelled `tier:haiku` gets a `claude-haiku-5-5` worker (a11ign/a11ign#4382, the chairman's spend direction of 2026-10-09, part 2: a trial). `spawnClaimer` now answers `tier(claimed)` by reading the claimed row's labels and body, and `spawnInvocation` takes the resulting profile as its fifth argument; a row without the label is byte-identical to before. The Haiku launch is `--model claude-haiku-5-5 --effort low --autocompact 130000`, the window DERIVED in `worker-profile.ts` from a named `HAIKU_PROMPT_CEILING_TOKENS` (100,000, the prompt Haiku 5.5 accepts), a 5,000 headroom and the 35,000 compaction margin, so the trigger lands at 95,000 inside the ceiling and leaves a fresh worker about 30,000 of working room. `src/haiku-tier.json` (`{ "enabled": true }`) is the switch `ceo` flips: `false`, a missing file and a malformed one each give the ordinary profile and log the reason. A `tier:haiku` row that is `lane:ceo`, carries `needs:chairman`, names `.github/workflows/` in its Region or has no Acceptance command gets the ordinary profile and a logged reason; an unreadable row does too. `node src/trace/haiku-tier-report.ts` prints, for `tier:haiku` rows and the other rows closed in the same window, first-pass merge, review rejections per pull request, compactions and cost per closed row (turns per row beside them), each with its n ("n=<k>, not a rate" under 8 rows), and applies the stop rule's conditions (a) to (e) to them.

## 0.89.0

### Minor Changes

- eb4ba6b: The primary milestone holds adopter-facing rows only. A `dora` entry of the project declaration may carry `adopterFacing: false` (default `true`, absent stays absent, any other type is refused), naming a repository whose releasable change reaches no outside adopter. `row-file` then REFUSES an org row filed into the milestone whose description carries `Primary: yes`, naming the Region entry that made it org and the remedy (`--milestone "Out of release" --label out-of-release`); a row whose Region cannot be read is org by `rowKind`'s own word and is refused saying so. `milestoneClockFact` counts only the rows that read as adopter-facing, so a misfiled org row neither holds the milestone alarm quiet nor makes it fire; a row whose Region cannot be read counts as UNKNOWN (the clock reads unknown), never as product, and an `epic` is not judged. Both read one rule, `adopterRowKind`: #3820's `rowKind` over the `dora` repositories not declared `adopterFacing: false`. a11ign/a11ign#4378.
  
  DORMANT until a `dora` entry names `adopterFacing`: a project that declares none is read exactly as before, because without the key `rowKind` alone calls a docs-only Region org (the live declaration reads #4356, the outcome-3 measurement row, as org), and declaring it today would drop a real row from the milestone's count. `ceo` ruled (a11ign/a11ign#4378, 2026-10-09) that #4356 COUNTS, by declaring the one path an outside adopter reads (`docs/unfamiliar-ui-findings.md`) releasable for `a11ign/a11ign`, and NOT by widening the lab's `releasablePaths`; the follow-on declaration row (a11ign/a11ign#4396) carries that.
  
  NOT changed: the #3820 product share (the 60%) still counts by `rowKind` over every `dora` repository other than the tool, so `toolchain`, `control` and `lab` rows still count as product there. `ceo` ruled it SHOULD follow `adopterFacing`, in a separate row after a11ign/a11ign#4396 that posts the before/after count of offerable rows by kind first.

## 0.88.2

### Patch Changes

- c0d766b: A merge that renames or deletes a program an INSTALLED unit runs no longer stops the tick, which is the only thing that wakes the session whose job is to install the unit (a11ign/a11ign#4392; agent-org#435 crashed the tick at 06:05:02Z on 2026-10-09). `update-tool` now reads the programs the installed `<prefix>*.service` units and the installed `agent-org` launcher run (the `Exec*=` lines, resolved against the unit's `WorkingDirectory`, and the launcher's `exec` line), and HOLDS the tool's checkout, saying `host-install-pending`, when the release tag's tree lacks a tracked file they run at HEAD; a program already absent at HEAD is not counted, since the move cannot make it worse. `host:check` reports the same question as `host-install-pending` findings (one per unit, or the launcher), so the gate's existing `hostDriftOrders` wakes `orchestrator` with the unit names, from a tick that still runs; the finding's remedy is to install from a fresh worktree at the release and advance in one command line. It clears itself: once the units and launcher name programs the release has, the next update advances. A host that names no `tool`, or whose installed units cannot be read, moves as before and says so on stderr.

## 0.88.1

### Patch Changes

- 31c2d0d: Fix: a spare engineer's claim is recorded in the spare registry when `row-claim` makes it, so a row it claims and then releases (or sees close) before a tick still counts as its one row and a second claim is refused with `one instance, one row` (a11ign/a11ign#4387, after `worker-4069` held #4069 and #4274). The registry was written only by a tick's teardown, so a release in between left no label and no entry. If the registry cannot be read or written the claim still goes through and says so on stderr.

## 0.88.0

### Minor Changes

- ddad38a: The host declaration (`host.json`) gains an optional `triage` key: `{ "provider": "jev" | "none", "keyPath": "<absolute path>", "minConfidence": 0..1 }`. Absent, `"none"`, or a `jev` provider whose key file cannot be read all behave exactly as before (every order wakes; the unreadable key is recorded as one `triage-unavailable` line per process). `src/triage-provider.mjs` adds `triageOrder`, which returns a route (`wake`, `digest` or `drop`) as data and routes nothing itself. `provider: "haiku"`, any other provider, a `minConfidence` outside 0..1 and a `keyPath` that is not an absolute path are refused by name.

## 0.87.11

### Patch Changes

- cfb0f73: A stuck cause about a pull request is no longer filed as "`main` is red" (a11ign/a11ign#4360). `fileRepositoryRow` read nothing of the cause's kind, so `worker-4305/pr-checks-failing/pr-lab#39/fe4dce88` (a red pull request waiting on a native chain) was filed as "Stuck trunk-red: lab#39 -- `main` of a11ign/lab is red", and `ceo` spent a read proving lab `main` green. The wording now comes from the key's middle segment: `trunk-red` keeps its title and body; `pr-checks-failing` is titled "Stuck pr-checks-failing: lab#39 -- a pull request of a11ign/lab is red and nothing has fixed it" and asks whether the pull request is waiting on something; any other kind is worded by its own name. Each kind has its own title, so the dedupe by title is unchanged. Open `Stuck trunk-red:` rows are not re-titled.

## 0.87.10

### Patch Changes

- c81db1a: The top level of `src/` is TypeScript: 140 files renamed by `js-to-ts` and the residue fixed to a clean `tsc --noEmit` (a11ign/a11ign#4272). Every command that runs one names the loader (`node --import tsx file.ts`), `tsx` is now a runtime dependency because the installed tool and `bin.mjs` load it, and the ratchet baseline falls from 252 to 112 files. The sources a plain-`node` entry imports stay `.mjs`.

## 0.87.9

### Patch Changes

- 12b4891: The slice of the gate's subdirectories that plain `node` never loads is TypeScript: the rstest config, `update-primary-argv` and two work-gate tests are `.ts`, converted by `js-to-ts` (a11ign/a11ign#4271). The 29 sources a plain-`node` entry imports stay `.mjs`, and so do the CI scripts that run before any install.

## 0.87.8

### Patch Changes

- 12c0aa2: 41 of `src/messaging`'s 74 `.mjs` files are TypeScript (a11ign/a11ign#4270, sweep 2 of 4 of the chairman's third direction): `ask-ceo`, `check`, `correct`, `measure`, `provider-contract` and 36 messaging tests, renamed and rewritten by the toolchain's `js-to-ts`; the `messaging:measure`, `chairman:correct` and `chairman:ask-ceo` scripts now run `node --import tsx` because `/usr/bin/node` cannot load a `.ts`. The other 33 stay `.mjs` because a plain-`node` entry (`work-gate`, `wake`, `work-tick`, the `agent-org` command table, a unit) imports them, directly or through a file that stays. No behaviour changes.

## 0.87.7

### Patch Changes

- 39177d5: 18 of `src/lib` and `src/trace`'s 59 `.mjs` files are TypeScript (a11ign/a11ign#4269, sweep 1 of 4 of the chairman's third direction): `lib/fixture-symbols`, `lib/pin-ratchet`, `lib/sandbox-exhaustion`, `trace/clock-feed` and 14 trace tests, renamed and rewritten by the toolchain's `js-to-ts`. The other 41 stay `.mjs` because `/usr/bin/node` cannot load a `.ts` (ADR 0043): a plain-`node` entry imports them, or a unit, a project script or the `agent-org` command table runs them by path. No behaviour changes.

## 0.87.6

### Patch Changes

- 5724065: `row-file`, `row-file --promote` and `pr:open` now refuse an Acceptance command that `cd`s into the project's own primary checkout (a11ign/a11ign#4322, found on #4318). CI has no such path (the `acceptance` job died three times on `cd: /home/agent/repos/a11y-witness: No such file or directory`), and on the host the line reads the PRIMARY checkout, which carries the change only after the merge, so it passed or failed for the wrong tree; 21 open rows had it. Both spellings #4220 carries are caught, the bare `cd <path> && cmd` and the same inside `bash -c '...'`. The path is read from the host's declaration (`host.json`'s primary project), never typed into the check, and a host with no readable declaration (a CI runner) skips the check rather than guessing. A `cd` into another repository's checkout is not refused, and a body with a `Hand-run:` line keeps that declaration's meaning. `pr:open` refuses before the command is run.

## 0.87.5

### Patch Changes

- 3c44fd0: The retrospective's "Unwaited stock rows" no longer counts a `needs:chairman` row or a `meta` row. The 2026-10-09 report printed `2: #20; #2568` and could never read 0: #20 is the daily board report's standing `meta` row (`backlog` by design, no condition to wait for) and #2568 is a chairman wait that `chairman-blocked`'s daily reminder already moves, so a genuinely forgotten third row would have been invisible beside them. Each label is now read as the wait it is, before any timeline is fetched; the exemption is the label the row carries and not a list of numbers, so a new standing row needs no code change. The report's wording for a counted row is unchanged. a11ign/a11ign#4323.

## 0.87.4

### Patch Changes

- e69a686: A reviewer for a pull request in a keyed repository now starts when its install fails only because a declared package is not published. `a11ign/lab#38`'s reviewer was `UNDELIVERED` for 30 ticks: lab declares `@a11ign/control`, which no registry holds, so `pnpm install` in the review tree answers `ERR_PNPM_FETCH_404` and the start path read "cannot install" as "cannot review". The tree is now linked with what the clone has, and the reviewer's order says the dependencies were not installed because the named packages are unpublished, to judge the Acceptance from the repository's `checks` run on the head and to say so in the verdict. Any other install failure (network, lockfile, a version the registry lacks, a 404 for a name the tree does not declare, or a 404 beside another error) still refuses, unchanged. a11ign/a11ign#4321.

## 0.87.3

### Patch Changes

- 6349d7e: The board-truth audit's flag for a handoff written as prose now reaches its author as an order. `handoff-in-prose` and `reading-without-defect-row` were only listed in the day's table, which is read once a day, so the sentence moved nobody and neither did the flag. When the tick posts a day's table it now also adds `answer:<route>` to each row a finding names (the session the comment's first words name, else the row's owner), once per row and route, through `POST /issues/{n}/labels` (idempotent, and it creates a label that does not exist yet). The label goes before the table, so a table that fails to post is retried without a second label; a label GitHub refuses is logged and the others still go; a day whose table is already posted reads no comments and labels nothing. a11ign/a11ign#4250.

## 0.87.2

### Patch Changes

- 37f2245: The README names the `.mjs` ratchet and no longer gives a rise rule. Its source-file paragraph still said `src/packaging/mjs-source-count.test.ts` pins the count and that a shipped command's import may raise it; that test was deleted by a11ign/agent-org#419, and the ratchet (`mjs-ratchet.test.ts` against `mjs-ratchet.baseline.json`) has no raise: a new file is `.ts`. One comment in `worker-profile-headless.test.ts` named the same deleted test and now names the ratchet. a11ign/a11ign#4299.

## 0.87.1

### Patch Changes

- 6b178a3: The primary-milestone clock (`primary-milestone-idle`) starts at the milestone's real last move, not at the last merge anywhere. #4231 used the merge the tick already holds as a proxy, which is later than the milestone's own last move whenever something else merged (silent) and EARLIER than it when a claim was released or a pull request closed with no merge (a false alarm to `ceo`: the milestone had moved 30 minutes ago). When the proxy has ALREADY tripped, `exactMilestoneClock` now makes one conditional read (`readMilestoneMoves`) and takes the later of the proxy and the latest of: a `session:*` or claim label removed from a row of the milestone, a row of the milestone closed (both from the tracker's issue events), and a closed pull request of a declared repository that declares it closes an open row of the milestone (merged or not). A tripped tick makes 1 to 3 pages of the tracker's issue events plus 1 to 3 pages of closed pull requests per declared repository (core pool, each page 100 items), and a clear or unknown tick makes none. A refused read, or a list that does not reach back 120 minutes within three pages, is UNKNOWN (said on the log, no order), never clear; the other orders' `ALSO TRIPPED` line follows the clock's outcome. The exact read is the real one only when the merge read is (a caller that passes its own `lastMergedAt`, as every test does, reaches no remote). a11ign/a11ign#4295.

## 0.87.0

### Minor Changes

- 17bf9cc: `row-file` refuses a filing whose title an OPEN row in the tracker it files into already carries. A filing driver launched twice filed three layout rows twice, 18 s apart (a11ign/a11ign#4223 = #4222, #4225 = #4224, #4228 = #4227), and the tool never asked about the title; #4043's detector reads the board daily, after the copy is claimable. Before `gh issue create`, one `gh issue list --state open --search '"<title>" in:title' --limit 100` is read and the titles compared exactly after trimming, collapsing inner space and folding case; an equal one refuses, naming its number ("an open row #N already has this title; if this is a retry, #N is the row you filed"). A closed row's title does not refuse, a failed read refuses (an outage is not "no duplicate"), and `--allow-same-title` is the one override: stripped before `gh` sees it, refused beside `--promote`/`--board`, and in the known-flag list. Not here: a body-hash or fuzzy match (#4043, #4137) and a lock between concurrent runs. a11ign/a11ign#4294.

## 0.86.4

### Patch Changes

- c6c4134: CI now runs the shared layout check (a11ign/a11ign#4211, ADR 0043 Decision 7), so the flat shape this repository is the model for cannot drift into a monorepo unseen. One step in the `typecheck` job of `ci.yml`, which the required `gate` waits for, runs `@a11ign/toolchain`'s `layout-check` and fails on a workspace of one package, a package directory not named for its package, a second README for one package, or a `lerna.json` / `*-workspace` shell. The `@a11ign/toolchain` devDependency moves from `^0.1.4` to `^0.1.5`, the first version that ships the check. Measured on `d51ea83` with 0.1.5: `layout-check: ok (963 files read ...)`, exit 0. The step calls the file by path (`node node_modules/@a11ign/toolchain/dist/layout-check.mjs`) because 0.1.5's bin has no `#!` line and the published one-liner exits 2 under `sh`.

## 0.86.3

### Patch Changes

- 5423673: The count of `.js`/`.mjs`/`.cjs` source files the tool has is now judged by `@a11ign/toolchain`'s `checkMjsRatchet` (a11ign/a11ign#4249, adopting #4243), and the old pin is gone. `src/packaging/mjs-ratchet.test.ts` calls it against `mjs-ratchet.baseline.json` at the repository root, which lists the 315 files of agent-org at `9799faf` by basename (so a layout flatten that moves a file edits nothing) and needs no exception. It replaces `src/packaging/mjs-source-count.test.ts`, its `SOURCE_MJS_PIN` and `TEST_MJS_PIN`, and the rise rule under which a new `.mjs` that a shipped command imports could raise the pin: 18 of its last 30 rises used it, because node on the host cannot run a `.ts`, and how host-run code runs is the ADR 0043 amendment (a11ign/a11ign#4246). The test reads the same in a checkout and in the copy the gate lays: where `AGENT_ORG_TOOL_REPO` names the checkout it came from, that checkout is judged, so a project's helpers under `src/packaging/` are never counted. `@a11ign/toolchain` is `^0.1.4`, the release that exports `./mjs-ratchet`. No workflow file is edited.

## 0.86.2

### Patch Changes

- 36da702: A `parked` row is a wait the stall signals read. `waitFieldsOf` and `WAIT_FIELDS` now list `parked` (it clears only when somebody takes it off), so the stale-wait signal (8) reads a parked row's `Waiting-for:` like a held one's and the wait-without-reason signal (9) names a parked row whose wait is free text, unreadable or absent AT ONCE, not after the four quiet hours a `hold:*` earns: a park with no reason is the defect itself. A park is excused by an open `Waiting-for:`, a `Not-before:` the gate can read, an open `blockedBy` edge, an `answer:<session>` label or `needs:chairman`. `unpark-satisfied` ignores `parked` among the fields that keep a row where it is, so a parked row whose condition is true is un-parked exactly as before. The state-label repair prose no longer says `parked` REPLACES `backlog` unconditionally: the wait is read first, and a met, free-text or absent one leaves `parked` untrue. #4090 sat ten hours parked on a met wait (a11ign/a11ign#4230).

## 0.86.1

### Patch Changes

- 5d8a84f: `org-stalled` no longer counts a claimed row whose session herdr lists as `working`. `openRowState` counted every open row that declared no wait and read no claim, so on 2026-10-08T19:05Z nine claimed rows (two of their workers started minutes before) paged `ceo` as "could move and are not moving". `deadMansSwitch` now takes herdr's listing (`agents`), subtracts the reachable rows with a `working` `session:` label (`workingClaims`), and the order says how many it left out. It reuses the listing `readOpenRowFollowUps` already reads once per tick for `closedClaimsWhenWorkerListed`, so it adds no `herdr` spawn and no `gh` call. A session that is idle, `blocked`, absent from the listing, or a listing that could not be read (`null`) leaves the row counted, so a stall under a dead claim still pages. a11ign/a11ign#4205.

## 0.86.0

### Minor Changes

- a80bef1: `org-health` has a new signal, `primary-milestone-idle`: the primary milestone's own clock. The primary milestone is DATA, the one whose description carries the line `Primary: yes`; it trips an order to `ceo` when that milestone has an open row, no open row of it is claimed (`session:*`) and no open pull request declares it closes one, for more than 120 minutes (`MILESTONE_CLOCK_MINUTES`). The order names the oldest open row with its state and who owes the next move, and is keyed on the milestone and that row, so a changed named row asks again and a later tick naming the same one does not. No primary milestone reads clear and says why, two marked `Primary: yes` read unknown (the clock does not choose), and an unreadable open-row or pull-request list reads unknown, never clear. It adds no API call to the tick: it is read from the open rows, the open pull requests and the last merge the tick already holds. That last merge stands in for the milestone's own last claim or pull request ending, so it is later than the real start whenever anything else merged since, and the clock errs silent, never loud; the row records what a closer reading would cost. a11ign/a11ign#4231.

## 0.85.11

### Patch Changes

- 2da17bd: The board-truth audit's day table asks two more questions of the last day's comments by org accounts (a11ign/a11ign#4232, the chairman's root cause 1: a handoff written as a sentence moves nobody). `handoff-in-prose` flags a comment that hands off in prose (`goes to <session>`, `<session> will file`, `<session> to file`, `for <session> to`, `I will ask <session>`, `Asked of <session>`) when its author neither filed a row nor added `answer:<session>` within 15 minutes of it; `reading-without-defect-row` flags a reading (`reading N of M`, `Ruling`) with no `Defect-row: #N` / `Defect-row: none -- <reason>` line. A fenced block is never read. The comments are read once per edition day by `postDaysTable` (one paginated REST call, plus the evidence only when a handoff comment exists), never by the tick; a refused read leaves the day's table unposted.

## 0.85.10

### Patch Changes

- 6bc8131: The retrospective's "Unwaited stock rows" number no longer counts a `Waiting-for:` line outside the grammar as a wait. `parseWaits` keeps such a sentence as an `unreadable` wait, and the count asked only whether any wait line existed, so a row parked on "ceo's dispatched run ... ends" (#4090, ten hours) read as waited. A line counts when its state is not `unreadable` (`manual` still does); a row whose only wait is a sentence is counted and printed with `unreadable wait` beside it, and a real wait beside the sentence (an open edge, an `answer:*`, a future `Not-before:`, a readable `Waiting-for:`) still moves the row. `Waits-on-done-when:` is unchanged. The grammar is `parseWaits`'s own, not restated. a11ign/a11ign#4237.

## 0.85.9

### Patch Changes

- aaa8653: The tick runs `row-file --promote` from a linked worktree it owns (`role-work-gate`, beside the checkout it runs from, detached at that checkout's HEAD), so an un-parked row is promoted to `ready` and not left on `backlog` + `answer:product-manager`. The tick's working directory is the tool's primary checkout, which `row-file`'s launch guard (#1352) refuses, so every promotion was refused (a11ign/a11ign#4159 twice, #4182, #4183). The guard is unchanged. A stale registration is pruned, a directory of that name that is not a worktree is refused by name and never touched, and a missing tree routes the row to `product-manager` with that reason. The log line names the worktree that ran the script. a11ign/a11ign#4202.

## 0.85.8

### Patch Changes

- b342da2: `row-file` refuses a body whose `Waiting-for:` line is outside the grammar the gate reads (`closed #n`, `merged #n`, `labelled|unlabelled <label> #n`, `published <pkg>@<dist-tag>`, `<pkg> latest = next`, `tagged <tag>`, or `manual`), naming the forms and the `answer:<session>` label for a wait on a session's act. Filing, `--promote=` and `--board=` ask it through `fileRefusalReason`, so an old free-text line cannot be filed, promoted or boarded; `parseWaits` is the one reader, a fenced line is not read, and `manual` stays allowed. a11ign/a11ign#4229.

## 0.85.7

### Patch Changes

- 73eaf2f: The board-truth audit asks an eighth question, `parked-on-the-chairman` (a11ign/a11ign#4201, `ceo`'s class fix A: a wait on the chairman is never a date). An open `parked` row without `needs:chairman` whose `Blocked-on:` line names the chairman is a finding for `product-manager`, whatever `Not-before:` or other wait it carries: #4159 sat parked behind a date while its line said the chairman's session had to mint a token, and `parked-without-condition` could not see it because the date is a condition. A `Waiting-for: labelled needs:chairman #n` line is a data wait and is not flagged.

## 0.85.6

### Patch Changes

- cb414fc: The gate reads the holds of pull requests in the declared repositories beside the first. `orgHealthNow` was handed `prs`, the first repository's own list, and the keyed repositories' open pull requests (`pullRequestsOfOthers(otherScopes)`, tagged `repoKey`/`repo`) never reached the wait read, so a keyed pull request's `hold:*` with a TRUE `Waiting-for: merged` was neither lifted (#3479) nor ordered: agent-org#401 stood 77 minutes after its blocker merged. They now arrive as `keyedPrsRead` and feed the wait read only; every other reading (red, overdue, idle) is still about the first repository. a11ign/a11ign#4189.

## 0.85.5

### Patch Changes

- d7b4fb4: `node src/trace/headless-pilot.mjs --row <n> --named-on <issue> --max-turns <N> --max-budget-usd <D> [--dry-run]` works one named even row as `claude -p` over stream-json in a throwaway worktree off `origin/main` and writes one record (turns, the trace store's dollars beside the CLI's own figure, `result.subtype`, the row's Acceptance exit and `success`) to `~/.cache/a11ign/headless-pilot/<row>.json`. It is hand-run and outside the wake path: it claims, labels and comments on nothing, and a run that ends at a turn or budget cap is written with `success: false`. It refuses an odd row, a row `--named-on` does not list under `Pilot-rows:`, a claimed row, a row whose `## Fleet` is not No, and missing caps. a11ign/a11ign#4184.

## 0.85.4

### Patch Changes

- bc58d08: `org-health` raises `release-behind-main` (signal 21) when a `dora` repository's `main` holds a commit on its `releasablePaths` that no release carries and the oldest such commit is over 24 hours old, naming the repository, the latest release (name, version, time), the oldest unreleased commit (sha, time, pull request) and how many more there are. It sees what `release-run-failed` cannot: a release that never started (a repository that has not adopted `changeset-required`, a wrong `no-release:` line, a release that fails after the merge), the class behind a11ign/a11ign#4084. A test file, `.changeset/` and a merge commit do not count; a commit whose pull request body has `no-release: <reason>` is read as declared and named; a refused read of one repository is `unknown` and the others are still read; a repository with no release says `never released`. The facts are read at most once an hour (`release-behind-main.json` in the state directory) and judged against the clock on every tick. a11ign/a11ign#4128.

## 0.85.3

### Patch Changes

- 712e401: The daily retrospective prints how many `backlog` or `parked` rows have no wait that moves them, and names them (a11ign/a11ign#4175, #4055 item 5). A row counts when its stock label was applied more than 24 hours before the reading (the timeline's `labeled` event, so a comment cannot reset it) and it carries no `answer:*` label, no open `blockedBy` edge, no `Waiting-for:` or `Waits-on-done-when:` line and no `Not-before:` still in the future. `unwaitedStockRows` is the new `NUMBERS` entry (lower is better). A read the tool could not make (the issue list, a row's edges or its timeline) makes the number `unknown` and names the read; it does not drop the row, and it is never `0`. No `org-health` detector, no wake and no change to `idle-with-open-rows`.

## 0.85.2

### Patch Changes

- c326e26: A new per-row worker whose row number has an even `Math.floor(row / 2)` (`tripsArmOf` is `batched`) is sent `ROUND_TRIPS_PARAGRAPH` after the calm paragraph on its first-contact order, and nothing else is sent it; every other row's order is byte-identical to before. The arm is the row number's SECOND bit, so over any four consecutive rows each cell of calm-or-control by `armOf` and batched-or-control by `tripsArmOf` occurs once, and the two A/Bs are read as a 2 by 2. The claim-orders `arm` record gains `tripsArm`. The first line of the paragraph follows Anthropic's "Optimize parallel tool calling" guidance; the second (one script that prints a summary for fan-out work) is the chairman's and is not on that page. No saving is claimed. a11ign/a11ign#4182.

## 0.85.1

### Patch Changes

- 0ed32b5: The trace store prices `claude-haiku-5-5`: $0.10 input, $0.50 output, cache reads $0.01 per million tokens, from the claude-api skill's model docs (2026-10-08), `verified: false`. Its turns read `costUsd: null` before, so a report that summed cost counted them as not priced (found on a11ign/a11ign#4183). The row carries `maxPrompt: 100_000`: the page lists a second card ($0.50 / $2.50) for a longer prompt, and a request above it costs `null` rather than the wrong rate. a11ign/a11ign#4186.

## 0.85.0

### Minor Changes

- 1e0322d: `node src/trace/triage-sample.mjs --score <predictions.json>` scores a small model's `wake | digest | drop` triage of manager wakes against the 100 hand labels of a11ign/a11ign#4074, frozen in `src/trace/triage-labels-4074.json` (the sampler is never re-run). It prints the confusion by label, the missed wakes (a `wake` the model called `digest` or `drop`) per cause class, every figure with and without the six unreadable rows, and the declared bar per class (at least 5 readable rows and no missed wake: a `candidate`, never proved). `--prompt` prints exactly what the labeller had: the three definitions and the five printed columns. Nothing is routed and no alias or effort changes.

## 0.84.0

### Minor Changes

- ba6a9c7: `node src/trace/growth.mjs --from=<ISO> --to=<ISO> --by-command` adds a "Bash by command" table beneath the by-tool one: the `Bash` row split by the command's first word (`gh`, `git` and `pnpm` by their first subcommand, `node` by what it runs), over the same requests and the same derivation, so its rows sum to the Bash row and a sum check beside it says so. A piped or chained line is its first command; a bare assignment, `export`, `set` and a `cd <dir> &&` in front of it are setup and skipped (read literally they were 61% of a week's Bash growth and named nothing); a line the splitter cannot read is `(unparsed)`, and parallel Bash calls of different commands are `(several commands)`. Without the flag the output is unchanged. a11ign/a11ign#4181.

## 0.83.1

### Patch Changes

- d6851b3: A per-row Claude engineer launches with `--autocompact 200000`, not `300000` (a11ign/a11ign#4180, #4055 next wave item 1). `MIN_WORKING_ROOM_TOKENS` in `src/worker-profile.mjs` moves from 200,000 to 100,000 and the window, which is derived, lands as 35,000 margin + 65,000 base + 100,000. The headroom guard's floor in `worker-profile.test.ts` moves from 150,000 to 100,000 with it, 4.5 times the ~22k that thrashed in #2717. A literal pin now says the pane form carries 200000. The headless form and the managers' windows are unchanged.

## 0.83.0

### Minor Changes

- d1b832b: A standing lead whose previous order was recent AND whose window is over the fill line is now CLEARED, not compacted, when `state/<label>.md` exists beside the ledger's record directory and is within 8 KiB (`STATE_FILE_MAX_BYTES`, an unmeasured starting constant); with no state file it is compacted exactly as before. An empty, unreadable or oversized file is never used: an oversized one is refused with its size and left on disk untruncated, and the refusal rides on the delivery's `note`. A recent order under the line is still kept and an old one still cleared. Nothing writes a state file yet and nothing rehydrates from one, so this changes no delivery until a manager writes `state/<label>.md` at the end of a wake and a SessionStart hook reads it back (#4055 moves 5 and 6).

## 0.82.0

### Minor Changes

- 7c91c49: `org-health` wakes `ceo` once per signal class instead of once per rendered subject (a11ign/a11ign#4065, #4055 move 1b). `src/work-gate/org-health-suppression.mjs` declares each of the 27 classes an `org-health` order can carry as `page` (a (class, key) not let through inside 6 hours wakes) or `digest` (never wakes by itself; wakes once when its distinct keys inside the window pass 12, and again only after falling back), keys the subject set normalised (members sorted, ids kept, timestamps dropped), and holds only orders to `ceo`. Every held order is a line of `org-health-suppressed.ndjson` in the host's state directory (class, key, count, time, why), and the held ones ride, at most hourly, on the first order `ceo` receives for any reason, and are written to `org-health-digest.md`. A class in no table wakes (a new detector is loud) and fails the test. `A11IGN_ORG_HEALTH_SUPPRESSION=off` in a unit restores the old behaviour. The wake counts quoted in the row are measured from the trace store, not predicted.

## 0.81.0

### Minor Changes

- 9e12925: The workers' GraphQL hour stops being spent re-reading the same pull requests and rows (a11ign/a11ign#4148, part of #4055). `host/gh` answers an IDENTICAL repeated read from disk for 20 seconds (never more than 30; any write by the account drops the cache; `-i`, `-H`, `rate_limit`, `--web` and `--watch` are never cached; a hit is a `cache` line in the ledger and spends no point), and for a process the tick started it stays good while the repository's GENERATION has not moved. `work-tick.mjs` moves the generation once per tick through `tick-snapshot.mjs`: two REST probes per declared repository with `If-None-Match`, where an unchanged answer is a 304 that costs no point and an unreadable one counts as a change. `gh-ledger.mjs --per-hour` prints the account's calls, points read and floor points by UTC hour, and `host/gh` counts what each trim drops into `<ledger>.hourly`, so an hour is still readable after the 2 MiB bound. `api-pool-low` names the account's top spender of the last hour, and the gate's batch worker names itself so its calls stop reading `/usr/bin/node`. After install (`host:install`) the wrapper on the host is the new one; `host:check` reports DIVERGED until then.

## 0.80.3

### Patch Changes

- 2942a86: The board document counts the rows the chairman found, with the target zero beside the count. A row labelled `found-by-chairman` is counted in the UTC week its opening falls in (the seven whole UTC days before the run's day), and the line names the rows and the previous week's count with `better | worse | same | no baseline | unknown`. A refused read, or a labelled row whose opening cannot be read, prints `unknown` and never `0`; a week that begins before the label's first use (2026-10-02) has no baseline. The line sits in the appendix's source table, which the body's word cap does not cover. `ISSUES_QUERY` now reads `createdAt`. a11ign/a11ign#4124.

## 0.80.2

### Patch Changes

- a1596ff: A new org-health signal, `class-repeat` (a11ign#4126, child B of #4122): a SECOND closed row under one `class:<id>` label is a repeat, and a repeat means the guard failed. The gate reads the project's `.agent-org/failure-classes.json` (each class: `id`, `name`, `guard`) and the closed rows carrying a `class:` label (`readClassRepeat` in the new `class-repeat.mjs`: one REST call a tick, one more per class with an instance closed in the last 90 minutes), and offers `ceo` one order per class naming the class, its `guard` and the instances, with the instance counts of every class beside it. It is offered ONCE: the discriminator is the class and its newest row, the signal is tripped only while that row closed within 90 minutes (under the two-hour judgment TTL), and a third row is a new newest row and a new offer. A label naming no class in the index is `unknown class`, named and tripping nothing; a refused read of the labels or the file is `unknown`, never "no repeats"; an open row, and a pull request carrying the label, are not instances.

## 0.80.1

### Patch Changes

- 5912aff: A pull request whose `Closes` names a row labelled `defect` must carry exactly one `Class:` line, or it does not pass `pr:open` or CI's acceptance job: `Class: <id> — <where else it can occur>; guard: <what stops it everywhere>`, or `Class: none — <reason>` (em dash required, both halves non-empty, `<id>` kebab-case; a duplicated line is malformed). A refused label read is `UNKNOWN`, never a pass; a caller with no reader of labels prints `CLASS: NOT CHECKED`. `row-file --kind defect` adds the `defect` label (made in the repository first, and read back), and any other `--kind` is refused before anything is filed. CI's acceptance step is tracker-less by design, so it reads the labels from `ACCEPTANCE_ROW_LABELS` when a step before it supplies them. a11ign/a11ign#4123, child A of #4122.

## 0.80.0

### Minor Changes

- 05adf45: `src/trace/triage-sample.mjs` draws a SEEDED, reproducible sample of 100 manager wakes (`ceo`, `product-manager`, `orchestrator`) for a human to label `wake`, `digest` or `drop` before any model triages one (a11ign/a11ign#4074, #4055 move 8, first step only). It is stratified by cause: every cause with a wake in the window gets a place, the rest are shared in proportion, and a cause with fewer wakes than its share contributes all of them; a window with more causes than places is refused. The sheet shows only cause, causeKey, session and the wake's cost (a floor when a turn is unpriced, `no turn` and never 0 when none ran), in a seeded shuffle, and none of bytes, delivery lag or time. Run `node src/trace/triage-sample.mjs --seed <text> [--from <iso>] [--to <iso>]`; a run without a seed is refused. No model is called.

## 0.79.0

### Minor Changes

- 5c21eb1: `node src/trace/growth.mjs --from=<ISO> --to=<ISO>` prints how much each worker request grew the context window, summed by the tool before it and by session. Growth is the change in `cacheRead` from the previous request of the same thread, and it is attributed to the tool called two requests earlier, because a request WRITES what its tool result added and the next request READS it (measured: the delta equalled the previous request's `cache_creation_input_tokens`, to the token). The first request, the first after a compaction or a `/clear`, a request whose cache read fell and the one after it print as not derivable, never 0, and a subagent's requests are their own thread and are not counted into the parent's. It reads transcripts, because the store's turns name no tool. a11ign/a11ign#4073.

## 0.78.0

### Minor Changes

- 4940459: A cleared row is promoted by the gate when its filer declared it so (a11ign/a11ign#4064, #4055 move 1a). A body line `Ready-when-unblocked: yes` means "complete except for its edges"; when the last `blockedBy` edge closes, the tick (no model, `src/work-gate/ready-when-unblocked.mjs`) re-reads the row and, only if it is still a plain `backlog` row (no `parked`, `needs:chairman`, `answer:*`, claim or not-startable label, no future `Not-before`), still declares the line, passes the claim rule's template check on the LIVE body and has no merged PR already naming it, promotes it through `row-file --promote` (which re-runs the filing rule) and logs `PROMOTED #<n> (blockers cleared, Ready-when-unblocked)`. A row without the line, or one that fails any check, keeps today's `unclaimed-blocker-cleared` order to `product-manager` unchanged; a refusal logs `NOT PROMOTED #<n>` with the reason.

## 0.77.4

### Patch Changes

- e24b714: The trace map's `gh` reads of a row's record (`issues/N`), a pull request's record (`pulls/N`) and a head's `check-runs` send the ETag they were last given, and a 304 is answered from the body kept with it, which costs no point of the core pool. A row whose record answers 304 and whose `filed` event the store already holds skips its timeline read, which was 51 of the 105 calls a render spent re-reading the subjects the wakes name (measured on one render, 123 calls in all). The validators live in `.validators.json` beside the trace store; a missing or corrupt file means unconditional requests, never a skipped read. A subject whose reading was cut off (by the budget or a failure) forgets the validator of its own record (`pulls/N` for a pull request, `issues/N` for a row), so the next run reads it whole. The timeline and the lists are not conditional: their ETags were measured not to hold. a11ign/a11ign#4097.

## 0.77.3

### Patch Changes

- 4bc9fcd: The trace prices `gpt-5.6-luna`, the model the Codex reviewers run, from OpenAI's own rate: $0.2 input, $0.02 cached input and $1.2 output per 1M tokens, sourced in `PRICES` to `https://developers.openai.com/api/docs/models/gpt-5.6-luna.md` with the date it was fetched. The row matches that exact model name only, so every other `gpt-*` stays unpriced (`null`, never `$0`), and a request above 272K prompt tokens is also unpriced because OpenAI states no cached rate there. The aggregate report prints the priced Codex turns as a line of their own beside the unpriced ones. For the 7 days to 2026-10-08: 22,033 turns, $35.95 at list rate (arithmetic from the trace store, not an invoice). a11ign/a11ign#4076.

## 0.77.2

### Patch Changes

- f34e9e4: The board-truth audit's `closing-pr-merged` question no longer raises an open row whose closing pull request merged less than five minutes ago (`MERGE_GRACE_MS`, the filing grace's length; a11ign#4116, four transient trips on 2026-10-08 for a row GitHub closes a second after the merge). Both merged-PR reads (the first tracker's and each code repository's) now ask for `mergedAt`. A withheld row is counted, and the table prints `N merging, not judged` beside the count only when N is above 0. A PR merged longer ago, one that carries no readable `mergedAt`, and a row a settled PR also closes are raised exactly as before.

## 0.77.1

### Patch Changes

- 4eefc5f: The board-truth audit's `duplicate-or-superseded` question no longer reads sibling per-repository rows as one row (a11ign#4137, found on #4130 and #4132-#4135). Two titles that each name a repository in the form `a11ign/<name>` (lower-cased, a trailing `.` not part of the name) and name different sets of repositories are not near-duplicates. A title naming none, or two naming the same repository, are compared by words exactly as before, so a real twin is still found. `Superseded by #n` is unchanged.

## 0.77.0

### Minor Changes

- 5a107d4: `agentArgs(profile, { headless: { maxTurns, maxBudgetUsd } })` (`worker-profile.mjs`) returns the launch arguments for a worker run as `claude -p` over stream-json: `--input-format stream-json --output-format stream-json --verbose --max-turns --max-budget-usd --permission-prompts none`, with the model, effort, `--disallowedTools` and `--settings` the pane form already carries, and without `--dangerously-skip-permissions` or `--autocompact`. Without `launch.headless`, which is every caller, the arguments are the pane form byte for byte; the caps have no default and a codex profile or a cap that is not a positive number (a whole number for turns) is refused. No `PROFILES` entry carries the switch and nothing in the tool turns it on, so nothing changes for an installed host (a11ign/a11ign#4075, #4055 move 9). `--max-turns` is accepted by `claude` 2.1.294 but absent from its `--help`.

## 0.76.0

### Minor Changes

- 0cfa022: The board-truth audit, the ready-label audit, the tick's heartbeat, `wakes-per-row`, `ci-health-liveness` and the board report read EVERY declared tracker, not `tracker[0]` or one `--repo` (a11ign/a11ign#4080, row 2 of #4056). A row of a keyed tracker is named `agent-org#N` beside the first tracker's `#N`; a read that fails on one tracker is reported for that tracker and hides none of the other's rows; with one declared tracker every output is what it was.

## 0.75.0

### Minor Changes

- 0b018d4: A new per-row worker is assigned to a prompt arm by its row number (even rows `calm`, odd `control`), and the calm arm's first-contact preamble ends with the report's calm finish paragraph (no capitals, with its reasons); the control arm's preamble and every follow-up are unchanged. The arm is written once to a new `claim-orders` file beside the wake ledger when the worker is started. Separately, the gate's repeat orders to a live worker's claim (`claim-stalled`, `pr-checks-failing`, `pr-review-blocked`, `answer-label-unexplained`) are numbered per claim, and the third and later go to `orchestrator` instead of the worker, each logged with its claim, cause and number in the same file. A project that wants neither changes nothing: the paragraph is the report's text, and the cap is `MAX_CONTINUATIONS` in `claim-stall.mjs`. a11ign/a11ign#4070, #4055 move 2.

## 0.74.1

### Patch Changes

- 51261f4: `row-file` files a row in the tracker its Region names, and boards it on that tracker's board (a11ign#4078, row 1 of #4056). `rowTracker(regionEntries, dora, trackers)` in the new `row-tracker.mjs` is a pure function over `rowKind`: a Region with one entry under a `releasablePaths` entry of a `dora` repository other than `a11ign/agent-org` is a product row and goes to the project's own (first) tracker; every other row, an empty or unreadable Region included, goes to the `a11ign/agent-org` tracker. The `gh issue create`, the label creates and writes, the milestone read, the blocker read, `gh project item-add --owner`, the Status move and the board read-back all use that tracker's repository and board, and a read-back of the other board does not satisfy it. New flag `--tracker=<key>` overrides the choice (the home tracker's key is empty); an unknown key is refused naming the declared keys; a Region that could not be read prints one line saying so. An org row declares its release with `--label out-of-release` alone: no milestone is read, passed or expected in a tracker that is not the project's own. **With one declared tracker nothing changes**: every Region gives that tracker.

## 0.74.0

### Minor Changes

- 1b45761: Something now runs `host-kernel.mjs --reboot` (a11ign/a11ign#4053, follow-up to #4046): the shipped `kernel-reboot.service` (a oneshot whose `ExecStart` is exactly `--reboot`, with a 45-minute start bound for the 30-minute drain) and `kernel-reboot.timer` (`OnCalendar=*-*-* 05:30:00 Europe/London`, `ceo`'s hour, daily). The timer has NO `Requires=` on the service, so `host:install`'s `enable --now` cannot reboot the host, and no `Persistent=`, so a host that was down at 05:30 does not reboot at boot. On a day with no newer kernel installed the run is a no-op. The drain now excuses the reboot service's own `activating` state, which it counted as a host job and would have held every scheduled run for the whole drain bound.

## 0.73.0

### Minor Changes

- a864d4c: `src/trace/otel-receiver.mjs` receives Claude Code's OpenTelemetry on 127.0.0.1:4318 (OTLP/HTTP with JSON only; protobuf is refused with 415 naming the variable that fixes it) and appends one `source: "otel"`, `kind: "api_request"` record per `claude_code.api_request` to the trace store, with `org.role`, `org.pane`, `prompt.id`, the token counts and Claude Code's own `cost_usd` (kept as `clientCostUsd`: the client's estimate, not the store's repriced figure). The id is `otel:<request_id>`, so a retried export is one record; a payload with no `org.role` is stored as `unattributed`. `host/otel-receiver.service.in` is shipped as a long-running service no timer starts (`LONG_RUNNING_TEMPLATES`), so `host:install` enables it with `--now`; a pane already running keeps the environment it started with and is not seen (a11ign/a11ign#4071, step zero of #4055).

## 0.72.4

### Patch Changes

- 86e0585: The trace store and `wakes-per-row` name a transcript's session from a follow-up order's `[order:<wake id> session:<session> cause:<cause>]` header as well as the old "You are `<session>`" phrase, the earlier match winning (a11ign/a11ign#4083, found in #4068). Both used to keep their own copy of the old phrase, so a transcript whose only wake was a follow-up was unattributed once the header changed; they now import `token-audit`'s `sessionOf`.

## 0.72.3

### Patch Changes

- 5f6ae72: A follow-up order opens with an order id, not an identity line (a11ign/a11ign#4068, #4055 move 5). The header `wake.mjs` types to a session whose window was kept is now `[order:wake:<session>:<ms> session:<session> cause:<cause>]` instead of "You are `<session>` -- a follow-up order to your session."; the staleness clause of a kept or compacted standing seat follows it unchanged. `deliver` mints the id from its clock (new `now` dep) before it prompts and hands the same instant to the ledger writer as a fourth argument to `record`, so the id typed into the header is the number in the ledger line. `token-audit`'s `sessionOf` reads `session:` from the new header and still reads the old "You are `<session>`" phrase, taking whichever comes first in the text, so a transcript that opens on either form stays attributed. A `prompt:session` follow-up is never recorded in the ledger, so its header names no `order:`. A first-contact order is unchanged. `src/trace/store.mjs` and `src/wakes-per-row.mjs` keep their own copy of the old phrase and are not touched here.

## 0.72.2

### Patch Changes

- 0fa5bbe: `trace-publish` asks GitHub less and redraws less (a11ign/a11ign#4077, #4055 move 11). The head of `main` of each repository is a conditional GET (`If-None-Match`, the ETag kept in `.validators.json` beside the pages), so an idle ten-minute run is eight 304s, which GitHub does not charge to the primary rate limit. The closed-rows list is read newest-UPDATED first and stops once no unread issue can displace the answer (an issue closed at T was updated at or after T): one page where creation order needed thirteen, MEASURED 2026-10-08 against `a11ign/a11ign` with the same six rows. A row's swimlane is redrawn only when its issue's `updated_at` moved since the page was drawn, or the page is a day old; the map is drawn each publication as before. A missing, corrupt or ill-shaped validator store sends no validator, an unreadable stamp or one from before this change redraws every page, and a row named by `--row` that is not in the recent set is always drawn. The journal line now ends with the reads asked and the share answered 304.

## 0.72.1

### Patch Changes

- 0d203f0: A row being filed is not read as having no state label (a11ign/a11ign#4048). `row-file` adds the state label last on purpose, so every filing has a 12 to 13 second gap with none, and a tick that read in it tripped `row-without-exactly-one-state` and `board-disagrees-with-reality` three times on 2026-10-08. `stateLabelFindings(rows, { now })` now excuses a `NONE` row younger than `FILING_GRACE_MS` (5 minutes); `MANY` is a finding at any age, and a `createdAt` that is absent or unparseable is judged, never excused. `rowsBeingFiled` names the excused rows, `boardTruthAudit` returns their count as `filing`, and the daily table says `N filing, not judged` beside `N disagree`. A caller that gives no `now` excuses nothing. The tick's own reads (`readOpenRows`, `stateLabelReading`) do not yet carry `createdAt` and `now`: that wiring is outside this row's Region and is named on the row.

## 0.72.0

### Minor Changes

- d4133b8: `trace -- --wake-cache` prints each seat's 5-minute and 1-hour cache-write totals and the cold-wake rate of #4055 move 3 (a11ign/a11ign#4062): the share of first requests after an order whose cache write is MORE than half of input + cache read + cache write. The rate is printed over all of a seat's first requests, per window action (kept, compacted, cleared) and per gap, so a cold first request after a window the gate emptied reads apart from one after a cache that lapsed. A seat or class with no first request prints `not derivable` and never 0%.

## 0.71.0

### Minor Changes

- d28b3ba: The trace pricer charges a Sonnet 5.5 cache read at the pricing page's $0.10 per MTok (it charged $0.20, which is what Claude Code 2.1.289's own `cost_usd` agrees with and the page does not), Fable 5.1 at $0.25 and Fable 5 at $1 (one `claude-fable-5` prefix priced both at $0.25; the page lists them apart, so `claude-fable-5-1` stands first). `claude-sonnet-5-5` is no longer marked `verified`: a figure that disagrees with the page does not verify the row, and Haiku 4.5 is the one verified row left. Every report restates the whole stored history at the new rates with no re-ingest (`repriceEvents`). The weekly report prints the Codex turns it could not price (no OpenAI rate is sourced) as a line of their own, with their count and tokens, and not inside a total.

## 0.70.0

### Minor Changes

- 4b5a07c: `host:check` notes `newer kernel installed, not running: <installed> over <running>` (a11ign/a11ign#4046, from #3846), and `node src/host-kernel.mjs --reboot` does the drained reboot the chairman's host needed by hand on 2026-10-08, when `7.0.0-34-generic` ran for two days with `7.0.0-38-generic` installed. The kernels are compared by VERSION order, not string order (`7.0.0-100` is newer than `7.0.0-38`), against the newest `vmlinuz-*` of the running flavour in `/boot`; a refused read of either side is `NOT READ`, never clear. The reboot stops `a11ign-work-tick.timer` (stopped, not disabled: a boot starts it), waits up to 30 minutes for no seat mid-turn and no `a11ign-*.service` still activating (a herdr that cannot be asked holds it), then runs `sudo systemctl reboot`, the ONE passwordless command granted: `runPrivileged` refuses every other argv, and a test counts the `"sudo"` literals in the source. A busy host past the bound DEFERS: the timer is started again and the deferral is said, never forced. It writes `kernel-reboot.json` in the state directory before it reboots, and a second reboot inside 24 hours with the note still true is REFUSED and raised as a `host:check` finding (`REBOOTED INSIDE 24 H, NEWER KERNEL STILL NOT RUNNING`), naming whether the boot loader chose the old kernel or a newer one arrived. After boot a `REBOOT NOT READ BACK` finding is raised until `node src/host-kernel.mjs --read-back` posts `uname -r`, the five `/proc/sys/kernel/` panic values, the tick, the standing seats and the trace pages on the row that asked (`--row <n>`).

## 0.69.3

### Patch Changes

- 6001a3c: `no-merge-while-work-exists` reads the org's LATEST merge across the project and every keyed code repository the declaration lists, not the project's alone (a11ign#4047). It tripped falsely twice on 2026-10-08 while four `agent-org` pull requests merged and the product rows were date-held. `readLatestMerge` makes one `gh api` call per repository; a refused or unparseable read of any of them is `null` (unknown, stated) and never another repository's older time, and a repository with no merged pull request says nothing about the others. A trip's detail now names the repository of the last merge. The core-pool cost of the read is one call per declared code repository a tick instead of one.

## 0.69.2

### Patch Changes

- b29030b: The tick now passes `boardTruth` to `org-health` and posts one table a day on #928 (a11ign#4045, the follow-up of #4043). `orgHealthNow` builds it from the open rows the tick already read, the claimed rows' comments page and the wait facts its own wait pass built (so `wait-already-true` is read, not `NOT READ`); a refused open-row read is `null` (unknown), and a caller that gives no `readBoardTruth` gets no reading, as for the other optional facts. `boardTruthNow` adds the closed rows, the merged pull requests and the herdr listing (two `gh` list calls a tick, the closed rows without bodies) and `postDaysTable` comments `boardTruthTable` on #928 once per London edition day: the record is asked first (a `since=` page of comments) and a heading already there posts nothing. Only a complete reading is posted, since a day's table cannot be replaced; a failed ask or post is said on stderr and never stops the tick.

## 0.69.1

### Patch Changes

- 35d77a6: An unanswered `epic-finished` or `epic-unfiled` order is now escalated to `ceo` like the other standing causes (a11ign#4044, found on a11ign#4042). `STUCK_SUBJECT` matched `row-<n>`, `pr-<n>`, `pr-<key>#<n>` and `trunk-<key>-<sha8>` but not an epic's cause key (`product-manager/epic-finished/epic-<n>`), so `escalateStuck` could not read the epic as a row and the order went silent at `MAX_DELIVERIES`. It now reads `epic-<n>` and the keyed `epic-<key>#<n>`; the primary's epic is labelled `answer:ceo`. A keyed epic is reported as `STUCK ... cannot be escalated` rather than labelled on the primary (the same number is another row there) or filed as a `Stuck trunk-red` row (it is not a red).

## 0.69.0

### Minor Changes

- d7f613c: `org-health` can read the board against reality (a11ign/a11ign#4043, the chairman, 2026-10-08, point 4). A new leaf, `board-truth-audit.mjs`, asks six questions of rows the caller already read, each a pure function with a typed finding naming the row, the field that disagrees and who reads it: an open epic whose children are all closed (#2899 was 13 of 13), an open row a merged pull request `Closes`, an `in-progress` row with no live holder and no claim record inside four hours (or a claim-only label such as `no-code-left` on a row that is not claimed, #3425's shape), a `parked`/`backlog` row whose `Waiting-for:` or `Not-before:` is already true, a row in no state label or two, and a near-duplicate or `Superseded by` a closed-completed row. `boardTruthTable` prints the count first and says `0 disagree` when it is true; a fact that could not be read is named `NOT READ` and never counted as agreeing. `org-health.mjs` gains the `board-disagrees-with-reality` signal (`boardTruthReading`), read when the caller passes `boardTruth`, first read by `product-manager`. The gate does not pass it yet and nothing posts the daily table: both are the next row.

## 0.68.0

### Minor Changes

- 8b50204: A finished epic is raised to `product-manager` on every tick, whatever is Ready (a11ign/a11ign#4042). `finishedEpicOrders` used to return nothing the moment one row was Ready, and the epics were not even read unless the shelf was empty, so an epic with every child closed (a11ign/a11ign#2899 at 13 of 13, #69 at 23 of 23) sat on the board, counted as backlog, until a person noticed. The epics now come from the all-open list the tick already reads (`readOpenRows` asks for `subIssuesSummary`; `epicRowsOf` filters the `epic` label), so the tick makes one `gh` call fewer on an empty shelf and none more on a busy one; `readEpics` and `GH_READS.conditionalOnEmptyShelf` are gone and `finishedEpicOrders(epics)` no longer takes the shelf. The order quotes the epic's own `## Done-when` lines (capped at 12 lines) beside the children count, or says the epic has none, so the answer is to each line and not only "are the children closed". It is still an ask, keyed per epic, and a waiting epic stays excluded. `epic-unfiled` keeps its empty-shelf bound.

## 0.67.1

### Patch Changes

- a29a441: `agent-org dora` reads the two channel metrics (`Lead time, next to latest` and `Versions qualified`) as `undefined`, not `unknown`, for an npm package that publishes straight to `latest` (a11ign#4040). It assumed every npm repository has a `next` channel and looked for a `Promoted to latest:` line in each version's Release; four of the five declared packages have registry dist-tags of `{reserved, latest}` and nothing else, so there was no promotion to record and the figure read `unknown` for as long as they published that way, with a reason that sent a reader to fix Releases. The package's dist-tags are now asked first (a new optional `distTags` reader): no `next` tag is `undefined` with "its releases publish straight to `latest`: it has no `next` channel", and a package with a `next` reads as before, including `unknown` for a version with no Release. A dist-tags read that is refused stays `unknown` and names the registry, since a registry that cannot answer is not evidence that a package has no channel. A package with no `next` is also no longer asked for its Releases to find a promotion. A reader without `distTags` is read as before.

## 0.67.0

### Minor Changes

- 9f79e7b: A wait that clears can ASK THE CHAIRMAN. A row declares the ask in advance with a `Then-ask-chairman:` block (the lines the alert source requires of a brief, plus `Declared: YYYY-MM-DD`) beside its `Waiting-for:` conditions; when EVERY condition is true the tick posts the declared brief (opening `BRIEF for the chairman`, with a `Condition true at <time>: <reading>` line and the declaration's date), puts `needs:chairman` on the row, removes the declaration it used, and tells `ceo` once. A condition it could not read, a row already labelled, and a malformed block raise nothing (a malformed block is reported to `product-manager` by name, since a brief missing a line sends no alert); `row-file` refuses a block that could never fire. `Waiting-for: published <pkg>@<dist-tag>` gains a floor, `>= x.y.z`, so "a real release" can be written down. #2885 and #2887 sat parked three days after their packages shipped. a11ign/a11ign#4020.

## 0.66.3

### Patch Changes

- 531b703: The reviewer door's second-review refusal no longer counts a verdict its own account's LATER dismissed review superseded (a11ign#4029, found on agent-org#358). GitHub reads `reviewDecision` from each account's latest non-`COMMENTED` review, so after the door's `APPROVED`, a hand-run `gh pr review --approve` duplicate and its dismissal left the account's latest review `DISMISSED`: `REVIEW_REQUIRED` and `BLOCKED`, while the door still saw a standing approval at an equal patch and refused (exit `3`) the one post that clears it, leaving a push, which voids the verdict, as the only exit. The door now reads `DISMISSED` reviews of any body too, and a verdict by an account whose latest review is a dismissed one does not stand, so ONE fresh approval posts; an `APPROVED` with no later dismissal, a dismissal by another account, and a dismissal that predates the approval are all still refused. The by-hand duplicate itself is not prevented here: the door is the narrow place a rule can refuse, and a hand-run `gh pr review` never passes through it.

## 0.66.2

### Patch Changes

- c33f3d1: An idle holder whose own pull request is younger than `STALL_INTERVAL_MS` is no longer sent the idle nudge (a11ign/a11ign#4017). Five `claim-stalled` nudges in three days were typed while a pull request closing the row was open (#3560, #3591, #3719, #3787, #3993): the #2999 overlay's N of 45 minutes was derived from the gap between a claim and its first pull request, and fired 52 to 74 minutes after the pull request opened, before the gate had asked anybody to review it, while the review took 69 to 162 minutes. A pull request with no readable age, one past the interval, and a holder with no pull request are nudged as before.

## 0.66.1

### Patch Changes

- 091482d: `wakes:per-row` prints its reading when run as a command. Since `c2d79f8` its entry module sat in a top-level `await main()` while `main` imported `trace`, which imports the module back, so node exited 13 ("unsettled top-level await") with nothing printed and nobody could take the after reading. A test now runs the command end to end. a11ign/a11ign#3452.

## 0.66.0

### Minor Changes

- 319a231: A wait names the CONDITION, not an umbrella row. `Waiting-for:` gains three release states, each read off the registry or the remote and each clearing itself: `published <pkg>@<dist-tag>`, `<pkg> latest = next` and `tagged <tag>` (a failed read is an unknown, never true). The tick orders `product-manager` for a `ready` row held on a satisfied condition (`held-on-satisfied-<n>`) and for one held by a native `blocked-by` edge onto an open row of more than one done-when that names no condition (`umbrella-edge-<n>`). `row-file` refuses a new `--blocked-by` onto such a row unless the body says `Waits-on-done-when: <n>.<k>` or waits on a `Waiting-for:` condition, and `ready-label-audit` names such edges added from 2026-10-08. Seven `ready` rows sat behind #3778 after `0.3.0` reached `next`. a11ign/a11ign#4005.

## 0.65.1

### Patch Changes

- 97783e7: `release.yml` is now a call of the shared per-merge release workflow in a11ign/toolchain (`kind: tag`, pinned by full sha) instead of a release job of its own. The tag is still `v<version>`, cut from a release commit on no branch with the CHANGELOG entry as the Release notes, so what a project pins and what `update-tool` follows are unchanged. No lockfile, `packageManager` or `@changesets/cli` dependency is added: the call names the pnpm and the changesets version, which the shared workflow runs through `pnpm dlx`. The guard tests that ran the old steps now pin the properties of the call, and say where the rest moved.

## 0.65.0

### Minor Changes

- 938e897: The "Do it for me" button is drawn (a11ign/a11ign#3982, the gap under #3431 Done-when 3). `answers.mjs` handled a `forme` press and no keyboard carried one, so no brief could ask for it. A brief that NAMES the act it would do, in one line `Do it for me: <the act>` (read by `parseChairmanAct`, `sources/requests.mjs`, as the other brief lines are), now draws a fourth button after Later, and the alert shows the same line so the chairman's OK is for an act he read. A brief that names no act draws none, as before, because a press would then OK an unnamed act (D1, a11ign/a11ign#3427). All or nothing, as the options are: the button counts against the keyboard's room, so a request whose options leave none for it carries no keyboard rather than one missing it. A procedure brief's keyboard is unchanged, and `doItForMe` is untouched.

## 0.64.0

### Minor Changes

- 944ed9e: `trace --aggregate` cuts each week BY REPOSITORY, reads agent-org's and lab's weeks BEFORE and AFTER their move apart (the week that holds the move is on neither side), and prints for each cut the FIRST-TURN SIZE of the per-row sessions and the TOOL-READ TOKENS (`Read`, `Grep`, `Glob` results, measured from the window's growth, stored on each turn as `toolRead`) apart from the start-up context. The ingest state is version 4, so every transcript is read again once to carry the new field. A figure the store cannot hold prints `not held`, never 0 (a11ign/a11ign#3967).

## 0.63.0

### Minor Changes

- 8e4cb29: `dora` reads the two release channels beside the four metrics: the lead time from a version's publish on `next` to the moment `latest` moved to it, and the share of the versions published in the last 14 days that `latest` has pointed at. The registry's `time` map does not record when a dist-tag moves, so the moment is the `Promoted to latest: <time>` line the promotion leaves in the version's GitHub Release notes; a version never promoted is counted at its current age and marked unpromoted, and a version whose record cannot be read (no Release, or `latest` names it and its Release records no time) leaves both readings `unknown`, never 0. The chairman's targets print beside the numbers from the one `DORA_METRICS` table (lead time for changes, now merge to `next`, under 30 minutes; `next` to `latest` under 24 hours); the share of versions qualified has none. `DORA_METRICS` grows from five rows to seven, so the retrospective trends two new numbers per npm repository, and a repository whose releases are tags prints both as `undefined`. A reading kept before this change prints the two as `unknown`. A project's own `dora.mjs` readers need no change: a reader without `promotions` leaves the channels `unknown`.

## 0.62.0

### Minor Changes

- c9915ae: Idle is a signal (a11ign/a11ign#3943). `org-health` gains `idle-with-open-rows`: when NO engineer holds a row (a `session:<engineer>` label, or an `in-progress` claim naming no session, which is not proof of an idle org) and open rows exist that are not waiting on a `Not-before:` date, the tick orders `ceo` in the same tick with one line naming each row and why it is not being built, grouped by reason with counts first (`31 unoffered (8 date-held, not counted): 16 BACKLOG, 5 PARKED, ...`). The reasons are a closed list: `NO_STATE_LABEL`, `TWO_STATE_LABELS`, `BACKLOG`, `PARKED`, `EPIC`, `BLOCKED_LABEL`, `BLOCKED_BY #n`, `WAITING_FOR <condition>`, `ANSWER_OWED <session>`, `LANE <owner>`, `B4 overlaps #n`, `SHELVED <reason>` and `READY_UNOFFERED`, the one that is a defect and not a state (a `ready` row the gate has no reason to withhold while nobody works). `idle-with-open-rows.mjs` is the pure reading (`idleWithOpenRowsReading`); it adds no `gh` call (the open rows and the gate's own `partitionUnclaimed` shelving list are already in hand) and a refused read is `unknown`, never an idle org. It clears the tick an engineer holds a row, and its order is keyed on the KINDS of reason so a backlog row filed while idle is not a second order.

## 0.61.0

### Minor Changes

- bc48dd2: Every open row is in exactly one state (a11ign/a11ign#3942). `claim-labels.mjs` gains `STATE_LABELS` (`ready`, `in-progress`, `backlog`, `parked`, `epic`, `blocked`) and `stateLabelFindings`, which names each open row with none (`NONE`) or more than one (`MANY`); a closed row is never a finding. The decline path stops writing a row to no state: `decline --answer=<session>` added only `answer:<session>`, which clears by being removed, so the answerer's correct act left fourteen open rows with no state label (read 2026-10-07 from each row's timeline; a fifteenth was a bare `gh issue create`). It now adds `backlog` in the same edit (the one state the gate does not offer and nobody has to remember to remove; `ready` beside `answer:` would be offered), keeps a state the row already holds, and its re-read refuses to report DECLINED over an open row that holds none. `ready:audit` gains a `state labels` check printing `NO STATE LABEL  #<n>` / `TWO STATE LABELS  #<n>  <labels>` against the count GitHub reports open (`labelless rows` could not see these rows: each still held `lane:any` or `out-of-release`). The org-health tick gains `row-without-exactly-one-state`, read from the open rows it already holds (no new call) and ordered to `product-manager` and then `ceo` the tick a row appears. `row-file` refuses a `--label` naming a second state beside the `backlog` or `ready` it writes itself. Pinned in `state-label-exactly-one.test.ts`, one case per shape, each beside a row that is in one state.

## 0.60.3

### Patch Changes

- ecc4a7a: The suite slots move from `~/.cache/agent-org/suite-slots` to `/tmp/agent-org-suite-slots-<uid>` (a11ign/a11ign#3935, found on #3932). Under `codex sandbox` with `writable_roots = ["/tmp"]` the home is read-only, so `pnpm run verify` stopped at the slot (`cannot create .../slot-0.lock: Read-only file system`) having run nothing, and a reviewer could not run it. The path is the same for every caller whatever its `HOME`, `XDG_CACHE_HOME` or `TMPDIR` (a literal `/tmp`, never `os.tmpdir()`, which follows `TMPDIR`), so the limit stays host-wide (#3536), and the directory is made 0700. `waits.log` moves with it. For the one run in which an older checkout is still holding a slot under `~/.cache`, up to four suites can overlap; `/tmp` is cleared at boot, which takes the wait record with it. Pinned in `suite-slots.test.ts`: the default is one path whatever those three variables say, and a caller with a read-only home and a private `TMPDIR` takes a slot without writing under the home.

## 0.60.2

### Patch Changes

- e769620: The gate prints `NO PRODUCT ROW OFFERABLE (share N/10)` when its state changes, and once a day while it stands, not on every tick the shelf is empty (124 lines in 3 h, which the repeating-lines detector rightly offered as a fault). `offeredByShare` remembers the last line in `product-share-line.json` beside `engineer-starts.json`; a tick that stocks the shelf (a product row on offer, or the share at the floor) clears it so a recurrence prints, and a memory that is absent, empty, unparseable or unwritable prints and never throws. The line's text is unchanged. a11ign/a11ign#3929.

## 0.60.1

### Patch Changes

- dc27525: The DORA lead-time read no longer spends one `compare` per release. A repository that releases on every merge read `Lead time for changes: unknown -- ancestry of #304 could not be read`: 317 releasable changes asked about nearly all 184 releases in the window, one ~4 s `compare` each, and the 240 s repository budget (89 s of it spent resolving the releases) ended after 34. The newest release's range now lists the history from the oldest change in order, so ONE read places every release, by its own commit or else by its only parent (a tag is usually a one-commit "Release x.y.z" cut from a main commit and never merged back); a release or commit that history does not place is asked of its own range, as before. When every release is placed the first containing one is found by the same walk in time order as ever (free, and exact for a backport published after a newer release); when some release needs a read the releases are bisected, `O(log n)` reads per change, and a release answered once is remembered for every later change. A refused `compare` in the middle still ends `unknown`, never the neighbouring release's answer. A metric refused after the time limit was hit now says `(<call> hit its time limit)` on its reason, whichever metric it is, instead of blaming an ancestry. The budget now also binds an injected `range` reader. a11ign/a11ign#3910.

## 0.60.0

### Minor Changes

- c311f3d: A reply can say how many rows are open: `{{open.count}}`, the number of open issues, pull requests not counted (a11ign/a11ign#3909). Until now no reader returned a count of open rows, so a liaison asked "how many issues are open" guessed placeholder names (`{{open.count}}`, `{{issues.count}}`, `{{issue.count}}`) until it typed the bare figure under `My read:`, an opinion where a fact was asked for. The free-text filter is unchanged: a figure typed in the words is still refused, including the one the reader returned. The liaison's brief restates the vocabulary, so a project that pins it learns `open.count` from `PLACEHOLDER_NAMES`.

## 0.59.1

### Patch Changes

- 75bd8b8: The work gate takes the claim labels off a CLOSED row whose only listed holders are standing seats once it has been closed more than 24 hours. A standing seat is always listed, so the #3883 rule (a listed holder keeps its closed row) kept a seat's closed row for ever and the gate said `keeps its claim labels` on every tick, until the repeating-lines check ordered the seat. A row closed within the day, a row with a listed `worker-<n>` holder, and a row with a missing or unparseable `closedAt` are still kept. `readClosedClaimLabelRows` now reads `closedAt`. a11ign/a11ign#3900.

## 0.59.0

### Minor Changes

- a44be06: The tick's last completion is also written to one standing COMMENT (a11ign/a11ign#3896), because the control plane's token has no scopes and GitHub answers it `403` for the Actions variable `GATE_LAST_TICK` while it reads every public object. `writeHeartbeat` now EDITS comment `HEARTBEAT_COMMENT_ID` on the closed issue a11ign/a11ign#3880 (authored by `a11ign-ai-workers`, the identity the work-tick unit runs as, since only the author may edit), so the comment's `updated_at` is the last completion on GitHub's own clock and `curl` reads it with no `Authorization` header. The body differs on every tick (`<!-- gate-heartbeat -->`, the epoch milliseconds and an ISO stamp): measured, an edit that changes nothing does NOT move `updated_at`. The variable write stays, and the two fail separately: a failed comment write says one `HEARTBEAT COMMENT NOT WRITTEN` line on stderr, never changes the tick's exit, and never creates a comment (a missing one fails loudly).

## 0.58.3

### Patch Changes

- b06144e: The work gate takes the claim labels (`in-progress`, `started`, `session:*`) off a CLOSED row whose `session:` holder herdr does not list. The close path strips only a close it drives itself, so a row closed by hand, as not planned, or by a `Closes` GitHub resolved with another actor kept its claim for ever. The gate reads the closed rows carrying `in-progress` (one call, labels only), compares each holder with the herdr listing it already reads (and only a complete one), and strips through the close path's own decision; a row whose holder is listed is named on stderr and left alone. `labelsToStrip` and the strip itself move to the leaf `claim-label-strip.mjs`, which `close-rows-for-merged-pr.mjs` re-exports, so the gate need not import the close path. a11ign/a11ign#3883.

## 0.58.2

### Patch Changes

- 481cf8a: A `gh` call inside the gate's batch is cut at 30 s, as `defaultRun` cuts one run on its own. `BATCH_WORKER`'s `execFile` had no `timeout`, and the `execFileSync` around the worker had none either, so a stalled `gh` held the whole batch (the gate's, the claim's and the wake's pre-claim read) until the tick's own `TimeoutStartSec`. A cut call now answers as a refused one (`failed`, `status: null`, `code: "ETIMEDOUT"`, its stderr), so every caller's fail-open verdict and log line stand and the other calls' answers are intact. The worker's own wait is 5 s longer than the call's; if the worker is killed anyway, `runBatch` throws and the caller runs its calls one by one, as it already did. a11ign/a11ign#3843.

## 0.58.1

### Patch Changes

- c99d7fd: The tick's stuck escalation writes the question it asks, and asks again once (a11ign/a11ign#3874). `escalateStuck` labelled #3289 `answer:ceo` as the tick's own account with no comment, so `ceo` found no question, guessed one, removed the label, and the worker read the guess as an answer to a question it never asked; the key was then recorded as escalated and 31 later ticks said `ALREADY ESCALATED` to nobody. Now the label is preceded, in one call site, by a comment naming the cause key, the `MAX_DELIVERIES` count, that no session has acted on it, the target session's state read from herdr, and who can answer; a comment that fails is a `COULD NOT ESCALATE` with no label and no record, so the next tick retries. A cause whose label was removed and is still true 60 minutes later (`REASK_AFTER_MS`) is asked once more: one comment carrying a `stuck-reask` marker, the elapsed time and the earlier answer's comment id, and the label back. The row is the state, so nothing is added to the ledger: the label's last event says when it came off and the marker says it was re-asked. The seam is `escalateStuck`'s `ask`, which `escalationMemory` (now exported) always supplies; a test pins that wiring. A label that fails after its comment landed is retried as the label alone (a `stuck-escalation` / `stuck-reask` marker newer than the label's last event), never a second comment.

## 0.58.0

### Minor Changes

- dec5e27: The gate offers the engineer pool a product row first until at least 6 of the last 10 engineer starts were product rows (the chairman's capacity order, a11ign/a11ign#3820). A row is a product row when a Region entry lies under a `releasablePaths` entry of a `dora` repository other than agent-org's own, so a row cannot claim to be product without naming its files; an empty or unreadable Region counts as org and is named. When no product row is offerable the gate offers org rows as before and prints one `NO PRODUCT ROW OFFERABLE (share <n>/10)` line: an engineer is never left idle to hold a ratio. The last ten starts are kept in `engineer-starts.json` beside the gate's other state, read from the open rows the tick already has (no extra `gh` call). A project's `.agent-org/project.json` needs nothing new: the rule reads its `code` and `dora` lists.

## 0.57.0

### Minor Changes

- 9416eb4: The gate's tick writes its last COMPLETION to one GitHub object, so something off the agents host can read it without an ssh into a machine that may be frozen: the Actions variable `GATE_LAST_TICK` of the project's tracker repository (the declaration's first), set to the same epoch milliseconds `work-tick-completion.json` holds. It is written once, from `finish()`, AFTER the file and only on a tick that reached the end of `main()` (never on a `CRASH`), so it means what the file means. A write that fails says one `HEARTBEAT NOT WRITTEN` line on stderr naming the repository and variable, and never changes the tick's exit: the reader then sees a stale value. The variable must exist already (`gh api -X POST repos/<tracker>/actions/variables -f name=GATE_LAST_TICK -f value=0`); the tick only overwrites it.

## 0.56.9

### Patch Changes

- c9fb312: `src/private-tmp.test.ts`'s `LIVE` test is skipped, with its reason stated, when it is not reading a run of agent-org's own rstest config, instead of failing the file: under `tsx --test` (what `pnpm run verify`'s `agentOrg` step runs) `A11Y_PRIVATE_TMP_RUN` is never published, and in ci.yml's `agentOrg` layout `scripts/` is not copied, so the file's static import of the config died at load. The config is now imported only when it is on disk, and `liveSkipReason` is pinned both ways (each reason, and no skip when the config and the run root are both present). Under agent-org's own rstest run the `LIVE` test still runs and passes.

## 0.56.8

### Patch Changes

- b2c049f: The gate's `gh` runner is cut at 30 s (`GH_READ_TIMEOUT_MS`, the same bound `wake.mjs`'s `defaultGh` uses). `defaultRun` ran `gh` with no `timeout`, so one `gh` that never returned held the whole tick until the unit's `TimeoutStartSec=600` killed it, and every lane's reads went with it; `systemctlRun` and `herdrRun` already had one. A call that hits the bound is killed and thrown as the `ETIMEDOUT` refusal every reader already turns into `null` for its own lane, with one line on stderr naming the subcommand (`GH CUT in <repo>: \`gh pr list\` ran past 30 s and was killed`); the other lanes' reads go on. The batched path (`BATCH_WORKER`) is not bounded by this change and is the row after it (a11ign/a11ign#3843). This does not say a hung `gh` caused any of the 600 s kills in the journal; the line it writes is how a next one will be told.

## 0.56.7

### Patch Changes

- e11e05f: `prune-tmp.mjs` prints `tmp-entries: <N>` as the first line of every run (a11ign/a11ign#3868, from #3849's done-when 2): the number of entries directly under the directory it was pointed at, read at the start of the run, so the next run reads what this one's removals left. The unit runs every minute, so `journalctl --user -u a11ign-tmp-prune.service --utc` becomes the daily record of the count, with no new unit or file. The count comes from the one `readdir` the run makes: the doomed, fixture and review lists now share it instead of each reading a directory of ~120,000 entries again (three reads before, one after). It counts dotfiles too, which `ls /tmp | wc -l` does not. A root that cannot be read prints `tmp-entries: unknown`, never `0`.

## 0.56.6

### Patch Changes

- 683137a: A test that spawns `wake.mjs` as a process no longer waits the real five-second `/clear` settle. `wake.mjs` reads `AGENT_ORG_TEST_SETTLE_MS` for the blocking sleep behind the settle; the spawning tests set it to `0`. It is absent in production (no file under `host/` names it, pinned in `wake.test.ts`), it can only shorten the wait (a larger or malformed value is ignored), and `CLEAR_SETTLE_MS` stays `5_000` with the two `THE DEFAULT IS REAL` tests unchanged. Eleven spawning tests across five files each paid one real wait, about 55 s of test wall in all; measured before and after on the same machine. a11ign/a11ign#3769.

## 0.56.5

### Patch Changes

- 631675c: `auto-arm.yml`'s per-PR `arm` job no longer arms a pull request that carries a `hold:` label (a11ign/a11ign#3867). The job armed on the event alone, so a hold stopped `arm-pr.mjs` and `auto-arm-sweep.mjs` (both read `armabilityOf`) and did not stop the path that fires first: a11ign/agent-org#311 was marked ready with `hold:worker-3853` on it and armed eight seconds later. The step now reads the event's labels through `env:` (never interpolated into the script), prints one `AUTO-ARM: not arming` line naming the holders and `armabilityOf`, and exits 0, since a refusal is a done. The prefix is a `HOLD_PREFIX` env literal mirroring `pr-hold-state.mjs` (the job runs on `actions/checkout` alone and cannot import it), and `auto-arm-workflow-honours-hold.test.ts` runs the step's own script with a recording `gh` and fails if the two prefixes drift. A label that merely contains `hold` (`on-hold`, `holdout`) does not hold. Lifting a hold still arms nothing (`unlabeled` fires no arm).

## 0.56.4

### Patch Changes

- b51fe53: The gate names a refused read of one sha, and a stale evidence head says nothing (a11ign/a11ign#3724). `readPatchId`, `readCommitShas` and `readFailingChecks` handled a refusal and returned `null`, but `defaultRun` inherits stderr, so `gh`'s own bare `gh: Not Found (HTTP 404)` reached the journal beside it, naming no repository, pull request or sha (30+ ticks from one review of a11ign/lab#4 naming a head a force-push had removed). The three now read with `gh`'s stderr captured. A 404 or 422 on a compare or commit path is a sha that resolves to nothing and prints nothing: the pull request is read at its head alone, as before. Any other refusal (403, 5xx, a timeout, a 404 of a pull request's commits) is ONE line per tick naming the repository, the path (the sha elided, so every head is one line) and the status. Every other `gh` call is unchanged, and no call or phase is added (#3566's freeze).

## 0.56.3

### Patch Changes

- 00fb55e: The wake-drain overlap test (#3566 9b) no longer races the scheduler. Its stub `gh` paused 100 ms or 400 ms and the test asserted every read had started before any ended, which failed at host load 24 to 33 when a Node start-up outlasted 100 ms (4 of 6 `verify` runs red on correct code). The stub now answers only after every declared repository's read has stamped its start, and the first repository's read also waits for every other's end, so overlap is a condition the reads must meet rather than a margin; a one-by-one reader runs out a 15 s give-up and fails. Test only: no shipped code changes. a11ign/a11ign#3861.

## 0.56.2

### Patch Changes

- 40a4767: The gate's `pr-codeowner-review-missing` no longer names a pull request on the strength of another repository's with the same number (a11ign/a11ign#3720). It matched each PR to its files by number alone, so `lab#3` (one file, `packages/lab/package.json`) was named because `toolchain#3` touches a workflow, and `ceo` was ordered to review a dependency bump twice; the same defect could also leave a PR that does touch an owned path unnamed. The files are now keyed by repository and number (`subjectRef`, the gate's own spelling), so a tracker PR and a sibling's with one number stay two entries. The other number-keyed maps in `work-gate.mjs` read one repository each (the tracker's rows, the primary's open PRs) and are unchanged.

## 0.56.1

### Patch Changes

- ab89963: A keyed review tree links the clone's `.pnpm` along with its `.bin`. pnpm's shims in `.bin` find their package by `$0`-relative path without following the symlink, so a tree that linked `.bin` alone had shims pointing at a store that was not there, and a keyed reviewer of a pnpm repository could not run `pnpm exec <bin>` and posted an escalation instead of a verdict (screenreader-fleet#2). The clone is still never written, and its other dot entries are still not linked. a11ign/a11ign#3728.

## 0.56.0

### Minor Changes

- 6d59292: `worktrees:prune` releases a HELD tree whose row has closed, and a run removes a bounded number (a11ign/a11ign#3850, found in #3846). A stamped tree that `heldByOwner` refuses (no commit of its own, or detached) is now removable when every row it names is CLOSED (`rowsClosed`, read over `gh` only for such a tree) and git has not touched it for `CLOSED_ROW_RELEASE_AGE_MS` (six hours), with the same dirty, unmerged and `runs/`-record refusals as before: the 2026-10-06 run refused 269 of 336 worktrees because `.a11y-owner` is a copy of a claim nobody releases. One run removes at most `MAX_REMOVALS_PER_RUN` (25) trees with `PAUSE_BETWEEN_REMOVALS_MS` (250) between them, stops walking there, and the report says how many worktrees it did not examine; `worktree-prune.service` now runs under `Nice=19` and `IOSchedulingClass=idle`. No cap on live worktrees is added to `row-claim claim`: 356 worktrees against 7 open claimed rows, measured 2026-10-06, is a backlog of finished trees, and a claim-time cap would stop every claim until this prune drained it.

## 0.55.3

### Patch Changes

- 65c57ea: A row CLOSED while it still carries the claim has its claim released by the gate, and its per-row `worker-<n>` interrupted when herdr reports it `working` (a11ign/a11ign#3535). A new `closed` release reason sits beside `stalled`, `blocked`, `merged` and `gone`; the interrupt is an Escape with no prompt (a stop, so no wake is spent), after which `spareDecision` ends the instance as it ends any that holds no open row. A standing seat is released and never interrupted; a row closed by its OWN pull request (the claimed branch, the row suffix or the title reference, as `ownsPr` reads them) keeps the merged release it has, while a row closed by somebody else's pull request is still released. The read is ONE aliased `api graphql` call for the rows of the listed `worker-<n>` instances (`issue(number: n)` each), made ONLY when herdr lists at least one and asked inside the follow-ups' wave, so a tick of an org running no instance pays nothing (`GH_READS.conditionalOnListedWorker`, not an unconditional read). It is asked by number and not by `--label in-progress`, which today returns 264 closed rows that nobody holds.

## 0.55.2

### Patch Changes

- 5ca2d78: The `tick-cost` line names the GitHub-status call as a phase of its own (a11ign/a11ign#3730, split out of #3723): `work-tick` reads the wall from the line the gate already prints on stderr (`github-status: operational (call N ms).`, `github-status: UNKNOWN (...; N ms)`, or the `GITHUB INCIDENT:` line) and reports it as `phases["github-status"]` beside `gate`, so the call is readable on every tick against #3566's target without a person grepping the journal. The phase has a `wallMs` and no `cpuMs`, because the gate timed it and nothing measured its CPU; it sits inside `gate`'s wall, so the two are read beside each other and never added. A line that is absent, or says `wall not read`, adds no phase and no failure. Nothing else changes: no new call, no new order, and the status fetch, its timeout and its cache are as #3723 left them.

## 0.55.1

### Patch Changes

- b2d6d22: Every test run gets a private `TMPDIR`, and a test file that leaves anything in it is named in the run's report (a11ign/a11ign#3854, from the #3846 host-hang incident, where `/tmp` held ~121k test temp dirs that nothing removed). The rstest config's `globalSetup` (`src/private-tmp.ts`) creates `~/.cache/a11ign/tmp/run-<stamp>-<pid>-<random>` before the first file; each test file's worker (`src/private-tmp-setup.ts`) gets its own directory inside it and `TMPDIR` points there, so `os.tmpdir()` and every child process land in it. When the run ends, pass or fail, the teardown names each file that left an entry (on a passing run too), then removes the run one entry at a time, never with one recursive `rm`. Every removal refuses an empty or unset path and anything not under `<base>/run-*`. A leak turns the run red (#3848's fixes have landed, and a full run reports none); `A11Y_PRIVATE_TMP_LEAKS=report` downgrades it to the report alone. tsx's and V8's own `tsx-<uid>` and `v8-compile-cache-<uid>` caches are not a test's and are not named. #3849's tmpfiles rule ages out the `run-*` of a killed run. Test tooling only; no shipped command changes.

## 0.55.0

### Minor Changes

- 99d30e4: `org-health` raises `fleet-auto-off-refusing` when the fleet's auto-off timer has refused to power workers off for more than 15 minutes (a11ign/a11ign#3853, incident #3846, 2b). On 2026-10-06 that timer refused 2,569 times over about twelve hours and nothing that raises read the record it keeps, so idle workers stayed on. `autoOffRefusalReading` trips on a refusal whose FIRST tick (`refusal.since`) is over `AUTO_OFF_REFUSAL_MINUTES` (15) old, naming the reason and the age in the order `ceo` gets. The tick reads `runs/fleet-auto-off-mirror.json` (`AUTO_OFF_MIRROR_PATH`), shaped `{ readAt, record }`, which `fleet-watch` writes after its hourly ssh read of the control plane's own record (a11ign/a11ign#3860); the tick itself never ssh-es and the control plane's file stays root-only. `readAutoOffRefusal` is what `orgHealthTick` calls when the caller gives no `autoOff` fact. It is a stated unknown, never a clear, when the mirror is absent or unparseable, when it was read over `AUTO_OFF_MIRROR_STALE_MINUTES` (120) ago (the watcher did not look), when the record's last tick was over `AUTO_OFF_RECORD_STALE_MINUTES` (5) before `readAt` (the timer had stopped; judged against `readAt`, not the tick's clock), or when the refusal carries no `since`: `at` is rewritten every ten seconds and would read every standing refusal as brand new. `since` is the producer's to write (`fleet-auto-off.mjs`, a11ign/a11ign#3859, outside this repository) and a tick that proceeds ends the run, so until both rows land the signal reads unknown on every tick.
- 8f17a31: `prune-tmp` is now run by a timer and removes in small batches (a11ign/a11ign#3849, incident #3846). A third family is classified: a directory directly under `/tmp` carrying one of the prefixes the repository's own test fixtures use (`FIXTURE_PREFIXES`), removable when its newest write is over an hour old and no process holds it. A run removes at most `MAX_REMOVALS_PER_RUN` (300) filesystem entries, one call each from the leaves up with a pause after each, and never a recursive delete of a whole tree; a fixture is first renamed `.prune-tmp-doomed-*`, so a tree the budget stopped inside, or a run that was killed, is finished first by the next run. A run over an empty `/tmp` prints `nothing to remove`, and a run's report tallies thousands of young fixtures by reason instead of listing them. The new `tmp-prune.service`/`tmp-prune.timer` run `prune-tmp.mjs --apply --fixtures-only` every minute under `Nice=19` and `IOSchedulingClass=idle` (the review and scratchpad families still wait for #2166's announced cycle), and `a11ign-tmp.tmpfiles.conf` is a user tmpfiles rule that ages `~/.cache/a11ign/tmp` (the private root #3854 and #3855 create per run) out after one day; `host:install` copies it to `~/.config/user-tmpfiles.d/`.

## 0.54.24

### Patch Changes

- 3135203: A test that makes a temporary directory removes it, and a guard fails the suite for one that does not (a11ign/a11ign#3848, incident #3846 1a). On 2026-10-06 `/tmp` held 121,411 entries and 14 GB, 6,448 of them `verify-stamp-test-*` from one test file that called `mkdtempSync` and never removed. `src/lib/tmp-fixture.ts` gives a test `tmpDir(prefix)` (removed in `afterEach`, so a killed run leaves at most the directory in flight) and `tmpDirForFile(prefix)` (for one every test in the file shares, removed in `after`). `src/tmp-fixtures-are-removed.test.ts` reads every test file and the support modules that build fixtures, and names each that calls `mkdtemp`/`mkdtempSync` or runs `mktemp -d` with no removal reachable from an `after`, `afterEach`, `afterAll`, `.after(` or `finally`; a removal named only in a comment, at the end of a test body, or on `process.on("exit")` does not count. It was red on 20 files and each is fixed, along with `host-units.test.ts` and `prune-tmp.test.ts`, whose partial cleanup left 26,000 and 4,309 entries. A live test runs the fixed files under `node --test` with a `TMPDIR` of its own and asserts it is empty afterwards. No change to what the tool does.

## 0.54.23

### Patch Changes

- 6106dc3: The wake's check before it starts an engineer (`spawnClaimability`) reads each declared repository's open pull requests together instead of one after another: the eight `gh pr list` calls, 3.9 to 5.3 s one at a time on the live host, now cost the slowest of them. The read goes through the batch the claim and the gate already use (`readWithFirstWaveTogether`), only for the wake's own `gh`, so a test's fake `run` still sees its calls one at a time. Same commands, same repositories, the list in the repositories' own order, and the same fail-open: a refused repository leaves the read inconclusive with the `row-claim: could not read <repo>'s open pull requests` line and the wake's `could not read the open pull requests` line unchanged. The read still happens before the worktree and the instance are made.

## 0.54.22

### Patch Changes

- 767375a: `row-claim claim` makes its four `gh label create --force` together instead of one after another. They create-or-update each label to the same colour and description every time, so none depends on another; on one real claim tick they were 3,168 ms of the claim's 15,662 ms, and the same four measured 3.3 to 3.7 s one at a time and 0.9 to 1.6 s together. The commands are unchanged, they still run before the fresh label read, the label `PUT` and the re-read after it stay one at a time and in order, and a create GitHub refuses (or a batch that cannot start) is said aloud and then asked one at a time, which throws the error the claim always threw before any label of the row is written. a11ign/a11ign#3566, slice 9 of the tick's cost.

## 0.54.21

### Patch Changes

- 0dd3ec8: A review tree is now given the registry's `@a11ign/*` packages of the tick's checkout, not only the workspace's. `linkReviewDependencies` linked third-party entries, skipped the root `@a11ign` directory whole, and then deleted every entry of the tree's scope that was not a workspace package, so since the split (`@a11ign/screenreader-fleet`, `@a11ign/screenreader-worker`, `@a11ign/toolchain` are the registry's) a reviewer of a PR importing one died at `ERR_MODULE_NOT_FOUND` before its Acceptance ran (#3806, #3834). Each entry of the tick's root scope that does not lead into `packages/` is now linked to the tick's own, kept by the stale sweep, and removed again once the tick's checkout drops it; a package the reviewed head declares in its workspace still wins by name, so the tree's source is what is reviewed. It reads the one directory the tick already holds. Measured against the live primary at `8940cc2b6`, a fresh tree's `node_modules/@a11ign` held six workspace entries before and those six plus the three registry ones after, and the link took about 12 ms either way.

## 0.54.20

### Patch Changes

- a9a2f54: The isolation gate's copy leaves out the checkout of a layer that has a repository of its own (`layers.json`, a layer with a `remote`) and says how many it left out, because that layer publishes from its own repository and its `prepack` needs a `pnpm` the lab does not have. This matches the original, which `agent-org-wiring.test.ts` compares (a11ign/a11ign#3830).

## 0.54.19

### Patch Changes

- 365cb79: `primary:update` no longer rebuilds the primary checkout when nothing moved. The build ran on every tick (the `work-tick` unit runs this step first, about 30 times an hour) and cost 11.6 to 12.4 s of wall clock and 27.6 to 29.9 s of CPU for a build that changed nothing, measured on a scratch clone at an idle host; that CPU is outside the tick process, so the `tick-cost` line never counted it. The build is now skipped only when ALL of these hold: HEAD did not move, the last SUCCESSFUL build was of this exact sha, and every `packages/*/dist` that build left is still there and not empty. The record is a stamp at `.git/primary-build-stamp.json`, written only after a build returns, so a failed build leaves none and is retried on every tick as before, and a `dist` somebody deleted is rebuilt. A project needs to do nothing to take it; the first tick after the release builds once and writes the stamp.

## 0.54.18

### Patch Changes

- 2bf31d8: The gate reads the NEWEST comments of a claimed row, not only the first 100. `gh issue list --json comments` returns a row's first 100 comments, oldest first, and says nothing about the rest, so on a row with more the claim-stall pass took an old claim record for the newest and read an already-merged pull request as "merged after the claim": #3566's claim was released twice within two minutes each time. A row that comes back at the cap is now re-read from its end in ONE batched GraphQL call for all such rows (`comments(last: 100)`, handed on in the same oldest-first shape); a tick with no row at the cap makes no extra call. A capped row whose end cannot be read is left out of the page, so the claim-stall pass skips it instead of releasing it. a11ign/a11ign#3821.

## 0.54.17

### Patch Changes

- 1261c99: A `trunk-red` order for an author who has ended, refused only because every engineer seat is `working` or holds its one row, is a DEFERRED capacity wait under the half-hour limit and no longer a fault from its first tick (a11ign/a11ign#3814). `routeWithFallback` writes `no workspace labelled "<author>"; and the fallback "engineers": no engineer is idle ...`, which the anchored `CAPACITY_REFUSAL` did not match, so the order was `UNDELIVERED` and counted as `nowhere to go` for 30 ticks on 2026-10-06. Only an ABSENT author and only the `engineers` fallback are accepted; an idle seat, a `; no spawn:` tail, an author that is merely `working`, or any other fallback stays a fault.

## 0.54.16

### Patch Changes

- 441bf3b: The `tick-cost` line gains `phaseCalls` (a11ign/a11ign#3566, slice 7): for the calls the tick's own process starts inside a phase (`tearDownSpares`, `tearDownReviewers`, `recover`, ...), the same count and wall per `<program> <subcommand>` that `subcommands` gives for the whole tick, so the 8 to 10 s the two teardowns take can be read as the calls that make it. A census record carries the phase the meter had set when the child started; the meter sets it around each step and clears it in a `finally`, so a throwing step cannot leave a stale name. The gate's and the wake's own children are another process and stay counted whole-tick. Nothing in the tick changes: no new call, no new order.

## 0.54.15

### Patch Changes

- 5de1abd: The gh call ledger's caller test no longer fails under a long `TMPDIR` (a11ign/a11ign#3807). The ledger keeps the first 160 characters of the parent's command line, so a fake caller spawned by an absolute path under an agent session's scratchpad was cut before its script name. The test now spawns it as `fake-caller.sh` from inside its directory. Test only: `host/gh` is unchanged, because a caller line cut at 160 characters is its documented shape.

## 0.54.14

### Patch Changes

- 9148deb: The gate asks the tracker's lanes and the other repositories' lists as one wave instead of two. `readTrackerLanes` (three `gh issue list`/`label list` calls) and `readOtherScopes` (one `gh pr list` per other declared code repository) each made their first reads together but one after the other, and neither needs the other's answer: in a gate run with its spawns traced the first was one batch of 1.7 s and the second the next of 1.3 s. `readLanesAfterOutageCheck` rehearses both once, sends the calls of both as one batch (`readWithFirstWaveTogether`, the seam slices 2 to 5 use), and replays each reader its own answers, so the commands, their parsing and every verdict are the readers' own and only when the waiting happens moves. It is asked where the tracker lanes already were, after the check that both of `readPrs` and `readReadyRows` were refused, so an outage tick asks no more refused questions than before, and those two reads stay outside it. What a rehearsal cannot foresee (a chairman row's events, read once the list is in hand) still runs on its own. a11ign/a11ign#3566, slice 6 of the tick's cost.

## 0.54.13

### Patch Changes

- c92f324: The test for an unreadable deferral record no longer fails under a long `TMPDIR` (a11ign/a11ign#3792). The log line keeps the first 160 characters of the error, which names the record's path before what was wrong with it, so an agent session's scratchpad cut the assertion's text away. The test now gives the ledger as a relative path from inside its directory, so the path the message names is `./wake-deferred` whatever `TMPDIR` is. Test only: `wake.mjs` is unchanged.

## 0.54.12

### Patch Changes

- b080069: The claim asks what it checks before it writes together instead of one after the other. `claimRow` read the row's body, its `blockedBy` edge, the rows the session already holds and then each declared code repository's open pull requests through the synchronous `gh`, one round trip after another (15 synchronous reads and 9.2 to 10.4 s in a read-only run at load 50 to 58). The checks now run once as a rehearsal against empty answers, the reads they make first go out as one batch through `readWithFirstWaveTogether` (the seam the gate's slices use), and the checks run again against the real answers: 4 synchronous reads and 3.6 to 4.0 s, the same 15 calls in all. The commands, their parsing and every verdict are the checks' own and no rule file is edited. Nothing from the first write on is batched: the labels the claim reads before the checks and again right before the write stay fresh and sequential, and a write is never rehearsed. A refused read replays as the throw it was; what the rehearsal cannot foresee (the claimed rows' Regions, which wait for a Region that names a file) still runs on its own. The one difference is on the failure path: B4 stops at the first repository whose list is refused, while the batch had already asked the others'. a11ign/a11ign#3566, slice 4 of the tick's cost.

## 0.54.11

### Patch Changes

- 892cdbf: The gate asks for its tracker lanes together instead of one after the other. `main` read the backlog, `needs:chairman` and open lists, then the claimed rows' comments, the closed-answer label list and the recently closed rows, each through the synchronous `gh`; they now go out as two batches (`readTrackerLanes` after the outage check, `readOpenRowFollowUps` once the open rows are in hand) through `readWithFirstWaveTogether`, the seam slices 2 and 3 use. The commands, their parsing and the orders are unchanged, no read is added (the conditional ones stay conditional on the rows in hand, and the lists are still asked after the check that both pull-request and Ready reads were refused), and a refused read is that lane's `null` and nobody else's. What a batch cannot foresee (a chairman row's events, the closed-answer searches built from the label list) still runs one at a time. a11ign/a11ign#3566, slice 5 of the tick's cost.

## 0.54.10

### Patch Changes

- b79753b: The three process-form sweep tests (`arm-refuses-an-ejected-pr`, `arm-refuses-open-blocker`, `pipeline-lane-authorship`) no longer wait the sweep's real 2 s between re-reads (a11ign/a11ign#3768). They spawn the whole `auto-arm-sweep.mjs` against a fake `gh` that never changes its answer, so no injected `sleep` reached the wait and each read exhausted its retries in real time. `waitBetweenReads` now takes the wait from `AGENT_ORG_SWEEP_WAIT_MS` when it is a whole number of milliseconds, and the three tests set it to `0` in the spawned sweep's environment. Unset, empty or malformed is the real wait (`CONFIRM_ARMED_WAIT_MS` and `MERGED_MEANWHILE_WAIT_MS`, both still `2_000`), so production is unchanged: no unit, workflow or non-test source sets it, and `sweep-wait-override.test.ts` pins that, the default and the garbage-is-not-zero rule. Measured with an `Atomics.wait` preload on the same host: 33 waits of 2 s before (12, 12 and 9), the same 33 calls at 0 ms after; wall 25.5 s, 26.0 s and 19.4 s before, 3.3 s, 4.1 s and 2.7 s after.

## 0.54.9

### Patch Changes

- d2067cd: The gate asks for the timelines of the answer-given lane together instead of one after the other. `answerGivenOrders` read one `issues/{n}/timeline` per touched claimed row through the synchronous `gh`, so the lane cost the sum of its reads; the reads now go out as one batch (`readWithFirstWaveTogether`, the one the other repositories' reads use), and the commands, the orders and their order are unchanged. Every touched live row is read, even where the 8-order cap would have stopped the old loop early, because a row's order count is known only after its timeline is read; the orders returned are still the first 8. A refused timeline is that row's silence and nobody else's. a11ign/a11ign#3566, slice 3 of the tick's cost.

## 0.54.8

### Patch Changes

- 9adf2bb: The gate's per-tick `github-status: operational (call N ms).` reading (a11ign/a11ign#3723) is an expected repeating line: `repeating-lines.allowlist.json` names it, so the detector stops offering it to `orchestrator` after 30 ticks. Its other two states, `github-status: UNKNOWN (...)` and `GITHUB INCIDENT: ...`, stay offered.

## 0.54.7

### Patch Changes

- 84373b3: The daily DORA read can no longer stop a tick (a11ign/a11ign#3736). It kept nothing until every declared repository was read, so a tick killed at `TimeoutStartSec=600` (23:59:18Z on 2026-10-05, 00:10:21Z the day before) wrote nothing and the next tick began the whole read again, every tick, until the UTC date changed. Now each repository's reading is written to `dora-reading.json` the moment it is taken (`resumableDora`), every repository is read at the first one's `now`, and a tick spends at most `DORA_TICK_BUDGET_MS` (60 s) before it stops between repositories, always reading at least one. The retrospective is offered only when every declared repository has a reading, and a tick that has not reached them all offers nothing and logs `the DORA read has N of M repositories`; the merged-list, journal and transcript reads are not made on such a tick. Every child `dora.mjs` and `org-retro.mjs` start carries a timeout (`READ_TIMEOUT_MS`, 90 s; `REPOSITORY_BUDGET_MS`, 240 s for one repository in total), so a hung call ends at the bound, names itself in the repository's `unknown` reason, and is never a 0. A cache of the old shape (`{ date, report }`) is read as a miss.

## 0.54.6

### Patch Changes

- 1826c34: `org-health`'s `runner-behind-newest-release` reads the CI runner from the run that gates `main` today, and an unreadable runner says the same thing on every release. The reader asked `ci.yml/runs?branch=main&status=completed&per_page=1`, which on a repository whose `ci.yml` runs on `merge_group` (on a `gh-readonly-queue/...` branch) answers the last `push` to `main` for ever: `a11ign/a11ign`'s was 2026-09-18, a failed run whose log names no version, so the reading was UNKNOWN on every release with no event that could clear it. It now asks for the newest completed `merge_group` run first, and falls back to the newest completed run on `main` for a repository with no queue. Three things had to change with it. The resolver notice since #3534 is `##[notice]resolved vX.Y.Z, the newest stable of N tags, into <dir>` and not `agent-org resolved vX.Y.Z`, so `RESOLVER_LINE` reads both, and a CI that cloned the newest tag at run time is `current` (a release cut after its last run is what its next run takes, so it is never `behind`, which with a release every 23 minutes it would otherwise be nearly always). The log of a real run is megabytes (5.0 MB measured), past `execFileSync`'s 1 MiB default, which ended the read in `UNREAD`, so `gh` reads up to 64 MiB. And the unknown's text named the newest release (`no runner is behind v0.54.4, but 1 could not be read`), so the same unreadable runner was a different line on every release; it now says `the newest release`. A repository with no completed run on either question is still `UNREAD`, and a run whose log names no tool is still UNKNOWN.

## 0.54.5

### Patch Changes

- 4b79426: A claim is no longer refused by a local branch that holds nothing `origin/main` lacks (a11ign/a11ign#3745). `row-claim claim --branch=<b> --worktree=<p>` asked only whether `refs/heads/<b>` existed, so the first slice's leftover branch of a multi-slice row refused every later claim of the row: #3566 was offered and refused on 93 ticks in 24 hours. It now asks what the branch holds. A tip that is an ancestor of `origin/main`, with no worktree holding the branch, is recreated at `origin/main` (`git worktree add -B`), after the fetch re-checks that the old tip is still an ancestor, and the claim line and result (`replacedTip`) carry the old sha. Every other state is refused as before, and the refusal now says which: "merged into origin/main" or "NOT merged into origin/main, N commit(s) ahead", plus the holding worktree's path; a merge state or worktree list git cannot give counts as NOT free. `claimLineFor` is exported for its test.

## 0.54.4

### Patch Changes

- 9802532: The scan behind `#2174: no test file joins the history-requirement population` reads each module once per run (a11ign/a11ign#3549). `deriveClosureRequirements(entry, memo)` takes an opt-in `createClosureMemo()` that keeps a file's source, parse, reachable scope, pattern matches and import edges, so a module reached from many entries is read once; omitted, each call gets a fresh memo and answers exactly as before (all 190 `src/packaging` entries return byte-identical hit lists to the unmemoised code). `lib/pin-ratchet.mjs` gains `changedSince`, which `judgePin` passes to the scan, so the scan of the base re-reads only entries whose walk touched a changed file, and the whole base after a deletion or rename. One pass over the packaging directory was 182 CPU-s, twice per run.

## 0.54.3

### Patch Changes

- 86795a2: A `blocker-cleared` order is dropped for a holder who claimed after the clearing even when a cleared blocker closed outside the closing list's reach (a11ign/a11ign#3706). #3534's blocker #3509 was absent from `readRecentlyClosed`'s list, so the gate logged `order KEPT -- the closing time of #3509 was not read` on every tick from 18:38Z and deferred an order telling a worker in the middle of the row to pick it back up. The list was never "the 100 most recently closed": `gh issue list --state closed` orders by CREATION, and 15 rows closed after its oldest listed closing were absent (measured 2026-10-06). `readRecentlyClosed` now asks the same single call with `--search sort:updated-desc --json number,closedAt,updatedAt`, which bounds an absent row from above (`closedAt <= updatedAt`, so it closed no later than the oldest listed `updatedAt`), and returns that as `closedNoLaterThan` beside the map, only when the listing is checked to be sorted by `updatedAt` (`gh` silently ignores a sort key it does not know). `staleClearing` compares the claim with the newest of the listed closings and that bound, and names the bound in its log line when it decided. A refused read, an empty list, a map without a bound, and an unsorted listing still keep the order and say which read was missing.

## 0.54.2

### Patch Changes

- 9ac42bb: `org-health`'s red-PR signal no longer counts a red the gate is holding for a runner start (a11ign/a11ign#3731). #3723's `holdForGithubIncident` withholds a `pr-checks-failing` order whose failure is a runner start while GitHub reports an incident, but `main` handed `orgHealthNow` the orders from BEFORE that hold, so the same red still tripped `red-pr-unattended` two hours later: a second alarm for a failure the org had chosen not to act on. `holdForIncidentNow` now returns the hold's `held` beside the kept orders and `main` passes it to `orgHealthNow`, which leaves the pull requests it names out of the red-PR facts. Nothing is recorded: the first tick after the incident clears holds nothing, so the same red counts again by itself. A red that RAN and failed, and one the gate cannot classify, are counted as before. Only a rollup red (`FAILURE`, `TIMED_OUT`, `STARTUP_FAILURE`) can ever trip the signal, so a hung check or an ejection was never double-counted.

## 0.54.1

### Patch Changes

- 2ce35c3: `resolveTypescript` accepts a `typescript` only if it exposes the JS compiler API the tool calls (`createSourceFile` and `ScriptTarget`), and otherwise tries the next place (a11ign/a11ign#3729). TypeScript 7 is the native compiler: its `typescript` entry point loads without throwing and has no `ScriptTarget`, so a project pinning `typescript` 7.x had its copy returned first and `pr:open` crashed at `ts.ScriptTarget.Latest`, the fallback to the tool's own tree never taken. When no place has the API the error now names each candidate rejected and why. A project with a working `typescript` 5 or 6 still resolves to its own, first. `lib/tree-wide-guard.mjs` is a declared copy and is not changed here.

## 0.54.0

### Minor Changes

- b438912: The gate reads GitHub's own status once a tick, and a runner outage is held as ONE signal instead of woken as a hundred reds (a11ign/a11ign#3723, `ceo`'s exception to #3566's freeze, 2026-10-05). `https://www.githubstatus.com/api/v2/summary.json` is fetched by a child `node` that `main` starts BEFORE its first read and collects after the orders are decided, so its wall overlaps the tick's own and adds none (3 s bound, plus the worker's boot; a worker that cannot start, a timeout, a non-200, a body that is not JSON, one naming none of the three components, or a component status the gate does not know is `unknown`, which holds nothing and raises nothing). While `Actions`, `API Requests` or `Git Operations` is not `operational`: (1) ONE `org-health` order to `ceo`, subject `github-incident`, keyed on the incident's id (no new order kind), names the incident and every order it holds; (2) the `pr-checks-failing` orders whose failure is a RUNNER START are withheld, not printed, so nothing is labelled and nothing needs lifting: a red check that is an Actions job with no steps and no runner (EVERY red check must be one, so a red that ran goes out), a hung-check whose check is still `QUEUED`, and a merge-queue ejection whose `merge_group` run failed only in such jobs (found by its branch and by ANY conclusion, so a run whose one job was cancelled is read). A failure the gate cannot classify (a refused job read, a check with no job link, no run found for an ejection, an `IN_PROGRESS` hang) is NOT held. It clears itself: the next tick's reading with all three operational prints the same orders again and they are delivered whole, with no call beyond the status read. The reading and its wall are one stderr line per tick (`github-status: operational (call N ms)`), and the job reads that classify run only inside an incident, once per job. Measured against the real jobs of 2026-10-05 (`cancelled`, `runner_name: ""`, zero steps); over 15 real runs of the worker from this host the median fetch wall was 251 ms (the worker's own timer, node boot excluded) and starting it cost the gate's thread 5 ms, so the 5-minute cache the exception asks for above 1 s is not built.

## 0.53.2

### Patch Changes

- a2ac95b: The gate asks the other repositories' first reads TOGETHER (`src/work-gate.mjs`): each other repository's open pull-request list, its merged list and its `main`'s `ci.yml` runs go out as one batch (`readWithFirstWaveTogether`, `runBatch`: one synchronous spawn of a `node` that starts the `gh` calls at once), where they used to wait one after another. The commands, their parsing and every order are the same: the readers run once against empty answers to name what they ask, the batch answers those, and a call that was not foreseen (the widened page after a full first one) still runs on its own. A call is answered once; a refusal reaches its reader as the throw `execFileSync` made, so a lane that could not be read is still `null`. Measured 2026-10-05 on one host, four gate runs each way alternated at the same load, `gh` timed by a shim on PATH: 35.8 to 41.9 s before (mean 38.7 s), 28.5 to 30.0 s after (mean 29.5 s), 46 to 68 `gh` calls either way. The tick-cost line's `gh` wall now excludes these calls (they are counted by the batch's own `node`, which is timed); their count by repository is unchanged. a11ign/a11ign#3566.

## 0.53.1

### Patch Changes

- aa1ff0c: `hostDriftOrders` no longer orders `orchestrator` on a drift set whose findings are ALL `manualFix` (a11ign/a11ign#3703). Its only remedy is `host:install`, which writes no line of a person's `gh` login (#3643), dotfile or Codex trust grant, so the order was declined every tick and the stuck breaker logged `cannot be escalated` for 30 consecutive ticks (its subject is `host-units`, not a row). `host:check` still reports every such finding; a set holding one finding `host:install` can clear keeps its key and its full prompt. The cost, stated in the function's header: a new manual-only finding wakes nobody on its own.

## 0.53.0

### Minor Changes

- e2556cd: `host:check` now names a clone declared in `host.json`'s `clones` that the reviewers' Codex does not trust: a `CLONE NOT TRUSTED BY CODEX` finding per clone with no `[projects."<path>"]` table whose `trust_level` is `"trusted"` in `~/.codex/config.toml`. An absent or unreadable config is a finding that says which, never "trusts everything". The check READS ONLY and its remedy says so: a trust grant is a ruling per repository, so `host:install` writes nothing here. Without it a new clone left its keyed reviewer refused at startup on every tick, and the pull request behind it unreviewed. a11ign/a11ign#3702.

## 0.52.7

### Patch Changes

- 05b5aba: `trace --aggregate` (and `--map`) survive a transient GitHub 5xx (a11ign/a11ign#3700). One `HTTP 500` on a check-runs list killed a 1,500-call pass with an uncaught stack and no report. `budgetedGh` now tries a 500, 502, 503 or 504 again after a pause (2 s, then 4 s), up to 3 tries in all; EVERY try is a counted, paced and floor-checked call, so the budget line's total includes them. A 4xx (404, 403, 422) is an answer and is never retried. A call that outlasts its tries stops the run like the budget or the floor does (`reason: "failure"`): the pull request in hand is named unread, what was read before it stays in the store, the footer says `STOPPED AT THE GITHUB ERROR: stopped at gh api <url>: HTTP 500 after 3 attempts`, and a failure while listing the merged pull requests (where there is no report to give) is that message on stderr with exit 1, no stack. The single-number `trace -- <n>` reads through `ghApi` and is not changed.

## 0.52.6

### Patch Changes

- 7a3b850: `messaging/selftest.mjs --tick` no longer exits 13 ("Detected unsettled top-level await") when it has work to do, so the check that follows a messaging release reports `PASS`, `RED` or `sent` and not `MESSAGING SELFTEST NOT RUN` (a11ign/a11ign#3701). The entry ended in `process.exitCode = await main(...)`, and `main` -> `tickSelftest` -> `realQueue()` imports `wake.mjs`, which imports `selftest.mjs`: the entry, still waiting on its own `await`, was a module in that cycle, so each waited for the other and Node drained the loop. The entry now sets the exit code in a `then`. Every test called `main` with an injected queue, which skips `realQueue()`, the one call that closes the cycle; `selftest.test.mjs` now runs the entry as a process (an isolated `HOME`, a state file that says a run is already waiting, so nothing is queued) and asserts it does not exit 13, its last stdout line is JSON, and a refused flag still exits 2. What `tickSelftest` decides and writes is unchanged.

## 0.52.5

### Patch Changes

- c0a0b70: The `tick-cost` line names each `gh`, `git` and `herdr` call by its SUBCOMMAND (`src/lib/spawn-census.mjs`, `src/work-tick.mjs`): a new `subcommands` object, keyed `gh pr list`, `gh api repos/a11ign/a11ign/issues/#/timeline`, `git rev-parse`, `herdr agent list`, each with `n` and `wallMs`, the ten slowest by wall and the rest summed into `other` so the total still adds up. A digits-only path segment is `#` and a query string is dropped, so an issue number does not make every call its own key. Until now the line said `gh` was 66 calls and 50 s per tick and could not say which of them, so the gate's `gh` reads could not be cut in the order of the profile. A record with no `sub` (a `node`, or one written before this) is left out, not counted under an empty name. a11ign/a11ign#3566.

## 0.52.4

### Patch Changes

- a0d32cd: `trace-publish` reads the rows closed in the last seven days from the REST issues list, not the search API (a11ign/a11ign#3695). `recentClosedRows` lists `repos/<repo>/issues?state=closed&since=<ISO time>` on the `core` pool, which holds every issue closed since the time, and filters by `closed_at` and by the absence of `pull_request`, so the record issue (#928: commented on all day, closed in September) is updated inside the window and still not returned. It reads one counted call per 100 issues where the search read one, and a list not finished in 30 pages is refused rather than cut short. `NO SEARCH` in `trace.test.mjs` no longer names an exception: no source of `src/trace/` reads the search API.

## 0.52.3

### Patch Changes

- ee97f5a: The chairman-messaging listener can now read `{{fleet.workers-up}}`, `{{fleet.workers-down}}` and `{{gate.last-tick.age}}` in a `Verify:` (a11ign/a11ign#3646). `createWatchReaders` built its readers with neither the fleet-watch files nor the gate record, so those three placeholders refused ("this host named no fleet-watch state files") and a walk-through over a worker power-on never advanced. `createWatchReaders(repo, now, files)` now takes what the new `hostFiles({ root, err })` names: `runs/fleet-watch-state.json` and `runs/fleet-captures-state.json` under the project's checkout, and the tick's completion record beside the wake ledger. `listen.mjs` and `watch.mjs` pass it. A host that cannot name the completion record costs `{{gate.*}}` alone, said on the journal. `chairman:watch` is unchanged: a fleet cannot be watched.

## 0.52.2

### Patch Changes

- 09a6acc: `wakes-per-row` reads the merged pull requests of its window from the REST pull-requests list (a11ign/a11ign#3692), through the reader `trace` already uses (`listMergedPulls`), not the search API through `gh api --paginate`, which is 30 calls a minute per user, one call per page in one unpaced burst, and cut at 1,000 results without saying so. `readMergedPulls` keeps its signature and takes the reader as an optional third argument, so its cases run with no GitHub. A window the list cannot finish in its 30 pages is refused, and the refusal names `--from` (this tool's flag) where the reader's own message names `--since`.

## 0.52.1

### Patch Changes

- b757970: `trace -- --aggregate` and `--map` read the GitHub events of every row and pull request the window's wakes name (a11ign/a11ign#3688). The store held a record only for the rows a pull request MERGED IN THE WINDOW closed, so a repeat of an order about an open row, a row closed another way or in an earlier week, or a pull request that was not one of the week's merges had nothing to be judged by and read `unexplained`: 349 of the 599 repeats of the week of 2026-09-28 (measured 2026-10-05, `trace -- --aggregate --since 2026-09-28`). `githubEventsOfNamed` reads them after the merged reading, through the same budgeted `gh` (`--calls`, the pool floor, the pace), oldest naming first, so a stop leaves the NEWEST wakes' subjects unread, and returns what it did not reach by name. A subject the store already settles (a closed row, a merged or closed pull request) is not read again; an open one is read on every run, because its record grows and a stored reading of it can be stale (a stale reading would print `unchanged` for a repeat that did follow a change, which is worse than `unexplained`). A subject GitHub refuses is named in the footer with GitHub's words and the next is still read. A key that names no subject (`ready-queue-empty`, `org-health`) reads nothing and stays `unexplained`, correctly. The footer's GitHub line gains `subjects the wakes name, not yet read: N` and the subjects it could not read.

## 0.52.0

### Minor Changes

- 13d8a75: The organisation checks the chairman's path end to end after a messaging release (a11ign/a11ign#3540). `agent-org messaging:selftest` sends ONE synthetic inbound through the real `createInbound(...).handle()`, the real `converse.forward`, the real queue port and herdr's real roster, with a RECORDING provider (it imports no provider and calls no `fetch`, so nothing reaches his chat), an order text that says it is synthetic and asks the seat to take no action, and its own ledger (`selftest-ledger.jsonl`, never the chairman's, so `messaging:measure` does not count a check). It reads the line back and judges four stages, naming the first that failed: `listen`, `queue`, `seat` (typed in at once, or the queue entry left the queue within 10 minutes, a bound measured from 385 ticks) and `back` (the acknowledgement came through the recorder). An order that went to `ceo` and not the liaison is a DEGRADED pass, never green. The work tick runs it once on the first tick after the checkout moves to a tag whose changes touch the messaging code, the queue or the roster's readers (`selftestDue`, a pure function of two tags and a file list), records the version only when it PASSED, retries a red after a 10-minute back-off, and queues a red or degraded report for `ceo` once and never for the chairman. `converse.mjs` exports `realQueue` so the self-test reuses the one queue loader.

## 0.51.0

### Minor Changes

- df2ead4: `trace -- --aggregate` and `trace -- --map` no longer read GitHub through the search API (30 calls a minute per user, 1,000 results at most), and `trace -- <row-or-pr>` finds a row's pull requests without it too. The merged pull requests of a window come from each repository's pull-requests list, newest update first, read until a page reaches a pull request last updated before the window (a list not finished in 30 pages is refused, naming `--since`, rather than cut short); the pull requests that close a row come from the row's own timeline. The first line a run prints, before its first call, now says what it may spend: at most `--calls` `gh api` calls, all on the REST `core` pool (a reply from any other pool is refused), at least 250 ms apart, and a stop when `X-Ratelimit-Remaining` falls under 500. At that floor a run stops, says "STOPPED AT THE FLOOR" in its footer beside the `X-Ratelimit-Remaining` it saw at its first and last reply, and the weeks that depend on what it did not read are PARTIAL, exactly as when `--calls` is spent; with `--json 1` the line goes to stderr so stdout stays the JSON. Merged pull requests are taken in order of merge, so the rows a report lists (and the first eight of a "and N more" list) no longer depend on the order GitHub happened to return them. The weekly figures of a complete week are unchanged: measured on one store, the old and the new reader print the same 73 non-row-list lines of the complete week and the same current week, and differ only in which rows the truncated row lists show first.

## 0.50.0

### Minor Changes

- 19ba2dd: The trace pages are regenerated after each merge and at least hourly, into one directory a host act then serves privately over Tailscale (a11ign/a11ign#3515, the last slice of #3494). `src/trace/publish.mjs` reads the head of `main` in every code repository the project declares (one `gh api repos/<repo>/branches/main` call each) and regenerates only when one moved since its last stamped publication or the stamp is older than `--max-age-minutes` (default 60); a run that finds neither does nothing and exits 0. It writes `map.html` (`trace -- --map` over the last seven days, `--calls 300`), one `row-<n>.html` swimlane per row closed most recently in the tracker repository (`--recent`, default 6, plus any `--row <n>`) and an `index.html` linking them, into `--out` (default `~/.cache/a11ign/trace-pages`). Every page is rendered into a staging directory and checked to be non-empty before it replaces the served one; a page that fails to render or to write is listed on the index and makes the run exit non-zero WITHOUT writing the stamp, so the unit shows failed and the next tick retries, never a green run over an empty directory. `host/trace-publish.timer.in` runs it every ten minutes (`OnBootSec=2min`, `OnUnitActiveSec=10min`) and `host/trace-publish.service.in` runs it as the workers account; both are installed and started by `host:install`, which makes one run at install (a first publication, or nothing when no head moved). Nothing here opens a port: serving is `tailscale serve --bg <out>`, run by the host's operator.

## 0.49.2

### Patch Changes

- ce3206c: `trace` gives a turn stored before `toolMs` existed its tool time, by moving the ingest state to version 3 (`src/trace/ingest-state.mjs`). A state of another version is already a cold start, so the first run after this release reads every transcript from byte 0 once, and `appendToStore` supersedes each stored turn with the copy that carries `toolMs`; until then a worker's old tool time printed as `unexplained`. Measured 2026-10-05 into a SCRATCH store (never the live one), over the transcripts changed since 2026-09-28 with no wake ledger, gh ledger or deferral log: 1,733 transcripts, 1,339,543,558 bytes read, 21.1 s wall-clock, 702 MB peak RSS, 63,225 events. That is inside the tick; the supersede appends only the turns whose copy differs. The state is trusted again from the run after. a11ign/a11ign#3680.
- b7c2a42: The trace store's `opened` record for a pull request now carries `draft`: `true` when it was OPENED as a draft, `false` when it was opened ready, `null` when this read cannot say (a11ign/a11ign#3670, follow-up of #3511). The pull object's own `draft` is the state NOW, so a draft marked ready later reads `false` there; the timeline's first `ready_for_review` (a draft) or `convert_to_draft` (ready) event says what it was at the opening, and only a pull request with neither takes the pull object's value, `null` when the object has none (never `false` for "not read"). The waterfall's verify phase reads it: with no `ready_for_review` event it prints "opened ready, no draft stage" only for `draft: false` (queued or not), "still a draft" for `true`, says the ready mark is missing for a draft that was queued or merged without one, and keeps saying the store does not know for `null`. An `opened` written before this change has no `draft` and reads as `null`; the store is not re-ingested.

## 0.49.1

### Patch Changes

- 6fca28c: The work gate is ruled to REQUIRE the project's roster (a11ign/a11ign#3675): `work-gate.mjs` loads only where `.agent-org/roles` exists, and refuses naming `roles.dir` where it does not. It imports `arm-pr.mjs` through `auto-arm-sweep.mjs` and `work-gate/org-health.mjs`, and `arm-pr.mjs` reads `sessions.json` at import. The #2174 constraint that it load without the roster is retired, and the two comments that designed around it (`work-gate/pr-owners.mjs`, `work-gate/pr-orders.mjs`) are corrected; no behaviour changes. `src/work-gate-loads-without-roles.test.ts` pins both directions.

## 0.49.0

### Minor Changes

- f98418b: A seat the roster marks `persistent` must be running, and the organisation starts it (a11ign/a11ign#3539). `host:check` names each persistent seat that herdr does not list (`seat <name>: PERSISTENT SEAT NOT RUNNING`, the check's failing exit), and says `persistent seats: UNKNOWN` when the roster or herdr could not be read, never clean. A new first step of the work tick, after `update-tool` and before the gate, starts an absent seat: one workspace labelled with its name in the project checkout, the agent started from the seat's roster brief with `SEAT_START_FLAGS` (`ceo`'s hand-start values for `liaison`, model `sonnet` and effort `medium`, which are a choice and not a measurement), and herdr read back that the seat is listed. A seat that is listed in ANY status gets no write at all, a second reading at the moment of the write confirms it is still absent, a listing without the standing panes starts nothing, and a start herdr refuses closes the workspace it opened and prints `SEAT NOT STARTED` on every tick until it succeeds. The first tick after a release tag moves reads that tag's roster, so a seat a release adds is started by the next tick (at most the tick interval, two minutes plus `AccuracySec`, after the tag moves).

## 0.48.0

### Minor Changes

- 98662ff: `trace -- <row> --html --out <path>` writes the row's swimlane timeline as ONE self-contained HTML file (a11ign/a11ign#3512, slice 5 of #3494): no script, no stylesheet, no image, no font, readable from a file with no network. Time runs left to right on a linear axis; one lane per actor (gate, product-manager, ceo, orchestrator, one per `worker-<n>` and `reviewer-<n>` with something to draw, CI, merge queue) and no other, a turn by a session with no lane being counted in the footer rather than given one. Each turn is a bar coloured by its dollars in five steps up to the dearest turn of the row (a turn with no price is grey and says `$?`, never the cheapest step), labelled with its cost, cause and model in its title and in a table under the picture. Waits are hatched and name what was waited on: an order deferred for a busy seat, a label held, a review not yet posted, and the approved draft not yet marked ready, which is dashed and worded INFERRED with the waterfall's own words and evidence (#3511). An arrow joins each order on the gate lane to the turn it woke. The waterfall's repeats (a second review at a head, a re-queue at a head, a CI re-run, a re-wake with the same order, a compaction) are outlined in red on their bar and listed in words. A number naming several rows writes one file per row. `--html` takes no value and needs `--out`.

## 0.47.6

### Patch Changes

- 12c6e05: `trace --aggregate`'s by-cause table splits each cause's re-delivered repeats into **after a change**, **unchanged** and **unexplained**, with the repeats and dollars of each and a closing row for the class, so the dollars of an order re-sent are visible apart from a row worked a second time (`ready-row-unclaimed` repeats are mostly a spawn that did work). A change is read from the store's GitHub record and never guessed: between the previous delivery of the key and the repeat, a `claimed`, `released`, `labeled` or `unlabeled` event on the row or pull request THE KEY names, or, for a key that carries a head sha, a `head_moved` to a different head. A repeat with no such record is `unchanged`; one whose subject has no GitHub event in the store at all (or whose key names none) is `unexplained` and in neither column. The re-delivered line keeps its definition and its total. a11ign/a11ign#3661, from #3626.

## 0.47.5

### Patch Changes

- e7a18da: `trace` names the time a worker's tool call ran, where it used to print it as `unexplained`. A turn in the store now carries `toolMs` (`src/trace/store.mjs`): from the last block of the message that made a tool call to the call's result record, `null` when the message follows no tool call (an order, a prompt), never 0. `store.mjs` had said a turn's `wallClockMs` includes the tool that preceded it; measured on a real transcript it does not, because the record it is counted from is stamped after the tool finished (five calls of 365-524 s were followed by messages of 3-7 s), so a long `pnpm test` was in no turn's span. The comment and the `DEFINITIONS` entry are corrected. The waterfall (`src/trace/waterfall.mjs`) gives that stretch to a WAITING source, `tool running (<session>, N calls)`, claimed AFTER every recorded wait, so a deferral, a hold, CI or a queue entry that covers the same moment keeps it. On worker-3641's row the build phase reads `WAITING 31m03s + unexplained 18m15s` where it read `WAITING 0s + unexplained 49m18s`. **A turn already in the store has no `toolMs` and claims nothing**: the field reaches it only when its transcript is read again, because the store supersedes a stored turn with a differing copy. a11ign/a11ign#3669.

## 0.47.4

### Patch Changes

- 382e0bb: A review tree gets each package's own `node_modules`, so `tsc -p packages/cli` (and `pnpm run build`) resolves a registry-installed `@a11ign/*` dependency there. pnpm puts a package's own dependencies under `packages/<dir>/node_modules`, not at the root, and `linkReviewDependencies` linked the root's only: in a review tree the build died at `TS2307: Cannot find module '@a11ign/documents'`. Every package of the tick's checkout that has a `node_modules` now gives its same-named package of the tree one, with the same entry names: a third-party entry and a registry `@a11ign/*` entry link to the tick's store, a workspace entry links to THIS tree's package of that name (a link to the tick's own would make the tree measure `main`), a scope directory is made real and linked child by child, and `.bin` is not linked (a package's `.bin` holds the shims of its own workspace bins, which run the tick's source). A package the tick has no `node_modules` for gets none, a package the pull request removed or renamed is skipped, a `node_modules` that is itself a link is replaced and never written through, and running it again changes nothing. What an earlier head linked and this one does not is removed on the next re-point (a dependency the pull request dropped from a package, a workspace package it removed or renamed, the `node_modules` of a package that no longer has a counterpart in the tick's checkout), so a re-pointed tree never resolves a dependency its head does not declare. No action to take: a host picks it up with the release and the next re-point of a review tree links the missing directories.

## 0.47.3

### Patch Changes

- c0b5f13: The gate reads each code repository's open pull-request list 20 at a time and asks again at 100 only when the first page came back full. A GraphQL request is priced by the page it asks for times the nested connections each pull request carries, so the same query costs 7 points at 100 and 1 at 20 (measured by replaying what `gh` sends with `rateLimit { cost }`). The gate asked for 100 of each of six repositories every two minutes, for lists holding 0 or 1 pull request: 42 of the 49 points its 13 `pr list` calls cost per run, now 6 of 13. The answer is the same list: a page with room left is the whole list, a full one is read again at 100, and a refused second read is `null`, never the first page standing in. `GH_READS` states the three `pr list` reads per non-primary repository. a11ign/a11ign#3674.

## 0.47.2

### Patch Changes

- 286f901: `trace` and `trace --aggregate` price every stored turn from `PRICES` as it stands when they READ it (`repriceEvents`, `src/trace/store.mjs`), not from the `costUsd` the line carried when it was ingested. The store is append-only and an unchanged transcript is not read again, so a price added later (the Sonnet 5 and Opus 5 rows, a11ign/a11ign#3582) never reached the turns stored before it: 147,675 turns kept `costUsd: null` and two weeks of the aggregate printed no dollars. A model with no price (the Codex model, `<synthetic>`) stays `null` and its row stays a floor; the stored lines are not rewritten. The waterfalls, `--map` and `--wake-cache` read the same repriced events. a11ign/a11ign#3638.

## 0.47.1

### Patch Changes

- 1b2bc80: Seven packaging test files pass from a clean checkout of this repository, not only from inside the project's layout (a11ign/a11ign#3671, follow-up of #3511). Measured at `f52921a` with `AGENT_ORG_HOST` set, `node --import tsx --test` over the seven files: 314 tests, 295 pass, 19 fail; after, 327 tests, 327 pass, 0 fail (the 13 more are `tracker-leak-refusal.test.ts`, which failed as a whole at import and now runs its 14). The same seven files run laid out the way CI lays the tool into the project (`packages/agent-org/`, the project's `packaging/` siblings copied beside them, `AGENT_ORG_HOST` unset): 327 and 0. The whole suite on this branch: 6077 tests, 0 fail, 1 skipped (the `codex` one, which skips itself).
  
  Each failure was a test that took the project's directory layout for its own, and none is skipped or moved: the count of tests that now run only in the project is zero.
  
  - `closes-mismatch-check.test.ts` (7): the CLI harness named `packages/agent-org/src/closes-mismatch-check.mjs` from the working directory; it resolves the script from the test file.
  - `stranded-branches.test.ts` (2): `fixtures/open-prs-lifetime.json` was never committed here; it is, byte-identical to the project's copy (and to the one on the unmerged `agent/agent-org-gate-exclusions-3002` branch).
  - `row-file.test.ts` (5): the four `#2035` closure-warning tests and `#1193 clause 4` read `packages/lab/...`, `packages/agent-org/...` and `docs/adr/` from the working directory. They now run inside a throwaway git repository holding exactly the files they name (`inScratchProject`), so they no longer pass or fail on the project's contents.
  - `reconstitution-drill.test.ts` (2): the drill ran against `process.cwd()`; it runs against `HOME_CHECKOUT`, the project the tool serves, which is the same directory in the project's layout.
  - `acceptance-exit-code.test.ts` (1): `npm test` is read from the working directory's `package.json`, and this checkout has no `test` script. The test builds a project whose `test` glob holds one test that needs a token (an empty suite needs nothing and is not refused). It also declares `// no-token: gh`, proved by a run with no token and a fake `gh` first on `PATH` that was never called (23 pass): the file imports `pr-open.mjs`, so without the declaration the capability gate refused every Acceptance that runs it, the row's own included.
  - `board-snapshot-scope.test.ts` (1): the file path and `board-snapshot.mjs` were typed from the project's root; they are resolved from the test file. The first assertion, that this file's closure needs no token, had been passing on a path that names no file, which the walk answers with `[]`.
  - `tracker-leak-refusal.test.ts` (the file): it imported `./leak-patterns.mjs`, which this checkout does not have; it imports `../lib/leak-patterns.mjs` and iterates `leakPatterns()`. The mutation test, which spliced the product's `LEAK_PATTERNS` array empty, empties the two sources the tool splits it into (the generic list's entries and the declaration's list) and puts them back; it now also asserts the list it loops over is not empty.
  
  Mutation checks, each restored byte-identical: with the closure warning never firing, five `row-file` tests fail, and with every Region file reading as unread, three fail (including the no-warning direction); with the scratch project's corpus entry deleted, three fail; with `board-snapshot.mjs`'s `gh` call removed, or with `board-snapshot-scope.test.ts` importing it, the positive control fails alone; with the scratch suite's token test deleted, or `checkBody` gone, `acceptance-exit-code.test.ts` fails alone, and with a `gh(` call added to it the walk refuses its `no-token` declaration; with `leakRefusalReason` never refusing, nine fail, and always refusing, ten; with the neutering left out of the emptied-patterns test, that test fails alone. No production file changed.

## 0.47.0

### Minor Changes

- c682cd8: `agent-org trace -- <row>` prints the row's waterfall above its events (a11ign/a11ign#3511, slice 4 of #3494): eight phases (spec, claim, build, verify, review, CI, queue, merge), each with its wall-clock split into WORKING (the union of the turns' spans), WAITING (a record, named: a deferral span, a hold label, an order delivered after it was typed, a merge-queue entry or ejection, CI running, a review not yet posted) and `unexplained` (a gap with no record, never folded into WORKING), with tokens and dollars per phase and per session. A phase with a start and no end prints OPEN and is read to the time of the reading; one never ended before the row closed is CUT at the close; one with no start record says `not held`. The phases overlap, so each also prints an EXCLUSIVE time (each moment in the latest-started phase running at it), which adds up to the row's wall-clock, as do the dollars of the turns that ended in each phase. Dollars are the store's own `costUsd` and a turn with a `null` cost is counted unpriced, never as zero. One wait is INFERRED and marked so: a draft approved and not yet marked ready is named, from the review, the order delivered about it and that session's turns in the gap, as waiting on whoever the order went to (measured on a11ign/a11ign#3406: 2h13m39s from the approval to the ready mark, waiting on the orchestrator). Every repeat is flagged in the phase it happened in with its evidence: a second review at the same head (both review ids), a re-queue at the same head (both queue entries), a re-wake with the same cause key, a CI re-run at the same head (a check of a later wave whose name already ran at it; two triggers of one check overlapping are not a re-run, measured on #3406), and a compaction. `trace --aggregate` gains, per week, each phase's share of the merged rows' wall-clock and dollars, and for each of the ten dearest rows the phase that cost most and the phase with the most wall-clock to itself; a share table whose parts do not add up to the whole throws instead of printing, and a row with no GitHub record in the store is counted apart and is in no share. `--json` carries the waterfalls.

## 0.46.2

### Patch Changes

- 1a87ef4: A run that had to wait for a suite slot leaves a record that outlives it (a11ign/a11ign#3664, found reading #3608). `src/suite-slots.mjs` printed `all N slots ... are held; waiting for one` to the waiter's own stderr and kept nothing, so nobody could read afterwards whether a third contender ever queued. When a waiting run gets its slot it now appends ONE tab-separated line to `waits.log` in the slot directory (`~/.cache/agent-org/suite-slots/waits.log`): ISO time, waiter pid, cwd, milliseconds waited, slot, label. A run that took a free slot first time writes nothing; a record that cannot be written is said on stderr and the suite still runs. A waiter killed while still waiting writes nothing (the line is written on acquire). Three cases are pinned in `suite-slots.test.ts`: three contenders against two slots find exactly one record, naming the third; one contender, and two against two, find none.
- b6bc9f6: An order that asks nothing of a lead seat never wakes or clears it (a11ign/a11ign#3562, chairman's order of 2026-10-04). An order with no declared decision (`--fyi`, or no flag, which already read as FYI) to `ceo`, `product-manager`, `orchestrator` or `liaison` is now QUEUED by `prompt:session` even when the seat is idle, with a `HELD` line saying so; the tick holds it, lets it ride in the seat's next real order (a declared decision's batch, or a gate order addressed to that seat, as a trailing `WAITING FOR YOUR NEXT ORDER` section) and retires it only when that delivery is recorded. One past `FYI_STALE_MS` (4 h, an unmeasured starting constant) is dropped with a `DROPPED FYI` line, on a quiet tick too, and a held FYI is not counted in the backlog the tick reports or the stall orders it raises. A lead seat is a roster role that is not an engineer (`isLeadSeat`): a `reviewer-<n>` or a spawned engineer still gets an undeclared order at once, because that is the re-review request. `recordDirectDelivery` now records `decision` so a later reading can tell a wake an FYI caused from one a decision did. Three existing tests that sent an undeclared order to a lead seat and expected delivery now declare it a decision. The cleared first-turn cache write does NOT fall because of this (it is 35% the auto-memory index, measured; a11ign/a11ign#3663).

## 0.46.1

### Patch Changes

- 77cd374: `declaredGhAccount` answers UNKNOWN, naming the wrapper's refusal, for a call with neither `HERDR_WORKSPACE_ID` nor `GH_CONFIG_DIR` (a11ign/a11ign#3665). Since #3642 the `gh` wrapper refuses that call, but STEP 3 still read `~/.config/gh` and returned the human account, so `work-gate.mjs` named the human for a call the wrapper will not make. The workers README that `host:install` writes no longer says "only a shell with no workspace id is a person and uses the default config"; it says that call is refused and a shell outside a workspace must export `GH_CONFIG_DIR`. Both are pinned by a test that fails on the old text.

## 0.46.0

### Minor Changes

- 7fb6b10: `src/ci-health-liveness.mjs` answers whether a project's weekly CI-health report arrived, as a gate question rather than a sentence (a11ign/a11ign#3659, #3212's done-when 4): did a `schedule` run of the declared workflow start for the latest cron slot, and is its `## CI health, week of <date>` comment on the report issue. Five verdicts, and only `PRESENT` is a pass: `NOT YET` (the slot plus a 6-hour grace has not passed, the grace being #965's recorded five-hour scheduler lateness with an hour over), `SILENT` (grace passed and no `schedule` run; a comment posted by a dispatch does not stand in, and the workflow's `state` is printed beside it because GitHub disables a schedule after 60 days without activity), `NO COMMENT` (a `schedule` run, no comment) and `CANNOT TELL` (a lookup failed, or the workflow's cron is not one plain `m h * * d`: never read as healthy, and no order is raised for it). The heading is the run's own UTC day minus seven, which is how `scripts/ci-health.mjs` writes it (the Monday 2026-10-05 run posts `week of 2026-09-28`), and a test pins the rule against that script's text. The slot is read from the workflow file's cron, and the repository, workflow and report issue come from the project's declaration (`tracker[0].repo`, `units.ciHealthWorkflow`, `units.ciHealthIssue`), or from `--repo`, `--workflow` and `--issue` together; an undeclared project reads `CANNOT TELL` naming the missing field, so nothing is defaulted. `ciHealthOrders` returns the gate's order shape for `SILENT` and `NO COMMENT` only, to `product-manager`, keyed on slot and verdict. The wiring into `work-gate.mjs`'s `decide` (beside `rowOffBoardOrders`) and the project's declaration are not part of this release.

## 0.45.0

### Minor Changes

- 3d4759b: `host:check` now fails on two more ways the agents host can act as a person. (a) A shipped `.service` that declares no `Environment=GH_CONFIG_DIR=...` is a `NO IDENTITY DECLARED` finding whether or not a `gh` spawn is reachable from it: reach analysis says what a unit spends today, not what it is one `pnpm run` away from spending, and the `gh` wrapper sends a unit with no declaration to `~/.config/gh`. (b) A login in `~/.config/gh/hosts.yml` that is not one of the two org accounts' (read from `<workers>/gh` and `<leads>/gh`, never a literal name) is a `HUMAN LOGIN ON THE HOST` finding; a missing file passes and an unreadable one is a `HOST GH LOGIN UNREADABLE` finding, never "clean". Both remedies name the two account directories; (a)'s says `pnpm run host:install`, (b)'s is a manual `gh auth logout` because `host:install` writes no line of a person's config. A project whose units are fixtures passes `readGhHosts` to pin the second check. a11ign/a11ign#3643.

### Patch Changes

- ecdb3a5: `answer-owed` is an `ACTION` cause, not a `JUDGMENT` one (a11ign/a11ign#3652). A delivery held its causeKey for two hours even when the `answer:<session>` label had been removed and applied again, and the key carries no label time, so a question labelled inside that window never woke the session it named (`product-manager/answer-owed/row-3566`, four deliveries two hours apart and none at a label time). It now takes the documented twenty-minute cadence. A label that stands unanswered is offered every twenty minutes and trips `MAX_DELIVERIES` about two hours in.

## 0.44.0

### Minor Changes

- 75bde8d: `org-health` reads each org team's level on every repository it reaches and trips `team-access-drifted` when a team holds `admin` anywhere, or a level other than the declared one on a declared repository (a11ign/a11ign#3634, the class gap of #3587: the `bots` team held `admin` on two repositories and no tick read it). A project opts in with `teamAccess.declaration` in `.agent-org/project.json`, a path inside the project to a file whose `teams.<slug>.layer` gives each team's level and whose `repositories` keys name the declared repositories (their common owner is the org); a project with no such key makes no call and gets no reading. The read is one paginated `orgs/<org>/teams/<slug>/repos` call per declared team on the core pool each tick (30 an hour per team at the 2-minute tick, 0.6% of 5,000), and the discriminator names `team:repository`, so a second repository is a new trip. A read that cannot run is `unknown` with its reason and never clear: a 404 (a token that cannot see the team), an empty listing, a partial line, an unreadable declaration and a malformed `teamAccess` key each say CANNOT_TELL.
- c36f02f: The `gh` wrapper (`host/gh`) refuses a call that has no `HERDR_WORKSPACE_ID` and no `GH_CONFIG_DIR` (a11ign/a11ign#3642), instead of falling through to the human's own `~/.config/gh`. Rule 5 was written for a person at a terminal, but a plain ssh shell and a unit that declares no `GH_CONFIG_DIR` look identical to that person, and both acted as the org owner with admin (one spent his search limit). The refusal exits non-zero before `gh-real` and before the call ledger, prints one line (`git push` shows its credential helper's stderr) naming both bot config dirs, and says to `export GH_CONFIG_DIR=...` or run in a workspace; the explicit-`GH_CONFIG_DIR` and workspace routes are unchanged. **A host that installs this wrapper must have every unit declare `GH_CONFIG_DIR` first**, or that unit goes from acting as the human to failing; `host:install` copies the wrapper, so installing it is the host operator's act.

## 0.43.1

### Patch Changes

- d246d50: The reviewer door (`src/reviewer/pr-review-verdict.sh`) no longer attaches a verdict to a commit it was not written at (a11ign/agent-org#3640, found on a11ign#3623). `gh pr review` has no commit option and posts to whatever the head is when it runs, so a review headed at `61389c15` and submitted after the author pushed was recorded on `0af5fe4a`, a different patch, and satisfied `reviewDecision` for a changeset its text did not describe. The door now reads the commit the opener names (the sha after `at`, in backticks, the spelling the gate already reads; an abbreviation resolves) and compares it with the head at post time: the same commit, or an earlier one with an equal patch id (a merge of `main`), posts; a different patch is refused with a new exit code, `5`, that names the head to review, and a verdict line that names no commit exits `2` before any `gh` call. A diff that will not read is exit `4`, could not tell, never "unchanged". The second-review refusal (exit `3`) now reads each review at the commit its body names, falling back to `commit_id` only when the body names none, so a review headed at an old commit but attached to the new head no longer blocks a fresh review of that head. The gate's own reading (`review-verdict.mjs`) already keys a verdict on the sha its body names and needed no change. A reviewer whose verdict line names the head they read sees no difference.

## 0.43.0

### Minor Changes

- 79427ba: Removing `answer:<session>` from a claimed row now orders the claimant once, with the answer (`answer-given`, a11ign/a11ign#3632). The gate had a cause for the ANSWERER while the label stood (`answer-owed`) and none for the ASKER when it came off, so an answered claimant that had gone idle waited for `claim-stalled`'s next nudge, up to 120 minutes: `#3566` sat 44 minutes past its answer and tripped `overdue` as `idle-no-wait`, and `ceo` sent `#3566`, `#3385` and `#3573` one `prompt:session` each by hand. The order names the label removed, the account that removed it and the newest comment by that account at or before the removal, by id. It is keyed on the removal's time, so one answer is one order and a label re-applied and removed again is a second; it is read only from a claimed row updated in the last 90 minutes (`ANSWER_GIVEN_WINDOW_MS`, under `JUDGMENT_TTL_MS` so the ledger cannot resend it), from the row's own timeline, whose projection now also carries `unlabeled` events, the writing account and a comment's id. No order goes to a row with no claimant, to a claimant herdr says is not live, for a label named for the claimant itself, for a removal from before the claimant took the row, or for a label put back; a closed row is never read. A new cause, so a project that pins its cause list takes `answer-given`.

## 0.42.0

### Minor Changes

- 7acedc8: The gate keeps each deferral that ENDED in a durable log, `wake-deferral-log` beside `wake-deferred`, one line `<causeKey>\t<startMs>\t<endMs>\t<delivered|gone>` appended by the tick that found the order no longer deferred, and the trace store reads it as `kind: deferral` (`source: deferral-log`), keyed to the cause key's row or pull request and ingested incrementally through the ingest state: `trace` prints each wait's span and its footer names the waits before the log's first tick as unrecorded (a11ign/a11ign#3510, slice 3 of #3494)

## 0.41.0

### Minor Changes

- 9d3bf99: The weekly token-efficiency report is posted on the project's record issue every Monday at 07:30 London, by a timer (a11ign/a11ign#3627): `host/trace-weekly.timer.in` (`OnCalendar=Mon *-*-* 07:30:00 Europe/London`, `Persistent=true`, after the 07:10 board edition so the two do not share the work tick's API minute), `host/trace-weekly.service.in` and `host/trace-weekly-post.sh`, installed by `host:install` like the board dispatcher's pair and not started by it (no `Requires=`: a start at install would post a report). The script runs `agent-org trace -- --aggregate` in passes of at most 1,500 `gh api` calls until nothing is unread, a pass reads no more than the one before, six passes have run, or the core pool is down to a 1,000-call reserve (the work tick spends the same account's pool), reading the pool off a real call's `X-Ratelimit-*` headers; it asks for the Monday two weeks before the current one, because the four-week default holds more merged pull requests than GitHub's search returns (measured 2026-10-05: more than 1,000 on `a11ign/a11ign`) and `trace` refuses a list cut short. It posts under a one-line header carrying the week reported (the one before the week in progress) and `COMPLETE` or `PARTIAL (<why, as the report prints it>)`, with the passes run and what stopped them; a report over the 65,536-character comment limit is split into numbered comments and never truncated. **A project must declare the issue**: `units.traceWeeklyIssue`, a positive integer, beside `units.boardReportWorkflow`; the repository is `tracker[0].repo`. A missing or malformed declaration, a `trace` that exits non-zero, a footer the script cannot read, a pool it cannot read and a comment GitHub refuses each leave the script non-zero, so the unit shows failed and is never green with nothing posted.

## 0.40.0

### Minor Changes

- 20030cc: `pr:open` labels a new pull request with its owner when the tree carries no `.a11y-owner` stamp (a11ign/a11ign#3639). agent-org's trees are made by hand with `git worktree add` and nobody stamps them (5 of 207 on the agent host, 2026-10-05), so three of the four open pull requests that day had no `session:` label and a red one could not be routed to anyone. The owner is now read from the row the pull request names (its `Closes` line, or an `owner/repo#N` in its title): exactly one `session:` label across the named rows labels the pull request, and no row, a row with no `session:` label, or rows naming two different sessions leaves it unlabelled as before. A stamped tree is unchanged and never reads a row. The label is also created in the repository when GitHub says it is absent, since `gh pr edit --add-label` of a label that does not exist is "not found"; a failure to read the row, to look the label up or to create it is printed, never swallowed.

## 0.39.2

### Patch Changes

- aa7d91b: An `answer:<session>` label is called unexplained (`answer-label-unexplained`) only once it has stood `ANSWER_LABEL_GRACE_MS` (5 minutes) with no comment after it (a11ign/a11ign#3618). A session that labels first and comments second was ordered to "post the question" while it was typing it: on #3566 the label was set 06:32:28Z, the order to the labeller went out 06:34:23Z and the question was posted 06:34:30Z, and the same race hit `worker-3543` and `worker-3573`. `bareAnswerLabel` takes the caller's clock (`nowMs`, default `Date.now()`) and returns `null` for a younger label; `bareAnswerLabelOrders` passes the gate's own. A label past the window with no comment is called exactly as before, and a comment at or after the label still answers it.

## 0.39.1

### Patch Changes

- 10d6d86: `instanceCacheRead` (the wake's read of an instance's context size, once per order delivered) no longer parses every transcript on the host. It reads transcripts newest first and stops at the first that names the session, which is the one that already won ("the most recently written transcript naming it"), and it skips a file whose first 64 KB already names another session without reading the rest. A head that names nothing, or cannot be read, still falls through to the whole-file read, so no answer changes. Measured: one call read 3.3 GB across 4,256 transcripts, 22.5 s wall and 23 s CPU, 554 MB RSS. a11ign/a11ign#3566, slice 6 of the tick's cost: the `wake` phase.

## 0.39.0

### Minor Changes

- 9133599: `trace -- --aggregate` prints, under the re-delivered line of each week, the re-delivered orders BY GATE CAUSE (a11ign/a11ign#3626): the repeats of each cause, its distinct keys, the median gap between a repeat and the previous delivery of its key, and dollars (a floor, `not derivable` when every turn is unpriced), most repeats first, in the same week as the class and adding up to it. A repeat whose key carries `@deferred` is the same order re-sent after a deferral and is its own row (`<cause> @deferred`), since a deferral retry and a wake delivered anyway are different defects. A week with no repeats prints no table, and `--json 1` carries the rows as `causes` on the class.

## 0.38.1

### Patch Changes

- e391102: The gate asks a reviewer for a pull request that is red only on a check `main` does not require (a11ign/a11ign#3597). `reviewableHead` and `reviewWait` read every check on the head, while `failingChecksOrder` reads the required set, so a pull request green on `gate` and red on `typecheck` was nobody's work: it earned no `draft-awaiting-verdict`, no `reviewer-agent-org-<n>` was started, and agent-org#211, #212 and #213 each waited for a review nobody had been sent for. Both now take the required list `draftOrder` already holds and read only the required checks for red and for running, and `withPatchIds` takes the same list, so the patch is read for the pull request the question is open for. A required check that is red is still `pr-checks-failing` and not a review's question; a required check still running is still `running`; a check outside the required set that is still running no longer holds the question. An unreadable required list counts every check, as before. The tick reads the list only when some check is red or a draft is green, so a head whose only open check is a non-required one still running, with nothing red anywhere, is still read as `running` until it settles. A project takes this with the next release; nothing to change.

## 0.38.0

### Minor Changes

- 2101793: A physical or account ask is WALKED THROUGH, one step at a time (a11ign/a11ign#3425, C2 of #3409, chairman point 3). A brief for the chairman with a `Steps:` list (numbered items, each optionally followed by `Verify: {{placeholder}} is|contains <value>`) is sent as ONE step: the brief and step 1 under Done / Stuck / Explain more, never the later steps. On Done the step's `Verify:` is READ through the checked-facts vocabulary (`walk.mjs`, one read, the words built from it and stamped `as of`), and only a read that shows it sends the next step; a read that shows something else, or cannot be made, says plainly that it cannot see it, does not advance, and offers Done again, Stuck and Later. A step with no `Verify:` is confirmed on Done alone and says "I can't check that one from here". Stuck orders the liaison once per step. After the last verified step the request is answered on its row through the answers path (comment, `needs:chairman` removed, `answer:ceo` set) and the closing message carries the brief's `Unblocks:` line. State is the ledger: one `direction: "walk"` line per step transition keyed `walk:<request key>` (`confirmed`, `unseen`, `shown`), so a restart resumes at the right step and a repeated Done writes once. A typed reply under a walk is conversation and never the answer. A listener built without readers (or with no readable tracker, which is logged) refuses a procedure and writes nothing; every other request is answered as before. A brief with both `Steps:` and an options block, or an unreadable list, sends no alert and says why (`alert not sent: steps: ...`). `Answered` replies may carry `actions` and `recordSent`, which `createForwarder` passes on, so a reply can be a message with buttons whose ref the ledger learns.

## 0.37.1

### Patch Changes

- 561bbf2: `row-claim claim` asks GitHub for the row's `body` and its `blockedBy` edge once each, not twice. The template check and B4's Region lookup both read the body, and the claim's own check and B2/B4's both read the edge; the checks before the first write now share one `gh issue view`/`list` per distinct read. The labels are still read fresh before the checks, before the write and after it, a read that fails is retried, and no check or refusal changes. Measured against a live row through a proxy `gh` (writes faked): 16 reads before, 14 after. a11ign/a11ign#3566, slice 5 of the tick's cost.

## 0.37.0

### Minor Changes

- 0dc65b2: The tool no longer carries a test selector (a11ign/a11ign#3573). `agent-org select-changed-tests` is removed from the command table with its `src/lib/select-changed-tests.mjs`, and the declared copy of `ci-changed.mjs` loses its test-selection half (`testPackages`, `dependentsOf`, `readWorkspaceDependencyGraph`; `classify` now takes `(files, packages, { repoRoot, getPackedFiles })`), because the product's PR `ts` job runs the whole suite and `rstest run --changed` is the one selector left. Job gating is unchanged. `src/lib/walk-scope-discovery.mjs` is a new declared copy of the product's `packages/guards/src/walk-scope-discovery.mjs` (`packageIndex`, `sourceClosure`), which `walk-scope.mjs` now imports in place of the deleted selector. A project that still calls `agent-org select-changed-tests` must stop before taking this release.

## 0.36.0

### Minor Changes

- 9b68243: A tick that runs over `TICK_SLOW_SECONDS` (180) or is killed by the timeout now tells `ceo` (a11ign/a11ign#3567). The slow one reports in its own tick, from its `tick-cost` line: wall (with `ExecStartPre`, which `TimeoutStartSec` also counts), CPU and the phase that took longest. The killed one is read by the NEXT tick: every tick writes `tick-running.json` beside the ledger and clears it whenever its process ends by itself, a crash included, so a marker still standing was left by a signalled process and is reported once with its start time and the most it can have run. One new cause, `tick-overran`, keyed per tick start. Known gap: a kill during `ExecStartPre` happens before the marker exists. `src/work-tick-health.mjs` is new.

## 0.35.2

### Patch Changes

- 16f9f10: The tick's spawn census reads each synchronous spawn's CPU, and the `tick-cost` line carries `hottest`: the 5 command lines that used the most CPU, beside `slowest`'s 5 by wall. A spawn's `cpuMs` is the move in the tick's `cutime + cstime` while it was blocked, so it includes the child's own children; `null` when `/proc` cannot be read. `childrenCpuMs` moves to `lib/spawn-census.mjs` (the tick re-exports it). It exists because the `wake` phase of a waking tick is 15 to 55 s of CPU and nothing yet says whose. a11ign/a11ign#3566, slice 4 (the profile first).

## 0.35.1

### Patch Changes

- fe24f07: The trace store prices turns of `claude-sonnet-5` and `claude-opus-5` (a11ign/a11ign#3582). `PRICES` matched by `startsWith` and its prefixes began at `claude-sonnet-5-5` and `claude-opus-5-5`, so the older ids matched none and every such turn had `costUsd: null`: 97% of two weeks' turns on the private store. The new rows are the published rates ($2 / $10 and $5 / $25 per million tokens, cache reads $0.20 and $0.50), marked `verified: false` because neither was reproduced against Claude Code's own `cost_usd`, and they stand after the `-5-5` rows because the first matching prefix wins. A Codex model still has no row: no rate for it is sourced, so its turns stay `null` rather than carry an invented figure.

## 0.35.0

### Minor Changes

- 28cb82d: `trace -- --wake-cache` prints the cache write of the first turn after each wake, per standing seat (a11ign/a11ign#3563). Each wake's window is classed kept, compacted or cleared, and its gap since the seat's previous turn is classed up to 5 minutes, up to an hour or over an hour, so the two candidate causes of a re-wake's ~30k-token cache write (the window emptied, or the cache's lifetime lapsed) read as separate figures. What a wake did to the window is derived, not read (`last-order/` holds the last order's time only): a compaction between the turns is `compacted`, a new transcript file (a /clear starts one) is `cleared`, the same file is `kept`. A class no wake could be placed in prints `not derivable` and never 0; a Codex reviewer's request, which has no cache-write field, is counted apart; every definition is printed once at the top. `src/trace/wake-cache.mjs` is new.

## 0.34.1

### Patch Changes

- aaf41fd: The gate reads each other repository's open pull-request list once a tick, not twice. `readOtherScopes` read it for the lanes and `readElsewherePrs` read it again for the claim-stall facts; the second now takes the first's list (a refusal stays a refusal). Measured by the census: 5 of 53 `gh` calls, about 4.6 s of a 34 s gate. The tick-cost line also carries `ghRepos`, the `gh` reads and their wall per repository, and a census record names the `GH_REPO` a `gh` call was aimed at. a11ign/a11ign#3566, slice 2 of the tick's cost.

## 0.34.0

### Minor Changes

- c8c134b: `agent-org trace -- --map --out <path> [--repo <r>] [--week <n>] [--cause <c>]` writes the across-rows process map as one self-contained HTML file (a11ign/a11ign#3514, slice 7 of #3494): a directly-follows graph of the chairman's ten phases (filed, boarded, claimed, build, verify, PR, review, CI, queue, merged) over the rows merged in the window, with an edge per step and the number of rows that took it as its width, each node's median wait and median dollars (the colour darkens with the dollars), and the three loops that are the waste drawn red and dashed with their counts and dollars: review -> rework -> review, queue -> eject -> queue and wake -> compaction. Everything on the drawing is also in a table beneath it, and a list of the repos, weeks and wake causes the window holds says what can be asked for. `--repo` keeps the rows whose last merging pull request is in that repository, `--week` the rows merged in one Monday-first UTC week (`2026-W40`, `40` for that week of this year, or any day in it), and `--cause` the rows with a wake of that cause, so a week before a fix and a week after can be set side by side. The page has no script, no stylesheet link and no URL. `boarded` is drawn as `not held` with no edge and no figure, because the store keeps no event for it (a board status change is a GraphQL project field and the store is REST only); `build` and `verify` are inferred from commit dates and named so on the page. `--since` for the map is the start of the merge window and is not rounded to a Monday, so a map of the last 7 days is one. `trace --aggregate` is unchanged: its ingest and listing now run in a function it shares with `--map`.

## 0.33.2

### Patch Changes

- 2b7cfe4: `callerScript` names the unit behind a preload and a session's shell for what it is (a11ign/a11ign#3590). It took the FIRST `*.mjs` in the caller's command line, so a unit started as `node --import file:///.../crash-exit.mjs /.../work-gate.mjs` or `node --import=./src/lib/crash-exit.mjs src/work-tick.mjs` read `crash-exit.mjs` (2,756 of one host ledger's 7,510 calls), and a session's `zsh -c source ~/.claude/shell-snapshots/snapshot-zsh-<ms>-<id>.sh` read as its snapshot file, one name per Claude Code process. `callerScript` now skips `--import <module>` and `--import=<module>` and names the shell `(a session's shell)` (exported as `SESSION_SHELL`), so `topCallers` and the trace ingest agree; the two lines `src/trace/gh-calls.mjs` kept to work round this are deleted.

## 0.33.1

### Patch Changes

- d9dcc71: An order is never sent to a seat the same tick released, and herdr is asked about a gone seat once (a11ign/a11ign#3568). The tick of 2026-10-04T21:49Z released row #2702's claim, which closed `worker-2702`'s workspace, and then delivered three orders to it from the roster it had read before: seven `agent_not_found` lines, six `UNDELIVERED`, and #3536 offered to a dead seat. `performRelease` now reports `gone` when it closed the workspace, and `deliver` takes `goneSeats` (label to reason, returned by `deliver` and `deliverHandoffs` so the tick's second delivery inherits it): such a seat is not in the roster the router reads, so a pool order (`ready-row-unclaimed`) goes to a free engineer, an order a cause declares `mayRelane` goes to one through `relaneTarget` with no age bound, a derived cause is DROPPED with a `DROPPED` line (the gate derives it again from the row), and an authored order is left in the queue with a `LEFT QUEUED` line; none counts as `nowhere to go`. A refusal that says `agent_not_found` adds the seat to the same map, so one refusal per seat per tick is the most herdr is asked. A seat that dies between the roster read and the prompt still costs that one refusal.

## 0.33.0

### Minor Changes

- 1046e66: The `gh` call ledger names the session that made each call, and the trace keys a call by it (a11ign/a11ign#3589, the exact key under #3516's weak one). `host/gh` appends `CLAUDE_CODE_SESSION_ID` (a Codex session's `CODEX_THREAD_ID` when that is what is set; `-` when neither is, as in a unit) as a NINTH field after the caller. It goes last so that a line written before this one, with 8 fields, is read unchanged: `parseLine` returns the same entry it always did, with no `sessionId` key, and a 9-field line is that entry plus `sessionId`. Only `[A-Za-z0-9-]` survive into the field, so an odd value cannot add or remove a tab.
  
  A turn now carries `transcript`, the file name of the transcript it was read from (a Claude session's `CLAUDE_CODE_SESSION_ID` is its transcript's name; a Codex turn's is the uuid ending its rollout's file name, which `CODEX_THREAD_ID` holds: read in `~/.codex/sessions` rollouts, where the value a tool shell printed is the id in the rollout's own file name). `trace/gh-calls.mjs` keys a call to the session whose transcript has that name and, through that session's NEXT turn (the first that ended in a later second than the call's, so never the turn that issued it), to its row: exact, however many sessions were waiting on a tool at its second. The time rule (`toolWindows`, `keyCalls`, `viaShell`, `ambiguous`, `candidates`) is deleted; it keyed 27 of 11,751 calls on this host (a11ign/agent-org#209). A line with no id is `unkeyed: script` and is never joined by time; a line naming a session with no later turn in the store is `unkeyed: no-turn` and is asked again on every run.
  
  **What this does not do yet.** `host/gh` is installed by `host:install`, which is not run here, so until it is every NEW line is still an 8-field one and is `script`; and a turn already in the store has no `transcript`, so a call can be keyed only to a turn read after this version (a store record the time rule left `ambiguous` or `no-turn` is corrected once to `script`). Both age out as the ledgers (2 MiB, newest half kept) and the store turn over.

## 0.32.0

### Minor Changes

- f176091: A host-wide limit on concurrent full test suites, and a chairman message that no longer waits for the tick (a11ign/a11ign#3536, the chairman's urgent order of 2026-10-04). **`src/suite-slots.mjs`**: a full suite takes one of 2 `flock` slots under `~/.cache/agent-org/suite-slots/` (`SLOT_COUNT`, the one place the number is written) and the rest queue; the wait prints at the start and every minute which slots are held, by what and for how long, and a holder that dies frees its slot with no clean-up. Every suite runs under `nice -n 15 ionice -c 3` (`NICE_LEVEL`, `IONICE_CLASS`). A missing `flock`, `nice` or `ionice` is a refusal naming it, never a silent run without the limit; a run with `CI` set takes no slot and is not reniced. Two entry points: `node src/suite-slots.mjs suite` runs the full agent-org suite (it had no single command), and `runUnderSlot` is what a11y-witness's `pnpm run verify` calls on itself, so the whole run holds one slot. A project takes the change by nothing at all for CI, and by running `verify` from a checkout of this repository that has the module. **`converse.mjs`** calls `prompt:session`'s `promptOrQueue` instead of `queueOrLose` alone: a chairman message (or button order) for an idle liaison, or for `ceo` when the liaison's seat refuses, is prompted at once and queues only for a busy seat; the recipient is still the two constants, and the ledger line carries `delivery: "delivered" | "queued"` (`verdict` keeps its words, and a direct delivery has no `handoff`). The `QueuePort` a test supplies now has `promptOrQueue`, `run` and `NOT_QUEUED_PREFIX` where it had `queueOrLose`.

## 0.31.0

### Minor Changes

- c341d1a: The trace store holds every `gh` call, as one `source: "gh-ledger"` record each (`trace/gh-calls.mjs`, a11ign/a11ign#3516, slice of #3494), read from the `gh-calls.tsv` ledgers `host/gh` writes in each account's config directory (`~/workers/gh`, `~/leads/gh`, `~/.config/gh`). Each ledger is read incrementally through the ingest state (a trim past 2 MiB reads as a shrink, is read again from byte 0 and said, and adds nothing already held), and the newest two seconds of a ledger are held back to the next run so that identical lines of one second keep their order. `trace -- <row>` prints, beside the tokens and dollars, the calls keyed to the row and the GraphQL points they spent (a response's cost read, a call without one counted as a one-point FLOOR, and a pool only inferred from the call's shape marked), then every call keyed to no row, listed apart with the callers spending most, and from when the store holds calls per account. The footer's `NOT_HELD` no longer names the ledger.
  
  **The key is inferred, and weak, and the report says so.** A ledger line names an account, a workspace and the calling process, not a session. A call is keyed to a session only when it came from a session's shell and exactly one session's tool window (the gap between a turn and the next of the same wake, up to the tool_result) covers its second. Measured on 2,731 calls of the leads' workspaces, whose session is known: the turn's own span named one session 900 times and was wrong 763; the tool window names one for under 1% of calls, because several sessions are always waiting on a tool (on this host, 27 of 11,751 calls). So per-row figures are a LOWER BOUND, and a call with two covering sessions is `ambiguous` and names neither. The exact key is a session id in the ledger line, which `host/gh` does not write yet.

## 0.30.5

### Patch Changes

- befb746: The outcome clock reads what an idle claimed row's holder waits on, wherever the pull request is: a review requested, checks pending, an approval the queue owns, `awaiting-evidence`, and now a `hold:` put by `pr:hold --until` for an event outside the repository (the new `pr-held` kind) all read as a declared wait, where such a holder used to be `pr-owned` and never read. A per-row holder idle for 80 minutes with NO readable wait is raised as `idle-no-wait`, and `never-started` and `wait-premise-gone` are raised at their own measured 80-minute bound instead of the claimed row's 135: `boundOf` reads a per-item bound. A standing seat idle between orders is not read (a11ign/a11ign#3569)

## 0.30.4

### Patch Changes

- 51ac745: `org-retro` counts merged pull requests across every repository the project declares (a11ign/a11ign#3593). Its 2026-10-05 reading, "PRs merged: worse, -56" and a doubled "tokens per merged PR", came from a read with no `-R` (the primary repository alone: 48 merges, where `a11ign/agent-org` merged 82) divided into a token total summed over EVERY session. The population is the primary plus every `dora` entry (`mergedPopulation`), each read with `-R` (`readMerged`); PRs merged, the median open-to-merge and tokens per merged PR are computed over all of them, and each repository's own count prints beside the total. A repository whose list cannot be read makes the total `unknown`, never a 0. The read limit is 1,000 rather than 200, and a read that returns that many is `unknown` and says it hit the limit. The first reading after the change prints the old (primary only) and the new total once: each reading now records the repositories it counted in `org-retro-readings.jsonl`, and a previous reading without them was the old definition.

## 0.30.3

### Patch Changes

- 404eff7: `chairman:reply` makes the road to a fact easy without loosening what it will say. A refusal for a `#3542` in free text now READS the row itself (`issue`, then `pr`, because the issues endpoint refuses a pull request) and names the fix with the real kind, number and value in it: `write #{{issue:3542.number}}; it is a row and reads "closed" now`, and for a state word the exact `{{issue:3542.state}}`, in place of a template with `N`. When those placeholders are the only thing in the way, the refusal prints the writer's own text with them in, on a `corrected, send this instead:` line, and that text sends (`--dry-run` prints the same line). Nothing a reader did not return is stated: `#3542 is merged` over a row that reads `closed` is still refused, and the reason says what the reader returned; a number neither reader can return is refused with why; a state word in a text about two rows is not guessed for either, and a text with any other number or secret-shaped string in it gets the per-row fixes but no corrected text. A text with no `#N` in it causes no extra read, and at most five rows are read for one refusal (a11ign/a11ign#3565).
- d529dda: The gate no longer reads every Claude transcript on the host to count a row's calls. `liveClaudeTurns` skips a transcript nothing has written to within a day (`LIVE_TRANSCRIPT_HORIZON_MS`), and reads one that has been touched whole. Measured on the live `~/.claude/projects`, 3.3 GB over 4,221 files: 50.2 s wall and 38.1 s CPU before, 3.6 s and 3.4 s after, at host load 42. The tick-cost census also stops recording an asynchronous `exec` twice, and `util.promisify(execFile)` resolves `{ stdout, stderr }` under the preload again. a11ign/a11ign#3566, slice 3 of the tick's cost.

## 0.30.2

### Patch Changes

- 644754e: `dora` places an npm release that has no `gitHead` and no tag by its provenance attestation, so Lead time for a package published through CI provenance reads a number instead of `unknown -- ancestry could not be read`. The commit is the `gitCommit` of the version's `slsa.dev/provenance/v1` statement (`/-/npm/v1/attestations/<package>@<version>`), tried only after `gitHead` and the tag; a release whose attestation cannot be read is still `unknown`, never `false`. It costs one request per release inside the window that has neither of the others. A version `0.0.0-...` (a name reservation) is no longer a release for any metric, so a package that holds only reservations reads `no release yet`. `npmReleasesFrom`, `commitFromAttestations` and `isNameReservation` are exported for the test (a11ign/a11ign#3591).
- d3c4726: `pr:open` no longer refuses a row's own `cd <dir> && …` Acceptance with "an `&&`" (a11ign/a11ign#3596, found on #3593). `testFileArgumentsResolve` asked `unparseableConstruct` about the UNSTRIPPED line, so the `&&` that #3026 had declared legitimate was the construct it refused, and every agent-org row written in the shape the engineer brief prescribes had to be rewritten at PR time. It now asks about the line without its leading `cd`, and looks the runner's file arguments up in the `cd` target (not this process's directory); a SECOND `&&` is still refused.

## 0.30.1

### Patch Changes

- c8f660f: The number of `.mjs` source files the tool has can no longer rise (a11ign/a11ign#3556, toolchain row 4d of #3550). `src/packaging/mjs-source-count.test.ts` pins 209 non-test `.mjs` files (under `src/`, `host/` and `.github/`, `src/packaging/` included where the tool's own repository lists the file, so the project helpers the gate copies in are not counted and a new production `.mjs` there is) and 44 `*.test.mjs`, read at `21eb99c` (210 and 44) less the one file this change converts, and fails when either count rises, naming the files the change added against its base (the merge group's first parent, or the merge-base with `origin/main`) where that base can be read. A drop passes and says the pin can be lowered, so two conversions merged together stay green. The refusal and the README carry the rule: a new source file is `.ts`, unless a shipped command imports it; then raise the pin in the same diff and say why. A touched `.mjs` may convert in the same pull request.
  
  `src/messaging/fake-provider.mjs`, the in-memory provider only tests import, is now `fake-provider.ts` and its 18 importing tests (and `docs/messaging.md`) point at it. The ADR's worked example, `src/messaging/sources/watched.mjs`, is not converted: a `.ts` a shipped command imports cannot load under the host's `node` (measured on `/usr/bin/node` 22.22.1: `ERR_NO_TYPESCRIPT`, and `agent-org messaging:watch` dies on `ERR_UNKNOWN_FILE_EXTENSION`). The same fault is already present in `select-changed-tests`, which imports `lib/source-text.ts`.

## 0.30.0

### Minor Changes

- f993805: Every `work-tick` appends ONE line to `tick-cost.jsonl`, beside the wake ledger, saying what the tick cost: wall, CPU (its own and its children's, read from `/proc/self/stat`), peak memory, the load at the reading, the wall and CPU of each phase (`startup`, `version`, `gate`, `roster`, the three tear-downs, `queue`, `wake`), how many wakes it made, and every process it started, by command, with the five slowest command lines by wall. Under systemd the line also carries how long `ExecStartPre` took and the unit's peak memory, the figure the journal prints. A preload (`src/lib/spawn-census.mjs`) is how the gate's `gh`, `git` and `herdr` calls are counted without editing the forty places that spawn them. The file is cut to its newest half past 2 MB, and a line that cannot be written is said on stderr and never changes the tick's exit. Nothing is read from it by the org: it is the instrument for a11ign/a11ign#3566, which asks why a tick takes two to ten minutes.

## 0.29.1

### Patch Changes

- b0db0c3: The "Do it for me" press writes the line `chairman:queue add` accepts as his OK (a11ign/a11ign#3581, D1b of #3409). `answers.mjs` used to answer a `forme` press "not available yet" and write nothing; it now writes ONE ledger line, `{direction: "answer", step: "forme", via: "button", messageRef}` (`FORME_STEP`, the constant `session-queue.mjs` verifies), once per message: a second press on the same message writes nothing and says so. The press is not an answer: the request's label is untouched and nobody is woken, and he is told in plain words that his session was asked and nothing happens until it reads the queue, never what the queue holds. The ask itself is still the liaison's `chairman:queue add`.

## 0.29.0

### Minor Changes

- ce62010: `host:install` puts an `agent-org` command in the host's `binDir`, so a workspace can run `agent-org <cmd>` from any directory without a copy of the tool in the project (a11ign/a11ign#3532). It is `host/agent-org`, a three-line launcher that runs `node <tool>/src/bin.mjs "$@"`, where `<tool>` is `host.json`'s `tool`, rendered at install time like the `@@binDir@@` of the unit templates. It is COPIED, as `gh` is, and not linked: a link into a checkout that is mid-rebase would break the command for the whole org. The tool's checkout is moved only by `update-tool`, so the launcher runs whatever the host runs and holds no version of its own. A host that names no `tool` owns no launcher. `host:check` reports it NOT INSTALLED when absent and DIVERGED when the bytes differ, exactly as for `gh`. From a linked worktree it resolves the project as `pnpm run <alias>` did: with `AGENT_ORG_HOST` unset, the standalone layout now answers the repository the command is run in WHEN IT HOLDS `.agent-org/project.json` (the installed layout's rule, #3068, given to this layout), so the worktree is served and not the main checkout. #3039's refusal stands for every other working directory: the tool's own checkout, the home directory, or any directory not inside a declared repository still refuses naming `AGENT_ORG_HOST` and the file. `AGENT_ORG_HOST`, set, still wins and names the primary's checkout.
- 3b8dbc3: `trace -- --aggregate [--since <ISO>] [--calls <n>] [--store <path>] [--json 1]` prints the token-efficiency tracker, per UTC week (a11ign/a11ign#3513, slice 6 of #3494). Per week: dollars, tokens and wall-clock (first claim to merge) per merged row at p50 and p90 (nearest-rank, each week its own, never pooled); the overhead share of dollars and tokens by standing session, with UNMEASURED turns (a session no order named, a transcript that could not be read) counted apart and never folded into it; the cache-read share of input; the repeat waste in dollars by class (re-delivered orders, preamble reloads at each wake, re-reviews, re-queues, compactions), each turn priced once in the first class that claims it, so the classes add up; CI re-runs as a count and runner time with `dollars: not derivable`; deferred waits as `not held`, never 0, until the deferral log (#3510) is in the store; and the ten dearest merged rows, ties broken by tokens then row number. A row with an unpriced turn is marked as a floor, and a row with no priced turn has no dollar figure. A row with no merge is listed apart (open per GitHub's open-issue list, else "outside": merged before the weeks or closed without a merge) and is in no average. The wake counts are `wakes-per-row`'s, imported: for each week the report prints how many rows its own count of the same rows agrees with and the reason for each that it does not (unmeasured there, the row claimed before the store's ingest window, else printed as UNEXPLAINED). A week the store holds only part of, or that is not over, is marked PARTIAL and left out of the week-over-week comparison. Every definition is printed once at the top. `--calls` (default 1500) is a ceiling on EVERY `gh api` call of one run, the merged-pull-request search and the open-row list included, checked before each call: the run that would make one more stops (with `--calls 0` it makes none, and says the list of merged pull requests cannot be had), so it is never overshot by the several calls one pull request costs. Events are read oldest merge first, skipping what the store holds, so a second run continues; a week with unread rows is PARTIAL, and a budget spent before the open-row list leaves open rows `not asked`. A search that holds more than GitHub's 1000-result cap is refused rather than cut short: narrow `--since`. `--since` is rounded down to its Monday 00:00 UTC; without it the report starts four weeks before the current one. Phase share is the waterfall's (#3511).

### Patch Changes

- d30c3bc: The typecheck covers 44 more files (a11ign/a11ign#3571, follow-up to #3551). `tsconfig.json`'s `exclude` named 48 files that were not type-clean; measured with `tsc --noEmit` and `exclude` emptied at `758ad90`, 44 of them had 147 errors between them (`auto-arm-token.test.ts` had been made clean by #197), and none now do. `exclude` holds four files, the tests that import a sibling living in the project (`merge-guard`, `merge-guard-checks-rule`, `workflow-run-liveness`, `tracker-leak-refusal`), because copying the siblings in would fork a file two repositories must keep identical. The program is 473 files, up from 429, and the CI floor is 440. The fixes are types: JSDoc on the tests' fakes, narrowing assertions, and annotations on six sources whose declared types were narrower than what they accept (`fake-provider`, `listen`, `stall`, `org-retro`, `row-claim` and `poll`, the last two with a hoisted binding that behaves the same). One test (`pr-stall-reason.test.ts`, #3120 (4)) recorded `gh` calls through a seam `stalledPrFacts` no longer has and asserted none, which could not fail; it now asserts what it can.

## 0.28.0

### Minor Changes

- f245fd1: `chairman:queue` (a11ign/a11ign#3427, D1 of #3409): "can you do it for me?" has somewhere to go. For an act the chairman's own Claude session can do with his OK (admin writes, UniFi, switch reads, control-plane reads) the org never takes the credential and never makes him do it by hand: `chairman:queue add --message=<ref> --what=... --why=... --result-wanted=...` appends ONE line (`{id, askedAt, approvedByMessage, what, why, resultWanted}`, a closed schema) to `~/.local/state/agent-org/messaging/chairman-session-queue.jsonl`, mode 0600, and only when the ref is a message the ledger took in from him with his words on stdin matching its hash (as `chairman:record`), or a "Do it for me" press the ledger holds (`answers.mjs` does not write that line yet). One OK is one ask, and a `what`, `why` or `resultWanted` holding a token or key shape is refused with the file unchanged. **There is no executor:** nothing reads the file but a human's session, and a test scans `src/messaging/` for a module that touches it and also spawns a process. His session runs `list`, `take <id>` and `done <id> --result=<one line> [--hand-fix]`; `list` and `take` write `lastRead` to the delivery ledger, so `status` can say `never read` or `not read since <time>` (whether the session is running is not observable, and it never says so). `messaging:measure` prints `hand-fixes by the chairman's session`, counting each `done --hand-fix` in the window its line falls in. A project takes the change by running `pnpm run chairman:queue`; nothing else changes.

## 0.27.0

### Minor Changes

- facdd71: `chairman:reply` refuses text that looks like a flag, and has a `--dry-run`. A `liaison` once typed `--session=liaison` (every other org command asks which session it is) and the chairman was SENT it, as a line of its own. The text arrived by a door `parseArgs` does not guard, a `--` separator or stdin, so the check sits on the text after both are resolved: any word that is `--` and a letter is refused with exit 2, naming the token, and nothing is sent or ledgered (a spaced ` -- ` and a rule of dashes are still prose). `chairman:reply --dry-run` runs the same checks and the same readers, prints the stamped text and what each placeholder resolved to, and builds no provider and appends nothing to the ledger: exit 0 for a text that would send, 2 for one that would be refused, with the refusal printed, and a `--to` no inbound line holds is refused as a send would refuse it. Nothing to take: a command that sent text starting with `--` now refuses it.

## 0.26.4

### Patch Changes

- 889295b: A spawned agent's first prompt is confirmed SUBMITTED, and a refused wake is never logged delivered (a11ign/a11ign#3546, found by the chairman 2026-10-04: `worker-3544` and `worker-3486` sat 10 and 16 minutes with the prompt typed and unsent while the gate had logged `WOKE ... (STARTED ...)`). `deliver` now types nothing into a process it just started until herdr reports it `interactive_ready` and `idle` (30 s bound, else UNDELIVERED with that reason), and after the prompt it reads the agent again: still `idle` after 30 s means the text is in the box, so it sends ONE Enter (`agent send-keys <label> enter`) and waits 10 s more. An agent that never leaves `idle` is UNDELIVERED, never STARTED, never recorded, and the start is undone (the workspace closed, the claim released) so the next tick offers the row again as an order instead of typing a second copy on top of the first. An agent that did start a turn is sent no Enter. Measured live on 2026-10-04: `agent start` returned `interactive_ready: true`, the prompt took the agent to `working` in 1.1 to 1.3 s, and `send-keys enter` on typed-but-unsent text started a turn in 1.3 s, so 30 s is about twenty times the reading. The second half: a refused `/clear` or `/compact` was filed under `refused` (printed UNDELIVERED) with `-- delivered anyway` and the order counted sent, so one order carried two statuses. A refusal that leaves the session reachable now rides on the DELIVERED line (`worker <- key [seat: /clear refused (agent_blocked)]`) and `refused` stays empty; one that says the agent is gone (`agent_not_found`) is UNDELIVERED with herdr's own words and nothing is typed. A context command's refusal now quotes herdr's stderr (`herdrReason`), not the `Command failed: herdr ...` line that named neither code. Existing herdr fakes in the tests answer `agent get` through `src/packaging/started-pane.ts`.

## 0.26.3

### Patch Changes

- 3cc9e00: The trace store is the one source for "how long" on a row or pull request, and the outcome clock is held to it (a11ign/a11ign#3517, #3494's done-when 5). `src/trace/clock-feed.mjs` is a pure read of the store's records (`clockFeedOf`: when a row was filed or a pull request opened, when the clock starts, when a merge or close stopped it; `openMsOf`), and `clock-feed.test.mjs` runs the gate's own facts into `overdueReading` beside it and is RED, naming both numbers, when the clock's `since` or the line it states is not the store's; the same join holds `org-retro`'s median open-to-merge and the backlog age to it. The clock is NOT fed from the store at run time (the gate does not ingest it each tick). The comparison found a real divergence, fixed here: a pull request's ISSUE record (`issues/{n}`) reads a second after its own `created_at`, so the store dated #3575 one second after the clock (1 of 40 merged pull requests); a pull request now asks `pulls/{n}`.

## 0.26.2

### Patch Changes

- 3116290: A pull request whose closing row still has an open `blocked-by` edge is not armed, and the refusal names the blocker. `arm-pr` and `auto-arm-sweep` both ask one decider, `blockerVerdict`, after the authorship and ejection checks and before any write: it reads each `Closes` row's native `blockedBy` (in the row's own repository for `Closes owner/repo#n`), counts only OPEN blockers, and names every blocked row with its open blockers. A list that cannot be read, or whose `totalCount` exceeds the page returned with no open node on it, is `cannot-ask` and arms nothing, as an unreadable label list does. `Closes: none` has no row to read and arms as before. The PR gets one comment, found again by a marker so a tick does not repeat it, saying it arms on the tick after the blocker closes. `refusalBeforeArming` now takes the PR's body (a11ign/a11ign#3544).

## 0.26.1

### Patch Changes

- d85cb24: The tool is now typechecked, and CI runs it (a11ign/a11ign#3551, toolchain row 4a of #3550). `tsc` ran nowhere: 217 of the 244 `.mjs` files carry `// @ts-check` and 226 files are `*.test.ts`, and none of it was checked. Measured with `tsc --noEmit` on a throwaway config at `472ac76`: 206 errors in 68 files (198 in 64 once the target was ES2023, which the sources already needed for `toSorted` and `findLast`). Now a tracked `tsconfig.json`, an `npm run typecheck` script, `@types/node` as a devDependency, and a `typecheck` job in `ci.yml` on every pull request, merge-queue run and push to `main`. The program is 429 files outside `node_modules` and exits 0; its `exclude` names the 48 files (46 tests, 2 entry points) that nothing included imports and that are not yet clean, 150 errors between them, so a new file is checked from its first commit and the list can only shrink. Nineteen source files that the clean ones import were fixed forward, in JSDoc types and casts only: each compiles to byte-identical minified JavaScript before and after (`esbuild --minify`, compared per file). Five of the excluded tests import sibling modules that live in the project the tool is installed in, so they cannot be checked from this repository alone. Making `typecheck` a required check on `main` is a repository setting and is not made by this change.

## 0.26.0

### Minor Changes

- 914d563: `host:check` and the org-health tick read which `agent-org` release every runner actually runs and signal when any is not the newest release tag for longer than one release cycle (a11ign/a11ign#3533). Three readings, each an independent fact about a runner: the tool checkout (the tag it sits at, or "at no release" and its commit), every worktree's resolved `node_modules/agent-org` for each declared project (its `package.json` version through the symlink, or none), and the last completed `ci.yml` run on `main` (the version its lockfile names, else the `agent-org resolved vX.Y.Z` line a resolver step prints; a run that names none is UNKNOWN). The newest tag is read from the tool's remote (`git ls-remote`), not the checkout, which may itself be behind. The cycle is derived from `host/work-tick.timer.in`: the tick's `OnUnitActiveSec` plus the nine-minute tag lag plus one more tick, 13 minutes at the shipped 2-minute tick. The comparison is one pure module, `src/lib/tool-version-agreement.mjs`, which `host:check` (a finding when a runner is behind, a note otherwise) and the new `runner-behind-newest-release` org-health signal both call; an unreadable runner is named as unread and never counted as agreeing. `host:check --json` does not carry it (the tick reads it itself), so a session is not woken twice. The gate's `orgHealthNow` takes a `readToolAgreement` seam that is silent unless the caller passes one, and `work-gate.mjs` passes the real reader, which runs `src/lib/tool-version-agreement.mjs --json` in a child process.

## 0.25.1

### Patch Changes

- 7c585ea: The outcome clock names a claimed row for the two idle shapes it could not tell from a row being worked (a11ign/a11ign#3486, slice 2b): `wait-premise-gone` (its holder idle on a `Not-before:` that is in the past, #3131) and `never-started` (no commit, push or comment, no pull request, its holder idle, #3495). The reading is `idleClaimantReading` over the claim-stall tick's moves (`decideArgs.claimFacts`) and herdr's listing, read only when a claimed row is untouched past `OVERDUE_IDLE_CLAIM_MINUTES` (80, measured). A busy holder, a wait that still holds, a pull request that owns the row and a young claim name nothing; a refused or partial herdr listing is reported unread, never as clear. The rows are still RAISED at the 135-minute row bound: `boundOf` reads one bound per kind and lives in `org-health.mjs`.

## 0.25.0

### Minor Changes

- a62e8a1: `agent-org trace` now holds every actor's turns on the row they were about (a11ign/a11ign#3519, slice 2b of #3494). Why a product-manager's turns on #3406 were missing, measured on the host's own transcripts and ledger: a wake whose ledger key lists several rows (`product-manager/row-call-count-signal/3125,3404`) was left with `row: null`, because the first of the list is a guess, and so were its turns (41 of the 42 product-manager turns on the row); and an order typed by `prompt:session` has no ledger line, so a ruling made in its turn belonged to nothing (1 of the 42). Now a key that lists rows or pull requests puts the wake and its turns on EACH of them (`rows`, `prs`; `row` stays null), and a turn that WROTE to a row or pull request of the primary repository with `gh issue|pr edit|comment|close|reopen|ready|merge|review <n>` is on that one (`touchedRows`, `touchedPrs`, inferred from the command text: a view, a command that names another clone or `--repo`, and a `gh api` write are not read). The Codex reviewers' sessions under `~/.codex/sessions/<year>/<month>/<day>/` are read by a new pure reader (`src/trace/codex-turns.mjs`) into the same turn events, one per model request (`response_id`, so the running `token_count` totals are not counted again), `harness: "codex"`, keyed to the pull request in the session's directory name (`reviewer-<n>`, `reviewer-<repo>-<n>`), with tokens (`input` the uncached part, since Codex counts cached tokens inside `input_tokens`), the model, and `costUsd: null` because `PRICES` has no row for it; the files are only read. The store is now a last-wins append-only log: a corrected copy of an event is appended and supersedes the stored one, an identical copy adds nothing, and nothing on disk is rewritten, which is how the fix reaches the turns already stored (the ingest state is version 2, so the first run after this is a reported cold start). The report prints the totals per actor on the row and, per kind of actor, from when its transcripts are held; `NOT_HELD` no longer lists Codex reviewer turns and now names the subagent transcripts, which are not read.

## 0.24.1

### Patch Changes

- b73710a: A claimed row that holds no code stops reserving its Region (a11ign/a11ign#3541; #3418's holder said "No code is left to write" and the gate went on shelving #3509 behind it for 63 minutes). A claimed row labelled `no-code-left` is dropped from the claimed-row comparison, and the shelving reason names the label as the way out. Its open pull request, if any, still decides by its files. And for a claimed row the fenced block of a Region section is the declaration and the prose around it declares nothing, so a paragraph that names a root-level file to say the row no longer edits it no longer reserves it; a section with no fence is read as before.

## 0.24.0

### Minor Changes

- d655231: A chairman message is never dropped. When the liaison's queue refuses a chat message for any reason (the seat absent from herdr's roster, a full inbox, a queue file that cannot be written, an entry that is not in the file), `converse.mjs` queues it for `ceo` instead (`FALLBACK_RECIPIENT`, written once, the liaison always first), with the same provenance text plus one line saying why it came to `ceo`. The chairman is told in plain words (`The liaison isn't running; I've passed this to ceo.`) and never the queue's refusal text, a handoff, a path or an error class; only when `ceo`'s queue refuses too is the message lost, and he is told that and asked to send it again. The ledger keeps one line per message with verdict `rerouted-to-ceo`, the new `taker` and the first line of each queue's refusal (`refusals`); the listener's `outcome` is `rerouted-to-ceo`. A button's order (`explain`, `stuck`) gets the same fallback and the same plain words in `answers.mjs`, and the listener's "queue would not load" reply is plain too (`notReached()` no longer takes the reason; it stays in the ledger). This reverses the rule of a11ign/a11ign#3416 ("no fallback to `ceo`") on the chairman's order of 2026-10-04 19:55Z (a11ign/a11ign#3538); the scan over `src/messaging/` still finds `converse.mjs` as the one caller of the queue.

## 0.23.0

### Minor Changes

- 51c9080: `agent-org trace` now ingests only what changed since its last run (a11ign/a11ign#3526, first slice of #3494 after the store), so it can run after each merge or over many rows. A new state file beside the store (`<store>.ingest-state.json`, `src/trace/ingest-state.mjs`) keeps, per transcript, the byte offset read, the file's size and mtime at that read, a hash of its first bytes, and the carry a resume needs in the middle of a conversation: the session's name, the wake in force at the offset (a turn takes its row from the wake before it, so without it the first turn after the offset would have `row: null`), the time of the last record, and the ledger lines already paired. A file whose size and mtime are both unchanged is not opened; a grown one is read from its offset; a file that shrank or whose first bytes changed is read again from byte 0 and listed in the report; a missing, unparseable, foreign-version state, or a store smaller than at the last run, is a full ingest and a reported cold start, never an error and never a silent skip. The store is read once per run and appended to as one batch per source (the shipped ingest re-parsed all of it for every transcript). A message written in the last 5 minutes is held back to the next run, because its turn is built from its last block and the store is append-only (measured on 80 transcripts: blocks of one message are sometimes separated by other records, the longest gap between them was 47 s). The report states the bytes read, the transcripts unchanged, the cold start, any re-read, what was held back, and from when the state holds the transcripts; it still names what the store does not hold.

## 0.22.2

### Patch Changes

- 8d77fde: The gate feeds the outcome clock the claimed rows' comments, so a claimed row past its bound is named overdue (a11ign/a11ign#3486, slice 2). `orgHealthNow` had `claimedComments` since slice 1 but the tick's call omitted it, so production clocked PRs and was silent about every claimed row. "No row is claimed" is now `[]` and a refused read of the comments stays `null`, reported as unread and never as nothing overdue. The dead `readHeadCommittedAt` and its `GH_READS.conditionalOnQuietStalledPr` entry are deleted; a Dependabot PR is a fixture of the clock.

## 0.22.1

### Patch Changes

- dfb08c0: Two or more open pull requests that change one file are reported on the tick to the owner of the later one, before either conflicts: the order tells them not to rebase or ask for a review yet, and to hold behind the one ahead (`Waiting-for: merged #m`) until it merges; a pair already held and waiting is not reported again (a11ign/a11ign#3480)

## 0.22.0

### Minor Changes

- fba8ff5: `agent-org trace -- <row-or-pr>` now holds what GitHub saw (a11ign/a11ign#3508, second slice of #3494): when each row was filed, claimed and released (the claim-record comments), when a hold or an `answer:` order was set and lifted, when each pull request was opened, made ready, reviewed (the state, and the head it was posted on), moved to a new head, run through CI (each check-run: name, conclusion, start, end, head), queued, taken out of the queue and merged or closed. Every record is `source: "github"` with a stable id, so a second ingest adds nothing. Only the REST pool is spent (`gh api`), the report states how many calls were made, and a call that fails or a list that would not fit in the pages read throws rather than printing a trace that lacks the reviews. `NOT_HELD` no longer lists GitHub events and still lists the `gh` call ledger, the gate's deferral spans and Codex reviewer turns. A queue exit is `outcome: "merged"` when it falls within five seconds of the merge and `"unmerged"` otherwise, which is how an ejection reads; a head move is dated by its commit, because the timeline carries no push event.

## 0.21.3

### Patch Changes

- 241c16e: A claim whose pull request merged in another tracked repository is released as merged only after the holder's worktrees in THAT repository's clone were read: one with a dirty file or a commit on no remote is held, and an unlisted clone or a failed `git worktree list` refuses the release, in the gate's reading and in the performer's own re-read (a11ign/a11ign#3453)

## 0.21.2

### Patch Changes

- a70b355: `chairman-listen` and `chairman-watch` in tool form now start (a11ign/a11ign#3485). Both took the project root from `process.cwd()`, and a unit in tool form runs from the TOOL's checkout, which holds no `.agent-org/`, so each exited 2 on `<tool>/.agent-org/project.json` and `RestartPreventExitStatus=2` left it stopped; `work-tick` was immune because it resolves its project through `$AGENT_ORG_HOST`. `messaging:listen` and `messaging:watch` now take their root from `HOME_CHECKOUT` (`resolveHomeCheckout`): `$AGENT_ORG_HOST` wins where a unit declares it, and an installed project's `pnpm run messaging:*` still answers the directory it was run in. `messaging-units-start.test.ts` renders each shipped unit with the real `toolForm` and STARTS its `ExecStart` as a child, from its `WorkingDirectory` with its own environment, against a scratch project and HOME (no network, no real `~/.config`); its mutant is the pre-fix tool, which must exit 2. The other messaging commands (`check`, `pair`, `reply`, `record`, `correct`, `ask-ceo`, `watch-list`) still read `process.cwd()`: a person or `pnpm` runs them from the project.

## 0.21.1

### Patch Changes

- 3642d17: A `blocker-cleared` order is dropped, with its reason logged, when its holder already acted on the news (a11ign/a11ign#3451). #3390's worker claimed 101 s AFTER its last blocker closed (a claim is refused while a `blockedBy` edge is open), was deferred 13 ticks, and was told "PICK IT BACK UP" 91 minutes later, 1 min 46 s after it opened its pull request in `a11ign/agent-org`, which the old screen (the home repository's `Closes:` lines) could not see. `claimStallTick` now hands the facts it already builds for every claimed row on to `blockerClearedReading` (`onFacts`), which drops the order for one of three reasons, a closed set: `claimed-after-clearing`, `own-pull-request` (an open, unheld, or since-merged pull request that `ownsPr` says is the claim's own, in any tracked repository) and `moved-since-clearing` (a comment, commit or push after the clearing). Each drop is returned beside the orders as `{causeKey, reason, at}` and printed as a `SHELVED row #n:` line. A refused read (no claim record, the other repository's open list, the closing times) drops nothing and the log names it. `blockerClearedOrders` keeps its signature and returns the orders alone.

## 0.21.0

### Minor Changes

- 6849076: A run in progress can be watched with `chairman:watch add run <id>` (a11ign/a11ign#3502). Its state is the new vocabulary field `{{run:<id>.status}}`: the run's status (`queued`, `in_progress`) while it runs and its conclusion once it has one, so each move is told and the watch ends with the conclusion. Until now the only run field, `{{run:<id>.conclusion}}`, threw for a run that had not concluded, so `add` refused the one case a watch is for; that field is unchanged. The liaison's brief restates the vocabulary, so a project that pins it learns `run:<id>.status` from `PLACEHOLDER_NAMES`.

## 0.20.0

### Minor Changes

- dee0bc9: A project's `beforeTick` can name one of the tool's own commands (`"beforeTick": "agent-org primary:update"`), and the `work-tick` unit in tool form then runs it from the tool checkout (`/usr/bin/node <tool>/src/update-primary.mjs`, through the same command table `agent-org` itself reads) instead of through the project's `node_modules`. A project that declared `pnpm run primary:update` ran the copy its lockfile pins, a second version of the tool on every tick, for the one step that moves the project's own checkout. The words are split on any whitespace, the one way `parseBeforeTick` lets a command through, so a tab or a run of spaces after `agent-org` is the same command. A command that is not the tool's is still the project's own and runs as written; an unknown tool command refuses, and so does one declared by a project that is not the host's primary, because the tool serves the primary only. To take the change, a project edits its `beforeTick` to `agent-org primary:update` AFTER the host runs this release (an older tool would run the word `agent-org` as a program and the primary would stop moving), then reinstalls the unit with `host:install`.

## 0.19.7

### Patch Changes

- 8c05f9e: "Keep me posted on X" is recorded once and told when X changes state. `pnpm run chairman:watch -- add <row|pr|run|unit> <id> --message=<ref>` writes a `direction: "watch"` ledger line naming the thing and a message of the chairman's the ledger took in (an unknown ref, or a thing the placeholder vocabulary's readers cannot read, is refused and writes nothing); `list` and `remove` answer "what are you keeping me posted on" and end a watch without a message. Each tick the new `watched` source reads every active watch through those readers and offers `watch:<thing>` (`<what it is>: now <state>`) when the state differs from the last one told, and a watch ends when its final state (a row closed, a pull request merged or closed) has been told, derived from the ledger, so a final send that failed is offered again. A `run` cannot be watched yet: the vocabulary reads a run only once it has concluded.

## 0.19.6

### Patch Changes

- 0eefc09: `release.yml`'s header and the README's Releases section no longer say the host tracks `main` and a tag is not a deploy, which `update-tool` made false (a11ign/a11ign#3443): they say the host runs the newest release tag, `host.json`'s `toolVersion` pins one as the rollback, a merge with a changeset is live about nine minutes after it lands and a merge with none is never live. Comment and prose only; the release test now requires `toolVersion` in the README's Releases section in place of the retired sentence.

## 0.19.5

### Patch Changes

- 22a29bb: The board report names the agent-org version that produced it, in one line under its header, read from the tool checkout's live release tag by `liveToolVersion` and never from `package.json` (which a host's checkout can disagree with), so a report read later says which version wrote it. A checkout at no release tag prints `agent-org version not read` with the cause, never a version and never a blank (#3468, of #3443).

## 0.19.4

### Patch Changes

- 3dd492f: The tick's version banner (`agent-org vX.Y.Z (<sha>)` and `agent-org vX.Y.Z`, a11ign/a11ign#3443) is an expected repeating line: `repeating-lines.allowlist.json` names it, so the detector stops offering it to `orchestrator` after 30 ticks (a11ign/a11ign#3497). The banner's fault forms, `agent-org (at no release tag: <sha>)` and `agent-org (version unreadable: ...)`, stay offered.

## 0.19.3

### Patch Changes

- 4303124: A pull request is a claim's own by one test the open and merged lookups share (head, row suffix, title reference, session label), so a merge on a branch the claimant did not claim releases the claim as merged and is no longer read as idle (a11ign/a11ign#3445)

## 0.19.2

### Patch Changes

- 7f01e32: A code-only scope no longer runs the tracker readings against the primary's tracker (a11ign/a11ign#3493). `scopeTick` gave such a scope `[]` for every tracker lane but still ran `readings.tracker` inside `inRepo(undefined)`, which is the ambient repository, so one closed row owing an answer became one `answer-owed` order per code scope, three of them telling the session to put `--repo <scope>` on a row that does not exist there. A scope whose `tracker` is `null` now reads nothing from a tracker (the shapes an empty tracker returns), and the primary and a keyed scope with its own tracker are unchanged.

## 0.19.1

### Patch Changes

- 0532579: B4 now compares a row's Region with the Regions of the rows already claimed (`in-progress`), as well as with open pull requests' files, so a claimed row with no pull request yet holds its files (a11ign/a11ign#3475; #3414 was claimed over three files #3423 had held for 27 minutes, and the two rows ran into three conflicting pull requests). `row-claim claim` refuses a row whose Region shares a file with a claimed row's, naming it and the files; `row-claim check` prints the same verdict; and the gate shelves a Ready row behind it with the holder's number in the reason, offering it again by itself once that row closes or is released. Nothing is written: the holders are derived from the open rows on every tick. The exclusions are the pull-request ones: changesets, the asking row, a `blockedBy` edge in either direction, and a claimed row whose own open pull request declares `Closes #<row>`, which is counted once, by its files. A claim that cannot read the list of claimed rows is refused as INCONCLUSIVE rather than passed, and two rows both already `in-progress` do not refuse each other: the lower number proceeds.

## 0.19.0

### Minor Changes

- 316d657: New command `agent-org trace -- <row-or-pr>` (a11ign/a11ign#3494, first slice): one append-only trace store of the org's model turns and wake-ledger deliveries, keyed by row, pull request and repository, and a printout of one row's events in order with tokens, cost and wall-clock. The model-turn source is the Claude transcript (platform-first reading on the row: Claude Code's OpenTelemetry has no file exporter, needs a receiver the host does not run, and cannot reach a running standing seat). A turn is built once per API message id, because a transcript writes a message once per content block; cost is computed from a price table checked against Claude Code's own `cost_usd`, and is `null`, never 0, for a model with no price. It reads `wakes-per-row.mjs`'s parsers by import. GitHub events, waits, the `gh` call ledger and Codex reviewer turns are not in the store yet, and the report says so.

## 0.18.2

### Patch Changes

- 97477b8: A reviewer instance's ending closes EVERY herdr workspace under its label, not only a label held exactly once (a11ign/a11ign#3482; `reviewer-3460` held `w16B` and `w16N` on 2026-10-04, and the teardown said "left running" on every tick for as long as both lived). Each close is tried even after one fails, a failing close keeps the instance registered, and the warning names the count. A duplicate that holds no agent no longer stops the instance's OTHER workspace from being judged between turns, and no longer makes a live reviewer look dead under an open pull request. That duplicate is written once to the `reviewer-absences` ledger (`duplicate-agentless`), so it is seen while the pull request is still open.

## 0.18.1

### Patch Changes

- 979e4f8: A declared milestone coming true is told to the chairman once, with the sentence the project wrote for it. `messaging.milestones` in `.agent-org/project.json` names a file (absent means none) listing moments as `{ key, what, when }`, where `when` is a row closed, a pull request merged or a release tagged; the `milestones` source emits `milestone:<key>` the first time one holds and never again, and does not infer a milestone from a label or from GitHub's own milestones. The first complete read records the moments already true as seen and tells none of them. A condition that cannot be read is `cannot-ask`, never "not yet". `messaging:check` validates the file and refuses an entry with a missing `key`, `what` or `when` by name. This registers the `milestone` event kind in `event.mjs` and `core.mjs` (told once, never reminded, not silent) and admits `gh api` on `issues/<n>`, `pulls/<n>` and `releases` in the read-only allowlist (a11ign/a11ign#3414).

## 0.18.0

### Minor Changes

- 3427864: `org-health`'s seventh signal is now an OUTCOME CLOCK, `overdue`, in place of `pr-not-progressing` (a11ign/a11ign#3486, the chairman's "how do we make sure nothing happens again?"). Every open pull request has an age since it opened and every claimed row an age since its newest claim record; ONLY A MERGE OR A CLOSE STOPS IT, so a comment, a label, a hold, a draft and a push do not restart it and no state exempts an item. Past 100 minutes for a PR (3 x the 33.7 min median of 289 `a11ign/a11ign` PRs merged 2026-09-27..10-04) or 135 minutes for a claimed row (3 x the 44.5 min median of 282 rows closed 2026-10-01..10-04, from the newest claim record) the item is offered to `ceo` as one `org-health` order that names each item with its kind, the gate's own label for its state (`stallReasonOf`: red, conflicted, held-on-purpose, awaiting-author-draft ...) and its owner. The label rides on the alarm and is never a condition for raising it, which is what hid a hold whose reason had gone and an approved draft with no stamp. A refused read, or an item nothing dates, is an unknown and never young. `PR_NOT_PROGRESSING_MINUTES` (180) and `REASONS_THAT_ARE_NOT_A_STALL` are deleted, and the clock costs no `gh api` call where the signal it replaces paid one per quiet PR. `orgHealthNow` takes the claimed rows' comments as `claimedComments`; a caller that omits it clocks the PRs and says nothing about the rows.

## 0.17.1

### Patch Changes

- d31cf97: `pr-hold.mjs` takes, reads and releases a hold on a pull request of any repository the project declares: `--repo-key=<key>` (the key `project.json`'s `code` gives it) or `owner/repo#n`, absent being the first repository so every existing call is unchanged, and a repository the project does not declare is refused naming the declared ones. Every `gh` call, the marker comment and the re-arm read-back are aimed at that repository. The gate lifts a keyed pull request's resolved hold through the same module, released WITH its key, and reads a bare `#n` in a keyed item's `Waiting-for:` as that repository's (a11ign/a11ign#3479).

## 0.17.0

### Minor Changes

- 6327be6: The `gh` routing wrapper (`host/gh`) now records every call in a size-bounded ledger, `gh-calls.tsv` in the account's own config directory, so the caller that drains a GraphQL pool can be named by measurement rather than guessed. Each line carries the time, the account, the pool (`graphql` and `core` where `gh` says so, `graphql?` where it is inferred from the command family), the `rateLimit.cost` a `gh api graphql` response reported, the exit status, `argv[1] argv[2]`, the herdr workspace and the calling command line. The call itself is unchanged: same arguments, stdin, output bytes and exit status, and a ledger that cannot be written never fails it. The wrapper no longer `exec`s `gh`, so it forwards `TERM`, `INT` and `HUP` to it. `A11Y_GH_LEDGER=off` skips the ledger. `node src/gh-ledger.mjs <gh-calls.tsv> [--account <login>] [--resource graphql] [--top <n>]` ranks callers by points. Re-run `host:install` to pick the wrapper up; `host:check` reports `DIVERGED` until then.

## 0.16.0

### Minor Changes

- aa4735f: The liaison can ask `ceo` for a ruling through `chairman:ask-ceo --row=N --message=<ref>` (the question on stdin), and a question that names nothing that clears it is refused (a11ign/a11ign#3490, split from #3417). It is `prompt:session ceo --needs-decision` with two refusals in front, both before anything is queued: a `--message` ref the ledger does not hold, and a question with no `Waiting-for:` line the gate's own parser (`parseWaits`) reads as a condition on a row (`Waiting-for: unlabelled answer:ceo #3490` passes; `soon`, `manual`, a bare `#3490` and a line inside a code fence do not). The target is the constant `ceo`, with no argument that names another session; `prompt:session`'s exit 2 is reported as queued and not retried; the verb set of `chairman:correct` is unchanged. `docs/messaging.md` says what the predicate is and why.

## 0.15.3

### Patch Changes

- 94a1ffe: The work gate no longer asks a reviewer for a first verdict on a pull request that conflicts with its base (a11ign/a11ign#3476). `draftOrder` read red, then a settled green head, and never asked whether the pull request could merge, so a DIRTY one sat in the reviewer lane as a clean one does: #148 was approved 7m42s after #145 made it DIRTY, at a head the rebase had to replace. A `CONFLICTING` pull request now gets no `draft-awaiting-verdict` order; its owner's `pr-merge-conflict` order already says the rebase is owed, and once it is pushed the head is new and the review is asked once, at the head that can merge. An unread merge state (`UNKNOWN`) still asks for the review, and a verdict already given (rework owed, a convinced draft not yet ready) is still acted on: only the request for a first look is withheld.

## 0.15.2

### Patch Changes

- f24cef3: Neither arming path re-queues a pull request the merge queue ejected for `failed_checks` while its head is unchanged (a11ign/a11ign#3487; #3460 was ejected four times on 2026-10-04, about seven minutes of CI each, every pass failing the same way). `arm-pr` logs `NOT arming` with the ejection time and exits `DONE`; `auto-arm-sweep` reports `SKIPPED` with the same reason; both ask the one `ejectionVerdict` in `pr-armed-state.mjs`, which reads `queueEjectionOf`. A push to the head, a dequeue for any other reason and a PR with no queue history arm as before. A queue read that is refused arms nothing and is reported as a lookup that failed (`arm-pr` exits `CANNOT_ASK`, the sweep exits `1`), never read as "not ejected".

## 0.15.1

### Patch Changes

- 42bd79b: The trunk-red order now tells the fixer how to make its fix findable (a11ign/a11ign#3449): label what it opens `incident` and put `Incident: incident:trunk-red` on a line of its own in the body, on both the own path (the fix pull request) and the routed path (the filed row). `readFixRow` accepts an open pull request carrying that label and line, where it skipped pull requests and so reported `nobody has picked this up yet` beside an open fix PR, and returns the item's `session:` label as `holder`. The other incident and stall keys have no standing order that opens a fix and are labelled by hand.

## 0.15.0

### Minor Changes

- 1370868: A finishing order that has waited past the deferral bound goes to a free engineer where its cause allows (a11ign/a11ign#3465, follow-up of #3448). An order now declares `mayRelane: true` when any session can carry it out, and the only declaration today is `draft-convinced-not-ready` with an attributed verdict (the ready-flip the gate also performs itself); a self-signed or unattributed verdict, and every other cause, stays queued for its owner and is raised to `ceo` as before. When a declared order has been deferred for more than `ORDER_STALL_MINUTES` (15) and an engineer is free (`route`'s own test, `ineligibleReason` included), the tick prompts that engineer with the order under a line saying why, and the ledger records the recipient. It never starts a process for it: with nobody free the order stays queued and its refusal says `not re-laned: <why>`, still in the busy-seat shape so its age keeps counting. An unreadable deferral record re-lanes nothing and says so.

## 0.14.3

### Patch Changes

- 124539a: `host:install` no longer starts a timer whose window ended on purpose: a timer systemd reports `disabled` whose window record holds a `stop` row (no newer arm marker) is written like every unit, gets no `enable --now`, and is reported `SKIPPED <unit> -- its window ended (<cause>, <ticks> ticks, <at>); arm it with shadow-window.mjs --arm`. It used to enable it, so the single remedy every message names undid what `host:check` calls `EXPECTED DISABLED -- ITS WINDOW ENDED`. A timer disabled with no stop row, one re-armed after its stop, and an enabled one are enabled as before, and the `host:check` note no longer says `host:install` would restart it (a11ign/a11ign#3484).

## 0.14.2

### Patch Changes

- 4e9fd64: An order to a live instance carries only what changed. A follow-up header no longer says "your first order and its brief still stand", a spawned engineer's first order is its identity, row, worktree, branch and the one line naming `engineer.md` (it no longer repeats the three autonomy and end-of-turn paragraphs that file now says once), and the dated incident stories in order text (`blocker-cleared`, the claim-stalled nudge and fourteen other causes) moved into the comment above the function that builds each order, leaving one clause of reason in the order.
- ad2aac7: A reviewer workspace that herdr brings back after its ending is looked at again, and a pane stopped at an interactive prompt is reported (a11ign/a11ign#3458). The reviewer teardown walked the registry's keys and nothing else, and an ending deletes the key, so when herdr restarted in the same second and restored the closed workspaces of `reviewer-agent-org-35` and `-36` (2026-10-02) they sat at Codex's working-directory picker for two days. The sweep now also takes every workspace on the listing that carries an instance's label and has no registry key, asks its pull request's own repository, and ends it with the same ledger line when that is closed or merged; an open or unreadable state, a working pane, `reviewer-1` and `reviewer-2`, and a label held by two workspaces are left. A new `org-health` signal, `pane-stopped-at-a-prompt`, offers `ceo` any pane that is not working and has shown Codex's picker or a trust prompt for over fifteen minutes, naming the session, the pane and how long; the first sighting is kept in `pane-prompts` beside the ledger because herdr stamps no time on a screen.

## 0.14.1

### Patch Changes

- 03704ef: A SENT `incident:` or `stall:` message now ends with `Impact:` and **`Being done:`** (it was `Doing:`): the newest comment an org account left on the open row whose body carries `Incident: <key>` (label `incident`), quoted with its age, or `nobody has picked this up yet` when no such row is open, or `I could not read it` when the read failed (the event is still sent). A CLEARED message gains `Lasted: at least <span> (counted from the message that told you)`, read from the ledger through the new `readEpisodeStart(key)` reader, and `not known` when it cannot be read. `readFixRow` changes shape (a row and its newest org comment, not a row and its holder) and now makes up to two `gh api` calls; `watch.mjs`'s read-only allowlist admits `issues/<n>/comments`. The hold-down, the key and `firstSeenAt` are unchanged (a11ign/a11ign#3419).

## 0.14.0

### Minor Changes

- a94d56a: The liaison can record what the chairman said on a row and fix what he says is wrong, through two commands and nothing else (a11ign/a11ign#3417). `chairman:record --row=N --message=<ref>` (his words on stdin) writes one row comment, quoted with its HTML comment markers escaped and opening `Recorded by liaison from the chairman's message <ref>; not written by the chairman`: it never carries the listener's `Chairman answered via Telegram` line, which only the listener may write. `chairman:correct --row=N --message=<ref> --as=withdraw|reroute|re-ask` is a closed set: `withdraw --reason=stale|wrongly-labelled|already-done` removes `needs:chairman` with a comment and writes a `withdraw` ledger line; `reroute` sets `answer:product-manager` and no other label; `re-ask` writes a new brief, refused unless the watcher would send an alert for it. Every command refuses a `--message` ref that is not an accepted inbound line in the ledger, and (but for a `re-ask`'s brief) words that are not the ones the ledger hashed, so nothing is written for a message the chairman did not send; a failure between two steps is resumed by the next call and not repeated. An agent with a shell can still write any comment with `gh`: this makes a recorded answer detectable against the chairman's chat, not impossible.

## 0.13.0

### Minor Changes

- 02ded8f: A standing lead (`ceo`, `product-manager`, `orchestrator`) is no longer `/clear`ed before every order: when its previous order landed 30 minutes ago or less and its window reads at or under 100k cache-read tokens (50% of 200k) it keeps the window and is typed the follow-up shape; recent and over that it is `/compact`ed; older, or whenever the previous order's time or the transcript cannot be read, it is cleared and typed the whole first-contact order as before. Both numbers are unmeasured starting constants (`KEEP_WITHIN_MS`, `KEEP_FILL_TOKENS`, `wake.mjs`). `deliver` and `clearThenPrompt` take the one decision (`prepareContext`), the time of each landed order is kept beside the ledger (`last-order/`), and a kept lead's follow-up says what its window holds from earlier turns is a reading at a moment. The batched-wake header and `prompt:session`'s output and queued-order notice say what THIS delivery did (kept, compacted or cleared) instead of the sentence that was true only of a clear. Reviewers, spawned workers and persistent seats are unchanged (a11ign/a11ign#3440).

## 0.12.0

### Minor Changes

- 97222d5: The chairman's request message now carries buttons (a11ign/a11ign#3423). The Telegram provider declares `buttons: true` and draws `actions` as `reply_markup.inline_keyboard`, and `messaging:watch` hands each `needs:chairman` request its options (or Approve), Explain more and Later; the answers path read `callback_data` and the brief offered options, but nothing had ever drawn a button, so the chairman could only type. A button's `callback_data` is a closed vocabulary (`ans:<option id>`, or `act:` plus `approve`, `done`, `stuck`, `later`, `explain`, `forme`): anything else is dropped with a hash and never forwarded. A press resolves the request (an option, `approve`, `done`), snoozes its reminders for 24 hours (`later`; the label stays), or queues one order for the `liaison` (`explain`, `stuck`); a press on an answered message is told so and its keyboard is removed. Events gain an optional `actions` list that the core hands to a provider that declares `buttons`, and never to a cleared notice. `converse.mjs` queues for the `liaison` as well as `ceo`, through the same single call.

## 0.11.1

### Patch Changes

- 4fe9e8f: `chairman:reply` now hands `createGhReaders` the files `{{fleet.workers-up}}`, `{{fleet.workers-down}}` and `{{gate.last-tick.age}}` read: the two `fleet-watch` files under the project's `runs/`, and the work-tick completion record beside the wake ledger (as `messaging:watch` names them). The wake ledger's directory is resolved when asked, so a host that cannot name it costs `{{gate.*}}` alone, with a diagnostic on stderr, and the command still loads outside a configured host (a11ign/a11ign#3446).

## 0.11.0

### Minor Changes

- bdf181c: The host runs ONE agent-org version, the newest release tag (a11ign/a11ign#3443). `update-tool` fetches tags by name and checks out the newest `vX.Y.Z` (numeric order; a pre-release and a name such as `latest` are ignored) instead of `origin/main`, prints `agent-org vX.Y.Z (<sha>)`, and with no matching tag refuses and leaves the checkout where it is, with no fallback to `main`. `host.json`'s new `toolVersion` is `"latest"` (the default) or one `"vX.Y.Z"`, which pins the host there: pinning the previous tag is the whole of a rollback, and any other value is refused by name. A move restarts the long-running units (`systemctl --user try-restart` of the chairman listener) so no process keeps the old modules, `chairman-listen` and `chairman-watch` render `node <tool>/src/messaging/*.mjs` in tool form, and `work-tick` prints `agent-org vX.Y.Z` as the first line of each tick (`liveToolVersion` is the reader a report can call).

## 0.10.0

### Minor Changes

- 433b9c2: A finished draft no longer waits behind a busy session, and a wait is no longer silent (a11ign/a11ign#3448). **The ready-flip**: a `convinced` draft whose verify stamp is RED (typically "no worktree is at this head", because its author works on another host) is marked ready by the gate with no session woken when every REQUIRED check is settled green at its head; the stamp stays the rule when the required list could not be read, when a required check is red, running or absent from the head, and for `pr:open` without `--draft`. The tick now reads the required-check list when a green draft is open as well as when anything is red (`requiredWhenRed` is `requiredWhenNeeded`). **A deferred order is a stall**: the busy-seat deferral limit is 15 minutes (was 60), and an order deferred that long, or a standing seat's queue whose oldest order is that old, is raised to `ceo` as the `order-deferred-too-long` org-health signal (one constant, `ORDER_STALL_MINUTES`, with its measurement beside it). **The GraphQL pool**: the off-board read now asks for `viewer { login }` and `rateLimit` (never charged), and an account's pool below 20% is raised as the `api-pool-low` signal naming the account, the pool and the reset.

## 0.9.1

### Patch Changes

- cb8825d: A release of a declared package is told to the chairman in one line (package, version and the first sentence of its release notes, with the release page last), where before nothing read releases and three in 75 minutes went unheard. The watcher reads each code repository `project.json` declares; the first read of a repository records its existing releases as seen and tells none of them, and a draft or a pre-release is not told. A release with empty notes says no summary was written. This registers the `release` event kind in `event.mjs` and `core.mjs` (told once, never reminded, not silent) and admits `gh api repos/<owner>/<name>/releases` in the read-only allowlist.

## 0.9.0

### Minor Changes

- 1c7f588: The chairman's chat messages are now queued for `liaison` and for no other session (`RECIPIENT`; the scan over `src/messaging/` still finds one caller and one label, and `ceo` is named nowhere in `converse.mjs`). The chairman is told `Got it, looking.` BEFORE the queue is written, in the same words each time and with no model in it; a refused queue, an absent seat or an entry not found in the queue file is told in words (`I could not reach the liaison: <the queue's refusal, verbatim>. Nothing has been done with your message.`), with no fallback to `ceo`. The handoff id stays in the ledger and no longer reaches the chat, and the ledger's inbound line gains `ackAt`. `provenanceText` no longer tells its reader not to answer with `prompt:session`: that is the liaison's brief (a11ign/a11ign#3416). Not to be merged-and-deployed on a host without the liaison seat running (#3415, E2).

## 0.8.5

### Patch Changes

- 8460e7c: `chairman:reply`'s closed vocabulary gains four checked facts for the liaison: `{{fleet.workers-up}}` and `{{fleet.workers-down}}` (worker NAMES only, from the two files `fleet-watch` writes, refused when either is more than 130 minutes old or the roster is empty), `{{gate.last-tick.age}}` (the tick's completion record) and `{{release:OWNER/REPO.latest}}` (the newest published release). Each is stamped by the send's `as of`, a failed read refuses the send and names which, and `PLACEHOLDER_NAMES` exports the list so the liaison's brief can be tested against it. `createGhReaders` takes the file paths from its host; `chairman:reply` does not pass them yet, so the fleet and gate placeholders refuse there until it does (a11ign/a11ign#3420).

## 0.8.4

### Patch Changes

- 2e3d335: The chairman's inbound classifier no longer forwards a credential typed in plain words. `My password is: <value>` was forwarded, written to the handoff queue and reply-quoted in the acknowledgement, because the one key-then-value pattern needed whitespace straight after `is` and the colon ended it; `pw: X`, `here's my password X`, `my password X` and a bare pasted token passed the same way. A credential word (`password`, `passwd`, `passphrase`, `pw`, `pwd`, `secret`, `api key`, `private key`, `credentials`, and the weaker `pass`, `pin`, `token`, `login`) with a value beside it after `is`, `was`, `are`, `:`, `=`, `-`, `->` or whitespace, and the value-first form (`<value> is my password`), are now dropped; so is `ASIA` (temporary AWS) beside the shapes the ledger's redactor already held. A git object name (40 or 64 hex digits) and a lowercase hyphenated slug (a branch name) are no longer dropped by the 32-character catch-all, which took both. A new `withhold` verdict covers one 16+ character token that mixes three of lower, upper, digit and symbol: it is handled as a drop (deleted from the chat, no hash in its ledger line), the chairman is told "That looks like a credential, so I haven't passed it on; send it again with 'not a secret' if it isn't", and a resend containing `not a secret` passes this tier only, never a definite shape. A drop or a withhold is sent without `replyTo` (it already was; a test now pins it), so the chat does not render the message above the reply.

## 0.8.3

### Patch Changes

- 9d12c24: A request alert reaches the chairman as a brief and not as a ticket with a header: the message opens with `What is happening:` and carries `Ask`, `Only you because`, `Checked`, `How long` and `Unblocks`, the row's number and title appear nowhere in it, and the link is its last line. A brief that offers options (a `chairman-options` block, well-formed or not) must also carry `Recommend` and `Trade-off`; one that offers none must carry `Not the chairman's Claude session because`. A brief missing a required line is refused as before (`alert not sent:`, naming each missing label, logged once). The ledger's `text` field now holds the message as sent, link included (a11ign/a11ign#3412).

## 0.8.2

### Patch Changes

- 50ab14b: `createReaders` gains `readFixRow(key)`, so the `Doing` line of a SENT incident or stall can name the open row that holds the fix instead of reading `not known`. A fix row says which incident it fixes by a label named for the event key (`incident:trunk-red`, `stall:no-merge`), and the holder is its `session:<name>` label. The reader returns `null` only when GitHub answered and no open row carries the label, and throws when it could not be asked (a11ign/a11ign#3439, follows #3424).

## 0.8.1

### Patch Changes

- bf64d78: A SENT `incident:` or `stall:` event now carries two more lines after what started: **Impact** (a fixed table keyed by the event's own key: `Nothing can merge.`, `No worker can be woken.`, `Captures are paused.` and so on, `not known` for a key with no entry) and **Doing** (read once through the optional `readFixRow(key)` reader: the open row and its holder, `no row is open for this yet` only when the reader says `null`, and `not known` when the reader is not wired, throws or returns a non-row). The "cleared" text, the event's key, `firstSeenAt` and the core's hold-down and dedupe are unchanged, and a failed fix-row read never withholds the event. `readFixRow` is not wired in `readers.mjs` yet, so Doing reads `not known` until it is (a11ign/a11ign#3424).

## 0.8.0

### Minor Changes

- d055e5c: `messaging:measure` reads how fast the org acknowledges and answers the chairman from the delivery ledger, for a window (`--window=<n>h`, default 24h): per message from the chairman, seconds to acknowledge and seconds to the first reply that names it (or `unanswered`), and asks sent, answered by the chairman, withdrawn (cleared with no answer before it) and refused by the brief rule. It writes nothing and judges nothing; a window with no lines prints `no messages in the window`, never a zero rate. `chairman:reply --to <messageRef>` (the flag was `--reply-to`) now refuses a ref no inbound ledger line holds, so a reply's `replyTo` always names a message that exists; without it `replyTo` is still `null`, and such a reply answers no message in the reading.

## 0.7.9

### Patch Changes

- a8d857e: A claim that names no branch and no worktree (a host act, a fleet or lab reading, a hand-claim) now writes its own claim record, `Claimed-nothing: <reason>` under the marker, instead of nothing. The stall check used to skip such a claim with `claim-stall: #N carries session:S but no claim record names when or where -- not evaluated` on every tick, so an abandoned one could not be told from a live one; it now reads the record's own time and the claimant's comments like any claim, and the nudge applies. A claim with no git object is never released by the stall check: a stalled one stays `nudged`, and the blockedBy and gone-holder releases ("holds nothing built") leave it held. A release is still spelled `released by` with no field, so the two never share a spelling, and releasing a nothing-claim posts the release record so a later claim that wrote nothing does not inherit the old one's time (a11ign/a11ign#3407).
- 31a5608: The daily summary is opt-in and an absent `messaging.summary` means off (chairman, 2026-10-04: "the chairman does not want a daily message"; a11ign/a11ign#3410). It had defaulted to 08:00 London, so a host that never declared one sent `summary:2026-10-03` and `summary:2026-10-04`. `parseMessagingConfig` now returns `summary: null` for an absent key and `runWatch` then constructs no summary source, so nothing is read for it and nothing is sent; a present key (`summary: {}` included, which takes `DEFAULT_SUMMARY`'s fields) works as before, and a malformed one is still refused. `messaging:check` says `no daily summary` rather than a time. `DEFAULT_SUMMARY` is now the field defaults of a declared summary and no longer a default for an absent one.

## 0.7.8

### Patch Changes

- 7105923: The isolation gate's copy skips an `@a11ign/*` dependency that has no sibling directory when it is spelled as a caret or tilde range (`^0.1.0`, `~0.1.0`), because that is how a package consumes one published from another repository and npm fetches it from the registry; a sibling that exists is still packed, and any other spelling with no sibling still fails. This matches the original, which `agent-org-wiring.test.ts` compares (a11ign/a11ign#3403, move 6 of #69).

## 0.7.7

### Patch Changes

- 801ec25: A row labelled `needs:chairman` whose newest chairman-side event (a comment by the chairman's own login, or an answer comment opening with the messaging provenance line) is newer than its newest `labeled` event now orders `ceo` (`chairman-answered`) to take the label off or re-ask, keyed on the row and the event's time so it fires once per new event. Two REST calls per labelled row and none when nothing carries the label; a row whose timeline could not be read is reported on stderr, never counted as unanswered (a11ign/a11ign#3390).

## 0.7.6

### Patch Changes

- 279a54c: The call-count signal leaves out a claimed row that declares a wait (`needs:chairman`, `answer:<session>`, a `blockedBy` edge, a future `Not-before:`, `parked`, `blocked`, `hold:*`), and counts a row whose wait has been lifted from the lifting rather than from the claim, so a standing seat's work elsewhere during the wait is not charged to the row. The lifting is read once, from the row's events, for a row already over the threshold, and a refused read keeps the whole window and says so on stderr (a11ign/a11ign#3384).

## 0.7.5

### Patch Changes

- 61af713: A keyed repository's dependency change no longer costs a reviewer. When the clone's `node_modules` lacks a package the pull request's `package.json` declares, the tick installs into the REVIEW TREE (`pnpm install --frozen-lockfile --ignore-scripts` when the tree has a lockfile, `--no-lockfile` when it has none) instead of refusing; the shared clone is never written. When that install fails the refusal names the first line of pnpm's failure and a hand remedy that works over a clone that already has a `node_modules`: `rm -rf <clone>/node_modules && cp -a <tree>/node_modules <clone>/node_modules`. The old `mv <tree>/node_modules <clone>/node_modules` moved the tree's directory INTO an existing one (`node_modules/node_modules`) and left every package missing.

## 0.7.4

### Patch Changes

- 8f1813f: A `sent` ledger line records `silent`, the flag the provider says it APPLIED (a boolean, or `null` when the provider returned none), so "was the summary silent" is answerable from `ledger.jsonl` and no longer only from a reading of the code path (a11ign/a11ign#3385, found closing #2905). It is the applied flag and not the requested one: a provider that drops `silent` records `false`. Lines already written carry no key and stay so.

## 0.7.3

### Patch Changes

- 00c26a8: The work gate lifts a pull request's `hold:*` itself when every `Waiting-for:` it declares is `merged` or `closed` and true, through `pr-hold.mjs --release` (which re-arms a pull request that carried `rearm-on-release`), instead of ordering a possibly busy session to remove one label. A hold on a row, a label or unreadable condition, `manual`, an `answer:*` and `blocked` stay with a session, and a release that fails falls back to the old order (a11ign/a11ign#3364).

## 0.7.2

### Patch Changes

- 0b02579: `src/merge-guard/merge-ref-staleness-rule.mjs` is deleted, with its test: `fetchMergeRefBehindBy` ran `git fetch origin pull/N/merge`, `rev-parse` and `rev-list` with no `cwd`, so a caller on the tick would have read the tool's own checkout instead of the project's, and nothing called it. `mergeRefIsStale` and `mergeRefStalenessReason` had no caller either (`git grep` at `origin/main` found only the module's own test), so they go too rather than wait for one. (a11ign/a11ign#3367)
- 95e907f: `pr:open create ...` and `pr:edit edit ...` no longer reach `gh` as `gh pr create create` (a11ign/a11ign#3357). The command table already supplies the mode (`FIXED_ARGS`), and the program's own usage text spells it, so an author following the usage text lost a turn to a failure that said "nothing was created". `planInvocation` now drops a leading repeat of the table's fixed arguments, so `pr:open --title ...` and `pr:open create --title ...` are the same command; a `create` later in the arguments (a title) is left alone.

## 0.7.1

### Patch Changes

- e29309d: The gate compares a row with the whole of a pull request of more than 100 files instead of dropping it: `gh pr list --json files` returns the first 100 and `comparablePrFiles` refuses a short list, so a row overlapping the 146-file version PR was offered every tick and refused at the spawn (30 ticks, 2026-10-03). `readPrs` now pages a truncated PR's files through REST, as the claim does, caches the list by PR number and head sha in the state directory (`truncated-pr-files.json`, newest 20), and, when paging fails, leaves the PR out of the comparison as before and says so on stderr.

## 0.7.0

### Minor Changes

- d11317e: A pull request is marked ready only on a green verify stamp for its head (a11ign/a11ign#3215). `pr:open` refuses a create WITHOUT `--draft` when the project's `verify --check` is not green for this head and this body, naming the reasons and the command that makes it green; a draft opens on a passing body alone. The gate's `gh pr ready` after a `convinced` verdict is withheld on the same reading, and the author (not `product-manager`) is told once per patch. The stamp is read through the project's own script, never re-run: a project declares verify by having a `verify` script in `package.json`, and answers `--check [--draft-body=<file>]` with exit 0 or 1 and `  - <reason>` lines. **A project with no `verify` script is not refused**, and `pr:open` says `no verify declared for <name>`. `main` takes the reading as a `verifyStamp` dependency wired in the entry block, so a caller of `main` is unchanged.

## 0.6.1

### Patch Changes

- 113e15e: A refused chairman alert is logged as `alert not sent: …`, no longer under the `chairman-options:` prefix: `messaging:watch` prefixed every request problem with it, so the refusal added in #122 was filed under the name of the malformed options block and a grep for options problems found refusals too. A request problem now names itself where it is made (`requestEvent`), and the watcher adds nothing. A malformed options block is still logged as `chairman-options: …`, and the ledger's note carries the same text.

## 0.6.0

### Minor Changes

- 422f9a2: A `needs:chairman` alert states the act, or is not sent (a11ign/a11ign#3335). The alert is the row title plus three lines read from the newest org brief on the row (`brief for the chairman` from an OWNER, MEMBER or COLLABORATOR): `Ask:` (the one-line act), `Only you because:` (why no session can do it) and `Checked:` (what was read just before the label went on, and when, that shows the act is not already done). A row with the label and no such brief, or a brief missing any of the three, sends nothing; the reason names the missing lines and goes through the same note channel as a malformed `chairman-options` block (written to the ledger once per distinct reason, and logged). The row stays labelled, so a refusal is never read as the label going and nothing "Cleared" is sent for it. **A project that pins this tag must have its sessions write the three lines in the brief**, or its chairman alerts stop; the first line of the brief is no longer quoted, since `Ask:` replaces it. `Checked:` is a claim the source cannot re-read. The `chairman-options` block is unchanged.

## 0.5.0

### Minor Changes

- de971e0: `row-file --board=<n> --lane=<owner> [--session=<name>]` boards a row that already exists (a11ign/a11ign#3330, for #3328's sweep of `regression` rows filed under `github.token`, which cannot resolve Project 1). An OPEN row on no board gets the Project item, Status Ready, then `ready` and `lane:<owner>` ADDED beside the labels it carries, and the read-back confirms all three. A row already on the board in any Status is left alone (exit 0, says so); a closed row, a claimed row, a body `--promote` would refuse, an unreadable board status and an unknown lane each change nothing and exit 1. `--board=` takes no flag but `--lane=` and `--session=`, and a malformed value never falls through to filing. `boardAndVerify` gained `session: null` (skip the Filed-by read-back for a row somebody else filed) and `lead` (its refusals no longer say "FILED as #n" of a row that already existed).

## 0.4.2

### Patch Changes

- e3da32f: The whole-suite resolver follows a script's delegation through the project's pnpm passthrough, `node scripts/pnpm.mjs run <script>`, as well as `pnpm run <script>` (a11ign/a11ign#3151). It matched only the second, so a project whose `test` script chains through the passthrough (to run on a box with `corepack pnpm` and no `pnpm` on PATH) resolved `test` to no `*.test.ts` glob and refused every whole-suite acceptance. The passthrough is recognised by its file name, `pnpm.mjs`; a runner of any other name is not followed.

## 0.4.1

### Patch Changes

- 814c4a9: The reviewers' verdict door resolves and is kept current (a11ign/a11ign#3316, found on #3311). Orders now print `$HOME/reviewer/bin/pr-review-verdict`, the path `install-reviewer-bin.sh` writes to, because `~/reviewer/bin` is on no PATH and the bare name was `command not found` for a reviewer that had finished its review. `host:check` reads the installed door against the shipped one and reports it `DRIFTED` or `NOT INSTALLED` (a clean report says `CURRENT`), and `host:install` runs the installer, which keeps the previous copy as `.bak-<stamp>` and reads the install back byte for byte.

## 0.4.0

### Minor Changes

- f25625f: `MUTATION: MISSING` is a printed line and no longer fails (a11ign/a11ign#3282, decided on #3213). `mutationRecordReport` returns `ok: true` for a diff that changes a test with no `Mutation:` record, so CI's acceptance job and `pr:open` print the omission and go on; a DUPLICATE `Mutation:` header still fails, being a body the parser cannot read as one record. The project posts the survivors of a machine-chosen mutant set as a pull request comment instead.

## 0.3.1

### Patch Changes

- d0a77c2: A keyed repository's first review's refusals each name something that works. When the clone has no `package.json` (the repository's first pull request adds it), the missing-dependency refusal no longer names `pnpm install` there, which answers `ERR_PNPM_NO_PKG_MANIFEST`: it names the install in the review tree and the move of its `node_modules` into the clone, and a clone with a manifest reads as before. A keyed reviewer herdr refuses with `blocked during startup` whose clone has no `trust_level = "trusted"` entry in the reviewer's codex config now says so, naming the file and the `[projects."<clone>"]` entry to add; any other refusal keeps its text.

## 0.3.0

### Minor Changes

- c3d33b3: A lane marked `reviewOnly` in the project's lanes file protects its owner's REVIEW, not authorship (a11ign/a11ign#3254, #1756 Ruling item 7). `row-file` derives no `lane:<owner>` label from such a lane, so a path-only pipeline row is filed `lane:any` and an engineer can claim it; a Region that also touches another lane keeps that lane's label, and `lane:<owner>` for a genuine decision is still set by hand. And the owner's own login (`ROLE_LOGIN`, `ceo` is `a11ign-ai-leads`) may no longer author or arm a pull request touching the lane: `arm-pr` exits `REFUSED` without arming, `auto-arm-sweep` skips it so it cannot undo that one job later, and `pr-open create` refuses before anything is sent. There is no override and no `Lane-exception:` form. A lane without the field behaves exactly as before.

## 0.2.5

### Patch Changes

- d398f12: The tick's `N order(s) had nowhere to go` summary no longer counts a Ready row that is only waiting for a free engineer seat (a11ign/a11ign#3266). A `ready-row-unclaimed` offer refused because every seat in the roster is `working` or holds its one row (#2407), with or without the `MAX_SPAWNS_PER_TICK` tail, is written `DEFERRED ... (waiting <m> min; retried next tick)` and does not make the tick exit 1, as a seat mid-turn already was (#3029). Past `CAPACITY_WAIT_LIMIT_MS` (30 minutes, sized from the 67 capacity waits of 2026-10-01 to 2026-10-03 that ended in a claim: longest 13) it is `UNDELIVERED` with its age. A roster with an idle, drained, B2-skipped, `unknown`, `absent` or `blocked` seat, or a `; no spawn:` fault, is still `UNDELIVERED`, and `org-retro`'s idle-minutes figure counts both forms.

## 0.2.4

### Patch Changes

- 099e59a: `pr:open` and `pr:edit` now run every report CI's acceptance job runs over a body (a11ign/a11ign#3209). `checkBody` composed two (Acceptance, Closes) while the CI entry composed four, so a body with no `Mutation:` record, or a `## Measured` section with no command and output, passed `pr:open` and went red in CI (8 of 9 sampled acceptance failures were `MUTATION: MISSING`). The four are now one exported list, `CI_BODY_REPORTS`, run by `runCiBodyReports` from both the CLI entry and `checkBody`, so a fifth report reaches `pr:open` with no second edit. The diff `mutationRecordReport` needs is read from the local tree with `ACMR` and `--no-renames`, as CI reads it; one that cannot be read is `UNCHECKED` and not a refusal. The acceptance report's whole-suite NOTE now prints from `pr:open` too, because it is part of what CI prints.

## 0.2.3

### Patch Changes

- d599a63: The tick's review tree links each package under the name its `package.json` declares, not its directory's: `@a11ign/x` lands in `node_modules/@a11ign/x` and an unscoped package such as `a11ign` directly in `node_modules/`, so a reviewer's Acceptance can import a renamed package. An entry with no readable manifest is skipped, the unscoped link is the tree's own and never the checkout's, and a link whose package was removed or renamed is removed.

## 0.2.2

### Patch Changes

- ffc165d: A refusal posted for a failing check no longer dead-ends the pull request once the check is green at an equal patch (a11ign/a11ign#3199, from #3154). A verdict is valid for a patch on a base, and the patch id cannot see a defect in the base: when a `CHANGES_REQUESTED` was posted at a commit with a failing check run and the head has none, the reviewer door (`pr-review-verdict`) posts a newer review of either state, and the gate stops reading the refusal as the pull request's verdict, so the reviewer seat is asked for a fresh look instead of the author being told the rework is theirs. One decider, `refusalLifted`, reads check-run conclusions (never the review's prose) for both; an approval, an all-green refused commit, a failing head and an unreadable check all stay refused. The extra reads happen only on the equal-patch refusal path, one check-runs read per commit compared.

## 0.2.1

### Patch Changes

- e8ca25c: A merge to `main` that carries a changeset is tagged and released with no version pull request: `release.yml` builds a release commit on top of the merge (the last tag's version and changelog, the changesets that tag already consumed removed, `changeset version` over the rest) and pushes it as the tag. `main`'s own `package.json` version and `CHANGELOG.md` lag the last tag, and a project pins the tag's tree.

## 0.2.0

### Minor Changes

- 6123fab: `agent-org dora` measures the four DORA metrics (deployment frequency, lead time for changes, change failure rate, time to restore) for each repository the project declares, from the npm registry or a repository's GitHub Releases, its merged pull requests, its `regression` rows and git ancestry, and never from the org's own state. The daily retrospective carries the block and trends each number against the previous reading. A source that cannot be read is `unknown`, a metric with nothing to measure is `undefined`, and neither is ever 0. `.agent-org/project.json` gains an optional `dora` list (`repo`, `release: { kind: "npm", package } | { kind: "tag" }`, `releasablePaths`).

### Patch Changes

- 071fb5c: `agent-org dora` reads a declared repository with no release yet as `no release yet`, not `unknown`: an npm package the registry answers 404 for (never published, told from a network error), a repository with no release and no merged pull request, and a repository whose issues are disabled (no `regression` rows can exist) are answers rather than refusals, while a reader that throws is still `unknown`. The reading also says which npm package it reads: one per repository, so a release of another package in the same repository is not a deployment.
- a1a9070: The work gate tells a pull request's owner when a required check has been running for more than an hour on a non-draft pull request: it used to be classified `progressing` for as long as it ran, and a check that hangs never stops, so a pull request held for review sat four hours with nobody told. The new stall reason `hung-check` is read from the `startedAt` the gate already has (no new API call, no timer), is keyed on that start so a re-run that hangs again is a new order, and is filed under `pr-checks-failing`.
- cf0a47a: A keyed review checkout is refused, not handed over, when the repository's clone lacks a package the pull request's `package.json` declares: the reviewer used to start on a tree that could not run its tests and die on `ERR_MODULE_NOT_FOUND`. The refusal names the missing packages and the `pnpm install --no-lockfile` that supplies them. `package.json` now declares the three packages the tests need (`tsx`, `yaml`, `typescript`) as `devDependencies`.
- 52017dc: `pr:open` run from another repository's worktree without `--repo` now says so on its Region refusal: it read the tree as the first repository's and refused the row's own paths in words that never named the flag, and the remedy it did print (`Outside-Region:` lines) led a session to write false statements into the PR body. The refusal names `--repo <repo>` when `origin` is a code repository the project declares. A Region path written with a trailing parenthetical (`agent-org:src/x.test.ts (new)`) is now read as the path, as `#3134` was filed.
- f852707: `messaging:watch` can now send: the Telegram provider is registered in its default `providers`, built from the token file and the chairman file the `messaging` key names. It was written and never registered, so every run exited 1 with "no implementation of it yet" and the `chairman-watch` unit never sent the chairman anything; every test injected its own provider, so none could see it. A token file at the wrong mode, or a checkout never paired, now ends the run with a line naming that file and exit 1, with no stack trace and no secret. `main` takes an injectable `fetch`, and a provider factory is called with `(config, { fetch, log })`.
- 681637d: The release workflow's version pull request step now fails when `gh pr create` fails. It piped `gh pr create` into `tee` under the runner's default `bash -e`, which has no `pipefail`, so the pipeline took `tee`'s status and a pull request that could not be opened (`GitHub Actions is not permitted to create or approve pull requests`) left the job `success` on four runs. The URL is captured first and then printed. `release-safety.test.ts` ran the steps under `bash -eo pipefail`, stricter than the platform, and so could not see it: it now runs them under `bash -e` and asserts the shell is not `pipefail`.
- 3db20b5: Every remedy, order and usage line the tool prints says `pnpm run ...` where it said `npm run ...` (and `pnpm exec` where it said `npx`), with the `--` dropped because pnpm hands a literal `--` to the script. `host:check` now reports a `pnpm` that is not on the PATH, or whose version differs from the project's `packageManager`, as a finding that `host:install` does not fix. An acceptance written `pnpm test` or `pnpm run test:all` is recognised as the whole-suite form, as `npm`'s spelling always was, and a release-gate record written by `pnpm run` (whose script banner carries the working directory) is read as the stage it names.
- 256e423: A Telegram send whose `fetch` rejects (no response at all) is now a `TelegramSendError` like every other failed send, so it is logged, and on part 2 or later of a split message it says how many parts WERE delivered; it used to pass through unannotated and unlogged, and the core's whole-message retry then sent the chairman a duplicate with no stated cause. Every request now has a 30-second deadline (`deadline`, injectable like `sleep`), after which it is abandoned and reported as a failure rather than holding the send until the process is killed.
- 0746122: The `row-branch-unshipped` order no longer tells `product-manager` to "open its pull request" or "delete the branch" for a row whose branch already carries an OPEN pull request (the second closes it). It names the PR and the `claim --adopt=<previous holder>` route that finishes it, read off the open-PR list the tick already holds, so no API pool is spent. A branch with no open PR gets the order it always did. `claim`'s own refusal of a row whose branch is on `origin` (#2014) is unchanged.

## 0.1.0

### Minor Changes

- First release: agent-org installs as a git dependency (`github:a11ign/agent-org#semver:^0.1.0`) and serves the repository it is run in, with a `bin`, a command table and no registry.
