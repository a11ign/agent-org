# Every place the board hands work to a person (A11-462)

Only the escalation list reaches a person (`src/ticket-mode/escalation.ts`, A11-257): `outward`, `access`, `discard`, `frozen`, `legal`, `reserved`, `contradicts`. This page lists every path in the code that parks work for a person, what triggers it, and whether it is an item of the list. A path that is **not** on the list needs an automatic fallback: a retry, a fresh agent, a check the board runs, or the planner deciding. Where a path is on the list, nothing changes.

Audited at `8eaf37363` (main). Lines are the site of the hand-off and can move by a few lines; search the named function when they do. Paths are under `src/ticket-mode/` unless they start with `src/` or `plugins/`.

Columns: **Item** is the list item the path maps to, or `none`. **Fallback** is what exists today. **Gap** names what is missing, and `F<n>` is a follow-up in the last section.

## How a path reaches a person

1. A `needs-human` outcome, written by an agent (`pool-outcome.ts:56` → `pool-settle.ts:124`) or by the board (`end(ctx, entry, { kind: "needs-human" … })`). The run is parked and its card reads Needs you.
2. A `handedBack` note on a finished run (`queue/queue-pull-heads.ts`, `queue/queue-rereview.ts`), which `board-view/pull-status-and-notes.ts:289` reads as Needs you.
3. A `mergeNote` or `reviewerRefused` note (`board-view/pull-status-and-notes.ts:254-256`).
4. A `session` wait (`session-asks.ts:36`), answered at `GET /api/session-asks`.
5. A Failed run that offers Retry (`board-view/pull-status-and-notes.ts:496-512`).
6. An After-merge check whose runner is `person` (`after-merge/dispatch.ts:15`).
7. A `needs:chairman` label or order from the work gate (`src/work-gate/`).
8. A refusal that stops the run until a person acts (`queue/queue-retry-refusal.ts`, `queue/queue-respond-refusal.ts`).

## A. An agent's own stop

| Path | Trigger | Item | Fallback | Gap |
|---|---|---|---|---|
| `pool-settle.ts:124` | A worker or planner wrote `needs-human` | its own `escalation` id | Stop hook refuses an outcome with no valid id twice (`hook.ts:729-737`); `answerBeforeParking` (`pool-auto-answer.ts:86`) answers first | on the list |
| `hook.ts:736`, `hook.ts:745` | Off-list `needs-human` or `QUESTION.md` let through after two refusals (`MAX_STOP_REFUSALS`) | none (the card says "Off the escalation list:") | two refusals tell the agent to decide it itself | by design: this is the count that shows a defect |
| `pool-auto-answer.ts:97`, `:103` | The answerer gave no answer, or herdr refused the message | the worker's id | the answerer is the fallback | on the list or last resort |
| `pool-board-runs.ts:35` | A grill run (a person's own choice) asked a question | none | none | by design: the Grill is a person's |
| `pool-outcome.ts:52` | Outcome file invalid (`unreadable`) | none | hook refuses twice; the file is re-read every pass (`pool-watch.ts:338`) | none |
| `pool-outcome.ts:54` | A ticket run wrote `published` or `drafted` | none | the refusal and the kinds this run can end on are sent back to the live worker once; a second refusal parks (A11-489) | fixed (A11-489) |
| `pool-settle.ts:107`, `:125` | `reviewed` outside a review run, `planned` outside a planning run | none | the refusal and the kinds this run can end on are sent back to the live worker once; a second refusal parks (A11-489) | fixed (A11-489) |
| `pool-settle.ts:264` (`doneRefusal`, `:402`) | `done` on a planning run, a plan step with steps left, or a ticket with open sub-issues | none | the refusal and the kinds this run can end on are sent back to the live worker once; a second refusal parks (A11-489) | fixed (A11-489) |
| `pool-settle.ts:361` | `done` in a review round with every pull request closed unmerged | `discard` (closed work) | one open pull request ends the round `reviewed` instead (`:362`) | on the list |
| `pool-settle.ts:379`, `:395` | A planning or review run proposed an edit; the tracker has no such ticket | none | the refusal and the kinds this run can end on are sent back to the live worker once; a second refusal parks (A11-489) | fixed (A11-489) |
| `pool-resume.ts:365` | Idle at a prompt after the board's resume prompt | none | one resume prompt (`:351`), reseat on a lost environment (`pool-reseat.ts:65`); one fresh agent on the same branch with the run's own brief, once; the second time it parks (A11-490) | fixed (A11-490) |
| `pool-wait-pulls.ts:153` | A changes-requested review stood for an hour with the worker idle | none | the worker is told first (`:147`); one fresh agent on the same branch with the run's own brief, once; the second time it parks (A11-490), its brief naming the review | fixed (A11-490) |
| `pool-start.ts:722` | A stacked review round could not merge its blocker branch (not a conflict) | none | a conflict becomes a round (`:399`); the round starts anyway, once, its feedback naming the failed merge and the command that makes it; the second time it parks (A11-490) | fixed (A11-490) |
| `pool-check-runs.ts:66` | A verifier run wrote `needs-human` | none | the check is tried again or settled without the run | none |

## B. The board's own failures that park a run

| Path | Trigger | Item | Fallback | Gap |
|---|---|---|---|---|
| `pool-settle.ts:176` (via `pool-standoff.ts:151-174`, `pool-cap.ts:30-34`) | A stand-off or cap planner left no usable decision, or its amended plan was refused | none | the hook refuses `reviewed` with no decision twice (`hook.ts:777`); a further `round` decision after `MAX_CAP_PLANS` (3) is refused; the same planner's round again with a fresh agent and the run's own brief, told why, once, counting no cap plan; the second time it parks (A11-490) | fixed (A11-490) |
| `pool-settle.ts:270` | The tracker cannot complete a ticket | none | the result is posted as a comment and the run ends `done` in the board's record (A11-491) | fixed (A11-491) |
| `pool-settle.ts:274`, `:280` (`handedBackForWrite`, `:306`) | A tracker write was refused, or kept failing for an hour | `access` | transient errors are retried until `WRITE_GIVE_UP_MS` (60 min) | on the list |
| `pool-settle.ts:228-247` | A worker claimed lost push access and the board's own push also failed | `access` | the board pushes first (`pool-push-check.ts:39`) | on the list |
| `pool-settle.ts:571`, `:572` | A plan attach was refused, or failed `ATTACH_TRIES` (4) times | none | transient failures retry (`attach-retry.ts`); one fresh planner run, with the tracker's words in its brief, once; the second time it parks (A11-492) | fixed (A11-492) |
| `pool-settle.ts:617`, `:618`, `:654`, `:655`, `:662` | A plan was refused for a reason its planner cannot fix (no plan, a file that is not plain markdown, an unreadable claims file, a stated conflict with a person's decision), a fixable refusal passed `MAX_SEND_BACKS` (2) send-backs, or the tracker takes no plans | none | every refusal the planner can fix (a move to After merge, the After-merge checks, findings, closed-work, Decisions or behaviour section, a folder claim) goes back to the planner's pane with the board's words (`pool-plan-send-back.ts`, A11-484); a card parked on one is checked again once per release, and attached or re-planned (A11-487); one fresh planner run with the refusal in its brief, once; a stated conflict with a person's decision ends on `contradicts` (A11-492); the tracker taking no plans is unchanged | fixed (A11-492) |
| `pool-settle.ts:707`, `:729-745` | A batch plan named a repository that is not an organisation clone, or its clone failed | none | the board clones organisation repositories itself | none |
| `pool-settle.ts:771-782` | A batch member left no plan and no question, or a folder or file that is not plain | none for `:771-776`; `:780` takes the `QUESTION.md` item | the planner's pane stays open; the member gets one fresh planner run of its own, once, as does a member the board or the tracker refused, or one left when the batch's attach runs out of tries (A11-492) | fixed (A11-492) |
| `pool-plan-send-back.ts:137` | The After-merge section was refused twice; a `session` wait of 24 hours is declared | none | the second refusal asks the planner to convert the refused checks to `agent` checks; a third ends the run as any refusal past the cap does (A11-493) | fixed (A11-493) |
| `pool-reviewers.ts:92-97` (`unpostedVerdict`) | A reviewer verdict was not posted after `MAX_REPOST_ATTEMPTS`, or no verdict file after a re-prompt and a fresh reviewer | none | the board reposts (naming the pull request's repository, A11-485), re-prompts and starts a fresh reviewer; past that, a fresh reviewer every 15 minutes (`retryVerdict`, `VERDICT_RETRY_MS`) while the head is open | none (A11-485) |
| `pool-watch.ts:166` | A running run's workspace or agent is gone | none | `readoptCrashed` (`pool-readopt.ts:138`) | none |
| `pool-watch.ts:212` | The agent is idle or done with no outcome file | none | hook refuses twice; `watchIdle` resumes (`pool-resume.ts:343`); one fresh agent on the same branch with the run's own brief, once; the second time it parks (A11-490) | fixed (A11-490) |
| `pool-start.ts:731`, `:777` | A run crashed while starting | none | transient network errors retry (`pool-crash-retry.ts`); others stay Failed | F6 |
| `pool-reseat.ts:65-67` | Claude could not restart in a reseated pane | none | transient errors retry | F6 |
| `pool-readopt.ts:116`, `:132` | A writer or publish run herdr no longer lists after a restart | none | none | F6 |
| `pool-watch.ts:465`, `:470`, `:485`, `:543`, `:546`, `:557`; `pool-outcome.ts:70-80`; `pool-drain.ts:88`, `:92` | A new-ticket or publish run ran over its time, lost its workspace, stopped without an outcome, or was stopped for an update | none | none | F6 |
| `pool-board-runs.ts:37-45`, `:210-217` | A writer run ended `needs-human`, or the tickets it made have problems | none | the tickets it made stay listed | F6 |
| `pool-start.ts:793-804` | The tracker could not undo an early completion | none | asked again on the next sweep | none |

## C. Round cap, stand-off and pull-request notes (Needs you)

| Path | Trigger | Item | Fallback | Gap |
|---|---|---|---|---|
| `queue/queue-transitions.ts:114-122` (`roundOrHandBack`), `pool-watch.ts:732`, `:1028`, `:1042`, `:1055` | Feedback, red checks or a stack conflict at `MAX_FEEDBACK_ROUNDS` (3) | none | the cap planner (`queue/queue-cap.ts:50`) starts one more round when a planner is configured | F7 (no planner configured) |
| `pool-reviewers.ts:413-417`, `queue/queue-rereview.ts:61-68` | A block was answered with no round left | none | the cap planner | F7 |
| `pool-watch.ts:954`, `board-view/stale-block.ts:101-115` | Changes requested for 30 minutes with no push and no round possible | none | a worker round, then the stand-off planner, first | none after those |
| `pool-watch.ts:983-991`, `board-view/reviewer-dialog-note.ts:21` | A reviewer is stopped on a dialog the board cannot answer | none | `reviewer.unblock` first (`pool-reviewers.ts:560`); cleared at the next clean look | F8 |
| `pool-watch.ts:962-968`, `board-view/not-merging.ts:121-140`, `queue/queue-merge-note.ts` | A pull request is approved, green and unmerged for 60 minutes, or adds a repository's first merge flow | `access` | the arm bot is asked (`pool-tracker.ts:349`) | on the list |
| `pool-tracker.ts:368`, `stack-merge.ts:56`, `:59` | The arm bot could not be asked, or refused a stack merge | none | asked again every 15 minutes | A11-450 |
| `queue/queue-reviewer-refusal.ts:15` | herdr refused to start a reviewer twice | none | retried on every sweep | none |
| `board-view/pull-status-and-notes.ts:346` (`verdictNote`) | A reviewer verdict was not posted | none | a fresh reviewer every 15 minutes; the note says when the next one starts | none (A11-485) |
| `board-view/pull-status-and-notes.ts:378-384` (`rebaseNote`) | Stacked-branch merge rounds used up | none | Respond starts another | F7 |
| `board-view/pull-conflict.ts:25`, `base-merge-words.ts:17` | A conflict on a run held for a person | none | `mergesBase`/`resumesOnConflict` merge the base or resume the worker | none |
| `board-view/cancelled-rerun-words.ts:23` | Cancelled check runs were rerun three times | none | a new push or a rerun clears it | none |
| `board-view/pull-status-and-notes.ts:167` (`blockerWait`, at the audit; the card's line is now `releasedNote`, `:115-126`) | A queued run's blocker was canceled or marked a duplicate: "a person decides" | none | a canceled or duplicate blocker holds nothing, and the card says so (A11-497) | none |
| `board-view/pull-status-and-notes.ts:277`, `run-reason.ts:113` | The tracker completed a ticket early and the board could not reopen it | none | the board tries to reopen it first (`queue/queue-next-step.ts`) | none |
| `board-view/pull-status-and-notes.ts:282` | A `Partial:` pull request merged and the next step was not queued | none | `queue/queue-next-step.ts` queues it | none |
| `board-view/pull-status-and-notes.ts:275`, `run-reason.ts:52`, `pool-watch.ts:182`, `:185`; `safety-prompt.ts:49-50`, `:135`, `:142` | A dialog on a live pane that is not a start or safety dialog | a trust dialog is `access`; the rest none | start dialogs answered Yes, safety prompts No (`pool-decline.ts`) | F8 |
| `pool-start.ts:192` | A start dialog stood after `MAX_DIALOG_ANSWERS` (4) | none | the first four are answered | F8 |
| `pool-wait-cycles.ts:99-120`, `board-view/wait-cycles.ts` | A wait cycle the board cannot break | none | `pool-ticket-wait.ts` releases the ones it can; a cycle of blockers alone goes to the planner, which names the blocker to break (A11-497, `pool-cycle.ts`) | F7 (no planner configured) |
| `pool-checks.ts:390` | A red-on-main hold cannot update from main | none | `askUpdate` retried each watch | none |
| `board-view/crashed-blockers.ts:50`, `idle-blocker.ts:62`, `board-view/long-waits.ts:75` | A crashed or idle blocker holds queued tickets; a run waited two hours | none | crash retries 2 then 3 recoveries per 24 h (`crash-retry.ts`); `idle-blockers.ts` queues or completes | none |
| `pool-sessions.ts:80`, `:87` | A round or talk session waits for the person's answer | none | none | by design: a person's own Talk |
| `queue/queue-readopt.ts:16`, `:70` | A run lost in a restart was lost twice | none | queued again once; re-adopted if the pane returns | F6 |
| `queue/queue-transitions.ts:75` (`startAnyway`) | A run waits on an overlap | none | the overlap resolves when the holder ends; a stack replaces the wait | none |
| `queue/queue-respond-refusal.ts:11`, `queue/queue-retry-refusal.ts:11-23`, `queue/queue-decisions.ts:18` | Respond or Retry refused; a Decisions change on drafts starts no round | none | none | refusal, not a hand-off |
| `board-view/pull-status-and-notes.ts:496-512` (`runActions`) | A finished run that is neither result nor concluded offers Retry | none | `crashed` runs restart by themselves | F6 |

## D. After-merge checks and session waits

| Path | Trigger | Item | Fallback | Gap |
|---|---|---|---|---|
| `after-merge/dispatch.ts:15`, `after-merge/board-view.ts:165-171` | An open check with runner `person` | its own `escalation` field, one of the seven (`after-merge/plan-section.ts:148-150` refuses a `person` check with none) | `markOverdue` flags it after 7 days | on the list |
| `after-merge/checks.ts:258-261`, `after-merge/verify.ts:159` | A legacy `session` or unlisted `person` check | none | migrated once by a planner pass; the rest go to an agent | none |
| `after-merge/capability.ts:86`, `verify.ts:93` | A verifier ended `cannot-run-here` | none | parked; one ticket per missing capability | none |
| `after-merge/dispatch.ts` (`handOverdueToAgent`) | A `board` check unseen for 7 days | none | handed to an agent | none |
| `session-asks.ts:36`, `session-answers.ts:91`, `:114`, `wait-on/wait-read.ts:167`, `mcp/needs-attention.ts:37-126` | A worker declared a `session` wait; `needs-attention` lists Needs you, crashed, not-merging, not-starting, conflicts and red checks | none | woken at `until`, declares again | the waitingOn-a-session ticket filed with this one |

## E. Dependency updates, main-red, CI spend, retro, host alerts

| Path | Trigger | Item | Fallback | Gap |
|---|---|---|---|---|
| `dependency-updates/context.ts:56` (`due`) | A writer request made no ticket three times: "a person is left to look" | none | **now: asked again once a day** | fixed in this pull request |
| `dependency-updates/settle.ts:65`, `:103` (`refuse`, `:69`) | The writer made no ticket, more than one, or one and a failure; the queue refused the ticket | none | the no-ticket case retries; the rest are asked of the writer again once with the refusal's words (A11-498) | none |
| `dependency-updates/settle.ts:59` | The writer run made a ticket and a person stopped it on the board | none (the person's own stop) | the ticket is left unqueued as the person left it; asking again would undo their stop | by design |
| `dependency-updates/request.ts:35`, `sweep.ts:42`, `:56` | Only the last writer slot is free; the state file is unreadable; the queue is paused | none | asked again at the next sweep | none |
| `main-red/fix-request.ts`, `ci-spend/budget.ts:26`, `ci-spend/hold.ts:25` | A check red on main; spend at twice the budget | none | a fix ticket is filed; the hold releases after `HOLD_PASSES` | none |
| `host-alerts.ts:151`, `:168`, `flakes.ts:14`, `preflight.ts`, `watchdog-defect.ts:48` | Serve missing, `/tmp` full, a flaky test, a failing preflight, repeated watchdog restarts | none | prune timer, retries every 60 s, an automatic defect ticket | none |

## F. Work gate (`src/work-gate/`)

The gate sends orders to agent seats (`ceo`, `product-manager`, `orchestrator`), not to a person. A person is reached only through a `needs:chairman` label or a brief.

| Path | Trigger | Item | Fallback | Gap |
|---|---|---|---|---|
| `chairman-ask-orders.ts:162` (`raiseAsk`) | A row's `Waiting-for:` condition is true | by the row's content | removed with the whole module: only the disabled row-mode tick reached it (A11-499) | none |
| `causes/rows-backlog.ts:203`, `causes/rows-chairman.ts:100` | Rows labelled `needs:chairman` | none | a daily reminder order to `ceo` (`rows-backlog.ts:203`); `chairmanAnsweredOrders` (`rows-chairman.ts:97`) orders the label off once the chairman has acted, and since A11-499 no longer offers re-applying it | none |
| `pr-orders.ts:313-334` (`fileReviewGatedHuman`) | A red check whose summary says `Cleared-by: human` | none | removed: only the disabled row-mode tick reached it (A11-499) | none |
| `causes/org-health-reviewer-auth.ts:140` | A reviewer instance failed codex auth; the remedy is `codex login` | `access` | an order to `ceo` | on the list |
| `causes/org-health-host-drift.ts:36` | The primary checkout is dirty or behind | `discard` | an order to `ceo` | on the list |
| `causes/org-health-host.ts:35` (`diskHeadroomOrders`), and `:53` at the audit | Disk headroom low; at the audit, the order also told a seat whose shell fails with ENOSPC to label a row `needs:chairman` | none | the ENOSPC sentence at `:53` was removed, since only the disabled row-mode tick reached it (A11-499); the low-headroom order keeps its prune scripts | none |
| `causes/org-health-chain-wait.ts:106`, `:132`; `idle-hold-incidents.ts:88`; `causes/rows-answers.ts:325`; `causes/pr-reviews.ts:232`; `pr-orders/pr-gate-readings.ts:392`, `:1035`; `orders.ts:232` | Chain waits, idle holds, a `blocked` label with no check, a missing CODEOWNERS review, a pull request with no owner, nothing reachable | none | each is an order to an agent seat | none |

## G. Host, install, plugins

| Path | Trigger | Item | Fallback | Gap |
|---|---|---|---|---|
| `host-units/host-drift-findings-and-notes.ts:238`, `:246` | The person's `gh` login is on the host | `access` | none | on the list |
| `host-units/host-drift-findings-and-notes.ts:300` | A clone not trusted by Codex | `access` | onboarding writes trust entries | on the list |
| `host-units/host-drift-findings-and-notes.ts:929`, `:934`; `hang-settings.ts:46`; `codex-drift.ts:102-182` | Global gitconfig, hang settings, codex missing or unreadable | `access` for the github.com credential helper (DIVERGED) and the root hang settings; `frozen` for CODEX NOT FOUND; the rest none | repaired by `host:check --fix` through the doctor's runner (`host-units/host-finding-repairs.ts`, A11-500): a stopped Codex daemon is started. The findings with an item are left for a person: `access`, `frozen` | the unreadable gitconfig, the unreadable Codex config or features, and client and daemon disagreeing: no command can know the value: an unreadable file's contents, or a per-flag ruling |
| `codex-drift.ts:204`, `install/doctor.ts:875` | The Codex or herdr version differs from its pin | `frozen` | warns only | on the list |
| `install/doctor.ts:203-987` | Each FAIL row prints one fix for a person to run | `frozen` for herdr off its pin; `access` for chromium's system libraries and an organisation that cannot be listed; the rest none. A missing clone's repair runs, and a clone the code host refuses is said in its failure line as `left for a person (access)` | repaired by `doctor --fix` and the update (A11-500): each row carries its repair, run by `repairAll` (`install/doctor-repair.ts`). The rows with an item are left for a person: `access`, `frozen`. "F12: each row and its answer" below lists each row | none for a repaired row; the rows with no command are in the table below, each with its reason |
| `install/onboard*.ts`, `install/update.ts:141`, `:242`, `:331`, `install/herdr-upkeep.ts:285-423` | Refusals in onboarding and update | clone and auth failures are `access`; the rest none | repaired by `doctor --fix` and the update (A11-500). Onboard's fixable refusals are the doctor's own rows ("Onboard" below says which caller repairs each). The update timer tries a refused move again every ten minutes; an unregistered watchdog is the doctor's `watchdog` row; a failed herdr plugin install, uninstall or terminal restart is retried once per cycle (`herdr-upkeep.ts`, A11-500 step 4) | none |
| `plugins/atomic-reviewer/checks.ts:27-30`, `plugins/linear/checks.ts:38`, `plugins/telegram/checks.ts:25-30`, `plugins/github/merge-flow-checks.ts:36-38` | Not logged in, no key, no merge flow | `access` | warn row | on the list |
| `plugins/github/onboard.ts:14` | The stack extension install failed | none | `keep()` (`plugins/github/onboard.ts:81-85`) reinstalls it on every `agent-org update` | none |

### F12: each row and its answer (A11-500)

Each row and finding marked F12, and each other row of `doctor` and `host:check` that prints a fix, gets one of three answers. A **repair** is run by `repairAll` (`src/install/doctor-repair.ts`) from `doctor --fix` and the update service, or from `host:check --fix` for a host-drift finding. An **item** (`access` or `frozen`) leaves the row for a person, and the runner says `left for a person (<item>): <row>`. **No command** means the fix needs a value or a choice that no command on the host can know; the row keeps its printed fix.

Inside the update, the runner holds back three kinds of repair. It does not run `agent-org update` again. It does not start a service that is not running, because a person may have stopped it (`agent-org stop`, `onboard --no-terminal`, `--no-auto-update`); `doctor --fix` starts it. It holds a restart (the herdr `--move`, the start of a running instance) while a run is live, and `doctor --fix` holds it too.

| Row | Answer | Reason |
|---|---|---|
| `<service> service` not registered or refused, `<service> answering` silent (instance, ui, terminal, herdr, auto-update, watchdog), `watchdog` not registered | repair: `agent-org start <name>` | the fix the row prints |
| `<service> service` not registered, but something answers on its port | no command | which hand-started process to stop is not known |
| `herdr` not on PATH | repair: install herdr at its pin (`installHerdr`, as onboard) | installs the pinned version, so it changes no pin |
| `herdr scope` none | repair: `agent-org start herdr` | the fix the row prints |
| `herdr scope` in the instance's cgroup or the old scope | repair: `agent-org start herdr --move`, only with no live run | the move restarts every pane |
| `herdr integrations` unreadable, `herdr <name> integration` outdated or missing | repair: `herdr integration install <name>` | the call the update makes |
| `herdr status` unreadable, `update drain` unreadable, `update lag`, `chromium` unchecked, a recorded herdr plugin failure | repair: `agent-org update`, not run inside the update | the update is the fix |
| `herdr plugin <repo>` behind the newest release, or an older copy still listed (WARN) | no repair on the row: the update's own upkeep moves it, or uninstalls the older copy, every cycle | the fix the row prints is the update's |
| `herdr plugin <repo>` with no `node_modules` or no `dist` (A11-469) | repair: bun installed when missing, then the plugin reinstalled at its tag (`reinstallPlugin`); the update's own upkeep reinstalls it too, where bun is installed | the web terminal was down a week for this |
| `herdr version` off its pin | item: `frozen` | a pinned tool moves only in one whole-fleet run |
| `flaky tests` log unreadable | repair: moved aside with a timestamp | the board writes it afresh |
| `ticket writer` cannot read the tracker | repair: the tracker's `readTools` added as exact patterns to its connectors list, with a backup | as onboard writes it |
| `clone of <repo>` missing | repair: cloned and recorded in `clones`; a clone the code host refuses is said as `left for a person (access)` | a refusal is an account's access |
| `clone <key>` that is no repository, `repository clones` unreadable, `clone of <repo>` with a bad key or a path that is not absolute | no command | which folder or key the person meant |
| `organisation clones` cannot be listed | item: `access` | a token's scope |
| `terminal address` unset | repair: `tickets.providers.exposure.terminal` written as onboard writes it, with a backup | as onboard writes it |
| `ui build` missing on a release or in a checkout | repair: the build fetched, or `pnpm ui:build` | the fix the row prints |
| `ui build` missing on the main channel | no command | its fix moves the install to the release channel, a channel the person chose |
| `chromium` with no browser | repair: playwright's `install chromium` | the fix the row prints |
| `chromium` lacking system libraries | item: `access` | it needs root |
| `agent-org command` runs another copy, finds none, or cannot be read | repair: `agent-org command:check --fix`, with a backup | the fix the row prints |
| `alias <key>`, and a `host file` with old keys | repair: the host-file move, with the old file kept | the fix the row prints |
| `host file` the reader refuses for another reason | the same move runs, writes nothing, and says `could not repair host file` (A11-500 step 6); otherwise no command | the value the person meant |
| `node`, `pnpm` | no command | which version manager and version is the person's |
| a plugin's contract does not match, or its copy needs a version bump | no command | a code change |
| `launcher` not on PATH | no command | an rc-file edit in the person's dotfiles |
| `reviewer starts` refused by herdr | no repair on the row: the board starts the reviewer again on its next sweep | the board's own retry |
| reviewer provider off while reviews are required | no command | a reviewer switched off is the person's choice, and turning it back on would undo it |
| `ticket writer` with no writer tooling, or a skill no plugin provides | no command | which tracker plugin to name is a choice |
| preflight, and the health and reliability WARN rows | no command | they report a rate or a state; what to change is a code or a person's choice |
| github: stacking extension missing | repair: `gh extension install`, as `keep()` and onboard (`ensured()`) | the fix the row prints |
| github: stacks answer unreadable, extensions cannot be listed | no command | an answer GitHub could not give says nothing to act on |
| github: merge flow missing, repository unreadable, organisation unlisted | item: `access` | a repository's settings and a token's scope are an account's |
| github-issues: tracker settings malformed | no command | the settings the person meant |
| linear: calls file unreadable or garbled | repair: moved aside | what `UNKNOWN_FIX` tells a person to do |
| linear: `ticket label` unset, with exactly one `Ticket mode` label in the team and workspace | repair: `ticketLabel` written as `Ticket mode`, with a backup | the contract's own example, and one candidate leaves no choice |
| linear: `ticket label` with no such label, several, or labels unreadable | no command | which label tickets are filed with is a choice |
| linear: unreachable, or over 1% of calls failing | no command | Linear's or the code's |
| local: instance or page silent | repair: `agent-org start <service>` | the fix the row prints |
| tailscale: entry missing, served port silent, put-back failed | repair: `agent-org start <service>`, by `doctor --fix` only | the update leaves a stopped service as it is |
| tailscale: not installed, not running, Funnel public, `serve status` unreadable | item: `access` | a login, root, or who on the internet reaches the board |
| tailscale: port taken, a port serving another entry, or the ports invalid | no command | which port this board should use |
| atomic-reviewer: Codex not on PATH | item: `frozen` | Codex has a pin |
| atomic-reviewer: Codex logged out, or `codex login status` cannot run | item: `access` | `codex login` is a person's login |
| atomic-reviewer: Codex config unreadable, gate modules do not load | no command | an unreadable file's contents; a code fault |
| host-drift: Codex daemon not running | repair: `codex app-server daemon start`, by `host:check --fix` | the fix the finding prints |
| host-drift: Codex not found | item: `frozen` | Codex has a pin |
| host-drift: hang settings, kdump, crash records (root commands) | item: `access` | they need root |
| host-drift: github.com credential helper diverged, a person's `gh` login on the host | item: `access` | each decides which account acts |
| host-drift: gitconfig unreadable, Codex config or features unreadable, client and daemon disagree, HOST GH LOGIN UNREADABLE | no command | an unreadable file's contents, or a per-flag ruling |
| host-drift: the kernel's NOT READ findings, and REBOOT NOT READ BACK | no repair | a reading that could not be taken says nothing to act on; the read-back is a gap, named in A11-500's step 6 pull request |

**Onboard.** Its refusals print at a person's own terminal, during a run of onboard, so nothing is parked. Its fixable refusals are the rows above, and onboard gets no repair code of its own. The next update cycle repairs the ones the update runs: the terminal address, the herdr integrations, the connectors, the ticket label, and a running service that does not answer. A service onboard did not start is started by `doctor --fix`, and the update leaves it, since an opt-out such as `--no-terminal` is a person's choice. Onboard writes no `ticketLabel`, so a newly onboarded host fails the `ticket label` row until the update repairs it, when the team has exactly one `Ticket mode` label.

## G2. Plugins and messaging, each line

Every file under `plugins/` that speaks to a person was read in full (see "Coverage"). A doctor or onboard row prints a fix for the person running `agent-org doctor` or `onboard` at a terminal, where nothing is parked; those rows are listed so the count is complete.

| Path | Trigger | Item | Fallback | Gap |
|---|---|---|---|---|
| `plugins/atomic-reviewer/onboard.ts:28`, `checks.ts:27` | Codex is not installed | `frozen` (Codex has a pin) | left for a person: `frozen` (A11-500) | none |
| `plugins/atomic-reviewer/onboard.ts:29`, `checks.ts:30` | Codex is logged out: `codex login` | `access` | none | on the list |
| `plugins/atomic-reviewer/checks.ts:41` | A trust entry a person set to something other than trusted | `contradicts` | left as the person set it | on the list |
| `plugins/atomic-reviewer/checks.ts:49`, `:59` | Codex config unreadable; the reviewer gate modules do not load | none | none (listed by A11-500) | no command can know the value: the config holds the person's Codex settings, so moving it aside, which its printed fix offers, is left to them; a module that does not load is a code fault |
| `plugins/atomic-reviewer/checks.ts:52` | A host repository is untrusted, so a review stops on "Trust this folder?" | none | onboard adds entries (`onboard.ts:41`); the dialog is answered (`reviewer-dialog.ts:59-61`) | none |
| `plugins/atomic-reviewer/reviewer-dialog.ts:56-61` | Any other pane dialog, or a trust dialog past `MAX_TRUST_ANSWERS`, is reported stuck | none | none | F8 |
| `plugins/github/onboard.ts:46` | No reviewer App key, non-interactive | `access` | none | on the list |
| `plugins/github/checks.ts:54-55`, `identity-checks.ts:103-104` | GitHub refuses stacked pull requests; a role account lacks access | `access` | none | on the list |
| `plugins/github/checks.ts:59`, `:75-76`, `:80` | The stacks answer is unreadable; the GitHub CLI cannot list extensions; the stack extension is missing | none | the missing extension is repaired by `doctor --fix` and the update (A11-500), with the install `keep()` and onboard run (`ensured()`, `plugins/github/onboard.ts`) | the unreadable stacks answer and the extensions that cannot be listed: no command can know the value: an answer GitHub or its CLI could not give says nothing a command could act on |
| `plugins/github/merge-flow-checks.ts:36-40`, `:96` | No merge bot, arm workflow, auto-merge or ruleset, so an approved pull request waits for a person | `access` | none | on the list |
| `plugins/github/merge-flow-checks.ts:92-93` | Repository unreadable or organisation unlisted | `access` (a token's scope) | left for a person: `access` (A11-500) | none |
| `plugins/github/stack-retarget.ts:145` | A stacked pull request's base branch is gone: "retarget it by hand" | none | retargeted to the default branch, as a merged base is (A11-501) | none |
| `plugins/github/stack-retarget.ts:153` | A retarget failed | none | retried on the next sweep | none |
| `plugins/github/rows/chairman-brief.ts:7-9` | Adds `needs:chairman` and a BRIEF on a pull request (at the audit, from `src/work-gate/pr-orders.ts:343`) | none | no caller: its one caller, `fileReviewGatedHuman`, was removed, since only the disabled row-mode tick reached it (A11-499). It stays as rows-contract surface, checked by the conformance suite, until ADR 0019 step 7 removes the contract | none |
| `plugins/github-issues/checks.ts:18` | Tracker settings malformed | none | none (listed by A11-500) | no command can know the value: the settings the person meant |
| `plugins/github-issues/checks.ts:24-29`; `plugins/linear/onboard.ts:83`, `:127`, `:155`, `:165`, `:194`; `plugins/linear/checks.ts:30-64` | A token or key is unreadable, rejected, or readable by others; the Linear MCP is not registered | `access` | Linear asks again up to 3 times when interactive | on the list |
| `plugins/linear/checks.ts` `ticket label` (new, A11-500) | `tickets.providers.tracker.ticketLabel` is unset or names a label the filing team lacks, so `file_ticket` refuses every call | none | repaired by `doctor --fix` and the update (A11-500) when the setting is unset and the team has exactly one label named `Ticket mode`: that value is written, with a backup | any other case: no command can know the value: which label tickets are filed with is a choice |
| `plugins/linear/onboard.ts:121`; `plugins/linear/checks.ts:86-93` | Linear unreachable; the calls file unreadable; over 1% of calls failing | none | the unreadable calls file is repaired by `doctor --fix` and the update (A11-500): it is moved aside, as `UNKNOWN_FIX` says | Linear unreachable, and calls failing: no command can know the value: whether Linear answers, and why its calls fail, are Linear's or the code's |
| `plugins/local/checks.ts:34` | The instance or UI is silent on loopback | none | repaired by `doctor --fix` and the update (A11-500): `agent-org start <service>`. The instance's start waits for no live run; the update restarts a running service only, never one a person stopped | none |
| `plugins/slack/onboard.ts:21`, `:27`; `plugins/slack/checks.ts:39-42` | The publish run or its connectors are missing | `outward` | none | on the list |
| `plugins/tailscale/onboard.ts:45`; `plugins/tailscale/checks.ts:43`, `:60-73` | Not a Tailscale operator; Funnel is public; Tailscale not running | `access` | none | on the list |
| `plugins/tailscale/onboard.ts:35`, `:59`, `:105`; `plugins/tailscale/checks.ts:40-47` | Not installed; port taken; put-back failed; entry missing; served port silent | `access` for not installed (a person's login or root); the rest none | entry missing, served port silent, and a failed put-back (whose entry then reads missing) are repaired by `doctor --fix` (A11-500): `agent-org start <service>`. The update leaves them, since `agent-org stop` takes an entry off on purpose; a running service's entry is put back by `reapplyServes`, and onboard puts back removed entries (`onboard.ts:89`). Not installed is left for a person: `access` | port taken, and a port serving another entry: no command can know the value: which port this board should use |
| `plugins/telegram/checks.ts:19-30`; `plugins/telegram/pair.ts:140-169`; `src/messaging/state.ts:46` | Not paired; the token or chairman file is unusable; pairing expired | `access` | none | on the list |
| `src/messaging/sources/requests.ts:301-334` (now `requestEvent`, `:284-318`) | A `needs:chairman` row with a brief becomes a request to the chairman's chat | none (no item field) | removed with the request source (A11-502): `readRequests` and `observeRequests`, which read the rows and sent the requests, are gone; `requestEvent` stays only to validate a brief (`correct.ts:72`; its other caller, `chairman-ask-orders.ts:85`, was removed by A11-499) | none |
| `src/messaging/sources/requests.ts:280-288` (now `refusalReason`, `:268-273`) | "alert not sent": no brief, or one with lines missing; the row stays labelled and nobody is told | none | removed with the request source: only the disabled `messaging:watch` sent requests (A11-502). The refusal text stays, as what `chairman:correct` tells the author before a brief is posted | none |
| `src/messaging/core.ts:127-141` (now `planReminder`, `:120-126`) | An unresolved request is sent again every 24 hours, three times | none | no request reaches it since the request source was removed (A11-502); the code stays for the kinds that still remind, such as `incident` | none |
| `src/messaging/core.ts:234` (now `:230`) | An announcement that asks something is refused: it must be a `needs:chairman` row. Since A11-502 such a row sends nothing (see Coverage point 1) | none | none | refusal, not a hand-off |
| `src/messaging/answers.ts:265-268` | The chairman presses Explain or Stuck | none | an order to the liaison session | none |
| `src/messaging/session-queue.ts:173` | Queued for the chairman's session, with nothing acting on it by design | `access` | none | on the list |
| `src/messaging/listen.ts:209` (now `:199-206`, `tellingWhenUndelivered`) | The queue is unreachable and the chairman could not be told | none | the notice is sent again every minute, up to three times (A11-502): `retryUndeliveredNotices` (`listen.ts:270`), skipping refusals over a day old; the last failure is logged | none |
| `src/work-gate/pr-orders.ts:339-346` | A pull request's review gate is `human`: `needs:chairman` goes on it | none | removed: only the disabled row-mode tick reached it (A11-499) | none |
| `src/work-gate/chairman-ask-orders.ts:171-180` | Every `Waiting-for:` of a row is true: BRIEF and `needs:chairman`; removing the declaration failed, "by hand" | none (no item field, `:115-117`) | removed: only the disabled row-mode tick reached it (A11-499); the module and its test are deleted | none |
| `src/work-gate/causes/rows-answers.ts:335-353`; `causes/rows-blocker-cleared.ts:376-380` (lines at the audit) | A `blocked` or hiding label nothing can check: "only a person re-reading the row" | none | the label option removed: only the disabled row-mode tick reached it (A11-499). Both orders to `product-manager` stay; they no longer offer the label, and ask for a wait the gate reads instead | none |
| `src/work-gate/causes/org-health-host.ts:53-54` | ENOSPC in `ceo`'s own shell labels a row `needs:chairman` | none | removed: only the disabled row-mode tick reached it (A11-499) | none |
| `src/work-gate/causes/org-health-reviewer-auth.ts:153-155` | Reviewer Codex auth failed: only the chairman can log in | `access` | a fresh instance starts after the login | on the list |
| `src/work-gate/causes/rows-offer.ts:675-687` | A `priority:chairman` row the gate refuses: `ceo` tells the chairman what is in the way | none | removed: only the disabled row-mode tick reached it (A11-499), with its refusal ledger | none |
| `src/work-gate/pr-orders/pr-gate-readings.ts:593-595` | A repository-wide arming outage: "arm these by hand" (to `product-manager`, an agent) | none | the gate arms what it can first | none |
| `src/messaging/core.ts:54-57`, `src/messaging/sources/stall.ts:91-92` (removed by A11-503) | A `stall` ask to the chairman: every seat idle while rows wait (`stall:all-idle`), or nothing merged on main for 6 hours (`stall:no-merge`) | none | removed: only the disabled `messaging:watch` ran it, and ticket mode reports its holds through `board_status` and `needs_attention` (A11-472, A11-473) (A11-503). The `stall` kind is gone from `core.ts` and `EVENT_KINDS`, and the watch has no stall source; `stall.ts` keeps only the helpers other sources share | none |
| `src/board-truth-audit.ts:473`, `:491`; `src/unsplit-done-when.ts:234` | Audit text tells an agent seat that a row parked on the chairman needs `needs:chairman` and a BRIEF | none | removed: only the disabled row-mode tick reached it (A11-499) | none |

## H. Terminal outcomes and refusals that are not hand-offs

- `wrong-repo` (`pool-settle.ts:121`, `:136-149`, `pool-org-repos.ts:80-90`): an organisation repository is cloned and the run is queued there; up to `REROUTE_LIMIT` (2) times. Otherwise the run ends with the outcome as written. Item: none. Fallback: automatic.
- `checked` (`pool-settle.ts:124`): "the ticket waits for a person to close it". Item: none. By design: the ticket is not finished, and a `checked` says why.
- `pr-open` refusals (`src/pr-open.ts`, `src/pr-open-region.ts:77`, `pr-open-ticket.ts:205-296`, `ticket-references.ts:147-187`): go back to the worker that ran `pr-open`, not to a person.
- The hook's tool refusals (`hook.ts:111-174`: merge, review, `gh pr ready`, `gh workflow run`) say the action is "the person's". Those are `outward` or the person's own acts, and nothing changes.
- Briefs that tell a worker when to stop (`worker-files.ts`, `standoff-brief.ts:52`, `cap-brief.ts:64`): instruction text, not a path.

## What this pull request changes

- **Fixed:** `dependency-updates/context.ts:56`. A writer request that made no ticket three times was never asked again, so "a person is left to look". It is now asked again once a day (`SLOW_RETRY_MS`), with a test in `dependency-updates/sweep.test.ts`.

## Follow-ups: one per path that is off the list and has no fallback yet

The ticket asks for each to be filed and queued. "Filing the follow-ups" below says why a worker cannot file them, and gives the call the person's session makes for each one. A11-450, A11-452 and A11-459 are filed already and are not repeated here.

- **F1. A worker's wrong-kind or refused outcome parks the run.** `pool-outcome.ts:54`, `pool-settle.ts:107`, `:125`, `:264`, `:379`, `:395`. Fallback: tell the live worker what was wrong and which outcome kinds this run can end on, once, as the board already does for a missing outcome; park only if the second outcome is also refused. **Fallback in place: A11-489.**
- **F2. A run idle at a prompt after one resume, a review that stood for an hour, a failed blocker-branch merge, or a cap planner that left no decision.** `pool-resume.ts:365`, `pool-wait-pulls.ts:153`, `pool-start.ts:722`, `pool-settle.ts:176`, `pool-watch.ts:212`. Fallback: start a fresh agent on the same branch with the run's own brief (a new round), once, before parking. **Fallback in place: A11-490.**
- **F3. A tracker that cannot complete a ticket.** `pool-settle.ts:270`. Fallback: post the result as a comment and end `done` in the board's own record, without the tracker's state move. **Fallback in place: A11-491.**
- **F4. A plan attach refused or out of tries, and a planner that wrote nothing.** `pool-settle.ts:571-572`, `:617-618`, `:654-662`, `:771-782`. Fallback: a fresh planner run for the ticket, once; a refusal goes back to the planner with the tracker's words. A plan refusal the planner can fix goes back to its live pane already (A11-484). A card parked on a plan refusal, on an older release or because its planner's pane was gone, is checked again once per release (A11-487, `resettleRefusedPlans`): a plan the board now takes is attached and the ticket queued, and a refusal the planner can fix with send-backs left queues a fresh planning run with the refusal in its brief. What is left is the tracker's own refusal of an attach, a planner that wrote nothing, a fixable refusal past the send-back cap, and a plan that states a conflict with a person's decision, which names no `contradicts` item yet. **Fallback in place: A11-492.**
- **F5. The After-merge send-back that declares a 24-hour `session` wait.** `pool-plan-send-back.ts:137`. Fallback: after two refusals, the planner converts the failing checks to `agent` checks, as the unattended migration does for unlisted `person` checks. **Fallback in place: A11-493.**
- **F6. A Failed run waits for Retry unless its error was a transient network one.** `pool-start.ts:731`, `:777`, `pool-reseat.ts:65`, `pool-readopt.ts:116`, `:132`, `pool-watch.ts:465-557`, `queue/queue-readopt.ts:70`, `pool-board-runs.ts:37-45`. Fallback: one automatic retry for every cause, with the cause kept in the run's log, then the existing recovery schedule.
- **F7. The round cap with no planner on the machine.** `queue/queue-transitions.ts:114`, `queue/queue-rereview.ts:61`, `board-view/pull-status-and-notes.ts:378`. Fallback: with no planner, the board starts a fresh agent to decide, instead of Needs you. The same no-planner case keeps F9's wait-cycle notice (`pool-cycle.ts`, `canAskPlanner`).
- **F8. A pane dialog the board cannot classify.** `pool-watch.ts:182`, `:185`, `pool-start.ts:192`, `safety-prompt.ts:142`, `reviewer-dialog-note.ts:21`. Fallback: restart the agent in a fresh pane once; the dialog is logged with its text.
- **F9. A canceled or duplicate blocker, and a wait cycle.** **Fallback in place (A11-497).** `board-view/pull-status-and-notes.ts:167`, `pool-wait-cycles.ts:99-120`. Fallback: a canceled or duplicate blocker holds nothing, because it will never finish; the card says so. A wait cycle is broken at the blocker the planner names. A canceled or duplicate blocker counts as done for the start gate (`isDoneFor` in `board-view/pull-status-and-notes.ts` reads `waitEndsIn` in `board-view/waits-on.ts`), so it drops out of `waitsOn` and the run starts, and the card reads "Not waiting on <key>: it was canceled, so it will never finish" (or "marked a duplicate"). A cycle of blocker relations alone, with nothing live to release, starts one planner round on the cycle's smallest key (`pool-cycle.ts`); its `cycle-decision.json` names the blocker, which the board records in the run's `brokenBlockers` and stops waiting on, without removing the relation in the tracker. A machine with no planner, or a cycle whose smallest key has no queued run to seat the round on, keeps the notice; the no-planner case is F7.
- **F10. A dependency ticket the queue refused, or one the writer made twice.** `dependency-updates/settle.ts:65`, `:103`. Fallback: ask the writer again with the refusal's words. **Fallback in place: A11-498.** A run that made several tickets, or one and a failure, and a ticket the queue refused, record the refusal (`filed.ts`); the request is due again at once (`context.ts` `due`) and the writer is asked once more with the refusal quoted in its request (`request.ts` `withRefusal`). A re-ask the board still cannot queue is said once and asked no third time; the tickets already made are named to the writer and left as they are, since closing them is `discard`. An add that threw with the ticket on the queue all the same is read as queued. A run a person stopped on the board is not asked again. The re-ask reaches the dependency bot's majors and red groups, and the watchdog's defects; an unrouted-wait request and a main-red fix are asked again only while their own sources still hand the key back (see A11-498's pull request).
- **F11. A red check cleared by a human, and a full disk.** **Removed (A11-499); the request and reminder sites go with the request source (A11-502).** `pr-orders.ts:313`, `causes/org-health-host.ts:53`. Suggested when filed: an order to `ceo` to decide; disk pruning first. The check found nothing in ticket mode reaches these sites: only the row-mode work gate ran them, and its timer (`a11ign-work-tick.timer`) is disabled on the agents host, as is `a11ign-chairman-watch.timer`. `ceo` is a row-mode seat, and row mode is retired (ADR 0019, `docs/adr/0019-row-mode-is-retired-its-useful-parts-move-into-ticket-mode-and-plugins.md`), so each site is removed rather than given a fallback, with the guard `src/packaging/needs-chairman-writers.test.ts`.
- **F11 also covers every `needs:chairman` raised with no escalation item.** **Removed (A11-499); the request and reminder sites go with the request source (A11-502).** The sites: `src/work-gate/chairman-ask-orders.ts:171`, `pr-orders.ts:339`, `causes/rows-answers.ts:340`, `causes/org-health-host.ts:53`, `causes/rows-offer.ts:687`, and `src/messaging/sources/requests.ts:301` (its sender, the request source, removed by A11-502), and the audit text at `src/board-truth-audit.ts:473`, `:491` and `src/unsplit-done-when.ts:234`. Suggested when filed: the label is refused without an item, as a worker's stop is, and the order goes to `ceo` to decide. Each work-gate site is removed, as above; `requests.ts:301` and `core.ts:127-141` are A11-502's.
- **Fallback in place (A11-500).** **F12. Host, doctor, onboard and update refusals.** `install/doctor.ts`, `host-units/host-drift-findings-and-notes.ts:929`, `codex-drift.ts`, `install/update.ts`. Fallback: `doctor --fix` and the update service run the fix the row prints, unless the item is `access` or `frozen`. Includes the plugin doctor rows marked F12 in G2. A row may carry its repair (`Repair`, `src/plugins/manifest.ts`), and one runner, `repairAll` (`src/install/doctor-repair.ts`), runs it from `doctor --fix`, from the update service after its keep steps, and from `host:check --fix`. It leaves a row whose item is `access` or `frozen` alone and says `left for a person (<item>)`. Inside the update it does not run `agent-org update` again, nor start a service that is not running (a person may have stopped it), and a restart waits while a run is live. Each row's answer is in "F12: each row and its answer" under section G.
- **F13. A stacked pull request whose base branch is gone.** `plugins/github/stack-retarget.ts:145`. Fallback: retarget it to the default branch, as the board does once its base merged. **Fallback in place: A11-501.** A gone base is moved to the default branch and read back, with no person and no note. A retarget GitHub refuses is a `Needs retarget` note, tried again on the next sweep. Its approval was given to the narrower diff against the gone base, and the wider one is left to the pull request's own review, with no extra flag (the plan's decision); nothing re-reviews an approved head only because its base moved, as A11-501's pull request sets out.
- **F14. A request to the chairman that is never sent.** **Fallback in place (A11-502).** `src/messaging/sources/requests.ts:280-288`, `src/messaging/listen.ts:209`. Suggested when filed: order `ceo` to complete the brief, and retry the send on the next tick. The check found the two sites differ. The request path ran only from `messaging:watch`, whose timer is disabled on the agents host (`a11ign-chairman-watch.timer`, while `a11ign-chairman-listen.service` is enabled and active), so the request source (`readRequests`, `observeRequests`) is removed, and with it the "alert not sent" outcome and the request reminders (A11-499's sites 7 and 8). The brief's validation stays for `chairman:correct`. No `ceo` order is needed, since a labelled row no longer becomes a request. The listener runs, so the "not delivered" notice it could not send is sent again every minute, up to three times, as a reply to the chairman's message (`retryUndeliveredNotices`, `listen.ts:270`). His message itself is not re-sent: the ledger never holds his words.

- **F15. A stall is sent to the chairman as an ask.** **Removed (A11-503).** `src/messaging/core.ts:54-57`, `src/messaging/sources/stall.ts:91-92` (the lines it had at the audit; both are gone). The check found the path is not reached in ticket mode. `observeStalls` had one caller, the watch's `STALLS` source, and only `messaging:watch` ran it, whose timer (`a11ign-chairman-watch.timer`) is disabled on the agents host. Its inputs (herdr seat samples, work-tick orders) are row mode's, and ticket mode imports none of that path: from `src/messaging/` it imports only `config`, `secret`, `plugin`, `provider-contract`, `plugin-helpers` and `fake-provider`. Ticket mode reports an idle board itself: `deliberateHold` (`src/ticket-mode/pool-start.ts:500`, A11-472) names a paused queue, host load or a spent allowance, and `board_status` and `needs_attention` show that hold (A11-473). So the `stall` kind, its audience and the stall source are removed, with the test `A11-503: a stall is not a message kind, and the watch has no stall source` (`src/messaging/audience.test.ts`). A stall still open on an old ledger is not folded as an ask (`src/messaging/asks.ts:49`, `RETIRED_ASK_KEY`). Suggested when filed: order `ceo` (all seats idle) or start a fresh agent on the red that holds main (no merge) first, and send the stall as an announcement only if that does not move it in an hour.

### Filing the follow-ups

A worker cannot file them. Its connectors refuse `save_issue`, and the board's API answers only to the board key, which the stop hook refuses to any run (`src/ticket-mode/hook.ts:160-168`). The person's session files each one as a quick writer request, which queues its ticket when the run ends (`POST /api/writer`, `src/ticket-mode/server.ts:462`). It makes one call per follow-up:

```text
POST /api/writer
{ "request": "<the follow-up's bullet above, with links to docs/human-waits.md and A11-462>", "mode": "quick", "after": "queue" }
```

A pass is fifteen new tickets, one per follow-up, each queued. A search of the tracker on 2026-12-04 found no open ticket for any of F1 to F15. A11-461 (a wait of over 30 minutes is filed as a bug) is related to F2, but it flags the wait rather than falling back.

## Coverage

**Read at each hand-off site:** `src/ticket-mode/pool-*.ts`, `hook.ts`, `worker-files.ts`, `writer.ts`, `outcome.ts`, `auto-answer.ts`, `cap-brief.ts`, `standoff-brief.ts`, `board-view/`, `queue/`, `after-merge/` and `dependency-updates/`.

**Read in full:** every `plugins/*/onboard.ts` and `checks.ts`, `plugins/telegram/pair.ts`, `plugins/github/merge-flow-checks.ts`, `plugins/github/rows/chairman-brief.ts`, `src/work-gate/chairman-ask-orders.ts` (since removed, A11-499) and `src/work-gate/causes/rows-chairman.ts`.

**The rest of `src/work-gate/` and `src/messaging/`, by where a person is reached.** The work gate sends its orders to agent seats (`ceo`, `product-manager`, `orchestrator`). Reaching a person from these trees goes through one of four places, so every caller of those four is a path, and this page lists each one:

1. **The `needs:chairman` label.** Whatever the spelling, it is defined in `src/project-vocabulary.ts:127` and `:166` and in `src/messaging/sources/requests.ts:19` and `src/messaging/sources/summary.ts:19`. The board no longer adds it anywhere outside the rows contract. At the audit it added it in two places, `src/work-gate/chairman-ask-orders.ts:172` and `src/work-gate/pr-orders.ts:343` (the latter through `plugins/github/rows/chairman-brief.ts:8`), and five orders told an agent seat it may add it: `causes/rows-answers.ts:340`, `causes/org-health-host.ts:53`, `src/board-truth-audit.ts:473`, `:491` and `src/unsplit-done-when.ts:234`. A11-499 removed all seven, since only the disabled row-mode tick reached them. What is left reads the label, or is the rows contract's `briefChairmanOnPull`, which nothing calls. To check: `src/packaging/needs-chairman-writers.test.ts` (`A11-499: nothing outside the rows contract adds needs:chairman`) scans the code of `src/` and `plugins/` (not comments, not tests, and not the rows contract: `plugins/github/rows/`, `src/plugins/contracts/code-host-rows.ts`, the fakes and the conformance suite) for a write of the label or an order to add it, and fails on any it does not list in `KNOWN` with the reason it stays. `KNOWN` holds `src/messaging/core.ts`, whose refusal names the label without writing it. `grep -rnE "addLabel(ToRow)?\(|--add-label" src plugins` still lists every label write by hand. Since A11-502 the label sends no request: the request source that read it is removed. Only the summary source still counts labelled rows (`summary.ts:96`), and it too runs only from the disabled `messaging:watch`.
2. **A message to the chairman's chat.** Each kind of message declares an audience (`src/messaging/core.ts:49-62`). Only `request` is an ask: a `request` was a row that carries the label. A11-503 removed the `stall` kind, the other ask (F15). No `request` is sent any more: A11-502 removed the request source (`readRequests`, `observeRequests`) and its entry in the watch's `DEFAULT_SOURCES`, and `requestEvent` is now only called to validate a brief (`src/messaging/correct.ts:72`; `src/work-gate/chairman-ask-orders.ts:85` went with that module, A11-499). Every other kind is an announcement. The sender refuses an announcement that asks something (`src/messaging/core.ts:230`, `:249`), and a kind that declares no audience (`:217`).
3. **The chairman's session queue** (`src/messaging/session-queue.ts:173`). It is written only after the chairman's own "Do it for me" press (`src/messaging/answers.ts:285-287`), so it is his own act, not a hand-off.
4. **A BRIEF comment.** It is read only together with the label (`latestBrief`, `src/messaging/sources/requests.ts:216`), so it is covered by 1.

So a path in these trees that reaches a person and is missing from this page would have to write the label, send an ask, or write the queue without using any of the calls above. The checks above find none.
